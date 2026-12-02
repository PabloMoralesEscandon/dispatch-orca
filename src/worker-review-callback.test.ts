// AG-15: `reviewCallback.get|set|clear` through the worker. The callback lives in plugin storage
// only: these requests never run dispatch or orca, it survives a worker restart and board reads,
// and it goes when its task is deleted (from the panel, or found missing on a board read).
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import path from 'node:path'
import * as main from './worker.ts'
import { RECORDED } from './fixtures-actions.ts'
import { REVIEW_TERMINAL_HANDLE } from './fixtures-review-callback.ts'
import { LIST_MIXED, STATUS_MIXED } from './fixtures.ts'
import type { ActionAnswer, ReviewCallbackAnswer } from './protocol.ts'
import { REVIEW_CALLBACKS_KEY, reviewCallbackKey } from './review-callback.ts'
import { answerWith, sandbox, writeBoard } from './test-stubs.ts'

const CALLBACK = { to: REVIEW_TERMINAL_HANDLE, label: 'claude in claude-MV-10' }

async function setup(storage: Record<string, unknown> = {}) {
  const box = await sandbox()
  const repo = await box.dir('work', 'repo')
  const dir = path.join(box.root, 'boards', 'dispatch')
  await writeBoard(dir, repo, { list: LIST_MIXED, status: STATUS_MIXED })
  const host = mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca }, storage: storage as never })
  const worker = await mountWorker(main, { host })
  const ask = async (name: string, input: unknown) => (await worker.request(name, input as never)) as ReviewCallbackAnswer
  return { box, dir, host, worker, ask }
}

const stored = (host: { data(): { storage: Record<string, unknown> } }) => host.data().storage[REVIEW_CALLBACKS_KEY]

test('no callback means the user: get answers null', async () => {
  const { box, dir, worker, ask } = await setup()
  assert.deepEqual(await ask('reviewCallback.get', { dir, id: 'DE-01' }), { ok: true, callback: null })
  assert.deepEqual(await box.dispatchCalls(), [], 'reads no Dispatch state')
  assert.deepEqual(await box.orcaCalls(), [])
  await worker.deactivate()
})

test('set keeps the callback in plugin storage by board and task, get reads it, clear drops it', async () => {
  const { box, dir, host, worker, ask } = await setup()
  const set = await ask('reviewCallback.set', { dir, id: 'DE-01', callback: { ...CALLBACK, label: ` ${CALLBACK.label} ` } })
  assert.deepEqual(set, { ok: true, callback: CALLBACK })
  assert.deepEqual(stored(host), { [reviewCallbackKey(dir, 'DE-01')]: CALLBACK })
  assert.deepEqual(await ask('reviewCallback.get', { dir, id: 'DE-01' }), { ok: true, callback: CALLBACK })
  assert.deepEqual(await ask('reviewCallback.get', { dir, id: 'DE-02' }), { ok: true, callback: null })

  const orchestrator = { to: 'run:run_42', label: 'Orchestrator' }
  assert.deepEqual(await ask('reviewCallback.set', { dir, id: 'DE-01', callback: orchestrator }), { ok: true, callback: orchestrator }, 'set replaces')
  assert.deepEqual(await ask('reviewCallback.clear', { dir, id: 'DE-01' }), { ok: true, callback: null })
  assert.deepEqual(await ask('reviewCallback.get', { dir, id: 'DE-01' }), { ok: true, callback: null })
  assert.deepEqual(stored(host), {})
  assert.deepEqual(await ask('reviewCallback.clear', { dir, id: 'DE-01' }), { ok: true, callback: null }, 'clearing none is fine')

  assert.deepEqual(await box.dispatchCalls(), [], 'never runs dispatch')
  assert.deepEqual(await box.orcaCalls(), [], 'never runs orca')
  await worker.deactivate()
})

test('set refuses an address that is not an Orca recipient, and bad boards or ids', async () => {
  const { box, dir, host, worker, ask } = await setup()
  const refused = async (input: unknown, code: string, message: RegExp) => {
    const a = await ask('reviewCallback.set', input)
    assert.equal(a.ok, false, JSON.stringify(input))
    if (a.ok) return
    assert.equal(a.error.code, code)
    assert.match(a.error.message, message)
  }
  await refused({ dir, id: 'DE-01', callback: { to: 'not a handle', label: 'x' } }, 'invalid_action', /Not an Orca recipient/)
  await refused({ dir, id: 'DE-01', callback: { to: 'term_x; touch /tmp/pwned', label: 'x' } }, 'invalid_action', /Not an Orca recipient/)
  await refused({ dir, id: 'DE-01', callback: { to: '@all', label: 'x' } }, 'invalid_action', /Not an Orca recipient/)
  await refused({ dir, id: 'DE-01', callback: { to: REVIEW_TERMINAL_HANDLE, label: '' } }, 'invalid_action', /label/)
  await refused({ dir, id: 'DE-01' }, 'invalid_action', /needs to and label/)
  await refused({ dir, id: '--force', callback: CALLBACK }, 'invalid_action', /Not a task id/)
  await refused({ dir: 'relative/dir', id: 'DE-01', callback: CALLBACK }, 'invalid_action', /Not a board directory/)
  await refused({ dir: path.join(box.root, 'nowhere'), id: 'DE-01', callback: CALLBACK }, 'missing_dir', /does not exist/)
  await refused({ dir: box.root, id: 'DE-01', callback: CALLBACK }, 'no_board', /no dispatch.json/)
  assert.equal(stored(host), undefined, 'nothing stored')
  const get = await ask('reviewCallback.get', { dir, id: '' })
  assert.equal(get.ok, false)
  await worker.deactivate()
})

test('the callback survives a worker restart and board reads; a task the board no longer has loses it', async () => {
  const first = await setup()
  const other = path.join(first.box.root, 'boards', 'other')
  await writeBoard(other, await first.box.dir('work', 'repo'), { list: LIST_MIXED, status: STATUS_MIXED })
  await first.ask('reviewCallback.set', { dir: first.dir, id: 'DE-01', callback: CALLBACK })
  await first.ask('reviewCallback.set', { dir: other, id: 'DE-09', callback: CALLBACK })
  // DE-09 was deleted with the CLI after its callback was set: the board no longer lists it.
  const storage = { [REVIEW_CALLBACKS_KEY]: { ...(stored(first.host) as object), [reviewCallbackKey(first.dir, 'DE-09')]: CALLBACK } }
  await first.worker.deactivate()

  const { host, worker, ask } = await setup(storage)
  assert.deepEqual(await ask('reviewCallback.get', { dir: first.dir, id: 'DE-01' }), { ok: true, callback: CALLBACK }, 'kept across a restart')

  await answerWith(first.dir, 'ready', RECORDED.ready)
  const acted = (await worker.request('board.act', { dir: first.dir, action: { kind: 'ready', id: 'DE-01' } })) as ActionAnswer
  assert.ok(acted.ok && acted.board, 'the board was read again')
  assert.deepEqual(stored(host), {
    [reviewCallbackKey(first.dir, 'DE-01')]: CALLBACK,
    [reviewCallbackKey(other, 'DE-09')]: CALLBACK
  }, "DE-09 is gone from this board; the other board's callbacks are not touched")
  await worker.deactivate()
})

test('deleting the task from the panel drops its callback', async () => {
  const { dir, host, worker, ask } = await setup()
  await ask('reviewCallback.set', { dir, id: 'DE-03', callback: CALLBACK })
  await ask('reviewCallback.set', { dir, id: 'DE-01', callback: CALLBACK })
  await answerWith(dir, 'task_delete', RECORDED.task_delete)
  const answer = (await worker.request('board.act', { dir, action: { kind: 'delete', id: 'DE-03' } })) as ActionAnswer
  assert.equal(answer.ok, true, JSON.stringify(answer))
  // The stub board still lists DE-03 after the delete: the delete itself dropped the callback.
  assert.deepEqual(stored(host), { [reviewCallbackKey(dir, 'DE-01')]: CALLBACK })
  await worker.deactivate()
})

test('a refused delete keeps the callback', async () => {
  const { dir, host, worker, ask } = await setup()
  await ask('reviewCallback.set', { dir, id: 'DE-01', callback: CALLBACK })
  await answerWith(dir, 'task_delete', RECORDED.task_delete_dependents)
  const answer = (await worker.request('board.act', { dir, action: { kind: 'delete', id: 'DE-01' } })) as ActionAnswer
  assert.equal(answer.ok, false)
  assert.deepEqual(stored(host), { [reviewCallbackKey(dir, 'DE-01')]: CALLBACK })
  await worker.deactivate()
})
