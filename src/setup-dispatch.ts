// Setup check for the dispatch binary (ST-01, issue #21): where it is, its version, and which of
// the features the plugin uses it has. Features are probed, not read off the version: builds from
// before `dispatch --version` (Dispatch#22) have no version to compare.
//
// Every probe is a command that stops before it reaches a board (a usage error, help text, or "no
// board here"), and all run in a fresh empty directory, so a probe cannot change or lock a board.
// What each build answers was recorded in src/fixtures-setup.ts.
import { existsSync } from 'node:fs'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { DispatchError } from './dispatch.ts'
import { expandHome, runProcess, type RunOutcome } from './run.ts'

export const DISPATCH_FEATURES = ['json_reads', 'json_mutations', 'workspace_adopt', 'issue_links'] as const
export type DispatchFeature = (typeof DISPATCH_FEATURES)[number]

/** `unknown`: the probe's answer was not one this recognises; the real command will say. */
export type FeatureState = 'yes' | 'no' | 'unknown'

export type FeatureInfo = {
  label: string
  /** The command run to find out. */
  probe: string
  /** The Dispatch change that added it, for the "update Dispatch" message. */
  dispatchIssue: string
  /** What in the panel needs it, so Setup can say what a missing feature turns off. */
  needs: string
}

export const FEATURE_INFO: Record<DispatchFeature, FeatureInfo> = {
  json_reads: {
    label: 'JSON reads',
    probe: 'dispatch status --json',
    dispatchIssue: 'PabloMoralesEscandon/Dispatch#2',
    needs: 'the board, the task inspector and every action'
  },
  json_mutations: {
    label: 'JSON mutation results',
    probe: 'dispatch start --json',
    dispatchIssue: 'PabloMoralesEscandon/Dispatch#3',
    needs: 'the task actions (start, finish, review, edit, …) and Run with agent'
  },
  workspace_adopt: {
    label: 'workspace adopt',
    probe: 'dispatch workspace --help',
    dispatchIssue: 'PabloMoralesEscandon/Dispatch#4',
    needs: 'Run with agent'
  },
  issue_links: {
    label: 'issue links',
    probe: 'dispatch task --help',
    dispatchIssue: 'PabloMoralesEscandon/Dispatch#1',
    needs: 'Link issue, Unlink issue and New task with an issue'
  }
}

export type FeatureResult = { state: FeatureState; detail: string }

export type DispatchBinaryCheck =
  | {
      status: 'missing'
      /** The setting as given, `~` expanded. */
      bin: string
      source: BinSource
      /** `not_installed`, `not_executable`, or `failed`/`timeout` when `--version` could not run at all. */
      error: DispatchError
    }
  | {
      status: 'found'
      bin: string
      source: BinSource
      /** The file run: `bin` itself for a path, else the first match on PATH (null if not seen there). */
      path: string | null
      /** From `dispatch --version`; null for a build from before it. */
      version: string | null
      features: Record<DispatchFeature, FeatureResult>
      /** Every feature is `yes`. */
      ok: boolean
    }

/** `setting`: the dispatchPath setting names a file. `path`: a bare command looked up on PATH. */
export type BinSource = 'setting' | 'path'

export type CheckOptions = {
  /** The dispatchPath setting. */
  bin: string
  /** Where to run the probes; default a fresh empty temp directory, removed afterwards. */
  dir?: string
  /** PATH to look a bare command up in; default the worker's. */
  envPath?: string
  timeoutMs?: number
  signal?: AbortSignal
}

const PROBE_TIMEOUT_MS = 10_000

/** The probes, each as the argv run and the parser of what came back. */
const PROBES: Record<DispatchFeature, { argv: string[]; parse: (run: ProbeRun) => FeatureResult }> = {
  json_reads: { argv: ['status', '--json'], parse: parseReadsProbe },
  json_mutations: { argv: ['start', '--json'], parse: parseMutationsProbe },
  workspace_adopt: { argv: ['workspace', '--help'], parse: parseAdoptProbe },
  issue_links: { argv: ['task', '--help'], parse: parseIssueProbe }
}

/** One finished probe: exit code and both streams. */
export type ProbeRun = { code: number; stdout: string; stderr: string }

export async function checkDispatchBinary(options: CheckOptions): Promise<DispatchBinaryCheck> {
  const bin = expandHome(options.bin.trim() || 'dispatch')
  const source: BinSource = bin.includes('/') ? 'setting' : 'path'
  const ownDir = !options.dir
  const dir = options.dir ?? (await mkdtemp(path.join(tmpdir(), 'dispatch-orca-setup-')))
  const run = (argv: string[]) =>
    runProcess(bin, argv, { cwd: dir, timeoutMs: options.timeoutMs ?? PROBE_TIMEOUT_MS, signal: options.signal })
  try {
    const versionRun = await run(['--version'])
    if (versionRun.kind !== 'exit') return { status: 'missing', bin, source, error: notRun(versionRun, bin, 'dispatch --version') }
    const runs = await Promise.all(DISPATCH_FEATURES.map((f) => run(PROBES[f].argv)))
    const features = {} as Record<DispatchFeature, FeatureResult>
    DISPATCH_FEATURES.forEach((f, i) => {
      const r = runs[i]
      features[f] =
        r.kind === 'exit'
          ? PROBES[f].parse(r)
          : { state: 'unknown', detail: `${FEATURE_INFO[f].probe} did not finish (${r.kind}).` }
    })
    return {
      status: 'found',
      bin,
      source,
      path: source === 'setting' ? bin : await findOnPath(bin, options.envPath ?? envPath()),
      version: parseVersion(versionRun),
      features,
      ok: DISPATCH_FEATURES.every((f) => features[f].state === 'yes')
    }
  } finally {
    if (ownDir) await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

/** `dispatch 0.1.0` → `0.1.0`. A build from before `--version` calls it an unknown command: null. */
export function parseVersion(run: ProbeRun): string | null {
  if (run.code !== 0) return null
  const m = /^dispatch\s+(\S+)\s*$/m.exec(run.stdout)
  return m ? m[1] : null
}

/**
 * `status --json` with no board. A build with JSON reads accepts the flag and then finds no board:
 * the `board_missing` error document, or before coded read errors (Dispatch#12) the text "No
 * dispatch board". A build from before JSON output prints `Usage: dispatch status`.
 */
export function parseReadsProbe(run: ProbeRun): FeatureResult {
  const doc = jsonDocument(run.stderr) ?? jsonDocument(run.stdout)
  if (doc && typeof doc.schema_version === 'number') return { state: 'yes', detail: 'Answers reads as JSON.' }
  const text = `${run.stdout}\n${run.stderr}`
  if (/no dispatch board in this directory/i.test(text)) return { state: 'yes', detail: 'Takes --json on reads.' }
  if (/^usage: dispatch status\b/im.test(text) || /unknown .*option: --json/i.test(text))
    return { state: 'no', detail: 'Does not take --json on status: this build predates JSON output.' }
  return { state: 'unknown', detail: unrecognised(run) }
}

/**
 * `start --json` with no task id. A build with JSON mutation results reports the usage error as a
 * JSON document (code `usage`) on stderr; an older one prints the usage as text.
 */
export function parseMutationsProbe(run: ProbeRun): FeatureResult {
  const doc = jsonDocument(run.stderr) ?? jsonDocument(run.stdout)
  if (doc && typeof doc.schema_version === 'number' && isObject(doc.error))
    return { state: 'yes', detail: 'Reports mutation results and errors as JSON.' }
  const text = `${run.stdout}\n${run.stderr}`
  if (/^usage: dispatch start\b/im.test(text) || /unknown .*option: --json/i.test(text))
    return { state: 'no', detail: 'Reports mutations as text: this build predates JSON mutation results.' }
  return { state: 'unknown', detail: unrecognised(run) }
}

/** The workspace usage lists `workspace adopt` (Dispatch#4), or lists `workspace create` without it. */
export function parseAdoptProbe(run: ProbeRun): FeatureResult {
  const text = `${run.stdout}\n${run.stderr}`
  if (/workspace adopt/.test(text)) return { state: 'yes', detail: 'Has workspace adopt.' }
  if (/workspace create/.test(text)) return { state: 'no', detail: 'The workspace usage has no adopt: this build predates it.' }
  return { state: 'unknown', detail: unrecognised(run) }
}

/** The task usage shows `--issue` on task add/edit (Dispatch#1), or shows `task add` without it. */
export function parseIssueProbe(run: ProbeRun): FeatureResult {
  const text = `${run.stdout}\n${run.stderr}`
  if (/--issue\b/.test(text) && /--clear-issue\b/.test(text)) return { state: 'yes', detail: 'task add and task edit take --issue.' }
  if (/dispatch task add\b/.test(text)) return { state: 'no', detail: 'The task usage has no --issue: this build predates issue links.' }
  return { state: 'unknown', detail: unrecognised(run) }
}

/** Why `command` (run as `bin`) gave no answer, from a run that did not exit. The doctor check shares it. */
export function notRun(outcome: Exclude<RunOutcome, { kind: 'exit' }>, bin: string, command: string): DispatchError {
  switch (outcome.kind) {
    case 'spawn_error':
      if (outcome.errno === 'ENOENT')
        return { code: 'not_installed', command, message: `Could not find the dispatch binary (${bin}). Install Dispatch or set its path in Settings.` }
      if (outcome.errno === 'EACCES')
        return { code: 'not_executable', command, message: `The dispatch binary (${bin}) is not executable.` }
      return { code: 'failed', command, message: `Could not run dispatch: ${outcome.message}` }
    case 'timeout':
      return { code: 'timeout', command, message: `${command} did not answer in time.`, stderr: outcome.stderr.trim() }
    case 'cancelled':
      return { code: 'cancelled', command, message: 'Cancelled.' }
  }
}

/** The first file named `bin` in a PATH entry. */
export async function findOnPath(bin: string, searchPath: string): Promise<string | null> {
  for (const entry of searchPath.split(':')) {
    if (!entry || !path.isAbsolute(entry)) continue
    const candidate = path.join(entry, bin)
    if (!existsSync(candidate)) continue
    try {
      if ((await stat(candidate)).isFile()) return candidate
    } catch {
      // Gone or unreadable; try the next entry.
    }
  }
  return null
}

function envPath(): string {
  return process.env.PATH ?? ''
}

function unrecognised(run: ProbeRun): string {
  const text = (run.stderr.trim() || run.stdout.trim()).split('\n')[0] ?? ''
  return `Unrecognised answer (exit ${run.code})${text ? `: ${text.slice(0, 200)}` : ''}.`
}

export function jsonDocument(text: string): Record<string, unknown> | null {
  const t = text.trim()
  if (!t.startsWith('{')) return null
  try {
    const doc = JSON.parse(t) as unknown
    return isObject(doc) ? doc : null
  } catch {
    return null
  }
}

export function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
