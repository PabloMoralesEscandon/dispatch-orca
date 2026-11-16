// The one way the plugin talks to Dispatch (ADR 0001): run the `dispatch` binary with an explicit
// cwd (the workflow directory holding dispatch.json), pass --json, and return the parsed document
// or a typed error. Nothing here reads or writes dispatch.json itself.
import { stat } from 'node:fs/promises'
import path from 'node:path'
import { expandHome, runProcess, type RunOutcome } from './run.ts'

export type DispatchErrorCode =
  /** The binary was not found (PATH or the configured path). */
  | 'not_installed'
  /** The binary exists but cannot be run. */
  | 'not_executable'
  /** The cwd is relative, missing or not a directory. */
  | 'invalid_cwd'
  /** The cwd holds no dispatch.json. */
  | 'no_board'
  /** Another process holds the board lock; retry shortly. */
  | 'busy'
  /** Dispatch exited non-zero for any other reason; see `stderr`. */
  | 'failed'
  /** Dispatch exited 0 but stdout is not the JSON document this plugin understands. */
  | 'bad_output'
  | 'timeout'
  | 'cancelled'

export type DispatchError = {
  code: DispatchErrorCode
  message: string
  /** The command line, for the panel and logs: `dispatch status --json`. */
  command: string
  exitCode?: number
  stderr?: string
}

export type DispatchResult<T> = { ok: true; value: T } | { ok: false; error: DispatchError }

export type DispatchOptions = {
  /** Command or path of the binary (the `dispatchPath` setting); `~` expands. */
  bin: string
  /** Absolute workflow directory. */
  cwd: string
  timeoutMs?: number
  signal?: AbortSignal
}

/** Task states as Dispatch's JSON output contract (schema_version 1) names them. */
export const TASK_STATES = ['proposed', 'ready', 'blocked', 'doing', 'review', 'done', 'paused'] as const
export type TaskState = (typeof TASK_STATES)[number]

/** The parts of the version 1 envelope the plugin reads; Dispatch may add fields. */
export type DispatchEnvelope = {
  schema_version: 1
  command: string
  board: { name: string; repo_path: string; groups: unknown[] }
  summary: { total: number; returned: number; states: Record<TaskState, number> }
  tasks: unknown[]
  warnings: { code: string; message: string; task_id: string | null; agent: string | null }[]
}

export const SUPPORTED_SCHEMA = 1
const DEFAULT_TIMEOUT_MS = 30_000

/**
 * Runs `dispatch <args> [--json]` in `options.cwd`. With `json` (the default) stdout must be one
 * Dispatch JSON envelope; without it (commands that do not take --json yet, such as `init`) the
 * value is the trimmed stdout.
 */
export async function runDispatch(
  args: readonly string[],
  options: DispatchOptions,
  { json = true }: { json?: boolean } = {}
): Promise<DispatchResult<unknown>> {
  const bin = expandHome(options.bin.trim() || 'dispatch')
  const argv = json ? [...args, '--json'] : [...args]
  const command = ['dispatch', ...argv].join(' ')
  const fail = (code: DispatchErrorCode, message: string, extra: Partial<DispatchError> = {}) =>
    ({ ok: false, error: { code, message, command, ...extra } }) as const

  const cwdProblem = await checkCwd(options.cwd)
  if (cwdProblem) return fail('invalid_cwd', cwdProblem)

  const outcome = await runProcess(bin, argv, {
    cwd: options.cwd,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    signal: options.signal
  })
  return classify(outcome, bin, json, fail)
}

function classify(
  outcome: RunOutcome,
  bin: string,
  json: boolean,
  fail: (code: DispatchErrorCode, message: string, extra?: Partial<DispatchError>) => {
    ok: false
    error: DispatchError
  }
): DispatchResult<unknown> {
  switch (outcome.kind) {
    case 'cancelled':
      return fail('cancelled', 'Cancelled.')
    case 'timeout':
      return fail('timeout', 'Dispatch did not answer in time.', { stderr: outcome.stderr.trim() })
    case 'spawn_error':
      if (outcome.errno === 'ENOENT')
        return fail('not_installed', `Could not find the dispatch binary (${bin}). Install Dispatch or set its path in Settings.`)
      if (outcome.errno === 'EACCES')
        return fail('not_executable', `The dispatch binary (${bin}) is not executable.`)
      return fail('failed', `Could not run dispatch: ${outcome.message}`)
    case 'exit': {
      const stderr = outcome.stderr.trim()
      if (outcome.code !== 0) {
        const text = stderr || outcome.stdout.trim()
        const extra = { exitCode: outcome.code, stderr: text }
        if (/no dispatch board in this directory/i.test(text))
          return fail('no_board', 'There is no dispatch.json in this directory.', extra)
        if (/retry shortly/i.test(text)) return fail('busy', 'The board is being updated; retry shortly.', extra)
        return fail('failed', text || `dispatch exited with status ${outcome.code}.`, extra)
      }
      if (!json) return { ok: true, value: outcome.stdout.trim() }
      return parseEnvelope(outcome.stdout, fail)
    }
  }
}

function parseEnvelope(
  stdout: string,
  fail: (code: DispatchErrorCode, message: string) => { ok: false; error: DispatchError }
): DispatchResult<unknown> {
  let doc: unknown
  try {
    doc = JSON.parse(stdout)
  } catch {
    return fail('bad_output', 'Dispatch did not print JSON. It may be too old for this plugin.')
  }
  if (!isObject(doc) || typeof doc.schema_version !== 'number')
    return fail('bad_output', 'Dispatch printed JSON without a schema_version.')
  if (doc.schema_version !== SUPPORTED_SCHEMA)
    return fail(
      'bad_output',
      `Dispatch JSON schema_version ${doc.schema_version} is not supported (expected ${SUPPORTED_SCHEMA}).`
    )
  return { ok: true, value: doc }
}

/** `dispatch status --json` in the workflow directory: the board, its counts and warnings. */
export function dispatchStatus(options: DispatchOptions): Promise<DispatchResult<DispatchEnvelope>> {
  return readTaskEnvelope(['status'], options)
}

/**
 * `dispatch list all --json`: every task, done ones included, in board order, and the complete
 * group list. The task objects are left as Dispatch printed them; src/board.ts reads them.
 */
export function dispatchListAll(options: DispatchOptions): Promise<DispatchResult<DispatchEnvelope>> {
  return readTaskEnvelope(['list', 'all'], options)
}

/** Runs a read command that prints the task envelope and checks the parts every caller reads. */
async function readTaskEnvelope(args: string[], options: DispatchOptions): Promise<DispatchResult<DispatchEnvelope>> {
  const command = ['dispatch', ...args, '--json'].join(' ')
  const result = await runDispatch(args, options)
  if (!result.ok) return result
  const doc = result.value as Record<string, unknown>
  const board = doc.board
  const summary = doc.summary
  if (!isObject(board) || typeof board.repo_path !== 'string' || !isObject(summary) || !isObject(summary.states))
    return { ok: false, error: { code: 'bad_output', message: `${command} is missing board or summary.`, command } }
  const states = {} as Record<TaskState, number>
  for (const s of TASK_STATES) states[s] = numberOr(summary.states[s], 0)
  return {
    ok: true,
    value: {
      schema_version: 1,
      command: String(doc.command ?? args[0]),
      board: {
        name: typeof board.name === 'string' ? board.name : '',
        repo_path: board.repo_path,
        groups: Array.isArray(board.groups) ? board.groups : []
      },
      summary: {
        total: numberOr(summary.total, 0),
        returned: numberOr(summary.returned, 0),
        states
      },
      tasks: Array.isArray(doc.tasks) ? doc.tasks : [],
      warnings: Array.isArray(doc.warnings) ? (doc.warnings as DispatchEnvelope['warnings']) : []
    }
  }
}

/**
 * `dispatch init <repoPath>` in the workflow directory. `init` does not take --json yet
 * (PabloMoralesEscandon/Dispatch#3), so success is exit 0 and the value is its text. It leaves an
 * existing dispatch.json alone.
 */
export async function dispatchInit(repoPath: string, options: DispatchOptions): Promise<DispatchResult<string>> {
  const result = await runDispatch(['init', repoPath], options, { json: false })
  return result.ok ? { ok: true, value: String(result.value) } : result
}

async function checkCwd(cwd: string): Promise<string | null> {
  if (!cwd || !path.isAbsolute(cwd)) return `The board directory must be an absolute path (got "${cwd}").`
  try {
    const s = await stat(cwd)
    return s.isDirectory() ? null : `${cwd} is not a directory.`
  } catch {
    return `${cwd} does not exist.`
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function numberOr(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}
