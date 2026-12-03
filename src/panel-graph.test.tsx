// The sidebar panel's Graph view (BP-07): the real panel module with the worker stubbed, switched
// to Graph. Tiers stack top to bottom with the list's state colours, dependency lines named as
// text, filtered-out tasks dimmed or hidden, a first press selecting a task with what it touches and
// its quick actions, a second opening the inspector, and the cycle and size limits.
import { afterEach, assert, mockHost, mount, test, type TestElement, type TestPanel } from 'orca/testing'
import { parseTaskDetail } from './board.ts'
import { SHOW_RICH } from './fixtures-actions.ts'
import { LIST_MIXED, recordedBoard, STATUS_MIXED } from './fixtures.ts'
import * as panel from './panel'
import { MAX_GRAPH_NODES } from './panel-graph.tsx'
import type { BoardData, BoardView, TaskDetail, TaskView } from './protocol.ts'

let view: TestPanel | undefined
afterEach(async () => {
  if (!view) return
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
  view = undefined
})

const DIR = '/Users/me/boards/dispatch'
const REPO = { id: 'd-id', name: 'Dispatch', path: '/Users/me/orca/Dispatch', slug: 'PabloMoralesEscandon/dispatch-orca' }
/** DE-02 (blocked) depends on DE-01 (review); DE-03 is done, so dimmed under Show: Not done. */
const MIXED = recordedBoard(LIST_MIXED, STATUS_MIXED, DIR)
const bound = (board: BoardData): BoardView => ({ state: 'bound', repo: REPO, board, source: 'setting', mismatch: null, problems: [] })

const shows = (text: string) => JSON.stringify(view?.tree()).includes(JSON.stringify(text))
/** The graph node box of task `id`: the innermost Box whose text starts with the id. */
const node = (id: string): TestElement | undefined => view?.findAll({ type: 'Box' }).find((b) => b.text.startsWith(`${id} `) && b.props.radius === 'sm')
/** Task ids drawn in the graph, in order. */
const nodeIds = () => (view?.findAll({ type: 'Box' }) ?? []).filter((b) => b.props.radius === 'sm' && /^[A-Z]+-\d+ /.test(b.text)).map((b) => b.text.split(' ')[0])

async function openGraph(board: BoardData, requests: Record<string, (input: never) => unknown> = {}) {
  const host = mockHost({ requests: { 'board.current': () => bound(board), ...requests } as never })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', { context: { displayName: 'issue-1', branch: 'issue-1', terminals: [] } })
  await view.press({ type: 'Button', text: 'Graph' })
}

test('Graph stacks the tiers with the list state colours and names dependency lines as text', async () => {
  await openGraph(MIXED)
  assert.equal(view!.persisted.plugin.tasksView, 'graph')
  assert.equal(view!.find({ type: 'Button', text: 'Graph' })?.props.variant, 'solid')
  assert.ok(shows('Tier 1') && shows('Tier 2'))
  assert.deepEqual(nodeIds(), ['DE-01', 'DE-03', 'DE-04', 'DO-01', 'DO-02', 'DE-02'], 'tier 1 first, then tier 2 below it')
  assert.ok(shows('2 tiers · 6 tasks · 1 dependency · 5 matching'))
  // State colours: review warns, doing is accent, proposed neutral; the done task is dimmed (plain border).
  assert.equal(node('DE-01')?.props.border, 'warning')
  assert.equal(node('DO-01')?.props.border, 'accent')
  assert.equal(node('DE-04')?.props.border, true)
  assert.equal(node('DE-03')?.props.border, true, 'done DE-03 is filtered out by Show: Not done, so not coloured')
  assert.ok(node('DE-01')?.text.includes('unblocks DE-02'))
  assert.ok(node('DE-02')?.text.includes('needs DE-01'))
  assert.ok(node('DO-01')?.text.includes('@claude'))
  // The scroll area keeps a long graph inside the sidebar.
  assert.ok(JSON.stringify(view!.tree()).includes('"type":"Box","props":{"scroll":"y","maxHeight":640'))

  // Back to List: the list is as it was.
  await view!.press({ type: 'Button', text: 'List' })
  assert.equal(shows('Tier 1'), false)
  assert.equal(view!.persisted.plugin.tasksView, 'list')
})

test('Hide filtered-out tasks leaves them out of the graph', async () => {
  await openGraph(MIXED)
  await view!.toggle({ type: 'Switch', label: 'Hide filtered-out tasks' })
  assert.deepEqual(nodeIds(), ['DE-01', 'DE-04', 'DO-01', 'DO-02', 'DE-02'])
  assert.ok(shows('2 tiers · 5 tasks · 1 dependency · 1 hidden'))
})

test('a first press selects a task with what it touches and its quick actions, a second opens the inspector', async () => {
  const shown: string[] = []
  const detail = { ...(parseTaskDetail(SHOW_RICH.tasks[0]) as TaskDetail), id: 'DE-01', title: 'Parse the board JSON', description: 'DE-01 detail.' }
  await openGraph(MIXED, {
    'task.show': (({ id }: { id: string }) => {
      shown.push(id)
      return { ok: true, task: detail, stamp: MIXED.stamp }
    }) as never
  })
  await view!.press({ type: 'Link', text: 'Parse the board JSON' })
  assert.deepEqual(shown, [], 'selecting asks for nothing')
  assert.ok(shows('DE-01 selected · 0 dependencies · 1 dependent'))
  assert.equal(node('DE-01')?.props.background, 'accent')
  assert.equal(node('DE-01')?.props.border, 'accent')
  assert.ok(node('DE-02')?.text.includes('dependent'), 'DE-02 is marked as a dependent')
  assert.equal(node('DE-02')?.props.background, 'muted')
  assert.equal(node('DE-04')?.props.border, true, 'unrelated tasks lose their colour while one is selected')
  // The selected task's own box carries Open task, Clear selection and its quick actions (review: Mark reviewed).
  const box = node('DE-01')!
  assert.ok(box.text.includes('Open task') && box.text.includes('Clear selection') && box.text.includes('Mark reviewed'))

  // A selected task keeps its accent even when the filters dim it (done DE-03).
  await view!.press({ type: 'Link', text: 'Filter by state' })
  assert.equal(node('DE-03')?.props.border, 'accent')
  await view!.press({ type: 'Link', text: 'Parse the board JSON' })

  await view!.press({ type: 'Button', text: 'Clear selection' })
  assert.ok(shows('2 tiers · 6 tasks · 1 dependency · 5 matching'))

  // Select DE-02, then press its title again: the inspector opens in place of the board.
  await view!.press({ type: 'Link', text: 'Group tasks by group' })
  assert.ok(node('DE-01')?.text.includes('dependency'))
  await view!.press({ type: 'Link', text: 'Group tasks by group' })
  assert.deepEqual(shown, ['DE-02'])
  assert.ok(shows('Back to board'))
  await view!.press({ type: 'Button', text: 'Back to board' })
  assert.ok(shows('DE-02 selected · 1 dependency · 0 dependents'), 'Back returns to the graph and its selection')
})

test('cycles get the warning and the Cycle lane, unknown dependencies are named', async () => {
  const tasks = MIXED.tasks.map((t): TaskView =>
    t.id === 'DE-04' ? { ...t, dependsOn: ['DO-02'] } : t.id === 'DO-02' ? { ...t, dependsOn: ['DE-04', 'XX-9'] } : t
  )
  await openGraph({ ...MIXED, tasks })
  assert.ok(shows('Dependency cycle detected'))
  assert.ok(shows('Cycle involving DE-04, DO-02.'))
  assert.ok(shows('Ignored unknown dependency'))
  assert.ok(shows('DO-02 depends on unknown task XX-9.'))
  assert.ok(shows('Cycle'))
})

test(`a graph of more than ${MAX_GRAPH_NODES} tasks is cut, with a note`, async () => {
  const base = MIXED.tasks[3]
  const tasks = Array.from({ length: MAX_GRAPH_NODES + 5 }, (_, i): TaskView => ({ ...base, id: `DE-${i + 1}`, title: `Task ${i + 1}`, dependsOn: [] }))
  await openGraph({ ...MIXED, tasks, total: tasks.length })
  assert.equal(nodeIds().length, MAX_GRAPH_NODES)
  assert.ok(shows(`Showing ${MAX_GRAPH_NODES} of ${MAX_GRAPH_NODES + 5} tasks. Turn on Hide filtered-out tasks and narrow the filters to see the rest.`))
  await view!.toggle({ type: 'Switch', label: 'Hide filtered-out tasks' })
  assert.ok(shows(`Showing ${MAX_GRAPH_NODES} of ${MAX_GRAPH_NODES + 5} tasks. Narrow the filters or search to see the rest.`))
})
