// Runs src/worker.ts's activate(orca) over a mock host, with stub `dispatch` and `orca` binaries
// (src/test-stubs.ts) named in the plugin's settings: no real board or Orca is touched.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { existsSync } from 'node:fs'
import { rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import * as main from './worker.ts'
import { suggestDir } from './worker.ts'
import { LIST_MIXED, LIST_MIXED_OLD, STATUS_DONE, STATUS_MIXED } from './fixtures.ts'
import type { BoardView } from './protocol.ts'
import { clearDispatchMode, dispatchMode, repoRow, sandbox, terminalRow, worktreeRow, writeBoard, type Sandbox } from './test-stubs.ts'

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

test('a bound repo shows its board, read with list all and status --json in the bound directory', async () => {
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
  assert.equal(v.board.total, 0, 'an empty board: the stub\'s list all has no tasks')
  assert.deepEqual(v.board.tasks, [])
  assert.deepEqual(v.board.warnings, [{ code: 'missing_commit', message: 'x', taskId: 'DE-01' }])
  assert.equal(v.mismatch, null)
  assert.deepEqual(v.problems, [])
  assert.deepEqual(await box.dispatchCalls(), [`${board} | list all --json`, `${board} | status --json`])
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
    `${before.dir} | list all --json`,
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
  assert.equal(v.error.command, 'dispatch list all --json')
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

// --- DO-04: the whole board, and noticing changes on disk -------------------------------------

/** A Dispatch board bound by setting, with recorded `list all` and `status` output. */
async function boundBoard(box: Sandbox, recorded: { list?: unknown; status?: unknown } = { list: LIST_MIXED, status: STATUS_MIXED }) {
  const { dispatchRepo } = await world(box)
  const dir = path.join(box.root, 'boards', 'dispatch')
  await writeBoard(dir, dispatchRepo, recorded)
  const booted = await boot(box, `PabloMoralesEscandon/Dispatch = ${dir}`)
  return { ...booted, dir, dispatchRepo }
}

async function bound(worker: Awaited<ReturnType<typeof boot>>['worker'], reuse = false) {
  const v = (await worker.request('board.current', { ...focus('issue-1', 'issue-1'), ...(reuse ? { reuse } : {}) })) as BoardView
  assert.equal(v.state, 'bound', JSON.stringify(v))
  if (v.state !== 'bound') throw new Error('not bound')
  return v
}

/** Waits (polling, at most `ms`) for something only the file watcher can make true. */
async function until(check: () => boolean, ms = 4000): Promise<boolean> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (check()) return true
    await new Promise((r) => setTimeout(r, 25))
  }
  return check()
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** What Dispatch does on save: write dispatch.json.tmp.<pid>, then rename it over dispatch.json. */
async function dispatchSave(dir: string, text: string) {
  const tmp = path.join(dir, 'dispatch.json.tmp.4242')
  await writeFile(tmp, text)
  await rename(tmp, path.join(dir, 'dispatch.json'))
}

const diskPosts = (worker: { posts: readonly { event: string; payload?: unknown }[] }) =>
  worker.posts.filter((p) => (p.payload as { reason?: string } | undefined)?.reason === 'disk')

test('the board holds every task from list all, grouped data and status warnings', async () => {
  const box = await sandbox()
  const { worker, dir } = await boundBoard(box, { list: LIST_MIXED, status: STATUS_DONE })
  const v = await bound(worker)
  assert.equal(v.board.total, 6)
  assert.deepEqual(v.board.counts, { proposed: 2, ready: 0, blocked: 1, doing: 1, review: 1, done: 1, paused: 0 })
  assert.deepEqual(v.board.groups.map((g) => g.id), ['DE', 'DO', 'RE'])
  assert.deepEqual(v.board.tasks.map((t) => `${t.id}:${t.state}`), [
    'DE-01:review', 'DE-02:blocked', 'DE-03:done', 'DE-04:proposed', 'DO-01:doing', 'DO-02:proposed'
  ])
  const de01 = v.board.tasks[0]
  assert.deepEqual(
    { review: de01.requiresReview, commits: de01.commits, started: de01.startedBy, completed: de01.completedBy, issue: de01.issue },
    {
      review: true,
      commits: 2,
      started: 'codex',
      completed: 'codex',
      issue: { repo: 'PabloMoralesEscandon/dispatch-orca', number: 4, url: 'https://github.com/PabloMoralesEscandon/dispatch-orca/issues/4' }
    }
  )
  assert.deepEqual(v.board.tasks[1].blockedBy, ['DE-01'])
  assert.equal(v.board.tasks[2].requiresReview, false)
  assert.equal(v.board.tasks[4].assignedTo, 'claude')
  assert.deepEqual(v.board.warnings, [{ code: 'missing_commits', message: 'RE-01 has no recorded commits', taskId: 'RE-01' }])
  assert.equal(typeof v.board.stamp, 'string')
  assert.deepEqual(await box.dispatchCalls(), [`${dir} | list all --json`, `${dir} | status --json`])
  await worker.deactivate()
})

test('a Dispatch build without issue links gives every task issue null', async () => {
  const box = await sandbox()
  const { worker } = await boundBoard(box, { list: LIST_MIXED_OLD, status: STATUS_MIXED })
  const v = await bound(worker)
  assert.equal(v.board.tasks.length, 6)
  assert.deepEqual(v.board.tasks.map((t) => t.issue), [null, null, null, null, null, null])
  await worker.deactivate()
})

test('a failing list all or a busy board is an error naming the command', async () => {
  const box = await sandbox()
  const { worker, dir } = await boundBoard(box)
  await dispatchMode(box, 'fail-list')
  const failed = (await worker.request('board.current', focus('issue-1', 'issue-1'))) as BoardView
  assert.equal(failed.state === 'error' && failed.error.command, 'dispatch list all --json')
  assert.equal(failed.state === 'error' && failed.dir, dir)
  await clearDispatchMode(box, 'fail-list')
  await dispatchMode(box, 'busy')
  const busy = (await worker.request('board.current', focus('issue-1', 'issue-1'))) as BoardView
  assert.equal(busy.state === 'error' && busy.error.code, 'busy')
  await worker.deactivate()
})

test('reuse re-reads the board without finding the repo again; a plain request finds it again', async () => {
  const box = await sandbox()
  const { worker } = await boundBoard(box)
  await bound(worker)
  assert.deepEqual(await box.orcaCalls(), ['worktree list --json', 'repo list --json'])
  await bound(worker, true)
  assert.deepEqual(await box.orcaCalls(), ['worktree list --json', 'repo list --json'], 'no orca call: repo list is cached')
  await bound(worker)
  assert.deepEqual(await box.orcaCalls(), ['worktree list --json', 'repo list --json', 'worktree list --json'])
  // A context it never resolved falls back to resolving, reuse or not.
  const other = (await worker.request('board.current', { ...focus('main', 'main', ['term_d']), reuse: true })) as BoardView
  assert.equal(other.state, 'bound')
  assert.equal((await box.orcaCalls()).filter((c) => c === 'worktree list --json').length, 3)
  await worker.deactivate()
})

test('a Dispatch save of dispatch.json tells the panels which board changed', async () => {
  const box = await sandbox()
  const { worker, dir, dispatchRepo } = await boundBoard(box)
  await bound(worker)
  // Commands that only read (the board's own reads included) touch dispatch.json.lock, never the board.
  await writeFile(path.join(dir, 'dispatch.json.lock'), '')
  await rm(path.join(dir, 'dispatch.json.lock'))
  await bound(worker, true)
  await pause(400)
  assert.deepEqual(diskPosts(worker), [], 'reads and lock churn are not changes')

  await dispatchSave(dir, `${dispatchRepo}\n`)
  assert.ok(await until(() => diskPosts(worker).length > 0), 'the save was noticed')
  await pause(300)
  const posts = diskPosts(worker)
  assert.equal(posts.length, 1, 'one post per save')
  const payload = posts[0].payload as { reason: string; dir: string; stamp?: string | null }
  assert.deepEqual([payload.reason, payload.dir], ['disk', dir])
  assert.equal(payload.stamp, (await worker.request('board.watch', { dir })).stamp, 'the post carries the new stamp')
  await worker.deactivate()
})

test('board.watch answers the stamp the board was read with until dispatch.json changes', async () => {
  const box = await sandbox()
  const { worker, dir, dispatchRepo } = await boundBoard(box)
  const v = await bound(worker)
  assert.deepEqual(await worker.request('board.watch', { dir }), { stamp: v.board.stamp })
  await dispatchSave(dir, `${dispatchRepo}\n\n`)
  const after = (await worker.request('board.watch', { dir })) as { stamp: string | null }
  assert.notEqual(after.stamp, v.board.stamp)
  assert.deepEqual(await worker.request('board.watch', { dir: 'relative/dir' }), { stamp: null })
  assert.deepEqual(await worker.request('board.watch', { dir: path.join(box.root, 'gone') }), { stamp: null })
  await worker.deactivate()
})

test('board.watch re-arms a watch a restarted worker lost', async () => {
  const box = await sandbox()
  const { worker, dir, dispatchRepo } = await boundBoard(box)
  await bound(worker)
  await worker.deactivate()
  // A new worker has no watch until the panel's timer calls board.watch.
  const again = await mountWorker(main, { host: mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca } }) })
  await again.request('board.watch', { dir })
  await dispatchSave(dir, `${dispatchRepo} `)
  assert.ok(await until(() => diskPosts(again).length > 0))
  await again.deactivate()
  const posted = diskPosts(again).length
  await dispatchSave(dir, `${dispatchRepo}  `)
  await pause(400)
  assert.equal(diskPosts(again).length, posted, 'deactivate stops watching')
})
