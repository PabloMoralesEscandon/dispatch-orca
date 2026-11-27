// Setup check of the Dispatch skills (ST-05, issue #21): whether the agent skills Dispatch bundles
// (Dispatch#21, `dispatch-plan`, `dispatch-work`, `dispatch-board`) reach the agents Run with agent
// launches (SKILL_RUNNERS: the runners `dispatch skills` installs for that Run with agent
// offered before AG-09), and whether those copies are older than the binary. It reads
// `dispatch skills list --json` (Dispatch#22); a build from before that command calls it an unknown
// command.
//
// Only global copies count (~/.claude/skills, ~/.agents/skills). Run with agent starts each agent in
// an Orca worktree outside the workflow directory, so the project copies in the board
// (<board>/.claude/skills, …) never load there (Dispatch#31). A skill copied only into the board is
// reported as "in the board only". Install skills therefore always runs
// `dispatch skills install --global`. Update skills runs `dispatch skills update` in the board, which
// covers both scopes. Neither uses --force, so a copy the person edited is left alone (Dispatch
// reports it skipped).
//
// The check and the buttons run in the bound board's directory, when it has its dispatch.json
// (builds from before FX-12 created a board wherever they ran), so the board's copies are listed
// too. Without one, they run in a fresh empty directory, where Dispatch looks only at the global
// copies. What each answer looks like is recorded in src/fixtures-skills.ts.
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { SUPPORTED_SCHEMA, type DispatchError } from './dispatch.ts'
import type { RunnerSkillsCheck } from './protocol.ts'
import { expandHome, runProcess } from './run.ts'
import { isObject, jsonDocument, notRun, type ProbeRun } from './setup-dispatch.ts'

/** The runners whose Dispatch skills the Setup check reports, and Install and Update skills accept. */
export const SKILL_RUNNERS = ['claude', 'codex'] as const
export type SkillRunner = (typeof SKILL_RUNNERS)[number]

export function isSkillRunner(v: unknown): v is SkillRunner {
  return typeof v === 'string' && (SKILL_RUNNERS as readonly string[]).includes(v)
}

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
  runner: SkillRunner
  /** Bundled skills with no global copy for this runner: agents in worktrees do not get them. */
  missing: string[]
  /** The part of `missing` that has a copy in the board only. */
  projectOnly: string[]
  /** Global copies older than the binary (still loaded, but stale). */
  outdated: SkillLocation[]
  /** Copies Dispatch will not replace without --force: edited, unstamped or from a newer build. */
  kept: SkillLocation[]
  /** Scopes this runner has a copy in. */
  scopes: ('project' | 'global')[]
}

/**
 * What each runner Run with agent launches has, from a checked list. A skill is available to the
 * runner's agents only through a global copy that is current, outdated, modified, unmanaged or
 * newer: any copy Dispatch found there loads.
 */
export function runnerSkills(c: Extract<SkillsCheck, { status: 'checked' }>): RunnerSkills[] {
  return SKILL_RUNNERS.map((runner) => summarizeRunner(c, runner))
}

function summarizeRunner<R extends string>(c: Extract<SkillsCheck, { status: 'checked' }>, runner: R): Omit<RunnerSkills, 'runner'> & { runner: R } {
  const mine = c.locations.filter((l) => l.runner === runner && l.status !== 'missing')
  const global = mine.filter((l) => l.scope === 'global')
  const missing = c.skills.filter((s) => !global.some((l) => l.skill === s))
  return {
    runner,
    missing,
    projectOnly: missing.filter((s) => mine.some((l) => l.skill === s && l.scope === 'project')),
    outdated: global.filter((l) => l.status === 'outdated'),
    kept: global.filter((l) => l.status === 'modified' || l.status === 'unmanaged' || l.status === 'newer'),
    scopes: (['project', 'global'] as const).filter((scope) => mine.some((l) => l.scope === scope))
  }
}

/**
 * Pre-run skills verdict for one runner (AG-07, issue #22): only global copies count, since Run
 * with agent starts agents in Orca worktrees outside the workflow directory. Missing takes
 * precedence over outdated because a missing skill will not load at all.
 */
export function runnerSkillsCheck(c: SkillsCheck, runner: string): RunnerSkillsCheck {
  if (c.status === 'unsupported') return { status: 'unsupported', runner, detail: c.detail }
  if (c.status === 'error') return { status: 'error', runner, message: c.error.message }
  if (c.skills.length === 0) return { status: 'error', runner, message: 'dispatch skills list reported no bundled skills.' }
  if (!c.locations.some((l) => l.runner === runner))
    return { status: 'unsupported', runner, detail: `This dispatch build does not manage skills for ${runner}.` }
  const r = summarizeRunner(c, runner)
  const canInstall = isSkillRunner(runner)
  if (r.missing.length > 0)
    return {
      status: 'missing',
      runner,
      missing: r.missing,
      projectOnly: r.projectOnly,
      allSkills: [...c.skills],
      dispatchVersion: c.dispatchVersion,
      ...(canInstall ? {} : { canInstall: false })
    }
  if (r.outdated.length > 0)
    return {
      status: 'outdated',
      runner,
      outdated: r.outdated.map((l) => ({ skill: l.skill, installedVersion: l.installedVersion })),
      dispatchVersion: c.dispatchVersion,
      ...(canInstall ? {} : { canInstall: false })
    }
  return { status: 'present', runner, dispatchVersion: c.dispatchVersion }
}

// ----------------------------------------------------------------------------------------- actions

export type SkillsAction = 'install' | 'update'

export type SkillsActionOptions = SkillsOptions & { action: SkillsAction; runners: SkillRunner[] }

/** The outcome of Install skills or Update skills: what changed, and the copies Dispatch kept. */
export type SkillsActionResult = { ok: boolean; message: string; warnings: string[] }

/**
 * Runs `dispatch skills install --global` or `dispatch skills update` (`--json --runner <r>`) for
 * each runner, in the board's directory or, with no board, a temp directory. There, `update` covers
 * the global copies and the board's; in a temp directory it covers only the global ones.
 */
export async function runSkillsAction(options: SkillsActionOptions): Promise<SkillsActionResult> {
  const bin = expandHome(options.bin.trim() || 'dispatch')
  const board = skillsBoardDir(options.dir)
  return inDir(board, async (cwd) => {
    const counts: Record<string, number> = {}
    const warnings: string[] = []
    const done: string[] = []
    for (const runner of options.runners) {
      const argv = skillsActionArgv(options.action, runner)
      const command = `dispatch ${argv.join(' ')}`
      const run = await runProcess(bin, argv, { cwd, timeoutMs: options.timeoutMs ?? ACTION_TIMEOUT_MS, signal: options.signal })
      if (run.kind !== 'exit') return failed(notRun(run, bin, command).message, done, warnings)
      const parsed = parseSkillsAction(run)
      if (!parsed.ok) return failed(`${command}: ${parsed.message}`, done, warnings)
      for (const [k, v] of Object.entries(parsed.counts)) counts[k] = (counts[k] ?? 0) + v
      warnings.push(...parsed.warnings)
      done.push(runner)
    }
    const where = options.action === 'update' && board ? `globally and in ${board}` : 'globally'
    return { ok: true, message: `${options.action === 'install' ? 'Installed' : 'Updated'} skills for ${list(done)} ${where}: ${countWords(counts)}.`, warnings: [...new Set(warnings)] }
  })
}

/** Install always goes to the global skills folders, where agents in worktrees load them. */
export function skillsActionArgv(action: SkillsAction, runner: SkillRunner): string[] {
  return ['skills', action, '--json', '--runner', runner, ...(action === 'install' ? ['--global'] : [])]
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
