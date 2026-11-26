// The Dispatch panel: the focused workspace's board, tasks grouped by Dispatch group with the TUI's
// filters, or the Create board prompt when the repo has none. A task's title opens the inspector,
// where its lifecycle and task actions run (src/inspector.tsx, ADR 0008). The board re-reads
// itself when dispatch.json changes on disk (ADR 0006). The Setup section above it shows the
// worker's Setup checks (src/setup-panel.tsx, ST-04), open when one fails.
// No build step: Orca strips the types and compiles the JSX when the panel loads.
import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Code,
  Collapsible,
  EmptyState,
  Heading,
  IconButton,
  Input,
  KeyValue,
  Link,
  on,
  plugin,
  read,
  Row,
  Select,
  set,
  Skeleton,
  Stack,
  storage,
  Tab,
  Tabs,
  Text,
  type PanelContext
} from 'orca'
import {
  ALL,
  actorLabel,
  actorsOf,
  DEFAULT_FILTERS,
  effectiveFilters,
  FILTER_LABELS,
  filterCounts,
  isStateFilter,
  issueLabel,
  STATE_FILTERS,
  visibleSections,
  type Filters,
  type GroupSection,
  type StateFilter
} from './filters.ts'
import { requestError } from './actions.ts'
import { attentionTaskIds, progressByTask } from './agent-progress.ts'
import { AgentHintBadge, onAgentProgress, onAgentProgressStorageChange, readAgentProgress } from './agent-progress-panel.tsx'
import { BoardOutcome, clearOutcomeTimers, GroupActions, isActing, openIssue, openScreen, openTask, reportTerminalOutcome, ScreenView, screenOf, setActionHooks, StateBadge, syncDetail } from './inspector.tsx'
import type { AgentProgress, BoardData, BoardView, StateCounts, TaskView, WorkspaceContext } from './protocol.ts'
import { onRunProgress } from './run-panel.tsx'
import { BlockedNote, blockedReason, checkSetup, SetupSection } from './setup-panel.tsx'
import { abortWorkspaces, loadWorkspaces, syncWorkspaces, WorkspacesView } from './workspaces-panel.tsx'

type BoardTab = 'tasks' | 'workspaces'

/** The focused workspace; undefined until the first `workspace.changed`. */
const context = atom<WorkspaceContext | null | undefined>(undefined)
/** The worker's last answer; null while the first one is on its way. */
const view = atom<BoardView | null>(null)
const loading = atom(false)
/** Active top-level tab on a bound board (`tasks` or `workspaces`). */
const boardTab = atom<BoardTab>('boardTab', 'tasks', { persist: 'plugin' })
/** The Create board directory as the person edits it, per repo id. */
const drafts = atom<Record<string, string>>('dirDrafts', {}, { persist: 'plugin' })
const creating = atom(false)
/** Why the last Create board failed; shown in the form so the person can fix the directory. */
const createError = atom<{ code: string; message: string; detail?: string } | null>(null)

/** The state filter, the same for every board. */
const stateFilter = atom<string>('stateFilter', DEFAULT_FILTERS.state, { persist: 'plugin' })
/** Group and actor filters per board directory: groups and actors differ between boards. */
const scoped = atom<Record<string, { group: string; actor: string }>>('boardFilters', {}, { persist: 'plugin' })
const search = atom('search', '')
/** Collapsed groups, keyed `<board dir>\n<group id>`. */
const collapsed = atom<Record<string, boolean>>('collapsedGroups', {}, { persist: 'plugin' })

/** How often a visible panel re-arms the worker's watch and compares stamps (ADR 0006). */
export const WATCH_INTERVAL_MS = 30_000
/** A board drawn with more rows than this is cut, to stay inside Orca's render limits. */
export const MAX_ROWS = 200
const BUSY_RETRY_MS = 1_000

let seq = 0
let inflight: AbortController | null = null
/** A change on disk heard while an action ran: compared with the board the action answers. */
let heardDuring: { stamp: string | null | undefined } | null = null

function isWorkspacesTab(): boolean {
  return read(boardTab) === 'workspaces'
}

function selectTab(v: BoundView, value: string): void {
  const next: BoardTab = value === 'workspaces' ? 'workspaces' : 'tasks'
  set(boardTab, next)
  if (next === 'workspaces') void loadWorkspaces(v.board.dir, v.repo.id, v.board.stamp)
}

/**
 * Asks the worker for the board. `reuse` is a re-read of the same workspace after a change on
 * disk: the worker skips finding the repo, and a busy board keeps the current view and is retried
 * once (after that, the next change or watch tick reads it).
 */
async function refresh({ reuse = false, retried = false, forceSetup = false }: { reuse?: boolean; retried?: boolean; forceSetup?: boolean } = {}): Promise<void> {
  const ctx = read(context)
  if (ctx === undefined) return
  const mine = ++seq
  inflight?.abort()
  const controller = new AbortController()
  inflight = controller
  set(loading, true)
  if (!reuse) set(createError, null)
  try {
    const answer = await plugin.request('board.current', { context: ctx, ...(reuse ? { reuse: true } : {}) }, { signal: controller.signal })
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
    }
    // A re-read of the same board keeps its Setup results; a new focus, a setting or Refresh asks
    // again (the worker answers from its cache unless forced).
    void checkSetup(setupDir(answer), { always: !reuse, force: forceSetup })
  } catch (e) {
    if (mine !== seq || controller.signal.aborted) return
    set(view, { state: 'error', repo: null, dir: null, error: requestError(e) })
    void checkSetup(null, { always: !reuse, force: forceSetup })
  } finally {
    if (mine === seq) set(loading, false)
  }
}

/**
 * An action's answer (src/inspector.tsx): draw its fresh board at once. If dispatch.json changed
 * on disk while it ran and the answer's board is not that change, read the board again.
 */
function applyBoard(board: BoardData | null): void {
  const v = read(view)
  if (board && v?.state === 'bound' && v.board.dir === board.dir) {
    set(view, { ...v, board })
    syncDetail(board)
    if (isWorkspacesTab()) syncWorkspaces(board, v.repo.id)
  }
  const heard = heardDuring
  heardDuring = null
  if (heard && (!board || heard.stamp === undefined || heard.stamp !== board.stamp)) void refresh({ reuse: true })
}

/** Refresh: the board and every Setup check, run again. */
function refreshAll(): Promise<void> {
  return refresh({ forceSetup: true })
}

/** The board directory Setup runs doctor in: a bound board's, or the one an error names. */
function setupDir(v: BoardView): string | null {
  if (v.state === 'bound') return v.board.dir
  if (v.state === 'error') return v.dir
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
 * lost its watch) and re-reads when dispatch.json is not what the panel last read. The panel's
 * timer calls it; exported so a test can call it without waiting for the timer.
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

async function createBoard(repoId: string, dir: string): Promise<void> {
  set(creating, true)
  set(createError, null)
  const mine = ++seq
  inflight?.abort()
  try {
    const answer = await plugin.request('board.create', { repoId, dir }, { timeoutMs: 60_000 })
    if (mine !== seq) return
    if (answer.state === 'error') set(createError, answer.error)
    else set(view, answer)
  } catch (e) {
    if (mine === seq) set(createError, requestError(e))
  } finally {
    set(creating, false)
  }
  const v = read(view)
  if (v) void checkSetup(setupDir(v))
}

/** Same workspace (name and branch) as before: only terminals changed. */
function sameWorkspace(a: WorkspaceContext | null | undefined, b: WorkspaceContext | null): boolean {
  if (!a || !b) return a === b
  return a.displayName === b.displayName && a.branch === b.branch
}

function eventMatchesRepo(workspaceId: string, repoId: string): boolean {
  const sep = workspaceId.indexOf('::')
  return sep <= 0 || workspaceId.slice(0, sep) === repoId
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    // Fires once with the current context on subscribe, then on every focus or terminal change.
    on('workspace.changed', ({ context: next }) => {
      const previous = read(context)
      const current = read(view)
      set(context, next)
      // Terminal changes only matter while the repo is unknown: a terminal can tell it.
      if (sameWorkspace(previous, next) && current !== null && current.state !== 'no-repo') return
      void refresh()
    }),
    plugin.on('board.changed', (change) => {
      if (change.reason === 'settings') return void refresh()
      // Another board changing on disk is none of this panel's business, and a change this
      // panel already shows (its own action's answer) needs no read.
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
    on('workspace.created', (event) => {
      const v = read(view)
      if (v?.state === 'bound' && isWorkspacesTab() && !screenOf(v.board.dir) && eventMatchesRepo(event.workspaceId, v.repo.id))
        void loadWorkspaces(v.board.dir, v.repo.id, v.board.stamp, { background: true })
    }),
    on('workspace.removed', (event) => {
      const v = read(view)
      if (v?.state === 'bound' && isWorkspacesTab() && !screenOf(v.board.dir) && eventMatchesRepo(event.workspaceId, v.repo.id))
        void loadWorkspaces(v.board.dir, v.repo.id, v.board.stamp, { background: true })
    })
  )
  setActionHooks({
    applied: applyBoard,
    screenClosed: (dir) => {
      const v = read(view)
      if (v?.state === 'bound' && v.board.dir === dir && isWorkspacesTab()) syncWorkspaces(v.board, v.repo.id)
    }
  })
  const timer = setInterval(() => {
    if (read(ctx.visible)) void checkStamp()
  }, WATCH_INTERVAL_MS)
  ctx.subscriptions.push(
    {
      dispose: () => {
        clearInterval(timer)
        abortWorkspaces()
      }
    },
    { dispose: clearOutcomeTimers }
  )
}

/** The filters as the person set them for the board in `dir`. */
function filtersFor(dir: string): Filters {
  const state = read(stateFilter)
  const own = read(scoped)[dir]
  return {
    state: isStateFilter(state) ? state : DEFAULT_FILTERS.state,
    group: own?.group ?? ALL,
    actor: own?.actor ?? ALL,
    search: read(search)
  }
}

function setScoped(dir: string, change: Partial<{ group: string; actor: string }>): void {
  const all = read(scoped)
  const own = all[dir] ?? { group: ALL, actor: ALL }
  set(scoped, { ...all, [dir]: { ...own, ...change } })
}

function clearFilters(dir: string): void {
  set(stateFilter, DEFAULT_FILTERS.state)
  set(search, '')
  setScoped(dir, { group: ALL, actor: ALL })
}

const COUNT_ORDER: (keyof StateCounts)[] = ['proposed', 'ready', 'blocked', 'doing', 'review', 'done', 'paused']
const COUNT_TONE: Partial<Record<string, 'accent' | 'success' | 'warning' | 'danger'>> = {
  ready: 'accent',
  doing: 'accent',
  blocked: 'warning',
  review: 'warning',
  done: 'success'
}

function Counts({ counts, total }: { counts: StateCounts; total: number }) {
  return (
    <Stack gap="xs">
      <Text size="sm" weight="medium">
        {`${total} ${total === 1 ? 'task' : 'tasks'}`}
      </Text>
      <Row gap="xs" wrap>
        {COUNT_ORDER.filter((s) => counts[s] > 0).map((s) => (
          <Badge key={s} tone={COUNT_TONE[s] ?? 'neutral'}>
            {`${s} ${counts[s]}`}
          </Badge>
        ))}
      </Row>
    </Stack>
  )
}

function Problems({ problems }: { problems: string[] }) {
  if (problems.length === 0) return null
  return (
    <Callout tone="warning" title="Some Boards lines were ignored">
      <Stack gap="xs">
        {problems.map((p) => (
          <Text key={p} size="sm">
            {p}
          </Text>
        ))}
      </Stack>
    </Callout>
  )
}

function RefreshButton() {
  return (
    <Button variant="ghost" size="sm" icon="refresh" disabled={read(loading)} onPress={refreshAll}>
      Refresh
    </Button>
  )
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

type BoundView = Extract<BoardView, { state: 'bound' }>

function Board({ v }: { v: BoundView }) {
  const board = v.board
  const filters = effectiveFilters(board, filtersFor(board.dir))
  const screen = screenOf(board.dir)
  const tab: BoardTab = read(boardTab) === 'workspaces' ? 'workspaces' : 'tasks'
  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Heading level={2}>{v.repo.name || board.name || 'Dispatch board'}</Heading>
        <Row gap="xs" align="center">
          <Badge tone="success">{v.source === 'setting' ? 'Bound' : 'Found'}</Badge>
          <IconButton icon="refresh" label="Refresh" tooltip="Read the board again" size="sm" variant="ghost" disabled={read(loading)} onPress={refreshAll} />
        </Row>
      </Row>
      <Text muted size="xs" truncate>
        {`${v.repo.slug ?? v.repo.name} · ${board.dir}`}
      </Text>
      {screen ? (
        <ScreenView board={board} screen={screen} slug={v.repo.slug} repoId={v.repo.id} />
      ) : (
        <Tabs label="Board views" value={tab} onChange={(value) => selectTab(v, value)}>
          <Tab value="tasks" label="Tasks" icon="blocks">
            <BoardList v={v} filters={filters} />
          </Tab>
          <Tab value="workspaces" label="Workspaces" icon="branch">
            <WorkspacesView board={board} repo={v.repo} />
          </Tab>
        </Tabs>
      )}
    </Stack>
  )
}

function BoardList({ v, filters }: { v: BoundView; filters: Filters }) {
  const board = v.board
  const actionsOff = blockedReason('actions') !== null
  const progressMap = progressByTask(board, readAgentProgress())
  const attentionIds = attentionTaskIds(progressMap)
  return (
    <Stack gap="md">
      <Counts counts={board.counts} total={board.total} />
      <Row gap="xs" wrap>
        <Button size="sm" variant="outline" icon="add" disabled={board.groups.length === 0 || actionsOff} onPress={() => openScreen(board.dir, { kind: 'new-task' })}>
          New task
        </Button>
        <Button size="sm" variant="outline" icon="layers" disabled={actionsOff} onPress={() => openScreen(board.dir, { kind: 'new-group' })}>
          New group
        </Button>
      </Row>
      <BlockedNote gate="actions" />
      <BoardOutcome dir={board.dir} />
      <BoardNotes v={v} />
      {board.total === 0 ? (
        <EmptyState
          icon="blocks"
          title="No tasks yet"
          description={
            board.groups.length === 0
              ? 'Add a group, then tasks in it, here or with the dispatch CLI. The board updates by itself.'
              : 'Add a task here or with dispatch task add. The board updates by itself.'
          }
        />
      ) : (
        <>
          <FilterBar board={board} filters={filters} attentionIds={attentionIds} />
          <Sections board={board} filters={filters} slug={v.repo.slug} progressMap={progressMap} attentionIds={attentionIds} />
        </>
      )}
    </Stack>
  )
}

function BoardNotes({ v }: { v: BoundView }) {
  const warnings = v.board.warnings
  return (
    <>
      {warnings.length > 0 ? (
        <Collapsible title={`dispatch status: ${plural(warnings.length, 'warning')}`} defaultOpen={false}>
          <Stack gap="xs">
            {warnings.map((w, i) => (
              <Text key={`${i}:${w.code}`} size="sm" tone="warning">
                {w.message}
              </Text>
            ))}
          </Stack>
        </Collapsible>
      ) : null}
      {v.mismatch ? (
        <Callout tone="warning" title="Board is for another repo">
          <Text size="sm">{v.mismatch}</Text>
        </Callout>
      ) : null}
      {v.source === 'detected' ? (
        <Text muted size="xs">
          Found dispatch.json next to the repo. Add a line to Boards in Settings to bind another directory.
        </Text>
      ) : null}
      <Problems problems={v.problems} />
    </>
  )
}

function FilterBar({ board, filters, attentionIds }: { board: BoardData; filters: Filters; attentionIds: ReadonlySet<string> }) {
  const counts = filterCounts(board, filters, attentionIds)
  const actors = actorsOf(board.tasks)
  return (
    <Stack gap="xs">
      <Row gap="xs" wrap>
        <Select
          label="Show"
          value={filters.state}
          options={STATE_FILTERS.map((f) => ({ value: f, label: `${FILTER_LABELS[f]} (${counts[f]})` }))}
          onChange={(value) => set(stateFilter, value)}
        />
        <Select
          label="Group"
          value={filters.group}
          options={[{ value: ALL, label: 'All groups' }, ...board.groups.map((g) => ({ value: g.id, label: `${g.prefix} ${g.name}` }))]}
          onChange={(value) => setScoped(board.dir, { group: value })}
        />
        <Select
          label="Actor"
          value={filters.actor}
          disabled={actors.length === 0}
          options={[{ value: ALL, label: 'All actors' }, ...actors.map((a) => ({ value: a, label: a }))]}
          onChange={(value) => setScoped(board.dir, { actor: value })}
        />
      </Row>
      <Input
        label="Search tasks"
        labelHidden
        type="search"
        placeholder="Search id, title, description, actor, issue"
        value={filters.search}
        onChange={(value) => set(search, value)}
      />
    </Stack>
  )
}

function Sections({
  board,
  filters,
  slug,
  progressMap,
  attentionIds
}: {
  board: BoardData
  filters: Filters
  slug: string | null
  progressMap: ReadonlyMap<string, AgentProgress>
  attentionIds: ReadonlySet<string>
}) {
  const sections = visibleSections(board, filters, attentionIds)
  if (sections.length === 0) return <NothingShown board={board} filters={filters} />
  let budget = MAX_ROWS
  const shown = sections.reduce((n, s) => n + s.tasks.length, 0)
  return (
    <Stack gap="sm">
      {sections.map((section) => {
        const take = section.tasks.slice(0, Math.max(0, budget))
        budget -= take.length
        return take.length > 0 ? (
          <GroupBlock key={section.group.id || '-'} board={board} section={section} tasks={take} slug={slug} progressMap={progressMap} />
        ) : null
      })}
      {shown > MAX_ROWS ? (
        <Text muted size="xs">
          {`Showing ${MAX_ROWS} of ${shown} tasks. Narrow the filters or search to see the rest.`}
        </Text>
      ) : null}
    </Stack>
  )
}

function GroupBlock({
  board,
  section,
  tasks,
  slug,
  progressMap
}: {
  board: BoardData
  section: GroupSection
  tasks: TaskView[]
  slug: string | null
  progressMap: ReadonlyMap<string, AgentProgress>
}) {
  const key = `${board.dir}\n${section.group.id}`
  const title = section.group.prefix ? `${section.group.prefix} · ${section.group.name}` : section.group.name
  return (
    <Collapsible
      title={title}
      description={plural(section.tasks.length, 'task')}
      open={read(collapsed)[key] !== true}
      onChange={(open) => set(collapsed, { ...read(collapsed), [key]: !open })}
    >
      <Stack gap="xs">
        <GroupActions board={board} group={section.group.id} />
        {tasks.map((t) => (
          <TaskRow key={t.id} board={board} task={t} slug={slug} progress={progressMap.get(t.id) ?? null} />
        ))}
      </Stack>
    </Collapsible>
  )
}

function TaskRow({ board, task, slug, progress }: { board: BoardData; task: TaskView; slug: string | null; progress: AgentProgress | null }) {
  const actor = actorLabel(task)
  const issue = issueLabel(task, slug)
  return (
    <Box border radius="sm" paddingX="sm" paddingY="xs">
      <Stack gap="xs">
        <Row gap="xs" align="center">
          <Code>{task.id}</Code>
          <Link onPress={() => openTask(board, task.id)}>{task.title || '(no title)'}</Link>
        </Row>
        <Row gap="xs" align="center" wrap>
          <StateBadge state={task.state} />
          {progress ? (
            <AgentHintBadge
              taskId={task.id}
              progress={progress}
              onTerminalResult={(error) => reportTerminalOutcome(board.dir, 'board', error)}
            />
          ) : null}
          {task.requiresReview ? <Badge tone="neutral">requires review</Badge> : null}
          {issue && task.issue ? <IssueBadge dir={board.dir} label={issue} url={task.issue.url} /> : null}
          {task.commits > 0 ? (
            <Text size="xs" muted>
              {plural(task.commits, 'commit')}
            </Text>
          ) : null}
          {actor ? (
            <Text size="xs" muted>
              {actor}
            </Text>
          ) : null}
          {task.state === 'blocked' && task.blockedBy.length > 0 ? (
            <Text size="xs" tone="warning">
              {`waits on ${task.blockedBy.join(', ')}`}
            </Text>
          ) : null}
        </Row>
      </Stack>
    </Box>
  )
}

/**
 * The `#12` badge, with a button that opens the issue (a failure shows with the board's outcome).
 * A `Button`, not an `IconButton`: in Orca 1.4.256 a press on the row's IconButton was not granted
 * as a gesture ("shell.openExternal needs a click or key press in the frame"), while the
 * inspector's Button was (#24).
 */
function IssueBadge({ dir, label, url }: { dir: string; label: string; url: string }) {
  return (
    <Row gap="xs" align="center">
      <Badge tone="accent">{label}</Badge>
      <Button icon="open-external" tooltip={`Open issue ${label}: ${url}`} size="xs" variant="ghost" onPress={() => openIssue(dir, 'board', url)}>
        Open
      </Button>
    </Row>
  )
}

function NothingShown({ board, filters }: { board: BoardData; filters: Filters }) {
  const narrowed = filters.group !== ALL || filters.actor !== ALL || filters.search.trim() !== ''
  if (!narrowed && filters.state === 'not-done' && board.tasks.every((t) => t.state === 'done'))
    return (
      <EmptyState icon="check" title="All tasks are done" description={`${plural(board.tasks.length, 'task')} on this board, every one done.`}>
        <Button variant="outline" size="sm" onPress={() => set(stateFilter, 'all' satisfies StateFilter)}>
          Show all tasks
        </Button>
      </EmptyState>
    )
  return (
    <EmptyState
      icon="filter"
      title="No tasks match"
      description={narrowed ? 'Nothing matches these filters and search.' : `No task is ${FILTER_LABELS[filters.state].toLowerCase()}.`}
    >
      <Button variant="outline" size="sm" onPress={() => clearFilters(board.dir)}>
        Clear filters
      </Button>
    </EmptyState>
  )
}

function Body({ v }: { v: BoardView }) {
  switch (v.state) {
    case 'no-workspace':
      return <EmptyState icon="folder" title="No workspace focused" description="Open a workspace to see its Dispatch board." />

    case 'no-repo':
      return (
        <Stack gap="sm">
          <EmptyState
            icon="search"
            title="Can't tell which repo this is"
            description={
              v.reason === 'ambiguous'
                ? `${v.candidates.length} Orca worktrees are named "${v.workspace}" on this branch. Open a terminal in this workspace and Dispatch will find its repo.`
                : `"${v.workspace}" is not a worktree of a repo Orca knows.`
            }
          />
          {v.candidates.length > 0 ? (
            <Stack gap="xs">
              {v.candidates.map((c) => (
                <Code key={c}>{c}</Code>
              ))}
            </Stack>
          ) : null}
          <RefreshButton />
        </Stack>
      )

    case 'bound':
      return <Board v={v} />

    case 'unbound': {
      const repoId = v.repo.id
      const draft = read(drafts)[repoId] ?? v.dir
      const busy = read(creating)
      const failed = read(createError)
      return (
        <Stack gap="md">
          <Heading level={2}>No board yet</Heading>
          <KeyValue
            items={[
              { label: 'Repo', value: v.repo.slug ?? v.repo.name },
              { label: 'Repo path', value: v.repo.path }
            ]}
          />
          <Text size="sm">
            {v.fromSetting
              ? 'Boards binds this repo to the directory below, but it has no dispatch.json yet.'
              : 'Create a Dispatch board for this repo. The directory holds dispatch.json and is bound in Settings → Boards.'}
          </Text>
          <Input
            label="Board directory"
            value={draft}
            disabled={busy}
            onChange={(value) => set(drafts, { ...read(drafts), [repoId]: value })}
          />
          <Row gap="xs">
            <Button icon="add" disabled={busy || draft.trim() === ''} onPress={() => createBoard(repoId, draft)}>
              {busy ? 'Creating…' : 'Create board'}
            </Button>
            <RefreshButton />
          </Row>
          <Text muted size="xs">
            {`Runs dispatch init ${v.repo.path} in that directory.`}
          </Text>
          {failed ? (
            <Callout tone="danger" title={errorTitle(failed.code)}>
              <Stack gap="xs">
                <Text size="sm">{failed.message}</Text>
                {failed.detail ? <Code block>{failed.detail}</Code> : null}
              </Stack>
            </Callout>
          ) : null}
          <Problems problems={v.problems} />
        </Stack>
      )
    }

    case 'error':
      return (
        <Stack gap="md">
          <Callout tone="danger" title={errorTitle(v.error.code)}>
            <Stack gap="xs">
              <Text size="sm">{v.error.message}</Text>
              {v.error.detail ? <Code block>{v.error.detail}</Code> : null}
              {v.error.command ? (
                <Text muted size="xs">
                  {v.error.command}
                </Text>
              ) : null}
            </Stack>
          </Callout>
          {v.repo || v.dir ? (
            <KeyValue
              items={[
                ...(v.repo ? [{ label: 'Repo path', value: v.repo.path }] : []),
                ...(v.dir ? [{ label: 'Board', value: v.dir }] : [])
              ]}
            />
          ) : null}
          <RefreshButton />
        </Stack>
      )
  }
}

function errorTitle(code: string): string {
  switch (code) {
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
    case 'inside_repo':
    case 'invalid_dir':
    case 'board_mismatch':
      return 'Choose another directory'
    default:
      return "Couldn't read the board"
  }
}

export default function Panel() {
  const v = read(view)
  return (
    <Stack gap="md">
      <SetupSection />
      {v === null ? (
        read(context) === null ? (
          <Body v={{ state: 'no-workspace' }} />
        ) : (
          <Skeleton lines={3} label="Loading the board" />
        )
      ) : (
        <Body v={v} />
      )}
    </Stack>
  )
}
