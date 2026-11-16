// DO-05: every panel action through the worker (`board.act`, `task.show`), with the stub dispatch
// replaying output recorded from the JSON-mutation build (src/fixtures-actions.ts). Each test
// checks the exact command line run in the board directory, the parsed result or error, and that
// the panel gets the fresh board.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import path from 'node:path'
import * as main from './worker.ts'
import { OLD_STDERR, RECORDED, SHOW_RICH } from './fixtures-actions.ts'
import { LIST_MIXED, STATUS_MIXED } from './fixtures.ts'
import type { ActionAnswer, ActionResult, TaskAction, TaskDetailAnswer } from './protocol.ts'
import { answerWith, sandbox, writeBoard, type Sandbox } from './test-stubs.ts'

async function setup(box?: Sandbox) {
  const b = box ?? (await sandbox())
  const repo = await b.dir('work', 'repo')
  const dir = path.join(b.root, 'boards', 'dispatch')
  await writeBoard(dir, repo, { list: LIST_MIXED, status: STATUS_MIXED })
  const worker = await mountWorker(main, { host: mockHost({ settings: { boards: '', dispatchPath: b.dispatch, orcaPath: b.orca } }) })
  return { box: b, dir, worker }
}

/** Runs `action` with `key` answering as the recorded run `name`; returns the answer and the command lines run. */
async function run(action: TaskAction, key: string, name: string) {
  const { box, dir, worker } = await setup()
  await answerWith(dir, key, RECORDED[name])
  const answer = (await worker.request('board.act', { dir, action })) as ActionAnswer
  const calls = await box.dispatchCalls()
  const posts = worker.posts.filter((p) => p.event === 'board.changed')
  await worker.deactivate()
  return { answer, calls, dir, posts }
}

/** The command line the worker ran for the action (the first call), without the cwd. */
const ran = (calls: string[], dir: string) => {
  assert.ok(calls[0]?.startsWith(`${dir} | `), `runs in the board directory: ${calls[0]}`)
  return calls[0].slice(dir.length + 3)
}

function ok(answer: ActionAnswer): ActionResult {
  assert.equal(answer.ok, true, JSON.stringify(answer))
  if (!answer.ok) throw new Error('not ok')
  return answer.result
}

function refused(answer: ActionAnswer) {
  assert.equal(answer.ok, false, JSON.stringify(answer))
  if (answer.ok) throw new Error('ok')
  return answer.error
}

test('ready runs `ready <id> --actor user --json`, answers the result and the fresh board', async () => {
  const { answer, calls, dir, posts } = await run({ kind: 'ready', id: 'DE-01' }, 'ready', 'ready')
  assert.equal(ran(calls, dir), 'ready DE-01 --actor user --json')
  const r = ok(answer)
  assert.deepEqual([r.action, r.changed, r.task, r.previousState, r.newState, r.newlyReady], ['ready', true, 'DE-01', 'proposed', 'ready', ['DE-01']])
  assert.equal(r.command, 'dispatch ready DE-01 --actor user --json')
  assert.ok(answer.ok && answer.board, 'the board is read again after the change')
  assert.deepEqual(calls.slice(1), [`${dir} | list all --json`, `${dir} | status --json`])
  assert.equal(answer.ok && answer.board?.tasks.length, 6)
  assert.deepEqual(posts.map((p) => p.payload), [{ reason: 'disk', dir, stamp: answer.ok ? answer.board?.stamp : undefined }], 'other panels hear it, with the new stamp')
})

test('ready without review adds --no-review', async () => {
  const { answer, calls, dir } = await run({ kind: 'ready', id: 'DE-02', noReview: true }, 'ready', 'ready_no_review')
  assert.equal(ran(calls, dir), 'ready DE-02 --actor user --no-review --json')
  assert.deepEqual([ok(answer).newState, ok(answer).newlyReady], ['blocked', []])
})

test('start runs as actor user; a blocked task is refused with Dispatch\'s code and message', async () => {
  const started = await run({ kind: 'start', id: 'DE-01' }, 'start', 'start')
  assert.equal(ran(started.calls, started.dir), 'start DE-01 --actor user --json')
  assert.deepEqual([ok(started.answer).previousState, ok(started.answer).newState], ['ready', 'doing'])

  const blocked = await run({ kind: 'start', id: 'DE-02' }, 'start', 'start_blocked')
  const e = refused(blocked.answer)
  assert.equal(e.code, 'invalid_state')
  assert.equal(e.message, 'Cannot start DE-02: task is blocked, not ready')
  assert.equal(e.taskId, 'DE-02')
  assert.equal(e.command, 'dispatch start DE-02 --actor user --json')
  assert.equal(blocked.calls.length, 1, 'a refused change reads nothing')
  assert.deepEqual(blocked.posts, [])
})

test('finish says whether the task now waits for review', async () => {
  const { answer, calls, dir } = await run({ kind: 'finish', id: 'DE-01' }, 'finish', 'finish')
  assert.equal(ran(calls, dir), 'finish DE-01 --actor user --json')
  const r = ok(answer)
  assert.deepEqual([r.previousState, r.newState, r.reviewRequired], ['doing', 'review', true])
  const again = await run({ kind: 'finish', id: 'DE-01' }, 'finish', 'finish_not_doing')
  assert.equal(refused(again.answer).code, 'invalid_state')
})

test('review accepts the task and reports the tasks it unblocked', async () => {
  const { answer, calls, dir } = await run({ kind: 'review', id: 'DE-01' }, 'review', 'review')
  assert.equal(ran(calls, dir), 'review DE-01 --actor user --json')
  assert.deepEqual([ok(answer).newState, ok(answer).newlyReady], ['done', ['DE-02']])
  assert.equal(refused((await run({ kind: 'review', id: 'DE-01' }, 'review', 'review_not_review')).answer).code, 'invalid_state')
})

test('unassign clears the assignee; an unassigned task is not_assigned', async () => {
  const { answer, calls, dir } = await run({ kind: 'unassign', id: 'DE-01' }, 'unassign', 'unassign')
  assert.equal(ran(calls, dir), 'unassign DE-01 --actor user --json')
  assert.deepEqual([ok(answer).previousAssignee, ok(answer).newState], ['user', 'ready'])
  assert.equal(refused((await run({ kind: 'unassign', id: 'DE-01' }, 'unassign', 'unassign_not_assigned')).answer).code, 'not_assigned')
})

test('create runs task add with the description and review flag; Dispatch\'s title rule comes back inline', async () => {
  const created = await run({ kind: 'create', group: 'DE', title: ' Parse the board JSON ', description: 'Read list all --json' }, 'task_add', 'task_add')
  assert.equal(ran(created.calls, created.dir), 'task add DE Parse the board JSON --description Read list all --json --actor user --json')
  assert.deepEqual([ok(created.answer).task, ok(created.answer).newState], ['DE-01', 'proposed'])

  const noReview = await run({ kind: 'create', group: 'DE', title: 'Watch dispatch.json', noReview: true }, 'task_add', 'task_add_3')
  assert.equal(ran(noReview.calls, noReview.dir), 'task add DE Watch dispatch.json --actor user --no-review --json')

  const bad = refused((await run({ kind: 'create', group: 'DE', title: 'DE-09 Fix it' }, 'task_add', 'task_add_bad_title')).answer)
  assert.equal(bad.code, 'invalid_title')
  assert.match(bad.message, /should not include Dispatch IDs/)
  assert.equal(refused((await run({ kind: 'create', group: 'ZZ', title: 'Nowhere' }, 'task_add', 'task_add_no_group')).answer).code, 'group_not_found')
})

test('edit sends only the fields given', async () => {
  const { answer, calls, dir } = await run({ kind: 'edit', id: 'DO-01', title: 'Write the ADRs', description: 'One record per decision' }, 'task_edit', 'task_edit')
  assert.equal(ran(calls, dir), 'task edit DO-01 --title Write the ADRs --description One record per decision --actor user --json')
  assert.equal(ok(answer).action, 'task_edit')
  const only = await run({ kind: 'edit', id: 'DO-01', description: '' }, 'task_edit', 'task_edit')
  assert.equal(ran(only.calls, only.dir), 'task edit DO-01 --description  --actor user --json', 'an emptied description is sent, to clear it')
  assert.equal(refused((await run({ kind: 'edit', id: 'DE-99', title: 'x' }, 'task_edit', 'task_edit_missing')).answer).code, 'task_not_found')
})

test('move runs task move as actor user and reports both groups', async () => {
  const { answer, calls, dir } = await run({ kind: 'move', id: 'DE-03', group: 'DO' }, 'task_move', 'task_move')
  assert.equal(ran(calls, dir), 'task move DE-03 DO --actor user --json')
  assert.deepEqual([ok(answer).fromGroup, ok(answer).toGroup], ['DE', 'DO'])
  assert.equal(refused((await run({ kind: 'move', id: 'DE-03', group: 'DO' }, 'task_move', 'task_move_same')).answer).code, 'already_in_group')
})

test('delete: refused while other tasks depend on it, done with --force', async () => {
  const plain = await run({ kind: 'delete', id: 'DE-01' }, 'task_delete', 'task_delete_dependents')
  assert.equal(ran(plain.calls, plain.dir), 'task delete DE-01 --json')
  const e = refused(plain.answer)
  assert.equal(e.code, 'has_dependents')
  assert.equal(e.taskId, 'DE-01')

  const forced = await run({ kind: 'delete', id: 'DE-01', force: true }, 'task_delete', 'task_delete_force')
  assert.equal(ran(forced.calls, forced.dir), 'task delete DE-01 --force --json')
  const r = ok(forced.answer)
  assert.deepEqual([r.task, r.previousState, r.newState, r.force], ['DE-01', 'done', null, true])

  const gone = await run({ kind: 'delete', id: 'DE-03' }, 'task_delete', 'task_delete_missing')
  assert.equal(refused(gone.answer).code, 'task_not_found')
})

test('dependency add and remove name the dependency first, the dependent second', async () => {
  const added = await run({ kind: 'dep-add', dependency: 'DE-01', dependent: 'DE-02' }, 'dep_add', 'dep_add')
  assert.equal(ran(added.calls, added.dir), 'dep add DE-01 DE-02 --json')
  assert.deepEqual([ok(added.answer).task, ok(added.answer).dependency, ok(added.answer).changed], ['DE-02', 'DE-01', true])
  assert.equal(ok((await run({ kind: 'dep-add', dependency: 'DE-01', dependent: 'DE-02' }, 'dep_add', 'dep_add_again')).answer).changed, false, 'an existing dependency is a no-op')
  assert.equal(refused((await run({ kind: 'dep-add', dependency: 'DE-02', dependent: 'DE-01' }, 'dep_add', 'dep_add_cycle')).answer).code, 'dependency_cycle')

  const removed = await run({ kind: 'dep-remove', dependency: 'DE-03', dependent: 'DO-01' }, 'dep_remove', 'dep_remove')
  assert.equal(ran(removed.calls, removed.dir), 'dep remove DE-03 DO-01 --json')
  assert.equal(ok(removed.answer).action, 'dependency_remove')
  assert.equal(
    refused((await run({ kind: 'dep-remove', dependency: 'DE-03', dependent: 'DO-01' }, 'dep_remove', 'dep_remove_missing')).answer).code,
    'dependency_not_found'
  )
})

test('group add passes prefix and description; an existing group is group_exists', async () => {
  const { answer, calls, dir } = await run({ kind: 'group-add', name: 'Development', prefix: 'DE', description: 'Core work' }, 'group_add', 'group_add')
  assert.equal(ran(calls, dir), 'group add Development --prefix DE --description Core work --json')
  assert.equal(ok(answer).group, 'DE')
  const bare = await run({ kind: 'group-add', name: 'Docs', prefix: '', description: '' }, 'group_add', 'group_add_docs')
  assert.equal(ran(bare.calls, bare.dir), 'group add Docs --json', 'empty optional fields are left out')
  assert.equal(refused((await run({ kind: 'group-add', name: 'Development' }, 'group_add', 'group_add_exists')).answer).code, 'group_exists')
})

test('group ready readies the proposed tasks, with or without review; nothing to do is changed: false', async () => {
  const { answer, calls, dir } = await run({ kind: 'group-ready', group: 'DO' }, 'group_ready', 'group_ready')
  assert.equal(ran(calls, dir), 'group ready DO --actor user --json')
  assert.deepEqual([ok(answer).targets.map((t) => t.task), ok(answer).newlyReady], [['DO-01'], ['DO-01']])
  const noReview = await run({ kind: 'group-ready', group: 'DO', noReview: true }, 'group_ready', 'group_ready_no_review')
  assert.equal(ran(noReview.calls, noReview.dir), 'group ready DO --actor user --no-review --json')
  assert.equal(ok((await run({ kind: 'group-ready', group: 'DO' }, 'group_ready', 'group_ready_noop')).answer).changed, false)
  assert.equal(refused((await run({ kind: 'group-ready', group: 'ZZ' }, 'group_ready', 'group_ready_missing')).answer).code, 'group_not_found')
})

test('a locked board is busy', async () => {
  const e = refused((await run({ kind: 'start', id: 'DE-02' }, 'start', 'start_locked')).answer)
  assert.equal(e.code, 'busy')
})

test('a dispatch from before JSON mutation results gets a clear message for every action, and nothing is read', async () => {
  const cases: [TaskAction, string, string][] = [
    [{ kind: 'ready', id: 'DE-01' }, 'ready', 'ready'],
    [{ kind: 'start', id: 'DE-01' }, 'start', 'start'],
    [{ kind: 'finish', id: 'DE-01' }, 'finish', 'finish'],
    [{ kind: 'review', id: 'DE-01' }, 'review', 'review'],
    [{ kind: 'unassign', id: 'DE-01' }, 'unassign', 'unassign'],
    [{ kind: 'create', group: 'DE', title: 'Three' }, 'task_add', 'task_add'],
    [{ kind: 'edit', id: 'DE-01', title: 'X' }, 'task_edit', 'task_edit'],
    [{ kind: 'move', id: 'DE-01', group: 'DO' }, 'task_move', 'task_move'],
    [{ kind: 'delete', id: 'DE-01' }, 'task_delete', 'task_delete'],
    [{ kind: 'dep-add', dependency: 'DE-01', dependent: 'DE-02' }, 'dep_add', 'dep'],
    [{ kind: 'dep-remove', dependency: 'DE-01', dependent: 'DE-02' }, 'dep_remove', 'dep'],
    [{ kind: 'group-add', name: 'Docs' }, 'group_add', 'group_add'],
    [{ kind: 'group-ready', group: 'DE' }, 'group_ready', 'group_ready']
  ]
  for (const [action, key, old] of cases) {
    const box = await sandbox()
    const { dir, worker } = await setup(box)
    await answerWith(dir, key, { code: 1, stdout: '', stderr: OLD_STDERR[old] })
    const e = refused((await worker.request('board.act', { dir, action })) as ActionAnswer)
    assert.equal(e.code, 'json_unsupported', action.kind)
    assert.match(e.message, /Update Dispatch to a build with JSON mutation results \(PabloMoralesEscandon\/Dispatch#10\)/)
    assert.match(e.message, /Nothing was changed\./)
    assert.equal((await box.dispatchCalls()).length, 1, `${action.kind}: no board read after the refusal`)
    await worker.deactivate()
  }
})

test('an action that cannot be a safe command line is refused before dispatch runs', async () => {
  const { box, dir, worker } = await setup()
  const bad: TaskAction[] = [
    { kind: 'start', id: '--actor' },
    { kind: 'create', group: 'DE', title: '   ' },
    { kind: 'edit', id: 'DE-01' },
    { kind: 'dep-add', dependency: 'DE-01', dependent: 'DE-01' },
    { kind: 'group-add', name: '--prefix' },
    { kind: 'frobnicate' } as unknown as TaskAction
  ]
  for (const action of bad) assert.equal(refused((await worker.request('board.act', { dir, action })) as ActionAnswer).code, 'invalid_action', JSON.stringify(action))
  assert.equal(refused((await worker.request('board.act', { dir: 'relative', action: { kind: 'start', id: 'DE-01' } })) as ActionAnswer).code, 'invalid_action')
  assert.deepEqual(await box.dispatchCalls(), [])
  await worker.deactivate()
})

test('task.show reads the task in full; a missing one is task_not_found', async () => {
  const { box, dir, worker } = await setup()
  await answerWith(dir, 'show', { code: 0, stdout: JSON.stringify(SHOW_RICH), stderr: '' })
  const shown = (await worker.request('task.show', { dir, id: 'DE-02' })) as TaskDetailAnswer
  assert.equal(shown.ok, true, JSON.stringify(shown))
  if (!shown.ok) return
  assert.equal(shown.task.id, 'DE-02')
  assert.deepEqual([shown.task.dependsOn, shown.task.dependents, shown.task.commitRefs], [['DE-01'], ['DO-01'], ['3f2c9a1', '9b07e4d']])
  assert.equal(shown.task.workspace?.branch, 'agent/claude/DE-02')
  assert.equal(typeof shown.stamp, 'string')
  assert.deepEqual(await box.dispatchCalls(), [`${dir} | show DE-02 --json`])

  await answerWith(dir, 'show', RECORDED.show_missing)
  const missing = (await worker.request('task.show', { dir, id: 'DE-99' })) as TaskDetailAnswer
  assert.equal(!missing.ok && missing.error.code, 'task_not_found')
  assert.equal(!missing.ok && missing.error.message, 'No task with id DE-99')
  await worker.deactivate()
})
