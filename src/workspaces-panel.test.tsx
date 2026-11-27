// Panel tests for the Workspaces tab (WS-01, WS-02, WS-03, WS-04, DO-09): tab switching, lazy
// loading, rendering branch, task state, dirty and exists indicators, other Orca worktrees,
// opening workspaces via `workspaces.open`, orphan flags, safe "Prune done" confirmation and
// outcomes, opening a task inspector, empty/error/truncated states, and refreshing on board or
// Orca workspace events.
import { afterEach, assert, hostError, mockHost, mount, test, type TestPanel } from 'orca/testing'
import * as panel from './panel'
import { parseTaskDetail } from './board.ts'
import { LIST_RICH, SHOW_RICH, STATUS_RICH } from './fixtures-actions.ts'
import { recordedBoard } from './fixtures.ts'
import { recordedDispatch, recordedReport } from './fixtures-setup-report.ts'
import { ORCA_WORKTREES_MIXED, WORKSPACE_LIST_MIXED, WS_REPO_ID } from './fixtures-workspaces.ts'
import type {
  BoardData,
  BoardView,
  DispatchWorkspace,
  OrcaWorktree,
  SetupReport,
  TaskDetail,
  WorkspaceEntry,
  WorkspaceOpenAnswer,
  WorkspacesAnswer,
  WorkspacesData,
  WorkspacesPruneAnswer,
  WorkspacesPruneRequest
} from './protocol.ts'
import { pairWorkspaces, parseDispatchWorkspace, parseOrcaWorktree, sortWorkspaceEntries } from './workspaces.ts'

let view: TestPanel | undefined
afterEach(() => view?.unmount())

const DIR = '/work/board'
const REPO = { id: WS_REPO_ID, name: 'dispatch-orca', path: '/work/board/repo', slug: 'PabloMoralesEscandon/dispatch-orca' }
const BOARD = recordedBoard(LIST_RICH, STATUS_RICH, DIR, 'stamp-1')
const bound = (board: BoardData = BOARD): BoardView => ({
  state: 'bound',
  repo: REPO,
  board,
  source: 'setting',
  mismatch: null,
  problems: []
})

const shows = (text: string) => JSON.stringify(view?.tree()).includes(JSON.stringify(text))
const showsPart = (part: string) => JSON.stringify(view?.tree()).includes(part)
const rowText = (id: string) => view?.findAll({ type: 'Box' }).find((b) => b.text.startsWith(`${id} `))?.text ?? ''

function sampleData(overrides: Partial<WorkspacesData> = {}): WorkspacesData {
  const ws = WORKSPACE_LIST_MIXED.workspaces
    .map((w) => parseDispatchWorkspace(w, DIR))
    .filter((w): w is DispatchWorkspace => w !== null)
  const wts = ORCA_WORKTREES_MIXED.map(parseOrcaWorktree).filter((w): w is OrcaWorktree => w !== null && w.repoId === WS_REPO_ID)
  const { pairs, otherWorktrees } = pairWorkspaces(ws, wts)
  const statusById: Record<string, WorkspaceEntry['status']> = {
    'DE-01': { exists: true, dirty: false, dirtyFiles: 0 },
    'DE-02': { exists: true, dirty: true, dirtyFiles: 2 },
    'DE-03': { exists: true, dirty: false, dirtyFiles: 0 },
    'DE-04': { exists: true, dirty: null, dirtyFiles: null },
    'DE-05': { exists: false, dirty: null, dirtyFiles: null },
    'DO-01': { exists: true, dirty: true, dirtyFiles: 1 }
  }
  const entries = sortWorkspaceEntries(
    pairs.map((p) => ({ ...p, status: statusById[p.workspace.id] ?? { exists: false, dirty: null, dirtyFiles: null } }))
  )
  return {
    dir: DIR,
    repoId: WS_REPO_ID,
    entries,
    otherWorktrees: otherWorktrees.map((worktree) => ({ worktree, status: { exists: true, dirty: false, dirtyFiles: 0 } })),
    orcaTruncated: false,
    stamp: 'stamp-1',
    ...overrides
  }
}

async function mountBoard(
  wsAnswer: () => WorkspacesAnswer = () => ({ ok: true, data: sampleData() }),
  {
    persisted,
    board = BOARD,
    openAnswer,
    pruneAnswer,
    setupReport
  }: {
    persisted?: Record<string, unknown>
    board?: BoardData
    openAnswer?: (input: { workspaceId: string }) => WorkspaceOpenAnswer | Promise<WorkspaceOpenAnswer>
    pruneAnswer?: (input: WorkspacesPruneRequest) => WorkspacesPruneAnswer | Promise<WorkspacesPruneAnswer>
    setupReport?: SetupReport
  } = {}
) {
  let wsCalls = 0
  let boardCalls = 0
  let showCalls = 0
  const openedIds: string[] = []
  const pruneCalls: WorkspacesPruneRequest[] = []
  const host = mockHost({
    requests: {
      'board.current': () => {
        boardCalls++
        return bound(board)
      },
      'setup.check': () => setupReport ?? recordedReport(),
      'workspaces.list': () => {
        wsCalls++
        return wsAnswer()
      },
      'workspaces.open': (input) => {
        openedIds.push(input.workspaceId)
        return openAnswer ? openAnswer(input) : { ok: true }
      },
      'workspaces.prune': (input) => {
        pruneCalls.push(input)
        return pruneAnswer
          ? pruneAnswer(input)
          : { ok: true, result: { dir: input.dir, repoId: input.repoId, items: [], workspaces: null, board: null } }
      },
      'task.show': () => {
        showCalls++
        return { ok: true, task: parseTaskDetail(SHOW_RICH.tasks[0]) as TaskDetail, stamp: 'stamp-1' }
      }
    }
  })
  view = await mount(panel, { host, ...(persisted ? { persisted: { plugin: persisted } } : {}) })
  await view.emit('workspace.changed', { context: { displayName: 'main', branch: 'main', terminals: [] } })
  return {
    wsCalls: () => wsCalls,
    boardCalls: () => boardCalls,
    showCalls: () => showCalls,
    openedIds: () => [...openedIds],
    pruneCalls: () => [...pruneCalls]
  }
}

test('the Tasks tab does not request workspaces until Workspaces is selected', async () => {
  const counts = await mountBoard()
  assert.equal(view?.valueOf({ type: 'Tabs', label: 'Board views' }), 'tasks')
  assert.equal(counts.wsCalls(), 0, 'lazy: no workspaces.list on the Tasks tab')
  await view?.emit('workspace.removed', { workspaceId: `${WS_REPO_ID}::/x`, kind: 'worktree', path: '/x' })
  assert.equal(counts.wsCalls(), 0, 'Orca workspace events do not fetch while Tasks tab is active')

  await view?.select({ type: 'Tabs', label: 'Board views' }, 'workspaces')
  assert.equal(counts.wsCalls(), 1)
  assert.equal(view?.persisted.plugin.boardTab, 'workspaces')
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
  assert.deepEqual(view?.refusals, [])
})

test('Workspaces lists Dispatch workspaces next to their Orca worktrees with branch, state, dirty and exists', async () => {
  await mountBoard(() => ({ ok: true, data: sampleData() }), { persisted: { boardTab: 'workspaces' } })
  assert.ok(shows('6 workspaces'))
  assert.ok(shows('4 in Orca'))
  assert.ok(shows('2 dirty'))
  assert.ok(shows('1 missing'))
  assert.ok(shows('1 not in Orca'))
  assert.ok(shows('2 orphans'))
  assert.ok(shows('1 other'))
  assert.ok(shows('2 orphans found'))
  assert.ok(shows('2 Dispatch records have no matching worktree.'))

  // DE-01: matched, exists, clean, doing, linked to board task
  assert.ok(rowText('DE-01').includes('doing'))
  assert.ok(rowText('DE-01').includes('exists'))
  assert.ok(rowText('DE-01').includes('clean'))
  assert.ok(rowText('DE-01').includes('antigravity-DE-01'))
  assert.ok(rowText('DE-01').includes('@antigravity'))
  assert.equal(rowText('DE-01').includes('orphan'), false)

  // DE-02: dirty (2), branch mismatch shows Orca branch + Dispatch branch warning
  assert.ok(rowText('DE-02').includes('review'))
  assert.ok(rowText('DE-02').includes('dirty (2)'))
  assert.ok(rowText('DE-02').includes('hotfix-DE-02'))
  assert.ok(rowText('DE-02').includes('(Dispatch: codex-DE-02)'))

  // DE-03: sequence workspace
  assert.ok(rowText('DE-03').includes('Sequence: DE-03 → DE-06'))

  // DE-04: exists on disk, git status unknown
  assert.ok(rowText('DE-04').includes('done'))
  assert.ok(rowText('DE-04').includes('git status unknown'))

  // DE-05: missing from disk and Orca -> flagged as orphan
  assert.ok(rowText('DE-05').includes('done'))
  assert.ok(rowText('DE-05').includes('orphan · no worktree'))
  assert.ok(rowText('DE-05').includes('missing'))
  assert.ok(rowText('DE-05').includes('No matching Orca worktree'))

  // DO-01: exists on disk, not in Orca, dirty (1) -> flagged as orphan (no matching worktree)
  assert.ok(rowText('DO-01').includes('orphan · no matching worktree'))
  assert.ok(rowText('DO-01').includes('exists · not in Orca'))
  assert.ok(rowText('DO-01').includes('dirty (1)'))

  // Other Orca worktrees section
  assert.ok(shows('Other Orca worktrees (1)'))
  assert.ok(shows('manual-spike'))
  assert.ok(shows('no Dispatch workspace'))

  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
  assert.deepEqual(view?.refusals, [])
})

test('clicking a task title in Workspaces opens its inspector and Back returns to Workspaces', async () => {
  const counts = await mountBoard(() => ({ ok: true, data: sampleData() }), { persisted: { boardTab: 'workspaces' } })
  await view?.press({ type: 'Link', text: 'Task inspector' })
  assert.equal(counts.showCalls(), 1)
  assert.ok(view?.find({ type: 'Heading', text: 'DE-02 Task inspector' }))

  await view?.press({ text: 'Back to board' })
  assert.equal(view?.valueOf({ type: 'Tabs', label: 'Board views' }), 'workspaces')
  assert.ok(shows('6 workspaces'))
})

test('empty, truncated and error states render clearly and Try again reloads', async () => {
  let fail = true
  const counts = await mountBoard(
    () =>
      fail
        ? {
            ok: false,
            error: {
              code: 'json_unsupported',
              message: 'This dispatch does not print workspaces as JSON.',
              command: 'dispatch workspace list --json'
            }
          }
        : { ok: true, data: sampleData({ entries: [], otherWorktrees: [], orcaTruncated: true }) },
    { persisted: { boardTab: 'workspaces' } }
  )
  assert.ok(shows('This dispatch cannot list workspaces as JSON'))
  assert.ok(showsPart('dispatch workspace list --json'))

  fail = false
  await view?.press({ text: 'Try again' })
  assert.equal(counts.wsCalls(), 2)
  assert.ok(shows('No workspaces yet'))
  assert.ok(shows('Orca returned a partial worktree list'))
})

test('Refresh, board.changed and same-repo Orca events reload Workspaces; foreign repos and busy refreshes do not break it', async () => {
  let answer: WorkspacesAnswer = { ok: true, data: sampleData() }
  let boardStamp = 'stamp-1'
  let wsCalls = 0
  const host = mockHost({
    requests: {
      'board.current': () => bound({ ...BOARD, stamp: boardStamp }),
      'workspaces.list': () => {
        wsCalls++
        return answer
      }
    }
  })
  view = await mount(panel, { host, persisted: { plugin: { boardTab: 'workspaces' } } })
  await view.emit('workspace.changed', { context: { displayName: 'main', branch: 'main', terminals: [] } })
  assert.equal(wsCalls, 1)

  await view.press({ label: 'Refresh' })
  assert.equal(wsCalls, 2, 'header Refresh reloads workspaces too')

  // Foreign repo events are ignored.
  await view.emit('workspace.created', { workspaceId: 'other-repo::/w/new', kind: 'worktree', path: '/w/new', branch: 'new' })
  await view.emit('workspace.removed', { workspaceId: 'other-repo::/w/new', kind: 'worktree', path: '/w/new' })
  assert.equal(wsCalls, 2)

  // Same-repo events reload.
  await view.emit('workspace.created', { workspaceId: `${WS_REPO_ID}::/w/new`, kind: 'worktree', path: '/w/new', branch: 'new' })
  assert.equal(wsCalls, 3)

  await view.emit('workspace.removed', { workspaceId: `${WS_REPO_ID}::/w/new`, kind: 'worktree', path: '/w/new' })
  assert.equal(wsCalls, 4)

  // A disk change on the board reloads workspaces; a transient `busy` keeps existing workspaces on screen.
  boardStamp = 'stamp-2'
  answer = { ok: false, error: { code: 'busy', message: 'The board is being updated; retry shortly.' } }
  await view.post('board.changed', { reason: 'disk', dir: DIR, stamp: 'stamp-2' })
  assert.equal(wsCalls, 5)
  assert.equal(shows('Board is busy'), false, 'keeps existing workspaces on transient busy during background reload')
  assert.ok(shows('6 workspaces'))
})

test('Workspaces renders missing-on-disk, remote host and deleted-task entries clearly', async () => {
  const wsMissingTask = parseDispatchWorkspace({
    id: 'ZZ-99',
    task_id: 'ZZ-99',
    task_state: null,
    actor: 'codex',
    path: '/work/workspaces/repo/codex-ZZ-99',
    branch: 'codex-ZZ-99'
  })!
  const wtMissingDisk = parseOrcaWorktree({
    id: `${WS_REPO_ID}::/work/workspaces/repo/codex-ZZ-99`,
    repoId: WS_REPO_ID,
    hostId: 'local',
    path: '/work/workspaces/repo/codex-ZZ-99',
    branch: 'refs/heads/codex-ZZ-99',
    displayName: 'codex-ZZ-99'
  })!
  const wsRemote = parseDispatchWorkspace({
    id: 'DE-01',
    task_id: 'DE-01',
    task_state: 'doing',
    actor: 'claude',
    path: '/remote/claude-DE-01',
    branch: 'claude-DE-01'
  })!
  const wtRemote = parseOrcaWorktree({
    id: `${WS_REPO_ID}::/remote/claude-DE-01`,
    repoId: WS_REPO_ID,
    hostId: 'ssh:devbox',
    path: '/remote/claude-DE-01',
    branch: null,
    displayName: 'claude-DE-01'
  })!
  const data: WorkspacesData = {
    dir: DIR,
    repoId: WS_REPO_ID,
    entries: [
      {
        workspace: wsRemote,
        worktree: wtRemote,
        matchedBy: 'path',
        branch: null,
        path: wtRemote.path,
        status: { exists: null, dirty: null, dirtyFiles: null }
      },
      {
        workspace: wsMissingTask,
        worktree: wtMissingDisk,
        matchedBy: 'path',
        branch: 'codex-ZZ-99',
        path: wtMissingDisk.path,
        status: { exists: false, dirty: null, dirtyFiles: null }
      }
    ],
    otherWorktrees: [],
    orcaTruncated: false,
    stamp: 'stamp-1'
  }
  await mountBoard(() => ({ ok: true, data }), { persisted: { boardTab: 'workspaces' } })
  assert.ok(shows('1 orphan'))
  assert.ok(shows('1 orphan found'))
  assert.ok(shows('1 Dispatch record has no matching worktree and a task no longer on the board.'))
  assert.ok(rowText('DE-01').includes('remote (ssh:devbox)'))
  assert.ok(rowText('DE-01').includes('(detached)'))
  assert.ok(
    view?.findAll({ type: 'Button', text: 'Open' }).some((b) => b.props.tooltip === 'Open claude-DE-01 on ssh:devbox in Orca (workspace.open)'),
    'remote Orca worktree gets an Open button naming its remote host'
  )
  assert.equal(rowText('DE-01').includes('orphan'), false)
  assert.ok(rowText('ZZ-99').includes('(task not on board)'))
  assert.ok(rowText('ZZ-99').includes('orphan · task gone · no worktree'))
  assert.ok(rowText('ZZ-99').includes('missing on disk'))
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
  assert.deepEqual(view?.refusals, [])
})

test('Open buttons appear only for Orca worktrees and call workspaces.open with the worktree id', async () => {
  const counts = await mountBoard(() => ({ ok: true, data: sampleData() }), { persisted: { boardTab: 'workspaces' } })

  const openButtons = () => view?.findAll({ type: 'Button', text: /^(Open|Opening…)$/ }) ?? []
  const openFor = (name: string) =>
    openButtons().find((b) => String(b.props.tooltip).startsWith(`Open ${name} in Orca`)) ?? null

  // 4 matched Dispatch workspaces + 1 other Orca worktree = 5 Open buttons; unmatched rows get none.
  assert.equal(openButtons().length, 5)
  assert.ok(openFor('antigravity-DE-01'))
  assert.ok(openFor('codex-DE-02'))
  assert.ok(openFor('claude-DE-03'))
  assert.ok(openFor('claude-DE-04'))
  assert.ok(openFor('manual-spike'), 'other Orca worktree has an Open button')
  assert.equal(rowText('DE-05').includes('Open'), false, 'missing Dispatch workspace has no Open button')
  assert.equal(rowText('DO-01').includes('Open'), false, 'local-only Dispatch workspace has no Open button')

  const manualId = `${WS_REPO_ID}::/work/workspaces/repo/manual-spike`
  await view?.press(openFor('antigravity-DE-01')!)
  await view?.press(openFor('manual-spike')!)
  assert.deepEqual(counts.openedIds(), [
    `${WS_REPO_ID}::/work/workspaces/repo/antigravity-DE-01`,
    manualId
  ])
  assert.equal(shows('Could not open'), false, 'successful open shows no error callout')
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
  assert.deepEqual(view?.refusals, [])
})

test('an in-flight open shows Opening… and disables other Open buttons; errors can be refreshed or dismissed', async () => {
  const pending: { resolve: ((answer: WorkspaceOpenAnswer) => void) | null } = { resolve: null }
  let mode: 'pending' | 'not-found' | 'denied' | 'reject' | 'ok' = 'pending'
  const counts = await mountBoard(() => ({ ok: true, data: sampleData() }), {
    persisted: { boardTab: 'workspaces' },
    openAnswer: () => {
      if (mode === 'pending') {
        return new Promise<WorkspaceOpenAnswer>((resolve) => {
          pending.resolve = resolve
        })
      }
      if (mode === 'not-found') {
        return {
          ok: false,
          error: {
            code: 'workspace_not_found',
            message: 'Orca no longer has this workspace. Refresh Workspaces to update the list.',
            command: 'workspace.open',
            detail: 'selector_not_found'
          }
        }
      }
      if (mode === 'denied') {
        return {
          ok: false,
          error: {
            code: 'capability_denied',
            message: "Orca did not allow workspace.open. Approve Dispatch Orca's workspace:write access in Orca to open workspaces.",
            command: 'workspace.open'
          }
        }
      }
      if (mode === 'reject') {
        throw hostError('timeout', 'Worker timed out')
      }
      return { ok: true }
    }
  })

  const openFor = (name: string) =>
    view?.findAll({ type: 'Button', text: /^(Open|Opening…)$/ }).find((b) => String(b.props.tooltip).startsWith(`Open ${name} in Orca`)) ?? null

  // Kick off an open that stays pending.
  const pressing = view!.press(openFor('antigravity-DE-01')!)
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(openFor('antigravity-DE-01')?.text, 'Opening…')
  assert.equal(openFor('antigravity-DE-01')?.disabled, true)
  assert.equal(openFor('codex-DE-02')?.disabled, true)

  pending.resolve?.({ ok: true })
  await pressing
  assert.equal(openFor('antigravity-DE-01')?.text, 'Open')
  assert.equal(openFor('codex-DE-02')?.disabled, false)

  // Stale workspace error renders callout with Refresh + Dismiss; Refresh reloads workspaces and clears error.
  mode = 'not-found'
  await view?.press(openFor('codex-DE-02')!)
  assert.ok(shows('codex-DE-02 is no longer in Orca'))
  assert.ok(shows('Orca no longer has this workspace. Refresh Workspaces to update the list.'))
  assert.ok(shows('selector_not_found'))
  assert.equal(counts.wsCalls(), 1)

  await view?.press({ type: 'Button', text: 'Refresh workspaces' })
  assert.equal(counts.wsCalls(), 2, 'Refresh workspaces button in workspace_not_found callout reloads workspaces')
  assert.equal(shows('codex-DE-02 is no longer in Orca'), false)

  // Capability denial shows the approval title and does not show Refresh workspaces;
  // background workspace events preserve the unread error, while manual Refresh clears it.
  mode = 'denied'
  await view?.press(openFor('antigravity-DE-01')!)
  assert.ok(shows('Approval needed to open antigravity-DE-01'))
  assert.equal(view?.find({ type: 'Button', text: 'Refresh workspaces' }), null)
  await view?.emit('workspace.created', { workspaceId: `${WS_REPO_ID}::/w/new`, kind: 'worktree', path: '/w/new', branch: 'new' })
  assert.ok(shows('Approval needed to open antigravity-DE-01'), 'background refresh keeps unread open error visible')
  await view?.press({ label: 'Refresh' })
  assert.equal(shows('Approval needed to open antigravity-DE-01'), false, 'manual Refresh clears open error')

  // Rejected request shows the error callout and Dismiss clears it.
  mode = 'reject'
  await view?.press(openFor('antigravity-DE-01')!)
  assert.ok(shows('Could not open antigravity-DE-01'))
  assert.ok(shows('Worker timed out'))
  await view?.press({ type: 'Button', text: 'Dismiss' })
  assert.equal(shows('Could not open antigravity-DE-01'), false)

  // Subsequent successful open clears cleanly.
  mode = 'ok'
  await view?.press(openFor('antigravity-DE-01')!)
  assert.equal(shows('Could not open'), false)
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
  assert.deepEqual(view?.refusals, [])
})

test('Workspaces flags orphaned worktrees whose task is gone separately from regular other worktrees (WS-03)', async () => {
  const wsTaskGone = parseDispatchWorkspace({
    id: 'DE-08',
    task_id: 'DE-08',
    task_state: null,
    actor: 'claude',
    path: '/work/workspaces/repo/claude-DE-08',
    branch: 'claude-DE-08'
  })!
  const wtTaskGone = parseOrcaWorktree({
    id: `${WS_REPO_ID}::/work/workspaces/repo/claude-DE-08`,
    repoId: WS_REPO_ID,
    hostId: 'local',
    path: '/work/workspaces/repo/claude-DE-08',
    branch: 'refs/heads/claude-DE-08',
    displayName: 'claude-DE-08'
  })!
  const wtRunGone = parseOrcaWorktree({
    id: `${WS_REPO_ID}::/work/workspaces/repo/renamed-wt`,
    repoId: WS_REPO_ID,
    hostId: 'local',
    path: '/work/workspaces/repo/renamed-wt',
    branch: 'refs/heads/custom-branch',
    displayName: 'renamed-wt'
  })!
  const wtNameGone = parseOrcaWorktree({
    id: `${WS_REPO_ID}::/work/workspaces/repo/codex-DE-99`,
    repoId: WS_REPO_ID,
    hostId: 'local',
    path: '/work/workspaces/repo/codex-DE-99',
    branch: 'refs/heads/codex-DE-99',
    displayName: 'codex-DE-99'
  })!
  const wtExistingTask = parseOrcaWorktree({
    id: `${WS_REPO_ID}::/work/workspaces/repo/claude-DE-01`,
    repoId: WS_REPO_ID,
    hostId: 'local',
    path: '/work/workspaces/repo/claude-DE-01',
    branch: 'refs/heads/claude-DE-01',
    displayName: 'claude-DE-01'
  })!
  const wtManual = parseOrcaWorktree({
    id: `${WS_REPO_ID}::/work/workspaces/repo/manual-spike`,
    repoId: WS_REPO_ID,
    hostId: 'local',
    path: '/work/workspaces/repo/manual-spike',
    branch: 'refs/heads/manual-spike',
    displayName: 'manual-spike'
  })!
  const data: WorkspacesData = {
    dir: DIR,
    repoId: WS_REPO_ID,
    entries: [
      {
        workspace: wsTaskGone,
        worktree: wtTaskGone,
        matchedBy: 'path',
        branch: 'claude-DE-08',
        path: wtTaskGone.path,
        status: { exists: true, dirty: false, dirtyFiles: 0 }
      }
    ],
    otherWorktrees: [
      {
        worktree: wtRunGone,
        status: { exists: true, dirty: true, dirtyFiles: 1 },
        trackedRun: { taskId: 'OLD-01', tasks: ['OLD-01'], agent: 'claude' }
      },
      {
        worktree: wtNameGone,
        status: { exists: true, dirty: false, dirtyFiles: 0 },
        trackedRun: null
      },
      {
        worktree: wtExistingTask,
        status: { exists: true, dirty: false, dirtyFiles: 0 },
        trackedRun: { taskId: 'DE-01', tasks: ['DE-01'], agent: 'claude' }
      },
      {
        worktree: wtManual,
        status: { exists: true, dirty: false, dirtyFiles: 0 },
        trackedRun: null
      }
    ],
    orcaTruncated: false,
    stamp: 'stamp-1'
  }

  const counts = await mountBoard(() => ({ ok: true, data }), { persisted: { boardTab: 'workspaces' } })
  assert.ok(shows('3 orphans'))
  assert.ok(shows('2 other'))
  assert.ok(shows('3 orphans found'))
  assert.ok(shows('3 worktrees belong to tasks no longer on the board.'))

  // Paired workspace whose task is gone.
  assert.ok(rowText('DE-08').includes('orphan · task gone'))
  assert.ok(rowText('DE-08').includes('Orphaned worktree: task DE-08 is no longer on the board.'))

  // Unmatched worktrees whose task is gone move into Orphaned worktrees (2) and still have working Open buttons.
  assert.ok(shows('Orphaned worktrees (2)'))
  assert.ok(shows('Orphaned worktree: launched with claude for task OLD-01, which is no longer on the board.'))
  assert.ok(shows('Orphaned worktree: names task DE-99, which is no longer on the board.'))
  const orphanOpen = view
    ?.findAll({ type: 'Button', text: 'Open' })
    .find((b) => String(b.props.tooltip).startsWith('Open renamed-wt in Orca'))
  assert.ok(orphanOpen, 'orphaned worktree still offers an Open button')
  await view?.press(orphanOpen!)
  assert.deepEqual(counts.openedIds(), [wtRunGone.id])

  // Existing-task worktree and manual worktree remain in Other Orca worktrees (2) without orphan badges.
  assert.ok(shows('Other Orca worktrees (2)'))
  const existingRow = view?.findAll({ type: 'Box' }).find((b) => b.text.includes('claude-DE-01'))?.text ?? ''
  const manualRow = view?.findAll({ type: 'Box' }).find((b) => b.text.includes('manual-spike'))?.text ?? ''
  assert.equal(existingRow.includes('orphan'), false)
  assert.equal(manualRow.includes('orphan'), false)

  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
  assert.deepEqual(view?.refusals, [])
})

test('Workspaces suppresses no-orca-worktree orphans when Orca truncates its worktree list', async () => {
  await mountBoard(() => ({ ok: true, data: sampleData({ orcaTruncated: true }) }), {
    persisted: { boardTab: 'workspaces' }
  })
  // DE-05 (exists: false) is still flagged as an orphan, while DO-01 (exists: true) is not.
  assert.ok(shows('Orca returned a partial worktree list'))
  assert.ok(shows('1 orphan'))
  assert.ok(shows('1 orphan found'))
  assert.ok(rowText('DE-05').includes('orphan · no worktree'))
  assert.equal(rowText('DO-01').includes('orphan'), false)
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
  assert.deepEqual(view?.refusals, [])
})

test('Prune done asks for confirmation, pins clean done workspaces, disables Open while pruning, and updates on success (WS-04)', async () => {
  // Board with clean done DE-01, clean done sequence DE-04 -> DE-06, dirty done DE-07,
  // incomplete sequence DE-08 -> DE-09 (DE-09 doing), and active DE-02.
  const pruneBoard: BoardData = {
    ...BOARD,
    tasks: [
      { ...BOARD.tasks[0], id: 'DE-01', title: 'Done one', state: 'done' },
      { ...BOARD.tasks[1], id: 'DE-02', title: 'Active task', state: 'doing' },
      { ...BOARD.tasks[0], id: 'DE-04', title: 'Seq done A', state: 'done' },
      { ...BOARD.tasks[0], id: 'DE-06', title: 'Seq done B', state: 'done' },
      { ...BOARD.tasks[0], id: 'DE-07', title: 'Dirty done', state: 'done' },
      { ...BOARD.tasks[0], id: 'DE-08', title: 'Seq partial A', state: 'done' },
      { ...BOARD.tasks[1], id: 'DE-09', title: 'Seq partial B', state: 'doing' }
    ]
  }
  const mkEntry = (id: string, taskState: string, status: WorkspaceEntry['status'], sequenceTasks: string[] = []): WorkspaceEntry => {
    const p = `/work/wt/claude-${id}`
    return {
      workspace: parseDispatchWorkspace({
        id,
        task_id: id,
        task_state: taskState,
        actor: 'claude',
        path: p,
        branch: `claude-${id}`,
        sequence_tasks: sequenceTasks,
        adopted: true,
        external_id: `orca:${WS_REPO_ID}::${p}`
      })!,
      worktree: parseOrcaWorktree({
        id: `${WS_REPO_ID}::${p}`,
        repoId: WS_REPO_ID,
        hostId: 'local',
        path: p,
        branch: `refs/heads/claude-${id}`,
        displayName: `claude-${id}`
      })!,
      matchedBy: 'external-id',
      branch: `claude-${id}`,
      path: p,
      status
    }
  }
  const initialData: WorkspacesData = {
    dir: DIR,
    repoId: WS_REPO_ID,
    entries: [
      mkEntry('DE-02', 'doing', { exists: true, dirty: false, dirtyFiles: 0 }),
      mkEntry('DE-01', 'done', { exists: true, dirty: false, dirtyFiles: 0 }),
      mkEntry('DE-04', 'done', { exists: true, dirty: false, dirtyFiles: 0 }, ['DE-04', 'DE-06']),
      mkEntry('DE-07', 'done', { exists: true, dirty: true, dirtyFiles: 3 }),
      mkEntry('DE-08', 'done', { exists: true, dirty: false, dirtyFiles: 0 }, ['DE-08', 'DE-09'])
    ],
    otherWorktrees: [
      {
        worktree: parseOrcaWorktree({
          id: `${WS_REPO_ID}::/work/wt/manual-spike`,
          repoId: WS_REPO_ID,
          hostId: 'local',
          path: '/work/wt/manual-spike',
          branch: 'refs/heads/manual-spike',
          displayName: 'manual-spike'
        })!,
        status: { exists: true, dirty: false, dirtyFiles: 0 }
      }
    ],
    orcaTruncated: false,
    stamp: 'stamp-1'
  }
  const afterData: WorkspacesData = {
    ...initialData,
    entries: initialData.entries.filter((e) => e.workspace.id !== 'DE-01' && e.workspace.id !== 'DE-04'),
    stamp: 'stamp-2'
  }
  const pending: { resolve: ((a: WorkspacesPruneAnswer) => void) | null } = { resolve: null }

  const counts = await mountBoard(() => ({ ok: true, data: initialData }), {
    persisted: { boardTab: 'workspaces' },
    board: pruneBoard,
    pruneAnswer: () =>
      new Promise<WorkspacesPruneAnswer>((resolve) => {
        pending.resolve = resolve
      })
  })

  // Only DE-01 and DE-04 (completed sequence) are prunable.
  const pruneBtn = view?.find({ type: 'Button', text: 'Prune done (2)' })
  assert.ok(pruneBtn)
  assert.equal(pruneBtn?.disabled, false)
  assert.equal(counts.pruneCalls().length, 0)

  // Clicking Prune done opens confirmation without calling the worker yet.
  await view?.press(pruneBtn!)
  assert.equal(counts.pruneCalls().length, 0, 'never prunes without confirmation')
  assert.ok(shows('Prune 2 done workspaces?'))
  assert.ok(shows('DE-04 → DE-06'))
  assert.ok(shows('Leaving 2 done workspaces untouched: DE-07 (dirty), DE-08 (sequence not done).'))
  assert.ok(showsPart('Local git branches are kept'))

  // Cancel closes confirmation without calling workspaces.prune.
  await view?.press({ type: 'Button', text: 'Cancel' })
  assert.equal(shows('Prune 2 done workspaces?'), false)
  assert.equal(counts.pruneCalls().length, 0)

  // Re-open confirmation and press Confirm.
  await view?.press({ type: 'Button', text: 'Prune done (2)' })
  const confirmPress = view!.press({ type: 'Button', text: 'Prune 2 workspaces' })
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(counts.pruneCalls().length, 1)
  assert.deepEqual(counts.pruneCalls()[0], { dir: DIR, repoId: WS_REPO_ID, workspaceIds: ['DE-01', 'DE-04'] })
  assert.ok(view?.find({ type: 'Button', text: 'Pruning…' })?.disabled, 'confirm button shows Pruning… while in flight')
  assert.equal(
    view?.findAll({ type: 'Button', text: 'Open' }).every((b) => b.disabled),
    true,
    'Open buttons are disabled while pruning'
  )

  pending.resolve?.({
    ok: true,
    result: {
      dir: DIR,
      repoId: WS_REPO_ID,
      items: [
        { workspaceId: 'DE-01', taskId: 'DE-01', label: 'claude-DE-01', path: '/work/wt/claude-DE-01', branch: 'claude-DE-01', status: 'pruned', reason: null, code: null },
        { workspaceId: 'DE-04', taskId: 'DE-04', label: 'claude-DE-04', path: '/work/wt/claude-DE-04', branch: 'claude-DE-04', status: 'pruned', reason: null, code: null }
      ],
      workspaces: afterData,
      board: { ...pruneBoard, stamp: 'stamp-2' }
    }
  })
  await confirmPress

  // Confirmation closes, fresh list replaces rows immediately without extra workspaces.list, success callout shows.
  assert.equal(shows('Prune 2 done workspaces?'), false)
  assert.equal(counts.wsCalls(), 1, 'uses workspaces returned by prune without an extra workspaces.list')
  assert.ok(shows('Pruned 2 done workspaces'))
  assert.ok(shows('Removed DE-01, DE-04. Local git branches were kept.'))
  assert.ok(shows('3 workspaces'))
  assert.equal(view?.find({ type: 'Button', text: 'Prune done' })?.disabled, true, 'Prune done disabled once none remain clean')

  // Background workspace.removed event from Orca preserves the unread prune outcome; Dismiss clears it.
  await view?.emit('workspace.removed', { workspaceId: `${WS_REPO_ID}::/work/wt/claude-DE-01`, kind: 'worktree', path: '/work/wt/claude-DE-01' })
  assert.ok(shows('Pruned 2 done workspaces'), 'background refresh preserves prune result callout')
  await view?.press({ type: 'Button', text: 'Dismiss' })
  assert.equal(shows('Pruned 2 done workspaces'), false)

  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
  assert.deepEqual(view?.refusals, [])
})

test('Prune done disables cleanly when none are prunable or actions are blocked, and renders empty-state, skipped and failed outcomes (WS-04)', async () => {
  // Default sampleData has DE-04 (git status unknown) and DE-05 (missing): Prune done is disabled with explanation.
  await mountBoard(() => ({ ok: true, data: sampleData() }), { persisted: { boardTab: 'workspaces' } })
  const disabledBtn = view?.find({ type: 'Button', text: 'Prune done' })
  assert.ok(disabledBtn)
  assert.equal(disabledBtn?.disabled, true)
  assert.equal(disabledBtn?.props.tooltip, 'No clean done worktrees to prune (1 missing on disk, 1 git status unknown)')
  await view?.unmount()

  // Single clean done workspace: pruning it empties the list yet still displays the Pruned outcome above EmptyState.
  const singleEntry: WorkspaceEntry = {
    workspace: parseDispatchWorkspace({
      id: 'DE-01',
      task_id: 'DE-01',
      task_state: 'done',
      actor: 'claude',
      path: '/work/wt/claude-DE-01',
      branch: 'claude-DE-01',
      adopted: true,
      external_id: `orca:${WS_REPO_ID}::/work/wt/claude-DE-01`
    })!,
    worktree: parseOrcaWorktree({
      id: `${WS_REPO_ID}::/work/wt/claude-DE-01`,
      repoId: WS_REPO_ID,
      hostId: 'local',
      path: '/work/wt/claude-DE-01',
      branch: 'refs/heads/claude-DE-01',
      displayName: 'claude-DE-01'
    })!,
    matchedBy: 'external-id',
    branch: 'claude-DE-01',
    path: '/work/wt/claude-DE-01',
    status: { exists: true, dirty: false, dirtyFiles: 0 }
  }
  const singleData: WorkspacesData = {
    dir: DIR,
    repoId: WS_REPO_ID,
    entries: [singleEntry],
    otherWorktrees: [],
    orcaTruncated: false,
    stamp: 'stamp-1'
  }
  const emptyAfter: WorkspacesData = { ...singleData, entries: [], stamp: 'stamp-2' }

  let mode: 'skip' | 'mixed-fail' | 'error' | 'empty' = 'skip'
  const counts = await mountBoard(() => ({ ok: true, data: singleData }), {
    persisted: { boardTab: 'workspaces' },
    pruneAnswer: () => {
      if (mode === 'skip') {
        return {
          ok: true,
          result: {
            dir: DIR,
            repoId: WS_REPO_ID,
            items: [
              {
                workspaceId: 'DE-01',
                taskId: 'DE-01',
                label: 'claude-DE-01',
                path: '/work/wt/claude-DE-01',
                branch: 'claude-DE-01',
                status: 'skipped',
                code: 'dirty-worktree',
                reason: 'Worktree has uncommitted changes (1 change).'
              }
            ],
            workspaces: singleData,
            board: null
          }
        }
      }
      if (mode === 'mixed-fail') {
        return {
          ok: true,
          result: {
            dir: DIR,
            repoId: WS_REPO_ID,
            items: [
              {
                workspaceId: 'DE-01',
                taskId: 'DE-01',
                label: 'claude-DE-01',
                path: '/work/wt/claude-DE-01',
                branch: 'claude-DE-01',
                status: 'pruned',
                reason: null,
                code: null,
                warning: 'Orca session cleanup reported a warning.'
              },
              {
                workspaceId: 'DE-02',
                taskId: 'DE-02',
                label: 'claude-DE-02',
                path: '/work/wt/claude-DE-02',
                branch: 'claude-DE-02',
                status: 'failed',
                code: 'runtime_error',
                reason: 'Failed to delete worktree',
                command: 'orca worktree rm --worktree id:r::/w --json'
              }
            ],
            workspaces: singleData,
            board: null
          }
        }
      }
      if (mode === 'error') {
        throw hostError('timeout', 'Worker timed out while pruning')
      }
      return {
        ok: true,
        result: {
          dir: DIR,
          repoId: WS_REPO_ID,
          items: [
            {
              workspaceId: 'DE-01',
              taskId: 'DE-01',
              label: 'claude-DE-01',
              path: '/work/wt/claude-DE-01',
              branch: 'claude-DE-01',
              status: 'pruned',
              reason: null,
              code: null
            }
          ],
          workspaces: emptyAfter,
          board: null
        }
      }
    }
  })

  // Skipped outcome (became dirty before removal).
  await view?.press({ type: 'Button', text: 'Prune done (1)' })
  await view?.press({ type: 'Button', text: 'Prune 1 workspace' })
  assert.ok(shows('Skipped 1 workspace'))
  assert.ok(shows('Worktree has uncommitted changes (1 change).'))

  // Mixed warning + per-item failure shows both noteworthy rows and the failing command/code.
  mode = 'mixed-fail'
  await view?.press({ type: 'Button', text: 'Prune done (1)' })
  await view?.press({ type: 'Button', text: 'Prune 1 workspace' })
  assert.ok(shows('Pruned 1 workspace, 1 failure'))
  assert.ok(shows('Orca session cleanup reported a warning.'))
  assert.ok(shows('Failed to delete worktree'))
  assert.ok(shows('orca worktree rm --worktree id:r::/w --json · runtime_error'))

  // Rejected timeout request explains background work and offers Refresh workspaces.
  mode = 'error'
  await view?.press({ type: 'Button', text: 'Prune done (1)' })
  await view?.press({ type: 'Button', text: 'Prune 1 workspace' })
  assert.ok(shows('Could not prune workspaces'))
  assert.ok(showsPart('Worker timed out while pruning'))
  assert.ok(showsPart('refresh Workspaces'))
  const wsBefore = counts.wsCalls()
  await view?.press({ type: 'Button', text: 'Refresh workspaces' })
  assert.equal(counts.wsCalls(), wsBefore + 1, 'Refresh workspaces button in prune error callout reloads workspaces')
  assert.equal(shows('Could not prune workspaces'), false)

  // Pruning the last workspace still renders Pruned callout alongside EmptyState.
  mode = 'empty'
  await view?.press({ type: 'Button', text: 'Prune done (1)' })
  await view?.press({ type: 'Button', text: 'Prune 1 workspace' })
  assert.ok(shows('Pruned 1 done workspace'))
  assert.ok(shows('No workspaces yet'))
  await view?.unmount()

  // Setup actions gate (old Dispatch without JSON mutations) disables Prune done and shows BlockedNote.
  await mountBoard(() => ({ ok: true, data: singleData }), {
    persisted: { boardTab: 'workspaces' },
    setupReport: recordedReport({ dispatch: recordedDispatch('issue_links') })
  })
  const blockedBtn = view?.find({ type: 'Button', text: 'Prune done (1)' })
  assert.ok(blockedBtn)
  assert.equal(blockedBtn?.disabled, true)
  assert.ok(showsPart('JSON mutation results'))
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
  assert.deepEqual(view?.refusals, [])
})
