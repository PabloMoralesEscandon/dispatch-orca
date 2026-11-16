// The action rules on their own: which lifecycle actions a task offers, and how Dispatch's recorded
// results read in the panel.
import { assert, test } from 'orca/testing'
import { actionArgs, describeResult, offeredActions, parseActionResult } from './actions.ts'
import { RECORDED } from './fixtures-actions.ts'

/** The parsed result of a recorded run. */
const result = (name: string) => {
  const doc = JSON.parse(RECORDED[name].stdout) as { result: unknown }
  const r = parseActionResult(doc.result, `dispatch ${RECORDED[name].argv.join(' ')}`)
  assert.ok(r, name)
  return r!
}

const task = (state: string, more: Partial<{ requiresReview: boolean; assignedTo: string | null; startedBy: string | null }> = {}) => ({
  id: 'DE-01',
  state,
  requiresReview: true,
  assignedTo: null,
  startedBy: null,
  ...more
})
const labels = (t: ReturnType<typeof task>) => offeredActions(t).map((o) => o.label)

test('each state offers the lifecycle actions Dispatch allows from it', () => {
  assert.deepEqual(labels(task('proposed')), ['Ready', 'Ready without review'])
  assert.deepEqual(labels(task('proposed', { requiresReview: false })), ['Ready'])
  assert.deepEqual(labels(task('ready')), ['Start', 'Drop review'])
  assert.deepEqual(labels(task('blocked')), ['Drop review'])
  assert.deepEqual(labels(task('blocked', { requiresReview: false })), [])
  assert.deepEqual(labels(task('doing', { assignedTo: 'claude', startedBy: 'claude' })), ['Finish', 'Unassign'])
  assert.deepEqual(labels(task('paused', { assignedTo: 'codex', startedBy: 'codex' })), ['Ready', 'Unassign'])
  assert.deepEqual(labels(task('review', { startedBy: 'codex' })), ['Accept review'])
  assert.deepEqual(labels(task('done', { startedBy: 'codex' })), [])
  assert.deepEqual(labels(task('ready', { assignedTo: 'codex' })), ['Drop review', 'Unassign'], 'a stray assignee blocks start')
})

test('offered actions carry the exact command as their tooltip', () => {
  const [start] = offeredActions(task('ready', { requiresReview: false }))
  assert.deepEqual(start, { action: { kind: 'start', id: 'DE-01' }, label: 'Start', primary: true, tooltip: 'dispatch start DE-01 --actor user --json' })
})

test('recorded results read as one sentence, with what became ready', () => {
  assert.equal(describeResult(result('start')), 'Started DE-01 (ready → doing).')
  assert.equal(describeResult(result('finish')), 'Finished DE-01 (doing → review). It waits for review.')
  assert.equal(describeResult(result('review')), 'Accepted DE-01 (review → done). Now ready: DE-02.')
  assert.equal(describeResult(result('ready')), 'Readied DE-01 (proposed → ready).', 'the readied task itself is not repeated')
  assert.equal(describeResult(result('unassign')), 'Unassigned DE-01 from user (doing → ready).')
  assert.equal(describeResult(result('task_add')), 'Created DE-01 (proposed).')
  assert.equal(describeResult(result('task_move')), 'Moved DE-03 from DE to DO.')
  assert.equal(describeResult(result('task_delete_force')), 'Deleted DE-01 and removed it from its dependents.')
  assert.equal(describeResult(result('dep_add')), 'DE-02 now depends on DE-01.')
  assert.equal(describeResult(result('dep_add_again')), 'DE-02 now depends on DE-01. Nothing changed.')
  assert.equal(describeResult(result('dep_remove')), 'DO-01 no longer depends on DE-03.')
  assert.equal(describeResult(result('group_add')), 'Added group DE.')
  assert.equal(describeResult(result('group_ready')), 'Readied 1 task in DO.')
  assert.equal(describeResult(result('group_ready_noop')), 'Nothing to ready in DO.')
})

test('a result without an action is not a result', () => {
  assert.equal(parseActionResult(undefined, 'x'), null)
  assert.equal(parseActionResult({ changed: true }, 'x'), null)
})

test('argv never lets a value be read as an option', () => {
  assert.deepEqual(actionArgs({ kind: 'create', group: 'DE', title: '--force', description: '--no-review' }), {
    ok: true,
    args: ['task', 'add', 'DE', '--force', '--description', '--no-review', '--actor', 'user']
  }, 'positional titles and flag values are taken as text by Dispatch')
  assert.equal(actionArgs({ kind: 'edit', id: 'DE-01', description: '--json' }).ok, false, 'Dispatch strips every --json argument')
  assert.equal(actionArgs({ kind: 'move', id: 'DE-01', group: '-x' }).ok, false)
  assert.equal(actionArgs({ kind: 'group-add', name: 'Docs', prefix: '--json' }).ok, false)
})
