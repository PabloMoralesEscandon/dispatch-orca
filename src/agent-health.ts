// Pure health-check parsing and classification for AG-03 (DO-08, ADR 0003). No Node or `orca`
// imports, so unit tests run directly over recorded `orca terminal show` and `orca worktree list`
// outputs using the exact same rules as src/worker.ts.
//
// For each task in `doing` with a recorded terminal, the worker probes `orca terminal show
// --terminal <id> --json` and `orca worktree list --json` and classifies plugin-side attention
// flags (never writing `dispatch.json`):
// - `dead`: the terminal or worktree is gone;
// - `stalled`: still `working` (or no event yet) with no new output (`lastOutputAt`) past threshold;
// - `did-not-finish`: the agent is idle or stopped while the task is still `doing`.
import { normalizeWorktreePath, runStorageKey, type PathNormalizer, type TrackedRun } from './agent-events.ts'
import type { AgentFlag, AgentHealthCheck, AgentProgress, OrcaWorktree } from './protocol.ts'
import { parseOrcaWorktree } from './workspaces.ts'

/** How often the worker checks active `doing` runs (coarse tens-of-seconds interval, ADR 0003). */
export const HEALTH_CHECK_INTERVAL_MS = 30_000
/** Silence window while `working` before flagging `stalled` (5 minutes). */
export const STALL_THRESHOLD_MS = 5 * 60 * 1000

/** The fields the health check reads from `orca terminal show --terminal <id> --json`. */
export type TerminalShowInfo = {
  handle: string
  connected: boolean
  writable: boolean
  orphaned: boolean
  lastOutputAt: number | null
  title: string | null
  worktreeId: string | null
  worktreePath: string | null
  agentIdentity: string | null
  exitCause: { kind: string | null } | null
}

/** Normalized result of probing one terminal with `orca terminal show --terminal <id> --json`. */
export type TerminalProbe =
  | { kind: 'ok'; terminal: TerminalShowInfo }
  | { kind: 'gone'; code: string; message: string }
  | { kind: 'error'; code: string; message: string }

/** Normalized result of probing `orca worktree list --json`. */
export type WorktreeListProbe =
  | { kind: 'ok'; worktrees: OrcaWorktree[]; truncated: boolean; omittedHostIds: string[] }
  | { kind: 'error'; code: string; message: string }

/** Normalized result of probing `orca terminal list --worktree ... --json` after a gone-handle error. */
export type TerminalListProbe =
  | { kind: 'ok'; terminals: TerminalShowInfo[]; truncated: boolean; omittedHostIds: string[] }
  | { kind: 'gone'; code: string; message: string }
  | { kind: 'error'; code: string; message: string }

/** Minimal shape of a `doing` task from Dispatch needed to match tracked runs. */
export type DoingTask = { id: string; assignedTo: string | null }

/** One tracked run matched to one or more currently `doing` tasks on its board. */
export type ActiveRunMatch = { key: string; run: TrackedRun; taskIds: string[] }

export type EvaluateHealthInput = {
  run: TrackedRun
  progress: AgentProgress | null
  terminal: TerminalProbe
  worktrees: WorktreeListProbe
  now: number
  stallThresholdMs?: number
  normalize?: PathNormalizer
}

export type HealthCheckUpdate = {
  key: string
  run: TrackedRun
  progress: AgentProgress
  previousFlag: AgentFlag | null
  nextFlag: AgentFlag | null
}

/** Structural subset of `OrcaResult<unknown>` so this module stays decoupled from Node-importing `orca-cli.ts`. */
export type CliProbeResult =
  | { ok: true; value: unknown }
  | { ok: false; error: { code: string; message: string; orcaCode?: string } }

const GONE_TERMINAL_CODES = new Set([
  'terminal_handle_stale',
  'terminal_not_found',
  'tab_not_found',
  'selector_not_found'
])

/**
 * True when an `orca terminal show` error proves the terminal handle no longer exists (as opposed
 * to a transient timeout, missing binary, or runtime glitch).
 */
export function isTerminalGoneError(orcaCode: string | undefined, message: string): boolean {
  if (orcaCode && GONE_TERMINAL_CODES.has(orcaCode)) return true
  if (orcaCode === 'runtime_error') {
    const trimmed = message.trim()
    return GONE_TERMINAL_CODES.has(trimmed)
  }
  return false
}

/** Parses one terminal record from `orca terminal show` or `orca terminal list`. */
export function parseTerminalRecord(raw: unknown): TerminalShowInfo | null {
  if (!isObject(raw)) return null
  const handle = nonEmpty(raw.handle)
  if (!handle || typeof raw.connected !== 'boolean') return null
  const exitCause = isObject(raw.exitCause) ? { kind: nonEmpty(raw.exitCause.kind) } : null
  return {
    handle,
    connected: raw.connected,
    writable: raw.writable === true,
    orphaned: raw.orphaned === true,
    lastOutputAt: positiveNumber(raw.lastOutputAt),
    title: str(raw.title),
    worktreeId: nonEmpty(raw.worktreeId),
    worktreePath: nonEmpty(raw.worktreePath),
    agentIdentity: nonEmpty(raw.agentIdentity),
    exitCause
  }
}

/** Parses `result` (the `result` field of `orca terminal show --json`) into `TerminalShowInfo`. */
export function parseTerminalShowResult(result: unknown): TerminalShowInfo | null {
  if (!isObject(result)) return null
  return parseTerminalRecord(result.terminal)
}

/** Turns a `runOrca(['terminal', 'list', '--worktree', ...])` outcome into a `TerminalListProbe`. */
export function terminalListProbeFromOrca(res: CliProbeResult): TerminalListProbe {
  if (!res.ok) {
    const code = res.error.orcaCode ?? res.error.code
    if (isTerminalGoneError(res.error.orcaCode, res.error.message)) {
      return { kind: 'gone', code, message: res.error.message }
    }
    return { kind: 'error', code, message: res.error.message }
  }
  if (!isObject(res.value) || !Array.isArray(res.value.terminals)) {
    return { kind: 'error', code: 'bad_output', message: 'orca terminal list printed no terminals array.' }
  }
  const terminals = res.value.terminals.map(parseTerminalRecord).filter((t): t is TerminalShowInfo => t !== null)
  const hostScope = isObject(res.value.hostScope) ? res.value.hostScope : null
  const omittedHostIds = Array.isArray(hostScope?.omittedHostIds)
    ? hostScope.omittedHostIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : []
  return {
    kind: 'ok',
    terminals,
    truncated: res.value.truncated === true,
    omittedHostIds
  }
}

/** Parses raw recorded `orca terminal list --json` stdout into a `TerminalListProbe`. */
export function parseTerminalListOutput(stdout: string): TerminalListProbe {
  let doc: unknown
  try {
    doc = JSON.parse(stdout)
  } catch {
    return { kind: 'error', code: 'bad_output', message: 'orca terminal list did not print JSON.' }
  }
  if (!isObject(doc)) return { kind: 'error', code: 'bad_output', message: 'orca terminal list printed invalid JSON.' }
  if (doc.ok === true) return terminalListProbeFromOrca({ ok: true, value: doc.result })
  const err = isObject(doc.error) ? doc.error : {}
  const orcaCode = nonEmpty(err.code) ?? undefined
  const message = nonEmpty(err.message) ?? 'orca terminal list failed.'
  return terminalListProbeFromOrca({ ok: false, error: { code: 'orca_failed', message, orcaCode } })
}

/**
 * Finds a live connected terminal in `run`'s worktree whose `agentIdentity` matches `run.agent`,
 * used to re-attach after a stale/unknown handle error (for example after an Orca restart).
 * Prefers the terminal with the newest `lastOutputAt` when several match.
 */
export function findReattachedTerminal(
  terminals: readonly TerminalShowInfo[],
  run: Pick<TrackedRun, 'agent' | 'worktree'>,
  {
    worktreeId,
    excludeHandles,
    normalize = normalizeWorktreePath
  }: {
    worktreeId?: string | null
    excludeHandles?: ReadonlySet<string>
    normalize?: PathNormalizer
  } = {}
): TerminalShowInfo | null {
  const wantAgent = run.agent.trim().toLowerCase()
  if (!wantAgent) return null
  const wantPath = normalize(run.worktree.path)
  const wantWtId = worktreeId ?? run.worktree.id ?? null

  let best: TerminalShowInfo | null = null
  for (const t of terminals) {
    if (!t.connected || t.orphaned || t.exitCause !== null) continue
    if (!t.agentIdentity || t.agentIdentity.trim().toLowerCase() !== wantAgent) continue
    if (excludeHandles?.has(t.handle)) continue
    if (t.worktreePath !== null || t.worktreeId !== null) {
      const pathMatches = t.worktreePath !== null && normalize(t.worktreePath) === wantPath
      const idMatches = wantWtId !== null && t.worktreeId === wantWtId
      if (!pathMatches && !idMatches) continue
    }
    if (!best || (t.lastOutputAt ?? -1) > (best.lastOutputAt ?? -1)) best = t
  }
  return best
}

/**
 * Resolves a gone-handle `terminal show` probe using the worktree's `orca terminal list` fallback:
 * - If a connected terminal with matching `agentIdentity` is found, returns `{ probe: ok, reattached }`.
 * - If `terminal list` was truncated, omitted `local`, or failed transiently, returns `{ probe: error }`
 *   so we do not falsely flag `dead`.
 * - Otherwise (confirmed no matching agent terminal, or `selector_not_found`), keeps the `gone` probe.
 */
export function resolveStaleTerminal(
  goneProbe: Extract<TerminalProbe, { kind: 'gone' }>,
  listProbe: TerminalListProbe,
  run: Pick<TrackedRun, 'agent' | 'worktree'>,
  options: {
    worktreeId?: string | null
    excludeHandles?: ReadonlySet<string>
    normalize?: PathNormalizer
  } = {}
): { probe: TerminalProbe; reattached: string | null } {
  if (listProbe.kind === 'error') {
    return { probe: { kind: 'error', code: listProbe.code, message: listProbe.message }, reattached: null }
  }
  if (listProbe.kind === 'gone') {
    return { probe: { kind: 'gone', code: listProbe.code, message: listProbe.message }, reattached: null }
  }
  const found = findReattachedTerminal(listProbe.terminals, run, options)
  if (found) {
    return { probe: { kind: 'ok', terminal: found }, reattached: found.handle }
  }
  if (listProbe.truncated || listProbe.omittedHostIds.includes('local')) {
    return {
      probe: { kind: 'error', code: 'incomplete_terminal_list', message: 'orca terminal list was incomplete.' },
      reattached: null
    }
  }
  return { probe: goneProbe, reattached: null }
}

/**
 * Finds the matching Orca worktree row for `run` inside a successful `orca worktree list`, or null.
 * Exposed so the worker can get the live `<repoId>::<path>` id for `orca terminal list --worktree`.
 */
export function findRunWorktree(
  run: Pick<TrackedRun, 'worktree'>,
  worktrees: WorktreeListProbe,
  normalize: PathNormalizer = normalizeWorktreePath
): OrcaWorktree | null {
  if (worktrees.kind !== 'ok') return null
  const runPath = normalize(run.worktree.path)
  const runWtId = run.worktree.id
  return (
    worktrees.worktrees.find(
      (wt) => (runWtId !== undefined && wt.id === runWtId) || normalize(wt.path) === runPath
    ) ?? null
  )
}

/** Turns a `runOrca(['terminal', 'show', ...])` outcome into a `TerminalProbe`. */
export function terminalProbeFromOrca(res: CliProbeResult): TerminalProbe {
  if (!res.ok) {
    const code = res.error.orcaCode ?? res.error.code
    if (isTerminalGoneError(res.error.orcaCode, res.error.message)) {
      return { kind: 'gone', code, message: res.error.message }
    }
    return { kind: 'error', code, message: res.error.message }
  }
  const terminal = parseTerminalShowResult(res.value)
  if (!terminal) return { kind: 'error', code: 'bad_output', message: 'orca terminal show printed no terminal object.' }
  return { kind: 'ok', terminal }
}

/** Parses raw recorded `orca terminal show --terminal <id> --json` stdout into a `TerminalProbe`. */
export function parseTerminalShowOutput(stdout: string): TerminalProbe {
  let doc: unknown
  try {
    doc = JSON.parse(stdout)
  } catch {
    return { kind: 'error', code: 'bad_output', message: 'orca terminal show did not print JSON.' }
  }
  if (!isObject(doc)) return { kind: 'error', code: 'bad_output', message: 'orca terminal show printed invalid JSON.' }
  if (doc.ok === true) return terminalProbeFromOrca({ ok: true, value: doc.result })
  const err = isObject(doc.error) ? doc.error : {}
  const orcaCode = nonEmpty(err.code) ?? undefined
  const message = nonEmpty(err.message) ?? 'orca terminal show failed.'
  return terminalProbeFromOrca({ ok: false, error: { code: 'orca_failed', message, orcaCode } })
}

/** Turns a `runOrca(['worktree', 'list'])` outcome into a `WorktreeListProbe`. */
export function worktreeListProbeFromOrca(res: CliProbeResult): WorktreeListProbe {
  if (!res.ok) {
    return { kind: 'error', code: res.error.orcaCode ?? res.error.code, message: res.error.message }
  }
  if (!isObject(res.value) || !Array.isArray(res.value.worktrees)) {
    return { kind: 'error', code: 'bad_output', message: 'orca worktree list printed no worktrees array.' }
  }
  const worktrees = res.value.worktrees.map(parseOrcaWorktree).filter((w): w is OrcaWorktree => w !== null)
  const hostScope = isObject(res.value.hostScope) ? res.value.hostScope : null
  const omittedHostIds = Array.isArray(hostScope?.omittedHostIds)
    ? hostScope.omittedHostIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : []
  return {
    kind: 'ok',
    worktrees,
    truncated: res.value.truncated === true,
    omittedHostIds
  }
}

/** Parses raw recorded `orca worktree list --json` stdout into a `WorktreeListProbe`. */
export function parseWorktreeListOutput(stdout: string): WorktreeListProbe {
  let doc: unknown
  try {
    doc = JSON.parse(stdout)
  } catch {
    return { kind: 'error', code: 'bad_output', message: 'orca worktree list did not print JSON.' }
  }
  if (!isObject(doc)) return { kind: 'error', code: 'bad_output', message: 'orca worktree list printed invalid JSON.' }
  if (doc.ok === true) return worktreeListProbeFromOrca({ ok: true, value: doc.result })
  const err = isObject(doc.error) ? doc.error : {}
  const orcaCode = nonEmpty(err.code) ?? undefined
  const message = nonEmpty(err.message) ?? 'orca worktree list failed.'
  return worktreeListProbeFromOrca({ ok: false, error: { code: 'orca_failed', message, orcaCode } })
}

/**
 * Finds the tracked runs on board `dir` that cover at least one currently `doing` task.
 * Mirrors `progressForTask` matching rules: follows `--sequence` chains, ignores tasks reassigned
 * to another actor, and picks the newest matching run per task (breaking ties in favour of a
 * direct run for that task). Deduplicated by run storage key.
 */
export function activeRunsForDoingTasks(
  dir: string,
  doingTasks: readonly DoingTask[],
  runs: readonly TrackedRun[]
): ActiveRunMatch[] {
  if (doingTasks.length === 0 || runs.length === 0) return []
  const wantDir = normalizeWorktreePath(dir)
  const boardRuns = runs.filter((r) => normalizeWorktreePath(r.dir) === wantDir)
  if (boardRuns.length === 0) return []

  const matched = new Map<string, ActiveRunMatch>()
  for (const task of doingTasks) {
    let best: TrackedRun | null = null
    for (const run of boardRuns) {
      if (run.taskId !== task.id && !run.tasks.includes(task.id)) continue
      if (run.agent && task.assignedTo && run.agent !== task.assignedTo) continue
      if (!best || isPreferredRun(run, best, task.id)) best = run
    }
    if (!best) continue
    const key = runStorageKey(best.dir, best.taskId)
    const existing = matched.get(key)
    if (existing) {
      if (!existing.taskIds.includes(task.id)) existing.taskIds.push(task.id)
    } else {
      matched.set(key, { key, run: best, taskIds: [task.id] })
    }
  }
  return [...matched.values()]
}

/**
 * Evaluates a single `doing` run against `orca terminal show` and `orca worktree list` probes and
 * the run's last matched event progress.
 *
 * Returns `null` when probes are inconclusive (for example, a transient `orca terminal show`
 * failure while working) so callers keep any existing state without flapping or raising false flags.
 */
export function evaluateAgentHealth({
  run,
  progress,
  terminal,
  worktrees,
  now,
  stallThresholdMs = STALL_THRESHOLD_MS,
  normalize = normalizeWorktreePath
}: EvaluateHealthInput): AgentHealthCheck | null {
  const prevCheck = progress && progress.terminal === run.terminal ? (progress.check ?? null) : null
  const worktreePresent = resolveWorktreePresence(run, progress, worktrees, normalize)

  let terminalConnected: boolean | null
  let lastOutputAt: number | null
  let exitKind: string | null = null

  if (terminal.kind === 'gone') {
    terminalConnected = false
    lastOutputAt = prevCheck?.lastOutputAt ?? null
    exitKind = terminal.code
  } else if (terminal.kind === 'ok') {
    const t = terminal.terminal
    const closed = !t.connected || t.orphaned || t.exitCause !== null
    terminalConnected = !closed
    lastOutputAt = t.lastOutputAt
    exitKind = t.exitCause?.kind ?? null
  } else {
    terminalConnected = null
    lastOutputAt = prevCheck?.lastOutputAt ?? null
  }

  const who = run.agent.trim() || 'The agent'
  const sameRunProgress = progress && progress.terminal === run.terminal ? progress : null
  const hint = sameRunProgress ? sameRunProgress.hint : null
  const outcome = sameRunProgress ? sameRunProgress.outcome : null
  const workingSince = sameRunProgress ? (sameRunProgress.stateStartedAt ?? sameRunProgress.receivedAt) : null

  let flag: AgentFlag | null = null
  let reason: string | null = null

  // 1. Dead: worktree or terminal is gone (takes priority over stalled and did-not-finish).
  if (worktreePresent === false && terminalConnected === false) {
    flag = 'dead'
    reason = `${who}'s worktree and terminal are gone while this task is still doing.`
  } else if (worktreePresent === false) {
    flag = 'dead'
    reason = `${who}'s worktree is gone while this task is still doing.`
  } else if (terminalConnected === false) {
    flag = 'dead'
    reason =
      exitKind === 'operator_close'
        ? `${who}'s terminal was closed while this task is still doing.`
        : `${who}'s terminal is gone while this task is still doing.`
  }
  // 2. Did not finish: the agent is idle or stopped while the task is still doing.
  else if (hint === 'idle') {
    flag = 'did-not-finish'
    reason = `${who} is idle while this task is still doing.`
  } else if (hint === 'stopped') {
    flag = 'did-not-finish'
    reason =
      outcome === 'cancellation'
        ? `${who} was cancelled while this task is still doing.`
        : outcome === 'interruption'
          ? `${who} was interrupted while this task is still doing.`
          : `${who} stopped while this task is still doing.`
  }
  // 3. Already needs attention (`blocked`, `waiting`, `failure`): keep that hint rather than flagging stalled.
  else if (hint === 'needs-attention') {
    flag = null
    reason = null
  }
  // 4. Working (or no status event yet): check `lastOutputAt` against the stall threshold.
  else {
    if (terminal.kind === 'error') return null
    const lastActivityAt = maxPositive(lastOutputAt, workingSince, run.startedAt > 0 ? run.startedAt : null)
    const threshold = Math.max(1, stallThresholdMs)
    if (lastActivityAt !== null && now - lastActivityAt >= threshold) {
      flag = 'stalled'
      const span = formatStallThreshold(threshold)
      reason =
        lastOutputAt !== null
          ? `${who} is still working with no new output for over ${span}.`
          : `${who} has produced no terminal output for over ${span}.`
    }
  }

  const flaggedAt =
    flag === null
      ? null
      : prevCheck?.flag === flag && typeof prevCheck.flaggedAt === 'number' && prevCheck.flaggedAt > 0
        ? prevCheck.flaggedAt
        : now

  return {
    flag,
    reason,
    flaggedAt,
    lastOutputAt,
    checkedAt: now,
    terminalConnected,
    worktreePresent
  }
}

/**
 * Merges a health check result into a run's `AgentProgress` record.
 * Returns an update ONLY when the flag, its reason, or the tracked terminal handle changed
 * (avoiding redundant storage writes and panel posts on steady-state checks), or `null` when
 * nothing changed or the check was inconclusive.
 */
export function applyHealthCheck(
  run: TrackedRun,
  prev: AgentProgress | undefined,
  nextCheck: AgentHealthCheck | null,
  now: number,
  { reattachedFrom }: { reattachedFrom?: string | null } = {}
): HealthCheckUpdate | null {
  if (!nextCheck) return null
  const key = runStorageKey(run.dir, run.taskId)
  const matchTerminal = reattachedFrom ?? run.terminal
  const samePrev = prev !== undefined && (prev.terminal === run.terminal || prev.terminal === matchTerminal) ? prev : null
  const terminalChanged = samePrev !== null && samePrev.terminal !== run.terminal
  const prevCheck = samePrev?.check ?? null
  const previousFlag = prevCheck?.flag ?? null
  const nextFlag = nextCheck.flag

  // Don't create a storage entry for a healthy run that has never emitted a status event.
  if (!samePrev && nextFlag === null) return null

  const changed =
    terminalChanged ||
    previousFlag !== nextFlag ||
    (prevCheck?.reason ?? null) !== nextCheck.reason ||
    (nextFlag !== null && prevCheck?.terminalConnected !== nextCheck.terminalConnected)
  if (!changed) return null

  const progress: AgentProgress = samePrev
    ? { ...samePrev, terminal: run.terminal, check: nextCheck, updatedAt: now }
    : {
        dir: run.dir,
        taskId: run.taskId,
        tasks: run.tasks.length > 0 ? [...run.tasks] : [run.taskId],
        agent: run.agent,
        workspace: run.workspace,
        worktreePath: run.worktree.path,
        terminal: run.terminal,
        hint: null,
        state: null,
        mainAgentState: null,
        outcome: null,
        stateStartedAt: null,
        receivedAt: null,
        paneKey: null,
        title: null,
        workspaceRemoved: false,
        workspaceRemovedAt: null,
        check: nextCheck,
        updatedAt: now
      }
  return { key, run, progress, previousFlag, nextFlag }
}

/** Formats a positive duration threshold concisely (`5 min`, `30 s`, `1 hr`). */
export function formatStallThreshold(ms: number): string {
  const secs = Math.max(1, Math.round(ms / 1000))
  if (secs < 60) return `${secs} s`
  const mins = Math.floor(secs / 60)
  const remSecs = secs % 60
  if (mins < 60) return remSecs === 0 ? `${mins} min` : `${mins} min ${remSecs} s`
  const hrs = Math.floor(mins / 60)
  const remMins = mins % 60
  return remMins === 0 ? `${hrs} hr` : `${hrs} hr ${remMins} min`
}

function resolveWorktreePresence(
  run: TrackedRun,
  progress: AgentProgress | null,
  worktrees: WorktreeListProbe,
  normalize: PathNormalizer
): boolean | null {
  const removedByEvent = progress !== null && progress.terminal === run.terminal && progress.workspaceRemoved
  if (worktrees.kind === 'ok') {
    if (findRunWorktree(run, worktrees, normalize)) return true
    if (!worktrees.truncated && !worktrees.omittedHostIds.includes('local')) return false
    return removedByEvent ? false : null
  }
  return removedByEvent ? false : null
}

function isPreferredRun(candidate: TrackedRun, current: TrackedRun, taskId: string): boolean {
  if (candidate.startedAt !== current.startedAt) return candidate.startedAt > current.startedAt
  return candidate.taskId === taskId && current.taskId !== taskId
}

function maxPositive(...values: (number | null | undefined)[]): number | null {
  let best: number | null = null
  for (const v of values) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      if (best === null || v > best) best = v
    }
  }
  return best
}

function positiveNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null
}

function nonEmpty(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v : null
}

function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
