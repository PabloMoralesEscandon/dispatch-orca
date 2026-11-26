// LG-02: the worker keeps the status bar item current with the focused board's ready and review
// counts (even with the panel closed) and opens the Dispatch panel when the item is clicked.
import { settings } from 'orca'
import { assert, mockHost, mount, mountWorker, test } from 'orca/testing'
import { rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import * as main from './worker.ts'
import { RECORDED } from './fixtures-actions.ts'
import { LIST_DONE, LIST_MIXED, STATUS_DONE, STATUS_MIXED } from './fixtures.ts'
import type { StateCounts, WorkspaceContext } from './protocol.ts'
import { OPEN_PANEL_COMMAND_ID, STATUS_BAR_ICON, STATUS_BAR_ITEM_ID, type StatusBarPatch } from './status-bar.ts'
import {
  answerWith,
  clearDispatchMode,
  dispatchMode,
  orcaAnswerWith,
  repoRow,
  sandbox,
  terminalRow,
  worktreeRow,
  writeBoard,
  type Sandbox
} from './test-stubs.ts'

const DISPATCH_ID = '88c0852c-e7da-487b-a48d-214731e97176'
const HERALD_ID = '416c221c-9ef7-4ab4-8c89-aeb11f90ae4f'

function statusDoc(repo: string, states: Partial<StateCounts>, name = 'Dispatch') {
  const full: StateCounts = { proposed: 0, ready: 0, blocked: 0, doing: 0, review: 0, done: 0, paused: 0, ...states }
  const total = Object.values(full).reduce((sum, n) => sum + n, 0)
  return {
    schema_version: 1,
    command: 'status',
    board: { name, repo_path: repo, groups: [] },
    query: { task_id: null, group: null, include_done: null, states: ['ready', 'review'] },
    summary: { total, returned: full.ready + full.review, states: full },
    tasks: [],
    warnings: []
  }
}

async function world(box: Sandbox) {
  const dispatchRepo = await box.dir('orca', 'Dispatch')
  const dispatchWt = await box.dir('orca', 'workspaces', 'Dispatch', 'issue-1')
  const heraldRepo = await box.dir('orca', 'herald', 'herald')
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

const ctx = (displayName: string, branch = displayName, terminals: string[] = []): WorkspaceContext => ({
  displayName,
  branch,
  terminals: terminals.map((id) => ({ id }))
})

const updates = (host: ReturnType<typeof mockHost>) => host.callsOf('statusBar.update') as StatusBarPatch[]

async function until(check: () => boolean | Promise<boolean>, ms = 15_000): Promise<boolean> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return true
    await new Promise((r) => setTimeout(r, 25))
  }
  return await check()
}

async function dispatchSave(dir: string, text: string) {
  const tmp = path.join(dir, 'dispatch.json.tmp.9999')
  await writeFile(tmp, text)
  await rename(tmp, path.join(dir, 'dispatch.json'))
}

function okOrca(result: unknown) {
  return { code: 0, stdout: JSON.stringify({ ok: true, result }), stderr: '' }
}

function failOrca(code: string, message: string) {
  return { code: 1, stdout: JSON.stringify({ ok: false, error: { code, message } }), stderr: '' }
}

test('hides the status bar on startup with no focused workspace and runs no CLI', async () => {
  const box = await sandbox()
  const host = mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca } })
  const worker = await mountWorker(main, { host })
  assert.ok(await until(() => updates(host).length > 0))
  assert.deepEqual(updates(host), [{ id: STATUS_BAR_ITEM_ID, visible: false }])
  assert.deepEqual(await box.orcaCalls(), [])
  assert.deepEqual(await box.dispatchCalls(), [])
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('populates ready and review counts on startup from workspace.readContext with a single status call', async () => {
  const box = await sandbox()
  const { dispatchRepo } = await world(box)
  const dir = path.join(box.root, 'boards', 'dispatch')
  await writeBoard(dir, dispatchRepo, { status: statusDoc(dispatchRepo, { ready: 3, review: 2, doing: 1 }) })
  const host = mockHost({
    settings: { boards: `PabloMoralesEscandon/Dispatch = ${dir}`, dispatchPath: box.dispatch, orcaPath: box.orca },
    results: { 'workspace.readContext': ctx('issue-1') }
  })
  const worker = await mountWorker(main, { host })
  assert.ok(await until(() => updates(host).some((u) => u.visible)))
  assert.deepEqual(updates(host).at(-1), {
    id: STATUS_BAR_ITEM_ID,
    icon: STATUS_BAR_ICON,
    text: '3 ready · 2 review',
    tone: 'warning',
    tooltip: 'Dispatch: 3 ready, 2 review, 1 doing (6 tasks) · Click to open Dispatch',
    visible: true
  })
  assert.deepEqual(await box.dispatchCalls(), [`${dir} | status --json`], 'reads status only, not list all')
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('follows workspace focus across bound, detected, unbound and ambiguous workspaces', async () => {
  const box = await sandbox()
  const { dispatchRepo, heraldRepo } = await world(box)
  const dBoard = path.join(box.root, 'boards', 'dispatch')
  const hBoard = path.dirname(heraldRepo) // Dispatch's recommended parent-dir layout (auto-detected)
  await writeBoard(dBoard, dispatchRepo, { status: statusDoc(dispatchRepo, { ready: 2, review: 0 }) })
  await writeBoard(hBoard, heraldRepo, { status: statusDoc(heraldRepo, { done: 3 }, 'Herald') })
  const host = mockHost({
    settings: { boards: `PabloMoralesEscandon/Dispatch = ${dBoard}`, dispatchPath: box.dispatch, orcaPath: box.orca }
  })
  const worker = await mountWorker(main, { host })

  // Bound repo with ready tasks -> accent tone.
  await worker.emit('workspace.changed', { context: ctx('issue-1') })
  assert.deepEqual(updates(host).at(-1), {
    id: STATUS_BAR_ITEM_ID,
    icon: STATUS_BAR_ICON,
    text: '2 ready · 0 review',
    tone: 'accent',
    tooltip: 'Dispatch: 2 ready, 0 review (2 tasks) · Click to open Dispatch',
    visible: true
  })

  // Opening a terminal in the same resolved workspace does not re-read.
  const dispatchCount = (await box.dispatchCalls()).length
  await worker.emit('workspace.changed', { context: ctx('issue-1', 'issue-1', ['term_d']) })
  assert.equal((await box.dispatchCalls()).length, dispatchCount)

  // Ambiguous main worktree with no terminal -> hidden.
  await worker.emit('workspace.changed', { context: ctx('main') })
  assert.deepEqual(updates(host).at(-1), { id: STATUS_BAR_ITEM_ID, visible: false })

  // Opening herald's terminal resolves the ambiguous workspace to the auto-detected parent board -> neutral tone.
  await worker.emit('workspace.changed', { context: ctx('main', 'main', ['term_h']) })
  assert.deepEqual(updates(host).at(-1), {
    id: STATUS_BAR_ITEM_ID,
    icon: STATUS_BAR_ICON,
    text: '0 ready · 0 review',
    tone: 'neutral',
    tooltip: 'herald: 0 ready, 0 review (3 tasks) · Click to open Dispatch',
    visible: true
  })

  // Leaving all workspaces hides it again.
  await worker.emit('workspace.changed', { context: null })
  assert.deepEqual(updates(host).at(-1), { id: STATUS_BAR_ITEM_ID, visible: false })

  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('hides when focused repo has no board, then shows after Create board or Settings edit', async () => {
  const box = await sandbox()
  const { dispatchRepo } = await world(box)
  const dir = path.join(box.root, 'boards', 'created')
  const host = mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca } })
  const worker = await mountWorker(main, { host })

  await worker.emit('workspace.changed', { context: ctx('issue-1') })
  assert.deepEqual(updates(host).at(-1), { id: STATUS_BAR_ITEM_ID, visible: false })

  // Create board in the panel binds and shows counts immediately.
  const created = await worker.request('board.create', { repoId: DISPATCH_ID, dir })
  assert.equal(created.state, 'bound')
  assert.equal(updates(host).at(-1)?.visible, true)
  assert.equal(updates(host).at(-1)?.text, '0 ready · 0 review')

  // Editing Boards in Settings updates the status bar (unbinding hides it, rebinding shows updated counts).
  await writeBoard(dir, dispatchRepo, { status: statusDoc(dispatchRepo, { ready: 1, review: 2 }) })
  const dummyPanel = await mount(() => null, { host })
  await settings.set('boards', '')
  assert.ok(await until(() => updates(host).at(-1)?.visible === false), 'unbinding in Settings hides status bar')
  await settings.set('boards', `PabloMoralesEscandon/Dispatch = ${dir}`)
  assert.ok(await until(() => updates(host).at(-1)?.text === '1 ready · 2 review'), 'binding in Settings shows counts')
  await dummyPanel.unmount()
  await worker.deactivate()
})

test('updates counts live when dispatch.json changes on disk with no panel open, and dedupes unchanged counts', async () => {
  const box = await sandbox()
  const { dispatchRepo } = await world(box)
  const dir = path.join(box.root, 'boards', 'dispatch')
  await writeBoard(dir, dispatchRepo, { status: statusDoc(dispatchRepo, { ready: 1, review: 0 }) })
  const host = mockHost({
    settings: { boards: `PabloMoralesEscandon/Dispatch = ${dir}`, dispatchPath: box.dispatch, orcaPath: box.orca }
  })
  const worker = await mountWorker(main, { host })

  await worker.emit('workspace.changed', { context: ctx('issue-1') })
  assert.equal(updates(host).at(-1)?.text, '1 ready · 0 review')
  assert.equal(updates(host).at(-1)?.tone, 'accent')

  // An agent finishes a task -> status changes to 0 ready, 1 review.
  await writeFile(path.join(dir, 'status.json'), JSON.stringify(statusDoc(dispatchRepo, { ready: 0, review: 1 })))
  await dispatchSave(dir, `${dispatchRepo}\n`)
  assert.ok(await until(() => updates(host).at(-1)?.text === '0 ready · 1 review'), 'disk save refreshed status bar')
  assert.equal(updates(host).at(-1)?.tone, 'warning')

  // A save that does not change any displayed count does not emit another statusBar.update.
  const countBefore = updates(host).length
  const callsBefore = (await box.dispatchCalls()).length
  await dispatchSave(dir, `${dispatchRepo}\n\n`)
  assert.ok(await until(async () => (await box.dispatchCalls()).length > callsBefore), 'watcher re-read status after disk change')
  await new Promise((r) => setTimeout(r, 100))
  assert.equal(updates(host).length, countBefore, 'identical counts skipped redundant statusBar.update')

  // Removing dispatch.json hides the status bar item.
  await rm(path.join(dir, 'dispatch.json'))
  assert.ok(await until(() => updates(host).at(-1)?.visible === false), 'missing board hides status bar')
  await worker.deactivate()
})

test('panel actions sync the status bar directly without an extra dispatch call', async () => {
  const box = await sandbox()
  const { dispatchRepo } = await world(box)
  const dir = path.join(box.root, 'boards', 'dispatch')
  await writeBoard(dir, dispatchRepo, { list: LIST_MIXED, status: STATUS_MIXED })
  await answerWith(dir, 'review', RECORDED.review)
  const host = mockHost({
    settings: { boards: `PabloMoralesEscandon/Dispatch = ${dir}`, dispatchPath: box.dispatch, orcaPath: box.orca }
  })
  const worker = await mountWorker(main, { host })

  await worker.emit('workspace.changed', { context: ctx('issue-1') })
  assert.equal(updates(host).at(-1)?.text, '0 ready · 1 review')

  // After review, the board now has 0 ready, 0 review (LIST_DONE / STATUS_DONE).
  await writeBoard(dir, dispatchRepo, { list: LIST_DONE, status: STATUS_DONE })
  const callsBefore = (await box.dispatchCalls()).length
  const ans = await worker.request('board.act', { dir, action: { kind: 'review', id: 'DE-01' } })
  assert.equal(ans.ok, true)
  assert.equal(updates(host).at(-1)?.text, '0 ready · 0 review')
  assert.equal(updates(host).at(-1)?.tone, 'neutral')
  assert.deepEqual((await box.dispatchCalls()).slice(callsBefore), [
    `${dir} | review DE-01 --actor user --json`,
    `${dir} | list all --json`,
    `${dir} | status --json`
  ])
  await worker.deactivate()
})

test('a busy board keeps previous counts and recovers; a missing dispatch binary shows a danger item', async () => {
  const box = await sandbox()
  const { dispatchRepo } = await world(box)
  const dir = path.join(box.root, 'boards', 'dispatch')
  await writeBoard(dir, dispatchRepo, { status: statusDoc(dispatchRepo, { ready: 2, review: 0 }) })
  const host = mockHost({
    settings: { boards: `PabloMoralesEscandon/Dispatch = ${dir}`, dispatchPath: box.dispatch, orcaPath: box.orca }
  })
  const worker = await mountWorker(main, { host })

  await worker.emit('workspace.changed', { context: ctx('issue-1') })
  assert.equal(updates(host).at(-1)?.text, '2 ready · 0 review')

  // Board temporarily locked when a disk change lands: keeps previous counts, then retry succeeds.
  const callsBeforeBusy = (await box.dispatchCalls()).length
  await dispatchMode(box, 'busy')
  await writeFile(path.join(dir, 'status.json'), JSON.stringify(statusDoc(dispatchRepo, { ready: 1, review: 1 })))
  await dispatchSave(dir, `${dispatchRepo}\n`)
  assert.ok(await until(async () => (await box.dispatchCalls()).length > callsBeforeBusy), 'watcher attempted status read')
  await new Promise((r) => setTimeout(r, 150))
  assert.equal(updates(host).at(-1)?.text, '2 ready · 0 review', 'busy never flashes an error')
  assert.equal(updates(host).at(-1)?.tone, 'accent')
  await clearDispatchMode(box, 'busy')
  assert.ok(await until(() => updates(host).at(-1)?.text === '1 ready · 1 review'), 'retry picked up new counts')
  await worker.deactivate()

  // Missing dispatch binary on a bound repo shows a danger status bar item.
  const badHost = mockHost({
    settings: {
      boards: `PabloMoralesEscandon/Dispatch = ${dir}`,
      dispatchPath: path.join(box.root, 'missing-dispatch'),
      orcaPath: box.orca
    }
  })
  const badWorker = await mountWorker(main, { host: badHost })
  await badWorker.emit('workspace.changed', { context: ctx('issue-1') })
  const last = updates(badHost).at(-1)
  assert.equal(last?.visible, true)
  assert.equal(last?.text, 'Dispatch')
  assert.equal(last?.tone, 'danger')
  assert.match(last?.tooltip ?? '', /Could not find the dispatch binary.*Click to open Dispatch/)
  await badWorker.deactivate()
})

test('clicking the status bar item (open-panel) finds this plugin key, opens the panel, caches and retries on stale key', async () => {
  const box = await sandbox()
  await orcaAnswerWith(
    box,
    'plugin_list',
    okOrca({
      plugins: [
        { pluginKey: 'PabloMoralesEscandon.dispatch-orca', status: 'idle', panels: [{ id: 'dispatch-orca' }] },
        { pluginKey: 'local.dispatch-orca', status: 'running', panels: [{ id: 'dispatch-orca' }] }
      ]
    })
  )
  await orcaAnswerWith(
    box,
    'plugin_open',
    okOrca({ pluginKey: 'local.dispatch-orca', kind: 'panel', panelId: 'dispatch-orca', title: 'Dispatch' })
  )
  const host = mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca } })
  const worker = await mountWorker(main, { host })

  const res = await worker.command(OPEN_PANEL_COMMAND_ID)
  assert.equal(res, undefined)
  assert.deepEqual(await box.orcaCalls(), [
    'plugin list --json',
    'plugin open local.dispatch-orca --panel dispatch-orca --json'
  ])

  // Second click reuses the cached key without running `plugin list` again.
  await worker.command(OPEN_PANEL_COMMAND_ID)
  assert.deepEqual(await box.orcaCalls(), [
    'plugin list --json',
    'plugin open local.dispatch-orca --panel dispatch-orca --json',
    'plugin open local.dispatch-orca --panel dispatch-orca --json'
  ])

  // If the cached key fails (e.g. dev plugin unloaded and installed copy took over), it re-lists and retries.
  await orcaAnswerWith(
    box,
    'plugin_list',
    okOrca({
      plugins: [{ pluginKey: 'PabloMoralesEscandon.dispatch-orca', status: 'running', panels: [{ id: 'dispatch-orca' }] }]
    })
  )
  await orcaAnswerWith(box, 'plugin_open', failOrca('plugin_not_found', 'Plugin local.dispatch-orca not found'))
  await assert.rejects(() => worker.command(OPEN_PANEL_COMMAND_ID), /not found/)
  assert.deepEqual((await box.orcaCalls()).slice(3), [
    'plugin open local.dispatch-orca --panel dispatch-orca --json',
    'plugin list --json',
    'plugin open PabloMoralesEscandon.dispatch-orca --panel dispatch-orca --json'
  ])

  // No live Dispatch Orca plugin in plugin list -> rejects clearly.
  await orcaAnswerWith(box, 'plugin_list', okOrca({ plugins: [] }))
  await assert.rejects(() => worker.command(OPEN_PANEL_COMMAND_ID), /Could not find the enabled Dispatch Orca plugin/)

  // Failing open on the same live key (e.g. no_workspace) does not retry `plugin open` twice.
  await orcaAnswerWith(
    box,
    'plugin_list',
    okOrca({ plugins: [{ pluginKey: 'local.dispatch-orca', status: 'running', panels: [{ id: 'dispatch-orca' }] }] })
  )
  await orcaAnswerWith(
    box,
    'plugin_open',
    okOrca({ pluginKey: 'local.dispatch-orca', kind: 'panel', panelId: 'dispatch-orca', title: 'Dispatch' })
  )
  await worker.command(OPEN_PANEL_COMMAND_ID) // populates cache
  const callsBeforeSameKeyFail = (await box.orcaCalls()).length
  await orcaAnswerWith(box, 'plugin_open', failOrca('no_workspace', 'No workspace is open.'))
  await assert.rejects(() => worker.command(OPEN_PANEL_COMMAND_ID), /No workspace is open/)
  assert.deepEqual((await box.orcaCalls()).slice(callsBeforeSameKeyFail), [
    'plugin open local.dispatch-orca --panel dispatch-orca --json',
    'plugin list --json'
  ])
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('switching from a bound repo onto a busy board hides stale counts instead of keeping the old repo', async () => {
  const box = await sandbox()
  const { dispatchRepo, heraldRepo } = await world(box)
  const dBoard = path.join(box.root, 'boards', 'dispatch')
  const hBoard = path.join(box.root, 'boards', 'herald')
  await writeBoard(dBoard, dispatchRepo, { status: statusDoc(dispatchRepo, { ready: 4, review: 1 }) })
  await writeBoard(hBoard, heraldRepo, { status: statusDoc(heraldRepo, { ready: 0, review: 2 }, 'Herald') })
  const host = mockHost({
    settings: { boards: `${DISPATCH_ID} = ${dBoard}\n${HERALD_ID} = ${hBoard}`, dispatchPath: box.dispatch, orcaPath: box.orca }
  })
  const worker = await mountWorker(main, { host })

  await worker.emit('workspace.changed', { context: ctx('issue-1') })
  assert.equal(updates(host).at(-1)?.text, '4 ready · 1 review')

  await dispatchMode(box, 'busy')
  await worker.emit('workspace.changed', { context: ctx('main', 'main', ['term_h']) })
  assert.deepEqual(updates(host).at(-1), { id: STATUS_BAR_ITEM_ID, visible: false }, 'never keeps Dispatch counts while in Herald')

  await clearDispatchMode(box, 'busy')
  assert.ok(await until(() => updates(host).at(-1)?.text === '0 ready · 2 review'), 'retry populates Herald counts')
  await worker.deactivate()
})

test('error state watches dispatch.json and recovers once the board reads cleanly again', async () => {
  const box = await sandbox()
  const { dispatchRepo } = await world(box)
  const dir = path.join(box.root, 'boards', 'dispatch')
  await writeBoard(dir, dispatchRepo, { status: statusDoc(dispatchRepo, { ready: 2, review: 1 }) })
  await dispatchMode(box, 'fail-status')
  const host = mockHost({
    settings: { boards: `PabloMoralesEscandon/Dispatch = ${dir}`, dispatchPath: box.dispatch, orcaPath: box.orca }
  })
  const worker = await mountWorker(main, { host })

  await worker.emit('workspace.changed', { context: ctx('issue-1') })
  assert.equal(updates(host).at(-1)?.tone, 'danger')

  await clearDispatchMode(box, 'fail-status')
  await dispatchSave(dir, `${dispatchRepo}\n`)
  assert.ok(await until(() => updates(host).at(-1)?.text === '2 ready · 1 review'), 'recovered from error on disk save')
  assert.equal(updates(host).at(-1)?.tone, 'warning')
  await worker.deactivate()
})

test('a parent board belonging to another repo stays hidden, and board.current syncs the focused workspace', async () => {
  const box = await sandbox()
  const { dispatchRepo, heraldRepo } = await world(box)
  // Parent of heraldRepo holds a board recording dispatchRepo, not heraldRepo.
  await writeBoard(path.dirname(heraldRepo), dispatchRepo, { status: statusDoc(dispatchRepo, { ready: 5 }) })
  const dBoard = path.join(box.root, 'boards', 'dispatch')
  await writeBoard(dBoard, dispatchRepo, { list: LIST_MIXED, status: STATUS_MIXED })
  const host = mockHost({
    settings: { boards: `PabloMoralesEscandon/Dispatch = ${dBoard}`, dispatchPath: box.dispatch, orcaPath: box.orca }
  })
  const worker = await mountWorker(main, { host })

  await worker.emit('workspace.changed', { context: ctx('main', 'main', ['term_h']) })
  assert.deepEqual(updates(host).at(-1), { id: STATUS_BAR_ITEM_ID, visible: false })

  await worker.emit('workspace.changed', { context: ctx('issue-1') })
  assert.equal(updates(host).at(-1)?.text, '0 ready · 1 review')

  // Panel calls board.current after counts changed on disk: status bar syncs from that read directly.
  await writeBoard(dBoard, dispatchRepo, { list: LIST_DONE, status: STATUS_DONE })
  const view = await worker.request('board.current', { context: ctx('issue-1'), reuse: true })
  assert.equal(view.state, 'bound')
  assert.equal(updates(host).at(-1)?.text, '0 ready · 0 review')
  assert.equal(updates(host).at(-1)?.tone, 'neutral')
  await worker.deactivate()
})
