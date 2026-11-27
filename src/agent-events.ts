// Matches Orca's `agent.status.changed` and `workspace.removed` events to tasks this plugin
// started with "Run with agent" (AG-01, DO-08, ADR 0003). Pure: no Node imports, so the worker,
// panel and tests share the same rules.
//
// Events arrive for every agent and workspace across all repos, and about 90% repeat the same
// state on title-spinner updates (docs/spike-worker.md). This module:
// - ignores events for workspaces and terminals the plugin did not launch;
// - matches by worktree path (event `workspaceId` is `<repoId>::<path>`, unlike `workspace.list`);
// - drops repeats keyed on `(paneKey, state, mainAgent.state, mainAgent.outcome, mainAgent.stateStartedAt)`;
// - turns each accepted event into a plugin-side progress hint, never task state.
import type { AgentFlag, AgentHealthCheck, AgentHint, AgentOutcome, AgentProgress, AgentRawState, AgentRun } from './protocol.ts'

/** Plugin storage key for matched agent progress, keyed by `<dir>\n<taskId>` like `runs`. */
export const PROGRESS_KEY = 'agentProgress'

/** Payload of Orca's `agent.status.changed` event. */
export type AgentStatusEvent = {
  workspaceId: string | null
  paneKey: string
  terminalId?: string
  title?: string
  state: AgentRawState
  receivedAt: number
  mainAgent?: {
    state: AgentRawState
    outcome?: AgentOutcome
    stateStartedAt: number
  }
}

/** Payload of Orca's `workspace.removed` event. */
export type WorkspaceRemovedEvent = {
  workspaceId: string
  kind: 'worktree' | 'folder'
  path: string
}

/** The fields of a stored `AgentRun` that event matching and health checks read. */
export type TrackedRun = Pick<AgentRun, 'dir' | 'taskId' | 'agent' | 'workspace' | 'terminal' | 'tasks' | 'startedAt'> & {
  worktree: { path: string; id?: string }
}

/** Normalizes a path before comparison (default: string normalization; the worker resolves symlinks). */
export type PathNormalizer = (p: string) => string

export type AgentEventUpdate = {
  kind: 'status' | 'workspace-removed'
  key: string
  run: TrackedRun
  progress: AgentProgress
}

const RAW_STATES: readonly AgentRawState[] = ['working', 'blocked', 'waiting', 'done']
const OUTCOMES: readonly AgentOutcome[] = ['success', 'failure', 'cancellation', 'superseded', 'interruption', 'unconfirmed']
const HINTS: readonly AgentHint[] = ['working', 'needs-attention', 'idle', 'stopped']
const FLAGS: readonly AgentFlag[] = ['dead', 'stalled', 'did-not-finish']

/** Storage key for a run and its progress: `<dir>\n<taskId>`. */
export function runStorageKey(dir: string, taskId: string): string {
  return `${dir}\n${taskId}`
}

/**
 * Extracts `<path>` from Orca's `<repoId>::<path>` workspaceId format. Returns null for null,
 * empty strings, or ids without `<repoId>::<path>` (such as `identity:wt2:local:<instance>`).
 */
export function worktreePathFromWorkspaceId(workspaceId: string | null | undefined): string | null {
  if (typeof workspaceId !== 'string') return null
  const sep = workspaceId.indexOf('::')
  if (sep <= 0) return null
  const p = workspaceId.slice(sep + 2)
  return p.length > 0 ? p : null
}

/**
 * Normalizes a filesystem path without Node's `path` module: resolves `.` and `..`, collapses
 * repeated separators and drops trailing slashes (keeping `/` or `<drive>:/` for roots).
 */
export function normalizeWorktreePath(raw: string): string {
  if (!raw) return ''
  const windowsDrive = /^[A-Za-z]:[\\/]/.test(raw)
  const s = windowsDrive ? raw.replace(/\\/g, '/') : raw
  const prefix = windowsDrive ? `${s.slice(0, 2).toLowerCase()}/` : s.startsWith('/') ? '/' : ''
  const body = prefix ? s.slice(prefix.length) : s
  const parts: string[] = []
  for (const seg of body.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') {
      if (parts.length > 0 && parts[parts.length - 1] !== '..') parts.pop()
      else if (!prefix) parts.push('..')
    } else {
      parts.push(seg)
    }
  }
  if (prefix) return prefix + parts.join('/')
  return parts.join('/') || '.'
}

/**
 * The per-pane dedupe signature `(state, mainAgent.state, mainAgent.outcome, mainAgent.stateStartedAt)`.
 * `title` and `receivedAt` are excluded because title-spinner updates change them on repeats.
 */
export function agentEventSignature(event: Pick<AgentStatusEvent, 'state' | 'mainAgent'>): string {
  return JSON.stringify([
    event.state,
    event.mainAgent?.state ?? null,
    event.mainAgent?.outcome ?? null,
    event.mainAgent?.stateStartedAt ?? null
  ])
}

/**
 * Full dedupe key `(paneKey, state, mainAgent.state, mainAgent.outcome, mainAgent.stateStartedAt)`
 * from ADR 0003 and DO-08.
 */
export function agentEventDedupeKey(event: Pick<AgentStatusEvent, 'paneKey' | 'state' | 'mainAgent'>): string {
  return JSON.stringify([
    event.paneKey,
    event.state,
    event.mainAgent?.state ?? null,
    event.mainAgent?.outcome ?? null,
    event.mainAgent?.stateStartedAt ?? null
  ])
}

/** Rebuilds the per-pane signature from a persisted `AgentProgress` record, or null if none was seen. */
export function progressSignature(
  p: Pick<AgentProgress, 'state' | 'mainAgentState' | 'outcome' | 'stateStartedAt'>
): string | null {
  if (p.state === null) return null
  return JSON.stringify([p.state, p.mainAgentState, p.outcome, p.stateStartedAt])
}

/**
 * Turns an `agent.status.changed` state and `mainAgent` into a progress hint (DO-08, ADR 0003).
 * Bare `done` is `idle` (never "finished"); `outcome: cancellation` (or `interruption`) is `stopped`;
 * `blocked`, `waiting` and `outcome: failure` are `needs-attention`.
 */
export function classifyAgentHint(state: AgentRawState, mainAgent?: AgentStatusEvent['mainAgent']): AgentHint {
  if (state === 'working') return 'working'
  if (state === 'blocked' || state === 'waiting') return 'needs-attention'
  const outcome = mainAgent?.outcome
  if (outcome === 'cancellation' || outcome === 'interruption') return 'stopped'
  if (outcome === 'failure') return 'needs-attention'
  return 'idle'
}

/**
 * Matches an `agent.status.changed` event to one run this plugin launched, or null to ignore it.
 * - When `workspaceId` is non-null, extracts `<path>` from `<repoId>::<path>` and matches by
 *   worktree path (foreign workspaces and non-path ids are ignored).
 * - When `terminalId` is also present, it must match the run's launched terminal (other terminals
 *   opened inside the same worktree are ignored).
 * - When `workspaceId` is null (Orca could not tie the pane to a workspace), matches only when
 *   `terminalId` equals a launched run's terminal.
 */
export function matchAgentEvent(
  event: Pick<AgentStatusEvent, 'workspaceId' | 'terminalId'>,
  runs: readonly TrackedRun[],
  normalize: PathNormalizer = normalizeWorktreePath
): TrackedRun | null {
  const term = nonEmpty(event.terminalId)
  if (event.workspaceId !== null) {
    const rawPath = worktreePathFromWorkspaceId(event.workspaceId)
    if (!rawPath) return null
    const eventPath = normalize(rawPath)
    const atPath = runs.filter((r) => normalize(r.worktree.path) === eventPath)
    if (atPath.length === 0) return null
    if (term) return newestRun(atPath.filter((r) => r.terminal === term))
    return newestRun(atPath)
  }
  if (!term) return null
  return newestRun(runs.filter((r) => r.terminal === term))
}

/**
 * Matches a `workspace.removed` event to every run this plugin launched at that worktree path.
 * Uses `event.path`, falling back to `<path>` in `<repoId>::<path>` if `event.path` is empty.
 * Returns empty for foreign workspaces.
 */
export function matchWorkspaceRemoved(
  event: Pick<WorkspaceRemovedEvent, 'workspaceId' | 'path'>,
  runs: readonly TrackedRun[],
  normalize: PathNormalizer = normalizeWorktreePath
): TrackedRun[] {
  const rawPath = nonEmpty(event.path) ?? worktreePathFromWorkspaceId(event.workspaceId)
  if (!rawPath) return []
  const eventPath = normalize(rawPath)
  return runs.filter((r) => normalize(r.worktree.path) === eventPath)
}

/**
 * Stateful matcher and repeat-dropper for `agent.status.changed` and `workspace.removed`.
 * Holds only per-(terminal, paneKey) repeat signatures in memory; persisted progress is passed in
 * so the worker still drops repeats after a cold restart.
 */
export class AgentEventTracker {
  private readonly lastByPane = new Map<string, string>()
  private readonly panesByRun = new Map<string, Set<string>>()
  private readonly now: () => number

  constructor(options: { now?: () => number } = {}) {
    this.now = options.now ?? Date.now
  }

  /** Seeds repeat memory from persisted progress (for example after a worker restart). */
  hydrate(stored: Readonly<Record<string, AgentProgress>>): void {
    for (const [key, p] of Object.entries(stored)) {
      if (!p.paneKey) continue
      const sig = progressSignature(p)
      if (!sig) continue
      const paneId = paneSlot(p.terminal, p.paneKey)
      if (!this.lastByPane.has(paneId)) this.lastByPane.set(paneId, sig)
      this.trackPane(key, paneId)
    }
  }

  /** Drops repeat memory for a run (when a task starts a new run or its workspace is removed). */
  forgetRun(key: string): void {
    const panes = this.panesByRun.get(key)
    if (!panes) return
    for (const paneId of panes) this.lastByPane.delete(paneId)
    this.panesByRun.delete(key)
  }

  /**
   * Matches `event` to a launched run and drops repeats. Returns the updated `AgentProgress`, or
   * null when the event belongs to a foreign workspace/terminal or repeats the pane's last state.
   */
  onStatus(
    event: AgentStatusEvent,
    runs: readonly TrackedRun[],
    stored: Readonly<Record<string, AgentProgress>>,
    normalize: PathNormalizer = normalizeWorktreePath
  ): AgentEventUpdate | null {
    const run = matchAgentEvent(event, runs, normalize)
    if (!run) return null
    const key = runStorageKey(run.dir, run.taskId)
    const prev = stored[key]
    const sameRun = prev !== undefined && prev.terminal === run.terminal
    const sig = agentEventSignature(event)
    const paneId = paneSlot(run.terminal, event.paneKey)
    const known = this.lastByPane.get(paneId)
    if (known === sig) return null
    if (known === undefined && sameRun && prev.paneKey === event.paneKey && progressSignature(prev) === sig) {
      this.lastByPane.set(paneId, sig)
      this.trackPane(key, paneId)
      return null
    }
    this.lastByPane.set(paneId, sig)
    this.trackPane(key, paneId)
    const nextHint = classifyAgentHint(event.state, event.mainAgent)
    const progress: AgentProgress = {
      dir: run.dir,
      taskId: run.taskId,
      tasks: run.tasks.length > 0 ? [...run.tasks] : [run.taskId],
      agent: run.agent,
      workspace: run.workspace,
      worktreePath: run.worktree.path,
      terminal: run.terminal,
      hint: nextHint,
      state: event.state,
      mainAgentState: event.mainAgent?.state ?? null,
      outcome: event.mainAgent?.outcome ?? null,
      stateStartedAt: event.mainAgent?.stateStartedAt ?? null,
      receivedAt: event.receivedAt,
      paneKey: event.paneKey,
      title: event.title ?? null,
      workspaceRemoved: sameRun ? prev.workspaceRemoved : false,
      workspaceRemovedAt: sameRun ? prev.workspaceRemovedAt : null,
      check: carryCheckOnStatus(prev, sameRun, nextHint),
      updatedAt: this.now()
    }
    return { kind: 'status', key, run, progress }
  }

  /**
   * Matches a `workspace.removed` event to launched runs at that worktree path. Duplicate removal
   * events for an already-removed run are dropped.
   */
  onWorkspaceRemoved(
    event: WorkspaceRemovedEvent,
    runs: readonly TrackedRun[],
    stored: Readonly<Record<string, AgentProgress>>,
    normalize: PathNormalizer = normalizeWorktreePath
  ): AgentEventUpdate[] {
    const matched = matchWorkspaceRemoved(event, runs, normalize)
    if (matched.length === 0) return []
    const at = this.now()
    const updates: AgentEventUpdate[] = []
    for (const run of matched) {
      const key = runStorageKey(run.dir, run.taskId)
      const prev = stored[key]
      const sameRun = prev !== undefined && prev.terminal === run.terminal
      this.forgetRun(key)
      if (sameRun && prev.workspaceRemoved) continue
      const progress: AgentProgress = sameRun
        ? { ...prev, check: prev.check ?? null, workspaceRemoved: true, workspaceRemovedAt: at, updatedAt: at }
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
            workspaceRemoved: true,
            workspaceRemovedAt: at,
            check: null,
            updatedAt: at
          }
      updates.push({ kind: 'workspace-removed', key, run, progress })
    }
    return updates
  }

  private trackPane(key: string, paneId: string): void {
    let panes = this.panesByRun.get(key)
    if (!panes) {
      panes = new Set()
      this.panesByRun.set(key, panes)
    }
    panes.add(paneId)
  }
}

function paneSlot(terminal: string, paneKey: string): string {
  return `${terminal}\n${paneKey}`
}

/** Defensively parses `runs` from plugin storage, skipping malformed entries. */
export function parseStoredRuns(raw: unknown): TrackedRun[] {
  if (!isObject(raw)) return []
  const runs: TrackedRun[] = []
  for (const entry of Object.values(raw)) {
    const run = parseTrackedRun(entry)
    if (run) runs.push(run)
  }
  return runs
}

/** Defensively parses `agentProgress` from plugin storage, skipping malformed entries. */
export function parseStoredProgress(raw: unknown): Record<string, AgentProgress> {
  if (!isObject(raw)) return {}
  const out: Record<string, AgentProgress> = {}
  for (const [key, entry] of Object.entries(raw)) {
    const p = parseAgentProgress(entry)
    if (p) out[key] = p
  }
  return out
}

function parseTrackedRun(raw: unknown): TrackedRun | null {
  if (!isObject(raw) || !isObject(raw.worktree)) return null
  const dir = nonEmpty(raw.dir)
  const taskId = nonEmpty(raw.taskId)
  const terminal = nonEmpty(raw.terminal)
  const wtPath = nonEmpty(raw.worktree.path)
  if (!dir || !taskId || !terminal || !wtPath) return null
  const wtId = nonEmpty(raw.worktree.id)
  const tasks = Array.isArray(raw.tasks) ? raw.tasks.filter((t): t is string => typeof t === 'string' && t !== '') : []
  return {
    dir,
    taskId,
    agent: str(raw.agent) ?? '',
    worktree: wtId ? { path: wtPath, id: wtId } : { path: wtPath },
    workspace: str(raw.workspace) ?? taskId,
    terminal,
    tasks: tasks.length > 0 ? tasks : [taskId],
    startedAt: finiteNumber(raw.startedAt) ?? 0
  }
}

function parseHealthCheck(raw: unknown): AgentHealthCheck | null {
  if (!isObject(raw)) return null
  const checkedAt = finiteNumber(raw.checkedAt)
  if (checkedAt === null) return null
  return {
    flag: oneOf(raw.flag, FLAGS),
    reason: str(raw.reason),
    flaggedAt: finiteNumber(raw.flaggedAt),
    lastOutputAt: finiteNumber(raw.lastOutputAt),
    checkedAt,
    terminalConnected: typeof raw.terminalConnected === 'boolean' ? raw.terminalConnected : null,
    worktreePresent: typeof raw.worktreePresent === 'boolean' ? raw.worktreePresent : null
  }
}

/**
 * Updates any carried `check` when a fresh (non-repeat) `agent.status.changed` arrives:
 * - `stalled` clears immediately (the agent moved to a new state or turn);
 * - `did-not-finish` clears when the agent resumes working or asks for input;
 * - `dead` stays until a subsequent health check confirms the terminal and worktree are back.
 */
function carryCheckOnStatus(
  prev: AgentProgress | undefined,
  sameRun: boolean,
  nextHint: AgentHint
): AgentHealthCheck | null {
  if (!sameRun || !prev?.check) return null
  const flag = prev.check.flag
  if (flag === 'stalled') return null
  if (flag === 'did-not-finish' && (nextHint === 'working' || nextHint === 'needs-attention')) return null
  return prev.check
}

function parseAgentProgress(raw: unknown): AgentProgress | null {
  if (!isObject(raw)) return null
  const dir = nonEmpty(raw.dir)
  const taskId = nonEmpty(raw.taskId)
  const terminal = nonEmpty(raw.terminal)
  const worktreePath = nonEmpty(raw.worktreePath)
  if (!dir || !taskId || !terminal || !worktreePath) return null
  const tasks = Array.isArray(raw.tasks) ? raw.tasks.filter((t): t is string => typeof t === 'string' && t !== '') : []
  return {
    dir,
    taskId,
    tasks: tasks.length > 0 ? tasks : [taskId],
    agent: str(raw.agent) ?? '',
    workspace: str(raw.workspace) ?? taskId,
    worktreePath,
    terminal,
    hint: oneOf(raw.hint, HINTS),
    state: oneOf(raw.state, RAW_STATES),
    mainAgentState: oneOf(raw.mainAgentState, RAW_STATES),
    outcome: oneOf(raw.outcome, OUTCOMES),
    stateStartedAt: finiteNumber(raw.stateStartedAt),
    receivedAt: finiteNumber(raw.receivedAt),
    paneKey: str(raw.paneKey),
    title: str(raw.title),
    workspaceRemoved: raw.workspaceRemoved === true,
    workspaceRemovedAt: finiteNumber(raw.workspaceRemovedAt),
    check: parseHealthCheck(raw.check),
    updatedAt: finiteNumber(raw.updatedAt) ?? 0
  }
}

function newestRun(runs: readonly TrackedRun[]): TrackedRun | null {
  if (runs.length === 0) return null
  let best = runs[0]
  for (let i = 1; i < runs.length; i++) {
    if (runs[i].startedAt >= best.startedAt) best = runs[i]
  }
  return best
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[]): T | null {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : null
}

function nonEmpty(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null
}

function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}

function finiteNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
