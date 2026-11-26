// The Workspaces tab (WS-01, DO-09): lists Dispatch workspaces next to their Orca worktrees,
// showing branch, task state, whether the worktree is dirty, and whether it still exists.
import { atom, Badge, Box, Button, Callout, Code, Collapsible, EmptyState, Link, plugin, read, Row, set, Skeleton, Stack, Text } from 'orca'
import { requestError } from './actions.ts'
import { openTask, StateBadge } from './inspector.tsx'
import type { BoardData, RepoSummary, UnmatchedWorktree, ViewError, WorkspaceEntry, WorkspacesData, WorktreeStatus } from './protocol.ts'
import { workspaceSummary } from './workspaces.ts'

/** Cap drawn rows so a board with hundreds of workspaces stays inside Orca's render limits. */
export const MAX_WORKSPACES = 200

type WorkspacesState = {
  dir: string
  repoId: string
  /** The board stamp these workspaces were asked for. */
  stamp: string | null
  status: 'loading' | 'ok' | 'error'
  data: WorkspacesData | null
  error: ViewError | null
}

const state = atom<WorkspacesState | null>('workspacesState', null)

const BUSY_RETRY_MS = 1_000

let wsSeq = 0
let wsInflight: AbortController | null = null
let wsBusyTimer: ReturnType<typeof setTimeout> | null = null

function clearBusyTimer(): void {
  if (wsBusyTimer !== null) {
    clearTimeout(wsBusyTimer)
    wsBusyTimer = null
  }
}

/** Stops any in-flight `workspaces.list` request when the panel unmounts. */
export function abortWorkspaces(): void {
  wsSeq++
  clearBusyTimer()
  wsInflight?.abort()
  wsInflight = null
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

export function WorkspacesView({ board, repo }: { board: BoardData; repo: RepoSummary }) {
  const s = read(state)
  const mine = s && s.dir === board.dir && s.repoId === repo.id ? s : null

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
  const summary = workspaceSummary(data)
  const empty = data.entries.length === 0 && data.otherWorktrees.length === 0

  if (empty) {
    return (
      <Stack gap="md">
        {data.orcaTruncated ? <TruncatedNote /> : null}
        <EmptyState
          icon="branch"
          title="No workspaces yet"
          description="Run a task with an agent or create a workspace with dispatch workspace create to see it next to its Orca worktree."
        />
      </Stack>
    )
  }

  let budget = MAX_WORKSPACES
  const shownEntries = data.entries.slice(0, budget)
  budget -= shownEntries.length
  const shownOther = data.otherWorktrees.slice(0, Math.max(0, budget))
  const totalItems = data.entries.length + data.otherWorktrees.length
  const shownItems = shownEntries.length + shownOther.length

  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Row justify="between" align="center">
          <Text size="sm" weight="medium">
            {plural(summary.total, 'workspace')}
          </Text>
          {mine.status === 'loading' ? (
            <Text muted size="xs">
              Updating…
            </Text>
          ) : null}
        </Row>
        <Row gap="xs" wrap>
          {summary.inOrca > 0 ? <Badge tone="success">{`${summary.inOrca} in Orca`}</Badge> : null}
          {summary.dirty > 0 ? <Badge tone="warning">{`${summary.dirty} dirty`}</Badge> : null}
          {summary.missing > 0 ? <Badge tone="danger">{`${summary.missing} missing`}</Badge> : null}
          {summary.notInOrca > 0 ? <Badge tone="warning">{`${summary.notInOrca} not in Orca`}</Badge> : null}
          {summary.otherWorktrees > 0 ? <Badge tone="neutral">{`${summary.otherWorktrees} other`}</Badge> : null}
        </Row>
      </Stack>

      {data.orcaTruncated ? <TruncatedNote /> : null}

      {shownEntries.length > 0 ? (
        <Stack gap="xs">
          {shownEntries.map((entry) => (
            <WorkspaceRow key={entry.workspace.id} board={board} entry={entry} />
          ))}
        </Stack>
      ) : (
        <Text size="xs" muted>
          No Dispatch workspaces recorded on this board.
        </Text>
      )}

      {shownOther.length > 0 ? (
        <Collapsible title={`Other Orca worktrees (${data.otherWorktrees.length})`} defaultOpen>
          <Stack gap="xs">
            {shownOther.map((item) => (
              <OtherWorktreeRow key={item.worktree.id} item={item} />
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

function WorkspaceRow({ board, entry }: { board: BoardData; entry: WorkspaceEntry }) {
  const { workspace: ws, worktree, status } = entry
  const boardTask = board.tasks.find((t) => t.id === ws.taskId) ?? null
  const taskState = ws.taskState ?? boardTask?.state ?? null
  const branchMismatch = Boolean(worktree && ws.branch && worktree.branch !== ws.branch)
  return (
    <Box border radius="sm" paddingX="sm" paddingY="xs">
      <Stack gap="xs">
        <Row gap="xs" align="center">
          <Code>{ws.taskId}</Code>
          {boardTask ? (
            <Link onPress={() => openTask(board, ws.taskId)}>{boardTask.title || '(no title)'}</Link>
          ) : (
            <Text size="xs" muted>
              (task not on board)
            </Text>
          )}
        </Row>
        <Row gap="xs" align="center" wrap>
          {taskState ? <StateBadge state={taskState} /> : <Badge tone="warning">task unknown</Badge>}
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

function OtherWorktreeRow({ item }: { item: UnmatchedWorktree }) {
  const { worktree: wt, status } = item
  return (
    <Box border radius="sm" paddingX="sm" paddingY="xs">
      <Stack gap="xs">
        <Row gap="xs" align="center" wrap>
          <Text size="sm" weight="medium">
            {wt.displayName || '(unnamed worktree)'}
          </Text>
          <Code>{wt.branch ?? '(detached)'}</Code>
        </Row>
        <Row gap="xs" align="center" wrap>
          <Badge tone="neutral">no Dispatch workspace</Badge>
          <ExistenceBadge hasWorktree hostId={wt.hostId} status={status} />
          <DirtyBadge status={status} />
          {wt.isArchived ? <Badge tone="neutral">archived</Badge> : null}
        </Row>
        <Text size="xs" muted truncate>
          {wt.path}
        </Text>
      </Stack>
    </Box>
  )
}
