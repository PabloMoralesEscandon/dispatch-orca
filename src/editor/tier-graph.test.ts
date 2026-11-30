// Tier graph rendering, hover/focus/selection highlighting, warnings and DOM/SVG patching
// (src/editor/tier-graph.ts). Runs in Node via src/editor/runtime.ts (`render` and `patchChildren`).
import { afterEach, assert, test } from 'orca/testing'
import { DEFAULT_FILTERS, matchingTaskIds, type Filters } from '../filters.ts'
import { LIST_MIXED, recordedBoard, STATUS_MIXED } from '../fixtures.ts'
import { LIST_RICH, STATUS_RICH } from '../fixtures-actions.ts'
import type { BoardData, GroupView, TaskView } from '../protocol.ts'
import { dom, h, patchChildren, render, Stack, SVG_NS, textOf, type VChild, type VNode } from './runtime.ts'
import { resetGraphInteraction, TierGraph, type TierGraphProps } from './tier-graph.ts'

afterEach(() => resetGraphInteraction())

const fakeEvent = (target: Record<string, unknown> = {}) => ({ currentTarget: target, preventDefault() {} }) as unknown as Event

function task(id: string, opts: Partial<TaskView> & { dependsOn?: string[] } = {}): TaskView {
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

function board(tasks: TaskView[], groups: GroupView[] = [{ id: 'DE', name: 'Dev', prefix: 'DE', description: '' }], dir = '/boards/test'): Pick<BoardData, 'dir' | 'groups' | 'tasks'> {
  return { dir, groups, tasks }
}

function findAll(nodes: readonly VChild[], match: (n: VNode) => boolean, out: VNode[] = []): VNode[] {
  for (const n of nodes) {
    if (typeof n === 'string') continue
    if (match(n)) out.push(n)
    findAll(n.children, match, out)
  }
  return out
}

const hasClass = (node: VNode, name: string) => (node.attrs.class ?? '').split(/\s+/).includes(name)
const drawGraph = (props: TierGraphProps) => render(() => TierGraph(props))

// Minimal stand-in DOM with SVG namespace support, matching src/editor/patch.test.ts.
class FakeNode {
  parentNode: FakeElement | null = null
  constructor(
    readonly nodeType: number,
    readonly ownerDocument: FakeDocument
  ) {}
  remove(): void {
    const p = this.parentNode
    if (!p) return
    p.childNodes.splice(p.childNodes.indexOf(this), 1)
    this.parentNode = null
  }
}
class FakeText extends FakeNode {
  constructor(
    public data: string,
    doc: FakeDocument
  ) {
    super(3, doc)
  }
}
class FakeElement extends FakeNode {
  [prop: string]: unknown
  childNodes: FakeNode[] = []
  attributes: Record<string, string> = {}
  listeners: Record<string, ((e: unknown) => void)[]> = {}
  constructor(
    readonly tagName: string,
    doc: FakeDocument,
    readonly namespaceURI: string | null = null
  ) {
    super(1, doc)
  }
  get lastChild(): FakeNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null
  }
  insertBefore(node: FakeNode, ref: FakeNode | null): void {
    node.remove()
    const at = ref ? this.childNodes.indexOf(ref) : -1
    if (at < 0) this.childNodes.push(node)
    else this.childNodes.splice(at, 0, node)
    node.parentNode = this
  }
  setAttribute(k: string, v: string): void {
    this.attributes[k] = v
  }
  removeAttribute(k: string): void {
    delete this.attributes[k]
  }
  addEventListener(type: string, fn: (e: unknown) => void): void {
    ;(this.listeners[type] ??= []).push(fn)
  }
  dispatch(type: string): void {
    for (const fn of this.listeners[type] ?? []) fn({ currentTarget: this, preventDefault() {} })
  }
}
class FakeDocument {
  createElement(tag: string): FakeElement {
    return new FakeElement(tag.toUpperCase(), this, null)
  }
  createElementNS(ns: string, tag: string): FakeElement {
    return new FakeElement(tag, this, ns)
  }
  createTextNode(data: string): FakeText {
    return new FakeText(data, this)
  }
}
function findDom(root: FakeElement, match: (e: FakeElement) => boolean, out: FakeElement[] = []): FakeElement[] {
  for (const c of root.childNodes) {
    if (!(c instanceof FakeElement)) continue
    if (match(c)) out.push(c)
    findDom(c, match, out)
  }
  return out
}

test('empty board renders an EmptyState and no SVG', () => {
  const tree = drawGraph({ board: board([], []) })
  assert.ok(textOf(tree).includes('No tasks yet'))
  assert.equal(findAll(tree, (n) => n.tag === 'svg').length, 0)
})

test('renders tier columns, node details, state colours and SVG dependency lines from dependency to dependent', () => {
  const b = board([
    task('DE-01', { title: 'Schema', state: 'done', requiresReview: true, completedBy: 'claude' }),
    task('DE-02', { title: 'Parser', state: 'doing', assignedTo: 'codex', requiresReview: true, dependsOn: ['DE-01'] }),
    task('DE-03', { title: '', state: 'blocked', dependsOn: ['DE-02'] }),
    task('DE-04', { title: 'Draft', state: 'proposed' })
  ])
  const tree = drawGraph({ board: b })

  // Tier columns left to right.
  const cols = findAll(tree, (n) => hasClass(n, 'tg-column'))
  assert.deepEqual(
    cols.map((c) => textOf([c])),
    ['Tier 1 2', 'Tier 2 1', 'Tier 3 1']
  )

  // Node cards carry state tones, review flag, assigned actor and title fallback.
  const nodes = findAll(tree, (n) => hasClass(n, 'tg-node'))
  assert.equal(nodes.length, 4)
  const byId = new Map(nodes.map((n) => [n.attrs['data-task-id'], n]))

  assert.equal(byId.get('DE-01')!.attrs['data-tone'], 'success')
  assert.ok(hasClass(byId.get('DE-01')!, 'tone-success'))
  assert.ok(textOf([byId.get('DE-01')!]).includes('requires review'))
  assert.equal(textOf([byId.get('DE-01')!]).includes('@'), false, 'done task without assignedTo shows no @actor')

  assert.equal(byId.get('DE-02')!.attrs['data-tone'], 'accent')
  assert.ok(hasClass(byId.get('DE-02')!, 'state-doing'))
  assert.ok(textOf([byId.get('DE-02')!]).includes('@codex'))
  assert.ok(textOf([byId.get('DE-02')!]).includes('requires review'))

  assert.equal(byId.get('DE-03')!.attrs['data-tone'], 'warning')
  assert.ok(textOf([byId.get('DE-03')!]).includes('(no title)'))

  assert.equal(byId.get('DE-04')!.attrs['data-tone'], 'neutral')
  assert.equal(textOf([byId.get('DE-04')!]).includes('requires review'), false)

  // SVG layer uses SVG_NS, defines arrow markers and draws lines dependency -> dependent.
  const svgs = findAll(tree, (n) => n.tag === 'svg')
  assert.equal(svgs.length, 1)
  assert.equal(svgs[0].ns, SVG_NS)
  const markers = findAll([svgs[0]], (n) => n.tag === 'marker')
  assert.ok(markers.length >= 4 && markers.every((m) => m.ns === SVG_NS))
  const edges = findAll([svgs[0]], (n) => hasClass(n, 'tg-edge'))
  assert.deepEqual(
    edges.map((e) => [e.attrs['data-from'], e.attrs['data-to'], e.ns]),
    [
      ['DE-01', 'DE-02', SVG_NS],
      ['DE-02', 'DE-03', SVG_NS]
    ]
  )
  for (const e of edges) {
    assert.ok(e.attrs.d.startsWith('M '))
    assert.equal(e.attrs['marker-end'], 'url(#tg-arrow-default)')
  }
})

test('hovering a task highlights its dependencies, dependents and edges, and moves highlighted paths on top', () => {
  const b = board([
    task('DE-01', { state: 'done' }),
    task('DE-02', { state: 'doing', dependsOn: ['DE-01'] }),
    task('DE-03', { state: 'blocked', dependsOn: ['DE-02'] }),
    task('DE-04', { state: 'ready' }),
    task('DE-05', { state: 'blocked', dependsOn: ['DE-04'] })
  ])

  const hoveredLog: (string | null)[] = []
  const props: TierGraphProps = { board: b, onHoverTask: (id) => hoveredLog.push(id) }

  // Initial render: no highlight.
  let tree = drawGraph(props)
  const de02 = findAll(tree, (n) => n.attrs['data-task-id'] === 'DE-02')[0]
  de02.on.mouseenter(fakeEvent())
  assert.deepEqual(hoveredLog, ['DE-02'])

  // Re-render while hovering DE-02.
  tree = drawGraph(props)
  const nodes = new Map(findAll(tree, (n) => hasClass(n, 'tg-node')).map((n) => [n.attrs['data-task-id'], n]))
  assert.ok(hasClass(nodes.get('DE-02')!, 'is-active'))
  assert.ok(hasClass(nodes.get('DE-01')!, 'is-dependency') && hasClass(nodes.get('DE-01')!, 'is-related'))
  assert.ok(hasClass(nodes.get('DE-03')!, 'is-dependent') && hasClass(nodes.get('DE-03')!, 'is-related'))
  assert.ok(hasClass(nodes.get('DE-04')!, 'is-muted'))
  assert.ok(hasClass(nodes.get('DE-05')!, 'is-muted'))

  // Highlighted edges paint last (on top) inside <g>.
  const edges = findAll(tree, (n) => hasClass(n, 'tg-edge'))
  assert.deepEqual(
    edges.map((e) => e.key),
    ['DE-04->DE-05', 'DE-01->DE-02', 'DE-02->DE-03'],
    'muted edges render before highlighted edges'
  )
  assert.ok(hasClass(edges[0], 'is-muted'))
  assert.equal(edges[0].attrs['marker-end'], 'url(#tg-arrow-muted)')
  assert.ok(hasClass(edges[1], 'is-highlighted') && hasClass(edges[1], 'is-dependency'))
  assert.equal(edges[1].attrs['marker-end'], 'url(#tg-arrow-dependency)')
  assert.ok(hasClass(edges[2], 'is-highlighted') && hasClass(edges[2], 'is-dependent'))
  assert.equal(edges[2].attrs['marker-end'], 'url(#tg-arrow-dependent)')

  const summary = findAll(tree, (n) => hasClass(n, 'tg-summary'))[0]
  assert.equal(textOf([summary]), 'DE-02 · 1 dependency · 1 dependent')

  // Moving straight to DE-04 and then receiving DE-02's stale mouseleave keeps DE-04 hovered
  // and does not emit a spurious onHoverTask(null).
  nodes.get('DE-04')!.on.mouseenter(fakeEvent())
  nodes.get('DE-02')!.on.mouseleave(fakeEvent())
  assert.deepEqual(hoveredLog, ['DE-02', 'DE-04'])
  tree = drawGraph(props)
  const afterSwitch = new Map(findAll(tree, (n) => hasClass(n, 'tg-node')).map((n) => [n.attrs['data-task-id'], n]))
  assert.ok(hasClass(afterSwitch.get('DE-04')!, 'is-active'))
  assert.ok(hasClass(afterSwitch.get('DE-05')!, 'is-dependent'))

  // Leaving DE-04 clears the highlight and reports null once.
  afterSwitch.get('DE-04')!.on.mouseleave(fakeEvent())
  assert.deepEqual(hoveredLog, ['DE-02', 'DE-04', null])
  tree = drawGraph(props)
  assert.equal(findAll(tree, (n) => hasClass(n, 'is-active')).length, 0)
  assert.equal(findAll(tree, (n) => hasClass(n, 'is-muted')).length, 0)

  // Leaving the canvas while a node is hovered also clears hover cleanly.
  findAll(tree, (n) => n.attrs['data-task-id'] === 'DE-01')[0].on.mouseenter(fakeEvent())
  tree = drawGraph(props)
  const canvas = findAll(tree, (n) => hasClass(n, 'tg-canvas'))[0]
  canvas.on.mouseleave(fakeEvent())
  tree = drawGraph(props)
  assert.equal(findAll(tree, (n) => hasClass(n, 'is-active')).length, 0)
  assert.deepEqual(hoveredLog, ['DE-02', 'DE-04', null, 'DE-01', null])
})

test('controlled hoveredId, board switching and all-cycle summary behave cleanly', () => {
  const b1 = board([task('DE-01'), task('DE-02', { dependsOn: ['DE-01'] })], undefined, '/boards/one')
  const b2 = board([task('DE-01'), task('DE-02')], undefined, '/boards/two')

  // A selection stays highlighted under a controlled hover; without one the hover is highlighted.
  let tree = drawGraph({ board: b1, hoveredId: 'DE-01', selectedId: 'DE-02' })
  assert.ok(hasClass(findAll(tree, (n) => n.attrs['data-task-id'] === 'DE-02')[0], 'is-active'))
  assert.ok(hasClass(findAll(tree, (n) => n.attrs['data-task-id'] === 'DE-01')[0], 'is-dependency'))
  tree = drawGraph({ board: b1, hoveredId: 'DE-01', selectedId: null })
  assert.ok(hasClass(findAll(tree, (n) => n.attrs['data-task-id'] === 'DE-01')[0], 'is-active'))

  // Hovering DE-01 on board one does not highlight DE-01 when another board directory is rendered.
  tree = drawGraph({ board: b1 })
  findAll(tree, (n) => n.attrs['data-task-id'] === 'DE-01')[0].on.mouseenter(fakeEvent())
  const treeTwo = drawGraph({ board: b2 })
  assert.equal(findAll(treeTwo, (n) => hasClass(n, 'is-active')).length, 0)

  // A board where every task is on a cycle omits "0 tiers" from the summary.
  const onlyCycle = board([task('DE-01', { dependsOn: ['DE-02'] }), task('DE-02', { dependsOn: ['DE-01'] })], undefined, '/boards/cycle')
  const cycleTree = drawGraph({ board: onlyCycle })
  const summary = textOf(findAll(cycleTree, (n) => hasClass(n, 'tg-summary')))
  assert.equal(summary, 'cycle lane · 2 tasks · 2 dependencies')
})

test('keyboard focus highlights a task while nothing is selected, and a selection wins over focus', () => {
  const b = board([
    task('DE-01'),
    task('DE-02', { dependsOn: ['DE-01'] }),
    task('DE-03')
  ])
  let tree = drawGraph({ board: b, selectedId: 'DE-01' })
  let nodes = new Map(findAll(tree, (n) => hasClass(n, 'tg-node')).map((n) => [n.attrs['data-task-id'], n]))
  assert.ok(hasClass(nodes.get('DE-01')!, 'is-active') && hasClass(nodes.get('DE-01')!, 'is-selected'))
  assert.equal(nodes.get('DE-01')!.attrs['aria-pressed'], 'true')
  assert.equal(nodes.get('DE-02')!.attrs['aria-pressed'], 'false')
  assert.ok(hasClass(nodes.get('DE-02')!, 'is-dependent'))

  // Focus on DE-03 leaves the selection highlighted.
  nodes.get('DE-03')!.on.focus(fakeEvent())
  tree = drawGraph({ board: b, selectedId: 'DE-01' })
  nodes = new Map(findAll(tree, (n) => hasClass(n, 'tg-node')).map((n) => [n.attrs['data-task-id'], n]))
  assert.ok(hasClass(nodes.get('DE-01')!, 'is-active'))
  assert.ok(hasClass(nodes.get('DE-03')!, 'is-muted'))

  // With no selection, the focused task is highlighted until it blurs.
  tree = drawGraph({ board: b, selectedId: null })
  nodes = new Map(findAll(tree, (n) => hasClass(n, 'tg-node')).map((n) => [n.attrs['data-task-id'], n]))
  assert.ok(hasClass(nodes.get('DE-03')!, 'is-active'))
  nodes.get('DE-03')!.on.blur(fakeEvent())
  tree = drawGraph({ board: b, selectedId: null })
  assert.equal(findAll(tree, (n) => hasClass(n, 'is-active')).length, 0)
})

test('matchedIds dims non-matching tasks and edges while keeping tier positions unchanged', () => {
  const b = board([
    task('DE-01', { state: 'done' }),
    task('DE-02', { state: 'ready', dependsOn: ['DE-01'] }),
    task('DE-03', { state: 'blocked', dependsOn: ['DE-02'] })
  ])
  const full = drawGraph({ board: b })
  const filtered = drawGraph({ board: b, matchedIds: new Set(['DE-02', 'DE-03']) })

  const fullStyles = findAll(full, (n) => hasClass(n, 'tg-node')).map((n) => [n.attrs['data-task-id'], n.attrs.style])
  const filteredNodes = findAll(filtered, (n) => hasClass(n, 'tg-node'))
  assert.deepEqual(
    filteredNodes.map((n) => [n.attrs['data-task-id'], n.attrs.style]),
    fullStyles,
    'every task keeps its exact tier coordinates when filtered'
  )
  const byId = new Map(filteredNodes.map((n) => [n.attrs['data-task-id'], n]))
  assert.ok(hasClass(byId.get('DE-01')!, 'is-filtered-out'))
  assert.equal(hasClass(byId.get('DE-02')!, 'is-filtered-out'), false)
  assert.ok(textOf(filtered).includes('2 matching'))

  // Edge touching filtered-out DE-01 is dimmed; edge between matching tasks is not.
  const edges = new Map(findAll(filtered, (n) => hasClass(n, 'tg-edge')).map((e) => [e.key, e]))
  assert.ok(hasClass(edges.get('DE-01->DE-02')!, 'is-filtered-out'))
  assert.equal(hasClass(edges.get('DE-02->DE-03')!, 'is-filtered-out'), false)
})

test('cycle lane and unknown-dependency warnings render as warning callouts alongside the graph', () => {
  const manyUnknowns = Array.from({ length: 10 }, (_, i) => `GHOST-${i + 1}`)
  const b = board([
    task('DE-01', { dependsOn: manyUnknowns }),
    task('DE-02', { dependsOn: ['DE-03'] }),
    task('DE-03', { dependsOn: ['DE-02'] }),
    task('DE-04', { dependsOn: ['DE-04'] })
  ])
  const tree = drawGraph({ board: b })
  const callouts = findAll(tree, (n) => hasClass(n, 'o-callout'))
  assert.equal(callouts.length, 2)
  const allText = textOf(callouts)
  assert.ok(allText.includes('2 dependency cycles detected'))
  assert.ok(allText.includes('Cycle involving DE-02, DE-03'))
  assert.ok(allText.includes('Task DE-04 depends on itself'))
  assert.ok(allText.includes('Ignored 10 unknown dependencies'))
  assert.ok(allText.includes('…and 2 more.'))

  const cycleCol = findAll(tree, (n) => hasClass(n, 'tg-column') && hasClass(n, 'is-cycle'))
  assert.equal(cycleCol.length, 1)
  const cycleEdges = findAll(tree, (n) => hasClass(n, 'tg-edge') && hasClass(n, 'is-cycle'))
  assert.equal(cycleEdges.length, 3)
  assert.ok(cycleEdges.every((e) => e.attrs['marker-end'] === 'url(#tg-arrow-cycle)'))
})

const hasDomClass = (e: FakeElement, name: string) => (e.attributes.class ?? '').split(/\s+/).includes(name)

test('small recorded boards and a large 55-task board patch cleanly into DOM with SVG_NS and reuse nodes on hover', () => {
  // Small recorded boards.
  for (const rec of [recordedBoard(LIST_MIXED, STATUS_MIXED), recordedBoard(LIST_RICH, STATUS_RICH)]) {
    const doc = new FakeDocument()
    const root = doc.createElement('main')
    patchChildren(root as unknown as Element, drawGraph({ board: rec }))
    const svgEls = findDom(root, (e) => e.namespaceURI === SVG_NS)
    assert.ok(svgEls.length > 0, 'SVG elements created with SVG namespace')
    const nodeEls = findDom(root, (e) => hasDomClass(e, 'tg-node'))
    assert.equal(nodeEls.length, rec.tasks.length)
  }

  // Large 55-task board across 5 tiers.
  const groups = [
    { id: 'AA', name: 'Alpha', prefix: 'AA', description: '' },
    { id: 'BB', name: 'Beta', prefix: 'BB', description: '' },
    { id: 'CC', name: 'Gamma', prefix: 'CC', description: '' }
  ]
  const tasks: TaskView[] = []
  const byTier: string[][] = Array.from({ length: 5 }, () => [])
  for (let tier = 0; tier < 5; tier++) {
    for (let i = 0; i < 11; i++) {
      const g = groups[(tier + i) % groups.length].id
      const id = `${g}-${String(tier * 11 + i + 1).padStart(2, '0')}`
      const deps = tier === 0 ? [] : [byTier[tier - 1][i], byTier[tier - 1][(i + 3) % 11]]
      tasks.push(task(id, { group: g, state: tier === 0 ? 'done' : tier === 1 ? 'doing' : 'blocked', dependsOn: deps }))
      byTier[tier].push(id)
    }
  }
  const large = board(tasks, groups, '/boards/large')
  const doc = new FakeDocument()
  const root = doc.createElement('main')

  patchChildren(root as unknown as Element, drawGraph({ board: large }))
  const initialNodes = findDom(root, (e) => hasDomClass(e, 'tg-node'))
  const initialPaths = findDom(root, (e) => e.tagName === 'path' && hasDomClass(e, 'tg-edge'))
  assert.equal(initialNodes.length, 55)
  assert.equal(initialPaths.length, 4 * 11 * 2)
  assert.ok(initialPaths.every((p) => p.namespaceURI === SVG_NS))

  // Hovering a middle-tier node reuses every DOM node and SVG path in place.
  const targetId = byTier[2][5]
  const targetEl = initialNodes.find((e) => e.attributes['data-task-id'] === targetId)!
  targetEl.dispatch('mouseenter')
  patchChildren(root as unknown as Element, drawGraph({ board: large }))

  const afterNodes = findDom(root, (e) => hasDomClass(e, 'tg-node'))
  const afterPaths = findDom(root, (e) => e.tagName === 'path' && hasDomClass(e, 'tg-edge'))
  assert.deepEqual(afterNodes, initialNodes, 'hovering reuses all 55 node button elements in place')
  assert.equal(new Set(afterPaths).size, initialPaths.length)
  assert.ok(
    afterPaths.every((p) => initialPaths.includes(p)),
    'hovering reuses every SVG <path> element when bringing highlighted lines to the top'
  )
  assert.ok(hasDomClass(targetEl, 'is-active'))
  assert.ok(hasDomClass(afterPaths[afterPaths.length - 1], 'is-highlighted'))
})

test('filters and search via matchingTaskIds dim nodes without shifting tiers, and clicking a node + resetGraphInteraction works cleanly', () => {
  const rec = recordedBoard(LIST_MIXED, STATUS_MIXED, '/boards/mixed')
  const coords = (tree: VChild[]) =>
    findAll(tree, (n) => hasClass(n, 'tg-node')).map((n) => [n.attrs['data-task-id'], n.attrs.style])

  const allTree = drawGraph({ board: rec, matchedIds: matchingTaskIds(rec, { ...DEFAULT_FILTERS, state: 'all' }) })
  const baseCoords = coords(allTree)
  assert.equal(findAll(allTree, (n) => hasClass(n, 'is-filtered-out')).length, 0)
  assert.equal(textOf(allTree).includes('matching'), false)

  // Each filter narrows matchedIds while every node stays at its exact tier coordinates.
  const cases: { name: string; filters: Filters; attention?: ReadonlySet<string>; wantMatched: string[] }[] = [
    { name: 'not-done', filters: DEFAULT_FILTERS, wantMatched: ['DE-01', 'DE-02', 'DE-04', 'DO-01', 'DO-02'] },
    { name: 'group', filters: { ...DEFAULT_FILTERS, state: 'all', group: 'DO' }, wantMatched: ['DO-01', 'DO-02'] },
    { name: 'actor', filters: { ...DEFAULT_FILTERS, state: 'all', actor: 'claude' }, wantMatched: ['DE-03', 'DO-01'] },
    { name: 'search', filters: { ...DEFAULT_FILTERS, state: 'all', search: '#12' }, wantMatched: ['DO-01'] },
    { name: 'attention+agent', filters: { ...DEFAULT_FILTERS, state: 'attention' }, attention: new Set(['DO-01']), wantMatched: ['DE-01', 'DE-04', 'DO-01', 'DO-02'] },
    { name: 'zero-match', filters: { ...DEFAULT_FILTERS, state: 'all', search: 'zzz' }, wantMatched: [] }
  ]

  for (const c of cases) {
    const matched = matchingTaskIds(rec, c.filters, c.attention)
    const tree = drawGraph({ board: rec, matchedIds: matched, onSelectTask: () => undefined })
    assert.deepEqual(coords(tree), baseCoords, `${c.name}: tier coordinates never move`)
    const nodes = findAll(tree, (n) => hasClass(n, 'tg-node'))
    const bright = nodes.filter((n) => !hasClass(n, 'is-filtered-out')).map((n) => n.attrs['data-task-id']).sort()
    assert.deepEqual(bright, [...c.wantMatched].sort(), `${c.name}: matching nodes stay undimmed`)
    assert.ok(textOf(findAll(tree, (n) => hasClass(n, 'tg-summary'))).includes(`${c.wantMatched.length} matching`), `${c.name}: summary reports matching count`)
  }

  // Hint notes click-to-inspect when only onOpenTask is wired; clicking a dimmed node fires onOpenTask,
  // and resetGraphInteraction clears hover/focus so returning from the inspector leaves no stuck highlight.
  const opened: string[] = []
  const matchedNotDone = matchingTaskIds(rec, DEFAULT_FILTERS)
  const props: TierGraphProps = {
    board: rec,
    matchedIds: matchedNotDone,
    onOpenTask: (id) => {
      resetGraphInteraction()
      opened.push(id)
    }
  }
  let tree = drawGraph(props)
  assert.ok(textOf(findAll(tree, (n) => hasClass(n, 'tg-hint'))).includes('Click a task to inspect'))
  const de03 = findAll(tree, (n) => n.attrs['data-task-id'] === 'DE-03')[0]
  assert.ok(hasClass(de03, 'is-filtered-out'), 'done task DE-03 is dimmed under default not-done')
  de03.on.mouseenter(fakeEvent())
  de03.on.focus(fakeEvent())
  tree = drawGraph(props)
  assert.ok(hasClass(findAll(tree, (n) => n.attrs['data-task-id'] === 'DE-03')[0], 'is-active'))

  // Clicking opens inspector and resets interaction; next render back on the graph has no stuck active/muted node.
  findAll(tree, (n) => n.attrs['data-task-id'] === 'DE-03')[0].on.click(fakeEvent())
  assert.deepEqual(opened, ['DE-03'])
  const afterBack = drawGraph(props)
  assert.equal(findAll(afterBack, (n) => hasClass(n, 'is-active')).length, 0)
  assert.equal(findAll(afterBack, (n) => hasClass(n, 'is-muted')).length, 0)

  // Extra unknown ids in matchedIds do not inflate the matched count in summaryText.
  const inflated = new Set(['DE-01', 'GHOST-99', 'GHOST-100', 'GHOST-101', 'GHOST-102', 'GHOST-103'])
  const inflatedTree = drawGraph({ board: rec, matchedIds: inflated })
  assert.ok(textOf(findAll(inflatedTree, (n) => hasClass(n, 'tg-summary'))).includes('1 matching'))
})

test('large 55-task board dims non-matching tasks with matchingTaskIds while keeping all 55 nodes in fixed tiers', () => {
  const groups = [
    { id: 'AA', name: 'Alpha', prefix: 'AA', description: '' },
    { id: 'BB', name: 'Beta', prefix: 'BB', description: '' },
    { id: 'CC', name: 'Gamma', prefix: 'CC', description: '' }
  ]
  const tasks: TaskView[] = []
  const byTier: string[][] = Array.from({ length: 5 }, () => [])
  for (let tier = 0; tier < 5; tier++) {
    for (let i = 0; i < 11; i++) {
      const g = groups[(tier + i) % groups.length].id
      const id = `${g}-${String(tier * 11 + i + 1).padStart(2, '0')}`
      const deps = tier === 0 ? [] : [byTier[tier - 1][i], byTier[tier - 1][(i + 3) % 11]]
      tasks.push(task(id, { group: g, state: tier === 0 ? 'done' : tier === 1 ? 'doing' : 'blocked', dependsOn: deps }))
      byTier[tier].push(id)
    }
  }
  const fullBoard: BoardData = {
    dir: '/boards/large-filter',
    name: 'Large',
    repoPath: '/repo',
    groups,
    tasks,
    counts: { proposed: 0, ready: 0, blocked: 33, doing: 11, review: 0, done: 11, paused: 0 },
    total: 55,
    warnings: [],
    stamp: 's1'
  }

  const unfiltered = drawGraph({ board: fullBoard })
  const matched = matchingTaskIds(fullBoard, { ...DEFAULT_FILTERS, group: 'AA' })
  const filtered = drawGraph({ board: fullBoard, matchedIds: matched })

  const coordsOf = (tree: VChild[]) =>
    findAll(tree, (n) => hasClass(n, 'tg-node')).map((n) => [n.attrs['data-task-id'], n.attrs.style])
  assert.deepEqual(coordsOf(filtered), coordsOf(unfiltered), 'all 55 nodes stay in their exact tier coordinates')

  const nodes = findAll(filtered, (n) => hasClass(n, 'tg-node'))
  assert.equal(nodes.length, 55)
  const undimmed = nodes.filter((n) => !hasClass(n, 'is-filtered-out'))
  assert.equal(undimmed.length, matched.size)
  assert.ok(undimmed.every((n) => n.attrs['data-task-id'].startsWith('AA-') && n.attrs['data-state'] !== 'done'))
})

test('toggling a zero-match notice above TierGraph reuses the graph DOM and viewport in place', () => {
  const rec = recordedBoard(LIST_MIXED, STATUS_MIXED, '/boards/patch-filter')
  const doc = new FakeDocument()
  const root = doc.createElement('main')

  const drawWithNotice = (matchedIds: ReadonlySet<string>) =>
    render(() =>
      h(Stack, { gap: 'sm' }, [
        matchedIds.size === 0 ? dom('div', { class: 'o-box' }, 'All tasks dimmed', { key: 'graph-empty' }) : null,
        TierGraph({ board: rec, matchedIds })
      ])
    )

  // Initial draw: matching tasks, no notice sibling.
  patchChildren(root as unknown as Element, drawWithNotice(matchingTaskIds(rec, DEFAULT_FILTERS)))
  const initialRoot = findDom(root, (e) => hasDomClass(e, 'tg-root'))[0]
  const initialViewport = findDom(root, (e) => hasDomClass(e, 'tg-viewport'))[0]
  const initialNodes = findDom(root, (e) => hasDomClass(e, 'tg-node'))
  assert.ok(initialRoot && initialViewport)

  // Filter narrows to 0 matches: notice div is inserted before tg-root, which must be reused by key.
  patchChildren(root as unknown as Element, drawWithNotice(new Set()))
  assert.equal(findDom(root, (e) => hasDomClass(e, 'tg-root'))[0], initialRoot, 'tg-root element is reused in place')
  assert.equal(findDom(root, (e) => hasDomClass(e, 'tg-viewport'))[0], initialViewport, 'viewport scroll container is preserved')
  assert.deepEqual(findDom(root, (e) => hasDomClass(e, 'tg-node')), initialNodes, 'all node buttons stay reused')
  assert.ok(initialNodes.every((n) => hasDomClass(n, 'is-filtered-out')))

  // Clearing filters removes the notice sibling and keeps the same tg-root and viewport.
  patchChildren(root as unknown as Element, drawWithNotice(matchingTaskIds(rec, DEFAULT_FILTERS)))
  assert.equal(findDom(root, (e) => hasDomClass(e, 'tg-root'))[0], initialRoot)
  assert.equal(findDom(root, (e) => hasDomClass(e, 'tg-viewport'))[0], initialViewport)
  assert.deepEqual(findDom(root, (e) => hasDomClass(e, 'tg-node')), initialNodes)
})

test('hideUnmatched leaves filtered-out tasks and their lines out, keeping tiers; off keeps them dimmed in place', () => {
  const b = board([
    task('DE-01', { state: 'done' }),
    task('DE-02', { state: 'ready', dependsOn: ['DE-01'] }),
    task('DE-03', { state: 'blocked', dependsOn: ['DE-02'] }),
    task('DE-04', { state: 'ready' })
  ])
  const matchedIds = new Set(['DE-02', 'DE-03', 'DE-04'])
  const nodesOf = (tree: VChild[]) => findAll(tree, (n) => hasClass(n, 'tg-node'))
  const edgesOf = (tree: VChild[]) => findAll(tree, (n) => hasClass(n, 'tg-edge')).map((e) => e.key)
  const summary = (tree: VChild[]) => textOf(findAll(tree, (n) => hasClass(n, 'tg-summary')))

  // Off (and the default): every task keeps its tier position, the non-matching one is dimmed.
  const unfiltered = drawGraph({ board: b })
  for (const off of [drawGraph({ board: b, matchedIds }), drawGraph({ board: b, matchedIds, hideUnmatched: false })]) {
    assert.deepEqual(
      nodesOf(off).map((n) => [n.attrs['data-task-id'], n.attrs.style]),
      nodesOf(unfiltered).map((n) => [n.attrs['data-task-id'], n.attrs.style])
    )
    assert.deepEqual(nodesOf(off).filter((n) => hasClass(n, 'is-filtered-out')).map((n) => n.attrs['data-task-id']), ['DE-01'])
    assert.deepEqual(edgesOf(off), ['DE-01->DE-02', 'DE-02->DE-03'])
    assert.ok(summary(off).includes('3 matching'))
  }

  // On: DE-01 and its line are gone, nothing is dimmed, and DE-02 keeps tier 2.
  const on = drawGraph({ board: b, matchedIds, hideUnmatched: true })
  const nodes = nodesOf(on)
  assert.deepEqual(nodes.map((n) => n.attrs['data-task-id']).sort(), ['DE-02', 'DE-03', 'DE-04'])
  assert.deepEqual(
    nodes.map((n) => [n.attrs['data-task-id'], n.attrs['data-tier']]).sort(),
    [
      ['DE-02', '2'],
      ['DE-03', '3'],
      ['DE-04', '1']
    ]
  )
  assert.equal(findAll(on, (n) => hasClass(n, 'is-filtered-out')).length, 0)
  assert.deepEqual(edgesOf(on), ['DE-02->DE-03'])
  assert.deepEqual(
    findAll(on, (n) => hasClass(n, 'tg-column')).map((c) => c.attrs['data-tier']),
    ['1', '2', '3']
  )
  assert.equal(summary(on), '3 tiers · 3 tasks · 1 dependency · 1 hidden')
  assert.equal(findAll(on, (n) => hasClass(n, 'tg-empty')).length, 0)

  // Hovering DE-02 counts only visible dependencies.
  nodes.find((n) => n.attrs['data-task-id'] === 'DE-02')!.on.mouseenter(fakeEvent())
  assert.equal(summary(drawGraph({ board: b, matchedIds, hideUnmatched: true })), 'DE-02 · 0 dependencies · 1 dependent')
  resetGraphInteraction()

  // hideUnmatched without matchedIds draws everything.
  assert.equal(nodesOf(drawGraph({ board: b, hideUnmatched: true })).length, 4)

  // Switching back and forth, and new Set instances with the same contents, give the right layout each time.
  assert.equal(nodesOf(drawGraph({ board: b, matchedIds: new Set(matchedIds) })).length, 4)
  assert.equal(nodesOf(drawGraph({ board: b, matchedIds: new Set(matchedIds), hideUnmatched: true })).length, 3)
  assert.equal(nodesOf(drawGraph({ board: b, matchedIds: new Set(['DE-04']), hideUnmatched: true })).length, 1)

  // 0 matches with the switch on: an empty graph with a note, never a stale layout.
  const empty = drawGraph({ board: b, matchedIds: new Set(), hideUnmatched: true })
  assert.equal(nodesOf(empty).length, 0)
  assert.ok(textOf(findAll(empty, (n) => hasClass(n, 'tg-empty'))).includes('Every task is hidden by the filters'))
  assert.equal(summary(empty), '0 tasks · 0 dependencies · 4 hidden')
})

test('large 55-task board hides the done tier and patches into the DOM, reusing nodes when toggled', () => {
  const groups = [
    { id: 'AA', name: 'Alpha', prefix: 'AA', description: '' },
    { id: 'BB', name: 'Beta', prefix: 'BB', description: '' },
    { id: 'CC', name: 'Gamma', prefix: 'CC', description: '' }
  ]
  const tasks: TaskView[] = []
  const byTier: string[][] = Array.from({ length: 5 }, () => [])
  for (let tier = 0; tier < 5; tier++) {
    for (let i = 0; i < 11; i++) {
      const g = groups[(tier + i) % groups.length].id
      const id = `${g}-${String(tier * 11 + i + 1).padStart(2, '0')}`
      const deps = tier === 0 ? [] : [byTier[tier - 1][i], byTier[tier - 1][(i + 3) % 11]]
      tasks.push(task(id, { group: g, state: tier === 0 ? 'done' : tier === 1 ? 'doing' : 'blocked', dependsOn: deps }))
      byTier[tier].push(id)
    }
  }
  const large = board(tasks, groups, '/boards/large-hide')
  const matchedIds = new Set(tasks.filter((t) => t.state !== 'done').map((t) => t.id))
  const doc = new FakeDocument()
  const root = doc.createElement('main')

  patchChildren(root as unknown as Element, drawGraph({ board: large, matchedIds }))
  assert.equal(findDom(root, (e) => hasDomClass(e, 'tg-node')).length, 55)
  const dimmedRoot = findDom(root, (e) => hasDomClass(e, 'tg-root'))[0]

  patchChildren(root as unknown as Element, drawGraph({ board: large, matchedIds, hideUnmatched: true }))
  const nodeEls = findDom(root, (e) => hasDomClass(e, 'tg-node'))
  assert.equal(nodeEls.length, 44)
  assert.ok(nodeEls.every((e) => e.attributes['data-tier'] !== '1' && !hasDomClass(e, 'is-filtered-out')))
  assert.deepEqual(
    findDom(root, (e) => hasDomClass(e, 'tg-column')).map((e) => e.attributes['data-tier']),
    ['2', '3', '4', '5'],
    'tiers keep their numbers with the done Tier 1 hidden'
  )
  assert.equal(findDom(root, (e) => e.tagName === 'path' && hasDomClass(e, 'tg-edge')).length, 3 * 11 * 2)
  assert.equal(findDom(root, (e) => hasDomClass(e, 'tg-root'))[0], dimmedRoot, 'the graph root is reused when the switch flips')

  // Turning it off draws all 55 again, the done tier dimmed.
  patchChildren(root as unknown as Element, drawGraph({ board: large, matchedIds }))
  const back = findDom(root, (e) => hasDomClass(e, 'tg-node'))
  assert.equal(back.length, 55)
  assert.equal(back.filter((e) => hasDomClass(e, 'is-filtered-out')).length, 11)
})

test('a hovered or focused task that gets hidden does not shadow the selection or come back highlighted', () => {
  const b = board([
    task('DE-01', { state: 'done' }),
    task('DE-02', { state: 'ready', dependsOn: ['DE-01'] }),
    task('DE-03', { state: 'ready', dependsOn: ['DE-02'] })
  ])
  const all = new Set(['DE-01', 'DE-02', 'DE-03'])
  const notDone = new Set(['DE-02', 'DE-03'])
  const activeOf = (tree: VChild[]) => findAll(tree, (n) => hasClass(n, 'is-active')).map((n) => n.attrs['data-task-id'])

  // Hover and focus DE-01, then a filter hides it: no mouseleave or blur reaches its removed node.
  const de01 = findAll(drawGraph({ board: b, matchedIds: all, hideUnmatched: true }), (n) => n.attrs['data-task-id'] === 'DE-01')[0]
  de01.on.mouseenter(fakeEvent())
  de01.on.focus(fakeEvent())
  const hidden = drawGraph({ board: b, matchedIds: notDone, hideUnmatched: true, selectedId: 'DE-03' })
  assert.deepEqual(activeOf(hidden), ['DE-03'], 'the selection is highlighted, not the hidden hover')
  assert.deepEqual(findAll(hidden, (n) => hasClass(n, 'tg-node') && hasClass(n, 'is-dependency')).map((n) => n.attrs['data-task-id']), ['DE-02'])

  // A selected task that is hidden highlights nothing.
  const none = drawGraph({ board: b, matchedIds: new Set(['DE-03']), hideUnmatched: true, selectedId: 'DE-02' })
  assert.deepEqual(activeOf(none), [])
  assert.equal(findAll(none, (n) => hasClass(n, 'is-muted')).length, 0)
})

// --- Select before inspect (MV-09) ---------------------------------------------------------------

/** A board where DE-03 sits in the middle of chains both ways, with DE-06 unrelated to it. */
const chainBoard = () =>
  board([
    task('DE-01'),
    task('DE-02', { dependsOn: ['DE-01'] }),
    task('DE-03', { dependsOn: ['DE-02'] }),
    task('DE-04', { dependsOn: ['DE-03'] }),
    task('DE-05', { dependsOn: ['DE-04'] }),
    task('DE-06', { dependsOn: ['DE-01'] })
  ])

/** Draws the graph with its selection held here, as src/board-view.tsx holds it. */
function selectionHarness(b: Pick<BoardData, 'dir' | 'groups' | 'tasks'>, extra: Partial<TierGraphProps> = {}) {
  const log: string[] = []
  let selectedId: string | null = null
  const draw = () =>
    drawGraph({
      board: b,
      selectedId,
      onSelectTask: (id) => {
        log.push(`select:${id}`)
        selectedId = id
      },
      onOpenTask: (id) => log.push(`open:${id}`),
      ...extra
    })
  let tree = draw()
  const node = (id: string) => findAll(tree, (n) => n.attrs['data-task-id'] === id)[0]
  const classed = (name: string) => findAll(tree, (n) => hasClass(n, 'tg-node') && hasClass(n, name)).map((n) => n.attrs['data-task-id'])
  const root = () => findAll(tree, (n) => hasClass(n, 'tg-root'))[0]
  const viewport = () => findAll(tree, (n) => hasClass(n, 'tg-viewport'))[0]
  const key = (k: string) => {
    let prevented = false
    return { event: { key: k, currentTarget: {}, preventDefault: () => (prevented = true) } as unknown as Event, prevented: () => prevented }
  }
  return {
    log,
    get selectedId() {
      return selectedId
    },
    redraw: () => (tree = draw()),
    get tree() {
      return tree
    },
    node,
    classed,
    root,
    viewport,
    key,
    click(id: string) {
      node(id).on.click(fakeEvent())
      tree = draw()
    }
  }
}

test('a first click selects a task: its transitive dependencies and dependents and their lines stay lit, the rest muted', () => {
  const g = selectionHarness(chainBoard())
  assert.equal(findAll(g.tree, (n) => hasClass(n, 'tg-selection')).length, 0, 'no selection bar before a selection')
  g.click('DE-03')
  assert.deepEqual(g.log, ['select:DE-03'], 'the first click selects and does not open')
  assert.deepEqual(g.classed('is-active'), ['DE-03'])
  assert.deepEqual(g.classed('is-selected'), ['DE-03'])
  assert.deepEqual(g.classed('is-dependency').sort(), ['DE-01', 'DE-02'])
  assert.deepEqual(g.classed('is-dependent').sort(), ['DE-04', 'DE-05'])
  assert.deepEqual(g.classed('is-muted'), ['DE-06'])
  const edges = findAll(g.tree, (n) => hasClass(n, 'tg-edge'))
  assert.deepEqual(edges.filter((e) => hasClass(e, 'is-highlighted')).map((e) => e.key).sort(), ['DE-01->DE-02', 'DE-02->DE-03', 'DE-03->DE-04', 'DE-04->DE-05'])
  assert.deepEqual(edges.filter((e) => hasClass(e, 'is-muted')).map((e) => e.key), ['DE-01->DE-06'])
  assert.equal(textOf(findAll(g.tree, (n) => hasClass(n, 'tg-summary'))), 'DE-03 selected · 2 dependencies · 2 dependents')

  // The selection bar names the task and leaves an empty slot for its actions.
  const bar = findAll(g.tree, (n) => hasClass(n, 'tg-selection'))[0]
  assert.ok(bar)
  assert.ok(textOf([bar]).includes('DE-03') && textOf([bar]).includes('Task DE-03'))
  assert.ok(textOf([bar]).includes('Click it again to open it'))
  const slot = findAll([bar], (n) => hasClass(n, 'tg-selection-actions'))[0]
  assert.equal(slot.attrs['data-slot'], 'task-actions')
  assert.equal(slot.children.length, 0)

  // Hovering another task keeps the selection lit.
  g.node('DE-06').on.mouseenter(fakeEvent())
  g.redraw()
  assert.deepEqual(g.classed('is-active'), ['DE-03'])
  assert.deepEqual(g.classed('is-muted'), ['DE-06'])
})

test('clicking another task moves the selection; a second click on the selected task opens it', () => {
  const g = selectionHarness(chainBoard())
  g.click('DE-03')
  g.click('DE-06')
  assert.deepEqual(g.log, ['select:DE-03', 'select:DE-06'])
  assert.deepEqual(g.classed('is-selected'), ['DE-06'])
  assert.deepEqual(g.classed('is-dependency'), ['DE-01'])
  assert.deepEqual(g.classed('is-dependent'), [])
  assert.deepEqual(g.classed('is-muted').sort(), ['DE-02', 'DE-03', 'DE-04', 'DE-05'])

  g.click('DE-06')
  assert.deepEqual(g.log, ['select:DE-03', 'select:DE-06', 'open:DE-06'], 'the second click opens and keeps the selection')
  assert.equal(g.selectedId, 'DE-06')
})

test('a click on the background or Escape clears the selection; a click on a task does not count as background', () => {
  const g = selectionHarness(chainBoard())
  g.click('DE-02')

  // The click event of a node also bubbles to the viewport: that one keeps the selection.
  g.viewport().on.click({ target: { closest: (sel: string) => (sel === '.tg-node' ? {} : null) } } as unknown as Event)
  assert.equal(g.selectedId, 'DE-02')

  g.viewport().on.click({ target: { closest: () => null } } as unknown as Event)
  g.redraw()
  assert.deepEqual(g.log, ['select:DE-02', 'select:null'])
  assert.equal(g.classed('is-active').length + g.classed('is-muted').length, 0, 'nothing highlighted or muted')
  assert.equal(findAll(g.tree, (n) => hasClass(n, 'tg-selection')).length, 0)

  // Background clicks with nothing selected report nothing.
  g.viewport().on.click({ target: null } as unknown as Event)
  assert.deepEqual(g.log, ['select:DE-02', 'select:null'])

  g.click('DE-04')
  const other = g.key('a')
  g.root().on.keydown(other.event)
  assert.equal(g.selectedId, 'DE-04', 'other keys leave the selection')
  assert.equal(other.prevented(), false)
  // Escape inside the bar's actions (closing the agent picker, MV-10) keeps the selection.
  const inBar = { key: 'Escape', target: { closest: (sel: string) => (sel === '.tg-selection-actions' ? {} : null) }, preventDefault: () => assert.fail('not prevented') } as unknown as Event
  g.root().on.keydown(inBar)
  assert.equal(g.selectedId, 'DE-04', 'Escape in the action bar leaves the selection')
  const esc = g.key('Escape')
  g.root().on.keydown(esc.event)
  g.redraw()
  assert.equal(g.selectedId, null)
  assert.ok(esc.prevented())
  assert.deepEqual(g.classed('is-selected'), [])

  // Escape with nothing selected does nothing.
  const again = g.key('Escape')
  g.root().on.keydown(again.event)
  assert.equal(again.prevented(), false)
  assert.deepEqual(g.log, ['select:DE-02', 'select:null', 'select:DE-04', 'select:null'])
})

test('Enter and Space on a focused task select it, then open it, once per key press', () => {
  const g = selectionHarness(chainBoard())
  g.node('DE-05').on.focus(fakeEvent())
  g.redraw()
  assert.deepEqual(g.classed('is-active'), ['DE-05'], 'focus alone highlights without selecting')
  assert.equal(g.selectedId, null)

  const enter = g.key('Enter')
  g.node('DE-05').on.keydown(enter.event)
  g.redraw()
  assert.ok(enter.prevented(), 'Enter does not also fire the button click')
  assert.equal(g.selectedId, 'DE-05')
  assert.deepEqual(g.classed('is-dependency').sort(), ['DE-01', 'DE-02', 'DE-03', 'DE-04'])

  const space = g.key(' ')
  g.node('DE-05').on.keydown(space.event)
  assert.ok(space.prevented())
  const spaceUp = g.key(' ')
  g.node('DE-05').on.keyup(spaceUp.event)
  assert.ok(spaceUp.prevented(), "Space's keyup click is cancelled")
  assert.deepEqual(g.log, ['select:DE-05', 'open:DE-05'])

  // A held key's repeats do nothing.
  g.node('DE-05').on.keydown({ key: 'Enter', repeat: true, preventDefault() {} } as unknown as Event)
  assert.deepEqual(g.log, ['select:DE-05', 'open:DE-05'])

  const tab = g.key('Tab')
  g.node('DE-05').on.keydown(tab.event)
  assert.equal(tab.prevented(), false)
  assert.deepEqual(g.log, ['select:DE-05', 'open:DE-05'])
})

test('without onSelectTask a click opens the task at once, and a selection hidden by a filter shows no bar', () => {
  const opened: string[] = []
  const tree = drawGraph({ board: chainBoard(), onOpenTask: (id) => opened.push(id) })
  findAll(tree, (n) => n.attrs['data-task-id'] === 'DE-02')[0].on.click(fakeEvent())
  assert.deepEqual(opened, ['DE-02'])
  assert.ok(textOf(findAll(tree, (n) => hasClass(n, 'tg-hint'))).includes('Click a task to inspect'))

  const hidden = drawGraph({
    board: chainBoard(),
    matchedIds: new Set(['DE-01', 'DE-02']),
    hideUnmatched: true,
    selectedId: 'DE-05',
    onSelectTask: () => {}
  })
  assert.equal(findAll(hidden, (n) => hasClass(n, 'tg-selection')).length, 0)
  assert.equal(findAll(hidden, (n) => hasClass(n, 'is-muted')).length, 0)

  // The action slot takes what renderSelectionActions draws.
  const filled = drawGraph({ board: chainBoard(), selectedId: 'DE-01', onSelectTask: () => {}, renderSelectionActions: (t) => dom('span', { class: 'probe' }, `actions:${t.id}`) })
  assert.equal(textOf(findAll(filled, (n) => hasClass(n, 'probe'))), 'actions:DE-01')
})
