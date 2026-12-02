// The board a surface shows and how it stays current: the worker's last answer, re-reads after a
// change on disk (ADR 0006), the slow watch re-arm, and the board an action answers (ADR 0008).
// Shared by every surface that draws a board (the sidebar panel, src/panel.tsx, and the main-area
// editor), so each one only says how it asks the worker for its board (`setBoardSource`). Each
// surface loads its own copy of this module, so the state below is per surface.
import { atom, on, plugin, read, set, storage, type PanelContext } from 'orca'
import { requestError } from './actions.ts'
import { onAgentProgress, onAgentProgressStorageChange } from './agent-progress-panel.tsx'
import { clearOutcomeTimers, isActing, openScreen, screenOf, setActionHooks, syncDetail } from './inspector.tsx'
import { abortLogs, filterLogTo, loadLogs, syncLogs } from './logs-panel.tsx'
import type { BoardData, BoardView } from './protocol.ts'
import { loadHarnesses, loadRunCallbacks, onRunProgress } from './run-panel.tsx'
import { checkSetup } from './setup-panel.tsx'
import { abortWorkspaces, loadWorkspaces, syncWorkspaces } from './workspaces-panel.tsx'

export type BoardTab = 'tasks' | 'workspaces' | 'logs'
export type BoundView = Extract<BoardView, { state: 'bound' }>

/**
 * How a surface asks the worker for its board. `reuse` is a re-read of the same board after a
 * change on disk (the sidebar's worker then skips finding the repo). Undefined: nothing to ask
 * yet (the sidebar before its first `workspace.changed`).
 */
export type BoardSource = (opts: { reuse: boolean; signal: AbortSignal }) => Promise<BoardView> | undefined

/** The worker's last answer; null while the first one is on its way. */
export const view = atom<BoardView | null>(null)
export const loading = atom(false)
/** Active top-level tab on a bound board (`tasks`, `workspaces` or `logs`). */
export const boardTab = atom<BoardTab>('boardTab', 'tasks', { persist: 'plugin' })

/** How often a visible surface re-arms the worker's watch and compares stamps (ADR 0006). */
export const WATCH_INTERVAL_MS = 30_000
const BUSY_RETRY_MS = 1_000

let source: BoardSource = () => undefined
let seq = 0
let inflight: AbortController | null = null
/** A change on disk heard while an action ran: compared with the board the action answers. */
let heardDuring: { stamp: string | null | undefined } | null = null

/** Sets how this surface asks for its board; call it before `connectBoard`. */
export function setBoardSource(next: BoardSource): void {
  source = next
}

/**
 * Supersedes the read in flight: its answer, when it comes, is dropped. Answers whether a request
 * the caller starts now is still the latest, for a surface's own requests that answer a view
 * (the sidebar's Create board).
 */
export function claimView(): () => boolean {
  const mine = ++seq
  inflight?.abort()
  return () => mine === seq
}

export function isWorkspacesTab(): boolean {
  return read(boardTab) === 'workspaces'
}

export function isLogsTab(): boolean {
  return read(boardTab) === 'logs'
}

/** The tab `value` names, or Tasks for anything else. */
export function tabOf(value: unknown): BoardTab {
  return value === 'workspaces' || value === 'logs' ? value : 'tasks'
}

export function selectTab(v: BoundView, value: string): void {
  const next = tabOf(value)
  set(boardTab, next)
  if (next === 'workspaces') void loadWorkspaces(v.board.dir, v.repo.id, v.board.stamp)
  if (next === 'logs') void loadLogs(v.board.dir, v.board.stamp)
}

/** The inspector's Show log: back to the board, on the Logs tab, filtered to one task or workspace. */
function showLog(dir: string, filter: { task: string } | { workspace: string }): void {
  const v = read(view)
  if (v?.state !== 'bound' || v.board.dir !== dir) return
  filterLogTo(dir, filter)
  set(boardTab, 'logs')
  // Closing the screen syncs the shown tab, which reads the log with the new filter.
  openScreen(dir, null)
}

/**
 * Asks the worker for the board. On a `reuse` re-read a busy board keeps the current view and is
 * retried once (after that, the next change or watch tick reads it).
 */
export async function refresh({ reuse = false, retried = false, forceSetup = false }: { reuse?: boolean; retried?: boolean; forceSetup?: boolean } = {}): Promise<void> {
  const controller = new AbortController()
  let asked: Promise<BoardView> | undefined
  try {
    asked = source({ reuse, signal: controller.signal })
  } catch (e) {
    // A request that throws before it is sent fails like one the worker refused.
    asked = Promise.reject(e)
  }
  if (asked === undefined) return
  const mine = ++seq
  inflight?.abort()
  inflight = controller
  set(loading, true)
  try {
    const answer = await asked
    if (mine !== seq) return
    if (reuse && answer.state === 'error' && answer.error.code === 'busy' && read(view)?.state === 'bound') {
      if (!retried)
        setTimeout(() => {
          if (mine === seq) void refresh({ reuse: true, retried: true })
        }, BUSY_RETRY_MS)
      return
    }
    set(view, answer)
    if (answer.state === 'bound') {
      syncDetail(answer.board)
      if (isWorkspacesTab() && !screenOf(answer.board.dir)) syncWorkspaces(answer.board, answer.repo.id, { force: !reuse })
      if (isLogsTab() && !screenOf(answer.board.dir)) syncLogs(answer.board, { force: !reuse })
      // Like Setup: the worker answers from its cache unless Refresh forces a new listing.
      void loadHarnesses(answer.repo.id, { always: !reuse, force: forceSetup })
      void loadRunCallbacks(answer.board.dir)
    }
    // A re-read of the same board keeps its Setup results; a new focus, a setting or Refresh asks
    // again (the worker answers from its cache unless forced).
    void checkSetup(setupDir(answer), { always: !reuse, force: forceSetup, repoId: setupRepoId(answer) })
  } catch (e) {
    if (mine !== seq || controller.signal.aborted) return
    set(view, { state: 'error', repo: null, dir: null, error: requestError(e) })
    void checkSetup(null, { always: !reuse, force: forceSetup })
  } finally {
    if (mine === seq) set(loading, false)
  }
}

/** Refresh: the board and every Setup check, run again. */
export function refreshAll(): Promise<void> {
  return refresh({ forceSetup: true })
}

/**
 * An action's answer (src/inspector.tsx): draw its fresh board at once. If dispatch.json changed
 * on disk while it ran and the answer's board is not that change, read the board again.
 */
export function applyBoard(board: BoardData | null): void {
  const v = read(view)
  if (board && v?.state === 'bound' && v.board.dir === board.dir) {
    set(view, { ...v, board })
    syncDetail(board)
    if (isWorkspacesTab()) syncWorkspaces(board, v.repo.id)
    if (isLogsTab()) syncLogs(board)
  }
  const heard = heardDuring
  heardDuring = null
  if (heard && (!board || heard.stamp === undefined || heard.stamp !== board.stamp)) void refresh({ reuse: true })
}

/** The board directory Setup runs doctor in: a bound board's, or the one an error names. */
export function setupDir(v: BoardView): string | null {
  if (v.state === 'bound') return v.board.dir
  if (v.state === 'error') return v.dir
  return null
}

/** The Orca repo Setup lists available harnesses for, or null when none is focused. */
export function setupRepoId(v: BoardView): string | null {
  if (v.state === 'bound' || v.state === 'unbound') return v.repo.id
  if (v.state === 'error') return v.repo?.id ?? null
  return null
}

/** The stamp of the board on screen, if one is. */
function shownStamp(): string | null | undefined {
  const v = read(view)
  return v?.state === 'bound' ? v.board.stamp : undefined
}

/** The directory of the board on screen, if one is. */
function shownDir(): string | null {
  const v = read(view)
  return v?.state === 'bound' ? v.board.dir : null
}

/**
 * The slow half of ADR 0006: keeps the worker watching the shown board (a restarted worker has
 * lost its watch) and re-reads when dispatch.json is not what the surface last read. The
 * surface's timer calls it; exported so a test can call it without waiting for the timer.
 */
export async function checkStamp(): Promise<void> {
  const v = read(view)
  if (v?.state !== 'bound' || read(loading)) return
  try {
    const { stamp } = await plugin.request('board.watch', { dir: v.board.dir })
    const now = read(view)
    if (now?.state === 'bound' && now.board.dir === v.board.dir && stamp !== now.board.stamp) await refresh({ reuse: true })
  } catch {
    // The worker is unavailable; the next tick tries again.
  }
}

function eventMatchesRepo(workspaceId: string, repoId: string): boolean {
  const sep = workspaceId.indexOf('::')
  return sep <= 0 || workspaceId.slice(0, sep) === repoId
}

/** Re-reads the Workspaces tab when a worktree of the shown board's repo comes or goes. */
function onWorktreeEvent(event: { workspaceId: string }): void {
  const v = read(view)
  if (v?.state === 'bound' && isWorkspacesTab() && !screenOf(v.board.dir) && eventMatchesRepo(event.workspaceId, v.repo.id))
    void loadWorkspaces(v.board.dir, v.repo.id, v.board.stamp, { background: true })
}

/**
 * Keeps the surface's board current: re-reads on `board.changed`, follows runs and agents, hands
 * action answers to `applyBoard` and re-arms the watch while the surface is visible. Everything it
 * starts is disposed with the surface.
 */
export function connectBoard(ctx: Pick<PanelContext, 'subscriptions' | 'visible'>): void {
  ctx.subscriptions.push(
    plugin.on('board.changed', (change) => {
      if (change.reason === 'settings') return void refresh()
      // Another board changing on disk is none of this surface's business, and a change it
      // already shows (its own action's answer) needs no read.
      if (change.dir !== shownDir()) return
      if (change.stamp !== undefined && change.stamp === shownStamp()) return
      if (isActing()) heardDuring = { stamp: change.stamp }
      else void refresh({ reuse: true })
    })
  )
  clearOutcomeTimers()
  ctx.subscriptions.push(
    plugin.on('run.progress', onRunProgress),
    plugin.on('agent.progress', onAgentProgress),
    storage.onDidChange(onAgentProgressStorageChange),
    on('workspace.created', onWorktreeEvent),
    on('workspace.removed', onWorktreeEvent)
  )
  setActionHooks({
    applied: applyBoard,
    screenClosed: (dir) => {
      const v = read(view)
      if (v?.state === 'bound' && v.board.dir === dir && isWorkspacesTab()) syncWorkspaces(v.board, v.repo.id)
      if (v?.state === 'bound' && v.board.dir === dir && isLogsTab()) syncLogs(v.board)
    },
    showLog
  })
  const timer = setInterval(() => {
    if (read(ctx.visible)) void checkStamp()
  }, WATCH_INTERVAL_MS)
  ctx.subscriptions.push(
    {
      dispose: () => {
        clearInterval(timer)
        abortWorkspaces()
        abortLogs()
      }
    },
    { dispose: clearOutcomeTimers }
  )
}
