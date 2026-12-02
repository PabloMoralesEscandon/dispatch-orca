// AG-15: `reviewCallback.get|set|clear` through the worker. The callback lives in plugin storage
// only: these requests never run dispatch or orca, it survives a worker restart and board reads,
// and it goes when its task is deleted (from the panel, or found missing on a board read).
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { existsSync } from 'node:fs'
import { chmod, writeFile } from 'node:fs/promises'
import path from 'node:path'
import * as main from './worker.ts'
import { RECORDED } from './fixtures-actions.ts'
import { REVIEW_ORCA, REVIEW_TERMINAL_HANDLE } from './fixtures-review-callback.ts'
import { LIST_MIXED, STATUS_MIXED } from './fixtures.ts'
import type { ActionAnswer, ReviewCallbackAnswer, ReviewRecipientsAnswer } from './protocol.ts'
import { REVIEW_CALLBACKS_KEY, reviewCallbackKey } from './review-callback.ts'
import { answerWith, sandbox, writeBoard, type Sandbox } from './test-stubs.ts'

const CALLBACK = { to: REVIEW_TERMINAL_HANDLE, label: 'claude in claude-MV-10' }

/** A worker on a fresh board; `dispatchBin` may wrap the sandbox's stub dispatch. */
async function setup(storage: Record<string, unknown> = {}, dispatchBin?: (box: Sandbox) => Promise<string>) {
  const box = await sandbox()
  const repo = await box.dir('work', 'repo')
  const dir = path.join(box.root, 'boards', 'dispatch')
  await writeBoard(dir, repo, { list: LIST_MIXED, status: STATUS_MIXED })
  const dispatchPath = dispatchBin ? await dispatchBin(box) : box.dispatch
  const host = mockHost({ settings: { boards: '', dispatchPath, orcaPath: box.orca }, storage: storage as never })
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

test('a board read never prunes a callback set after its task list was read', async () => {
  const { box, dir, host, worker, ask } = await setup({}, async (box) => {
    // `status` runs after `list all` and before the prune: this dispatch holds it until `gate`.
    const wrapper = path.join(box.root, 'bin', 'dispatch-gated')
    const gate = path.join(box.root, 'gate')
    const waiting = path.join(box.root, 'waiting')
    await writeFile(
      wrapper,
      `#!/bin/sh\nif [ "$1" = status ]; then : > '${waiting}'; while [ ! -f '${gate}' ]; do sleep 0.05; done; fi\nexec '${box.dispatch}' "$@"\n`
    )
    await chmod(wrapper, 0o755)
    return wrapper
  })
  try {
    await answerWith(dir, 'ready', RECORDED.ready)
    const acting = worker.request('board.act', { dir, action: { kind: 'ready', id: 'DE-01' } }) as Promise<ActionAnswer>
    const waiting = path.join(box.root, 'waiting')
    for (let i = 0; i < 400 && !existsSync(waiting); i++) await new Promise((r) => setTimeout(r, 25))
    assert.ok(existsSync(waiting), 'the board read reached status')
    // DE-09 was created after that list ran, and given a callback.
    assert.deepEqual(await ask('reviewCallback.set', { dir, id: 'DE-09', callback: CALLBACK }), { ok: true, callback: CALLBACK })
    await writeFile(path.join(box.root, 'gate'), '')
    const acted = await acting
    assert.ok(acted.ok && acted.board, JSON.stringify(acted))
    assert.deepEqual(stored(host), { [reviewCallbackKey(dir, 'DE-09')]: CALLBACK }, 'kept: the read could not have seen DE-09')
  } finally {
    // Never leave status waiting, or a failed assertion would hold the test process open.
    await writeFile(path.join(box.root, 'gate'), '')
    await worker.deactivate()
  }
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

test('BP-06: recipients lists the live agent terminals with orca terminal list, and changes nothing', async () => {
  const { box, host, worker } = await setup()
  const recorded = (JSON.parse(REVIEW_ORCA.terminal_list.stdout) as { result: { terminals: Record<string, unknown>[] } }).result.terminals
  await box.orcaAnswers({ terminals: [...recorded, { ...recorded[0], handle: 'term_shell', agentIdentity: null }, { ...recorded[0], handle: 'term_closed', connected: false }] })
  const answer = (await worker.request('reviewCallback.recipients', undefined)) as ReviewRecipientsAnswer
  assert.deepEqual(answer, {
    ok: true,
    recipients: [{ to: REVIEW_TERMINAL_HANDLE, agent: 'claude', worktree: 'claude-DE-01', title: 'Review callback storage for AG-15', label: 'claude in claude-DE-01' }],
    complete: true
  })
  assert.deepEqual(await box.orcaCalls(), ['terminal list --json'])
  assert.deepEqual(await box.dispatchCalls(), [], 'never runs dispatch')
  assert.equal(stored(host), undefined, 'stores nothing')
  await worker.deactivate()
})

test('BP-06: recipients says why when orca cannot list the terminals', async () => {
  const box = await sandbox()
  const host = mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: path.join(box.root, 'no-orca') } })
  const worker = await mountWorker(main, { host })
  const answer = (await worker.request('reviewCallback.recipients', undefined)) as ReviewRecipientsAnswer
  assert.equal(answer.ok, false)
  if (!answer.ok) assert.equal(answer.error.code, 'orca_not_found')
  await worker.deactivate()
})
