// `board.open` (ADR 0012): the board a board file names, read with stub `dispatch` and `orca`
// (src/test-stubs.ts). It finds the repo by the path dispatch.json records, says how Boards relates
// to the directory, and never creates, binds or writes anything.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import * as main from './worker.ts'
import type { BoardView } from './protocol.ts'
import { repoRow, sandbox, writeBoard, type Sandbox } from './test-stubs.ts'

const REPO_ID = '88c0852c-e7da-487b-a48d-214731e97176'
const SLUG = 'PabloMoralesEscandon/Dispatch'

async function world(box: Sandbox) {
  const repo = await box.dir('work', 'Dispatch', 'Dispatch')
  await box.orcaAnswers({ repos: [repoRow(REPO_ID, repo, SLUG)] })
  return repo
}

async function boot(box: Sandbox, boards = '') {
  const host = mockHost({ settings: { boards, dispatchPath: box.dispatch, orcaPath: box.orca } })
  const worker = await mountWorker(main, { host })
  return { host, worker }
}

const open = async (worker: { request(name: string, input: unknown): Promise<unknown> }, dir: string) =>
  (await worker.request('board.open', { dir })) as BoardView

test('a board file naming a bound board opens it as the sidebar shows it', async () => {
  const box = await sandbox()
  const repo = await world(box)
  const board = path.join(box.root, 'boards', 'dispatch')
  await writeBoard(board, repo)
  const { host, worker } = await boot(box, `${SLUG} = ${board}`)

  const v = await open(worker, board)
  assert.equal(v.state, 'bound')
  if (v.state !== 'bound') return
  assert.equal(v.source, 'setting')
  assert.deepEqual(v.repo, { id: REPO_ID, name: 'Dispatch', path: repo, slug: SLUG })
  assert.equal(v.board.dir, board)
  assert.equal(v.mismatch, null)
  assert.deepEqual(v.problems, [])
  assert.deepEqual(await box.dispatchCalls(), [`${board} | list all --json`, `${board} | status --json`])
  assert.deepEqual(await box.orcaCalls(), ['repo list --json'], 'no workspace to resolve: the repo comes from the board')
  assert.equal(host.data().settings.boards, `${SLUG} = ${board}`, 'Boards is left as it was')
  await worker.deactivate()
})

test('a board no Boards line binds to its repo still opens, marked as opened from the file', async () => {
  const box = await sandbox()
  const repo = await world(box)
  const bound = path.join(box.root, 'boards', 'bound')
  const other = path.join(box.root, 'boards', 'other')
  await writeBoard(bound, repo)
  await writeBoard(other, repo)

  const unbound = await boot(box, '# no lines\nnot a binding')
  const v = await open(unbound.worker, other)
  assert.equal(v.state === 'bound' && v.source, 'file')
  assert.deepEqual(v.state === 'bound' && v.problems, ['Boards line 2: expected <repo> = <directory>'])
  await unbound.worker.deactivate()

  const elsewhere = await boot(box, `${REPO_ID} = ${bound}`)
  const w = await open(elsewhere.worker, other)
  assert.equal(w.state === 'bound' && w.source, 'file', 'Boards binds the repo to another directory')
  assert.equal(elsewhere.host.data().settings.boards, `${REPO_ID} = ${bound}`)
  await elsewhere.worker.deactivate()
})

test("the repo's parent, Dispatch's layout, opens as found", async () => {
  const box = await sandbox()
  const repo = await world(box)
  const parent = path.dirname(repo)
  await writeBoard(parent, repo)
  const { worker } = await boot(box)
  const v = await open(worker, `${parent}/`)
  assert.equal(v.state === 'bound' && v.source, 'detected')
  assert.equal(v.state === 'bound' && v.board.dir, parent, 'the directory is normalized')
  await worker.deactivate()
})

test('a missing directory, a directory with no board and a relative path are errors that name the directory', async () => {
  const box = await sandbox()
  await world(box)
  const { worker } = await boot(box)
  const missing = path.join(box.root, 'nowhere')
  assert.deepEqual(await open(worker, missing), {
    state: 'error',
    repo: null,
    dir: missing,
    error: { code: 'missing_dir', message: `${missing} does not exist or is not a directory.` }
  })
  assert.ok(!existsSync(missing), 'nothing is created')

  const empty = await box.dir('empty')
  const none = await open(worker, empty)
  assert.equal(none.state === 'error' && none.error.code, 'no_board')
  assert.equal(none.state === 'error' && none.dir, empty)
  assert.ok(!existsSync(path.join(empty, 'dispatch.json')), 'no dispatch init')

  for (const dir of ['boards/dispatch', '', '   ']) {
    const bad = await open(worker, dir)
    assert.equal(bad.state === 'error' && bad.error.code, 'invalid_dir', JSON.stringify(dir))
    assert.equal(bad.state === 'error' && bad.dir, null)
  }
  const notString = (await worker.request('board.open', { dir: 3 } as never)) as BoardView
  assert.equal(notString.state === 'error' && notString.error.code, 'invalid_dir')
  assert.deepEqual(await box.dispatchCalls(), [], 'dispatch never ran')
  await worker.deactivate()
})

test('~ is the home directory', async () => {
  const box = await sandbox()
  await world(box)
  const { worker } = await boot(box)
  const v = await open(worker, '~/dispatch-orca-test-surely-missing-board')
  assert.equal(v.state === 'error' && v.dir, path.join(homedir(), 'dispatch-orca-test-surely-missing-board'))
  await worker.deactivate()
})

test('a board whose repo Orca does not list is an error, not a guess', async () => {
  const box = await sandbox()
  await world(box)
  const elsewhere = await box.dir('work', 'Elsewhere')
  const board = path.join(box.root, 'boards', 'elsewhere')
  await writeBoard(board, elsewhere)
  const { worker } = await boot(box)
  const v = await open(worker, board)
  assert.equal(v.state, 'error')
  if (v.state !== 'error') return
  assert.equal(v.error.code, 'unknown_repo')
  assert.equal(v.dir, board)
  assert.ok(v.error.message.includes(elsewhere))
  await worker.deactivate()
})
