// Runs src/worker.ts's activate(orca) over a mock host, with stub `dispatch` and `orca` binaries
// (src/test-stubs.ts) named in the plugin's settings: no real board or Orca is touched.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import * as main from './worker.ts'
import { suggestDir } from './worker.ts'
import type { BoardView } from './protocol.ts'
import { repoRow, sandbox, terminalRow, worktreeRow, type Sandbox } from './test-stubs.ts'

const DISPATCH_ID = '88c0852c-e7da-487b-a48d-214731e97176'
const HERALD_ID = '416c221c-9ef7-4ab4-8c89-aeb11f90ae4f'

/** Two repos, each with a main worktree on `main` and Dispatch with one feature worktree. */
async function world(box: Sandbox) {
  const dispatchRepo = await box.dir('orca', 'Dispatch')
  const dispatchWt = await box.dir('orca', 'workspaces', 'Dispatch', 'issue-1')
  const heraldRepo = await box.dir('orca', 'herald', 'herald') // Dispatch's layout: work dir / repo
  await box.orcaAnswers({
    repos: [repoRow(DISPATCH_ID, dispatchRepo, 'PabloMoralesEscandon/Dispatch'), repoRow(HERALD_ID, heraldRepo, null)],
    worktrees: [
      worktreeRow(DISPATCH_ID, dispatchRepo, 'main', 'main', true),
      worktreeRow(DISPATCH_ID, dispatchWt, 'issue-1', 'issue-1'),
      worktreeRow(HERALD_ID, heraldRepo, 'main', 'main', true)
    ],
    terminals: [terminalRow('term_h', HERALD_ID, heraldRepo), terminalRow('term_d', DISPATCH_ID, dispatchRepo)]
  })
  return { dispatchRepo, dispatchWt, heraldRepo }
}

async function boot(box: Sandbox, boards = '') {
  const host = mockHost({ settings: { boards, dispatchPath: box.dispatch, orcaPath: box.orca } })
  const worker = await mountWorker(main, { host })
  return { host, worker }
}

const focus = (displayName: string, branch: string, terminals: string[] = []) => ({
  context: { displayName, branch, terminals: terminals.map((id) => ({ id })) }
})

async function initBoard(box: Sandbox, dir: string, repo: string) {
  // What `dispatch init <repo>` leaves behind in the stub: dispatch.json naming the repo.
  await box.dir(path.relative(box.root, dir))
  await writeFile(path.join(dir, 'dispatch.json'), repo)
}

test('no focused workspace', async () => {
  const box = await sandbox()
  const { worker } = await boot(box)
  assert.deepEqual(await worker.request('board.current', { context: null }), { state: 'no-workspace' })
  assert.deepEqual(await box.orcaCalls(), [])
  await worker.deactivate()
})

test('a bound repo shows its board, read with dispatch status --json in the bound directory', async () => {
  const box = await sandbox()
  const { dispatchRepo, dispatchWt } = await world(box)
  const board = path.join(box.root, 'boards', 'dispatch')
  await initBoard(box, board, dispatchRepo)
  const { worker } = await boot(box, `# boards\nPabloMoralesEscandon/Dispatch = ${board}`)

  const v = (await worker.request('board.current', focus('issue-1', 'issue-1'))) as BoardView
  assert.equal(v.state, 'bound')
  if (v.state !== 'bound') return
  assert.equal(v.source, 'setting')
  assert.deepEqual(v.repo, { id: DISPATCH_ID, name: 'Dispatch', path: dispatchRepo, slug: 'PabloMoralesEscandon/Dispatch' })
  assert.equal(v.board.dir, board)
  assert.equal(v.board.repoPath, dispatchRepo)
  assert.equal(v.board.total, 4)
  assert.equal(v.board.counts.doing, 1)
  assert.equal(v.board.warnings, 1)
  assert.equal(v.mismatch, null)
  assert.deepEqual(v.problems, [])
  assert.deepEqual(await box.dispatchCalls(), [`${board} | status --json`])
  assert.deepEqual(await box.orcaCalls(), ['worktree list --json', 'repo list --json'])
  assert.ok(dispatchWt)
  await worker.deactivate()
})

test('switching workspaces between two repos switches the board', async () => {
  const box = await sandbox()
  const { dispatchRepo, heraldRepo } = await world(box)
  const dBoard = path.join(box.root, 'boards', 'dispatch')
  const hBoard = path.join(box.root, 'boards', 'herald')
  await initBoard(box, dBoard, dispatchRepo)
  await initBoard(box, hBoard, heraldRepo)
  const { worker } = await boot(box, `${DISPATCH_ID} = ${dBoard}\n${HERALD_ID} = ${hBoard}`)

  // Both main worktrees are "main" on "main": a terminal tells them apart.
  const herald = (await worker.request('board.current', focus('main', 'main', ['term_h']))) as BoardView
  const dispatch = (await worker.request('board.current', focus('main', 'main', ['term_d']))) as BoardView
  assert.equal(herald.state === 'bound' && herald.board.dir, hBoard)
  assert.equal(dispatch.state === 'bound' && dispatch.board.dir, dBoard)
  await worker.deactivate()
})

test('an ambiguous workspace with no terminal asks for one instead of guessing', async () => {
  const box = await sandbox()
  const { dispatchRepo, heraldRepo } = await world(box)
  const { worker } = await boot(box)
  assert.deepEqual(await worker.request('board.current', focus('main', 'main')), {
    state: 'no-repo',
    workspace: 'main',
    reason: 'ambiguous',
    candidates: [dispatchRepo, heraldRepo]
  })
  assert.deepEqual(await worker.request('board.current', focus('scratch', '')), {
    state: 'no-repo',
    workspace: 'scratch',
    reason: 'unknown',
    candidates: []
  })
  await worker.deactivate()
})

test('an unbound repo suggests a directory; Create board inits it and binds it in Boards', async () => {
  const box = await sandbox()
  const { dispatchRepo } = await world(box)
  const { host, worker } = await boot(box, '# keep me')

  const before = (await worker.request('board.current', focus('issue-1', 'issue-1'))) as BoardView
  assert.equal(before.state, 'unbound')
  if (before.state !== 'unbound') return
  assert.equal(before.dir, path.join(path.dirname(dispatchRepo), 'Dispatch-board'))
  assert.equal(before.fromSetting, false)
  assert.deepEqual(await box.dispatchCalls(), [], 'nothing to read yet')

  const created = (await worker.request('board.create', { repoId: DISPATCH_ID, dir: before.dir })) as BoardView
  assert.equal(created.state, 'bound')
  assert.equal(created.state === 'bound' && created.board.repoPath, dispatchRepo)
  assert.ok(existsSync(path.join(before.dir, 'dispatch.json')))
  assert.deepEqual(await box.dispatchCalls(), [
    `${before.dir} | init ${dispatchRepo}`,
    `${before.dir} | status --json`,
    `${before.dir} | status --json`
  ])
  assert.equal(host.data().settings.boards, `# keep me\nPabloMoralesEscandon/Dispatch = ${before.dir}`)

  const after = (await worker.request('board.current', focus('issue-1', 'issue-1'))) as BoardView
  assert.equal(after.state === 'bound' && after.source, 'setting')
  await worker.deactivate()
})

test('a repo without a remote is bound by its Orca id', async () => {
  const box = await sandbox()
  const { heraldRepo } = await world(box)
  const { host, worker } = await boot(box)
  const dir = path.join(box.root, 'boards', 'h')
  const created = (await worker.request('board.create', { repoId: HERALD_ID, dir })) as BoardView
  assert.equal(created.state === 'bound' && created.board.repoPath, heraldRepo)
  assert.equal(host.data().settings.boards, `${HERALD_ID} = ${dir}`)
  await worker.deactivate()
})

test('a board in the parent directory (Dispatch layout) is found without a setting', async () => {
  const box = await sandbox()
  const { heraldRepo } = await world(box)
  const work = path.dirname(heraldRepo)
  assert.equal(suggestDir(heraldRepo), work)
  await initBoard(box, work, heraldRepo)
  const { worker } = await boot(box)
  const v = (await worker.request('board.current', focus('main', 'main', ['term_h']))) as BoardView
  assert.equal(v.state === 'bound' && v.source, 'detected')
  assert.equal(v.state === 'bound' && v.board.dir, work)
  await worker.deactivate()
})

test('a parent board for another repo is not taken as this repo\'s', async () => {
  const box = await sandbox()
  const { heraldRepo, dispatchRepo } = await world(box)
  await initBoard(box, path.dirname(heraldRepo), dispatchRepo)
  const { worker } = await boot(box)
  const v = (await worker.request('board.current', focus('main', 'main', ['term_h']))) as BoardView
  assert.equal(v.state, 'unbound')
  await worker.deactivate()
})

test('a bound directory with no dispatch.json yet offers Create board there', async () => {
  const box = await sandbox()
  await world(box)
  const dir = path.join(box.root, 'later')
  const { worker } = await boot(box, `PabloMoralesEscandon/Dispatch = ${dir}\nbroken line`)
  const v = (await worker.request('board.current', focus('issue-1', 'issue-1'))) as BoardView
  assert.deepEqual(v.state === 'unbound' && [v.dir, v.fromSetting, v.problems], [
    dir,
    true,
    ['Boards line 2: expected <repo> = <directory>']
  ])
  await worker.deactivate()
})

test('a bound board that records another repo is shown with a warning', async () => {
  const box = await sandbox()
  const { dispatchRepo, heraldRepo } = await world(box)
  const board = path.join(box.root, 'b')
  await initBoard(box, board, heraldRepo)
  const { worker } = await boot(box, `PabloMoralesEscandon/Dispatch = ${board}`)
  const v = (await worker.request('board.current', focus('issue-1', 'issue-1'))) as BoardView
  assert.equal(v.state === 'bound' && v.mismatch, `This board records ${heraldRepo}, not ${dispatchRepo}.`)
  await worker.deactivate()
})

test('Create board refuses the repo itself and a directory holding another repo\'s board', async () => {
  const box = await sandbox()
  const { dispatchRepo, heraldRepo } = await world(box)
  const { host, worker } = await boot(box)

  const inside = (await worker.request('board.create', { repoId: DISPATCH_ID, dir: path.join(dispatchRepo, 'board') })) as BoardView
  assert.equal(inside.state === 'error' && inside.error.code, 'inside_repo')
  const relative = (await worker.request('board.create', { repoId: DISPATCH_ID, dir: 'boards/x' })) as BoardView
  assert.equal(relative.state === 'error' && relative.error.code, 'invalid_dir')

  const taken = path.join(box.root, 'taken')
  await initBoard(box, taken, heraldRepo)
  const mismatch = (await worker.request('board.create', { repoId: DISPATCH_ID, dir: taken })) as BoardView
  assert.equal(mismatch.state === 'error' && mismatch.error.code, 'board_mismatch')
  assert.equal(host.data().settings.boards, '', 'nothing was bound')
  assert.equal(existsSync(path.join(dispatchRepo, 'board')), false)
  await worker.deactivate()
})

test('a missing dispatch binary is an error the panel can explain', async () => {
  const box = await sandbox()
  const { dispatchRepo } = await world(box)
  const board = path.join(box.root, 'boards', 'd')
  await initBoard(box, board, dispatchRepo)
  const host = mockHost({
    settings: { boards: `${DISPATCH_ID} = ${board}`, dispatchPath: path.join(box.root, 'no', 'dispatch'), orcaPath: box.orca }
  })
  const worker = await mountWorker(main, { host })
  const v = (await worker.request('board.current', focus('issue-1', 'issue-1'))) as BoardView
  assert.equal(v.state, 'error')
  if (v.state !== 'error') return
  assert.equal(v.error.code, 'not_installed')
  assert.equal(v.error.command, 'dispatch status --json')
  assert.equal(v.dir, board)
  assert.equal(v.repo?.id, DISPATCH_ID)
  await worker.deactivate()
})

test('a missing orca CLI is an error too', async () => {
  const box = await sandbox()
  const host = mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: path.join(box.root, 'no-orca') } })
  const worker = await mountWorker(main, { host })
  const v = (await worker.request('board.current', focus('issue-1', 'issue-1'))) as BoardView
  assert.equal(v.state === 'error' && v.error.code, 'orca_not_found')
  await worker.deactivate()
})

test('binding a board (a settings change) tells open panels to ask again', async () => {
  const box = await sandbox()
  await world(box)
  const { worker } = await boot(box)
  await worker.request('board.create', { repoId: HERALD_ID, dir: path.join(box.root, 'boards', 'h') })
  assert.deepEqual(worker.posts, [{ event: 'board.changed', payload: { reason: 'settings' } }])
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})
