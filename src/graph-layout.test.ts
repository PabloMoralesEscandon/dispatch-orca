// Tier graph layout, crossing reduction, SVG edge routing and hover highlighting (src/graph-layout.ts).
import { assert, test } from 'orca/testing'
import { LIST_MIXED, recordedBoard, STATUS_MIXED } from './fixtures.ts'
import { LIST_RICH, STATUS_RICH } from './fixtures-actions.ts'
import { stateTone as sharedStateTone } from './state-tone.ts'
import {
  buildGraphLayout,
  compareTaskIds,
  computeHighlight,
  countCrossings,
  GRAPH_GEOMETRY,
  stateTone,
  type GraphBoard
} from './graph-layout.ts'
import type { GroupView, TaskView } from './protocol.ts'

function task(
  id: string,
  opts: Partial<TaskView> & { dependsOn?: string[] } = {}
): TaskView {
  const prefix = id.includes('-') ? id.slice(0, id.indexOf('-')) : 'T'
  return {
    id,
    title: opts.title ?? `Task ${id}`,
    description: opts.description ?? '',
    group: opts.group ?? prefix,
    state: opts.state ?? 'ready',
    requiresReview: opts.requiresReview ?? false,
    commits: opts.commits ?? 0,
    assignedTo: opts.assignedTo ?? null,
    startedBy: opts.startedBy ?? null,
    completedBy: opts.completedBy ?? null,
    blockedBy: opts.blockedBy ?? [],
    issue: opts.issue ?? null,
    workspace: opts.workspace ?? null,
    dependsOn: opts.dependsOn ?? [],
    dependents: opts.dependents ?? []
  }
}

function group(id: string, name = id): GroupView {
  return { id, name, prefix: id, description: '' }
}

/** Builds a realistic 60-task board across 6 tiers with multiple groups, diamonds and skip-tier deps. */
function makeLargeBoard(): GraphBoard {
  const groups = [group('CORE', 'Core'), group('UI', 'UI'), group('API', 'API'), group('OPS', 'Ops')]
  const states = ['done', 'done', 'doing', 'review', 'ready', 'blocked', 'proposed', 'paused']
  const tasks: TaskView[] = []
  // 6 tiers, 10 tasks per tier = 60 tasks.
  const tierIds: string[][] = Array.from({ length: 6 }, () => [])
  let n = 1
  for (let t = 0; t < 6; t++) {
    for (let i = 0; i < 10; i++) {
      const g = groups[(i + t) % groups.length].id
      const id = `${g}-${String(n++).padStart(2, '0')}`
      const deps: string[] = []
      if (t > 0) {
        // Deliberately cross indices so naive order has many crossings.
        const prev = tierIds[t - 1]
        deps.push(prev[(9 - i) % prev.length])
        if (i % 2 === 0) deps.push(prev[(8 - i + prev.length) % prev.length])
        // Skip-tier dependencies on every third task in tiers >= 3.
        if (t >= 2 && i % 3 === 0) {
          const earlier = tierIds[t - 2]
          deps.push(earlier[(9 - i) % earlier.length])
        }
      }
      tasks.push(
        task(id, {
          group: g,
          state: states[(t * 3 + i) % states.length],
          requiresReview: i % 3 === 0,
          assignedTo: i % 4 === 0 ? 'claude' : i % 4 === 1 ? 'codex' : null,
          dependsOn: deps
        })
      )
      tierIds[t].push(id)
    }
  }
  return { groups, tasks }
}

test('empty board produces an empty layout with zero dimensions', () => {
  const layout = buildGraphLayout({ groups: [], tasks: [] })
  assert.deepEqual([layout.columns.length, layout.nodes.length, layout.edges.length, layout.tierCount], [0, 0, 0, 0])
  assert.deepEqual([layout.width, layout.height, layout.hasCycles], [0, 0, false])
  assert.deepEqual([layout.cycles, layout.unknown], [[], []])
})

test('tasks inside tier 1 are ordered by board group order then natural task id', () => {
  const layout = buildGraphLayout({
    groups: [group('DO', 'Docs'), group('DE', 'Dev')],
    tasks: [
      task('DE-10'),
      task('ZZ-01', { group: 'ZZ' }),
      task('DE-2'),
      task('DO-02'),
      task('DE-01'),
      task('DO-01')
    ]
  })
  assert.equal(layout.columns.length, 1)
  assert.equal(layout.columns[0].label, 'Tier 1')
  assert.deepEqual(
    layout.columns[0].nodes.map((n) => n.id),
    ['DO-01', 'DO-02', 'DE-01', 'DE-2', 'DE-10', 'ZZ-01'],
    'known groups follow board order (DO before DE), ids compare numerically, unknown groups come last'
  )
  assert.ok(compareTaskIds('DE-2', 'DE-10') < 0)
  assert.ok(compareTaskIds('DE-01', 'DE-02') < 0)
})

test('columns are arranged left to right by tier and done tasks still place dependents', () => {
  const layout = buildGraphLayout({
    groups: [group('MV')],
    tasks: [
      task('MV-03', { state: 'blocked', dependsOn: ['MV-02'] }),
      task('MV-01', { state: 'done' }),
      task('MV-02', { state: 'doing', dependsOn: ['MV-01'] })
    ]
  })
  assert.deepEqual(
    layout.columns.map((c) => ({ label: c.label, tier: c.tier, ids: c.nodes.map((n) => n.id) })),
    [
      { label: 'Tier 1', tier: 1, ids: ['MV-01'] },
      { label: 'Tier 2', tier: 2, ids: ['MV-02'] },
      { label: 'Tier 3', tier: 3, ids: ['MV-03'] }
    ]
  )
  const n1 = layout.nodeById.get('MV-01')!
  const n2 = layout.nodeById.get('MV-02')!
  const n3 = layout.nodeById.get('MV-03')!
  assert.ok(n1.x < n2.x && n2.x < n3.x, 'tiers advance strictly left to right')
  assert.equal(n1.tone, 'success')
  assert.equal(n2.tone, 'accent')
  assert.equal(n3.tone, 'warning')
  assert.deepEqual(
    layout.edges.map((e) => [e.from, e.to]),
    [
      ['MV-01', 'MV-02'],
      ['MV-02', 'MV-03']
    ],
    'edges run from dependency to dependent'
  )
})

test('crossing reduction orders tier 2 by dependency position and breaks ties by group then id', () => {
  const layout = buildGraphLayout({
    groups: [group('AA'), group('BB')],
    tasks: [
      task('AA-01'),
      task('AA-02'),
      // AA-03 depends on AA-02 (row 1); BB-01 depends on AA-01 (row 0): swapped from (group, id) order to avoid crossing.
      task('AA-03', { dependsOn: ['AA-02'] }),
      task('BB-01', { dependsOn: ['AA-01'] }),
      // BB-02 and AA-04 both depend on AA-01 (same barycenter 0): tie broken by group (AA before BB).
      task('BB-02', { dependsOn: ['AA-01'] }),
      task('AA-04', { dependsOn: ['AA-01'] })
    ]
  })
  assert.deepEqual(
    layout.columns[0].nodes.map((n) => n.id),
    ['AA-01', 'AA-02']
  )
  assert.deepEqual(
    layout.columns[1].nodes.map((n) => n.id),
    ['AA-04', 'BB-01', 'BB-02', 'AA-03']
  )
  const colIds = layout.columns.map((c) => c.nodes.map((n) => n.id))
  assert.equal(countCrossings(colIds, layout.edges), 0)
})

test('backward refinement sweep untangles crossings that a single forward pass cannot remove', () => {
  // Forward pass alone puts B-01 (mean of A-01=0 and A-03=2 -> 1) and B-02 (mean of A-02=1 -> 1),
  // leaving A-03->B-01 crossing A-02->B-02. Reordering Tier 1 to [A-01, A-03, A-02] removes it.
  const layout = buildGraphLayout({
    groups: [group('A'), group('B')],
    tasks: [
      task('A-01'),
      task('A-02'),
      task('A-03'),
      task('B-01', { dependsOn: ['A-01', 'A-03'] }),
      task('B-02', { dependsOn: ['A-02'] })
    ]
  })
  const colIds = layout.columns.map((c) => c.nodes.map((n) => n.id))
  assert.equal(countCrossings(colIds, layout.edges), 0)
})

test('skip-tier edges route through a clear horizontal channel when an intermediate card blocks the straight line', () => {
  const layout = buildGraphLayout({
    groups: [group('T')],
    tasks: [
      task('T-01'),
      task('T-02', { dependsOn: ['T-01'] }),
      task('T-03', { dependsOn: ['T-01', 'T-02'] })
    ]
  })
  const direct = layout.edges.find((e) => e.from === 'T-01' && e.to === 'T-02')!
  const skip = layout.edges.find((e) => e.from === 'T-01' && e.to === 'T-03')!
  assert.ok(direct.path.startsWith('M ') && direct.path.includes(' C ') && !direct.path.includes(' L '), 'adjacent edge is a single cubic curve')
  assert.ok(skip.path.includes(' L '), 'obstructed skip-tier edge glides through a clear horizontal channel around T-02')
  // Extract the horizontal channel Y from `L <exitX> <laneY>`.
  const m = / L [0-9.]+ ([0-9.]+) /.exec(skip.path)
  assert.ok(m, 'skip edge has a horizontal segment')
  const laneY = Number(m![1])
  const mid = layout.nodeById.get('T-02')!
  assert.ok(laneY < mid.y || laneY > mid.y + mid.height, `channel y=${laneY} clears intermediate card [${mid.y}, ${mid.y + mid.height}]`)
  assert.ok(laneY > GRAPH_GEOMETRY.padY + GRAPH_GEOMETRY.headerHeight, 'channel stays below the tier header')
})

test('cycles go into a separate Cycle lane with warnings, and unknown dependencies are ignored with warnings', () => {
  const layout = buildGraphLayout({
    groups: [group('T')],
    tasks: [
      task('T-01', { dependsOn: ['GONE'] }),
      task('T-02', { dependsOn: ['T-03'] }),
      task('T-03', { dependsOn: ['T-02'] }),
      task('T-04', { dependsOn: ['T-04'] }),
      task('T-05', { dependsOn: ['T-01', 'T-02', 'MISSING'] })
    ]
  })
  assert.equal(layout.hasCycles, true)
  assert.deepEqual(layout.cycles, [['T-02', 'T-03'], ['T-04']])
  assert.deepEqual(layout.unknown, [
    { id: 'T-01', dep: 'GONE' },
    { id: 'T-05', dep: 'MISSING' }
  ])
  const cycleCol = layout.columns[layout.columns.length - 1]
  assert.equal(cycleCol.kind, 'cycle')
  assert.equal(cycleCol.tier, null)
  assert.equal(cycleCol.label, 'Cycle')
  assert.deepEqual(
    cycleCol.nodes.map((n) => n.id),
    ['T-02', 'T-03', 'T-04']
  )
  // T-05 depends on T-01 (tier 1) and cycle node T-02 (ignored for tier) -> tier 2.
  assert.equal(layout.nodeById.get('T-05')!.tier, 2)
  // Unknown dependencies produce no edges.
  assert.equal(layout.edges.some((e) => e.from === 'GONE' || e.from === 'MISSING'), false)
  // Cycle edges (including self-loop and backward cycle->tier) are marked kind: 'cycle' with valid paths.
  const cycleEdges = layout.edges.filter((e) => e.kind === 'cycle')
  assert.deepEqual(
    cycleEdges.map((e) => `${e.from}->${e.to}`),
    ['T-02->T-05', 'T-02->T-03', 'T-03->T-02', 'T-04->T-04']
  )
  for (const e of layout.edges) {
    assert.ok(e.path.startsWith('M '), `edge ${e.key} has an SVG path`)
  }
  // Bidirectional cycle edges (T-02 -> T-03 and T-03 -> T-02) use distinct paths instead of overlapping.
  const fwd = cycleEdges.find((e) => e.from === 'T-02' && e.to === 'T-03')!
  const rev = cycleEdges.find((e) => e.from === 'T-03' && e.to === 'T-02')!
  assert.notEqual(fwd.path, rev.path)
})

test('duplicate task ids keep the first entry, matching computeTiers', () => {
  const layout = buildGraphLayout({
    groups: [group('T')],
    tasks: [task('T-01', { title: 'First' }), task('T-02', { dependsOn: ['T-01'] }), task('T-01', { title: 'Duplicate', dependsOn: ['T-02'] })]
  })
  assert.equal(layout.nodes.length, 2)
  assert.equal(layout.nodeById.get('T-01')!.task.title, 'First')
  assert.equal(layout.hasCycles, false)
})

test('graph nodes take their tone from the shared state map (src/state-tone.ts)', () => {
  assert.equal(stateTone, sharedStateTone, 'graph-layout re-exports the one map, not a copy')
  const layout = buildGraphLayout(recordedBoard(LIST_MIXED, STATUS_MIXED, '/b'))
  assert.ok(layout.nodes.length > 0)
  for (const node of layout.nodes) assert.equal(node.tone, sharedStateTone(node.task.state), node.task.id)
})

test('computeHighlight returns direct dependencies, direct dependents and their edge keys', () => {
  const layout = buildGraphLayout({
    groups: [group('T')],
    tasks: [
      task('T-01'),
      task('T-02', { dependsOn: ['T-01'] }),
      task('T-03', { dependsOn: ['T-02'] }),
      task('T-04', { dependsOn: ['T-02'] }),
      task('T-05', { dependsOn: ['T-03'] }),
      task('T-06')
    ]
  })
  assert.equal(computeHighlight(layout, null), null)
  assert.equal(computeHighlight(layout, 'NOPE'), null)

  const h = computeHighlight(layout, 'T-02')!
  assert.equal(h.activeId, 'T-02')
  assert.deepEqual([...h.dependencies], ['T-01'])
  assert.deepEqual([...h.dependents], ['T-03', 'T-04'])
  assert.deepEqual([...h.dependencyEdges], ['T-01->T-02'])
  assert.deepEqual([...h.dependentEdges], ['T-02->T-03', 'T-02->T-04'])
  assert.equal(h.dependents.has('T-05'), false, 'transitive dependents are not mixed into direct dependents')

  const isolated = computeHighlight(layout, 'T-06')!
  assert.equal(isolated.dependencies.size, 0)
  assert.equal(isolated.dependents.size, 0)
})

test('computeHighlight with transitive follows every chain both ways, with the lines between, and ends on cycles', () => {
  const layout = buildGraphLayout({
    groups: [group('T')],
    tasks: [
      task('T-01'),
      task('T-02', { dependsOn: ['T-01'] }),
      task('T-03', { dependsOn: ['T-02'] }),
      task('T-04', { dependsOn: ['T-02'] }),
      task('T-05', { dependsOn: ['T-03'] }),
      task('T-06'),
      task('T-07', { dependsOn: ['T-01', 'T-06'] })
    ]
  })
  const h = computeHighlight(layout, 'T-03', { transitive: true })!
  assert.deepEqual([...h.dependencies].sort(), ['T-01', 'T-02'])
  assert.deepEqual([...h.dependents], ['T-05'])
  assert.deepEqual([...h.dependencyEdges].sort(), ['T-01->T-02', 'T-02->T-03'])
  assert.deepEqual([...h.dependentEdges], ['T-03->T-05'])
  assert.equal(h.dependents.has('T-04'), false, "a dependency's other dependents are not the task's")
  assert.equal(h.dependencies.has('T-06'), false)
  assert.deepEqual([...computeHighlight(layout, 'T-03')!.dependencies], ['T-02'], 'direct by default')

  // On a cycle the walk stops, every task on it is both a dependency and a dependent, and the task is neither.
  const cycle = buildGraphLayout({
    groups: [group('T')],
    tasks: [task('T-01', { dependsOn: ['T-03'] }), task('T-02', { dependsOn: ['T-01'] }), task('T-03', { dependsOn: ['T-02'] })]
  })
  const c = computeHighlight(cycle, 'T-01', { transitive: true })!
  assert.deepEqual([...c.dependencies].sort(), ['T-02', 'T-03'])
  assert.deepEqual([...c.dependents].sort(), ['T-02', 'T-03'])
  assert.deepEqual([...c.dependencyEdges].sort(), ['T-01->T-02', 'T-02->T-03', 'T-03->T-01'])
  assert.deepEqual([...c.dependentEdges].sort(), ['T-01->T-02', 'T-02->T-03', 'T-03->T-01'])

  // A task that depends on itself keeps itself as a direct dependency, as before, but not transitively.
  const self = buildGraphLayout({ groups: [group('T')], tasks: [task('T-01', { dependsOn: ['T-01'] })] })
  assert.deepEqual([...computeHighlight(self, 'T-01')!.dependencies], ['T-01'])
  assert.deepEqual([...computeHighlight(self, 'T-01', { transitive: true })!.dependencies], [])
})

test('lays out recorded boards from board.ts cleanly', () => {
  const mixed = buildGraphLayout(recordedBoard(LIST_MIXED, STATUS_MIXED))
  assert.equal(mixed.tierCount, 2)
  assert.equal(mixed.nodes.length, 6)
  assert.deepEqual(
    mixed.edges.map((e) => e.key),
    ['DE-01->DE-02']
  )

  const rich = buildGraphLayout(recordedBoard(LIST_RICH, STATUS_RICH))
  assert.equal(rich.nodes.length, LIST_RICH.tasks.length)
  assert.equal(rich.hasCycles, false)
  assert.deepEqual(rich.unknown, [])
})

test('large 60-task (50+) board lays out with no overlapping cards, valid SVG paths and fewer crossings', () => {
  const board = makeLargeBoard()
  const layout = buildGraphLayout(board)
  assert.equal(layout.nodes.length, 60)
  assert.equal(layout.tierCount, 6)
  assert.equal(layout.hasCycles, false)
  assert.ok(layout.edges.length > 80, `expected rich dependency web, got ${layout.edges.length}`)
  assert.ok(layout.width > 1200 && layout.height > 800)

  // Every node's bounding box lies inside the canvas and overlaps no other node.
  for (let i = 0; i < layout.nodes.length; i++) {
    const a = layout.nodes[i]
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.width <= layout.width && a.y + a.height <= layout.height, `${a.id} fits inside canvas`)
    for (let j = i + 1; j < layout.nodes.length; j++) {
      const b = layout.nodes[j]
      const overlap = a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
      assert.equal(overlap, false, `${a.id} and ${b.id} must not overlap`)
    }
  }

  // Every SVG path has finite numeric coordinates inside canvas bounds.
  const numRe = /-?\d+(?:\.\d+)?/g
  for (const e of layout.edges) {
    const nums = [...e.path.matchAll(numRe)].map((m) => Number(m[0]))
    assert.ok(nums.length >= 8 && nums.length % 2 === 0, `valid coordinate pairs on ${e.key}`)
    for (let k = 0; k < nums.length; k += 2) {
      const [px, py] = [nums[k], nums[k + 1]]
      assert.ok(px >= 0 && px <= layout.width, `x=${px} on ${e.key} inside [0, ${layout.width}]`)
      assert.ok(py >= 0 && py <= layout.height, `y=${py} on ${e.key} inside [0, ${layout.height}]`)
    }
  }

  // Compare crossings against naive (group, id) order per tier.
  const naiveCols = layout.columns.map((c) => [...c.nodes.map((n) => n.id)].sort())
  const orderedCols = layout.columns.map((c) => c.nodes.map((n) => n.id))
  const naiveCrossings = countCrossings(naiveCols, layout.edges)
  const orderedCrossings = countCrossings(orderedCols, layout.edges)
  assert.ok(orderedCrossings < naiveCrossings, `expected crossing reduction (${orderedCrossings} < ${naiveCrossings})`)
})

test('visibleIds leaves tasks and their lines out, keeps tiers from the whole board and drops emptied tiers', () => {
  const board: GraphBoard = {
    groups: [group('MV')],
    tasks: [
      task('MV-01', { state: 'done' }),
      task('MV-02', { state: 'done', dependsOn: ['MV-01'] }),
      task('MV-03', { state: 'ready', dependsOn: ['MV-02'] }),
      task('MV-04', { state: 'ready' }),
      task('MV-05', { state: 'blocked', dependsOn: ['MV-03', 'MV-01'] })
    ]
  }
  const full = buildGraphLayout(board)
  assert.equal(full.hiddenCount, 0)
  assert.deepEqual(
    full.columns.map((c) => [c.tier, c.nodes.map((n) => n.id)]),
    [
      [1, ['MV-01', 'MV-04']],
      [2, ['MV-02']],
      [3, ['MV-03']],
      [4, ['MV-05']]
    ]
  )

  // Hide the done tasks, as the not-done state filter does.
  const visibleIds = new Set(['MV-03', 'MV-04', 'MV-05'])
  const hidden = buildGraphLayout(board, { visibleIds })
  assert.equal(hidden.hiddenCount, 2)
  assert.deepEqual(
    hidden.columns.map((c) => ({ label: c.label, tier: c.tier, ids: c.nodes.map((n) => n.id) })),
    [
      { label: 'Tier 1', tier: 1, ids: ['MV-04'] },
      { label: 'Tier 3', tier: 3, ids: ['MV-03'] },
      { label: 'Tier 4', tier: 4, ids: ['MV-05'] }
    ],
    'tiers keep their numbers when their done dependencies are hidden; the emptied Tier 2 is dropped'
  )
  assert.equal(hidden.tierCount, 3)
  for (const n of hidden.nodes) assert.equal(n.tier, full.nodeById.get(n.id)!.tier, `${n.id} keeps its tier`)
  assert.deepEqual([...hidden.nodeById.keys()].sort(), ['MV-03', 'MV-04', 'MV-05'])
  assert.deepEqual(
    hidden.edges.map((e) => e.key),
    ['MV-03->MV-05'],
    'dependency lines touching a hidden task go with it'
  )
  assert.deepEqual(hidden.dependenciesOf.get('MV-05'), ['MV-03'])
  assert.deepEqual(hidden.dependenciesOf.get('MV-03'), [])
  assert.equal(computeHighlight(hidden, 'MV-01'), null, 'a hidden task cannot be highlighted')

  // Columns are packed left to right with no gap where Tier 2 was.
  assert.deepEqual(
    hidden.columns.map((c) => c.x),
    [0, 1, 2].map((i) => GRAPH_GEOMETRY.padX + i * (GRAPH_GEOMETRY.nodeWidth + GRAPH_GEOMETRY.colGap))
  )
  assert.ok(hidden.width < full.width)

  // Every task visible gives the same layout as no option at all.
  const all = buildGraphLayout(board, { visibleIds: new Set(board.tasks.map((t) => t.id)) })
  assert.deepEqual(
    all.nodes.map((n) => [n.id, n.x, n.y]),
    full.nodes.map((n) => [n.id, n.x, n.y])
  )
  assert.deepEqual(
    all.edges.map((e) => [e.key, e.path]),
    full.edges.map((e) => [e.key, e.path])
  )

  // Nothing visible: an empty layout, cycle warnings and unknown dependencies still reported.
  const none = buildGraphLayout(board, { visibleIds: new Set() })
  assert.equal(none.nodes.length, 0)
  assert.equal(none.edges.length, 0)
  assert.equal(none.width, 0)
  assert.equal(none.hiddenCount, 5)
})

test('visibleIds keeps the Cycle lane only for visible cycle tasks, and the board-wide warnings', () => {
  const board: GraphBoard = {
    groups: [group('DE')],
    tasks: [
      task('DE-01', { dependsOn: ['GHOST-1'] }),
      task('DE-02', { state: 'done', dependsOn: ['DE-03'] }),
      task('DE-03', { state: 'done', dependsOn: ['DE-02'] }),
      task('DE-04', { dependsOn: ['DE-01'] })
    ]
  }
  const hidden = buildGraphLayout(board, { visibleIds: new Set(['DE-01', 'DE-04']) })
  assert.equal(hidden.hasCycles, false, 'no Cycle lane when every cycle task is hidden')
  assert.deepEqual(hidden.cycles, [['DE-02', 'DE-03']], 'the cycle warning still covers the whole board')
  assert.deepEqual(hidden.unknown, [{ id: 'DE-01', dep: 'GHOST-1' }])
  assert.deepEqual(hidden.columns.map((c) => c.label), ['Tier 1', 'Tier 2'])

  const one = buildGraphLayout(board, { visibleIds: new Set(['DE-02', 'DE-04']) })
  assert.equal(one.hasCycles, true)
  assert.deepEqual(one.columns.map((c) => [c.label, c.nodes.map((n) => n.id)]), [
    ['Tier 2', ['DE-04']],
    ['Cycle', ['DE-02']]
  ])
  assert.equal(one.edges.length, 0, 'DE-02 -> DE-03 and DE-01 -> DE-04 both lose an end')
})

test('large 60-task board with done tasks hidden keeps tiers, packs columns and draws only visible lines', () => {
  const board = makeLargeBoard()
  const full = buildGraphLayout(board)
  const visibleIds = new Set(board.tasks.filter((t) => t.state !== 'done').map((t) => t.id))
  const layout = buildGraphLayout(board, { visibleIds })
  assert.equal(layout.nodes.length, visibleIds.size)
  assert.equal(layout.hiddenCount, 60 - visibleIds.size)
  assert.ok(layout.hiddenCount > 0)
  for (const n of layout.nodes) assert.equal(n.tier, full.nodeById.get(n.id)!.tier, `${n.id} keeps its tier`)
  for (const e of layout.edges) assert.ok(visibleIds.has(e.from) && visibleIds.has(e.to), `${e.key} joins visible tasks`)
  const wantEdges = full.edges.filter((e) => visibleIds.has(e.from) && visibleIds.has(e.to)).map((e) => e.key).sort()
  assert.deepEqual(layout.edges.map((e) => e.key).sort(), wantEdges)

  // Rows are packed from the top in every column, and no two cards overlap.
  for (const c of layout.columns) {
    assert.ok(c.nodes.length > 0)
    c.nodes.forEach((n, row) => assert.equal(n.row, row))
  }
  for (let i = 0; i < layout.nodes.length; i++) {
    const a = layout.nodes[i]
    assert.ok(a.x + a.width <= layout.width && a.y + a.height <= layout.height)
    for (let j = i + 1; j < layout.nodes.length; j++) {
      const b = layout.nodes[j]
      const overlap = a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
      assert.equal(overlap, false, `${a.id} and ${b.id} must not overlap`)
    }
  }
  assert.ok(layout.height < full.height, 'the layout is drawn again, shorter without the hidden tasks')
})
