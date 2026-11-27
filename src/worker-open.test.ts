// `board.open`, `board.openEditor` and the `open-board` command (ADR 0012, MV-02, MV-03):
// reading the board a board file names, creating `<dir>/board.dispatch` when missing and opening
// it in Orca's main-area custom editor from the panel or the command palette.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import * as main from './worker.ts'
import { BOARD_EDITOR_ID, LAUNCHER_FILENAME, OPEN_BOARD_COMMAND_ID, parseLauncher } from './launcher.ts'
import type { BoardOpenEditorAnswer, BoardView, WorkspaceContext } from './protocol.ts'
import { orcaAnswerWith, repoRow, sandbox, worktreeRow, writeBoard, type Sandbox } from './test-stubs.ts'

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

function okOrca(result: unknown) {
  return { code: 0, stdout: JSON.stringify({ ok: true, result }), stderr: '' }
}

function failOrca(code: string, message: string) {
  return { code: 1, stdout: JSON.stringify({ ok: false, error: { code, message } }), stderr: '' }
}

const pluginRow = (pluginKey: string, status = 'running', customEditors: { id: string }[] = [{ id: BOARD_EDITOR_ID }]) => ({
  pluginKey,
  status,
  panels: [{ id: 'dispatch-orca' }],
  customEditors
})

const ctx = (displayName: string, branch = displayName): WorkspaceContext => ({
  displayName,
  branch,
  terminals: []
})

const openEditor = async (worker: { request(name: string, input: unknown): Promise<unknown> }, dir: string) =>
  (await worker.request('board.openEditor', { dir })) as BoardOpenEditorAnswer

test('board.openEditor creates board.dispatch when missing, opens it in the editor, and preserves an existing file', async () => {
  const box = await sandbox()
  const repo = await world(box)
  const board = path.join(box.root, 'boards', 'dispatch')
  await writeBoard(board, repo)
  const dispatchBefore = await readFile(path.join(board, 'dispatch.json'), 'utf8')
  await orcaAnswerWith(box, 'plugin_list', okOrca({ plugins: [pluginRow('local.dispatch-orca')] }))
  await orcaAnswerWith(box, 'plugin_open', okOrca({ pluginKey: 'local.dispatch-orca', kind: 'editor', editorId: BOARD_EDITOR_ID }))
  const { worker } = await boot(box, `${SLUG} = ${board}`)

  // First press creates board.dispatch (trailing slash normalized) and opens it.
  const first = await openEditor(worker, `${board}/`)
  const launcherFile = path.join(board, LAUNCHER_FILENAME)
  assert.deepEqual(first, { ok: true, file: launcherFile, created: true })
  const raw = await readFile(launcherFile, 'utf8')
  const parsed = parseLauncher(raw)
  assert.deepEqual(parsed, { ok: true, dir: board, rest: {} })
  assert.equal(await readFile(path.join(board, 'dispatch.json'), 'utf8'), dispatchBefore, 'never touches dispatch.json')
  assert.deepEqual(await box.orcaCalls(), [
    'plugin list --json',
    `plugin open local.dispatch-orca --editor ${launcherFile} --json`
  ])

  // Round-trip: the generated launcher file opens cleanly via board.open.
  assert.equal(parsed.ok, true)
  if (parsed.ok) {
    const opened = await open(worker, parsed.dir)
    assert.equal(opened.state, 'bound')
    if (opened.state === 'bound') assert.equal(opened.board.dir, board)
  }

  // Second press leaves an existing board.dispatch untouched and reuses the cached plugin key.
  const custom = `{\n  "board": "${board}",\n  "note": "keep-me"\n}\n`
  await writeFile(launcherFile, custom)
  const callsBefore = (await box.orcaCalls()).length
  const second = await openEditor(worker, board)
  assert.deepEqual(second, { ok: true, file: launcherFile, created: false })
  assert.equal(await readFile(launcherFile, 'utf8'), custom, 'existing launcher file is not overwritten')
  assert.deepEqual((await box.orcaCalls()).slice(callsBefore), [
    `plugin open local.dispatch-orca --editor ${launcherFile} --json`
  ])
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('board.openEditor refuses missing directories, directories without dispatch.json, invalid paths and directory collisions', async () => {
  const box = await sandbox()
  const repo = await world(box)
  const { worker } = await boot(box)

  const missing = path.join(box.root, 'no-such-board')
  const missRes = await openEditor(worker, missing)
  assert.equal(missRes.ok, false)
  if (!missRes.ok) assert.equal(missRes.error.code, 'missing_dir')
  assert.ok(!existsSync(missing), 'missing directory is never created')

  const empty = await box.dir('empty-dir')
  const noBoard = await openEditor(worker, empty)
  assert.equal(noBoard.ok, false)
  if (!noBoard.ok) assert.equal(noBoard.error.code, 'no_board')
  assert.ok(!existsSync(path.join(empty, LAUNCHER_FILENAME)), 'no launcher file created without dispatch.json')

  for (const bad of ['relative/path', '', '   ']) {
    const res = await openEditor(worker, bad)
    assert.equal(res.ok, false)
    if (!res.ok) assert.equal(res.error.code, 'invalid_dir')
  }
  const missingInput = (await worker.request('board.openEditor', undefined as never)) as BoardOpenEditorAnswer
  assert.equal(missingInput.ok, false)
  if (!missingInput.ok) assert.equal(missingInput.error.code, 'invalid_dir')

  // Existing directory named board.dispatch cannot be opened as a file.
  const collision = path.join(box.root, 'boards', 'collision')
  await writeBoard(collision, repo)
  await mkdir(path.join(collision, LAUNCHER_FILENAME))
  const colRes = await openEditor(worker, collision)
  assert.equal(colRes.ok, false)
  if (!colRes.ok) assert.equal(colRes.error.code, 'launcher_failed')

  assert.deepEqual(await box.orcaCalls(), [], 'orca CLI is never run on invalid board directories')
  await worker.deactivate()
})

test('board.openEditor retries a stale cached plugin key and reports missing editor plugin or orca failures', async () => {
  const box = await sandbox()
  const repo = await world(box)
  const board = path.join(box.root, 'boards', 'dispatch')
  await writeBoard(board, repo)
  const launcherFile = path.join(board, LAUNCHER_FILENAME)
  await orcaAnswerWith(
    box,
    'plugin_list',
    okOrca({
      plugins: [
        pluginRow('PabloMoralesEscandon.dispatch-orca', 'running', []),
        pluginRow('local.dispatch-orca', 'idle', [{ id: BOARD_EDITOR_ID }])
      ]
    })
  )
  await orcaAnswerWith(box, 'plugin_open', okOrca({ pluginKey: 'local.dispatch-orca', kind: 'editor' }))
  const { worker } = await boot(box)

  // Picks local.dispatch-orca (has board editor), skipping the running copy without customEditors.
  const first = await openEditor(worker, board)
  assert.deepEqual(first, { ok: true, file: launcherFile, created: true })
  assert.deepEqual(await box.orcaCalls(), [
    'plugin list --json',
    `plugin open local.dispatch-orca --editor ${launcherFile} --json`
  ])

  // Cached key goes stale -> re-lists and retries with the new key.
  await orcaAnswerWith(
    box,
    'plugin_list',
    okOrca({ plugins: [pluginRow('PabloMoralesEscandon.dispatch-orca', 'running', [{ id: BOARD_EDITOR_ID }])] })
  )
  await orcaAnswerWith(box, 'plugin_open', failOrca('plugin_not_found', 'Plugin local.dispatch-orca not found'))
  const staleRes = await openEditor(worker, board)
  assert.equal(staleRes.ok, false)
  if (!staleRes.ok) {
    assert.equal(staleRes.error.code, 'orca_failed')
    assert.equal(staleRes.error.detail, 'plugin_not_found')
  }
  assert.deepEqual((await box.orcaCalls()).slice(2), [
    `plugin open local.dispatch-orca --editor ${launcherFile} --json`,
    'plugin list --json',
    `plugin open PabloMoralesEscandon.dispatch-orca --editor ${launcherFile} --json`
  ])

  // No plugin with the board editor -> plugin_not_found.
  await orcaAnswerWith(box, 'plugin_list', okOrca({ plugins: [pluginRow('local.dispatch-orca', 'running', [])] }))
  const missingPlugin = await openEditor(worker, board)
  assert.equal(missingPlugin.ok, false)
  if (!missingPlugin.ok) assert.equal(missingPlugin.error.code, 'plugin_not_found')

  // Headless server refusal surfaces clearly.
  await orcaAnswerWith(box, 'plugin_list', okOrca({ plugins: [pluginRow('local.dispatch-orca')] }))
  await orcaAnswerWith(box, 'plugin_open', failOrca('renderer_unavailable', 'Desktop window is not available.'))
  const headless = await openEditor(worker, board)
  assert.equal(headless.ok, false)
  if (!headless.ok) {
    assert.equal(headless.error.code, 'orca_failed')
    assert.equal(headless.error.detail, 'renderer_unavailable')
    assert.match(headless.error.message, /Desktop window/)
  }
  await worker.deactivate()
})

test('palette command open-board creates board.dispatch when missing and opens the focused workspace board', async () => {
  const box = await sandbox()
  const repo = await box.dir('work', 'Dispatch', 'Dispatch')
  const wt = await box.dir('workspaces', 'Dispatch', 'issue-1')
  const board = path.join(box.root, 'boards', 'dispatch')
  await writeBoard(board, repo)
  await box.orcaAnswers({
    repos: [repoRow(REPO_ID, repo, SLUG)],
    worktrees: [worktreeRow(REPO_ID, repo, 'main', 'main', true), worktreeRow(REPO_ID, wt, 'issue-1', 'issue-1')]
  })
  await orcaAnswerWith(box, 'plugin_list', okOrca({ plugins: [pluginRow('local.dispatch-orca')] }))
  await orcaAnswerWith(box, 'plugin_open', okOrca({ pluginKey: 'local.dispatch-orca', kind: 'editor' }))

  const host = mockHost({
    settings: { boards: `${SLUG} = ${board}`, dispatchPath: box.dispatch, orcaPath: box.orca },
    results: { 'workspace.readContext': ctx('issue-1') }
  })
  const worker = await mountWorker(main, { host })

  // Works right after startup from workspace.readContext without an explicit workspace.changed emit.
  const res = await worker.command(OPEN_BOARD_COMMAND_ID)
  assert.equal(res, undefined)
  const launcherFile = path.join(board, LAUNCHER_FILENAME)
  assert.ok(existsSync(launcherFile), 'palette command created board.dispatch')
  assert.deepEqual(parseLauncher(await readFile(launcherFile, 'utf8')), { ok: true, dir: board, rest: {} })
  assert.ok(
    (await box.orcaCalls()).includes(`plugin open local.dispatch-orca --editor ${launcherFile} --json`),
    'opened the launcher file in the board editor'
  )
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()

  // With workspace focus settled (no startup status-bar read in flight), open-board runs zero dispatch reads.
  const settled = await boot(box, `${SLUG} = ${board}`)
  await settled.worker.emit('workspace.changed', { context: ctx('issue-1') })
  const dispatchBefore = (await box.dispatchCalls()).length
  await settled.worker.command(OPEN_BOARD_COMMAND_ID)
  assert.deepEqual(
    (await box.dispatchCalls()).slice(dispatchBefore),
    [],
    'bound board needs no dispatch read before opening the editor'
  )
  assert.deepEqual(settled.worker.refusals, [])
  await settled.worker.deactivate()
})

test('palette command open-board works on auto-detected parent boards and board folder workspaces, and rejects unbound or unfocused workspaces', async () => {
  const box = await sandbox()
  const repoA = await box.dir('work', 'Alpha', 'Alpha')
  const repoB = await box.dir('work', 'Beta', 'Beta')
  const parentBoard = path.dirname(repoA)
  await writeBoard(parentBoard, repoA)
  const folderBoard = path.join(box.root, 'boards', 'standalone')
  await writeBoard(folderBoard, repoA)
  await box.orcaAnswers({
    repos: [repoRow(REPO_ID, repoA, SLUG), repoRow('beta-id', repoB, 'owner/Beta')],
    worktrees: [
      worktreeRow(REPO_ID, repoA, 'alpha-wt', 'alpha-wt', false),
      worktreeRow('beta-id', repoB, 'beta-wt', 'beta-wt', false),
      worktreeRow(REPO_ID, repoA, 'main', 'main', true),
      worktreeRow('beta-id', repoB, 'main', 'main', true)
    ]
  })
  await orcaAnswerWith(box, 'plugin_list', okOrca({ plugins: [pluginRow('local.dispatch-orca')] }))
  await orcaAnswerWith(box, 'plugin_open', okOrca({ pluginKey: 'local.dispatch-orca', kind: 'editor' }))

  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    results: {
      'workspace.list': {
        workspaces: [
          { id: 'folder:standalone', kind: 'folder', name: 'standalone', path: folderBoard, branch: null, hostId: 'local' },
          { id: 'folder:group', kind: 'folder', name: 'group-board', path: folderBoard, branch: null, hostId: null },
          { id: 'folder:remote', kind: 'folder', name: 'remote-board', path: folderBoard, branch: null, hostId: 'ssh:devbox' }
        ],
        truncated: false
      }
    }
  })
  const worker = await mountWorker(main, { host })

  // No workspace focused -> rejects cleanly.
  await worker.emit('workspace.changed', { context: null })
  await assert.rejects(() => worker.command(OPEN_BOARD_COMMAND_ID), /No workspace is focused/)

  // Auto-detected parent board opens and creates its board.dispatch.
  await worker.emit('workspace.changed', { context: ctx('alpha-wt') })
  await worker.command(OPEN_BOARD_COMMAND_ID)
  assert.ok(existsSync(path.join(parentBoard, LAUNCHER_FILENAME)))

  // A parent board belonging to a different repo (repoA, not repoB) is ignored and repoB stays unbound.
  await writeBoard(path.dirname(repoB), repoA)
  await worker.emit('workspace.changed', { context: ctx('beta-wt') })
  await assert.rejects(() => worker.command(OPEN_BOARD_COMMAND_ID), /No Dispatch board is bound for owner\/Beta/)
  assert.ok(!existsSync(path.join(path.dirname(repoB), LAUNCHER_FILENAME)), 'never creates launcher for another repo board')

  // Ambiguous worktree rejects with guidance to open a terminal.
  await worker.emit('workspace.changed', { context: ctx('main') })
  await assert.rejects(() => worker.command(OPEN_BOARD_COMMAND_ID), /matching worktrees/)

  // Folder workspace holding dispatch.json (e.g. opened earlier by Open board) re-opens its board.dispatch.
  await worker.emit('workspace.changed', { context: { displayName: 'standalone', branch: '', terminals: [] } })
  await worker.command(OPEN_BOARD_COMMAND_ID)
  const folderLauncher = path.join(folderBoard, LAUNCHER_FILENAME)
  assert.ok(existsSync(folderLauncher))
  assert.ok((await box.orcaCalls()).includes(`plugin open local.dispatch-orca --editor ${folderLauncher} --json`))

  // Project-group folder workspace with hostId: null still matches locally.
  await worker.emit('workspace.changed', { context: { displayName: 'group-board', branch: '', terminals: [] } })
  await worker.command(OPEN_BOARD_COMMAND_ID)

  // Remote folder workspace is never probed on the local filesystem.
  await worker.emit('workspace.changed', { context: { displayName: 'remote-board', branch: '', terminals: [] } })
  await assert.rejects(() => worker.command(OPEN_BOARD_COMMAND_ID), /not a worktree of a repo Orca knows/)

  // Unknown non-board workspace rejects cleanly.
  await worker.emit('workspace.changed', { context: ctx('somewhere-else') })
  await assert.rejects(() => worker.command(OPEN_BOARD_COMMAND_ID), /not a worktree of a repo Orca knows/)

  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()

  // Boards line pointing to a directory with no dispatch.json yet gives an accurate message.
  const uninitDir = await box.dir('boards', 'not-initialized')
  const boundUninit = await mountWorker(main, {
    host: mockHost({
      settings: { boards: `owner/Beta = ${uninitDir}`, dispatchPath: box.dispatch, orcaPath: box.orca }
    })
  })
  await boundUninit.emit('workspace.changed', { context: ctx('beta-wt') })
  await assert.rejects(
    () => boundUninit.command(OPEN_BOARD_COMMAND_ID),
    new RegExp(`Boards binds owner/Beta to ${uninitDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}, but it has no dispatch\\.json yet`)
  )
  assert.ok(!existsSync(path.join(uninitDir, LAUNCHER_FILENAME)), 'no launcher created when dispatch.json is missing')
  await boundUninit.deactivate()
})
