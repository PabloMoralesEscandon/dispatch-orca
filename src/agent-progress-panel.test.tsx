// AG-02 / DO-08: agent progress hints (`working`, `needs attention`, `idle`, `stopped`) on the
// board and inspector, linked to the agent's terminal (`terminal.switch`), live updates, Attention
// filter integration, and verifying no hint or terminal link ever mutates Dispatch / dispatch.json.
import { afterEach, assert, mockHost, mount, mountWorker, test, type TestPanel } from 'orca/testing'
import * as panel from './panel'
import * as workerMain from './worker.ts'
import { PROGRESS_KEY, runStorageKey, type AgentStatusEvent } from './agent-events.ts'
import { parseTaskDetail } from './board.ts'
import { HEALTH_TERMINAL_SHOW, recordedTerminalShow } from './fixtures-agent-health.ts'
import { LIST_RICH, SHOW_RICH, STATUS_RICH } from './fixtures-actions.ts'
import { recordedHarnessList } from './fixtures-harnesses.ts'
import { recordedReport } from './fixtures-setup-report.ts'
import { LIST_MIXED, recordedBoard, STATUS_MIXED } from './fixtures.ts'
import type { AgentProgress, AgentRun, BoardData, BoardView, SendBackAnswer, TaskDetail, TerminalSwitchAnswer } from './protocol.ts'
import { orcaTerminalShowAnswer, sandbox, worktreeRow, writeBoard } from './test-stubs.ts'
import { RUNS_KEY } from './worker.ts'

let view: TestPanel | undefined
afterEach(() => view?.unmount())

const DIR = '/Users/me/boards/dispatch'
const REPO_ID = '2095c085-d1ae-479e-b9f7-d66d2d4c40bf'
const REPO = { id: REPO_ID, name: 'dispatch-orca', path: '/Users/me/orca/dispatch-orca', slug: 'PabloMoralesEscandon/dispatch-orca' }
const MIXED = recordedBoard(LIST_MIXED, STATUS_MIXED, DIR, 'stamp-1')
const RICH = recordedBoard(LIST_RICH, STATUS_RICH, DIR, 'stamp-1')
const RICH_DETAIL = parseTaskDetail(SHOW_RICH.tasks[0]) as TaskDetail

const bound = (board: BoardData): BoardView => ({ state: 'bound', repo: REPO, board, source: 'setting', mismatch: null, problems: [] })
const ctx = { context: { displayName: 'main', branch: 'main', terminals: [] } }
const shows = (text: string) => JSON.stringify(view?.tree()).includes(JSON.stringify(text))
const showsPart = (part: string) => JSON.stringify(view?.tree()).includes(part)
const rowBox = (id: string) => view?.findAll({ type: 'Box' }).find((b) => b.text.startsWith(`${id} `)) ?? null
const rowText = (id: string) => rowBox(id)?.text ?? ''
const rowTerminalButton = (id: string) =>
  view?.findAll({ type: 'Button', text: 'Terminal' }).find((b) => String(b.props.tooltip).includes(`for ${id}:`)) ?? null

function makeProgress(overrides: Partial<AgentProgress> = {}): AgentProgress {
  const taskId = overrides.taskId ?? 'DO-01'
  return {
    dir: DIR,
    taskId,
    tasks: [taskId],
    agent: 'claude',
    workspace: taskId,
    worktreePath: `/work/workspaces/repo/claude-${taskId}`,
    terminal: 'term_567f4a07-6976-4bb0-9e94-18eb922c8adb',
    hint: 'working',
    state: 'working',
    mainAgentState: 'working',
    outcome: null,
    stateStartedAt: 1_794_924_554_000,
    receivedAt: 1_794_924_554_100,
    paneKey: 'pane-1',
    title: 'Claude Code',
    workspaceRemoved: false,
    workspaceRemovedAt: null,
    updatedAt: 1_794_924_554_100,
    ...overrides
  }
}

/** Four doing tasks on one board so all four progress hints render together. */
function fourDoingBoard(): BoardData {
  const base = MIXED.tasks.find((t) => t.id === 'DO-01')!
  return {
    ...MIXED,
    total: 5,
    counts: { proposed: 0, ready: 0, blocked: 0, doing: 4, review: 1, done: 0, paused: 0 },
    tasks: [
      { ...base, id: 'DE-01', group: 'DE', title: 'Working task', state: 'doing', assignedTo: 'claude' },
      { ...base, id: 'DE-02', group: 'DE', title: 'Attention task', state: 'doing', assignedTo: 'codex' },
      { ...base, id: 'DE-03', group: 'DE', title: 'Idle task', state: 'doing', assignedTo: 'claude' },
      { ...base, id: 'DE-04', group: 'DE', title: 'Stopped task', state: 'doing', assignedTo: 'codex' },
      { ...MIXED.tasks[0], id: 'DO-01', group: 'DO', title: 'Already in review', state: 'review', assignedTo: null }
    ]
  }
}

test('board shows working, needs attention, idle and stopped hints linked to each agent terminal, and ignores non-doing tasks', async () => {
  const board = fourDoingBoard()
  const switches: { handle: string }[] = []
  const acts: unknown[] = []
  const stored: Record<string, AgentProgress> = {
    [runStorageKey(DIR, 'DE-01')]: makeProgress({ taskId: 'DE-01', agent: 'claude', terminal: 'term_work-1', hint: 'working', state: 'working' }),
    [runStorageKey(DIR, 'DE-02')]: makeProgress({ taskId: 'DE-02', agent: 'codex', terminal: 'term_attn-2', hint: 'needs-attention', state: 'waiting', mainAgentState: 'waiting' }),
    [runStorageKey(DIR, 'DE-03')]: makeProgress({ taskId: 'DE-03', agent: 'claude', terminal: 'term_idle-3', hint: 'idle', state: 'done', mainAgentState: 'done' }),
    [runStorageKey(DIR, 'DE-04')]: makeProgress({ taskId: 'DE-04', agent: 'codex', terminal: 'term_stop-4', hint: 'stopped', state: 'done', mainAgentState: 'done', outcome: 'cancellation' }),
    // Stale entry on a task already in review: must not be shown.
    [runStorageKey(DIR, 'DO-01')]: makeProgress({ taskId: 'DO-01', agent: 'codex', terminal: 'term_old-5', hint: 'idle', state: 'done' })
  }
  const host = mockHost({
    storage: { [PROGRESS_KEY]: stored as never },
    requests: {
      'board.current': () => bound(board),
      'terminal.switch': (input) => {
        switches.push(input)
        return { ok: true }
      },
      'board.act': (input) => {
        acts.push(input)
        return { ok: false, error: { code: 'invalid_action', message: 'should not be called' } }
      }
    }
  })

  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx)

  assert.ok(rowText('DE-01').includes('agent working Terminal'), rowText('DE-01'))
  assert.ok(rowText('DE-02').includes('agent needs attention Terminal'), rowText('DE-02'))
  assert.ok(rowText('DE-03').includes('agent idle Terminal'), rowText('DE-03'))
  assert.ok(rowText('DE-04').includes('agent stopped Terminal'), rowText('DE-04'))
  assert.equal(rowText('DO-01').includes('agent idle'), false, 'review task ignores stale progress')
  assert.equal(rowTerminalButton('DO-01'), null)

  assert.equal(view.find({ type: 'Badge', text: 'agent working' })?.props.tone, 'accent')
  assert.equal(view.find({ type: 'Badge', text: 'agent needs attention' })?.props.tone, 'warning')
  assert.equal(view.find({ type: 'Badge', text: 'agent idle' })?.props.tone, 'neutral')
  assert.equal(view.find({ type: 'Badge', text: 'agent stopped' })?.props.tone, 'warning')

  // Clicking each hint's Terminal button switches to that run's terminal and never mutates Dispatch.
  await view.press(rowTerminalButton('DE-01')!)
  await view.press(rowTerminalButton('DE-02')!)
  await view.press(rowTerminalButton('DE-03')!)
  await view.press(rowTerminalButton('DE-04')!)
  assert.deepEqual(switches, [
    { handle: 'term_work-1' },
    { handle: 'term_attn-2' },
    { handle: 'term_idle-3' },
    { handle: 'term_stop-4' }
  ])
  assert.deepEqual(acts, [], 'clicking hints or terminals never calls board.act')
  assert.deepEqual(host.callsOf('storage.set'), [], 'panel never writes agentProgress storage')
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  assert.deepEqual(view.refusals, [])
})

test('live agent.progress posts update board hints and the Attention filter without touching Dispatch', async () => {
  const host = mockHost({
    requests: {
      'board.current': () => bound(MIXED)
    }
  })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx)

  assert.ok(shows('Attention (3)'), 'before agent progress: only review + 2 proposed')
  assert.equal(rowText('DO-01').includes('agent '), false)

  // working -> badge appears, Attention count stays 3.
  await view.post('agent.progress', {
    kind: 'status',
    progress: makeProgress({ taskId: 'DO-01', hint: 'working', state: 'working', updatedAt: 100 })
  })
  assert.ok(rowText('DO-01').includes('agent working Terminal'))
  assert.ok(shows('Attention (3)'))

  // blocked -> needs attention, joins Attention filter (count 4).
  await view.post('agent.progress', {
    kind: 'status',
    progress: makeProgress({ taskId: 'DO-01', hint: 'needs-attention', state: 'blocked', mainAgentState: 'blocked', updatedAt: 200 })
  })
  assert.ok(rowText('DO-01').includes('agent needs attention Terminal'))
  assert.ok(shows('Attention (4)'))
  await view.select({ label: 'Show' }, 'attention')
  assert.ok(rowBox('DO-01'), 'DO-01 appears under Attention while its agent needs attention')

  // failure -> needs attention with danger tone.
  await view.post('agent.progress', {
    kind: 'status',
    progress: makeProgress({ taskId: 'DO-01', hint: 'needs-attention', state: 'done', mainAgentState: 'done', outcome: 'failure', updatedAt: 250 })
  })
  assert.equal(view.find({ type: 'Badge', text: 'agent needs attention' })?.props.tone, 'danger')
  assert.ok(rowBox('DO-01'))

  // idle -> leaves Attention filter; visible under Not done as agent idle.
  await view.post('agent.progress', {
    kind: 'status',
    progress: makeProgress({ taskId: 'DO-01', hint: 'idle', state: 'done', mainAgentState: 'done', outcome: null, updatedAt: 300 })
  })
  assert.equal(rowBox('DO-01'), null, 'idle is not in Attention before AG-03 flags did-not-finish')
  await view.select({ label: 'Show' }, 'not-done')
  assert.ok(rowText('DO-01').includes('agent idle Terminal'))

  // stopped -> badge updates to agent stopped.
  await view.post('agent.progress', {
    kind: 'status',
    progress: makeProgress({ taskId: 'DO-01', hint: 'stopped', state: 'done', mainAgentState: 'done', outcome: 'cancellation', updatedAt: 400 })
  })
  assert.ok(rowText('DO-01').includes('agent stopped Terminal'))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
})

test('a failed terminal switch from a board row shows a dismissible error and clears when a retry succeeds', async () => {
  let switchAnswer: TerminalSwitchAnswer = {
    ok: false,
    error: {
      code: 'orca_failed',
      message: "Orca no longer has the terminal term_gone-1: the agent's tab was closed.",
      command: 'orca terminal switch --terminal term_gone-1 --json',
      detail: 'terminal_handle_stale'
    }
  }
  const host = mockHost({
    storage: {
      [PROGRESS_KEY]: {
        [runStorageKey(DIR, 'DO-01')]: makeProgress({ taskId: 'DO-01', terminal: 'term_gone-1', hint: 'stopped', state: 'done', outcome: 'cancellation' })
      } as never
    },
    requests: {
      'board.current': () => bound(MIXED),
      'terminal.switch': () => switchAnswer
    }
  })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx)

  await view.press(rowTerminalButton('DO-01')!)
  assert.ok(shows('Could not open the terminal'))
  assert.ok(showsPart("the agent's tab was closed"))
  await view.press({ text: 'Dismiss' })
  assert.equal(shows('Could not open the terminal'), false)

  // Fail again, then succeed: success clears the earlier terminal error.
  await view.press(rowTerminalButton('DO-01')!)
  assert.ok(shows('Could not open the terminal'))
  switchAnswer = { ok: true }
  await view.press(rowTerminalButton('DO-01')!)
  assert.equal(shows('Could not open the terminal'), false)
})

test('a rejected terminal.switch request shows a dismissible terminal error, and null-hint workspaceRemoved leaves board rows clean', async () => {
  const host = mockHost({
    storage: {
      [PROGRESS_KEY]: {
        [runStorageKey(DIR, 'DE-01')]: makeProgress({
          taskId: 'DE-01',
          agent: 'claude',
          terminal: 'term_err-1',
          hint: 'working',
          state: 'working'
        }),
        [runStorageKey(DIR, 'DE-02')]: makeProgress({
          taskId: 'DE-02',
          agent: 'codex',
          terminal: 'term_rem-2',
          hint: null,
          state: null,
          mainAgentState: null,
          workspaceRemoved: true,
          workspaceRemovedAt: null
        })
      } as never
    },
    requests: {
      'board.current': () => bound(fourDoingBoard()),
      'terminal.switch': () => {
        throw Object.assign(new Error('The worker timed out.'), { code: 'timeout' })
      }
    }
  })

  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx)

  assert.equal(rowText('DE-02').includes('agent '), false, 'null hint renders no board badge')
  assert.equal(rowTerminalButton('DE-02'), null, 'null hint renders no board Terminal button')

  await view.press(rowTerminalButton('DE-01')!)
  assert.ok(shows('Could not open the terminal'))
  assert.ok(showsPart('The worker timed out.'))
  await view.press({ text: 'Dismiss' })
  assert.equal(shows('Could not open the terminal'), false)
})

test('starting a fresh task.run clears any stale live agent progress overlay for that task', async () => {
  const readyTask: TaskDetail = { ...RICH_DETAIL, id: 'DE-02', state: 'ready', storedState: 'ready', assignedTo: null, workspace: null }
  const doingTask: TaskDetail = { ...RICH_DETAIL, id: 'DE-02', state: 'doing', storedState: 'doing', assignedTo: 'claude' }
  let currentTask: TaskDetail = readyTask
  let currentBoard: BoardData = {
    ...RICH,
    tasks: RICH.tasks.map((t) => (t.id === 'DE-02' ? { ...t, state: 'ready', assignedTo: null, workspace: null } : t))
  }
  const freshRun: AgentRun = {
    dir: DIR,
    taskId: 'DE-02',
    agent: 'claude',
    worktree: { id: `${REPO_ID}::/work/workspaces/repo/claude-DE-02`, path: '/work/workspaces/repo/claude-DE-02', branch: 'claude-DE-02', name: 'claude-DE-02' },
    workspace: 'DE-02',
    externalId: null,
    terminal: 'term_fresh-2',
    tasks: ['DE-02'],
    reviewGate: null,
    issueUrl: null,
    prompt: { delivery: 'submit', outcome: 'handed-to-terminal', confirmed: true },
    startedAt: 1_794_925_000_000
  }
  const host = mockHost({
    requests: {
      'board.current': () => bound(currentBoard),
      'task.show': () => ({ ok: true, task: currentTask, stamp: currentBoard.stamp }),
      'agents.installed': () => recordedHarnessList('installed'),
      'task.run': () => {
        currentTask = doingTask
        currentBoard = { ...RICH, stamp: 'stamp-2' }
        return { ok: true, run: freshRun, board: currentBoard }
      }
    }
  })

  view = await mount(panel, { host, persisted: { plugin: { screens: { [DIR]: { kind: 'task', id: 'DE-02' } } } } })
  await view.emit('workspace.changed', ctx)

  // Seed a stale live progress entry from an earlier run before relaunching DE-02.
  await view.post('agent.progress', {
    kind: 'status',
    progress: makeProgress({
      dir: `${DIR}/`,
      taskId: 'DE-02',
      agent: 'claude',
      terminal: 'term_old-2',
      hint: 'stopped',
      state: 'done',
      outcome: 'cancellation',
      updatedAt: 500
    })
  })

  await view.press({ type: 'Button', text: 'Run with Claude' })
  assert.equal(view.find({ type: 'Badge', text: 'agent stopped' }), null, 'stale live progress was cleared by fresh task.run')
  assert.equal(shows('Agent progress'), false)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
})

test('inspector shows agent progress details, hint summaries, terminal link, sequence and worktree removal', async () => {
  const switches: { handle: string }[] = []
  let switchAnswer: TerminalSwitchAnswer = { ok: true }
  const host = mockHost({
    storage: {
      [PROGRESS_KEY]: {
        [runStorageKey(DIR, 'DE-01')]: makeProgress({
          taskId: 'DE-01',
          tasks: ['DE-01', 'DE-02', 'DE-03'],
          agent: 'claude',
          terminal: 'term_seq-9',
          hint: 'idle',
          state: 'done',
          mainAgentState: 'done',
          title: 'Claude ready',
          stateStartedAt: 1_794_924_554_000,
          updatedAt: 100
        })
      } as never
    },
    requests: {
      'board.current': () => bound(RICH),
      'task.show': () => ({ ok: true, task: RICH_DETAIL, stamp: 'stamp-1' }),
      'terminal.switch': (input) => {
        switches.push(input)
        return switchAnswer
      }
    }
  })

  view = await mount(panel, { host, persisted: { plugin: { screens: { [DIR]: { kind: 'task', id: 'DE-02' } } } } })
  await view.emit('workspace.changed', ctx)

  // DE-02 is in the sequence `['DE-01', 'DE-02', 'DE-03']` and is currently `doing`.
  assert.ok(shows('Agent progress'))
  assert.ok(view.find({ type: 'Badge', text: 'agent idle' }))
  assert.ok(shows('claude is idle (not finished). Task stays doing until Dispatch finishes it.'))
  assert.ok(shows('term_seq-9'))
  assert.ok(shows('Claude ready'))
  assert.ok(shows('DE-01 → DE-02 → DE-03'))
  assert.ok(view.find({ type: 'RelativeTime' }))

  await view.press({ type: 'Button', text: 'Open terminal' })
  assert.deepEqual(switches, [{ handle: 'term_seq-9' }])

  // Live update to waiting + workspaceRemoved shows both warning and timestamp.
  await view.post('agent.progress', {
    kind: 'workspace-removed',
    progress: makeProgress({
      taskId: 'DE-01',
      tasks: ['DE-01', 'DE-02', 'DE-03'],
      agent: 'claude',
      terminal: 'term_seq-9',
      hint: 'needs-attention',
      state: 'waiting',
      mainAgentState: 'waiting',
      workspaceRemoved: true,
      workspaceRemovedAt: 1_794_924_600_000,
      updatedAt: 200
    })
  })
  assert.ok(view.find({ type: 'Badge', text: 'agent needs attention' }))
  assert.ok(shows('claude is waiting for input.'))
  assert.ok(showsPart('Worktree removed'))

  // Error from Open terminal shows inline in the inspector and dismisses cleanly.
  switchAnswer = {
    ok: false,
    error: { code: 'orca_failed', message: "Orca no longer has the terminal term_seq-9: the agent's tab was closed.", detail: 'terminal_handle_stale' }
  }
  await view.press({ type: 'Button', text: 'Open terminal' })
  assert.ok(shows('Could not open the terminal'))
  assert.ok(showsPart("the agent's tab was closed"))
  await view.press({ text: 'Dismiss' })
  assert.equal(shows('Could not open the terminal'), false)

  // workspaceRemoved with null hint still renders the worktree-removed note in the inspector.
  await view.post('agent.progress', {
    kind: 'workspace-removed',
    progress: makeProgress({
      taskId: 'DE-01',
      tasks: ['DE-01', 'DE-02', 'DE-03'],
      agent: 'claude',
      terminal: 'term_seq-9',
      hint: null,
      state: null,
      mainAgentState: null,
      workspaceRemoved: true,
      workspaceRemovedAt: 1_794_924_700_000,
      updatedAt: 300
    })
  })
  assert.ok(view.find({ type: 'Badge', text: 'worktree removed' }))
  assert.ok(shows('No agent status was reported before the worktree was removed.'))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  assert.deepEqual(view.refusals, [])
})

test('worker events flow through plugin storage into the mounted panel without ever calling dispatch', async () => {
  const box = await sandbox()
  const boardDir = await box.dir('board')
  const wtPath = await box.dir('workspaces', 'repo', 'claude-DO-01')
  const board = recordedBoard(LIST_MIXED, STATUS_MIXED, boardDir, 'stamp-1')
  const run: AgentRun = {
    dir: boardDir,
    taskId: 'DO-01',
    agent: 'claude',
    worktree: { id: `${REPO_ID}::${wtPath}`, path: wtPath, branch: 'claude-DO-01', name: 'claude-DO-01' },
    workspace: 'DO-01',
    externalId: `orca:${REPO_ID}::${wtPath}`,
    terminal: 'term_live-1',
    tasks: ['DO-01'],
    reviewGate: null,
    issueUrl: null,
    prompt: { delivery: 'submit', outcome: 'handed-to-terminal', confirmed: true },
    startedAt: 1_700_000_000_000
  }

  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    storage: { [RUNS_KEY]: { [runStorageKey(boardDir, 'DO-01')]: run } as never },
    requests: {
      'board.current': () => bound(board),
      'setup.check': () => recordedReport(),
      'agents.installed': () => recordedHarnessList('installed')
    }
  })
  const worker = await mountWorker(workerMain, { host })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx)

  const emitStatus = (over: Partial<AgentStatusEvent>) =>
    worker.emit('agent.status.changed', {
      workspaceId: `${REPO_ID}::${wtPath}`,
      paneKey: 'pane-1',
      terminalId: 'term_live-1',
      title: 'Claude Code',
      state: 'working',
      receivedAt: 10_000,
      mainAgent: { state: 'working', stateStartedAt: 9_900 },
      ...over
    })

  // Foreign workspace event: ignored by worker and never shown on board.
  await emitStatus({ workspaceId: `${REPO_ID}::/work/other/main`, terminalId: 'term_other' })
  await view.settled()
  assert.equal(rowText('DO-01').includes('agent '), false)

  // working -> appears on board through shared plugin storage; repeat spinner is dropped.
  await emitStatus({ state: 'working', mainAgent: { state: 'working', stateStartedAt: 1_000 } })
  await emitStatus({ state: 'working', title: 'Spinner 2', mainAgent: { state: 'working', stateStartedAt: 1_000 }, receivedAt: 10_100 })
  await view.settled()
  assert.ok(rowText('DO-01').includes('agent working Terminal'))

  // waiting -> updates to needs attention and joins Attention filter.
  await emitStatus({ state: 'waiting', mainAgent: { state: 'waiting', stateStartedAt: 2_000 }, receivedAt: 20_000 })
  await view.settled()
  assert.ok(rowText('DO-01').includes('agent needs attention Terminal'))
  assert.ok(shows('Attention (4)'))

  // bare done -> updates to idle (not finished).
  await emitStatus({ state: 'done', mainAgent: { state: 'done', stateStartedAt: 3_000 }, receivedAt: 30_000 })
  await view.settled()
  assert.ok(rowText('DO-01').includes('agent idle Terminal'))
  assert.ok(shows('Attention (3)'))

  // cancellation -> updates to stopped.
  await emitStatus({ state: 'done', mainAgent: { state: 'done', outcome: 'cancellation', stateStartedAt: 4_000 }, receivedAt: 40_000 })
  await view.settled()
  assert.ok(rowText('DO-01').includes('agent stopped Terminal'))

  // ADR 0003: never ran dispatch or touched dispatch.json.
  assert.deepEqual(await box.dispatchCalls(), [])
  assert.deepEqual(await box.orcaCalls(), [])
  assert.deepEqual(worker.refusals, [])
  assert.deepEqual(view.refusals, [])
  assert.deepEqual(view.errors, [])
  await worker.deactivate()
})

test('storage updates from the worker clear stale live overlay entries so storage stays authoritative', async () => {
  const box = await sandbox()
  const boardDir = await box.dir('board')
  const wtPath = await box.dir('workspaces', 'repo', 'claude-DO-01')
  const board = recordedBoard(LIST_MIXED, STATUS_MIXED, boardDir, 'stamp-1')
  const run: AgentRun = {
    dir: boardDir,
    taskId: 'DO-01',
    agent: 'claude',
    worktree: { id: `${REPO_ID}::${wtPath}`, path: wtPath, branch: 'claude-DO-01', name: 'claude-DO-01' },
    workspace: 'DO-01',
    externalId: null,
    terminal: 'term_live-2',
    tasks: ['DO-01'],
    reviewGate: null,
    issueUrl: null,
    prompt: { delivery: 'submit', outcome: 'handed-to-terminal', confirmed: true },
    startedAt: 1_700_000_000_000
  }
  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    storage: { [RUNS_KEY]: { [runStorageKey(boardDir, 'DO-01')]: run } as never },
    requests: {
      'board.current': () => bound(board),
      'setup.check': () => recordedReport(),
      'agents.installed': () => recordedHarnessList('installed')
    }
  })

  const worker = await mountWorker(workerMain, { host })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx)

  // Seed a live overlay with a higher timestamp than real wall-clock, then let the worker write storage.
  await view.post('agent.progress', {
    kind: 'status',
    progress: makeProgress({
      dir: boardDir,
      taskId: 'DO-01',
      worktreePath: wtPath,
      hint: 'stopped',
      state: 'done',
      outcome: 'cancellation',
      updatedAt: 9_999_999_999_999
    })
  })
  assert.ok(rowText('DO-01').includes('agent stopped Terminal'))

  await worker.emit('agent.status.changed', {
    workspaceId: `${REPO_ID}::${wtPath}`,
    paneKey: 'pane-2',
    terminalId: 'term_live-2',
    state: 'working',
    receivedAt: 10_000,
    mainAgent: { state: 'working', stateStartedAt: 9_000 }
  })
  await view.settled()
  assert.ok(rowText('DO-01').includes('agent working Terminal'), 'storage.onDidChange cleared stale live overlay so worker storage took effect')
  assert.deepEqual(await box.dispatchCalls(), [])
  await worker.deactivate()
})

test('board and inspector render dead, stalled and did-not-finish flags and include them in Attention', async () => {
  const board = fourDoingBoard()
  const switches: { handle: string }[] = []
  const stored: Record<string, AgentProgress> = {
    [runStorageKey(DIR, 'DE-01')]: makeProgress({
      taskId: 'DE-01',
      agent: 'claude',
      terminal: 'term_dead-1',
      hint: null,
      state: null,
      mainAgentState: null,
      check: {
        flag: 'dead',
        reason: "claude's terminal was closed while this task is still doing.",
        flaggedAt: 1_794_924_600_000,
        lastOutputAt: 1_794_924_500_000,
        checkedAt: 1_794_924_600_000,
        terminalConnected: false,
        worktreePresent: true
      }
    }),
    [runStorageKey(DIR, 'DE-02')]: makeProgress({
      taskId: 'DE-02',
      agent: 'codex',
      terminal: 'term_stall-2',
      hint: 'working',
      state: 'working',
      check: {
        flag: 'stalled',
        reason: 'codex is still working with no new output for over 5 min.',
        flaggedAt: 1_794_924_700_000,
        lastOutputAt: 1_794_924_300_000,
        checkedAt: 1_794_924_700_000,
        terminalConnected: true,
        worktreePresent: true
      }
    }),
    [runStorageKey(DIR, 'DE-03')]: makeProgress({
      taskId: 'DE-03',
      agent: 'claude',
      terminal: 'term_dnf-3',
      hint: 'idle',
      state: 'done',
      mainAgentState: 'done',
      check: {
        flag: 'did-not-finish',
        reason: 'claude is idle while this task is still doing.',
        flaggedAt: 1_794_924_800_000,
        lastOutputAt: 1_794_924_780_000,
        checkedAt: 1_794_924_800_000,
        terminalConnected: true,
        worktreePresent: true
      }
    }),
    [runStorageKey(DIR, 'DE-04')]: makeProgress({
      taskId: 'DE-04',
      agent: 'codex',
      terminal: 'term_ok-4',
      hint: 'working',
      state: 'working',
      check: null
    })
  }
  const host = mockHost({
    storage: { [PROGRESS_KEY]: stored as never },
    requests: {
      'board.current': () => bound(board),
      'task.show': ({ id }) => ({
        ok: true,
        task: { ...RICH_DETAIL, id, state: 'doing', storedState: 'doing', assignedTo: id === 'DE-02' ? 'codex' : 'claude' },
        stamp: 'stamp-1'
      }),
      'terminal.switch': (input) => {
        switches.push(input)
        return { ok: true }
      }
    }
  })

  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx)

  assert.ok(rowText('DE-01').includes('agent dead'), rowText('DE-01'))
  assert.equal(rowTerminalButton('DE-01'), null, 'dead terminal hides the Terminal link button')
  assert.ok(rowText('DE-02').includes('agent stalled Terminal'), rowText('DE-02'))
  assert.ok(rowText('DE-03').includes('did not finish Terminal'), rowText('DE-03'))
  assert.ok(rowText('DE-04').includes('agent working Terminal'), rowText('DE-04'))

  assert.equal(view.find({ type: 'Badge', text: 'agent dead' })?.props.tone, 'danger')
  assert.equal(view.find({ type: 'Badge', text: 'agent stalled' })?.props.tone, 'warning')
  assert.equal(view.find({ type: 'Badge', text: 'did not finish' })?.props.tone, 'warning')

  // Attention includes the 1 review task (DO-01) plus all 3 flagged tasks (DE-01, DE-02, DE-03), not healthy DE-04.
  assert.ok(shows('Attention (4)'))
  await view.select({ label: 'Show' }, 'attention')
  assert.ok(rowBox('DE-01'))
  assert.ok(rowBox('DE-02'))
  assert.ok(rowBox('DE-03'))
  assert.equal(rowBox('DE-04'), null)

  // Live check update clears stalled on DE-02 -> drops back to working and leaves Attention.
  await view.post('agent.progress', {
    kind: 'check',
    progress: makeProgress({
      taskId: 'DE-02',
      agent: 'codex',
      terminal: 'term_stall-2',
      hint: 'working',
      state: 'working',
      check: {
        flag: null,
        reason: null,
        flaggedAt: null,
        lastOutputAt: 1_794_924_900_000,
        checkedAt: 1_794_924_910_000,
        terminalConnected: true,
        worktreePresent: true
      },
      updatedAt: 1_794_924_910_000
    })
  })
  assert.ok(shows('Attention (3)'))
  assert.equal(rowBox('DE-02'), null)

  // Open inspector on flagged DE-03 (did not finish): shows flag badge, reason, last state, and Open terminal.
  await view.press({ type: 'Link', text: 'Idle task' })
  assert.ok(view.find({ type: 'Badge', text: 'did not finish' }))
  assert.ok(shows('claude is idle while this task is still doing.'))
  assert.ok(shows('agent idle'))
  assert.ok(showsPart('Last output'))
  await view.press({ type: 'Button', text: 'Open terminal' })
  assert.deepEqual(switches, [{ handle: 'term_dnf-3' }])

  // Back to board, open inspector on dead DE-01: shows danger badge, reason, and no Open terminal button.
  await view.press({ type: 'Button', text: '← Back to board' })
  await view.press({ type: 'Link', text: 'Working task' })
  assert.ok(view.find({ type: 'Badge', text: 'agent dead' }))
  assert.ok(shows("claude's terminal was closed while this task is still doing."))
  assert.equal(view.find({ type: 'Button', text: 'Open terminal' }), null)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
})

test('worker health checks flow through shared plugin storage into the mounted panel and Attention filter', async () => {
  const box = await sandbox()
  const boardDir = await box.dir('board')
  const repoDir = await box.dir('board', 'repo')
  const wtPath = await box.dir('workspaces', 'repo', 'claude-DO-01')
  const board = recordedBoard(LIST_MIXED, STATUS_MIXED, boardDir, 'stamp-1')
  await writeBoard(boardDir, repoDir, { list: LIST_MIXED, status: STATUS_MIXED })
  await box.orcaAnswers({ worktrees: [worktreeRow(REPO_ID, wtPath, 'claude-DO-01', 'claude-DO-01')] })
  await orcaTerminalShowAnswer(
    box,
    'term_e2e-1',
    recordedTerminalShow({ handle: 'term_e2e-1', worktreePath: wtPath, lastOutputAt: Date.now() - 1_000 })
  )

  const run: AgentRun = {
    dir: boardDir,
    taskId: 'DO-01',
    agent: 'claude',
    worktree: { id: `${REPO_ID}::${wtPath}`, path: wtPath, branch: 'claude-DO-01', name: 'claude-DO-01' },
    workspace: 'DO-01',
    externalId: `orca:${REPO_ID}::${wtPath}`,
    terminal: 'term_e2e-1',
    tasks: ['DO-01'],
    reviewGate: null,
    issueUrl: null,
    prompt: { delivery: 'supported', outcome: 'turn_started', confirmed: true },
    startedAt: Date.now() - 60_000
  }
  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    storage: { [RUNS_KEY]: { [runStorageKey(boardDir, 'DO-01')]: run } as never },
    requests: {
      'board.current': () => bound(board),
      'setup.check': () => recordedReport(),
      'agents.installed': () => recordedHarnessList('installed')
    }
  })

  const worker = await mountWorker(workerMain, { host })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx)

  // Bare done -> agent idle (Attention stays at 3).
  await worker.emit('agent.status.changed', {
    workspaceId: `${REPO_ID}::${wtPath}`,
    paneKey: 'pane-e2e',
    terminalId: 'term_e2e-1',
    state: 'done',
    receivedAt: Date.now(),
    mainAgent: { state: 'done', stateStartedAt: Date.now() - 500 }
  })
  await view.settled()
  assert.ok(rowText('DO-01').includes('agent idle Terminal'))
  assert.ok(shows('Attention (3)'))

  // Health check sees DO-01 is still doing while idle -> flags did-not-finish and joins Attention (4).
  await worker.request('agent.check', { dir: boardDir })
  await view.settled()
  assert.ok(rowText('DO-01').includes('did not finish Terminal'))
  assert.ok(shows('Attention (4)'))

  // Removing the worktree triggers an immediate dead check -> badge turns danger and hides Terminal button.
  await box.orcaAnswers({ worktrees: [] })
  await orcaTerminalShowAnswer(box, 'term_e2e-1', HEALTH_TERMINAL_SHOW.stale_handle)
  await worker.emit('workspace.removed', {
    workspaceId: `${REPO_ID}::${wtPath}`,
    kind: 'worktree',
    path: wtPath
  })
  await view.settled()
  assert.ok(rowText('DO-01').includes('agent dead'))
  assert.equal(rowTerminalButton('DO-01'), null)
  assert.ok(shows('Attention (4)'))

  // Read-only Dispatch calls only (never mutated dispatch.json).
  for (const call of await box.dispatchCalls()) {
    assert.ok((call.split(' | ')[1] ?? '').startsWith('list '), `unexpected dispatch call: ${call}`)
  }
  assert.deepEqual(worker.refusals, [])
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await worker.deactivate()
})

test('re-attaching a stale handle updates the mounted panel Terminal link without flagging dead', async () => {
  const box = await sandbox()
  const boardDir = await box.dir('board')
  const repoDir = await box.dir('board', 'repo')
  const wtPath = await box.dir('workspaces', 'repo', 'claude-DO-01')
  const board = recordedBoard(LIST_MIXED, STATUS_MIXED, boardDir, 'stamp-1')
  await writeBoard(boardDir, repoDir, { list: LIST_MIXED, status: STATUS_MIXED })
  await box.orcaAnswers({
    worktrees: [worktreeRow(REPO_ID, wtPath, 'claude-DO-01', 'claude-DO-01')],
    terminals: [
      {
        handle: 'term_reissued-2',
        worktreeId: `${REPO_ID}::${wtPath}`,
        worktreePath: wtPath,
        title: 'Claude Code',
        connected: true,
        writable: true,
        orphaned: false,
        agentIdentity: 'claude',
        lastOutputAt: Date.now() - 1_000
      }
    ]
  })
  await orcaTerminalShowAnswer(box, 'term_stale-1', HEALTH_TERMINAL_SHOW.stale_handle)

  const run: AgentRun = {
    dir: boardDir,
    taskId: 'DO-01',
    agent: 'claude',
    worktree: { id: `${REPO_ID}::${wtPath}`, path: wtPath, branch: 'claude-DO-01', name: 'claude-DO-01' },
    workspace: 'DO-01',
    externalId: `orca:${REPO_ID}::${wtPath}`,
    terminal: 'term_stale-1',
    tasks: ['DO-01'],
    reviewGate: null,
    issueUrl: null,
    prompt: { delivery: 'supported', outcome: 'turn_started', confirmed: true },
    startedAt: Date.now() - 60_000
  }
  const switches: { handle: string }[] = []
  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    storage: { [RUNS_KEY]: { [runStorageKey(boardDir, 'DO-01')]: run } as never },
    requests: {
      'board.current': () => bound(board),
      'setup.check': () => recordedReport(),
      'agents.installed': () => recordedHarnessList('installed'),
      'terminal.switch': (input) => {
        switches.push(input)
        return { ok: true }
      }
    }
  })

  const worker = await mountWorker(workerMain, { host })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx)

  await worker.emit('agent.status.changed', {
    workspaceId: `${REPO_ID}::${wtPath}`,
    paneKey: 'pane-1',
    terminalId: 'term_stale-1',
    state: 'working',
    receivedAt: Date.now(),
    mainAgent: { state: 'working', stateStartedAt: Date.now() - 1_000 }
  })
  await view.settled()
  assert.ok(rowText('DO-01').includes('agent working Terminal'))

  // Health check hits terminal_handle_stale, finds term_reissued-2 in the worktree, and updates the panel link.
  await worker.request('agent.check', { dir: boardDir })
  await view.settled()
  assert.ok(rowText('DO-01').includes('agent working Terminal'), 're-attached agent stays working, not dead')
  assert.ok(shows('Attention (3)'), 're-attached healthy agent does not enter Attention')
  await view.press(rowTerminalButton('DO-01')!)
  assert.deepEqual(switches, [{ handle: 'term_reissued-2' }], 'Terminal button uses the new re-attached handle')
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await worker.deactivate()
})

test('a did-not-finish task offers Finish and Send back in the inspector; each goes through its worker request', async () => {
  const board = fourDoingBoard()
  const acts: unknown[] = []
  const sendBacks: unknown[] = []
  let sendBackAnswer: SendBackAnswer = { ok: true, taskId: 'DE-03', agent: 'claude', terminal: 'term_dnf-3', confirmed: true, stage: 'turn_started' }
  const dnf = (taskId: string, terminal: string, terminalConnected: boolean) =>
    makeProgress({
      taskId,
      agent: 'claude',
      terminal,
      hint: 'idle',
      state: 'done',
      mainAgentState: 'done',
      check: {
        flag: 'did-not-finish',
        reason: 'claude is idle while this task is still doing.',
        flaggedAt: 1_794_924_800_000,
        lastOutputAt: 1_794_924_780_000,
        checkedAt: 1_794_924_800_000,
        terminalConnected,
        worktreePresent: true
      }
    })
  const host = mockHost({
    storage: {
      [PROGRESS_KEY]: {
        [runStorageKey(DIR, 'DE-03')]: dnf('DE-03', 'term_dnf-3', true),
        [runStorageKey(DIR, 'DE-01')]: makeProgress({ taskId: 'DE-01', terminal: 'term_ok-1' })
      } as never
    },
    requests: {
      'board.current': () => bound(board),
      'task.show': ({ id }) => ({ ok: true, task: { ...RICH_DETAIL, id, state: 'doing', storedState: 'doing', assignedTo: 'claude' }, stamp: 'stamp-1' }),
      'board.act': (input) => {
        acts.push(input)
        return { ok: false, error: { code: 'invalid_state', message: 'stub refusal', command: 'dispatch finish DE-03 --actor user --json' } }
      },
      'agent.sendBack': (input) => {
        sendBacks.push(input)
        return sendBackAnswer
      }
    }
  })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx)

  // A healthy working task has no such offer.
  await view.press({ type: 'Link', text: 'Working task' })
  assert.equal(view.find({ type: 'Button', text: 'Send back' }), null)
  await view.press({ type: 'Button', text: '← Back to board' })

  await view.press({ type: 'Link', text: 'Idle task' })
  assert.ok(showsPart('send claude back to carry on and finish it itself'))
  const sendBack = view.find({ type: 'Button', text: 'Send back' })
  assert.ok(sendBack)
  assert.ok(String(sendBack?.props.tooltip).includes('orca terminal send --terminal term_dnf-3'))

  await view.press({ type: 'Button', text: 'Send back' })
  assert.deepEqual(sendBacks, [{ dir: DIR, id: 'DE-03' }])
  assert.ok(shows('Sent claude back to DE-03: it started working on it.'))
  assert.deepEqual(acts, [], 'Send back never runs a Dispatch action')

  sendBackAnswer = { ok: false, error: { code: 'terminal_not_writable', message: "claude's terminal is closed, so nothing was sent." } }
  await view.press({ type: 'Button', text: 'Send back' })
  assert.ok(shows("claude's terminal is closed, so nothing was sent."))

  // The section's Finish is the same `board.act` finish as the lifecycle button (the last of the two).
  const finishes = view.findAll({ type: 'Button', text: 'Finish' })
  assert.equal(finishes.length, 2)
  await view.press(finishes[1])
  assert.deepEqual(acts, [{ dir: DIR, action: { kind: 'finish', id: 'DE-03' } }])
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
})
