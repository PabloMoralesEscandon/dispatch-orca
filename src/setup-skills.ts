// Setup check of the Dispatch skills (ST-05, issue #21): whether the agent skills Dispatch bundles
// (Dispatch#21, `dispatch-plan`, `dispatch-work`, `dispatch-board`) are installed for the runners
// Run with agent launches (RUN_AGENTS), and whether any installed copy is older than the binary.
// It reads `dispatch skills list --json` (Dispatch#22); a build from before that command calls it an
// unknown command. Install skills and Update skills run `dispatch skills install|update --json`,
// never with --force, so a copy the person edited is left alone (Dispatch reports it skipped).
//
// Project skills live in the workflow directory, so the check and the buttons run there when a board
// is bound (and has its dispatch.json: builds from before FX-12 created a board wherever they ran).
// Without one they run in a fresh empty directory, where Dispatch looks only at the global copies,
// and Install skills installs globally (`--global`). What each answer looks like is recorded in
// src/fixtures-skills.ts.
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { SUPPORTED_SCHEMA, type DispatchError } from './dispatch.ts'
import { RUN_AGENTS, type RunAgent } from './run-plan.ts'
import { expandHome, runProcess } from './run.ts'
import { isObject, jsonDocument, notRun, type ProbeRun } from './setup-dispatch.ts'

/** The Dispatch change that added `dispatch skills`, for the "update Dispatch" message. */
export const SKILLS_DISPATCH_ISSUE = 'PabloMoralesEscandon/Dispatch#22'

/**
 * Dispatch's state of one installed copy: `outdated` (installed by an older build, unedited),
 * `modified` (edited since install), `unmanaged` (no Dispatch stamp), `newer` (from a newer build).
 */
export type SkillStatus = 'missing' | 'current' | 'outdated' | 'modified' | 'unmanaged' | 'newer'

export type SkillLocation = {
  skill: string
  runner: string
  scope: 'project' | 'global'
  /** Relative to the workflow directory for `project`, absolute for `global`. */
  path: string
  status: SkillStatus
  /** The Dispatch version stamped at install; null when missing or unmanaged. */
  installedVersion: string | null
}

export type SkillsCheck =
  /** A build without `dispatch skills`. */
  | { status: 'unsupported'; detail: string }
  | { status: 'error'; error: DispatchError }
  | {
      status: 'checked'
      /** The binary's version, which the bundled skills carry. */
      dispatchVersion: string | null
      /** Whether project locations were checked (a bound board); otherwise global ones only. */
      project: boolean
      /** The bundled skill names, in Dispatch's order. */
      skills: string[]
      locations: SkillLocation[]
    }

const SKILL_STATUSES = new Set<SkillStatus>(['missing', 'current', 'outdated', 'modified', 'unmanaged', 'newer'])
const LIST_TIMEOUT_MS = 10_000
const ACTION_TIMEOUT_MS = 30_000

export type SkillsOptions = {
  /** The dispatchPath setting. */
  bin: string
  /** The bound workflow directory, or null. */
  dir: string | null
  timeoutMs?: number
  signal?: AbortSignal
}

/** The workflow directory to run in, when there is a board there; else null (a temp directory). */
export function skillsBoardDir(dir: string | null): string | null {
  return dir && existsSync(path.join(dir, 'dispatch.json')) ? dir : null
}

export async function checkSkills(options: SkillsOptions): Promise<SkillsCheck> {
  const bin = expandHome(options.bin.trim() || 'dispatch')
  const command = 'dispatch skills list --json'
  return inDir(skillsBoardDir(options.dir), async (cwd) => {
    const run = await runProcess(bin, ['skills', 'list', '--json'], { cwd, timeoutMs: options.timeoutMs ?? LIST_TIMEOUT_MS, signal: options.signal })
    if (run.kind !== 'exit') return { status: 'error', error: notRun(run, bin, command) }
    return parseSkillsList(run)
  })
}

/** `skills list --json`: the bundled skills and every location each could be installed in. */
export function parseSkillsList(run: ProbeRun): SkillsCheck {
  const command = 'dispatch skills list --json'
  if (/^Unknown Dispatch command: skills\s*$/m.test(run.stderr))
    return { status: 'unsupported', detail: 'This dispatch build has no skills command.' }
  const doc = jsonDocument(run.stdout)
  if (doc && Array.isArray(doc.skills)) {
    if (doc.schema_version !== SUPPORTED_SCHEMA)
      return badOutput(`Dispatch skills JSON schema_version ${String(doc.schema_version)} is not supported (expected ${SUPPORTED_SCHEMA}).`, run)
    const skills: string[] = []
    const locations: SkillLocation[] = []
    let project = false
    for (const s of doc.skills) {
      if (!isObject(s) || typeof s.name !== 'string') continue
      skills.push(s.name)
      for (const l of Array.isArray(s.installations) ? s.installations : []) {
        const loc = location(l, s.name)
        if (!loc) continue
        if (loc.scope === 'project') project = true
        locations.push(loc)
      }
    }
    return { status: 'checked', dispatchVersion: typeof doc.dispatch_version === 'string' ? doc.dispatch_version : null, project, skills, locations }
  }
  const err = errorMessage(run)
  if (err) return { status: 'error', error: { code: 'failed', command, message: err, exitCode: run.code, stderr: run.stderr.trim() } }
  return badOutput('Dispatch skills list did not print its JSON report.', run)
}

function location(l: unknown, skill: string): SkillLocation | null {
  if (!isObject(l) || typeof l.runner !== 'string' || typeof l.path !== 'string') return null
  if (l.scope !== 'project' && l.scope !== 'global') return null
  const status = typeof l.status === 'string' && SKILL_STATUSES.has(l.status as SkillStatus) ? (l.status as SkillStatus) : null
  if (!status) return null
  return {
    skill: typeof l.skill === 'string' ? l.skill : skill,
    runner: l.runner,
    scope: l.scope,
    path: l.path,
    status,
    installedVersion: typeof l.installed_version === 'string' ? l.installed_version : null
  }
}

// ------------------------------------------------------------------------------------- per runner

export type RunnerSkills = {
  runner: RunAgent
  /** Bundled skills with no copy for this runner in any checked scope. */
  missing: string[]
  /** Installed copies older than the binary. */
  outdated: SkillLocation[]
  /** Copies Dispatch will not replace without --force: edited, unstamped or from a newer build. */
  kept: SkillLocation[]
  /** Scopes this runner has a copy in. */
  scopes: ('project' | 'global')[]
}

/** What each runner Run with agent launches has, from a checked list. */
export function runnerSkills(c: Extract<SkillsCheck, { status: 'checked' }>): RunnerSkills[] {
  return RUN_AGENTS.map((runner) => {
    const mine = c.locations.filter((l) => l.runner === runner && l.status !== 'missing')
    return {
      runner,
      missing: c.skills.filter((s) => !mine.some((l) => l.skill === s)),
      outdated: mine.filter((l) => l.status === 'outdated'),
      kept: mine.filter((l) => l.status === 'modified' || l.status === 'unmanaged' || l.status === 'newer'),
      scopes: (['project', 'global'] as const).filter((scope) => mine.some((l) => l.scope === scope))
    }
  })
}

// ----------------------------------------------------------------------------------------- actions

export type SkillsAction = 'install' | 'update'

export type SkillsActionOptions = SkillsOptions & { action: SkillsAction; runners: RunAgent[] }

/** The outcome of Install skills or Update skills: what changed, and the copies Dispatch kept. */
export type SkillsActionResult = { ok: boolean; message: string; warnings: string[] }

/**
 * Runs `dispatch skills install|update --json --runner <r>` for each runner, in the board's
 * directory (project skills) or, with no board, a temp directory (`install --global`; `update` then
 * looks only at global copies by itself).
 */
export async function runSkillsAction(options: SkillsActionOptions): Promise<SkillsActionResult> {
  const bin = expandHome(options.bin.trim() || 'dispatch')
  const board = skillsBoardDir(options.dir)
  const argvFor = (runner: RunAgent) => skillsActionArgv(options.action, runner, board === null)
  return inDir(board, async (cwd) => {
    const counts: Record<string, number> = {}
    const warnings: string[] = []
    const done: string[] = []
    for (const runner of options.runners) {
      const argv = argvFor(runner)
      const command = `dispatch ${argv.join(' ')}`
      const run = await runProcess(bin, argv, { cwd, timeoutMs: options.timeoutMs ?? ACTION_TIMEOUT_MS, signal: options.signal })
      if (run.kind !== 'exit') return failed(notRun(run, bin, command).message, done, warnings)
      const parsed = parseSkillsAction(run)
      if (!parsed.ok) return failed(`${command}: ${parsed.message}`, done, warnings)
      for (const [k, v] of Object.entries(parsed.counts)) counts[k] = (counts[k] ?? 0) + v
      warnings.push(...parsed.warnings)
      done.push(runner)
    }
    const where = board ? `in ${board}` : 'globally'
    return { ok: true, message: `${options.action === 'install' ? 'Installed' : 'Updated'} skills for ${list(done)} ${where}: ${countWords(counts)}.`, warnings: [...new Set(warnings)] }
  })
}

export function skillsActionArgv(action: SkillsAction, runner: RunAgent, global: boolean): string[] {
  return ['skills', action, '--json', '--runner', runner, ...(global && action === 'install' ? ['--global'] : [])]
}

const COUNT_KEYS = ['installed', 'updated', 'replaced', 'unchanged', 'skipped'] as const

export type SkillsActionParse =
  | { ok: true; changed: boolean; counts: Partial<Record<(typeof COUNT_KEYS)[number], number>>; warnings: string[] }
  | { ok: false; message: string }

/** `skills install|update --json`: `result` with one count per action, and warnings for kept copies. */
export function parseSkillsAction(run: ProbeRun): SkillsActionParse {
  if (/^Unknown Dispatch command: skills\s*$/m.test(run.stderr))
    return { ok: false, message: `This dispatch build has no skills command (${SKILLS_DISPATCH_ISSUE}): update Dispatch.` }
  const doc = jsonDocument(run.stdout)
  if (doc && isObject(doc.result)) {
    const r = doc.result
    const counts: Partial<Record<(typeof COUNT_KEYS)[number], number>> = {}
    for (const k of COUNT_KEYS) {
      const n = r[k]
      if (typeof n === 'number' && n > 0) counts[k] = n
    }
    const warnings = (Array.isArray(doc.warnings) ? doc.warnings : [])
      .map((w) => (isObject(w) && typeof w.message === 'string' ? w.message : null))
      .filter((m): m is string => m !== null)
    return { ok: true, changed: r.changed === true, counts, warnings }
  }
  return { ok: false, message: errorMessage(run) ?? `no JSON result (exit ${run.code}).` }
}

function failed(message: string, done: string[], warnings: string[]): SkillsActionResult {
  return { ok: false, message: done.length > 0 ? `${message} (done for ${list(done)} before it)` : message, warnings: [...new Set(warnings)] }
}

function countWords(counts: Record<string, number>): string {
  const parts = COUNT_KEYS.filter((k) => (counts[k] ?? 0) > 0).map((k) => `${counts[k]} ${k}`)
  return parts.length > 0 ? parts.join(', ') : 'nothing to do'
}

// ------------------------------------------------------------------------------------------ shared

async function inDir<T>(board: string | null, body: (cwd: string) => Promise<T>): Promise<T> {
  if (board) return body(board)
  const dir = await mkdtemp(path.join(tmpdir(), 'dispatch-orca-skills-'))
  try {
    return await body(dir)
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

/** A JSON error document's message (on stderr), or the first line of text output. */
function errorMessage(run: ProbeRun): string | null {
  const err = jsonDocument(run.stderr)
  if (err && isObject(err.error) && typeof err.error.message === 'string') return err.error.message
  if (run.code === 0) return null
  const line = (run.stderr.trim() || run.stdout.trim()).split('\n')[0]
  return line ? line.slice(0, 300) : null
}

function badOutput(message: string, run: ProbeRun): SkillsCheck {
  return {
    status: 'error',
    error: { code: 'bad_output', command: 'dispatch skills list --json', message, exitCode: run.code, stderr: (run.stderr.trim() || run.stdout.trim()).slice(0, 500) }
  }
}

export function list(items: string[]): string {
  const unique = [...new Set(items)]
  if (unique.length <= 1) return unique[0] ?? ''
  return `${unique.slice(0, -1).join(', ')} and ${unique[unique.length - 1]}`
}
