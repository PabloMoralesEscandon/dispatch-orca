// Tier calculation for the graph view (src/tiers.ts).
import { assert, test } from 'orca/testing'
import { LIST_MIXED, recordedBoard, STATUS_MIXED } from './fixtures.ts'
import { computeTiers, type TierInput } from './tiers.ts'

const t = (id: string, ...dependsOn: string[]): TierInput => ({ id, dependsOn })
const tiers = (tasks: TierInput[]) => Object.fromEntries(computeTiers(tasks).tier)

test('empty board has no tiers, cycles or unknown ids', () => {
  const r = computeTiers([])
  assert.deepEqual([r.tier.size, r.cycles, r.unknown], [0, [], []])
})

test('tasks without dependencies are tier 1', () => {
  assert.deepEqual(tiers([t('A'), t('B')]), { A: 1, B: 1 })
})

test('a chain climbs one tier per link, whatever the board order', () => {
  assert.deepEqual(tiers([t('C', 'B'), t('A'), t('B', 'A')]), { A: 1, B: 2, C: 3 })
})

test('a diamond puts the join one tier after both branches', () => {
  assert.deepEqual(tiers([t('A'), t('B', 'A'), t('C', 'A'), t('D', 'B', 'C')]), { A: 1, B: 2, C: 2, D: 3 })
})

test('mixed-tier dependencies take the highest', () => {
  assert.deepEqual(tiers([t('A'), t('B', 'A'), t('C', 'A', 'B'), t('D', 'A', 'C')]), { A: 1, B: 2, C: 3, D: 4 })
})

test('done tasks are placed and still place their dependents', () => {
  // Tiers read only ids and dependencies; a done task is a task like any other.
  const done = { ...t('A'), state: 'done' }
  assert.deepEqual(tiers([done, t('B', 'A')]), { A: 1, B: 2 })
})

test('tasks on a cycle get no tier and are reported per cycle', () => {
  const r = computeTiers([t('X'), t('B', 'A'), t('A', 'B'), t('S', 'S'), t('P', 'R'), t('Q', 'P'), t('R', 'Q')])
  assert.deepEqual(Object.fromEntries(r.tier), { X: 1 })
  assert.deepEqual(r.cycles, [['B', 'A'], ['S'], ['P', 'Q', 'R']])
})

test('a dependency on a cycle is ignored when placing its dependents', () => {
  const r = computeTiers([t('A', 'B'), t('B', 'A'), t('C'), t('D', 'A', 'C'), t('E', 'B')])
  assert.deepEqual(Object.fromEntries(r.tier), { C: 1, D: 2, E: 1 })
  assert.deepEqual(r.cycles, [['A', 'B']])
})

test('unknown dependency ids are ignored and reported', () => {
  const r = computeTiers([t('A', 'GONE'), t('B', 'A', 'NOPE', 'NOPE')])
  assert.deepEqual(Object.fromEntries(r.tier), { A: 1, B: 2 })
  assert.deepEqual(r.unknown, [{ id: 'A', dep: 'GONE' }, { id: 'B', dep: 'NOPE' }])
})

test('a repeated task id keeps its first entry', () => {
  assert.deepEqual(tiers([t('A'), t('B', 'A'), t('A', 'B')]), { A: 1, B: 2 })
})

test('a recorded board is tiered from the tasks board.ts parsed', () => {
  const r = computeTiers(recordedBoard(LIST_MIXED, STATUS_MIXED).tasks)
  assert.deepEqual(Object.fromEntries(r.tier), { 'DE-01': 1, 'DE-02': 2, 'DE-03': 1, 'DE-04': 1, 'DO-01': 1, 'DO-02': 1 })
  assert.deepEqual([r.cycles, r.unknown], [[], []])
})

test('a long chain does not overflow the stack', () => {
  const tasks = Array.from({ length: 20000 }, (_, i) => (i === 0 ? t('T0') : t(`T${i}`, `T${i - 1}`)))
  assert.equal(computeTiers(tasks).tier.get('T19999'), 20000)
})
