// The one way the plugin talks to Dispatch (ADR 0001): run the `dispatch` binary with an explicit
// cwd (the workflow directory holding dispatch.json), pass --json, and return the parsed document
// or a typed error. Nothing here reads or writes dispatch.json itself.
import { stat } from 'node:fs/promises'
import path from 'node:path'
import { parseActionResult } from './actions.ts'
import type { ActionResult } from './protocol.ts'
import { expandHome, runProcess, type RunOutcome } from './run.ts'
import { parseAdoptProbe } from './setup-dispatch.ts'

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
  /** A mutation Dispatch refused with a JSON error document; its own code is in `reason`. */
  | 'rejected'
  /** The binary does not take --json on this mutation: it predates Dispatch#10. Nothing changed. */
  | 'json_unsupported'
  /** The binary does not know `--issue` / `--clear-issue`: it predates issue links (Dispatch#1). Nothing changed. */
  | 'issue_unsupported'

export type DispatchError = {
  code: DispatchErrorCode
  message: string
  /** The command line, for the panel and logs: `dispatch status --json`. */
  command: string
  exitCode?: number
  stderr?: string
  /** For `rejected`: Dispatch's error code (`invalid_state`, `has_dependents`, …). */
  reason?: string
  /** For `rejected`: the task Dispatch named, if any. */
  taskId?: string | null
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

/** The version 1 envelope of `dispatch workspace list --json`. */
export type DispatchWorkspaceEnvelope = {
  schema_version: 1
  command: string
  board: { name: string; repo_path: string }
  summary: { total: number; returned: number; active: number; removed: number }
  workspaces: unknown[]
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

/**
 * Runs a mutating command with --json (Dispatch#10, ADR 0008). Success is the task envelope plus a
 * `result` object. A failure Dispatch reports is a JSON error document on stderr: `board_locked`
 * becomes `busy`, `board_missing` `no_board`, anything else `rejected` with Dispatch's code in
 * `reason`. A binary from before #10 refuses `--json` on mutations with a usage line and changes
 * nothing; that is `json_unsupported`, so the panel can say to update Dispatch. One from before
 * issue links (Dispatch#1) refuses `--issue` the same way: `issue_unsupported`.
 */
export async function runMutation(args: readonly string[], options: DispatchOptions): Promise<DispatchResult<ActionResult>> {
  const done = await runMutationDocument(args, options)
  return done.ok ? { ok: true, value: done.value.result } : done
}

/**
 * `runMutation`, also answering the whole envelope: `workspace adopt` reports its record (the
 * sequence it covers) in `workspaces`, which the result alone does not carry.
 */
export async function runMutationDocument(
  args: readonly string[],
  options: DispatchOptions
): Promise<DispatchResult<{ result: ActionResult; doc: Record<string, unknown> }>> {
  const bin = expandHome(options.bin.trim() || 'dispatch')
  const argv = [...args, '--json']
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
  if (outcome.kind === 'exit' && outcome.code !== 0) {
    const stderr = outcome.stderr.trim()
    const doc = errorDocument(stderr)
    // A build without issue links says so as text, or (with JSON results) as a `usage` error document.
    if (NO_ISSUE_FLAG.test(doc?.code === 'usage' ? doc.message : doc ? '' : stderr))
      return fail(
        'issue_unsupported',
        `This dispatch (${bin}) does not know issue links, so it cannot run "${commandName(args)}" with an issue. Update Dispatch to a build with issue links (PabloMoralesEscandon/Dispatch#1), or run the command in a terminal. Nothing was changed.`,
        { exitCode: outcome.code, stderr }
      )
    if (doc) {
      const extra = { exitCode: outcome.code, stderr, taskId: doc.taskId }
      if (doc.code === 'board_locked') return fail('busy', 'The board is being updated; retry shortly.', extra)
      if (doc.code === 'board_missing') return fail('no_board', 'There is no dispatch.json in this directory.', extra)
      return fail('rejected', doc.message, { ...extra, reason: doc.code })
    }
    if (/--json|^usage:/im.test(stderr))
      return fail(
        'json_unsupported',
        `This dispatch (${bin}) does not report results as JSON for "${commandName(args)}", so the panel cannot run it. Update Dispatch to a build with JSON mutation results (PabloMoralesEscandon/Dispatch#10), or run the command in a terminal. Nothing was changed.`,
        { exitCode: outcome.code, stderr }
      )
  }
  const result = classify(outcome, bin, true, fail)
  if (!result.ok) return result
  const doc = result.value as Record<string, unknown>
  const parsed = parseActionResult(doc.result, command, doc.tasks)
  if (!parsed)
    return fail(
      'bad_output',
      'Dispatch printed no result for this change. It may be too old for panel actions; check the board before trying again.'
    )
  return { ok: true, value: { result: parsed, doc } }
}

/**
 * Whether this dispatch has `workspace adopt` (Dispatch#4), read from `dispatch workspace --help`
 * before a run creates anything. A build whose workspace usage lists `workspace create` but not
 * `adopt` predates it; anything else (a usage text this does not recognise) is left to the real
 * command, whose error is shown. The Setup check reads the same text (src/setup-dispatch.ts).
 */
export async function dispatchKnowsAdopt(options: DispatchOptions): Promise<DispatchResult<boolean>> {
  const bin = expandHome(options.bin.trim() || 'dispatch')
  const command = 'dispatch workspace --help'
  const cwdProblem = await checkCwd(options.cwd)
  if (cwdProblem) return { ok: false, error: { code: 'invalid_cwd', message: cwdProblem, command } }
  const outcome = await runProcess(bin, ['workspace', '--help'], { cwd: options.cwd, timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS, signal: options.signal })
  if (outcome.kind !== 'exit') return classify(outcome, bin, false, (code, message, extra = {}) => ({ ok: false, error: { code, message, command, ...extra } })) as DispatchResult<boolean>
  return { ok: true, value: parseAdoptProbe(outcome).state !== 'no' }
}

/** What a Dispatch from before issue links (Dispatch#1) says to `--issue` and `--clear-issue`. */
const NO_ISSUE_FLAG = /^Unknown task (?:edit )?option: --(?:clear-)?issue$/m

/** `task add`, `dep remove`, `start`: the command words Dispatch names a mutation by. */
function commandName(args: readonly string[]): string {
  return args.slice(0, ['task', 'group', 'dep', 'workspace', 'commit'].includes(args[0]) ? 2 : 1).join(' ')
}

/** `{schema_version, command, error: {code, message, task_id}}`, possibly followed by text warnings. */
function errorDocument(stderr: string): { code: string; message: string; taskId: string | null } | null {
  if (!stderr.startsWith('{')) return null
  const candidates = [stderr, stderr.slice(0, stderr.lastIndexOf('}') + 1)]
  for (const text of candidates) {
    try {
      const doc = JSON.parse(text) as unknown
      if (!isObject(doc) || !isObject(doc.error) || typeof doc.error.code !== 'string') continue
      const e = doc.error
      return {
        code: e.code as string,
        message: typeof e.message === 'string' && e.message ? e.message : `Dispatch refused: ${String(e.code)}`,
        taskId: typeof e.task_id === 'string' ? e.task_id : null
      }
    } catch {
      // Not this candidate.
    }
  }
  return null
}

/**
 * `dispatch show <id> --json`: the task as a one-element `tasks`. A read command, so its errors
 * are text; "No task with id" becomes `rejected` with reason `task_not_found`.
 */
export async function dispatchShow(id: string, options: DispatchOptions): Promise<DispatchResult<DispatchEnvelope>> {
  const result = await readTaskEnvelope(['show', id], options)
  if (!result.ok && result.error.code === 'failed' && /no task with id/i.test(result.error.stderr ?? ''))
    return { ok: false, error: { ...result.error, code: 'rejected', reason: 'task_not_found', taskId: id } }
  return result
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

/**
 * `dispatch workspace list --json`: every workspace record Dispatch tracks for this board.
 * Older Dispatch builds before JSON workspace output (Dispatch#2) refuse `--json` with a usage
 * line (reported as `json_unsupported`) or print text (`bad_output`).
 */
export async function dispatchWorkspaceList(options: DispatchOptions): Promise<DispatchResult<DispatchWorkspaceEnvelope>> {
  const bin = expandHome(options.bin.trim() || 'dispatch')
  const argv = ['workspace', 'list', '--json']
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
  if (outcome.kind === 'exit' && outcome.code !== 0) {
    const stderr = outcome.stderr.trim()
    const doc = errorDocument(stderr)
    if (doc) {
      const extra = { exitCode: outcome.code, stderr, taskId: doc.taskId }
      if (doc.code === 'board_locked') return fail('busy', 'The board is being updated; retry shortly.', extra)
      if (doc.code === 'board_missing') return fail('no_board', 'There is no dispatch.json in this directory.', extra)
      if (doc.code === 'usage' && /--json|workspace list/i.test(doc.message))
        return fail(
          'json_unsupported',
          `This dispatch (${bin}) does not print workspaces as JSON ("workspace list --json"). Update Dispatch to a newer build (PabloMoralesEscandon/Dispatch#2).`,
          extra
        )
      return fail('rejected', doc.message, { ...extra, reason: doc.code })
    }
    if (/--json|^usage:/im.test(stderr))
      return fail(
        'json_unsupported',
        `This dispatch (${bin}) does not print workspaces as JSON ("workspace list --json"). Update Dispatch to a newer build (PabloMoralesEscandon/Dispatch#2).`,
        { exitCode: outcome.code, stderr }
      )
  }
  const result = classify(outcome, bin, true, fail)
  if (!result.ok) return result
  const doc = result.value as Record<string, unknown>
  const board = doc.board
  const summary = doc.summary
  if (!isObject(board) || typeof board.repo_path !== 'string' || !Array.isArray(doc.workspaces))
    return fail('bad_output', `${command} is missing board or workspaces.`)
  return {
    ok: true,
    value: {
      schema_version: 1,
      command: String(doc.command ?? 'workspace list'),
      board: {
        name: typeof board.name === 'string' ? board.name : '',
        repo_path: board.repo_path
      },
      summary: {
        total: isObject(summary) ? numberOr(summary.total, doc.workspaces.length) : doc.workspaces.length,
        returned: isObject(summary) ? numberOr(summary.returned, doc.workspaces.length) : doc.workspaces.length,
        active: isObject(summary) ? numberOr(summary.active, 0) : 0,
        removed: isObject(summary) ? numberOr(summary.removed, 0) : 0
      },
      workspaces: doc.workspaces
    }
  }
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

/** Why `cwd` cannot be a board directory (relative, missing, not a directory), or null. */
export async function checkCwd(cwd: string): Promise<string | null> {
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

/** The version 1 envelope of `dispatch log --json` (Dispatch ADR 0004): records oldest first. */
export type DispatchLogEnvelope = {
  summary: { total: number; matched: number; returned: number; skipped: number }
  records: unknown[]
  warnings: string[]
}

/**
 * `dispatch log <args> --json` (args from src/logs.ts `logArgs`). A build without `log` (before
 * Dispatch#2) refuses with a usage line or prints text: `json_unsupported` or `bad_output`. Its
 * filter errors are a JSON document on stderr, reported as `rejected`.
 */
export async function dispatchLog(args: readonly string[], options: DispatchOptions): Promise<DispatchResult<DispatchLogEnvelope>> {
  const bin = expandHome(options.bin.trim() || 'dispatch')
  const argv = [...args, '--json']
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
  if (outcome.kind === 'exit' && outcome.code !== 0) {
    const stderr = outcome.stderr.trim()
    const doc = errorDocument(stderr)
    if (doc) {
      const extra = { exitCode: outcome.code, stderr, taskId: doc.taskId }
      if (doc.code === 'board_locked') return fail('busy', 'The board is being updated; retry shortly.', extra)
      if (doc.code === 'board_missing') return fail('no_board', 'There is no dispatch.json in this directory.', extra)
      return fail('rejected', doc.message, { ...extra, reason: doc.code })
    }
    if (/unknown (dispatch )?command|--json|^usage:/im.test(stderr))
      return fail(
        'json_unsupported',
        `This dispatch (${bin}) cannot print its log as JSON ("log --json"). Update Dispatch to a newer build (PabloMoralesEscandon/Dispatch#2).`,
        { exitCode: outcome.code, stderr }
      )
  }
  const result = classify(outcome, bin, true, fail)
  if (!result.ok) return result
  const doc = result.value as Record<string, unknown>
  if (!Array.isArray(doc.records)) return fail('bad_output', `${command} printed no records.`)
  const summary = isObject(doc.summary) ? doc.summary : {}
  const n = doc.records.length
  const warnings = Array.isArray(doc.warnings)
    ? doc.warnings.flatMap((w) => (isObject(w) && typeof w.message === 'string' ? [w.message] : typeof w === 'string' ? [w] : []))
    : []
  return {
    ok: true,
    value: {
      summary: {
        total: numberOr(summary.total, n),
        matched: numberOr(summary.matched, n),
        returned: numberOr(summary.returned, n),
        skipped: numberOr(summary.skipped, 0)
      },
      records: doc.records,
      warnings
    }
  }
}
