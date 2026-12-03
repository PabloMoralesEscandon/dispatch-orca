// Main-area board view switching between list and tier graph (issue #20, MV-06):
// the List/Graph switch in Board, persisted view mode, filters and search dimming tasks instead
// of hiding them in Graph view, a first click on a node selecting it and a second opening the same
// task inspector as the list (MV-09), returning to Graph view and the selection on Back to board,
// and leaving the graph clearing interaction state.
import { Button, read, Stack, Text, type PanelContext } from 'orca'
import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import { PROGRESS_KEY, runStorageKey } from './agent-events.ts'
import { parseTaskDetail } from './board.ts'
import { connectBoard, refresh, setBoardSource, view as shown } from './board-session.tsx'
import { Board, MAX_ROWS, type GraphViewProps } from './board-view.tsx'
import { LIST_RICH, SHOW_RICH, STATUS_RICH } from './fixtures-actions.ts'
import { LIST_DONE, LIST_EMPTY, LIST_MIXED, recordedBoard, STATUS_DONE, STATUS_EMPTY, STATUS_MIXED } from './fixtures.ts'
import type { AgentProgress, BoardData, BoardView, TaskDetail, TaskView } from './protocol.ts'

let view: TestPanel | undefined
async function unmountView(): Promise<void> {
  if (!view) return
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
  view = undefined
}
afterEach(unmountView)

const REPO = { id: 'd-id', name: 'Dispatch', path: '/Users/me/orca/Dispatch', slug: 'PabloMoralesEscandon/dispatch-orca' }
const MIXED = recordedBoard(LIST_MIXED, STATUS_MIXED, '/Users/me/boards/dispatch')
const RICH = recordedBoard(LIST_RICH, STATUS_RICH, '/Users/me/boards/dispatch')
const DONE = recordedBoard(LIST_DONE, STATUS_DONE, '/Users/me/boards/dispatch')
const EMPTY = recordedBoard(LIST_EMPTY, STATUS_EMPTY, '/Users/me/boards/dispatch')

const bound = (board: BoardData): BoardView => ({
  state: 'bound',
  repo: REPO,
  board,
  source: 'setting',
  mismatch: null,
  problems: []
})

const shows = (text: string) => JSON.stringify(view?.tree()).includes(JSON.stringify(text))
const listTaskIds = () => (view?.findAll({ type: 'Code' }) ?? []).map((n) => n.text).filter((t) => /^[A-Z]+-\d+$/.test(t))

type GraphSnapshot = {
  taskIds: string[]
  matchedIds: string[]
  dimmedIds: string[]
}

/**
 * Mounts `<Board>` as the main-area editor does, passing a `renderGraph` component drawn with
 * Orca buttons so `mount()` can inspect `matchedIds` and click nodes end-to-end.
 */
async function mountMainBoard(
  board: BoardData,
  opts: {
    persisted?: Record<string, unknown>
    requests?: Record<string, (input: never) => unknown>
    storage?: Record<string, unknown>
  } = {}
) {
  let latest: GraphSnapshot | null = null
  let latestHide: boolean | null = null
  let latestSelected: string | null | undefined
  let clearSelection: (() => void) | null = null
  let leftGraph = 0
  let currentBoard = board

  // Each node button acts as TierGraph's node does: select it, or open it once it is selected.
  const renderGraph = ({ board: b, matchedIds, hideUnmatched, selectedId, onSelectTask, onOpenTask }: GraphViewProps) => {
    latestHide = hideUnmatched
    latestSelected = selectedId
    clearSelection = () => onSelectTask(null)
    const taskIds = b.tasks.map((t) => t.id)
    const matched = taskIds.filter((id) => matchedIds.has(id))
    const dimmed = taskIds.filter((id) => !matchedIds.has(id))
    latest = { taskIds, matchedIds: matched, dimmedIds: dimmed }
    return (
      <Stack gap="xs">
        <Text>{`GRAPH:${matched.length}/${taskIds.length}`}</Text>
        {b.tasks.map((t) => (
          <Button key={t.id} onPress={() => (t.id === selectedId ? onOpenTask(t.id) : onSelectTask(t.id))}>
            {`node:${t.id}:${matchedIds.has(t.id) ? 'match' : 'dim'}`}
          </Button>
        ))}
      </Stack>
    )
  }

  const surface = {
    setup(ctx: PanelContext) {
      setBoardSource(() => Promise.resolve(bound(currentBoard)))
      connectBoard(ctx)
      void refresh()
    },
    default() {
      const v = read(shown)
      if (v?.state === 'bound') {
        return <Board v={v} renderGraph={renderGraph} onLeaveGraph={() => leftGraph++} />
      }
      return <Text>Loading</Text>
    }
  }

  const host = mockHost({
    storage: opts.storage as never,
    requests: opts.requests as never
  })
  view = await mount(surface, {
    host,
    persisted: opts.persisted ? { plugin: opts.persisted } : undefined
  })
  await view.settled()
  return {
    get latest() {
      return latest
    },
    get leftGraph() {
      return leftGraph
    },
    get hideUnmatched() {
      return latestHide
    },
    get selectedId() {
      return latestSelected
    },
    clearSelection() {
      clearSelection?.()
    },
    setBoard(next: BoardData) {
      currentBoard = next
    }
  }
}

test('opens on Graph by default, switches to List and back, remembers the choice, and guards invalid persisted values', async () => {
  const ctx = await mountMainBoard(MIXED)

  // With nothing chosen yet the main board opens on Graph (MV-11), without persisting a choice.
  const listBtn = view!.find({ type: 'Button', text: 'List' })
  const graphBtn = view!.find({ type: 'Button', text: 'Graph' })
  assert.ok(listBtn && graphBtn, 'main board offers List and Graph buttons')
  assert.equal(graphBtn.props.variant, 'solid')
  assert.equal(listBtn.props.variant, 'outline')
  assert.equal(view!.persisted.plugin.tasksView, undefined, 'the default is not written as a choice')
  assert.equal(listTaskIds().length, 0, 'list rows are replaced by the graph')
  assert.ok(shows('GRAPH:5/6'))
  assert.deepEqual(ctx.latest, {
    taskIds: ['DE-01', 'DE-02', 'DE-03', 'DE-04', 'DO-01', 'DO-02'],
    matchedIds: ['DE-01', 'DE-02', 'DE-04', 'DO-01', 'DO-02'],
    dimmedIds: ['DE-03']
  })
  assert.equal(ctx.leftGraph, 0)

  // Switch to List view; onLeaveGraph runs and the choice is persisted.
  await view!.press({ type: 'Button', text: 'List' })
  assert.equal(view!.find({ type: 'Button', text: 'List' })?.props.variant, 'solid')
  assert.equal(view!.find({ type: 'Button', text: 'Graph' })?.props.variant, 'outline')
  assert.equal(view!.persisted.plugin.tasksView, 'list')
  assert.equal(ctx.leftGraph, 1)
  assert.deepEqual(listTaskIds(), ['DE-01', 'DE-02', 'DE-04', 'DO-01', 'DO-02'])
  assert.equal(shows('GRAPH:'), false)

  // Switch back to Graph view.
  await view!.press({ type: 'Button', text: 'Graph' })
  assert.equal(view!.persisted.plugin.tasksView, 'graph')
  assert.equal(view!.find({ type: 'Button', text: 'Graph' })?.props.variant, 'solid')
  assert.ok(shows('GRAPH:5/6'))

  // A person who chose List keeps List when the board opens again.
  await unmountView()
  const keptList = await mountMainBoard(MIXED, { persisted: { tasksView: 'list' } })
  assert.equal(view!.find({ type: 'Button', text: 'List' })?.props.variant, 'solid')
  assert.deepEqual(listTaskIds(), ['DE-01', 'DE-02', 'DE-04', 'DO-01', 'DO-02'])
  assert.equal(keptList.latest, null, 'graph is not rendered while in List view')

  // Remounting with persisted tasksView = 'graph' opens directly on Graph.
  await unmountView()
  const reopened = await mountMainBoard(MIXED, { persisted: { tasksView: 'graph' } })
  assert.equal(view!.find({ type: 'Button', text: 'Graph' })?.props.variant, 'solid')
  assert.ok(reopened.latest !== null && reopened.latest.taskIds.length === 6)

  // An unknown persisted tasksView is not a choice: it falls back to the Graph default.
  await unmountView()
  const invalid = await mountMainBoard(MIXED, { persisted: { tasksView: 'timeline' } })
  assert.equal(view!.find({ type: 'Button', text: 'Graph' })?.props.variant, 'solid')
  assert.ok(invalid.latest !== null && invalid.latest.taskIds.length === 6)
})

test('with nothing chosen, leaving the default Graph via the Workspaces tab calls onLeaveGraph', async () => {
  const ctx = await mountMainBoard(MIXED, {
    requests: {
      'workspaces.list': () => ({ ok: true, data: { dir: MIXED.dir, repoId: REPO.id, entries: [], otherWorktrees: [], orcaTruncated: false, stamp: MIXED.stamp } })
    }
  })
  assert.equal(view!.find({ type: 'Button', text: 'Graph' })?.props.variant, 'solid')
  await view!.select({ type: 'Tabs', label: 'Board views' }, 'workspaces')
  assert.equal(ctx.leftGraph, 1)
  assert.equal(view!.persisted.plugin.tasksView, undefined, 'changing tabs is not a view choice')
})

test('filters and search dim non-matching tasks instead of removing them, and survive List/Graph switches', async () => {
  const ctx = await mountMainBoard(MIXED, { persisted: { tasksView: 'graph' } })

  // Default Show: Not done keeps done task DE-03 in the graph, dimmed.
  assert.deepEqual(ctx.latest?.taskIds, ['DE-01', 'DE-02', 'DE-03', 'DE-04', 'DO-01', 'DO-02'])
  assert.deepEqual(ctx.latest?.dimmedIds, ['DE-03'])

  // Show: All undims every task.
  await view!.select({ label: 'Show' }, 'all')
  assert.deepEqual(ctx.latest?.dimmedIds, [])
  assert.equal(ctx.latest?.matchedIds.length, 6)

  // Group filter dims tasks outside DO without removing them.
  await view!.select({ label: 'Group' }, 'DO')
  assert.equal(ctx.latest?.taskIds.length, 6)
  assert.deepEqual(ctx.latest?.matchedIds, ['DO-01', 'DO-02'])
  assert.deepEqual(ctx.latest?.dimmedIds, ['DE-01', 'DE-02', 'DE-03', 'DE-04'])

  // Actor filter narrows matchedIds further while keeping all 6 tasks placed.
  await view!.select({ label: 'Actor' }, 'claude')
  assert.equal(ctx.latest?.taskIds.length, 6)
  assert.deepEqual(ctx.latest?.matchedIds, ['DO-01'])

  // Switching to List and back preserves the exact active filters.
  await view!.press({ type: 'Button', text: 'List' })
  assert.deepEqual(listTaskIds(), ['DO-01'])
  await view!.press({ type: 'Button', text: 'Graph' })
  assert.deepEqual(ctx.latest?.matchedIds, ['DO-01'])
  assert.equal(ctx.latest?.taskIds.length, 6)

  // Reset group/actor and test Search over title and linked issue.
  await view!.select({ label: 'Group' }, '*')
  await view!.select({ label: 'Actor' }, '*')
  await view!.type({ label: 'Search tasks' }, '#12', { replace: true })
  assert.deepEqual(ctx.latest?.matchedIds, ['DO-01'])
  assert.equal(ctx.latest?.taskIds.length, 6)

  // Zero-match search still renders the full graph (all dimmed) plus an inline Clear filters action.
  await view!.type({ label: 'Search tasks' }, 'zzz', { replace: true })
  assert.equal(ctx.latest?.taskIds.length, 6, 'graph stays mounted even when 0 tasks match')
  assert.deepEqual(ctx.latest?.matchedIds, [])
  assert.ok(shows('No tasks match these filters and search; all tasks in the graph are dimmed.'))
  await view!.press({ type: 'Button', text: 'Clear filters' })
  assert.deepEqual(ctx.latest?.matchedIds, ['DE-01', 'DE-02', 'DE-04', 'DO-01', 'DO-02'])
  assert.equal(view!.valueOf({ label: 'Search tasks' }), '')

  // Zero-match state filter (not narrowed by group/actor/search) names the state and keeps the graph mounted.
  await view!.select({ label: 'Show' }, 'ready')
  assert.equal(ctx.latest?.taskIds.length, 6)
  assert.deepEqual(ctx.latest?.matchedIds, [])
  assert.ok(shows('No task is ready; all tasks in the graph are dimmed.'))
  await view!.press({ type: 'Button', text: 'Clear filters' })
  assert.deepEqual(ctx.latest?.matchedIds, ['DE-01', 'DE-02', 'DE-04', 'DO-01', 'DO-02'])
})

test('all-done board and agent attention hints work in Graph view without hiding tasks', async () => {
  // All-done board under default Show: Not done keeps all 3 tasks dimmed and offers Show all tasks.
  const doneCtx = await mountMainBoard(DONE, { persisted: { tasksView: 'graph' } })
  assert.deepEqual(doneCtx.latest?.taskIds, ['DE-01', 'DE-02', 'RE-01'])
  assert.deepEqual(doneCtx.latest?.matchedIds, [])
  assert.ok(shows('3 tasks on this board, every one done; all tasks in the graph are dimmed.'))
  await view!.press({ type: 'Button', text: 'Show all tasks' })
  assert.deepEqual(doneCtx.latest?.matchedIds, ['DE-01', 'DE-02', 'RE-01'])
  assert.deepEqual(doneCtx.latest?.dimmedIds, [])
  await unmountView()

  // Live agent-progress needs-attention joins the Attention filter in Graph view too.
  const progress: AgentProgress = {
    dir: MIXED.dir,
    taskId: 'DO-01',
    tasks: ['DO-01'],
    agent: 'claude',
    workspace: 'DO-01',
    worktreePath: '/work/claude-DO-01',
    terminal: 'term_do01',
    hint: 'needs-attention',
    state: 'waiting',
    mainAgentState: 'waiting',
    outcome: null,
    stateStartedAt: 1_794_924_554_000,
    receivedAt: 1_794_924_554_100,
    paneKey: 'pane-do01',
    title: 'Claude waiting',
    workspaceRemoved: false,
    workspaceRemovedAt: null,
    updatedAt: 1_794_924_554_100
  }
  const attnCtx = await mountMainBoard(MIXED, {
    persisted: { tasksView: 'graph', stateFilter: 'attention' },
    storage: { [PROGRESS_KEY]: { [runStorageKey(MIXED.dir, 'DO-01')]: progress } }
  })
  assert.deepEqual(attnCtx.latest?.matchedIds, ['DE-01', 'DE-04', 'DO-01', 'DO-02'])
  assert.deepEqual(attnCtx.latest?.dimmedIds, ['DE-02', 'DE-03'])
})

test('a first click selects a graph node, a second opens the same task inspector as the list, and Back returns to the selection', async () => {
  const shownIds: string[] = []
  const detailDe02 = parseTaskDetail(SHOW_RICH.tasks[0]) as TaskDetail
  const detailDe01: TaskDetail = {
    ...detailDe02,
    id: 'DE-01',
    title: 'Schema',
    description: 'Done task detail.',
    state: 'done',
    storedState: 'done',
    assignedTo: null,
    completedBy: 'claude'
  }
  const ctx = await mountMainBoard(RICH, {
    persisted: { tasksView: 'graph' },
    requests: {
      'task.show': ({ id }: { dir: string; id: string }) => {
        shownIds.push(id)
        return { ok: true, task: id === 'DE-01' ? detailDe01 : detailDe02, stamp: RICH.stamp }
      }
    }
  })
  assert.equal(ctx.selectedId, null, 'nothing is selected at first')

  // The first click on matching node DE-02 selects it and stays on the graph.
  await view!.press({ type: 'Button', text: 'node:DE-02:match' })
  assert.equal(ctx.selectedId, 'DE-02')
  assert.deepEqual(shownIds, [])
  assert.equal(ctx.leftGraph, 0)
  assert.equal(shows('Task inspector'), false)

  // The second click opens the inspector, clearing graph hover/focus first.
  await view!.press({ type: 'Button', text: 'node:DE-02:match' })
  assert.deepEqual(shownIds, ['DE-02'])
  assert.equal(ctx.leftGraph, 1, 'opening clears graph hover/focus before the inspector')
  assert.ok(shows('← Back to board'))
  assert.ok(shows('Task inspector'))
  assert.ok(shows(detailDe02.description))
  assert.ok(shows('Finish'), 'same lifecycle actions as opening from the list')
  const graphInspectorTree = view!.tree()

  // Back to board returns directly to Graph view with DE-02 still selected.
  await view!.press({ type: 'Button', text: '← Back to board' })
  assert.equal(view!.find({ type: 'Button', text: 'Graph' })?.props.variant, 'solid')
  assert.equal(ctx.selectedId, 'DE-02')
  assert.ok(view!.find({ type: 'Button', text: 'node:DE-01:dim' }), 'done task DE-01 is dimmed in Graph view')

  // Switch to List view and open DE-02 from the list: the rendered inspector tree is identical.
  await view!.press({ type: 'Button', text: 'List' })
  await view!.press({ type: 'Link', text: 'Task inspector' })
  assert.deepEqual(view!.tree(), graphInspectorTree, 'a graph node opens the exact same inspector as the list')
  await view!.press({ type: 'Button', text: '← Back to board' })
  await view!.press({ type: 'Button', text: 'Graph' })
  assert.equal(ctx.selectedId, 'DE-02', 'the selection outlasts a trip through List view')

  // Clicking another (dimmed, done) node moves the selection; its second click opens it.
  const before = shownIds.length
  await view!.press({ type: 'Button', text: 'node:DE-01:dim' })
  assert.equal(ctx.selectedId, 'DE-01')
  assert.equal(shownIds.length, before, 'selecting asks for no task')
  await view!.press({ type: 'Button', text: 'node:DE-01:dim' })
  assert.deepEqual(shownIds.slice(before), ['DE-01'])
  assert.ok(shows('Done task detail.'))
  await view!.press({ type: 'Button', text: '← Back to board' })
  assert.equal(ctx.selectedId, 'DE-01')

  // Clearing (background click or Escape in the graph) leaves nothing selected; the next click selects again.
  ctx.clearSelection()
  await view!.settled()
  assert.equal(ctx.selectedId, null)
  await view!.press({ type: 'Button', text: 'node:DE-01:dim' })
  assert.equal(ctx.selectedId, 'DE-01')
  assert.equal(shownIds.length, before + 1)
})

test('the graph selection is kept per board', async () => {
  const ctx = await mountMainBoard(MIXED, { persisted: { tasksView: 'graph' } })
  await view!.press({ type: 'Button', text: 'node:DO-01:match' })
  assert.equal(ctx.selectedId, 'DO-01')
  await unmountView()
  const other = await mountMainBoard({ ...MIXED, dir: '/Users/me/boards/other' }, { persisted: { tasksView: 'graph' } })
  assert.equal(other.selectedId, null, 'another board directory starts with nothing selected')
})

test('leaving Graph via Workspaces tab or New task calls onLeaveGraph, while leaving List does not', async () => {
  const ctx = await mountMainBoard(MIXED, {
    persisted: { tasksView: 'list' },
    requests: {
      'workspaces.list': () => ({ ok: true, data: { dir: MIXED.dir, repoId: REPO.id, entries: [], otherWorktrees: [], orcaTruncated: false, stamp: MIXED.stamp } })
    }
  })

  // Switching to Workspaces while in List view does not call onLeaveGraph.
  await view!.select({ type: 'Tabs', label: 'Board views' }, 'workspaces')
  assert.equal(ctx.leftGraph, 0)
  await view!.select({ type: 'Tabs', label: 'Board views' }, 'tasks')

  // Switch to Graph, then leave via Workspaces tab.
  await view!.press({ type: 'Button', text: 'Graph' })
  await view!.select({ type: 'Tabs', label: 'Board views' }, 'workspaces')
  assert.equal(ctx.leftGraph, 1)

  // Return to Tasks (still Graph), open New task and New group, and verify live board refresh keeps Graph view.
  await view!.select({ type: 'Tabs', label: 'Board views' }, 'tasks')
  assert.equal(view!.find({ type: 'Button', text: 'Graph' })?.props.variant, 'solid')
  await view!.press({ type: 'Button', text: 'New task' })
  assert.equal(ctx.leftGraph, 2)
  assert.ok(shows('New task'))
  await view!.press({ type: 'Button', text: '← Back to board' })
  assert.equal(view!.find({ type: 'Button', text: 'Graph' })?.props.variant, 'solid')

  await view!.press({ type: 'Button', text: 'New group' })
  assert.equal(ctx.leftGraph, 3)
  assert.ok(shows('New group'))
  await view!.press({ type: 'Button', text: '← Back to board' })
  assert.equal(view!.find({ type: 'Button', text: 'Graph' })?.props.variant, 'solid')

  // Live board update on disk refreshes the graph tasks and matchedIds without leaving Graph view.
  const updated: BoardData = {
    ...MIXED,
    stamp: 'stamp-2',
    tasks: MIXED.tasks.map((t) => (t.id === 'DO-01' ? { ...t, state: 'done', assignedTo: null, completedBy: 'claude' } : t))
  }
  ctx.setBoard(updated)
  await view!.post('board.changed', { reason: 'disk', dir: MIXED.dir, stamp: 'stamp-2' })
  assert.equal(view!.find({ type: 'Button', text: 'Graph' })?.props.variant, 'solid')
  assert.deepEqual(ctx.latest?.dimmedIds, ['DE-03', 'DO-01'])
})

test('empty board and large boards (> MAX_ROWS) work cleanly in Graph view', async () => {
  const emptyCtx = await mountMainBoard(EMPTY, { persisted: { tasksView: 'graph' } })
  assert.ok(shows('No tasks yet'))
  assert.ok(view!.find({ type: 'Button', text: 'List' }) && view!.find({ type: 'Button', text: 'Graph' }))
  assert.equal(emptyCtx.latest, null)
  await unmountView()

  // Build a board with more tasks than MAX_ROWS to confirm Graph view never truncates tasks.
  const total = MAX_ROWS + 15
  const tasks: TaskView[] = Array.from({ length: total }, (_, i) => ({
    id: `DE-${String(i + 1).padStart(3, '0')}`,
    title: `Task ${i + 1}`,
    description: '',
    group: 'DE',
    state: i % 3 === 0 ? 'done' : 'ready',
    requiresReview: false,
    commits: 0,
    assignedTo: null,
    startedBy: null,
    completedBy: i % 3 === 0 ? 'claude' : null,
    blockedBy: [],
    issue: null,
    workspace: null,
    dependsOn: i > 0 && i % 5 !== 0 ? [`DE-${String(i).padStart(3, '0')}`] : [],
    dependents: []
  }))
  const largeBoard: BoardData = {
    dir: '/Users/me/boards/large',
    name: 'Large',
    repoPath: REPO.path,
    groups: [{ id: 'DE', name: 'Dev', prefix: 'DE', description: '' }],
    tasks,
    counts: {
      proposed: 0,
      ready: tasks.filter((t) => t.state === 'ready').length,
      blocked: 0,
      doing: 0,
      review: 0,
      done: tasks.filter((t) => t.state === 'done').length,
      paused: 0
    },
    total,
    warnings: [],
    stamp: 'large-1'
  }
  const largeCtx = await mountMainBoard(largeBoard, { persisted: { tasksView: 'graph' } })
  assert.equal(largeCtx.latest?.taskIds.length, total, 'graph receives every task without MAX_ROWS truncation')
  assert.equal(largeCtx.latest?.matchedIds.length, tasks.filter((t) => t.state !== 'done').length)
  assert.equal(largeCtx.latest?.dimmedIds.length, tasks.filter((t) => t.state === 'done').length)
})

test('Hide filtered-out tasks is a switch kept per board, and the 0-match notice still offers Clear filters', async () => {
  const ctx = await mountMainBoard(MIXED, { persisted: { tasksView: 'graph' } })
  const hideSwitch = () => view!.find({ type: 'Switch', label: 'Hide filtered-out tasks' })
  assert.ok(hideSwitch(), 'the graph offers the switch')
  assert.equal(hideSwitch()?.props.checked, false, 'off by default')
  assert.equal(ctx.hideUnmatched, false)
  assert.deepEqual(ctx.latest?.dimmedIds, ['DE-03'])

  await view!.toggle({ type: 'Switch', label: 'Hide filtered-out tasks' })
  assert.equal(hideSwitch()?.props.checked, true)
  assert.equal(ctx.hideUnmatched, true)
  assert.deepEqual(view!.persisted.plugin.graphHideFiltered, { [MIXED.dir]: true })
  // The graph still receives the whole board and the matched set, to lay it out without the rest.
  assert.equal(ctx.latest?.taskIds.length, 6)
  assert.deepEqual(ctx.latest?.matchedIds, ['DE-01', 'DE-02', 'DE-04', 'DO-01', 'DO-02'])

  // 0 matches with the switch on: the notice says the tasks are hidden and offers Clear filters.
  await view!.type({ label: 'Search tasks' }, 'zzz', { replace: true })
  assert.ok(shows('No tasks match these filters and search; all tasks are hidden from the graph.'))
  await view!.press({ type: 'Button', text: 'Clear filters' })
  assert.deepEqual(ctx.latest?.matchedIds, ['DE-01', 'DE-02', 'DE-04', 'DO-01', 'DO-02'])
  assert.equal(ctx.hideUnmatched, true, 'Clear filters leaves the switch as it was')

  // List view has no switch; back on Graph it is still on.
  await view!.press({ type: 'Button', text: 'List' })
  assert.equal(hideSwitch() ?? null, null)
  await view!.press({ type: 'Button', text: 'Graph' })
  assert.equal(hideSwitch()?.props.checked, true)
  await unmountView()

  // Kept per board: another board's directory starts off; the persisted one starts on.
  const other = { ...MIXED, dir: '/Users/me/boards/other' }
  const otherCtx = await mountMainBoard(other, { persisted: { tasksView: 'graph', graphHideFiltered: { [MIXED.dir]: true } } })
  assert.equal(hideSwitch()?.props.checked, false)
  assert.equal(otherCtx.hideUnmatched, false)
  await unmountView()
  const sameCtx = await mountMainBoard(MIXED, { persisted: { tasksView: 'graph', graphHideFiltered: { [MIXED.dir]: true } } })
  assert.equal(sameCtx.hideUnmatched, true)

  // Turning it off again goes back to dimming.
  await view!.toggle({ type: 'Switch', label: 'Hide filtered-out tasks' })
  assert.equal(sameCtx.hideUnmatched, false)
  assert.deepEqual(view!.persisted.plugin.graphHideFiltered, { [MIXED.dir]: false })
})
