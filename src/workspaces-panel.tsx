// The Workspaces tab (WS-01, WS-02, WS-03, WS-04, DO-09): lists Dispatch workspaces next to their
// Orca worktrees, showing branch, task state, whether the worktree is dirty, whether it still
// exists, an Open button backed by Orca's host `workspace.open`, orphan flags for Dispatch records
// with no matching worktree and worktrees whose task is gone, and safe "Prune done" with
// confirmation for clean worktrees whose tasks are done.
import { atom, Badge, Box, Button, Callout, Code, Collapsible, EmptyState, Link, plugin, read, Row, set, Skeleton, Stack, Text } from 'orca'
import { requestError } from './actions.ts'
import { acting, applied, isActing, scopeKey } from './acting.ts'
import { openTask, StateBadge } from './inspector.tsx'
import type {
  BoardData,
  OrcaWorktree,
  PruneItemOutcome,
  RepoSummary,
  UnmatchedWorktree,
  ViewError,
  WorkspaceEntry,
  WorkspacesData,
  WorkspacesPruneAnswer,
  WorkspacesPruneResult,
  WorktreeStatus
} from './protocol.ts'
import { BlockedNote, blockedReason } from './setup-panel.tsx'
import {
  boardTaskIndex,
  openWorkspaceTooltip,
  orphanSummarySentence,
  planPruneDone,
  pruneButtonTooltip,
  pruneErrorTitle,
  pruneOutcomeSummary,
  skippedDoneSummary,
  unmatchedWorktreeOrphan,
  workspaceOrphan,
  workspaceSummary,
  workspaceTaskIds,
  type PrunePlan,
  type PruneSkipReason,
  type WorkspaceOrphan,
  type WorkspacesSummary,
  type WorktreeOrphan
} from './workspaces.ts'

/** Cap drawn rows so a board with hundreds of workspaces stays inside Orca's render limits. */
export const MAX_WORKSPACES = 200
/** Cap preview rows drawn inside the Prune done confirmation callout. */
export const MAX_PRUNE_PREVIEW = 20

type WorkspacesState = {
  dir: string
  repoId: string
  /** The board stamp these workspaces were asked for. */
  stamp: string | null
  status: 'loading' | 'ok' | 'error'
  data: WorkspacesData | null
  error: ViewError | null
}

type PruneConfirmItem = {
  workspaceId: string
  taskId: string
  sequenceTasks: string[]
  label: string
  branch: string | null
  path: string
}

type PruneConfirmation = {
  dir: string
  repoId: string
  candidates: PruneConfirmItem[]
  skippedDone: { workspaceId: string; taskId: string; reason: PruneSkipReason; message: string }[]
}

type PruneOutcomeState =
  | { dir: string; repoId: string; ok: true; result: WorkspacesPruneResult }
  | { dir: string; repoId: string; ok: false; error: ViewError }

const state = atom<WorkspacesState | null>('workspacesState', null)
/** Row currently running `workspaces.open`, or null; unkeyed so a reload starts idle. */
const openingWorkspace = atom<{ rowKey: string; workspaceId: string } | null>(null)
/** Why the last `workspaces.open` failed, scoped to its board directory; this run only. */
const openError = atom<{ dir: string; label: string; error: ViewError } | null>(null)
/** Pending Prune done confirmation snapshot, scoped to its board/repo; unpersisted (this run only). */
const confirmingPrune = atom<PruneConfirmation | null>('confirmPrune', null)
/** Board currently running `workspaces.prune`, or null; unkeyed so a reload starts idle. */
const pruningWorkspaces = atom<{ dir: string; repoId: string } | null>(null)
/** Outcome of the last `workspaces.prune`, scoped to its board/repo; this run only. */
const pruneOutcome = atom<PruneOutcomeState | null>(null)

const BUSY_RETRY_MS = 1_000
const OPEN_TIMEOUT_MS = 20_000
const PRUNE_TIMEOUT_MS = 120_000

let wsSeq = 0
let wsInflight: AbortController | null = null
let wsBusyTimer: ReturnType<typeof setTimeout> | null = null
let openSeq = 0
let openInflight: AbortController | null = null
let pruneSeq = 0

function clearBusyTimer(): void {
  if (wsBusyTimer !== null) {
    clearTimeout(wsBusyTimer)
    wsBusyTimer = null
  }
}

/** Stops any in-flight `workspaces.list`, `workspaces.open` or `workspaces.prune` continuation when the panel unmounts. */
export function abortWorkspaces(): void {
  wsSeq++
  openSeq++
  pruneSeq++
  clearBusyTimer()
  wsInflight?.abort()
  wsInflight = null
  openInflight?.abort()
  openInflight = null
}

/** Opens an Orca worktree workspace through the worker's `workspaces.open` (`workspace.open`) handler. */
export async function openWorkspace(dir: string, worktree: OrcaWorktree, rowKey: string = worktree.id): Promise<void> {
  if (read(openingWorkspace) !== null || read(pruningWorkspaces) !== null) return
  const mine = ++openSeq
  openInflight?.abort()
  const controller = new AbortController()
  openInflight = controller
  const label = worktree.displayName || worktree.branch || worktree.path
  set(openingWorkspace, { rowKey, workspaceId: worktree.id })
  set(openError, null)
  try {
    const answer = await plugin.request('workspaces.open', { workspaceId: worktree.id }, { signal: controller.signal, timeoutMs: OPEN_TIMEOUT_MS })
    if (mine !== openSeq) return
    if (!answer.ok && answer.error.code !== 'cancelled') set(openError, { dir, label, error: answer.error })
  } catch (e) {
    if (mine !== openSeq || controller.signal.aborted) return
    set(openError, { dir, label, error: requestError(e) })
  } finally {
    if (mine === openSeq) {
      openInflight = null
      set(openingWorkspace, null)
    }
  }
}

/** Opens the confirmation preview pinning the exact clean done workspaces the user will confirm (WS-04). */
function openPruneConfirm(dir: string, repoId: string, plan: PrunePlan): void {
  if (
    plan.candidates.length === 0 ||
    read(pruningWorkspaces) !== null ||
    read(openingWorkspace) !== null ||
    isActing() ||
    blockedReason('actions') !== null
  )
    return
  const prevOutcome = read(pruneOutcome)
  if (prevOutcome && prevOutcome.dir === dir && prevOutcome.repoId === repoId) set(pruneOutcome, null)
  set(confirmingPrune, {
    dir,
    repoId,
    candidates: plan.candidates.map((c) => ({
      workspaceId: c.entry.workspace.id,
      taskId: c.entry.workspace.taskId,
      sequenceTasks: workspaceTaskIds(c.entry.workspace),
      label: c.label,
      branch: c.entry.branch,
      path: c.entry.path
    })),
    skippedDone: plan.skippedDone.map((s) => ({
      workspaceId: s.entry.workspace.id,
      taskId: s.entry.workspace.taskId,
      reason: s.reason,
      message: s.message
    }))
  })
}

/** Runs `workspaces.prune` for the exact workspace ids the user confirmed (WS-04). */
async function confirmPrune(board: BoardData, confirm: PruneConfirmation): Promise<void> {
  if (
    confirm.candidates.length === 0 ||
    read(pruningWorkspaces) !== null ||
    read(openingWorkspace) !== null ||
    isActing() ||
    blockedReason('actions') !== null
  )
    return
  const mine = ++pruneSeq
  set(pruningWorkspaces, { dir: confirm.dir, repoId: confirm.repoId })
  set(acting, scopeKey(confirm.dir, 'workspaces:prune'))
  set(pruneOutcome, null)
  let answer: WorkspacesPruneAnswer
  try {
    answer = await plugin.request(
      'workspaces.prune',
      {
        dir: confirm.dir,
        repoId: confirm.repoId,
        workspaceIds: confirm.candidates.map((c) => c.workspaceId)
      },
      { timeoutMs: PRUNE_TIMEOUT_MS }
    )
  } catch (e) {
    const err = requestError(e)
    answer = {
      ok: false,
      error:
        err.code === 'timeout'
          ? { ...err, message: `${err.message} Pruning may still be finishing in the worker: refresh Workspaces to check the latest state.` }
          : err
    }
  }
  if (mine !== pruneSeq) return
  set(pruningWorkspaces, null)
  set(acting, null)
  set(confirmingPrune, null)
  if (!answer.ok) {
    set(pruneOutcome, { dir: confirm.dir, repoId: confirm.repoId, ok: false, error: answer.error })
    applied(null)
    return
  }
  const { result } = answer
  set(pruneOutcome, { dir: confirm.dir, repoId: confirm.repoId, ok: true, result })
  if (result.workspaces) {
    // Discard any mid-prune background list so it cannot overwrite the fresh post-prune state.
    wsSeq++
    clearBusyTimer()
    wsInflight?.abort()
    wsInflight = null
    set(state, {
      dir: confirm.dir,
      repoId: confirm.repoId,
      stamp: result.board?.stamp ?? result.workspaces.stamp,
      status: 'ok',
      data: result.workspaces,
      error: null
    })
  } else {
    void loadWorkspaces(confirm.dir, confirm.repoId, result.board?.stamp ?? board.stamp, { background: true })
  }
  applied(result.board)
}

/**
 * Loads workspaces for `(board.dir, repoId)` when none are held for that board/stamp, or whenever
 * `force` is true (e.g. switching to the Workspaces tab or pressing Refresh). Never runs while rendering.
 */
export function syncWorkspaces(board: BoardData | null, repoId: string, { force = false }: { force?: boolean } = {}): void {
  if (!board) return
  const current = read(state)
  if (
    !force &&
    current &&
    current.dir === board.dir &&
    current.repoId === repoId &&
    board.stamp !== null &&
    current.stamp === board.stamp &&
    current.status !== 'error'
  )
    return
  void loadWorkspaces(board.dir, repoId, board.stamp, { background: !force })
}

export async function loadWorkspaces(
  dir: string,
  repoId: string,
  stamp: string | null,
  { background = false, retried = false }: { background?: boolean; retried?: boolean } = {}
): Promise<void> {
  const mine = ++wsSeq
  clearBusyTimer()
  wsInflight?.abort()
  const controller = new AbortController()
  wsInflight = controller
  const before = read(state)
  const keep = before && before.dir === dir && before.repoId === repoId ? before.data : null
  if (!background) {
    if (read(openError)?.dir === dir) set(openError, null)
    const prevOutcome = read(pruneOutcome)
    if (prevOutcome && prevOutcome.dir === dir && prevOutcome.repoId === repoId) set(pruneOutcome, null)
    const prevConfirm = read(confirmingPrune)
    if (prevConfirm && prevConfirm.dir === dir && prevConfirm.repoId === repoId && read(pruningWorkspaces) === null)
      set(confirmingPrune, null)
  }
  set(state, { dir, repoId, stamp, status: 'loading', data: keep, error: null })
  try {
    const answer = await plugin.request('workspaces.list', { dir, repoId }, { signal: controller.signal })
    if (mine !== wsSeq) return
    if (!answer.ok && background && answer.error.code === 'busy' && keep) {
      set(state, { dir, repoId, stamp: before?.stamp ?? stamp, status: 'ok', data: keep, error: null })
      if (!retried) {
        wsBusyTimer = setTimeout(() => {
          wsBusyTimer = null
          if (mine === wsSeq) void loadWorkspaces(dir, repoId, stamp, { background: true, retried: true })
        }, BUSY_RETRY_MS)
      }
      return
    }
    if (answer.ok && answer.data.entries.length === 0 && read(pruningWorkspaces) === null) {
      const prevConfirm = read(confirmingPrune)
      if (prevConfirm && prevConfirm.dir === dir && prevConfirm.repoId === repoId) set(confirmingPrune, null)
    }
    set(
      state,
      answer.ok
        ? { dir, repoId, stamp, status: 'ok', data: answer.data, error: null }
        : { dir, repoId, stamp, status: 'error', data: null, error: answer.error }
    )
  } catch (e) {
    if (mine !== wsSeq || controller.signal.aborted) return
    set(state, { dir, repoId, stamp, status: 'error', data: null, error: requestError(e) })
  }
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

function workspaceErrorTitle(code: string): string {
  switch (code) {
    case 'json_unsupported':
      return 'This dispatch cannot list workspaces as JSON'
    case 'not_installed':
      return 'dispatch is not installed'
    case 'not_executable':
      return 'dispatch cannot run'
    case 'orca_not_found':
      return 'orca CLI not found'
    case 'busy':
      return 'Board is busy'
    case 'bad_output':
      return 'Unexpected output from dispatch'
    case 'orca_failed':
      return "Couldn't list Orca worktrees"
    default:
      return "Couldn't read workspaces"
  }
}

function openErrorTitle(code: string, label: string): string {
  switch (code) {
    case 'capability_denied':
    case 'consent_required':
      return `Approval needed to open ${label}`
    case 'workspace_not_found':
      return `${label} is no longer in Orca`
    case 'workspace_open_unsupported':
      return 'Orca cannot open workspaces here'
    default:
      return `Could not open ${label}`
  }
}

export function WorkspacesView({ board, repo }: { board: BoardData; repo: RepoSummary }) {
  const s = read(state)
  const mine = s && s.dir === board.dir && s.repoId === repo.id ? s : null
  const err = read(openError)
  const myOpenError = err && err.dir === board.dir ? err : null
  const confirm = read(confirmingPrune)
  const myConfirm = confirm && confirm.dir === board.dir && confirm.repoId === repo.id ? confirm : null
  const outcome = read(pruneOutcome)
  const myOutcome = outcome && outcome.dir === board.dir && outcome.repoId === repo.id ? outcome : null
  const pruning = read(pruningWorkspaces)
  const isPruning = pruning !== null
  const isPruningHere = pruning !== null && pruning.dir === board.dir && pruning.repoId === repo.id
  const actionsBlocked = blockedReason('actions')

  if (!mine || (mine.status === 'loading' && !mine.data)) {
    return <Skeleton lines={4} label="Loading workspaces" />
  }

  if (mine.status === 'error' && mine.error && !mine.data) {
    return (
      <Callout tone="danger" title={workspaceErrorTitle(mine.error.code)}>
        <Stack gap="xs">
          <Text size="sm">{mine.error.message}</Text>
          {mine.error.detail ? <Code block>{mine.error.detail}</Code> : null}
          {mine.error.command ? (
            <Text muted size="xs">
              {mine.error.command}
            </Text>
          ) : null}
          <Row gap="xs">
            <Button size="sm" variant="outline" icon="refresh" onPress={() => loadWorkspaces(board.dir, repo.id, board.stamp)}>
              Try again
            </Button>
          </Row>
        </Stack>
      </Callout>
    )
  }

  const data = mine.data
  if (!data) return <Skeleton lines={4} label="Loading workspaces" />
  const boardIndex = boardTaskIndex(board)
  const summary = workspaceSummary(data, boardIndex)
  const prunePlan = planPruneDone(data, boardIndex)
  const empty = data.entries.length === 0 && data.otherWorktrees.length === 0

  if (empty) {
    return (
      <Stack gap="md">
        {data.orcaTruncated ? <TruncatedNote /> : null}
        {myOutcome ? <PruneOutcomeCallout board={board} repo={repo} outcome={myOutcome} /> : null}
        {myOpenError ? <OpenErrorCallout board={board} repo={repo} err={myOpenError} /> : null}
        <EmptyState
          icon="branch"
          title="No workspaces yet"
          description="Run a task with an agent or create a workspace with dispatch workspace create to see it next to its Orca worktree."
        />
      </Stack>
    )
  }

  const annotatedEntries = data.entries.map((entry) => ({
    entry,
    orphan: workspaceOrphan(entry, { orcaTruncated: data.orcaTruncated, board: boardIndex })
  }))
  const orphanWorktrees: { item: UnmatchedWorktree; orphan: WorktreeOrphan }[] = []
  const regularOtherWorktrees: UnmatchedWorktree[] = []
  for (const item of data.otherWorktrees) {
    const orphan = unmatchedWorktreeOrphan(item, boardIndex)
    if (orphan) orphanWorktrees.push({ item, orphan })
    else regularOtherWorktrees.push(item)
  }

  let budget = MAX_WORKSPACES
  const shownEntries = annotatedEntries.slice(0, budget)
  budget -= shownEntries.length
  const shownOrphanWorktrees = orphanWorktrees.slice(0, Math.max(0, budget))
  budget -= shownOrphanWorktrees.length
  const shownOther = regularOtherWorktrees.slice(0, Math.max(0, budget))
  const totalItems = data.entries.length + data.otherWorktrees.length
  const shownItems = shownEntries.length + shownOrphanWorktrees.length + shownOther.length
  const orphanTone: 'danger' | 'warning' = summary.dangerOrphans > 0 ? 'danger' : 'warning'
  const pruneDisabled =
    prunePlan.candidates.length === 0 ||
    isPruning ||
    read(openingWorkspace) !== null ||
    isActing() ||
    actionsBlocked !== null ||
    myConfirm !== null

  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Row justify="between" align="center" gap="xs" wrap>
          <Text size="sm" weight="medium">
            {plural(summary.total, 'workspace')}
          </Text>
          <Row gap="xs" align="center">
            {mine.status === 'loading' ? (
              <Text muted size="xs">
                Updating…
              </Text>
            ) : null}
            {data.entries.length > 0 ? (
              <Button
                size="xs"
                variant="outline"
                icon="delete"
                disabled={pruneDisabled}
                tooltip={pruneButtonTooltip(prunePlan, actionsBlocked)}
                onPress={() => openPruneConfirm(board.dir, repo.id, prunePlan)}
              >
                {isPruningHere && !myConfirm ? 'Pruning…' : prunePlan.candidates.length > 0 ? `Prune done (${prunePlan.candidates.length})` : 'Prune done'}
              </Button>
            ) : null}
          </Row>
        </Row>
        <Row gap="xs" wrap>
          {summary.inOrca > 0 ? <Badge tone="success">{`${summary.inOrca} in Orca`}</Badge> : null}
          {summary.dirty > 0 ? <Badge tone="warning">{`${summary.dirty} dirty`}</Badge> : null}
          {summary.missing > 0 ? <Badge tone="danger">{`${summary.missing} missing`}</Badge> : null}
          {summary.notInOrca > 0 ? <Badge tone="warning">{`${summary.notInOrca} not in Orca`}</Badge> : null}
          {summary.orphans > 0 ? <Badge tone={orphanTone}>{plural(summary.orphans, 'orphan')}</Badge> : null}
          {regularOtherWorktrees.length > 0 ? <Badge tone="neutral">{`${regularOtherWorktrees.length} other`}</Badge> : null}
        </Row>
        {actionsBlocked && (prunePlan.candidates.length > 0 || myConfirm !== null) ? <BlockedNote gate="actions" /> : null}
      </Stack>

      {myConfirm ? <PruneConfirmCallout board={board} confirm={myConfirm} isPruning={isPruningHere} busy={isPruning || read(openingWorkspace) !== null || isActing() || actionsBlocked !== null} /> : null}
      {myOutcome ? <PruneOutcomeCallout board={board} repo={repo} outcome={myOutcome} /> : null}
      {data.orcaTruncated ? <TruncatedNote /> : null}
      {summary.orphans > 0 ? <OrphansBanner summary={summary} /> : null}

      {myOpenError ? <OpenErrorCallout board={board} repo={repo} err={myOpenError} /> : null}

      {shownEntries.length > 0 ? (
        <Stack gap="xs">
          {shownEntries.map(({ entry, orphan }) => (
            <WorkspaceRow key={entry.workspace.id} board={board} entry={entry} orphan={orphan} />
          ))}
        </Stack>
      ) : (
        <Text size="xs" muted>
          No Dispatch workspaces recorded on this board.
        </Text>
      )}

      {shownOrphanWorktrees.length > 0 ? (
        <Collapsible title={`Orphaned worktrees (${orphanWorktrees.length})`} defaultOpen>
          <Stack gap="xs">
            {shownOrphanWorktrees.map(({ item, orphan }) => (
              <OtherWorktreeRow key={item.worktree.id} dir={board.dir} item={item} orphan={orphan} />
            ))}
          </Stack>
        </Collapsible>
      ) : null}

      {shownOther.length > 0 ? (
        <Collapsible title={`Other Orca worktrees (${regularOtherWorktrees.length})`} defaultOpen>
          <Stack gap="xs">
            {shownOther.map((item) => (
              <OtherWorktreeRow key={item.worktree.id} dir={board.dir} item={item} orphan={null} />
            ))}
          </Stack>
        </Collapsible>
      ) : null}

      {totalItems > shownItems ? (
        <Text muted size="xs">
          {`Showing ${shownItems} of ${totalItems} items.`}
        </Text>
      ) : null}
    </Stack>
  )
}

function PruneConfirmCallout({
  board,
  confirm,
  isPruning,
  busy
}: {
  board: BoardData
  confirm: PruneConfirmation
  isPruning: boolean
  busy: boolean
}) {
  const { candidates, skippedDone } = confirm
  const shown = candidates.slice(0, MAX_PRUNE_PREVIEW)
  const hidden = candidates.length - shown.length
  return (
    <Callout tone="warning" title={`Prune ${plural(candidates.length, 'done workspace')}?`}>
      <Stack gap="xs">
        <Text size="sm">
          {candidates.length === 1
            ? 'This will remove the clean worktree below and its Dispatch workspace record. Local git branches are kept, and cleanliness is re-checked before removal.'
            : `This will remove the ${candidates.length} clean worktrees below and their Dispatch workspace records. Local git branches are kept, and cleanliness is re-checked before removal.`}
        </Text>
        <Stack gap="xs">
          {shown.map((item) => (
            <Row key={item.workspaceId} gap="xs" align="center" wrap>
              <Code>{item.sequenceTasks.length > 1 ? item.sequenceTasks.join(' → ') : item.taskId}</Code>
              <Code>{item.branch ?? item.label}</Code>
              {item.path ? (
                <Text size="xs" muted truncate>
                  {item.path}
                </Text>
              ) : null}
            </Row>
          ))}
          {hidden > 0 ? (
            <Text size="xs" muted>
              {`+${hidden} more ${hidden === 1 ? 'workspace' : 'workspaces'}`}
            </Text>
          ) : null}
        </Stack>
        {skippedDone.length > 0 ? (
          <Text size="xs" muted>
            {skippedDoneSummary(skippedDone)}
          </Text>
        ) : null}
        <Row gap="xs">
          <Button
            size="sm"
            tone="danger"
            icon="delete"
            disabled={busy}
            onPress={() => confirmPrune(board, confirm)}
          >
            {isPruning ? 'Pruning…' : `Prune ${plural(candidates.length, 'workspace')}`}
          </Button>
          <Button size="sm" variant="ghost" disabled={isPruning} onPress={() => set(confirmingPrune, null)}>
            Cancel
          </Button>
        </Row>
      </Stack>
    </Callout>
  )
}

function PruneOutcomeCallout({
  board,
  repo,
  outcome
}: {
  board: BoardData
  repo: RepoSummary
  outcome: PruneOutcomeState
}) {
  if (!outcome.ok) {
    const err = outcome.error
    return (
      <Callout tone="danger" title={pruneErrorTitle(err.code)}>
        <Stack gap="xs">
          <Text size="sm">{err.message}</Text>
          {err.detail ? <Code block>{err.detail}</Code> : null}
          {err.command ? (
            <Text muted size="xs">
              {`${err.command} · ${err.code}`}
            </Text>
          ) : null}
          <Row justify="end" gap="xs">
            <Button
              variant="outline"
              size="xs"
              icon="refresh"
              onPress={() => {
                set(pruneOutcome, null)
                void loadWorkspaces(board.dir, repo.id, board.stamp)
              }}
            >
              Refresh workspaces
            </Button>
            <Button variant="ghost" size="xs" onPress={() => set(pruneOutcome, null)}>
              Dismiss
            </Button>
          </Row>
        </Stack>
      </Callout>
    )
  }

  const { items } = outcome.result
  const summary = pruneOutcomeSummary(items)
  const noteworthy: PruneItemOutcome[] = items.filter((i) => i.status !== 'pruned' || Boolean(i.warning))

  return (
    <Callout tone={summary.tone} title={summary.title}>
      <Stack gap="xs">
        <Text size="sm">{summary.message}</Text>
        {noteworthy.length > 0 ? (
          <Stack gap="xs">
            {noteworthy.map((item) => (
              <Stack key={item.workspaceId} gap="xs">
                <Row gap="xs" align="center" wrap>
                  <Code>{item.taskId}</Code>
                  <Badge tone={item.status === 'failed' ? 'danger' : 'warning'}>
                    {item.status === 'failed' ? 'failed' : item.status === 'skipped' ? 'skipped' : 'warning'}
                  </Badge>
                  <Text size="xs">{item.status === 'pruned' ? (item.warning ?? '') : (item.reason ?? '')}</Text>
                </Row>
                {item.command ? (
                  <Text size="xs" muted>
                    {item.code ? `${item.command} · ${item.code}` : item.command}
                  </Text>
                ) : null}
              </Stack>
            ))}
          </Stack>
        ) : null}
        <Row justify="end">
          <Button variant="ghost" size="xs" onPress={() => set(pruneOutcome, null)}>
            Dismiss
          </Button>
        </Row>
      </Stack>
    </Callout>
  )
}

function OpenErrorCallout({
  board,
  repo,
  err
}: {
  board: BoardData
  repo: RepoSummary
  err: { dir: string; label: string; error: ViewError }
}) {
  return (
    <Callout tone="danger" title={openErrorTitle(err.error.code, err.label)}>
      <Stack gap="xs">
        <Text size="sm">{err.error.message}</Text>
        {err.error.detail ? <Code block>{err.error.detail}</Code> : null}
        {err.error.command ? (
          <Text muted size="xs">
            {`${err.error.command} · ${err.error.code}`}
          </Text>
        ) : null}
        <Row justify="end" gap="xs">
          {err.error.code === 'workspace_not_found' ? (
            <Button
              variant="outline"
              size="xs"
              icon="refresh"
              onPress={() => {
                set(openError, null)
                void loadWorkspaces(board.dir, repo.id, board.stamp)
              }}
            >
              Refresh workspaces
            </Button>
          ) : null}
          <Button variant="ghost" size="xs" onPress={() => set(openError, null)}>
            Dismiss
          </Button>
        </Row>
      </Stack>
    </Callout>
  )
}

function OrphansBanner({ summary }: { summary: WorkspacesSummary }) {
  const tone: 'danger' | 'warning' = summary.dangerOrphans > 0 ? 'danger' : 'warning'
  return (
    <Callout tone={tone} title={`${plural(summary.orphans, 'orphan')} found`}>
      <Text size="sm">{orphanSummarySentence(summary)}</Text>
    </Callout>
  )
}

function TruncatedNote() {
  return (
    <Callout tone="warning" title="Orca returned a partial worktree list">
      <Text size="sm">Orca truncated its worktree list, so some worktrees may appear unmatched.</Text>
    </Callout>
  )
}

function ExistenceBadge({ hasWorktree, hostId, status }: { hasWorktree: boolean; hostId: string | null; status: WorktreeStatus }) {
  if (hasWorktree) {
    if (status.exists === true) return <Badge tone="success">exists</Badge>
    if (status.exists === false) return <Badge tone="danger">missing on disk</Badge>
    return <Badge tone="neutral">{hostId && hostId !== 'local' ? `remote (${hostId})` : 'existence unknown'}</Badge>
  }
  if (status.exists === true) return <Badge tone="warning">exists · not in Orca</Badge>
  if (status.exists === false) return <Badge tone="danger">missing</Badge>
  return <Badge tone="warning">not in Orca</Badge>
}

function DirtyBadge({ status }: { status: WorktreeStatus }) {
  if (status.dirty === true) {
    return <Badge tone="warning">{status.dirtyFiles ? `dirty (${status.dirtyFiles})` : 'dirty'}</Badge>
  }
  if (status.dirty === false) return <Badge tone="neutral">clean</Badge>
  if (status.exists === true) return <Badge tone="neutral">git status unknown</Badge>
  return null
}

function OpenWorkspaceButton({ dir, worktree, rowKey }: { dir: string; worktree: OrcaWorktree; rowKey: string }) {
  const opening = read(openingWorkspace)
  const pruning = read(pruningWorkspaces)
  const openingThis = opening?.rowKey === rowKey
  return (
    <Button
      size="xs"
      variant="outline"
      icon="folder"
      disabled={opening !== null || pruning !== null}
      tooltip={openWorkspaceTooltip(worktree)}
      onPress={() => openWorkspace(dir, worktree, rowKey)}
    >
      {openingThis ? 'Opening…' : 'Open'}
    </Button>
  )
}

function WorkspaceRow({ board, entry, orphan }: { board: BoardData; entry: WorkspaceEntry; orphan: WorkspaceOrphan | null }) {
  const { workspace: ws, worktree, status } = entry
  const boardTask = board.tasks.find((t) => t.id === ws.taskId) ?? null
  const taskState = ws.taskState ?? boardTask?.state ?? null
  const branchMismatch = Boolean(worktree && ws.branch && worktree.branch !== ws.branch)
  const showUnknownTaskBadge = !taskState && !(orphan && orphan.reasons.includes('task-gone'))
  return (
    <Box border={orphan ? orphan.tone : true} radius="sm" paddingX="sm" paddingY="xs">
      <Stack gap="xs">
        <Row gap="xs" align="center" justify="between">
          <Row gap="xs" align="center" wrap>
            <Code>{ws.taskId}</Code>
            {boardTask ? (
              <Link onPress={() => openTask(board, ws.taskId)}>{boardTask.title || '(no title)'}</Link>
            ) : (
              <Text size="xs" muted>
                (task not on board)
              </Text>
            )}
          </Row>
          {worktree ? <OpenWorkspaceButton dir={board.dir} worktree={worktree} rowKey={`ws:${ws.id}`} /> : null}
        </Row>
        <Row gap="xs" align="center" wrap>
          {taskState ? <StateBadge state={taskState} /> : showUnknownTaskBadge ? <Badge tone="warning">task unknown</Badge> : null}
          {orphan ? <Badge tone={orphan.tone}>{orphan.badge}</Badge> : null}
          <ExistenceBadge hasWorktree={worktree !== null} hostId={worktree?.hostId ?? null} status={status} />
          <DirtyBadge status={status} />
          {ws.actor ? (
            <Text size="xs" muted>
              {`@${ws.actor}`}
            </Text>
          ) : null}
          {ws.state && ws.state !== 'active' ? <Badge tone="neutral">{ws.state}</Badge> : null}
          {worktree?.isArchived ? <Badge tone="neutral">archived</Badge> : null}
        </Row>
        <Row gap="xs" align="center" wrap>
          <Code>{entry.branch ?? (worktree ? '(detached)' : '(no branch)')}</Code>
          {branchMismatch ? (
            <Text size="xs" tone="warning">
              {`(Dispatch: ${ws.branch})`}
            </Text>
          ) : null}
          {worktree && worktree.displayName && worktree.displayName !== entry.branch ? (
            <Text size="xs" muted>
              {`Orca: ${worktree.displayName}`}
            </Text>
          ) : null}
          {!worktree ? (
            <Text size="xs" muted>
              No matching Orca worktree
            </Text>
          ) : null}
        </Row>
        {orphan ? (
          <Text size="xs" tone={orphan.tone}>
            {orphan.message}
          </Text>
        ) : null}
        {ws.sequenceTasks.length > 1 ? (
          <Text size="xs" muted>
            {`Sequence: ${ws.sequenceTasks.join(' → ')}`}
          </Text>
        ) : null}
        {entry.path ? (
          <Text size="xs" muted truncate>
            {entry.path}
          </Text>
        ) : null}
      </Stack>
    </Box>
  )
}

function OtherWorktreeRow({ dir, item, orphan }: { dir: string; item: UnmatchedWorktree; orphan: WorktreeOrphan | null }) {
  const { worktree: wt, status } = item
  return (
    <Box border={orphan ? orphan.tone : true} radius="sm" paddingX="sm" paddingY="xs">
      <Stack gap="xs">
        <Row gap="xs" align="center" justify="between">
          <Row gap="xs" align="center" wrap>
            <Text size="sm" weight="medium">
              {wt.displayName || '(unnamed worktree)'}
            </Text>
            <Code>{wt.branch ?? '(detached)'}</Code>
          </Row>
          <OpenWorkspaceButton dir={dir} worktree={wt} rowKey={`wt:${wt.id}`} />
        </Row>
        <Row gap="xs" align="center" wrap>
          {orphan ? <Badge tone={orphan.tone}>{orphan.badge}</Badge> : null}
          <Badge tone="neutral">no Dispatch workspace</Badge>
          <ExistenceBadge hasWorktree hostId={wt.hostId} status={status} />
          <DirtyBadge status={status} />
          {wt.isArchived ? <Badge tone="neutral">archived</Badge> : null}
        </Row>
        {orphan ? (
          <Text size="xs" tone={orphan.tone}>
            {orphan.message}
          </Text>
        ) : null}
        <Text size="xs" muted truncate>
          {wt.path}
        </Text>
      </Stack>
    </Box>
  )
}
