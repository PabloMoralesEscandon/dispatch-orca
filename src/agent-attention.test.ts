// AG-04 / DO-08: desktop notifications when a launched agent needs attention (a `blocked`/`waiting`
// event, or a dead/stalled/did-not-finish health flag), once per change, and `agent.sendBack`
// typing a nudge into a did-not-finish agent's terminal with `orca terminal send`. No path here
// runs a mutating dispatch command (ADR 0003).
import { afterEach, assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker.ts'
import { HEALTH_CHECK_INTERVAL_MS, healthTesting, RUNS_KEY, STALL_THRESHOLD_MS } from './worker.ts'
import { flagNotice, sendBackError, sendBackRun, sendBackText, SEND_BACK_WAIT_S, statusNotice } from './agent-attention.ts'
import { runStorageKey, type AgentStatusEvent, type TrackedRun } from './agent-events.ts'
import { HEALTH_REPO_ID, recordedTerminalShow } from './fixtures-agent-health.ts'
import { SHOW_RICH } from './fixtures-actions.ts'
import { RUN_ORCA } from './fixtures-run.ts'
import type { AgentHealthCheck, AgentProgress, AgentRun, SendBackAnswer } from './protocol.ts'
import { answerWith, orcaAnswerWith, orcaTerminalShowAnswer, sandbox, worktreeRow, writeBoard } from './test-stubs.ts'

afterEach(() => {
  healthTesting.intervalMs = HEALTH_CHECK_INTERVAL_MS
  healthTesting.stallThresholdMs = STALL_THRESHOLD_MS
  healthTesting.now = () => Date.now()
})

const BASE_TIME = 1_795_761_000_000

function progress(overrides: Partial<AgentProgress> = {}): AgentProgress {
  return {
    dir: '/b',
    taskId: 'DE-01',
    tasks: ['DE-01'],
    agent: 'claude',
    workspace: 'DE-01',
    worktreePath: '/w/claude-DE-01',
    terminal: 'term_a',
    hint: 'working',
    state: 'working',
    mainAgentState: 'working',
    outcome: null,
    stateStartedAt: 1,
    receivedAt: 2,
    paneKey: 'pane-1',
    title: null,
    workspaceRemoved: false,
    workspaceRemovedAt: null,
    updatedAt: 2,
    ...overrides
  }
}

function check(flag: AgentHealthCheck['flag'], reason: string | null = null): AgentHealthCheck {
  return { flag, reason, flaggedAt: flag ? 10 : null, lastOutputAt: 5, checkedAt: 10, terminalConnected: true, worktreePresent: true }
}

test('statusNotice notifies on entering needs-attention only, not on repeats inside it or on other hints', () => {
  const working = progress()
  const blocked = progress({ hint: 'needs-attention', state: 'blocked', mainAgentState: 'blocked' })
  const waiting = progress({ hint: 'needs-attention', state: 'waiting', mainAgentState: 'waiting' })
  const failed = progress({ hint: 'needs-attention', state: 'done', outcome: 'failure' })

  assert.deepEqual(statusNotice(working, blocked), { title: 'DE-01: agent needs attention', body: 'claude is blocked and needs attention.' })
  assert.deepEqual(statusNotice(undefined, waiting), { title: 'DE-01: agent needs attention', body: 'claude is waiting for input.' })
  assert.equal(statusNotice(progress({ hint: 'idle' }), failed)?.body, 'claude reported a failure and needs attention.')
  assert.equal(statusNotice(blocked, waiting), null, 'blocked -> waiting is the same call for attention')
  assert.equal(statusNotice(blocked, working), null)
  assert.equal(statusNotice(working, progress({ hint: 'idle', state: 'done' })), null, 'idle is left to the did-not-finish flag')
  assert.equal(statusNotice(working, progress({ hint: 'stopped', outcome: 'cancellation' })), null)
  // A record from an earlier run's terminal does not count as "already notified".
  assert.ok(statusNotice({ ...blocked, terminal: 'term_old' }, waiting))
})

test('flagNotice notifies once when a flag is raised or changes, never when it stays or clears', () => {
  const dnf = progress({ hint: 'idle', check: check('did-not-finish', 'claude is idle while this task is still doing.') })
  assert.deepEqual(flagNotice(null, dnf), {
    title: 'DE-01: did not finish',
    body: 'claude is idle while this task is still doing. Finish it or send the agent back from the Dispatch panel.'
  })
  assert.equal(flagNotice('did-not-finish', dnf), null)
  assert.deepEqual(flagNotice('did-not-finish', progress({ check: check('dead', "claude's terminal is gone while this task is still doing.") })), {
    title: 'DE-01: agent dead',
    body: "claude's terminal is gone while this task is still doing."
  })
  assert.equal(flagNotice(null, progress({ check: check('stalled') }))?.title, 'DE-01: agent stalled')
  assert.equal(flagNotice('stalled', progress({ check: check(null) })), null)
  assert.equal(flagNotice(null, progress({ check: null })), null)
})

test('sendBackText, sendBackRun and sendBackError', () => {
  const text = sendBackText({ id: 'DE-02', agent: 'claude', dir: '/Users/me/board' })
  assert.ok(!text.includes('\n'), 'one line, so no newline submits half of it')
  assert.ok(text.includes('dispatch finish DE-02 --actor claude'), text)
  assert.ok(text.includes('dispatch commit add DE-02 <sha> --actor claude'), text)
  assert.ok(text.includes('/Users/me/board'), text)

  const run = (o: Partial<TrackedRun>): TrackedRun => ({
    dir: '/b',
    taskId: 'DE-01',
    agent: 'claude',
    workspace: 'DE-01',
    terminal: 'term_a',
    tasks: ['DE-01'],
    startedAt: 1,
    worktree: { path: '/w/a' },
    ...o
  })
  const old = run({ terminal: 'term_old', startedAt: 1 })
  const seq = run({ taskId: 'DE-01', tasks: ['DE-01', 'DE-02'], terminal: 'term_seq', startedAt: 5 })
  const other = run({ dir: '/other', taskId: 'DE-02', terminal: 'term_other', startedAt: 9 })
  assert.equal(sendBackRun('/b', 'DE-01', [old, seq, other])?.terminal, 'term_seq', 'the newest run that covers the task')
  assert.equal(sendBackRun('/b/', 'DE-02', [old, seq, other])?.terminal, 'term_seq', 'a --sequence run covers its later tasks')
  assert.equal(sendBackRun('/b', 'DE-09', [old, seq, other]), null)
  const codex = run({ agent: 'codex', terminal: 'term_codex', startedAt: 7 })
  assert.equal(sendBackRun('/b', 'DE-01', [old, seq, codex])?.terminal, 'term_codex', 'newest of any agent without an assignee')
  assert.equal(sendBackRun('/b', 'DE-01', [old, seq, codex], 'claude')?.terminal, 'term_seq', "skips another agent's run, as the hints do")
  assert.equal(sendBackRun('/b', 'DE-01', [codex], 'claude'), null)

  assert.ok(sendBackError({ code: 'orca_failed', orcaCode: 'terminal_not_writable', message: 'x' }, 'codex').message.startsWith("codex's terminal is closed"))
  assert.ok(sendBackError({ code: 'orca_failed', orcaCode: 'agent_prompt_blocked', message: 'x' }, 'codex').message.includes('permission or trust prompt'))
  assert.equal(sendBackError({ code: 'timeout', message: 'took too long' }, '').message, 'Could not send The agent back: took too long')
})

function makeRun(dir: string, taskId: string, wtPath: string, overrides: Partial<AgentRun> = {}): AgentRun {
  return {
    dir,
    taskId,
    agent: 'claude',
    worktree: { id: `${HEALTH_REPO_ID}::${wtPath}`, path: wtPath, branch: `claude-${taskId}`, name: `claude-${taskId}` },
    workspace: taskId,
    externalId: `orca:${HEALTH_REPO_ID}::${wtPath}`,
    terminal: `term_${taskId.toLowerCase()}`,
    tasks: [taskId],
    reviewGate: null,
    issueUrl: null,
    prompt: { delivery: 'supported', outcome: 'turn_started', confirmed: true },
    startedAt: BASE_TIME - 600_000,
    ...overrides
  }
}

function listDoc(repo: string, tasks: { id: string; state: string; assignedTo: string | null }[]) {
  const states = { proposed: 0, ready: 0, blocked: 0, doing: 0, review: 0, done: 0, paused: 0 }
  for (const t of tasks) states[t.state as keyof typeof states]++
  return {
    schema_version: 1,
    command: 'list',
    board: { name: 'Dispatch', repo_path: repo, groups: [{ id: 'DE', name: 'Development', prefix: 'DE', description: '' }] },
    query: { task_id: null, group: null, include_done: true, states: [] },
    summary: { total: tasks.length, returned: tasks.length, states, agents: { enabled: 0, archived: 0, with_current_task: 0 }, workspaces: { active: 0, removed: 0 } },
    tasks: tasks.map((t) => ({
      id: t.id,
      title: `Task ${t.id}`,
      description: '',
      group: 'DE',
      state: t.state,
      stored_state: t.state,
      requires_review: false,
      priority: 0,
      assigned_to: t.assignedTo,
      started_by: t.assignedTo,
      completed_by: null,
      depends_on: [],
      blocked_by: [],
      blocks: [],
      commits: [],
      issue: null,
      workspace: null
    })),
    warnings: []
  }
}

function assertReadOnlyDispatch(calls: readonly string[]): void {
  for (const c of calls) {
    const cmd = c.split(' | ')[1] ?? ''
    assert.ok(cmd.startsWith('list ') || cmd.startsWith('status ') || cmd.startsWith('show '), `no mutating dispatch command (got: ${c})`)
  }
}

const notices = (host: { callsOf(method: string): unknown[] }) => host.callsOf('notifications.show') as { title: string; body?: string }[]

test('worker notifies when a launched agent needs attention and when the health check flags it, once per change', async () => {
  const box = await sandbox()
  const dir = await box.dir('board')
  const repo = await box.dir('board', 'repo')
  const wt = await box.dir('workspaces', 'repo', 'claude-DE-01')
  const foreign = await box.dir('workspaces', 'repo', 'someone-else')
  await writeBoard(dir, repo, { list: listDoc(repo, [{ id: 'DE-01', state: 'doing', assignedTo: 'claude' }]) })
  await box.orcaAnswers({ worktrees: [worktreeRow(HEALTH_REPO_ID, wt, 'claude-DE-01', 'claude-DE-01')] })
  await orcaTerminalShowAnswer(box, 'term_de-01', recordedTerminalShow({ handle: 'term_de-01', worktreePath: wt, lastOutputAt: BASE_TIME - 1_000 }))
  healthTesting.now = () => BASE_TIME

  const run = makeRun(dir, 'DE-01', wt)
  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    storage: { [RUNS_KEY]: { [runStorageKey(dir, 'DE-01')]: run } as never },
    results: { 'notifications.show': { delivered: true } }
  })
  const worker = await mountWorker(main, { host })
  const emit = (state: AgentStatusEvent['state'], started: number, opts: { path?: string; terminalId?: string } = {}) =>
    worker.emit('agent.status.changed', {
      workspaceId: `${HEALTH_REPO_ID}::${opts.path ?? wt}`,
      paneKey: 'pane-1',
      terminalId: opts.terminalId ?? 'term_de-01',
      state,
      receivedAt: started + 10,
      mainAgent: { state, stateStartedAt: started }
    })

  await emit('working', BASE_TIME - 5_000)
  assert.deepEqual(notices(host), [], 'working does not notify')

  await emit('blocked', BASE_TIME - 4_000)
  assert.deepEqual(notices(host), [{ title: 'DE-01: agent needs attention', body: 'claude is blocked and needs attention.' }])
  await emit('blocked', BASE_TIME - 4_000)
  await emit('waiting', BASE_TIME - 3_500)
  assert.equal(notices(host).length, 1, 'a repeat, and blocked -> waiting, do not notify again')

  // Foreign workspaces and terminals never notify.
  await emit('blocked', BASE_TIME - 3_400, { path: foreign, terminalId: 'term_someone' })
  assert.equal(notices(host).length, 1)

  // The agent goes idle: no notification from the event; the health check flags did-not-finish and notifies once.
  await emit('done', BASE_TIME - 3_000)
  assert.equal(notices(host).length, 1)
  await worker.request('agent.check', { dir })
  assert.equal(notices(host).length, 2)
  assert.equal(notices(host)[1].title, 'DE-01: did not finish')
  healthTesting.now = () => BASE_TIME + 30_000
  await worker.request('agent.check', { dir })
  assert.equal(notices(host).length, 2, 'an unchanged flag does not notify again')

  // The terminal closes: dead is a new flag, so one more notification.
  await orcaTerminalShowAnswer(box, 'term_de-01', recordedTerminalShow({ handle: 'term_de-01', worktreePath: wt, connected: false, lastOutputAt: BASE_TIME - 1_000 }))
  await worker.request('agent.check', { dir })
  assert.equal(notices(host).length, 3)
  assert.equal(notices(host)[2].title, 'DE-01: agent dead')

  assertReadOnlyDispatch(await box.dispatchCalls())
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('worker skips notifications without the notifications:show grant and still tracks progress', async () => {
  const box = await sandbox()
  const dir = await box.dir('board')
  const wt = await box.dir('workspaces', 'repo', 'claude-DE-01')
  const run = makeRun(dir, 'DE-01', wt)
  const host = mockHost({
    capabilities: ['settings:own', 'storage:own', 'workspace:read', 'workspace:write', 'agent:read'],
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    storage: { [RUNS_KEY]: { [runStorageKey(dir, 'DE-01')]: run } as never }
  })
  const worker = await mountWorker(main, { host })
  await worker.emit('agent.status.changed', {
    workspaceId: `${HEALTH_REPO_ID}::${wt}`,
    paneKey: 'pane-1',
    terminalId: 'term_de-01',
    state: 'blocked',
    receivedAt: 20,
    mainAgent: { state: 'blocked', stateStartedAt: 10 }
  })
  const progressed = (await worker.request('agent.progress', { dir })) as { progress: Record<string, AgentProgress> }
  assert.equal(progressed.progress[runStorageKey(dir, 'DE-01')]?.hint, 'needs-attention')
  assert.deepEqual(worker.refusals, [], 'it checks the grant instead of calling and being refused')
  await worker.deactivate()
})

test('agent.sendBack types a one-line nudge into the run terminal while the task is doing, and never changes task state', async () => {
  const box = await sandbox()
  const dir = await box.dir('board')
  const repo = await box.dir('board', 'repo')
  const wt = await box.dir('workspaces', 'repo', 'claude-DE-02')
  await writeBoard(dir, repo, {})
  await answerWith(dir, 'show', { code: 0, stdout: JSON.stringify(SHOW_RICH), stderr: '' })
  await orcaAnswerWith(box, 'terminal_send', RUN_ORCA.terminal_send_brief)

  const run = makeRun(dir, 'DE-02', wt, { terminal: 'term_2f56262d-b95b-4973-b10e-299e564090d8' })
  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    storage: { [RUNS_KEY]: { [runStorageKey(dir, 'DE-02')]: run } as never }
  })
  const worker = await mountWorker(main, { host })

  const answer = (await worker.request('agent.sendBack', { dir, id: 'DE-02' })) as SendBackAnswer
  assert.deepEqual(answer, {
    ok: true,
    taskId: 'DE-02',
    agent: 'claude',
    terminal: 'term_2f56262d-b95b-4973-b10e-299e564090d8',
    confirmed: true,
    stage: 'turn_started'
  })
  assert.deepEqual(await box.dispatchCalls(), [`${dir} | show DE-02 --json`], 'only a read-only show')
  const sends = (await box.orcaCalls()).filter((c) => c.startsWith('terminal send '))
  assert.equal(sends.length, 1)
  assert.equal(
    sends[0],
    `terminal send --terminal term_2f56262d-b95b-4973-b10e-299e564090d8 --text ${sendBackText({ id: 'DE-02', agent: 'claude', dir })} --enter --wait-submit ${SEND_BACK_WAIT_S} --json`
  )

  // The terminal closed meanwhile: Orca refuses the send, and the answer says so.
  await orcaAnswerWith(box, 'terminal_send', RUN_ORCA.terminal_send_closed)
  const closed = (await worker.request('agent.sendBack', { dir, id: 'DE-02' })) as SendBackAnswer
  assert.equal(closed.ok, false)
  if (!closed.ok) {
    assert.equal(closed.error.code, 'terminal_not_writable')
    assert.ok(closed.error.message.startsWith("claude's terminal is closed"), closed.error.message)
  }

  // The agent finished meanwhile: the task is in review, so nothing is typed.
  const review = JSON.parse(JSON.stringify(SHOW_RICH)) as typeof SHOW_RICH
  review.tasks[0].state = 'review'
  review.tasks[0].stored_state = 'review'
  await answerWith(dir, 'show', { code: 0, stdout: JSON.stringify(review), stderr: '' })
  const before = (await box.orcaCalls()).length
  const late = (await worker.request('agent.sendBack', { dir, id: 'DE-02' })) as SendBackAnswer
  assert.equal(late.ok, false)
  if (!late.ok) assert.equal(late.error.code, 'invalid_state')
  assert.equal((await box.orcaCalls()).length, before, 'no orca call for a task that is no longer doing')

  // A newer run by another agent (say codex was tried, then the task was given back to claude):
  // the send goes to claude's run, the one the board's hint shows.
  await answerWith(dir, 'show', { code: 0, stdout: JSON.stringify(SHOW_RICH), stderr: '' })
  await orcaAnswerWith(box, 'terminal_send', RUN_ORCA.terminal_send_brief)
  const codexRun = makeRun(dir, 'DE-02', wt, { agent: 'codex', terminal: 'term_codex-2', startedAt: BASE_TIME })
  const twoRuns = { [runStorageKey(dir, 'DE-02')]: run, [`${runStorageKey(dir, 'DE-02')}\ncodex`]: codexRun }
  const host2 = mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca }, storage: { [RUNS_KEY]: twoRuns as never } })
  const worker2 = await mountWorker(main, { host: host2 })
  const mixed = (await worker2.request('agent.sendBack', { dir, id: 'DE-02' })) as SendBackAnswer
  assert.equal(mixed.ok ? mixed.terminal : mixed.error.code, 'term_2f56262d-b95b-4973-b10e-299e564090d8')
  await worker2.deactivate()

  // A task the plugin never ran, or a bad id: refused before running anything.
  const none = (await worker.request('agent.sendBack', { dir, id: 'DE-09' })) as SendBackAnswer
  assert.equal(none.ok ? null : none.error.code, 'no_run')
  const bad = (await worker.request('agent.sendBack', { dir, id: '--force' })) as SendBackAnswer
  assert.equal(bad.ok ? null : bad.error.code, 'invalid_action')

  assertReadOnlyDispatch(await box.dispatchCalls())
  await worker.deactivate()
})
