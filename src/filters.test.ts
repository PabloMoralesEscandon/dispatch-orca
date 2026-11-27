// The board's filters, against the TUI's rules (Dispatch src/dispatch_tui.c).
import { assert, test } from 'orca/testing'
import {
  ALL,
  actorLabel,
  actorsOf,
  DEFAULT_FILTERS,
  effectiveFilters,
  filterCounts,
  issueLabel,
  matchingTaskIds,
  matchingTasks,
  visibleSections,
  type Filters
} from './filters.ts'
import { LIST_DONE, LIST_MIXED, recordedBoard, STATUS_DONE, STATUS_MIXED } from './fixtures.ts'

const MIXED = recordedBoard(LIST_MIXED, STATUS_MIXED, '/b')
const f = (over: Partial<Filters>): Filters => ({ ...DEFAULT_FILTERS, ...over })
const shown = (filters: Filters, board = MIXED) => visibleSections(board, filters).map((s) => [s.group.id, s.tasks.map((t) => t.id)])

test('sections follow board group order and skip empty groups', () => {
  assert.deepEqual(shown(f({})), [
    ['DE', ['DE-01', 'DE-02', 'DE-04']],
    ['DO', ['DO-01', 'DO-02']]
  ])
  assert.deepEqual(shown(f({ state: 'done' }), recordedBoard(LIST_DONE, STATUS_DONE)), [
    ['DE', ['DE-01', 'DE-02']],
    ['RE', ['RE-01']]
  ])
})

test('counts per state filter follow the other filters', () => {
  assert.deepEqual(filterCounts(MIXED, f({})), { 'not-done': 5, all: 6, ready: 0, blocked: 1, review: 1, doing: 1, done: 1, attention: 3 })
  assert.deepEqual(filterCounts(MIXED, f({ group: 'DO' })), { 'not-done': 2, all: 2, ready: 0, blocked: 0, review: 0, doing: 1, done: 0, attention: 1 })
})

test('actors come from assignee, starter and completer', () => {
  assert.deepEqual(actorsOf(MIXED.tasks), ['claude', 'codex'])
  assert.deepEqual(shown(f({ state: 'all', actor: 'claude' })), [['DE', ['DE-03']], ['DO', ['DO-01']]])
})

test('a group or actor the board does not have is treated as no filter', () => {
  const e = effectiveFilters(MIXED, f({ group: 'ZZ', actor: 'nobody' }))
  assert.deepEqual([e.group, e.actor], [ALL, ALL])
})

test('a task in a group the board does not list is shown under Ungrouped', () => {
  const board = { ...MIXED, tasks: [...MIXED.tasks, { ...MIXED.tasks[1], id: 'ZZ-01', group: 'ZZ' }] }
  assert.deepEqual(shown(f({}), board).at(-1), ['', ['ZZ-01']])
  assert.equal(visibleSections(board, f({})).at(-1)?.group.name, 'Ungrouped')
})

test('actor and issue labels', () => {
  const [de01, , de03, de04, do01] = MIXED.tasks
  assert.deepEqual([actorLabel(de01), actorLabel(de03), actorLabel(de04), actorLabel(do01)], ['by codex', 'by claude', null, '@claude'])
  assert.equal(issueLabel(de01, 'pabloMoralesEscandon/Dispatch-Orca'), '#4', 'same repo, any case')
  assert.equal(issueLabel(de01, null), 'PabloMoralesEscandon/dispatch-orca#4')
  assert.equal(issueLabel(de04, null), null)
})

test('agent-derived attention ids join the attention filter and its count without altering other filters', () => {
  const extra = new Set(['DO-01'])
  assert.deepEqual(filterCounts(MIXED, f({}), extra), {
    'not-done': 5,
    all: 6,
    ready: 0,
    blocked: 1,
    review: 1,
    doing: 1,
    done: 1,
    attention: 4
  })
  assert.deepEqual(
    visibleSections(MIXED, f({ state: 'attention' }), extra).map((s) => [s.group.id, s.tasks.map((t) => t.id)]),
    [
      ['DE', ['DE-01', 'DE-04']],
      ['DO', ['DO-01', 'DO-02']]
    ]
  )
})

test('matchingTasks and matchingTaskIds return the filtered tasks across state, group, actor, search and attention', () => {
  assert.deepEqual(
    matchingTasks(MIXED, f({})).map((t) => t.id),
    ['DE-01', 'DE-02', 'DE-04', 'DO-01', 'DO-02'],
    'default not-done omits done task DE-03'
  )
  assert.deepEqual([...matchingTaskIds(MIXED, f({ state: 'all' }))], ['DE-01', 'DE-02', 'DE-03', 'DE-04', 'DO-01', 'DO-02'])
  assert.deepEqual([...matchingTaskIds(MIXED, f({ state: 'done' }))], ['DE-03'])
  assert.deepEqual([...matchingTaskIds(MIXED, f({ group: 'DO', actor: 'claude' }))], ['DO-01'])
  assert.deepEqual([...matchingTaskIds(MIXED, f({ state: 'all', search: '#12' }))], ['DO-01'])
  assert.deepEqual([...matchingTaskIds(MIXED, f({ state: 'all', search: 'zzz' }))], [])
  assert.deepEqual([...matchingTaskIds(MIXED, f({ group: 'MISSING', actor: 'nobody' }))], ['DE-01', 'DE-02', 'DE-04', 'DO-01', 'DO-02'])
  assert.deepEqual([...matchingTaskIds(MIXED, f({ state: 'attention' }), new Set(['DO-01']))], ['DE-01', 'DE-04', 'DO-01', 'DO-02'])
})
