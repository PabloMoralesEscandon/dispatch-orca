// AG-03 / DO-08: periodic health check of tasks in `doing` with `orca terminal show` and
// `orca worktree list` in src/worker.ts — flagging dead, stalled and did-not-finish agents in
// plugin storage, running immediately on `workspace.removed`, skipping when no tasks are in
// `doing`, caching unchanged board stamps, and verifying no check ever mutates Dispatch /
// dispatch.json (ADR 0003).
import { afterEach, assert, mockHost, mountWorker, test } from 'orca/testing'
import { rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import * as main from './worker.ts'
import {
  HEALTH_CHECK_INTERVAL_MS,
  healthTesting,
  PROGRESS_KEY,
  RUNS_KEY,
  STALL_THRESHOLD_MS
} from './worker.ts'
import { runStorageKey, type AgentStatusEvent } from './agent-events.ts'
import { HEALTH_REPO_ID, HEALTH_TERMINAL_SHOW, recordedTerminalShow } from './fixtures-agent-health.ts'
import type { AgentProgress, AgentProgressEvent, AgentRun } from './protocol.ts'
import { orcaTerminalShowAnswer, sandbox, worktreeRow, writeBoard } from './test-stubs.ts'

afterEach(() => {
  healthTesting.reset()
})

const BASE_TIME = 1_795_761_000_000

function makeRun(dir: string, taskId: string, wtPath: string, overrides: Partial<AgentRun> = {}): AgentRun {
  const agent = overrides.agent ?? 'claude'
  return {
    dir,
    taskId,
    agent,
    worktree: { id: `${HEALTH_REPO_ID}::${wtPath}`, path: wtPath, branch: `${agent}-${taskId}`, name: `${agent}-${taskId}` },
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

function makeListDoc(
  repo: string,
  tasks: { id: string; state: string; assignedTo?: string | null; title?: string }[]
) {
  const states = { proposed: 0, ready: 0, blocked: 0, doing: 0, review: 0, done: 0, paused: 0 }
  for (const t of tasks) {
    if (t.state in states) states[t.state as keyof typeof states]++
  }
  return {
    schema_version: 1,
    command: 'list',
    board: {
      name: 'Dispatch',
      repo_path: repo,
      groups: [{ id: 'DE', name: 'Development', prefix: 'DE', description: '' }]
    },
    query: { task_id: null, group: null, include_done: true, states: [] },
    summary: {
      total: tasks.length,
      returned: tasks.length,
      states,
      agents: { enabled: 0, archived: 0, with_current_task: 0 },
      workspaces: { active: 0, removed: 0 }
    },
    tasks: tasks.map((t) => ({
      id: t.id,
      title: t.title ?? `Task ${t.id}`,
      description: '',
      group: 'DE',
      state: t.state,
      stored_state: t.state,
      requires_review: true,
      priority: 0,
      assigned_to: t.assignedTo ?? null,
      started_by: t.assignedTo ?? null,
      completed_by: t.state === 'done' ? (t.assignedTo ?? 'claude') : null,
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

function checkPosts(worker: { posts: readonly { event: string; payload?: unknown }[] }): AgentProgressEvent[] {
  return worker.posts
    .filter((p) => p.event === 'agent.progress')
    .map((p) => p.payload as AgentProgressEvent)
    .filter((p) => p.kind === 'check')
}

async function dispatchSave(dir: string, text: string): Promise<void> {
  const tmp = path.join(dir, 'dispatch.json.tmp.9191')
  await writeFile(tmp, text)
  await rename(tmp, path.join(dir, 'dispatch.json'))
}

function fakeIntervals() {
  let nextId = 1
  const active = new Map<number, { fn: () => unknown; ms: number }>()
  const registered: { id: number; fn: () => unknown; ms: number }[] = []
  const cleared: number[] = []
  return {
    setInterval(fn: () => unknown, ms: number) {
      const id = nextId++
      const entry = { id, fn, ms }
      active.set(id, { fn, ms })
      registered.push(entry)
      return id
    },
    clearInterval(id: unknown) {
      const n = id as number
      if (active.delete(n)) cleared.push(n)
    },
    activeCount: () => active.size,
    intervals: () => [...active.values()].map((e) => e.ms),
    clearedCount: () => cleared.length,
    registered,
    async tick() {
      const fns = [...active.values()].map((e) => e.fn)
      await Promise.all(fns.map((fn) => fn()))
    }
  }
}

function assertReadOnlyDispatch(calls: readonly string[]): void {
  for (const c of calls) {
    const cmd = c.split(' | ')[1] ?? ''
    assert.ok(
      cmd.startsWith('list ') || cmd.startsWith('status '),
      `health check must never run a mutating dispatch command (got: ${c})`
    )
  }
}

test('skips orca worktree list and terminal show when no tasks are in doing, and caches unchanged board stamps', async () => {
  const box = await sandbox()
  const dir = await box.dir('board')
  const repo = await box.dir('board', 'repo')
  const wt = await box.dir('workspaces', 'repo', 'claude-DE-01')

  // Board has zero tasks in doing (only done and review).
  await writeBoard(dir, repo, {
    list: makeListDoc(repo, [
      { id: 'DE-01', state: 'done', assignedTo: null },
      { id: 'DE-02', state: 'review', assignedTo: null }
    ])
  })
  const run = makeRun(dir, 'DE-01', wt)
  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    storage: { [RUNS_KEY]: { [runStorageKey(dir, 'DE-01')]: run } as never }
  })
  const worker = await mountWorker(main, { host })

  const first = (await worker.request('agent.check', { dir })) as { checked: number; progress: Record<string, AgentProgress> }
  assert.equal(first.checked, 0)
  assert.deepEqual(first.progress, {})
  assert.deepEqual(await box.orcaCalls(), [], 'no orca calls while no tasks are in doing')
  assert.deepEqual(await box.dispatchCalls(), [`${dir} | list all --json`])

  // Second check with unchanged dispatch.json reuses the cached stamp — zero dispatch AND zero orca calls.
  const second = (await worker.request('agent.check', { dir })) as { checked: number }
  assert.equal(second.checked, 0)
  assert.deepEqual(await box.dispatchCalls(), [`${dir} | list all --json`], 'cached stamp skips repeat dispatch read')
  assert.deepEqual(await box.orcaCalls(), [])
  assert.deepEqual(checkPosts(worker), [])

  // No runs stored at all -> zero dispatch and zero orca calls.
  await worker.deactivate()
  const emptyBox = await sandbox()
  const emptyHost = mockHost({ settings: { boards: '', dispatchPath: emptyBox.dispatch, orcaPath: emptyBox.orca } })
  const emptyWorker = await mountWorker(main, { host: emptyHost })
  const res = (await emptyWorker.request('agent.check')) as { checked: number }
  assert.equal(res.checked, 0)
  assert.deepEqual(await emptyBox.dispatchCalls(), [])
  assert.deepEqual(await emptyBox.orcaCalls(), [])
  await emptyWorker.deactivate()
})

test('flags dead, stalled and did-not-finish across multiple doing tasks in one sweep without mutating Dispatch', async () => {
  const box = await sandbox()
  const dir = await box.dir('board')
  const repo = await box.dir('board', 'repo')
  const wtHealthy = await box.dir('workspaces', 'repo', 'claude-DE-01')
  const wtDeadTerm = await box.dir('workspaces', 'repo', 'claude-DE-02')
  const wtStalled = await box.dir('workspaces', 'repo', 'codex-DE-03')
  const wtIdle = await box.dir('workspaces', 'repo', 'claude-DE-04')
  const wtDeadWt = await box.dir('workspaces', 'repo', 'codex-DE-05')

  await writeBoard(dir, repo, {
    list: makeListDoc(repo, [
      { id: 'DE-01', state: 'doing', assignedTo: 'claude' },
      { id: 'DE-02', state: 'doing', assignedTo: 'claude' },
      { id: 'DE-03', state: 'doing', assignedTo: 'codex' },
      { id: 'DE-04', state: 'doing', assignedTo: 'claude' },
      { id: 'DE-05', state: 'doing', assignedTo: 'codex' },
      { id: 'DE-06', state: 'done', assignedTo: null }
    ])
  })

  // DE-05's worktree is absent from `orca worktree list --json`; the other 4 are present.
  await box.orcaAnswers({
    worktrees: [
      worktreeRow(HEALTH_REPO_ID, wtHealthy, 'claude-DE-01', 'claude-DE-01'),
      worktreeRow(HEALTH_REPO_ID, wtDeadTerm, 'claude-DE-02', 'claude-DE-02'),
      worktreeRow(HEALTH_REPO_ID, wtStalled, 'codex-DE-03', 'codex-DE-03'),
      worktreeRow(HEALTH_REPO_ID, wtIdle, 'claude-DE-04', 'claude-DE-04')
    ]
  })

  const runs = [
    makeRun(dir, 'DE-01', wtHealthy, { terminal: 'term_healthy-1', agent: 'claude' }),
    makeRun(dir, 'DE-02', wtDeadTerm, { terminal: 'term_closed-2', agent: 'claude' }),
    makeRun(dir, 'DE-03', wtStalled, { terminal: 'term_stalled-3', agent: 'codex' }),
    makeRun(dir, 'DE-04', wtIdle, { terminal: 'term_idle-4', agent: 'claude' }),
    makeRun(dir, 'DE-05', wtDeadWt, { terminal: 'term_missingwt-5', agent: 'codex' }),
    makeRun(dir, 'DE-06', path.join(box.root, 'done-wt'), { terminal: 'term_done-6', agent: 'claude' })
  ]
  const storedRuns: Record<string, AgentRun> = {}
  for (const r of runs) storedRuns[runStorageKey(r.dir, r.taskId)] = r

  // Per-terminal `orca terminal show --terminal <id> --json` answers:
  await orcaTerminalShowAnswer(
    box,
    'term_healthy-1',
    recordedTerminalShow({ handle: 'term_healthy-1', worktreePath: wtHealthy, lastOutputAt: BASE_TIME - 5_000 })
  )
  await orcaTerminalShowAnswer(box, 'term_closed-2', HEALTH_TERMINAL_SHOW.closed_operator)
  await orcaTerminalShowAnswer(
    box,
    'term_stalled-3',
    recordedTerminalShow({
      handle: 'term_stalled-3',
      worktreePath: wtStalled,
      agentIdentity: 'codex',
      lastOutputAt: BASE_TIME - STALL_THRESHOLD_MS - 10_000
    })
  )
  await orcaTerminalShowAnswer(
    box,
    'term_idle-4',
    recordedTerminalShow({ handle: 'term_idle-4', worktreePath: wtIdle, lastOutputAt: BASE_TIME - 2_000 })
  )
  await orcaTerminalShowAnswer(
    box,
    'term_missingwt-5',
    recordedTerminalShow({ handle: 'term_missingwt-5', worktreePath: wtDeadWt, agentIdentity: 'codex', lastOutputAt: BASE_TIME - 2_000 })
  )

  healthTesting.now = () => BASE_TIME

  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    storage: { [RUNS_KEY]: storedRuns as never }
  })
  const worker = await mountWorker(main, { host })

  // Seed live event hints: DE-01 working, DE-03 working, DE-04 idle; DE-02 and DE-05 never sent any event.
  const emit = (wtPath: string, terminalId: string, state: AgentStatusEvent['state'], started: number) =>
    worker.emit('agent.status.changed', {
      workspaceId: `${HEALTH_REPO_ID}::${wtPath}`,
      paneKey: `pane-${terminalId}`,
      terminalId,
      state,
      receivedAt: started + 50,
      mainAgent: { state, stateStartedAt: started }
    })
  await emit(wtHealthy, 'term_healthy-1', 'working', BASE_TIME - 60_000)
  await emit(wtStalled, 'term_stalled-3', 'working', BASE_TIME - STALL_THRESHOLD_MS - 20_000)
  await emit(wtIdle, 'term_idle-4', 'done', BASE_TIME - 10_000)

  const out = (await worker.request('agent.check', { dir })) as { checked: number; progress: Record<string, AgentProgress> }
  assert.equal(out.checked, 5, 'only the 5 doing runs were probed; done DE-06 was skipped')

  const p1 = out.progress[runStorageKey(dir, 'DE-01')]
  const p2 = out.progress[runStorageKey(dir, 'DE-02')]
  const p3 = out.progress[runStorageKey(dir, 'DE-03')]
  const p4 = out.progress[runStorageKey(dir, 'DE-04')]
  const p5 = out.progress[runStorageKey(dir, 'DE-05')]

  assert.equal(p1?.check ?? null, null, 'healthy DE-01 stays unflagged')
  assert.equal(p2?.check?.flag, 'dead')
  assert.equal(p2?.check?.terminalConnected, false)
  assert.equal(p2?.check?.worktreePresent, true)
  assert.equal(p3?.check?.flag, 'stalled')
  assert.equal(p3?.check?.lastOutputAt, BASE_TIME - STALL_THRESHOLD_MS - 10_000)
  assert.equal(p4?.check?.flag, 'did-not-finish')
  assert.equal(p4?.check?.terminalConnected, true)
  assert.equal(p5?.check?.flag, 'dead')
  assert.equal(p5?.check?.worktreePresent, false)
  assert.equal(out.progress[runStorageKey(dir, 'DE-06')], undefined)

  // Exactly 4 check posts (DE-02, DE-03, DE-04, DE-05); healthy DE-01 did not post noise.
  const firstCheckPosts = checkPosts(worker)
  assert.deepEqual(
    firstCheckPosts.map((p) => [p.progress.taskId, p.progress.check?.flag]).sort(),
    [
      ['DE-02', 'dead'],
      ['DE-03', 'stalled'],
      ['DE-04', 'did-not-finish'],
      ['DE-05', 'dead']
    ]
  )

  // One `orca worktree list --json` and 5 `orca terminal show` calls (never DE-06).
  const orcaCalls = await box.orcaCalls()
  assert.equal(orcaCalls.filter((c) => c === 'worktree list --json').length, 1)
  assert.equal(orcaCalls.filter((c) => c.startsWith('terminal show --terminal ')).length, 5)
  assert.equal(orcaCalls.some((c) => c.includes('term_done-6')), false)

  // Re-running with nothing changed emits zero additional posts and preserves flaggedAt.
  healthTesting.now = () => BASE_TIME + 30_000
  await worker.request('agent.check', { dir })
  assert.equal(checkPosts(worker).length, 4, 'unchanged re-check emits no duplicate posts')

  // DE-03 resumes producing output -> stalled flag clears and posts a check update.
  await orcaTerminalShowAnswer(
    box,
    'term_stalled-3',
    recordedTerminalShow({ handle: 'term_stalled-3', worktreePath: wtStalled, agentIdentity: 'codex', lastOutputAt: BASE_TIME + 25_000 })
  )
  const afterResume = (await worker.request('agent.check', { dir })) as { progress: Record<string, AgentProgress> }
  assert.equal(afterResume.progress[runStorageKey(dir, 'DE-03')]?.check?.flag, null)
  assert.equal(checkPosts(worker).length, 5)
  assert.equal(checkPosts(worker)[4].progress.taskId, 'DE-03')
  assert.equal(checkPosts(worker)[4].progress.check?.flag, null)

  // ADR 0003: zero mutating dispatch commands ever ran.
  assertReadOnlyDispatch(await box.dispatchCalls())
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('workspace.removed triggers an immediate health check for doing tasks and skips done tasks', async () => {
  const box = await sandbox()
  const dir = await box.dir('board')
  const repo = await box.dir('board', 'repo')
  const wtDoing = await box.dir('workspaces', 'repo', 'claude-DE-01')
  const wtDone = await box.dir('workspaces', 'repo', 'claude-DE-02')

  await writeBoard(dir, repo, {
    list: makeListDoc(repo, [
      { id: 'DE-01', state: 'doing', assignedTo: 'claude' },
      { id: 'DE-02', state: 'done', assignedTo: null }
    ])
  })
  // Neither removed worktree is in `orca worktree list --json`.
  await box.orcaAnswers({ worktrees: [] })
  await orcaTerminalShowAnswer(box, 'term_de-01', HEALTH_TERMINAL_SHOW.stale_handle)

  healthTesting.now = () => BASE_TIME
  const runDoing = makeRun(dir, 'DE-01', wtDoing, { terminal: 'term_de-01' })
  const runDone = makeRun(dir, 'DE-02', wtDone, { terminal: 'term_de-02' })
  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    storage: {
      [RUNS_KEY]: {
        [runStorageKey(dir, 'DE-01')]: runDoing,
        [runStorageKey(dir, 'DE-02')]: runDone
      } as never
    }
  })
  const worker = await mountWorker(main, { host })

  // Removing a done task's worktree records workspaceRemoved but runs ZERO orca calls.
  await worker.emit('workspace.removed', {
    workspaceId: `${HEALTH_REPO_ID}::${wtDone}`,
    kind: 'worktree',
    path: wtDone
  })
  assert.deepEqual(await box.orcaCalls(), [], 'done task skips immediate orca health probe')
  assert.equal(checkPosts(worker).length, 0)

  // Removing a doing task's worktree immediately probes orca and flags dead without waiting for timer.
  await worker.emit('workspace.removed', {
    workspaceId: `${HEALTH_REPO_ID}::${wtDoing}`,
    kind: 'worktree',
    path: wtDoing
  })
  const posts = checkPosts(worker)
  assert.equal(posts.length, 1)
  assert.equal(posts[0].progress.taskId, 'DE-01')
  assert.equal(posts[0].progress.workspaceRemoved, true)
  assert.equal(posts[0].progress.check?.flag, 'dead')
  assert.equal(posts[0].progress.check?.worktreePresent, false)
  assert.equal(posts[0].progress.check?.terminalConnected, false)

  const orcaCalls = await box.orcaCalls()
  assert.deepEqual(orcaCalls, ['worktree list --json', 'terminal show --terminal term_de-01 --json'])
  assertReadOnlyDispatch(await box.dispatchCalls())
  await worker.deactivate()
})

test('removing an older superseded sequence worktree does not falsely flag a doing task owned by a newer run', async () => {
  const box = await sandbox()
  const dir = await box.dir('board')
  const repo = await box.dir('board', 'repo')
  const wtOldSeq = await box.dir('workspaces', 'repo', 'claude-DE-03')
  const wtNewDirect = await box.dir('workspaces', 'repo', 'claude-DE-04')

  await writeBoard(dir, repo, {
    list: makeListDoc(repo, [
      { id: 'DE-03', state: 'done', assignedTo: null },
      { id: 'DE-04', state: 'doing', assignedTo: 'claude' }
    ])
  })
  await box.orcaAnswers({ worktrees: [worktreeRow(HEALTH_REPO_ID, wtNewDirect, 'claude-DE-04', 'claude-DE-04')] })

  const oldSeqRun = makeRun(dir, 'DE-03', wtOldSeq, {
    terminal: 'term_old-seq',
    tasks: ['DE-03', 'DE-04'],
    startedAt: BASE_TIME - 500_000
  })
  const newerDirectRun = makeRun(dir, 'DE-04', wtNewDirect, {
    terminal: 'term_new-direct',
    tasks: ['DE-04'],
    startedAt: BASE_TIME - 100_000
  })
  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    storage: {
      [RUNS_KEY]: {
        [runStorageKey(dir, 'DE-03')]: oldSeqRun,
        [runStorageKey(dir, 'DE-04')]: newerDirectRun
      } as never
    }
  })
  const worker = await mountWorker(main, { host })

  await worker.emit('workspace.removed', {
    workspaceId: `${HEALTH_REPO_ID}::${wtOldSeq}`,
    kind: 'worktree',
    path: wtOldSeq
  })

  // DE-04 is owned by the newer direct run, so removing the old sequence worktree must skip Orca probes and not flag dead.
  assert.deepEqual(await box.orcaCalls(), [])
  assert.equal(checkPosts(worker).length, 0)
  const stored = (await worker.request('agent.progress', { dir })) as { progress: Record<string, AgentProgress> }
  assert.equal(stored.progress[runStorageKey(dir, 'DE-03')]?.workspaceRemoved, true)
  assert.equal(stored.progress[runStorageKey(dir, 'DE-03')]?.check ?? null, null)
  assert.equal(stored.progress[runStorageKey(dir, 'DE-04')], undefined)
  assertReadOnlyDispatch(await box.dispatchCalls())
  await worker.deactivate()
})

test('periodic timer checks doing tasks automatically, follows sequences, and stops on deactivate', async () => {
  const box = await sandbox()
  const dir = await box.dir('board')
  const repo = await box.dir('board', 'repo')
  const wtSeq = await box.dir('workspaces', 'repo', 'claude-DE-03')

  // Sequence run DE-03 -> DE-04 -> DE-05 where DE-03 is already done and DE-04 is currently doing.
  await writeBoard(dir, repo, {
    list: makeListDoc(repo, [
      { id: 'DE-03', state: 'done', assignedTo: null },
      { id: 'DE-04', state: 'doing', assignedTo: 'claude' },
      { id: 'DE-05', state: 'blocked', assignedTo: null }
    ])
  })
  await box.orcaAnswers({ worktrees: [worktreeRow(HEALTH_REPO_ID, wtSeq, 'claude-DE-03', 'claude-DE-03')] })
  await orcaTerminalShowAnswer(
    box,
    'term_seq-3',
    recordedTerminalShow({ handle: 'term_seq-3', worktreePath: wtSeq, lastOutputAt: BASE_TIME - 600_000 })
  )

  const scheduler = fakeIntervals()
  healthTesting.stallThresholdMs = 300_000
  healthTesting.now = () => BASE_TIME
  healthTesting.setInterval = scheduler.setInterval
  healthTesting.clearInterval = scheduler.clearInterval

  const seqRun = makeRun(dir, 'DE-03', wtSeq, {
    terminal: 'term_seq-3',
    tasks: ['DE-03', 'DE-04', 'DE-05']
  })
  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    storage: { [RUNS_KEY]: { [runStorageKey(dir, 'DE-03')]: seqRun } as never }
  })
  const worker = await mountWorker(main, { host })
  assert.deepEqual(scheduler.intervals(), [HEALTH_CHECK_INTERVAL_MS])
  const firstTimerFn = scheduler.registered[0].fn

  // Periodic timer fires and flags the stalled sequence run; an overlapping tick is skipped.
  await Promise.all([scheduler.tick(), scheduler.tick()])
  assert.equal(checkPosts(worker).length, 1, 'periodic timer flagged stalled sequence run')
  assert.equal((await box.dispatchCalls()).length, 1, 'overlapping tick does not start a second sweep')
  assert.equal((await box.orcaCalls()).length, 2, 'single sweep probes worktree list and terminal show once')
  const post = checkPosts(worker)[0]
  assert.equal(post.progress.taskId, 'DE-03')
  assert.deepEqual(post.progress.tasks, ['DE-03', 'DE-04', 'DE-05'])
  assert.equal(post.progress.check?.flag, 'stalled')

  // Deactivating clears the interval and stops any further periodic checks.
  await worker.deactivate()
  assert.equal(scheduler.activeCount(), 0, 'deactivate clears the periodic health timer')
  assert.equal(scheduler.clearedCount(), 1)
  const dispatchAfterDeactivate = (await box.dispatchCalls()).length
  const orcaAfterDeactivate = (await box.orcaCalls()).length
  await scheduler.tick()
  await firstTimerFn()
  assert.equal((await box.dispatchCalls()).length, dispatchAfterDeactivate)
  assert.equal((await box.orcaCalls()).length, orcaAfterDeactivate)

  // Once DE-04 finishes on disk, the periodic timer sees no doing tasks and makes zero orca calls.
  await writeFile(
    path.join(dir, 'list.json'),
    JSON.stringify(
      makeListDoc(repo, [
        { id: 'DE-03', state: 'done', assignedTo: null },
        { id: 'DE-04', state: 'done', assignedTo: null },
        { id: 'DE-05', state: 'ready', assignedTo: null }
      ])
    )
  )
  await dispatchSave(dir, `${repo}\n`)
  const dispatchBeforeDone = (await box.dispatchCalls()).length
  const orcaBeforeDone = (await box.orcaCalls()).length

  const workerAfterDone = await mountWorker(main, { host })
  assert.deepEqual(scheduler.intervals(), [HEALTH_CHECK_INTERVAL_MS])
  await scheduler.tick()
  assert.equal(
    (await box.dispatchCalls()).length,
    dispatchBeforeDone + 1,
    'periodic timer checked the updated board'
  )
  assert.equal((await box.orcaCalls()).length, orcaBeforeDone, 'periodic timer skipped orca once no task was doing')

  // Subsequent ticks reuse the cached empty doing list without repeating dispatch or orca calls.
  await scheduler.tick()
  await scheduler.tick()
  await scheduler.tick()
  assert.equal((await box.orcaCalls()).length, orcaBeforeDone, 'periodic timer skipped orca once no task was doing')
  assert.equal((await box.dispatchCalls()).length, dispatchBeforeDone + 1, 'cached empty doing list avoids repeat dispatch calls')
  assertReadOnlyDispatch(await box.dispatchCalls())
  await workerAfterDone.deactivate()
  assert.equal(scheduler.activeCount(), 0)
  assert.equal(scheduler.clearedCount(), 2)
})

test('stale terminal handle re-attaches to a live agent terminal in the same worktree instead of flagging dead', async () => {
  const box = await sandbox()
  const dir = await box.dir('board')
  const repo = await box.dir('board', 'repo')
  const wtAlive = await box.dir('workspaces', 'repo', 'claude-DE-01')
  const wtStalled = await box.dir('workspaces', 'repo', 'codex-DE-02')
  const wtNoProgress = await box.dir('workspaces', 'repo', 'claude-DE-03')

  await writeBoard(dir, repo, {
    list: makeListDoc(repo, [
      { id: 'DE-01', state: 'doing', assignedTo: 'claude' },
      { id: 'DE-02', state: 'doing', assignedTo: 'codex' },
      { id: 'DE-03', state: 'doing', assignedTo: 'claude' }
    ])
  })

  // All 3 worktrees still exist, and Orca has live reissued terminal handles for each agent.
  await box.orcaAnswers({
    worktrees: [
      worktreeRow(HEALTH_REPO_ID, wtAlive, 'claude-DE-01', 'claude-DE-01'),
      worktreeRow(HEALTH_REPO_ID, wtStalled, 'codex-DE-02', 'codex-DE-02'),
      worktreeRow(HEALTH_REPO_ID, wtNoProgress, 'claude-DE-03', 'claude-DE-03')
    ],
    terminals: [
      // Plain shell + wrong agent in wtAlive alongside the live reissued claude terminal.
      {
        handle: 'term_shell-noise',
        worktreeId: `${HEALTH_REPO_ID}::${wtAlive}`,
        worktreePath: wtAlive,
        title: 'Terminal 1',
        connected: true,
        writable: true,
        orphaned: false,
        lastOutputAt: BASE_TIME - 100
      },
      {
        handle: 'term_wrong-agent',
        worktreeId: `${HEALTH_REPO_ID}::${wtAlive}`,
        worktreePath: wtAlive,
        title: 'Codex',
        connected: true,
        writable: true,
        orphaned: false,
        agentIdentity: 'codex',
        lastOutputAt: BASE_TIME - 100
      },
      {
        handle: 'term_reattached-1',
        worktreeId: `${HEALTH_REPO_ID}::${wtAlive}`,
        worktreePath: wtAlive,
        title: 'Claude Code',
        connected: true,
        writable: true,
        orphaned: false,
        agentIdentity: 'claude',
        lastOutputAt: BASE_TIME - 2_000
      },
      // Live codex terminal in wtStalled, but silent past STALL_THRESHOLD_MS -> re-attach & flag stalled (not dead).
      {
        handle: 'term_reattached-2',
        worktreeId: `${HEALTH_REPO_ID}::${wtStalled}`,
        worktreePath: wtStalled,
        title: 'Codex',
        connected: true,
        writable: true,
        orphaned: false,
        agentIdentity: 'codex',
        lastOutputAt: BASE_TIME - STALL_THRESHOLD_MS - 15_000
      },
      // Live claude terminal in wtNoProgress (run with no prior progress entry).
      {
        handle: 'term_reattached-3',
        worktreeId: `${HEALTH_REPO_ID}::${wtNoProgress}`,
        worktreePath: wtNoProgress,
        title: 'Claude Code',
        connected: true,
        writable: true,
        orphaned: false,
        agentIdentity: 'claude',
        lastOutputAt: BASE_TIME - 1_000
      }
    ]
  })

  // Old handles return all three gone-handle error codes (`terminal_handle_stale`, `terminal_not_found`, `tab_not_found`).
  await orcaTerminalShowAnswer(box, 'term_stale-1', HEALTH_TERMINAL_SHOW.stale_handle)
  await orcaTerminalShowAnswer(box, 'term_stale-2', HEALTH_TERMINAL_SHOW.terminal_not_found)
  await orcaTerminalShowAnswer(box, 'term_stale-3', HEALTH_TERMINAL_SHOW.tab_not_found)

  healthTesting.now = () => BASE_TIME
  const r1 = makeRun(dir, 'DE-01', wtAlive, { terminal: 'term_stale-1', agent: 'claude', issueUrl: 'https://github.com/acme/repo/issues/8' })
  const r2 = makeRun(dir, 'DE-02', wtStalled, { terminal: 'term_stale-2', agent: 'codex' })
  const r3 = makeRun(dir, 'DE-03', wtNoProgress, { terminal: 'term_stale-3', agent: 'claude' })

  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    storage: {
      [RUNS_KEY]: {
        [runStorageKey(dir, 'DE-01')]: r1,
        [runStorageKey(dir, 'DE-02')]: r2,
        [runStorageKey(dir, 'DE-03')]: r3
      } as never
    }
  })
  const worker = await mountWorker(main, { host })

  // Seed prior working status on DE-01 and DE-02 (DE-03 has no prior progress).
  await worker.emit('agent.status.changed', {
    workspaceId: `${HEALTH_REPO_ID}::${wtAlive}`,
    paneKey: 'pane-1',
    terminalId: 'term_stale-1',
    state: 'working',
    receivedAt: BASE_TIME - 30_000,
    mainAgent: { state: 'working', stateStartedAt: BASE_TIME - 30_000 }
  })
  await worker.emit('agent.status.changed', {
    workspaceId: `${HEALTH_REPO_ID}::${wtStalled}`,
    paneKey: 'pane-2',
    terminalId: 'term_stale-2',
    state: 'working',
    receivedAt: BASE_TIME - STALL_THRESHOLD_MS - 30_000,
    mainAgent: { state: 'working', stateStartedAt: BASE_TIME - STALL_THRESHOLD_MS - 30_000 }
  })

  const out = (await worker.request('agent.check', { dir })) as { checked: number; progress: Record<string, AgentProgress> }
  assert.equal(out.checked, 3)

  // DE-01: re-attached to term_reattached-1, NOT dead, handle updated on both progress and stored run (preserving other run fields).
  const p1 = out.progress[runStorageKey(dir, 'DE-01')]
  assert.equal(p1?.terminal, 'term_reattached-1')
  assert.equal(p1?.check?.flag, null)
  assert.equal(p1?.check?.terminalConnected, true)
  assert.equal(p1?.hint, 'working')

  // DE-02: re-attached to term_reattached-2 and evaluated as ok -> stalled (NOT dead!).
  const p2 = out.progress[runStorageKey(dir, 'DE-02')]
  assert.equal(p2?.terminal, 'term_reattached-2')
  assert.equal(p2?.check?.flag, 'stalled')
  assert.equal(p2?.check?.terminalConnected, true)

  // DE-03: no prior progress and healthy after re-attach -> not flagged dead, run updated in RUNS_KEY.
  assert.equal(out.progress[runStorageKey(dir, 'DE-03')], undefined)

  const storedRunsAfter = host.data().storage[RUNS_KEY] as Record<string, AgentRun>
  assert.equal(storedRunsAfter[runStorageKey(dir, 'DE-01')]?.terminal, 'term_reattached-1')
  assert.equal(storedRunsAfter[runStorageKey(dir, 'DE-01')]?.issueUrl, 'https://github.com/acme/repo/issues/8', 'preserves all AgentRun fields')
  assert.equal(storedRunsAfter[runStorageKey(dir, 'DE-02')]?.terminal, 'term_reattached-2')
  assert.equal(storedRunsAfter[runStorageKey(dir, 'DE-03')]?.terminal, 'term_reattached-3')

  // Verified `orca terminal list --worktree id:<wtId> --json` was queried for each stale handle.
  const firstCalls = await box.orcaCalls()
  assert.ok(firstCalls.includes(`terminal list --worktree id:${HEALTH_REPO_ID}::${wtAlive} --json`))
  assert.ok(firstCalls.includes(`terminal list --worktree id:${HEALTH_REPO_ID}::${wtStalled} --json`))
  assert.ok(firstCalls.includes(`terminal list --worktree id:${HEALTH_REPO_ID}::${wtNoProgress} --json`))

  // Next check probes the NEW handles directly without needing `terminal list` again.
  await orcaTerminalShowAnswer(
    box,
    'term_reattached-1',
    recordedTerminalShow({ handle: 'term_reattached-1', worktreePath: wtAlive, lastOutputAt: BASE_TIME + 5_000 })
  )
  await orcaTerminalShowAnswer(
    box,
    'term_reattached-2',
    recordedTerminalShow({ handle: 'term_reattached-2', worktreePath: wtStalled, agentIdentity: 'codex', lastOutputAt: BASE_TIME + 5_000 })
  )
  await orcaTerminalShowAnswer(
    box,
    'term_reattached-3',
    recordedTerminalShow({ handle: 'term_reattached-3', worktreePath: wtNoProgress, lastOutputAt: BASE_TIME + 5_000 })
  )
  const callsBeforeSecond = (await box.orcaCalls()).length
  healthTesting.now = () => BASE_TIME + 10_000
  await worker.request('agent.check', { dir })
  const secondCalls = (await box.orcaCalls()).slice(callsBeforeSecond)
  assert.ok(secondCalls.includes('terminal show --terminal term_reattached-1 --json'))
  assert.ok(secondCalls.includes('terminal show --terminal term_reattached-2 --json'))
  assert.ok(secondCalls.includes('terminal show --terminal term_reattached-3 --json'))
  assert.equal(secondCalls.some((c) => c.startsWith('terminal list ')), false, 'later checks use the stored re-attached handles directly')

  // Subsequent `agent.status.changed` events for the new handle match the run cleanly.
  await worker.emit('agent.status.changed', {
    workspaceId: `${HEALTH_REPO_ID}::${wtAlive}`,
    paneKey: 'pane-new-1',
    terminalId: 'term_reattached-1',
    state: 'waiting',
    receivedAt: BASE_TIME + 15_000,
    mainAgent: { state: 'waiting', stateStartedAt: BASE_TIME + 15_000 }
  })
  const afterEvent = (await worker.request('agent.progress', { dir })) as { progress: Record<string, AgentProgress> }
  assert.equal(afterEvent.progress[runStorageKey(dir, 'DE-01')]?.hint, 'needs-attention')
  assert.equal(afterEvent.progress[runStorageKey(dir, 'DE-01')]?.terminal, 'term_reattached-1')

  assertReadOnlyDispatch(await box.dispatchCalls())
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('stale terminal handle flags dead when no connected matching agent terminal exists in the worktree', async () => {
  const box = await sandbox()
  const dir = await box.dir('board')
  const repo = await box.dir('board', 'repo')
  const wt = await box.dir('workspaces', 'repo', 'claude-DE-01')

  await writeBoard(dir, repo, {
    list: makeListDoc(repo, [{ id: 'DE-01', state: 'doing', assignedTo: 'claude' }])
  })
  // Worktree is still present, but only contains a plain shell, a different agent, and a disconnected claude terminal.
  await box.orcaAnswers({
    worktrees: [worktreeRow(HEALTH_REPO_ID, wt, 'claude-DE-01', 'claude-DE-01')],
    terminals: [
      {
        handle: 'term_shell-only',
        worktreeId: `${HEALTH_REPO_ID}::${wt}`,
        worktreePath: wt,
        title: 'Terminal 1',
        connected: true,
        writable: true,
        orphaned: false,
        lastOutputAt: null
      },
      {
        handle: 'term_codex-other',
        worktreeId: `${HEALTH_REPO_ID}::${wt}`,
        worktreePath: wt,
        title: 'Codex',
        connected: true,
        writable: true,
        orphaned: false,
        agentIdentity: 'codex',
        lastOutputAt: BASE_TIME - 1_000
      },
      {
        handle: 'term_claude-disconnected',
        worktreeId: `${HEALTH_REPO_ID}::${wt}`,
        worktreePath: wt,
        title: 'Claude Code',
        connected: false,
        writable: false,
        orphaned: true,
        agentIdentity: 'claude',
        lastOutputAt: BASE_TIME - 5_000
      }
    ]
  })
  await orcaTerminalShowAnswer(box, 'term_stale-gone', HEALTH_TERMINAL_SHOW.stale_handle)

  healthTesting.now = () => BASE_TIME
  const run = makeRun(dir, 'DE-01', wt, { terminal: 'term_stale-gone', agent: 'claude' })
  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    storage: { [RUNS_KEY]: { [runStorageKey(dir, 'DE-01')]: run } as never }
  })
  const worker = await mountWorker(main, { host })

  const out = (await worker.request('agent.check', { dir })) as { checked: number; progress: Record<string, AgentProgress> }
  assert.equal(out.checked, 1)
  const p = out.progress[runStorageKey(dir, 'DE-01')]
  assert.equal(p?.check?.flag, 'dead')
  assert.equal(p?.check?.terminalConnected, false)
  assert.equal(p?.check?.worktreePresent, true)
  assert.equal(p?.terminal, 'term_stale-gone')

  const storedRun = (host.data().storage[RUNS_KEY] as Record<string, AgentRun>)[runStorageKey(dir, 'DE-01')]
  assert.equal(storedRun?.terminal, 'term_stale-gone', 'failed re-attachment leaves stored run handle unchanged')

  const calls = await box.orcaCalls()
  assert.deepEqual(calls, [
    'worktree list --json',
    'terminal show --terminal term_stale-gone --json',
    `terminal list --worktree id:${HEALTH_REPO_ID}::${wt} --json`
  ])
  assertReadOnlyDispatch(await box.dispatchCalls())
  await worker.deactivate()
})
