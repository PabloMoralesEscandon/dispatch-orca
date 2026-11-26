// AG-01 / DO-08: `agent.status.changed` and `workspace.removed` delivered to src/worker.ts through
// Orca's schema-checked `worker.emit(...)`, covering every state, repeats, foreign workspaces and
// terminals, worktree path matching (including symlinks and spaces), worker restarts, sequences,
// and verifying no event ever runs `dispatch` or modifies `dispatch.json` (ADR 0003).
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { rm, symlink } from 'node:fs/promises'
import path from 'node:path'
import * as main from './worker.ts'
import { PROGRESS_KEY, RUNS_KEY } from './worker.ts'
import { runStorageKey, type AgentStatusEvent } from './agent-events.ts'
import { RUN_DISPATCH, RUN_ORCA, WORKSPACE_HELP } from './fixtures-run.ts'
import type { RecordedRun } from './fixtures-actions.ts'
import type { AgentProgress, AgentProgressEvent, AgentRun, RunAnswer } from './protocol.ts'
import { runProcess } from './run.ts'
import { answerWith, orcaAnswerWith, repoRow, sandbox, writeBoard } from './test-stubs.ts'

const REPO_ID = '2095c085-d1ae-479e-b9f7-d66d2d4c40bf'
const OTHER_REPO_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'

function makeRun(dir: string, wtPath: string, overrides: Partial<AgentRun> = {}): AgentRun {
  const taskId = overrides.taskId ?? 'DE-01'
  return {
    dir,
    taskId,
    agent: 'claude',
    worktree: { id: `${REPO_ID}::${wtPath}`, path: wtPath, branch: `claude-${taskId}`, name: `claude-${taskId}` },
    workspace: taskId,
    externalId: `orca:${REPO_ID}::${wtPath}`,
    terminal: 'term_launched_1',
    tasks: [taskId],
    reviewGate: null,
    issueUrl: null,
    prompt: { delivery: 'submit', outcome: 'handed-to-terminal', confirmed: true },
    startedAt: 1_700_000_000_000,
    ...overrides
  }
}

function progressPosts(worker: { posts: readonly { event: string; payload?: unknown }[] }): AgentProgressEvent[] {
  return worker.posts.filter((p) => p.event === 'agent.progress').map((p) => p.payload as AgentProgressEvent)
}

async function bootWithRuns(runs: AgentRun[]) {
  const box = await sandbox()
  const storedRuns: Record<string, AgentRun> = {}
  for (const r of runs) storedRuns[runStorageKey(r.dir, r.taskId)] = r
  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    storage: { [RUNS_KEY]: storedRuns as never }
  })
  const worker = await mountWorker(main, { host })
  return { box, host, worker }
}

function statusPayload(wtPath: string, overrides: Partial<AgentStatusEvent> = {}): AgentStatusEvent {
  return {
    workspaceId: `${REPO_ID}::${wtPath}`,
    paneKey: 'pane-1',
    terminalId: 'term_launched_1',
    title: 'Claude Code',
    state: 'working',
    receivedAt: 10_000,
    mainAgent: { state: 'working', stateStartedAt: 9_900 },
    ...overrides
  }
}

test('covers every agent.status.changed state and outcome without touching dispatch or orca', async () => {
  const box = await sandbox()
  const dir = await box.dir('board')
  const wtPath = await box.dir('workspaces', 'repo', 'claude-DE-01')
  const run = makeRun(dir, wtPath)
  const key = runStorageKey(dir, 'DE-01')
  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    storage: { [RUNS_KEY]: { [key]: run } as never }
  })
  const worker = await mountWorker(main, { host })

  const cases: { event: AgentStatusEvent; expectedHint: AgentProgress['hint']; expectedOutcome: AgentProgress['outcome'] }[] = [
    {
      event: statusPayload(wtPath, { state: 'working', mainAgent: { state: 'working', stateStartedAt: 100 }, receivedAt: 101 }),
      expectedHint: 'working',
      expectedOutcome: null
    },
    {
      event: statusPayload(wtPath, { state: 'blocked', mainAgent: { state: 'blocked', stateStartedAt: 200 }, receivedAt: 201 }),
      expectedHint: 'needs-attention',
      expectedOutcome: null
    },
    {
      event: statusPayload(wtPath, { state: 'waiting', mainAgent: { state: 'waiting', stateStartedAt: 300 }, receivedAt: 301 }),
      expectedHint: 'needs-attention',
      expectedOutcome: null
    },
    {
      event: statusPayload(wtPath, { state: 'done', mainAgent: { state: 'done', stateStartedAt: 400 }, receivedAt: 401 }),
      expectedHint: 'idle',
      expectedOutcome: null
    },
    {
      event: statusPayload(wtPath, {
        state: 'done',
        mainAgent: { state: 'done', outcome: 'cancellation', stateStartedAt: 500 },
        receivedAt: 501
      }),
      expectedHint: 'stopped',
      expectedOutcome: 'cancellation'
    },
    {
      event: statusPayload(wtPath, {
        state: 'done',
        mainAgent: { state: 'done', outcome: 'failure', stateStartedAt: 600 },
        receivedAt: 601
      }),
      expectedHint: 'needs-attention',
      expectedOutcome: 'failure'
    },
    {
      event: statusPayload(wtPath, {
        state: 'done',
        mainAgent: { state: 'done', outcome: 'interruption', stateStartedAt: 700 },
        receivedAt: 701
      }),
      expectedHint: 'stopped',
      expectedOutcome: 'interruption'
    },
    {
      event: statusPayload(wtPath, {
        state: 'done',
        mainAgent: { state: 'done', outcome: 'success', stateStartedAt: 800 },
        receivedAt: 801
      }),
      expectedHint: 'idle',
      expectedOutcome: 'success'
    }
  ]

  for (const c of cases) {
    await worker.emit('agent.status.changed', c.event)
  }

  const posts = progressPosts(worker)
  assert.equal(posts.length, cases.length)
  assert.deepEqual(
    posts.map((p) => [p.kind, p.progress.taskId, p.progress.terminal, p.progress.hint, p.progress.state, p.progress.outcome]),
    cases.map((c) => ['status', 'DE-01', 'term_launched_1', c.expectedHint, c.event.state, c.expectedOutcome])
  )

  const queried = (await worker.request('agent.progress', { dir })) as { progress: Record<string, AgentProgress> }
  assert.equal(queried.progress[key]?.hint, 'idle')
  assert.equal(queried.progress[key]?.outcome, 'success')
  assert.equal(queried.progress[key]?.terminal, 'term_launched_1')

  const stored = host.data().storage[PROGRESS_KEY] as Record<string, AgentProgress>
  assert.equal(stored[key]?.stateStartedAt, 800)

  // ADR 0003: events never call dispatch or orca, and never write dispatch.json.
  assert.deepEqual(await box.dispatchCalls(), [])
  assert.deepEqual(await box.orcaCalls(), [])
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('drops repeat spinner events on (paneKey, state, mainAgent.state, mainAgent.outcome, mainAgent.stateStartedAt)', async () => {
  const dir = '/work/board'
  const wtPath = '/work/workspaces/repo/claude-DE-01'
  const { box, worker } = await bootWithRuns([makeRun(dir, wtPath)])

  // 10 spinner repeats of the same state tuple with changing title and receivedAt -> only 1 post.
  for (let i = 0; i < 10; i++) {
    await worker.emit(
      'agent.status.changed',
      statusPayload(wtPath, { title: `Spinner ${i}`, receivedAt: 10_000 + i * 50 })
    )
  }
  assert.equal(progressPosts(worker).length, 1)

  // Changing stateStartedAt emits a new update; repeating it is dropped.
  await worker.emit(
    'agent.status.changed',
    statusPayload(wtPath, { mainAgent: { state: 'working', stateStartedAt: 15_000 }, receivedAt: 15_010 })
  )
  await worker.emit(
    'agent.status.changed',
    statusPayload(wtPath, { mainAgent: { state: 'working', stateStartedAt: 15_000 }, title: 'Different title', receivedAt: 15_020 })
  )
  assert.equal(progressPosts(worker).length, 2)

  // Transition to bare done (no mainAgent) emits once, then drops repeats.
  await worker.emit('agent.status.changed', {
    workspaceId: `${REPO_ID}::${wtPath}`,
    paneKey: 'pane-1',
    terminalId: 'term_launched_1',
    state: 'done',
    receivedAt: 16_000
  })
  await worker.emit('agent.status.changed', {
    workspaceId: `${REPO_ID}::${wtPath}`,
    paneKey: 'pane-1',
    terminalId: 'term_launched_1',
    title: 'Idle',
    state: 'done',
    receivedAt: 16_500
  })
  assert.equal(progressPosts(worker).length, 3)
  assert.equal(progressPosts(worker)[2].progress.hint, 'idle')

  assert.deepEqual(await box.dispatchCalls(), [])
  await worker.deactivate()
})

test('ignores foreign workspaces, foreign terminals, and events when no runs exist', async () => {
  const dir = '/work/board'
  const wtPath = '/work/workspaces/repo/claude-DE-01'
  const { box, host, worker } = await bootWithRuns([makeRun(dir, wtPath)])

  // Foreign repo / worktree path.
  await worker.emit('agent.status.changed', statusPayload('/work/workspaces/other/main', { workspaceId: `${OTHER_REPO_ID}::/work/workspaces/other/main`, terminalId: 'term_other' }))
  // Foreign workspace even if terminalId matches.
  await worker.emit('agent.status.changed', statusPayload('/work/workspaces/other/main', { workspaceId: `${OTHER_REPO_ID}::/work/workspaces/other/main` }))
  // Non-path workspaceId (workspace.list style).
  await worker.emit('agent.status.changed', statusPayload(wtPath, { workspaceId: 'identity:wt2:local:5673bfa4' }))
  // Foreign terminal opened inside our launched worktree.
  await worker.emit('agent.status.changed', statusPayload(wtPath, { terminalId: 'term_user_shell' }))
  // Null workspaceId with unknown or missing terminalId.
  await worker.emit('agent.status.changed', statusPayload(wtPath, { workspaceId: null, terminalId: 'term_other' }))
  await worker.emit('agent.status.changed', statusPayload(wtPath, { workspaceId: null, terminalId: undefined }))
  // Foreign workspace.removed.
  await worker.emit('workspace.removed', { workspaceId: `${OTHER_REPO_ID}::/work/workspaces/other/main`, kind: 'worktree', path: '/work/workspaces/other/main' })

  assert.deepEqual(progressPosts(worker), [])
  assert.equal(host.data().storage[PROGRESS_KEY], undefined)
  assert.deepEqual(await box.dispatchCalls(), [])
  await worker.deactivate()

  // Empty storage: events are quietly ignored.
  const empty = await bootWithRuns([])
  await empty.worker.emit('agent.status.changed', statusPayload(wtPath))
  await empty.worker.emit('workspace.removed', { workspaceId: `${REPO_ID}::${wtPath}`, kind: 'worktree', path: wtPath })
  assert.deepEqual(progressPosts(empty.worker), [])
  await empty.worker.deactivate()
})

test('matches by worktree path across different workspaceId prefixes, symlinks, spaces and null workspaceId', async () => {
  const box = await sandbox()
  const dir = await box.dir('board')
  const workspaces = await box.dir('workspaces')
  const realWt = await box.dir('workspaces', 'my repo', 'claude-DE-01')
  // Parent-directory symlink (as macOS's /var -> /private/var), so the link stays valid after the worktree is removed.
  const linkWorkspaces = path.join(box.root, 'workspaces-link')
  await symlink(workspaces, linkWorkspaces)
  const linkWt = path.join(linkWorkspaces, 'my repo', 'claude-DE-01')
  const run = makeRun(dir, realWt, { externalId: null })
  const key = runStorageKey(dir, 'DE-01')
  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    storage: { [RUNS_KEY]: { [key]: run } as never }
  })
  const worker = await mountWorker(main, { host })

  // Different repoId prefix + symlinked parent path matches run.worktree.path.
  await worker.emit(
    'agent.status.changed',
    statusPayload(linkWt, { workspaceId: `other-prefix::${linkWt}/`, state: 'working', mainAgent: { state: 'working', stateStartedAt: 10 } })
  )
  assert.equal(progressPosts(worker).length, 1)
  assert.equal(progressPosts(worker)[0].progress.worktreePath, realWt)

  // Null workspaceId still matches by our launched terminalId.
  await worker.emit(
    'agent.status.changed',
    statusPayload(realWt, { workspaceId: null, terminalId: 'term_launched_1', state: 'waiting', mainAgent: { state: 'waiting', stateStartedAt: 20 } })
  )
  assert.equal(progressPosts(worker).length, 2)
  assert.equal(progressPosts(worker)[1].progress.hint, 'needs-attention')

  // Remove the worktree directory first, then emit workspace.removed via the symlinked parent with a workspace.list-style id.
  await rm(realWt, { recursive: true, force: true })
  await worker.emit('workspace.removed', { workspaceId: 'identity:wt2:local:5673bfa4', kind: 'worktree', path: linkWt })
  const posts = progressPosts(worker)
  assert.equal(posts.length, 3)
  assert.equal(posts[2].kind, 'workspace-removed')
  assert.equal(posts[2].progress.workspaceRemoved, true)
  assert.equal(posts[2].progress.hint, 'needs-attention', 'keeps the last observed hint')
  assert.equal(typeof posts[2].progress.workspaceRemovedAt, 'number')

  // Duplicate workspace.removed is dropped.
  await worker.emit('workspace.removed', { workspaceId: 'identity:wt2:local:5673bfa4', kind: 'worktree', path: linkWt })
  assert.equal(progressPosts(worker).length, 3)

  assert.deepEqual(await box.dispatchCalls(), [])
  await worker.deactivate()
})

test('workspace.removed works even without prior status, leaves sibling runs intact, and matches unconfirmed AG-10 runs', async () => {
  const dir = '/work/board'
  const wt1 = '/work/workspaces/repo/claude-DE-01'
  const wt2 = '/work/workspaces/repo/claude-DE-02'
  const { worker } = await bootWithRuns([
    makeRun(dir, wt1, {
      taskId: 'DE-01',
      workspace: 'DE-01',
      terminal: 'term_unconfirmed',
      prompt: { delivery: null, outcome: null, confirmed: false }
    }),
    makeRun(dir, wt2, { taskId: 'DE-02', workspace: 'DE-02', terminal: 'term_sibling' })
  ])

  await worker.emit('agent.status.changed', statusPayload(wt2, { paneKey: 'pane-2', terminalId: 'term_sibling', state: 'working' }))
  await worker.emit('workspace.removed', { workspaceId: `${REPO_ID}::${wt1}`, kind: 'worktree', path: wt1 })
  const posts = progressPosts(worker)
  assert.equal(posts.length, 2)
  assert.equal(posts[1].kind, 'workspace-removed')
  assert.equal(posts[1].progress.taskId, 'DE-01')
  assert.equal(posts[1].progress.hint, null)
  assert.equal(posts[1].progress.state, null)
  assert.equal(posts[1].progress.workspaceRemoved, true)
  assert.equal(posts[1].progress.terminal, 'term_unconfirmed')

  const all = (await worker.request('agent.progress', { dir })) as { progress: Record<string, AgentProgress> }
  assert.equal(all.progress[runStorageKey(dir, 'DE-02')]?.workspaceRemoved, false)
  assert.equal(all.progress[runStorageKey(dir, 'DE-02')]?.hint, 'working')
  await worker.deactivate()
})

test('persisted progress survives worker restart and still drops repeats after restart', async () => {
  const dir = '/work/board'
  const wtPath = '/work/workspaces/repo/claude-DE-01'
  const { host, worker } = await bootWithRuns([makeRun(dir, wtPath)])

  await worker.emit('agent.status.changed', statusPayload(wtPath, { state: 'working', mainAgent: { state: 'working', stateStartedAt: 500 } }))
  assert.equal(progressPosts(worker).length, 1)
  await worker.deactivate()

  // Cold restart on the same storage.
  const restarted = await mountWorker(main, { host })
  // Repeat of the state seen before restart is dropped.
  await restarted.emit(
    'agent.status.changed',
    statusPayload(wtPath, { title: 'Spinner after restart', state: 'working', mainAgent: { state: 'working', stateStartedAt: 500 }, receivedAt: 99_000 })
  )
  assert.equal(progressPosts(restarted).length, 0)

  // A new state passes through.
  await restarted.emit(
    'agent.status.changed',
    statusPayload(wtPath, { state: 'done', mainAgent: { state: 'done', stateStartedAt: 600 }, receivedAt: 100_000 })
  )
  assert.equal(progressPosts(restarted).length, 1)
  assert.equal(progressPosts(restarted)[0].progress.hint, 'idle')
  await restarted.deactivate()
})

test('concurrent event bursts are serialized without dropping transitions or leaking repeats', async () => {
  const dir = '/work/board'
  const wtPath = '/work/workspaces/repo/claude-DE-01'
  const { worker } = await bootWithRuns([makeRun(dir, wtPath)])

  await Promise.all([
    worker.emit('agent.status.changed', statusPayload(wtPath, { state: 'working', mainAgent: { state: 'working', stateStartedAt: 100 }, receivedAt: 101 })),
    worker.emit('agent.status.changed', statusPayload(wtPath, { state: 'working', mainAgent: { state: 'working', stateStartedAt: 100 }, title: 'repeat', receivedAt: 102 })),
    worker.emit('agent.status.changed', statusPayload(wtPath, { state: 'done', mainAgent: { state: 'done', stateStartedAt: 200 }, receivedAt: 201 }))
  ])

  const posts = progressPosts(worker)
  assert.deepEqual(posts.map((p) => p.progress.hint), ['working', 'idle'])
  const all = (await worker.request('agent.progress')) as { progress: Record<string, AgentProgress> }
  assert.equal(all.progress[runStorageKey(dir, 'DE-01')]?.hint, 'idle')
  await worker.deactivate()
})

test('agent.progress filters by board directory and preserves sequence task chains', async () => {
  const dirA = '/work/board-a'
  const dirB = '/work/board-b'
  const wtA = '/work/workspaces/a/claude-DE-03'
  const wtB = '/work/workspaces/b/codex-FE-01'
  const { worker } = await bootWithRuns([
    makeRun(dirA, wtA, { taskId: 'DE-03', workspace: 'DE-03', tasks: ['DE-03', 'DE-04', 'DE-05'], terminal: 'term_a' }),
    makeRun(dirB, wtB, { taskId: 'FE-01', workspace: 'FE-01', agent: 'codex', tasks: ['FE-01'], terminal: 'term_b' })
  ])

  await worker.emit('agent.status.changed', statusPayload(wtA, { paneKey: 'pane-a', terminalId: 'term_a', state: 'working' }))
  await worker.emit('agent.status.changed', statusPayload(wtB, { paneKey: 'pane-b', terminalId: 'term_b', state: 'waiting', mainAgent: { state: 'waiting', stateStartedAt: 50 } }))

  const onlyA = (await worker.request('agent.progress', { dir: `${dirA}/` })) as { progress: Record<string, AgentProgress> }
  assert.deepEqual(Object.keys(onlyA.progress), [runStorageKey(dirA, 'DE-03')])
  assert.deepEqual(onlyA.progress[runStorageKey(dirA, 'DE-03')].tasks, ['DE-03', 'DE-04', 'DE-05'])

  const all = (await worker.request('agent.progress')) as { progress: Record<string, AgentProgress> }
  assert.equal(Object.keys(all.progress).length, 2)

  const invalid = (await worker.request('agent.progress', { dir: 'relative/path' })) as { progress: Record<string, AgentProgress> }
  assert.deepEqual(invalid.progress, {})
  await worker.deactivate()
})

test('starting a fresh task.run clears stale progress from an earlier run of the same task', async () => {
  const box = await sandbox()
  const root = box.root
  const localize = (run: RecordedRun): RecordedRun => ({
    ...run,
    stdout: run.stdout.replace(/\/work(?=[/"\\\s]|$)/g, root),
    stderr: run.stderr.replace(/\/work(?=[/"\\\s]|$)/g, root)
  })
  const dir = await box.dir('board')
  const repo = await box.dir('board', 'repo')
  const wtPath = await box.dir('workspaces', 'repo', 'claude-DE-01')
  const git = await runProcess('git', ['init', '-q'], { cwd: wtPath, timeoutMs: 15_000 })
  assert.equal(git.kind === 'exit' && git.code, 0)
  await writeBoard(dir, repo, {
    list: JSON.parse(localize(RUN_DISPATCH.list_all).stdout),
    status: JSON.parse(localize(RUN_DISPATCH.status).stdout)
  })
  await answerWith(dir, 'show', localize(RUN_DISPATCH.show_ready))
  await answerWith(dir, 'workspace_--help', WORKSPACE_HELP.master)
  await answerWith(dir, 'workspace_adopt', localize(RUN_DISPATCH.adopt))
  await answerWith(dir, 'start', localize(RUN_DISPATCH.start))
  await box.orcaAnswers({ repos: [repoRow(REPO_ID, repo, 'PabloMoralesEscandon/dispatch-orca')] })
  await orcaAnswerWith(box, 'worktree_create', localize(RUN_ORCA.worktree_create_agent))
  await orcaAnswerWith(box, 'reference_add', localize(RUN_ORCA.reference_add))
  await orcaAnswerWith(box, 'terminal_send', localize(RUN_ORCA.terminal_send_brief))

  // Seed an old stopped/removed run for DE-01 before launching a fresh run.
  const key = runStorageKey(dir, 'DE-01')
  const oldRun = makeRun(dir, wtPath, { terminal: 'term_old_run' })
  const oldProgress: AgentProgress = {
    dir,
    taskId: 'DE-01',
    tasks: ['DE-01'],
    agent: 'claude',
    workspace: 'DE-01',
    worktreePath: wtPath,
    terminal: 'term_old_run',
    hint: 'stopped',
    state: 'done',
    mainAgentState: 'done',
    outcome: 'cancellation',
    stateStartedAt: 100,
    receivedAt: 101,
    paneKey: 'pane-old',
    title: 'Old',
    workspaceRemoved: true,
    workspaceRemovedAt: 200,
    updatedAt: 200
  }
  const host = mockHost({
    settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
    storage: { [RUNS_KEY]: { [key]: oldRun } as never, [PROGRESS_KEY]: { [key]: oldProgress } as never }
  })
  const worker = await mountWorker(main, { host })

  const launched = (await worker.request('task.run', { dir, repoId: REPO_ID, id: 'DE-01', agent: 'claude' })) as RunAnswer
  assert.equal(launched.ok, true)
  if (!launched.ok) return

  // Old progress was cleared.
  const rightAfter = (await worker.request('agent.progress', { dir })) as { progress: Record<string, AgentProgress> }
  assert.deepEqual(rightAfter.progress, {})

  // Events for the old terminal are ignored; events for the new terminal match.
  await worker.emit('agent.status.changed', statusPayload(wtPath, { terminalId: 'term_old_run', paneKey: 'pane-old' }))
  assert.equal(progressPosts(worker).length, 0)

  await worker.emit('agent.status.changed', statusPayload(wtPath, { terminalId: launched.run.terminal, paneKey: 'pane-new' }))
  const posts = progressPosts(worker)
  assert.equal(posts.length, 1)
  assert.equal(posts[0].progress.terminal, launched.run.terminal)
  assert.equal(posts[0].progress.workspaceRemoved, false)
  await worker.deactivate()
})
