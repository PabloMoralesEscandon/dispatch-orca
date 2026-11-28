// `board.open`, `board.openEditor` and the `open-board` command (ADR 0012, MV-02, MV-03, MV-07):
// reading the board a board file names, writing `board.dispatch` into the focused workspace when
// missing (kept out of Git through info/exclude) and opening it in Orca's main-area custom editor
// from the panel or the command palette.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import * as main from './worker.ts'
import { BOARD_EDITOR_ID, LAUNCHER_FILENAME, OPEN_BOARD_COMMAND_ID, parseLauncher } from './launcher.ts'
import type { BoardOpenEditorAnswer, BoardView, WorkspaceContext } from './protocol.ts'
import { runProcess } from './run.ts'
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

const openEditor = async (
  worker: { request(name: string, input: unknown): Promise<unknown> },
  dir: string,
  context: WorkspaceContext | null = ctx('issue-1')
) => (await worker.request('board.openEditor', { dir, context })) as BoardOpenEditorAnswer

const git = async (cwd: string, ...args: string[]) => {
  const run = await runProcess('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd, timeoutMs: 15_000 })
  assert.equal(run.kind === 'exit' && run.code, 0, `git ${args.join(' ')} in ${cwd}`)
  return run.kind === 'exit' ? run.stdout.trim() : ''
}

/**
 * A real Git repo with one commit and a linked worktree `issue-1` (whose `.git` is a file), as
 * Orca lists them, and a board for the repo outside it.
 */
async function gitWorld(box: Sandbox) {
  const repo = await box.dir('work', 'Dispatch', 'Dispatch')
  await git(repo, 'init', '-q')
  await writeFile(path.join(repo, 'README.md'), 'repo\n')
  await git(repo, 'add', 'README.md')
  await git(repo, 'commit', '-q', '-m', 'init')
  await box.dir('workspaces', 'Dispatch')
  const wt = path.join(box.root, 'workspaces', 'Dispatch', 'issue-1')
  await git(repo, 'worktree', 'add', '-q', '-b', 'issue-1', wt)
  const board = path.join(box.root, 'boards', 'dispatch')
  await writeBoard(board, repo)
  await box.orcaAnswers({
    repos: [repoRow(REPO_ID, repo, SLUG)],
    worktrees: [worktreeRow(REPO_ID, repo, 'main', 'main', true), worktreeRow(REPO_ID, wt, 'issue-1', 'issue-1')]
  })
  await orcaAnswerWith(box, 'plugin_list', okOrca({ plugins: [pluginRow('local.dispatch-orca')] }))
  await orcaAnswerWith(box, 'plugin_open', okOrca({ pluginKey: 'local.dispatch-orca', kind: 'editor', editorId: BOARD_EDITOR_ID }))
  const exclude = path.join(repo, '.git', 'info', 'exclude')
  return { repo, wt, board, exclude }
}

const excludeLines = async (file: string) => {
  try {
    return (await readFile(file, 'utf8')).split('\n').filter((l) => l !== '' && !l.startsWith('#'))
  } catch {
    return []
  }
}

test('board.openEditor writes board.dispatch into the focused worktree, excludes it in the common git dir, and opens it there', async () => {
  const box = await sandbox()
  const { repo, wt, board, exclude } = await gitWorld(box)
  const dispatchBefore = await readFile(path.join(board, 'dispatch.json'), 'utf8')
  const { worker } = await boot(box, `${SLUG} = ${board}`)

  // First press writes board.dispatch at the worktree root (trailing slash normalized) and opens it.
  const first = await openEditor(worker, `${board}/`)
  const launcherFile = path.join(wt, LAUNCHER_FILENAME)
  assert.deepEqual(first, { ok: true, file: launcherFile, created: true })
  const parsed = parseLauncher(await readFile(launcherFile, 'utf8'))
  assert.deepEqual(parsed, { ok: true, dir: board, rest: {} })
  assert.ok(!existsSync(path.join(board, LAUNCHER_FILENAME)), 'nothing is written in the board directory')
  assert.equal(await readFile(path.join(board, 'dispatch.json'), 'utf8'), dispatchBefore, 'never touches dispatch.json')
  assert.deepEqual(await box.orcaCalls(), [
    'worktree list --json',
    'plugin list --json',
    `plugin open local.dispatch-orca --editor ${launcherFile} --json`
  ])

  // Excluded once in the repo's common git dir, so every worktree ignores it; .gitignore untouched.
  assert.deepEqual(await excludeLines(exclude), [LAUNCHER_FILENAME])
  assert.ok(!existsSync(path.join(repo, '.gitignore')) && !existsSync(path.join(wt, '.gitignore')), 'never writes .gitignore')
  assert.equal(await git(wt, 'status', '--porcelain'), '', 'the worktree stays clean')
  await writeFile(path.join(repo, LAUNCHER_FILENAME), '{}\n')
  assert.equal(await git(repo, 'status', '--porcelain'), '', 'the main worktree ignores it too')

  // Round-trip: the generated board file opens cleanly via board.open.
  if (parsed.ok) {
    const opened = await open(worker, parsed.dir)
    assert.equal(opened.state === 'bound' && opened.board.dir, board)
  }

  // Second press keeps an existing board.dispatch as it is, still opens it, and adds no second exclude line.
  const custom = `{\n  "board": "${board}",\n  "note": "keep-me"\n}\n`
  await writeFile(launcherFile, custom)
  const callsBefore = (await box.orcaCalls()).length
  const second = await openEditor(worker, board)
  assert.deepEqual(second, { ok: true, file: launcherFile, created: false })
  assert.equal(await readFile(launcherFile, 'utf8'), custom, 'existing board file is not overwritten')
  assert.deepEqual(await excludeLines(exclude), [LAUNCHER_FILENAME], 'already excluded: not added again')
  assert.deepEqual((await box.orcaCalls()).slice(callsBefore), [
    'worktree list --json',
    `plugin open local.dispatch-orca --editor ${launcherFile} --json`
  ])
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('board.openEditor skips the exclude when Git already ignores board.dispatch, and keeps an exclude file without a trailing newline intact', async () => {
  const box = await sandbox()
  const { repo, wt, board, exclude } = await gitWorld(box)
  const { worker } = await boot(box)

  // Ignored by a .gitignore the repo already has: info/exclude is left alone.
  await writeFile(path.join(wt, '.gitignore'), '*.dispatch\n')
  const before = await readFile(exclude, 'utf8')
  const ignored = await openEditor(worker, board)
  assert.deepEqual(ignored, { ok: true, file: path.join(wt, LAUNCHER_FILENAME), created: true })
  assert.equal(await readFile(exclude, 'utf8'), before, 'already ignored: exclude untouched')
  assert.equal(await readFile(path.join(wt, '.gitignore'), 'utf8'), '*.dispatch\n', '.gitignore untouched')

  // Already listed (anchored) in info/exclude: not added again.
  await rm(path.join(wt, '.gitignore'))
  await rm(path.join(wt, LAUNCHER_FILENAME))
  await writeFile(exclude, `${before}/${LAUNCHER_FILENAME}`)
  await openEditor(worker, board)
  assert.equal(await readFile(exclude, 'utf8'), `${before}/${LAUNCHER_FILENAME}`)

  // A last line with no newline gets one before the new entry.
  await rm(path.join(wt, LAUNCHER_FILENAME))
  await writeFile(exclude, 'build')
  await openEditor(worker, board)
  assert.equal(await readFile(exclude, 'utf8'), `build\n${LAUNCHER_FILENAME}\n`)
  assert.equal(await git(repo, 'status', '--porcelain'), '')
  await worker.deactivate()
})

test('board.openEditor writes into a folder workspace, excluding it only when the folder is in a Git repo', async () => {
  const box = await sandbox()
  const repo = await world(box)
  const board = path.join(box.root, 'boards', 'dispatch')
  await writeBoard(board, repo)
  const plain = await box.dir('folders', 'notes')
  const gitFolder = await box.dir('folders', 'site')
  await git(gitFolder, 'init', '-q')
  await orcaAnswerWith(box, 'plugin_list', okOrca({ plugins: [pluginRow('local.dispatch-orca')] }))
  await orcaAnswerWith(box, 'plugin_open', okOrca({ pluginKey: 'local.dispatch-orca', kind: 'editor' }))
  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    results: {
      'workspace.list': {
        workspaces: [
          { id: 'folder:notes', kind: 'folder', name: 'notes', path: plain, branch: null, hostId: 'local' },
          { id: 'folder:site', kind: 'folder', name: 'site', path: gitFolder, branch: null, hostId: null }
        ],
        truncated: false
      }
    }
  })
  const worker = await mountWorker(main, { host })

  const notes = await openEditor(worker, board, { displayName: 'notes', branch: '', terminals: [] })
  assert.deepEqual(notes, { ok: true, file: path.join(plain, LAUNCHER_FILENAME), created: true })
  assert.deepEqual(parseLauncher(await readFile(path.join(plain, LAUNCHER_FILENAME), 'utf8')), { ok: true, dir: board, rest: {} })
  assert.ok(!existsSync(path.join(plain, '.git')), 'a plain folder gets no git dir')

  const site = await openEditor(worker, board, { displayName: 'site', branch: '', terminals: [] })
  assert.deepEqual(site, { ok: true, file: path.join(gitFolder, LAUNCHER_FILENAME), created: true })
  assert.deepEqual(await excludeLines(path.join(gitFolder, '.git', 'info', 'exclude')), [LAUNCHER_FILENAME])
  assert.equal(await git(gitFolder, 'status', '--porcelain'), '')
  assert.ok(!existsSync(path.join(board, LAUNCHER_FILENAME)))
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('board.openEditor says so, creating nothing, when no workspace is focused or it is not local', async () => {
  const box = await sandbox()
  const { repo, wt, board } = await gitWorld(box)
  const remoteWt = path.join(box.root, 'remote', 'issue-2')
  await box.orcaAnswers({
    repos: [repoRow(REPO_ID, repo, SLUG)],
    worktrees: [
      worktreeRow(REPO_ID, wt, 'issue-1', 'issue-1'),
      { ...worktreeRow(REPO_ID, remoteWt, 'issue-2', 'issue-2'), hostId: 'ssh:devbox' },
      worktreeRow(REPO_ID, path.join(box.root, 'gone', 'issue-3'), 'issue-3', 'issue-3')
    ]
  })
  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    results: {
      'workspace.readContext': null,
      'workspace.list': {
        workspaces: [{ id: 'folder:remote', kind: 'folder', name: 'remote-folder', path: box.root, branch: null, hostId: 'ssh:devbox' }],
        truncated: false
      }
    }
  })
  const worker = await mountWorker(main, { host })
  const code = (a: BoardOpenEditorAnswer) => (a.ok ? 'ok' : a.error.code)

  // A bad board directory is reported first, whatever the focus.
  const missingBoard = await openEditor(worker, path.join(box.root, 'nowhere'), null)
  assert.equal(code(missingBoard), 'missing_dir')

  const none = await openEditor(worker, board, null)
  assert.equal(code(none), 'no_workspace')
  assert.match(!none.ok ? none.error.message : '', /No workspace is focused/)
  assert.equal(code(await openEditor(worker, board, ctx('issue-2'))), 'not_local', 'remote worktree')
  assert.equal(code(await openEditor(worker, board, ctx('issue-3'))), 'not_local', 'worktree missing on this machine')
  assert.equal(code(await openEditor(worker, board, { displayName: 'remote-folder', branch: '', terminals: [] })), 'not_local')
  assert.equal(code(await openEditor(worker, board, ctx('elsewhere'))), 'no_workspace', 'unknown workspace')
  assert.ok(!existsSync(path.join(wt, LAUNCHER_FILENAME)) && !existsSync(path.join(board, LAUNCHER_FILENAME)))
  assert.ok(
    !(await box.orcaCalls()).some((c) => c.startsWith('plugin ')),
    'never asks Orca to open a file, so it never adds a folder project'
  )
  await worker.deactivate()
})

test('board.openEditor refuses missing directories, directories without dispatch.json, invalid paths and directory collisions', async () => {
  const box = await sandbox()
  const { repo, wt } = await gitWorld(box)
  const { worker } = await boot(box)

  const missing = path.join(box.root, 'no-such-board')
  const missRes = await openEditor(worker, missing)
  assert.equal(!missRes.ok && missRes.error.code, 'missing_dir')
  assert.ok(!existsSync(missing), 'missing directory is never created')

  const empty = await box.dir('empty-dir')
  const noBoard = await openEditor(worker, empty)
  assert.equal(!noBoard.ok && noBoard.error.code, 'no_board')
  assert.ok(!existsSync(path.join(wt, LAUNCHER_FILENAME)), 'no board file without dispatch.json')

  for (const bad of ['relative/path', '', '   ']) {
    const res = await openEditor(worker, bad)
    assert.equal(!res.ok && res.error.code, 'invalid_dir')
  }
  const missingInput = (await worker.request('board.openEditor', undefined as never)) as BoardOpenEditorAnswer
  assert.equal(!missingInput.ok && missingInput.error.code, 'invalid_dir')

  // An existing directory named board.dispatch in the workspace cannot be opened as a file.
  const collision = path.join(box.root, 'boards', 'collision')
  await writeBoard(collision, repo)
  await mkdir(path.join(wt, LAUNCHER_FILENAME))
  const colRes = await openEditor(worker, collision)
  assert.equal(!colRes.ok && colRes.error.code, 'launcher_failed')

  // Only the collision got as far as finding the workspace; a bad board directory runs no orca at all.
  assert.deepEqual(await box.orcaCalls(), ['worktree list --json'], 'orca never opens anything for a refused board')
  await worker.deactivate()
})

test('board.openEditor retries a stale cached plugin key and reports missing editor plugin or orca failures', async () => {
  const box = await sandbox()
  const { wt, board } = await gitWorld(box)
  const launcherFile = path.join(wt, LAUNCHER_FILENAME)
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
  const pluginCalls = async () => (await box.orcaCalls()).filter((c) => c.startsWith('plugin '))

  // Picks local.dispatch-orca (has board editor), skipping the running copy without customEditors.
  const first = await openEditor(worker, board)
  assert.deepEqual(first, { ok: true, file: launcherFile, created: true })
  assert.deepEqual(await pluginCalls(), ['plugin list --json', `plugin open local.dispatch-orca --editor ${launcherFile} --json`])

  // Cached key goes stale -> re-lists and retries with the new key.
  await orcaAnswerWith(
    box,
    'plugin_list',
    okOrca({ plugins: [pluginRow('PabloMoralesEscandon.dispatch-orca', 'running', [{ id: BOARD_EDITOR_ID }])] })
  )
  await orcaAnswerWith(box, 'plugin_open', failOrca('plugin_not_found', 'Plugin local.dispatch-orca not found'))
  const staleRes = await openEditor(worker, board)
  assert.equal(!staleRes.ok && staleRes.error.code, 'orca_failed')
  assert.equal(!staleRes.ok && staleRes.error.detail, 'plugin_not_found')
  assert.deepEqual((await pluginCalls()).slice(2), [
    `plugin open local.dispatch-orca --editor ${launcherFile} --json`,
    'plugin list --json',
    `plugin open PabloMoralesEscandon.dispatch-orca --editor ${launcherFile} --json`
  ])

  // No plugin with the board editor -> plugin_not_found.
  await orcaAnswerWith(box, 'plugin_list', okOrca({ plugins: [pluginRow('local.dispatch-orca', 'running', [])] }))
  const missingPlugin = await openEditor(worker, board)
  assert.equal(!missingPlugin.ok && missingPlugin.error.code, 'plugin_not_found')

  // Headless server refusal surfaces clearly.
  await orcaAnswerWith(box, 'plugin_list', okOrca({ plugins: [pluginRow('local.dispatch-orca')] }))
  await orcaAnswerWith(box, 'plugin_open', failOrca('renderer_unavailable', 'Desktop window is not available.'))
  const headless = await openEditor(worker, board)
  assert.equal(!headless.ok && headless.error.code, 'orca_failed')
  assert.equal(!headless.ok && headless.error.detail, 'renderer_unavailable')
  assert.match(!headless.ok ? headless.error.message : '', /Desktop window/)
  await worker.deactivate()
})

test('palette command open-board writes board.dispatch into the focused worktree and opens it there', async () => {
  const box = await sandbox()
  const { wt, board } = await gitWorld(box)
  const host = mockHost({
    settings: { boards: `${SLUG} = ${board}`, dispatchPath: box.dispatch, orcaPath: box.orca },
    results: { 'workspace.readContext': ctx('issue-1') }
  })
  const worker = await mountWorker(main, { host })

  // Works right after startup from workspace.readContext without an explicit workspace.changed emit.
  const res = await worker.command(OPEN_BOARD_COMMAND_ID)
  assert.equal(res, undefined)
  const launcherFile = path.join(wt, LAUNCHER_FILENAME)
  assert.deepEqual(parseLauncher(await readFile(launcherFile, 'utf8')), { ok: true, dir: board, rest: {} })
  assert.ok(!existsSync(path.join(board, LAUNCHER_FILENAME)), 'nothing is written in the board directory')
  assert.ok(
    (await box.orcaCalls()).includes(`plugin open local.dispatch-orca --editor ${launcherFile} --json`),
    'opened the workspace board file in the board editor'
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
  const wtA = await box.dir('workspaces', 'Alpha', 'alpha-wt')
  const wtB = await box.dir('workspaces', 'Beta', 'beta-wt')
  const parentBoard = path.dirname(repoA)
  await writeBoard(parentBoard, repoA)
  const folderBoard = path.join(box.root, 'boards', 'standalone')
  await writeBoard(folderBoard, repoA)
  await box.orcaAnswers({
    repos: [repoRow(REPO_ID, repoA, SLUG), repoRow('beta-id', repoB, 'owner/Beta')],
    worktrees: [
      worktreeRow(REPO_ID, wtA, 'alpha-wt', 'alpha-wt', false),
      worktreeRow('beta-id', wtB, 'beta-wt', 'beta-wt', false),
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

  // Auto-detected parent board opens, its board file written in the focused worktree (not a Git repo here).
  await worker.emit('workspace.changed', { context: ctx('alpha-wt') })
  await worker.command(OPEN_BOARD_COMMAND_ID)
  assert.deepEqual(parseLauncher(await readFile(path.join(wtA, LAUNCHER_FILENAME), 'utf8')), { ok: true, dir: parentBoard, rest: {} })
  assert.ok(!existsSync(path.join(parentBoard, LAUNCHER_FILENAME)))

  // A parent board belonging to a different repo (repoA, not repoB) is ignored and repoB stays unbound.
  await writeBoard(path.dirname(repoB), repoA)
  await worker.emit('workspace.changed', { context: ctx('beta-wt') })
  await assert.rejects(() => worker.command(OPEN_BOARD_COMMAND_ID), /No Dispatch board is bound for owner\/Beta/)
  assert.ok(!existsSync(path.join(wtB, LAUNCHER_FILENAME)), 'never creates a board file for another repo board')

  // Ambiguous worktree rejects with guidance to open a terminal.
  await worker.emit('workspace.changed', { context: ctx('main') })
  await assert.rejects(() => worker.command(OPEN_BOARD_COMMAND_ID), /matching worktrees/)

  // Folder workspace holding dispatch.json (Orca added it for an earlier Open board) re-opens its board.dispatch.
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
  assert.ok(!existsSync(path.join(wtB, LAUNCHER_FILENAME)), 'no board file created when dispatch.json is missing')
  await boundUninit.deactivate()
})
