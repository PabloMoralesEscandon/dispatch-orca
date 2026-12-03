// A bound board as every surface draws it (the sidebar panel, src/panel.tsx, and the main-area
// editor): counts, New task and New group, tasks grouped by Dispatch group with the TUI's filters
// (ADR 0007), the inspector and forms in place of the list while one is open (src/inspector.tsx,
// ADR 0008), and the Workspaces and Logs tabs. Also the error view both surfaces show when the
// board cannot be read. The board's data and refreshes come from src/board-session.tsx.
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
  read,
  Row,
  Select,
  set,
  Stack,
  Switch,
  Tab,
  Tabs,
  Text,
  Toolbar,
  type OrcaNode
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
  matchingTaskIds,
  STATE_FILTERS,
  visibleSections,
  type Filters,
  type GroupSection,
  type StateFilter
} from './filters.ts'
import { attentionTaskIds, progressByTask } from './agent-progress.ts'
import { AgentHintBadge, readAgentProgress } from './agent-progress-panel.tsx'
import { boardTab, loading, refreshAll, selectTab, tabOf, type BoardTab, type BoundView } from './board-session.tsx'
import { BoardOutcome, GroupActions, openIssue, openScreen, openTask, reportTerminalOutcome, ScreenView, screenOf, StateBadge } from './inspector.tsx'
import { LogsView } from './logs-panel.tsx'
import type { AgentProgress, BoardData, BoardView, StateCounts, TaskView } from './protocol.ts'
import { BlockedNote, blockedReason } from './setup-panel.tsx'
import { WorkspacesView } from './workspaces-panel.tsx'
import { GraphTaskActions } from './graph-actions.tsx'
import { stateTone } from './state-tone.ts'

/** A board drawn with more rows than this is cut, to stay inside Orca's render limits. */
export const MAX_ROWS = 200

/** Whether the Tasks tab shows the grouped list or the tier graph (main-area editor only). */
export type TasksViewMode = 'list' | 'graph'

export type GraphViewProps = {
  board: BoardData
  filters: Filters
  /** Ids of tasks matching the active filters/search; tasks outside this set dim, or hide with `hideUnmatched`. */
  matchedIds: ReadonlySet<string>
  /** The board's Hide filtered-out tasks switch: leave tasks outside `matchedIds` out of the graph (MV-08). */
  hideUnmatched: boolean
  /** The graph's selected task (MV-09), kept per board while the inspector is open; null for none. */
  selectedId: string | null
  /** Selects a task, or clears the selection with null. */
  onSelectTask: (id: string | null) => void
  /** Opens the same task inspector as clicking a task in the list (the selected task's second click). */
  onOpenTask: (id: string) => void
  /** The selected task's quick actions (MV-10), for the graph's selection bar. */
  selectionActions: (task: TaskView) => OrcaNode
}

/** The state filter, the same for every board. */
const stateFilter = atom<string>('stateFilter', DEFAULT_FILTERS.state, { persist: 'plugin' })
/** Group and actor filters per board directory: groups and actors differ between boards. */
const scoped = atom<Record<string, { group: string; actor: string }>>('boardFilters', {}, { persist: 'plugin' })
const search = atom('search', '')
/** Collapsed groups, keyed `<board dir>\n<group id>`. */
const collapsed = atom<Record<string, boolean>>('collapsedGroups', {}, { persist: 'plugin' })
/**
 * List or graph view in the Tasks tab; only used by surfaces that pass `renderGraph` (the main-area
 * editor). Graph unless the person picked List (MV-11): an unset or unknown value opens the graph.
 */
const tasksView = atom<string>('tasksView', 'graph', { persist: 'plugin' })

function graphChosen(): boolean {
  return read(tasksView) !== 'list'
}

/** Hide filtered-out tasks in the graph, per board directory (MV-08); off unless set. */
const graphHide = atom<Record<string, boolean>>('graphHideFiltered', {}, { persist: 'plugin' })
/**
 * The graph's selected task per board directory (MV-09). Not persisted, and kept while the
 * inspector is open so Back to board returns to the same selection.
 */
const graphSelection = atom<Record<string, string | null>>('graphSelection', {})

function selectedIn(dir: string): string | null {
  return read(graphSelection)[dir] ?? null
}

function hidesFiltered(dir: string): boolean {
  return read(graphHide)[dir] === true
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
function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

function Counts({ counts, total }: { counts: StateCounts; total: number }) {
  return (
    <Stack gap="xs">
      <Text size="sm" weight="medium">
        {`${total} ${total === 1 ? 'task' : 'tasks'}`}
      </Text>
      <Row gap="xs" wrap>
        {COUNT_ORDER.filter((s) => counts[s] > 0).map((s) => (
          <Badge key={s} tone={stateTone(s)}>
            {`${s} ${counts[s]}`}
          </Badge>
        ))}
      </Row>
    </Stack>
  )
}

/** The Boards setting lines that were ignored, if any. */
export function Problems({ problems }: { problems: string[] }) {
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

/** Reads the board and runs every Setup check again. */
export function RefreshButton() {
  return (
    <Button variant="ghost" size="sm" icon="refresh" disabled={read(loading)} onPress={refreshAll}>
      Refresh
    </Button>
  )
}

const SOURCE_BADGE: Record<BoundView['source'], string> = { setting: 'Bound', detected: 'Found', file: 'Not bound' }

/** A bound board: its header, then the inspector or form open on it, or the Tasks and Workspaces tabs. */
export function Board({
  v,
  headerAction,
  banner,
  renderGraph,
  onLeaveGraph
}: {
  v: BoundView
  headerAction?: OrcaNode
  banner?: OrcaNode
  renderGraph?: (props: GraphViewProps) => OrcaNode
  onLeaveGraph?: () => void
}) {
  const board = v.board
  const filters = effectiveFilters(board, filtersFor(board.dir))
  const screen = screenOf(board.dir)
  const tab: BoardTab = tabOf(read(boardTab))
  return (
    <Stack gap="md">
      <Row justify="between" align="center" gap="xs" wrap>
        <Heading level={2}>{v.repo.name || board.name || 'Dispatch board'}</Heading>
        <Row gap="xs" align="center">
          <Badge tone={v.source === 'file' ? 'neutral' : 'success'}>{SOURCE_BADGE[v.source]}</Badge>
          {headerAction ?? null}
          <IconButton icon="refresh" label="Refresh" tooltip="Read the board again" size="sm" variant="ghost" disabled={read(loading)} onPress={refreshAll} />
        </Row>
      </Row>
      <Text muted size="xs" truncate>
        {`${v.repo.slug ?? v.repo.name} · ${board.dir}`}
      </Text>
      {banner ?? null}
      {screen ? (
        <ScreenView board={board} screen={screen} slug={v.repo.slug} repoId={v.repo.id} />
      ) : (
        <Tabs
          label="Board views"
          value={tab}
          onChange={(value) => {
            if (value !== 'tasks' && renderGraph && graphChosen()) onLeaveGraph?.()
            selectTab(v, value)
          }}
        >
          <Tab value="tasks" label="Tasks" icon="blocks">
            <BoardList v={v} filters={filters} renderGraph={renderGraph} onLeaveGraph={onLeaveGraph} />
          </Tab>
          <Tab value="workspaces" label="Workspaces" icon="branch">
            <WorkspacesView board={board} repo={v.repo} />
          </Tab>
          <Tab value="logs" label="Logs" icon="file-text">
            <LogsView board={board} />
          </Tab>
        </Tabs>
      )}
    </Stack>
  )
}

function TasksViewSwitch({ mode, onChange }: { mode: TasksViewMode; onChange: (next: TasksViewMode) => void }) {
  return (
    <Toolbar label="Task view" gap="xs">
      <Button
        size="sm"
        variant={mode === 'list' ? 'solid' : 'outline'}
        icon="layers"
        tooltip="Show tasks grouped in a list"
        onPress={() => onChange('list')}
      >
        List
      </Button>
      <Button
        size="sm"
        variant={mode === 'graph' ? 'solid' : 'outline'}
        icon="branch"
        tooltip="Show tasks as a tier dependency graph"
        onPress={() => onChange('graph')}
      >
        Graph
      </Button>
    </Toolbar>
  )
}

function BoardList({
  v,
  filters,
  renderGraph,
  onLeaveGraph
}: {
  v: BoundView
  filters: Filters
  renderGraph?: (props: GraphViewProps) => OrcaNode
  onLeaveGraph?: () => void
}) {
  const board = v.board
  const actionsOff = blockedReason('actions') !== null
  const progressMap = progressByTask(board, readAgentProgress())
  const attentionIds = attentionTaskIds(progressMap)
  const mode: TasksViewMode = renderGraph && graphChosen() ? 'graph' : 'list'
  const selectMode = (next: TasksViewMode) => {
    if (next !== 'graph' && mode === 'graph') onLeaveGraph?.()
    set(tasksView, next)
  }
  const openForm = (screen: { kind: 'new-task' } | { kind: 'new-group' }) => {
    if (mode === 'graph') onLeaveGraph?.()
    openScreen(board.dir, screen)
  }
  const selectGraphTask = (id: string | null) => set(graphSelection, { ...read(graphSelection), [board.dir]: id })
  const openGraphTask = (id: string) => {
    onLeaveGraph?.()
    openTask(board, id)
  }
  // After a quick action the selection stays on its task, unless another task was selected meanwhile.
  const followGraphTask = (id: string) => {
    const now = selectedIn(board.dir)
    if (now === null || now === id) selectGraphTask(id)
  }
  const selectionActions = (task: TaskView) => (
    <GraphTaskActions board={board} task={task} repoId={v.repo.id} onFollow={followGraphTask} onLeaveGraph={onLeaveGraph} />
  )
  const matchedIds = mode === 'graph' ? matchingTaskIds(board, filters, attentionIds) : null
  const createButtons = (
    <Row gap="xs" wrap>
      <Button size="sm" variant="outline" icon="add" disabled={board.groups.length === 0 || actionsOff} onPress={() => openForm({ kind: 'new-task' })}>
        New task
      </Button>
      <Button size="sm" variant="outline" icon="layers" disabled={actionsOff} onPress={() => openForm({ kind: 'new-group' })}>
        New group
      </Button>
    </Row>
  )
  return (
    <Stack gap="md">
      <Counts counts={board.counts} total={board.total} />
      {renderGraph ? (
        <Row justify="between" align="center" gap="xs" wrap>
          {createButtons}
          <TasksViewSwitch mode={mode} onChange={selectMode} />
        </Row>
      ) : (
        createButtons
      )}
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
          {mode === 'graph' && renderGraph && matchedIds ? (
            <Stack gap="sm">
              <Switch
                key="graph-hide"
                label="Hide filtered-out tasks"
                checked={hidesFiltered(board.dir)}
                onChange={(checked) => set(graphHide, { ...read(graphHide), [board.dir]: checked })}
              />
              {matchedIds.size === 0 ? (
                <GraphNothingMatches key="graph-empty" board={board} filters={filters} hidden={hidesFiltered(board.dir)} />
              ) : null}
              {renderGraph({
                board,
                filters,
                matchedIds,
                hideUnmatched: hidesFiltered(board.dir),
                selectedId: selectedIn(board.dir),
                onSelectTask: selectGraphTask,
                onOpenTask: openGraphTask,
                selectionActions
              })}
            </Stack>
          ) : (
            <Sections board={board} filters={filters} slug={v.repo.slug} progressMap={progressMap} attentionIds={attentionIds} />
          )}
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
      {v.source === 'file' ? (
        <Text muted size="xs">
          {`Opened from a board file. Boards in Settings does not bind ${v.repo.slug ?? v.repo.name} to this directory, so the sidebar shows another board for it, or none.`}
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
  // The row's accent: its border takes the state's tone, as a graph node's left edge does.
  const tone = stateTone(task.state)
  return (
    <Box border={tone === 'neutral' ? true : tone} radius="sm" paddingX="sm" paddingY="xs">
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

function GraphNothingMatches({ board, filters, hidden }: { board: BoardData; filters: Filters; hidden: boolean }) {
  const all = hidden ? 'all tasks are hidden from the graph' : 'all tasks in the graph are dimmed'
  const narrowed = filters.group !== ALL || filters.actor !== ALL || filters.search.trim() !== ''
  const allDone = !narrowed && filters.state === 'not-done' && board.tasks.every((t) => t.state === 'done')
  return (
    <Box direction="row" justify="between" align="center" gap="xs" wrap border radius="sm" paddingX="sm" paddingY="xs" background="muted">
      <Text size="xs" muted>
        {allDone
          ? `${plural(board.tasks.length, 'task')} on this board, every one done; ${all}.`
          : narrowed
            ? `No tasks match these filters and search; ${all}.`
            : `No task is ${FILTER_LABELS[filters.state].toLowerCase()}; ${all}.`}
      </Text>
      {allDone ? (
        <Button variant="outline" size="xs" onPress={() => set(stateFilter, 'all' satisfies StateFilter)}>
          Show all tasks
        </Button>
      ) : (
        <Button variant="outline" size="xs" onPress={() => clearFilters(board.dir)}>
          Clear filters
        </Button>
      )}
    </Box>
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

/** A board that could not be read: what failed, where, and Refresh. */
export function BoardError({ v }: { v: Extract<BoardView, { state: 'error' }> }) {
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

export function errorTitle(code: string): string {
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
    case 'missing_dir':
      return 'Board directory not found'
    case 'no_board':
      return 'No board in this directory'
    case 'unknown_repo':
      return "Orca doesn't know this board's repo"
    case 'inside_repo':
    case 'invalid_dir':
    case 'board_mismatch':
      return 'Choose another directory'
    default:
      return "Couldn't read the board"
  }
}
