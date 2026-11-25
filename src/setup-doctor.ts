// Setup check of board health (ST-02, issue #21): the warnings `dispatch doctor --json` reports for
// a bound board, plus a missing CLAUDE.md, which doctor does not report (it checks only AGENTS.md
// for presence; `dispatch init` writes both). A build from before `doctor --json` (Dispatch 913c26f)
// refuses the flag with its usage line; the check then reads the text report of plain `doctor`.
//
// Doctor only reads the board. The check stats the workflow directory for dispatch.json first and
// does not run doctor without one: builds from before FX-12 created a board wherever they ran.
// What each build answers was recorded in src/fixtures-doctor.ts.
import { existsSync } from 'node:fs'
import path from 'node:path'
import { checkCwd, SUPPORTED_SCHEMA, type DispatchError } from './dispatch.ts'
import { expandHome, runProcess, type RunOutcome } from './run.ts'
import type { ProbeRun } from './setup-dispatch.ts'

export type DoctorWarning = {
  /**
   * Doctor's machine-stable kind (`agents_md_missing`, `skills_missing`, …), the plugin's own
   * `claude_md_missing`, or null for a text-report warning this does not recognise.
   */
  kind: string | null
  /** The task, agent, workspace, skill, shell or file the warning is about, if any. */
  subject: string | null
  message: string
  /** Doctor's fix hint: a command or what to do. */
  fix: string | null
  /** Matters only in a terminal (shell completions, the workflow `dispatch` entry), not to the panel or its agents. */
  shellOnly: boolean
}

export type BoardDoctorCheck =
  | {
      status: 'checked'
      /** `json`: `doctor --json`. `text`: an older build's text report, so most kinds are null. */
      format: 'json' | 'text'
      /** False when doctor could not load the board (`board_load_failed`). */
      boardLoaded: boolean
      warnings: DoctorWarning[]
      /** No warning other than shell-only ones. */
      ok: boolean
    }
  | { status: 'error'; error: DispatchError }

export type DoctorOptions = {
  /** The dispatchPath setting. */
  bin: string
  /** The bound workflow directory (absolute). */
  cwd: string
  timeoutMs?: number
  signal?: AbortSignal
}

const DOCTOR_TIMEOUT_MS = 30_000

/** Kinds that concern only someone using dispatch in a shell. */
const SHELL_ONLY_KINDS = new Set([
  'completion_home_unset',
  'completion_missing',
  'workflow_entry_missing',
  'workflow_entry_unexpected_type'
])

const CLAUDE_MD_MISSING: DoctorWarning = {
  kind: 'claude_md_missing',
  subject: 'CLAUDE.md',
  message: 'CLAUDE.md missing in workflow directory',
  fix: 'add the board rules for Claude Code agents (dispatch init writes CLAUDE.md on a new board)',
  shellOnly: false
}

export async function checkBoardDoctor(options: DoctorOptions): Promise<BoardDoctorCheck> {
  const bin = expandHome(options.bin.trim() || 'dispatch')
  const command = 'dispatch doctor --json'
  const cwdProblem = await checkCwd(options.cwd)
  if (cwdProblem) return { status: 'error', error: { code: 'invalid_cwd', command, message: cwdProblem } }
  if (!existsSync(path.join(options.cwd, 'dispatch.json')))
    return { status: 'error', error: { code: 'no_board', command, message: 'There is no dispatch.json in this directory.' } }

  const run = (argv: string[]) =>
    runProcess(bin, argv, { cwd: options.cwd, timeoutMs: options.timeoutMs ?? DOCTOR_TIMEOUT_MS, signal: options.signal })
  const jsonRun = await run(['doctor', '--json'])
  if (jsonRun.kind !== 'exit') return { status: 'error', error: notRun(jsonRun, bin, command) }
  const fromJson = parseDoctorJson(jsonRun)
  const format = fromJson.kind === 'no_json' ? 'text' : 'json'
  let parsed: TextParse
  if (fromJson.kind === 'no_json') {
    const textRun = await run(['doctor'])
    if (textRun.kind !== 'exit') return { status: 'error', error: notRun(textRun, bin, 'dispatch doctor') }
    parsed = parseDoctorText(textRun)
  } else {
    parsed = fromJson
  }
  if (parsed.kind === 'error')
    return { status: 'error', error: { ...parsed.error, command: format === 'json' ? command : 'dispatch doctor' } }

  const warnings = [...parsed.warnings]
  if (parsed.boardLoaded && !existsSync(path.join(options.cwd, 'CLAUDE.md'))) warnings.push(CLAUDE_MD_MISSING)
  return {
    status: 'checked',
    format,
    boardLoaded: parsed.boardLoaded,
    warnings,
    ok: warnings.every((w) => w.shellOnly)
  }
}

export type DoctorParse =
  | { kind: 'report'; boardLoaded: boolean; warnings: DoctorWarning[] }
  /** The build refused `--json` on doctor: read its text report instead. */
  | { kind: 'no_json' }
  | { kind: 'error'; error: Omit<DispatchError, 'command'> }

/** What the text report can answer: no `no_json`. */
export type TextParse = Exclude<DoctorParse, { kind: 'no_json' }>

/**
 * A `doctor --json` run. The report is on stdout, exit 0 with the board loaded or exit 1 with only
 * `board_load_failed`. A usage error is a JSON error document on stderr; a build from before
 * `doctor --json` prints `Usage: dispatch doctor` as text.
 */
export function parseDoctorJson(run: ProbeRun): DoctorParse {
  const doc = jsonDocument(run.stdout)
  if (doc && Array.isArray(doc.checks)) {
    if (doc.schema_version !== SUPPORTED_SCHEMA)
      return badOutput(`Dispatch doctor JSON schema_version ${String(doc.schema_version)} is not supported (expected ${SUPPORTED_SCHEMA}).`, run)
    const warnings: DoctorWarning[] = []
    for (const c of doc.checks) {
      if (!isObject(c) || c.status !== 'warn') continue
      const kind = stringOr(c.kind)
      const subject = stringOr(c.subject)
      warnings.push(warning(kind, subject, stringOr(c.message) ?? kind ?? 'warning', stringOr(c.fix)))
    }
    return { kind: 'report', boardLoaded: isObject(doc.board), warnings }
  }
  const err = jsonDocument(run.stderr)
  if (err && isObject(err.error) && typeof err.error.message === 'string')
    return { kind: 'error', error: { code: 'failed', message: err.error.message, exitCode: run.code, stderr: run.stderr.trim() } }
  if (/^usage: dispatch doctor\s*$/im.test(`${run.stdout}\n${run.stderr}`)) return { kind: 'no_json' }
  return badOutput('Dispatch doctor did not print its JSON report.', run)
}

/**
 * Plain `doctor` from a build before `doctor --json`: `[ok] <message>` and `[warn] <message>` lines,
 * each warning optionally followed by an indented `fix: <hint>`, then `Summary: N warnings`. Text
 * has no kinds; the few the check acts on are recognised by their message.
 */
export function parseDoctorText(run: ProbeRun): TextParse {
  const lines = run.stdout.split('\n')
  if (!lines.some((l) => /^Summary: \d+ warnings?$/.test(l)))
    return badOutput('Dispatch doctor did not print its report.', run)
  const warnings: DoctorWarning[] = []
  let boardLoaded = true
  for (let i = 0; i < lines.length; i++) {
    const m = /^\[warn\] (.*)$/.exec(lines[i])
    if (!m) continue
    const fixLine = /^\s+fix: (.*)$/.exec(lines[i + 1] ?? '')
    const { kind, subject } = textKind(m[1])
    if (kind === 'board_load_failed') boardLoaded = false
    warnings.push(warning(kind, subject, m[1], fixLine ? fixLine[1] : null))
  }
  return { kind: 'report', boardLoaded, warnings }
}

/** Kinds read off text-report messages, worded as Dispatch words them in both formats. */
function textKind(message: string): { kind: string | null; subject: string | null } {
  if (message === 'could not load Dispatch board') return { kind: 'board_load_failed', subject: null }
  if (message === 'AGENTS.md missing in workflow directory') return { kind: 'agents_md_missing', subject: null }
  if (message === 'no dispatch executable in workflow directory') return { kind: 'workflow_entry_missing', subject: null }
  const completion = /^(\w+) completion (?:installed at|not installed)/.exec(message)
  if (completion) return { kind: 'completion_missing', subject: completion[1] }
  return { kind: null, subject: null }
}

function warning(kind: string | null, subject: string | null, message: string, fix: string | null): DoctorWarning {
  return { kind, subject, message: reword(kind, subject, message), fix, shellOnly: kind !== null && SHELL_ONLY_KINDS.has(kind) }
}

/**
 * Dispatch words a missing completion with the "installed" message (`fish completion installed at
 * <path>`, as of b6818f5); say what is wrong instead.
 */
function reword(kind: string | null, subject: string | null, message: string): string {
  const m = /^(\w+) completion installed at (.+)$/.exec(message)
  if (kind === 'completion_missing' && m) return `${subject ?? m[1]} completion not installed (expected at ${m[2]})`
  return message
}

function notRun(outcome: Exclude<RunOutcome, { kind: 'exit' }>, bin: string, command: string): DispatchError {
  switch (outcome.kind) {
    case 'spawn_error':
      if (outcome.errno === 'ENOENT')
        return { code: 'not_installed', command, message: `Could not find the dispatch binary (${bin}). Install Dispatch or set its path in Settings.` }
      if (outcome.errno === 'EACCES') return { code: 'not_executable', command, message: `The dispatch binary (${bin}) is not executable.` }
      return { code: 'failed', command, message: `Could not run dispatch: ${outcome.message}` }
    case 'timeout':
      return { code: 'timeout', command, message: 'dispatch doctor did not answer in time.', stderr: outcome.stderr.trim() }
    case 'cancelled':
      return { code: 'cancelled', command, message: 'Cancelled.' }
  }
}

function badOutput(message: string, run: ProbeRun): TextParse {
  return { kind: 'error', error: { code: 'bad_output', message, exitCode: run.code, stderr: (run.stderr.trim() || run.stdout.trim()).slice(0, 500) } }
}

function stringOr(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}

function jsonDocument(text: string): Record<string, unknown> | null {
  const t = text.trim()
  if (!t.startsWith('{')) return null
  try {
    const doc = JSON.parse(t) as unknown
    return isObject(doc) ? doc : null
  } catch {
    return null
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
