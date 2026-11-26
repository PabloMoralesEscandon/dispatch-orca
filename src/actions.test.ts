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

test('routine results return null; only non-obvious results return a short message', () => {
  for (const name of [
    'start',
    'finish',
    'ready',
    'ready_no_review',
    'unassign',
    'task_add',
    'task_edit',
    'task_move',
    'task_delete',
    'task_delete_force',
    'dep_add',
    'dep_remove',
    'group_ready',
    'group_ready_no_review'
  ]) {
    assert.equal(describeResult(result(name)), null, name)
  }
  assert.equal(
    describeResult({ ...result('review'), newlyReady: [] }),
    null,
    'review that unblocks nothing is routine'
  )
  assert.equal(
    describeResult({
      ...result('group_ready'),
      task: null,
      previousState: null,
      newState: null,
      targets: [
        { task: 'ST-01', previousState: 'proposed', newState: 'ready' },
        { task: 'ST-02', previousState: 'proposed', newState: 'blocked' },
        { task: 'ST-03', previousState: 'proposed', newState: 'ready' }
      ],
      newlyReady: ['ST-01', 'ST-03']
    }),
    null,
    'multi-task group ready does not repeat its own readied targets'
  )
  assert.equal(
    describeResult({
      ...result('dep_remove'),
      task: 'DO-01',
      previousState: 'blocked',
      newState: 'ready',
      targets: [{ task: 'DO-01', previousState: 'blocked', newState: 'ready' }],
      newlyReady: ['DO-01']
    }),
    null,
    'dep remove that makes its own target ready is already visible in the inspector'
  )

  assert.equal(describeResult(result('review')), 'Now ready: DE-02.')
  assert.equal(
    describeResult({ ...result('finish'), newState: 'done', reviewRequired: false, newlyReady: ['ST-04', 'MV-05'] }),
    'Now ready: ST-04, MV-05.'
  )
  assert.equal(
    describeResult({ ...result('task_delete_force'), newlyReady: ['DO-01'] }),
    'Now ready: DO-01.'
  )
  assert.equal(describeResult(result('dep_add_again')), 'Nothing changed.')
  assert.equal(describeResult(result('group_ready_noop')), 'Nothing to ready in DO.')
  assert.equal(describeResult(result('group_add')), 'Added group DE.')
  assert.equal(describeResult({ ...result('group_add'), group: null }), 'Added group.')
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
