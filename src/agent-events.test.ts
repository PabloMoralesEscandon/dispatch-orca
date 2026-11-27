// Pure unit tests for src/agent-events.ts (AG-01, DO-08, ADR 0003): path extraction and
// normalization, hint classification, matching by worktree path, ignoring foreign workspaces and
// terminals, repeat suppression, workspace removal, and defensive storage parsing.
import { assert, test } from 'orca/testing'
import {
  agentEventDedupeKey,
  agentEventSignature,
  AgentEventTracker,
  classifyAgentHint,
  matchAgentEvent,
  matchWorkspaceRemoved,
  normalizeWorktreePath,
  parseStoredProgress,
  parseStoredRuns,
  runStorageKey,
  worktreePathFromWorkspaceId,
  type AgentStatusEvent
} from './agent-events.ts'
import type { AgentProgress, AgentRun } from './protocol.ts'

const REPO_ID = '2095c085-d1ae-479e-b9f7-d66d2d4c40bf'
const DIR = '/work/board'
const WT_PATH = '/work/workspaces/repo/claude-DE-01'

function makeRun(overrides: Partial<AgentRun> = {}): AgentRun {
  const worktree = overrides.worktree ?? { id: `${REPO_ID}::${WT_PATH}`, path: WT_PATH, branch: 'claude-DE-01', name: 'claude-DE-01' }
  return {
    dir: DIR,
    taskId: 'DE-01',
    agent: 'claude',
    worktree,
    workspace: 'DE-01',
    externalId: `orca:${worktree.id}`,
    terminal: 'term_1',
    tasks: ['DE-01'],
    reviewGate: null,
    issueUrl: null,
    prompt: { delivery: 'submit', outcome: 'handed-to-terminal', confirmed: true },
    startedAt: 1000,
    ...overrides
  }
}

function statusEvent(overrides: Partial<AgentStatusEvent> = {}): AgentStatusEvent {
  return {
    workspaceId: `${REPO_ID}::${WT_PATH}`,
    paneKey: 'pane-1',
    terminalId: 'term_1',
    title: 'Claude working',
    state: 'working',
    receivedAt: 2000,
    mainAgent: { state: 'working', stateStartedAt: 1900 },
    ...overrides
  }
}

test('worktreePathFromWorkspaceId extracts <path> from <repoId>::<path> and rejects other formats', () => {
  assert.equal(worktreePathFromWorkspaceId(`${REPO_ID}::${WT_PATH}`), WT_PATH)
  assert.equal(worktreePathFromWorkspaceId('repo::/work/my repo/claude-DE-01'), '/work/my repo/claude-DE-01')
  assert.equal(worktreePathFromWorkspaceId('repo::/work/dir::with::colons'), '/work/dir::with::colons')
  assert.equal(worktreePathFromWorkspaceId('identity:wt2:local:5673bfa4'), null)
  assert.equal(worktreePathFromWorkspaceId('wt-1'), null)
  assert.equal(worktreePathFromWorkspaceId('::/work/wt'), null)
  assert.equal(worktreePathFromWorkspaceId('repo::'), null)
  assert.equal(worktreePathFromWorkspaceId(''), null)
  assert.equal(worktreePathFromWorkspaceId(null), null)
  assert.equal(worktreePathFromWorkspaceId(undefined), null)
})

test('normalizeWorktreePath normalizes separators, dots and trailing slashes', () => {
  assert.equal(normalizeWorktreePath('/work/workspaces/repo/claude-DE-01/'), '/work/workspaces/repo/claude-DE-01')
  assert.equal(normalizeWorktreePath('/work//workspaces/./repo/other/../claude-DE-01///'), '/work/workspaces/repo/claude-DE-01')
  assert.equal(normalizeWorktreePath('/work/my repo/claude-DE-01/'), '/work/my repo/claude-DE-01')
  assert.equal(normalizeWorktreePath('/'), '/')
  assert.equal(normalizeWorktreePath('///'), '/')
  assert.equal(normalizeWorktreePath('/a/../../b'), '/b')
  assert.equal(normalizeWorktreePath('C:\\Users\\me\\wt\\'), 'c:/Users/me/wt')
  assert.equal(normalizeWorktreePath('c:/Users/me/wt'), 'c:/Users/me/wt')
  assert.equal(normalizeWorktreePath(''), '')
})

test('classifyAgentHint turns each state and outcome into a hint, never "finished"', () => {
  assert.equal(classifyAgentHint('working'), 'working')
  assert.equal(classifyAgentHint('working', { state: 'working', stateStartedAt: 1 }), 'working')
  assert.equal(classifyAgentHint('blocked'), 'needs-attention')
  assert.equal(classifyAgentHint('waiting'), 'needs-attention')
  assert.equal(classifyAgentHint('done'), 'idle')
  assert.equal(classifyAgentHint('done', { state: 'done', stateStartedAt: 1 }), 'idle')
  assert.equal(classifyAgentHint('done', { state: 'done', outcome: 'success', stateStartedAt: 1 }), 'idle')
  assert.equal(classifyAgentHint('done', { state: 'done', outcome: 'superseded', stateStartedAt: 1 }), 'idle')
  assert.equal(classifyAgentHint('done', { state: 'done', outcome: 'unconfirmed', stateStartedAt: 1 }), 'idle')
  assert.equal(classifyAgentHint('done', { state: 'done', outcome: 'cancellation', stateStartedAt: 1 }), 'stopped')
  assert.equal(classifyAgentHint('done', { state: 'done', outcome: 'interruption', stateStartedAt: 1 }), 'stopped')
  assert.equal(classifyAgentHint('done', { state: 'done', outcome: 'failure', stateStartedAt: 1 }), 'needs-attention')
})

test('matchAgentEvent matches by worktree path regardless of workspaceId prefix, and ignores foreign workspaces/terminals', () => {
  const run = makeRun()
  const spacedPath = '/work/my spaces/claude-DE-02'
  const spacedRun = makeRun({
    taskId: 'DE-02',
    workspace: 'DE-02',
    terminal: 'term_2',
    externalId: null,
    worktree: { id: `${REPO_ID}::${spacedPath}`, path: spacedPath, branch: 'claude-DE-02', name: 'claude-DE-02' }
  })
  const runs = [run, spacedRun]

  // Exact path and terminal match.
  assert.equal(matchAgentEvent(statusEvent(), runs)?.taskId, 'DE-01')
  // Different repoId string before :: still matches by worktree path (not by workspaceId string).
  assert.equal(matchAgentEvent(statusEvent({ workspaceId: `different-repo-id::${WT_PATH}/` }), runs)?.taskId, 'DE-01')
  // Path with spaces and externalId: null matches by path.
  assert.equal(matchAgentEvent(statusEvent({ workspaceId: `${REPO_ID}::${spacedPath}`, terminalId: 'term_2' }), runs)?.taskId, 'DE-02')
  // Omitted terminalId still matches by worktree path.
  assert.equal(matchAgentEvent(statusEvent({ terminalId: undefined }), runs)?.taskId, 'DE-01')
  // Foreign terminal inside the SAME worktree is ignored.
  assert.equal(matchAgentEvent(statusEvent({ terminalId: 'term_manual' }), runs), null)
  // Foreign workspace is ignored, even if terminalId matches.
  assert.equal(matchAgentEvent(statusEvent({ workspaceId: `${REPO_ID}::/work/workspaces/other/main` }), runs), null)
  // Non-path workspaceId (e.g. identity:wt2:...) is ignored as unmatchable.
  assert.equal(matchAgentEvent(statusEvent({ workspaceId: 'identity:wt2:local:1234' }), runs), null)
  // workspaceId: null matches only by launched terminalId.
  assert.equal(matchAgentEvent(statusEvent({ workspaceId: null, terminalId: 'term_1' }), runs)?.taskId, 'DE-01')
  assert.equal(matchAgentEvent(statusEvent({ workspaceId: null, terminalId: 'term_other' }), runs), null)
  assert.equal(matchAgentEvent(statusEvent({ workspaceId: null, terminalId: undefined }), runs), null)
})

test('matchAgentEvent picks the newest run when two runs share a worktree path and terminalId is absent', () => {
  const older = makeRun({ taskId: 'DE-01', terminal: 'term_old', startedAt: 100 })
  const newer = makeRun({ taskId: 'DE-02', terminal: 'term_new', startedAt: 200 })
  assert.equal(matchAgentEvent(statusEvent({ terminalId: undefined }), [older, newer])?.taskId, 'DE-02')
  assert.equal(matchAgentEvent(statusEvent({ terminalId: 'term_old' }), [older, newer])?.taskId, 'DE-01')
})

test('matchWorkspaceRemoved matches by path even when workspaceId is not <repoId>::<path>', () => {
  const run = makeRun()
  assert.deepEqual(
    matchWorkspaceRemoved({ workspaceId: 'identity:wt2:local:abc', path: `${WT_PATH}/` }, [run]).map((r) => r.taskId),
    ['DE-01']
  )
  // Falls back to workspaceId when path is empty.
  assert.deepEqual(
    matchWorkspaceRemoved({ workspaceId: `other::${WT_PATH}`, path: '' }, [run]).map((r) => r.taskId),
    ['DE-01']
  )
  // Ignores foreign workspaces.
  assert.deepEqual(matchWorkspaceRemoved({ workspaceId: `${REPO_ID}::/work/other`, path: '/work/other' }, [run]), [])
})

test('AgentEventTracker drops repeats on (paneKey, state, mainAgent.state, mainAgent.outcome, mainAgent.stateStartedAt)', () => {
  let clock = 5000
  const tracker = new AgentEventTracker({ now: () => ++clock })
  const run = makeRun({ tasks: ['DE-01', 'DE-02'] })
  const runs = [run]
  let stored: Record<string, AgentProgress> = {}
  const feed = (e: AgentStatusEvent) => {
    const u = tracker.onStatus(e, runs, stored)
    if (u) stored = { ...stored, [u.key]: u.progress }
    return u
  }

  // First event accepted.
  const first = feed(statusEvent({ title: '⠋ Working', receivedAt: 2000 }))
  assert.ok(first)
  assert.equal(first.progress.hint, 'working')
  assert.deepEqual(first.progress.tasks, ['DE-01', 'DE-02'])

  // Spinner repeats (title and receivedAt change; 5-tuple identical) are dropped.
  assert.equal(feed(statusEvent({ title: '⠙ Working', receivedAt: 2100 })), null)
  assert.equal(feed(statusEvent({ title: '⠹ Working', receivedAt: 2200 })), null)
  assert.equal(
    agentEventDedupeKey(statusEvent({ title: 'a', receivedAt: 1 })),
    agentEventDedupeKey(statusEvent({ title: 'b', receivedAt: 2 }))
  )
  assert.equal(
    agentEventSignature(statusEvent({ title: 'a' })),
    agentEventSignature(statusEvent({ title: 'b' }))
  )

  // Changing stateStartedAt is NOT a repeat.
  const newTurn = feed(statusEvent({ mainAgent: { state: 'working', stateStartedAt: 3000 }, receivedAt: 3001 }))
  assert.ok(newTurn)
  assert.equal(newTurn.progress.stateStartedAt, 3000)

  // Changing state to done is NOT a repeat; its repeat IS dropped.
  const idle = feed(statusEvent({ state: 'done', mainAgent: { state: 'done', stateStartedAt: 4000 }, receivedAt: 4001 }))
  assert.equal(idle?.progress.hint, 'idle')
  assert.equal(feed(statusEvent({ state: 'done', mainAgent: { state: 'done', stateStartedAt: 4000 }, receivedAt: 4500 })), null)

  // Adding outcome: cancellation at the same stateStartedAt is NOT a repeat.
  const stopped = feed(
    statusEvent({ state: 'done', mainAgent: { state: 'done', outcome: 'cancellation', stateStartedAt: 4000 }, receivedAt: 4600 })
  )
  assert.equal(stopped?.progress.hint, 'stopped')
  assert.equal(stopped?.progress.outcome, 'cancellation')

  // Changing mainAgent.state alone is NOT a repeat.
  const mainChanged = feed(
    statusEvent({ state: 'done', mainAgent: { state: 'waiting', outcome: 'cancellation', stateStartedAt: 4000 }, receivedAt: 4700 })
  )
  assert.ok(mainChanged)

  // Different paneKey is NOT a repeat even with identical state tuple.
  const otherPane = feed(
    statusEvent({ paneKey: 'pane-2', state: 'done', mainAgent: { state: 'waiting', outcome: 'cancellation', stateStartedAt: 4000 }, receivedAt: 4800 })
  )
  assert.ok(otherPane)
  assert.equal(otherPane.progress.paneKey, 'pane-2')
})

test('AgentEventTracker suppresses repeats across cold restart and handles workspace.removed + forgetRun', () => {
  const run = makeRun()
  const runs = [run]
  const key = runStorageKey(run.dir, run.taskId)

  const t1 = new AgentEventTracker({ now: () => 100 })
  const u1 = t1.onStatus(statusEvent(), runs, {})
  assert.ok(u1)
  const stored: Record<string, AgentProgress> = { [key]: u1.progress }

  // Fresh tracker (simulating worker restart) drops repeat of persisted status.
  const t2 = new AgentEventTracker({ now: () => 200 })
  assert.equal(t2.onStatus(statusEvent({ title: 'Spinner 2', receivedAt: 9999 }), runs, stored), null)
  // Hydrate also seeds repeat memory; a new state still passes through.
  const t3 = new AgentEventTracker({ now: () => 300 })
  t3.hydrate(stored)
  assert.equal(t3.onStatus(statusEvent(), runs, {}), null)
  const u2 = t3.onStatus(statusEvent({ state: 'blocked', mainAgent: { state: 'blocked', stateStartedAt: 2500 } }), runs, stored)
  assert.ok(u2)
  if (!u2) return
  assert.equal(u2.progress.hint, 'needs-attention')

  // workspace.removed marks the run removed, preserves prior hint, and drops duplicate removal.
  const storedAfter = { [key]: u2.progress }
  const rem1 = t3.onWorkspaceRemoved({ workspaceId: 'identity:wt2:local:1', kind: 'worktree', path: WT_PATH }, runs, storedAfter)
  assert.equal(rem1.length, 1)
  assert.equal(rem1[0].progress.workspaceRemoved, true)
  assert.equal(rem1[0].progress.workspaceRemovedAt, 300)
  assert.equal(rem1[0].progress.hint, 'needs-attention')
  const rem2 = t3.onWorkspaceRemoved(
    { workspaceId: 'identity:wt2:local:1', kind: 'worktree', path: WT_PATH },
    runs,
    { [key]: rem1[0].progress }
  )
  assert.deepEqual(rem2, [])

  // After forgetRun, the same pane signature is accepted again (e.g. task re-run).
  t2.forgetRun(key)
  assert.ok(t2.onStatus(statusEvent(), runs, {}))

  // A new run with a new terminal is never suppressed by an earlier run's same paneKey.
  const newRun = makeRun({ terminal: 'term_2' })
  const t4 = new AgentEventTracker({ now: () => 400 })
  assert.ok(t4.onStatus(statusEvent({ terminalId: 'term_1', paneKey: 'shared-pane' }), [run], {}))
  assert.ok(t4.onStatus(statusEvent({ terminalId: 'term_2', paneKey: 'shared-pane' }), [newRun], {}))

  // After workspace.removed, a late duplicate of the last status is still suppressed via stored progress,
  // while a genuinely new final status is recorded without losing workspaceRemoved.
  const storedRemoved = { [key]: rem1[0].progress }
  assert.equal(
    t3.onStatus(statusEvent({ state: 'blocked', mainAgent: { state: 'blocked', stateStartedAt: 2500 } }), runs, storedRemoved),
    null
  )
  const lateCancel = t3.onStatus(
    statusEvent({ state: 'done', mainAgent: { state: 'done', outcome: 'cancellation', stateStartedAt: 2600 } }),
    runs,
    storedRemoved
  )
  assert.equal(lateCancel?.progress.hint, 'stopped')
  assert.equal(lateCancel?.progress.workspaceRemoved, true)
  assert.equal(lateCancel?.progress.workspaceRemovedAt, 300)
})

test('parseStoredRuns and parseStoredProgress skip malformed entries without throwing', () => {
  const validRun = makeRun()
  const runs = parseStoredRuns({
    good: validRun,
    nullEntry: null,
    missingTerminal: { ...validRun, terminal: '' },
    missingPath: { ...validRun, worktree: { id: 'x', path: '', branch: 'b', name: 'n' } },
    primitive: 'nope'
  })
  assert.equal(runs.length, 1)
  assert.equal(runs[0].taskId, 'DE-01')
  assert.deepEqual(parseStoredRuns(null), [])
  assert.deepEqual(parseStoredRuns(['array']), [])

  const tracker = new AgentEventTracker({ now: () => 500 })
  const u = tracker.onStatus(statusEvent(), [validRun], {})
  assert.ok(u)
  if (!u) return
  const parsed = parseStoredProgress({
    [u.key]: u.progress,
    broken: { dir: DIR },
    badHint: { ...u.progress, taskId: 'DE-99', hint: 'bogus', state: 'bogus', outcome: 'bogus' },
    withCheck: {
      ...u.progress,
      taskId: 'DE-10',
      check: {
        flag: 'stalled',
        reason: 'silent',
        flaggedAt: 400,
        lastOutputAt: 100,
        checkedAt: 500,
        terminalConnected: true,
        worktreePresent: true
      }
    },
    badCheck: { ...u.progress, taskId: 'DE-11', check: { flag: 'bogus' } }
  })
  assert.equal(parsed[u.key]?.hint, 'working')
  assert.equal(parsed[u.key]?.check, null)
  assert.equal(parsed.broken, undefined)
  assert.equal(parsed.badHint?.hint, null)
  assert.equal(parsed.badHint?.state, null)
  assert.equal(parsed.badHint?.outcome, null)
  assert.equal(parsed.withCheck?.check?.flag, 'stalled')
  assert.equal(parsed.withCheck?.check?.lastOutputAt, 100)
  assert.equal(parsed.badCheck?.check, null)
})

test('AgentEventTracker clears stalled and did-not-finish when the agent resumes, while preserving dead', () => {
  const run = makeRun()
  const key = runStorageKey(run.dir, run.taskId)
  const tracker = new AgentEventTracker({ now: () => 9_000 })

  const base: AgentProgress = {
    dir: DIR,
    taskId: 'DE-01',
    tasks: ['DE-01'],
    agent: 'claude',
    workspace: 'DE-01',
    worktreePath: WT_PATH,
    terminal: 'term_1',
    hint: 'working',
    state: 'working',
    mainAgentState: 'working',
    outcome: null,
    stateStartedAt: 100,
    receivedAt: 101,
    paneKey: 'pane-1',
    title: 'Claude',
    workspaceRemoved: false,
    workspaceRemovedAt: null,
    check: {
      flag: 'stalled',
      reason: 'stalled',
      flaggedAt: 500,
      lastOutputAt: 100,
      checkedAt: 500,
      terminalConnected: true,
      worktreePresent: true
    },
    updatedAt: 500
  }

  // New working turn clears stalled immediately.
  const resumed = tracker.onStatus(statusEvent({ mainAgent: { state: 'working', stateStartedAt: 600 } }), [run], { [key]: base })
  assert.equal(resumed?.progress.check, null)

  // Working event clears did-not-finish immediately; another idle/stopped event keeps did-not-finish.
  const dnf: AgentProgress = {
    ...base,
    hint: 'idle',
    state: 'done',
    mainAgentState: 'done',
    check: { ...base.check!, flag: 'did-not-finish', reason: 'idle' }
  }
  const stillIdle = tracker.onStatus(
    statusEvent({ state: 'done', mainAgent: { state: 'done', outcome: 'cancellation', stateStartedAt: 700 } }),
    [run],
    { [key]: dnf }
  )
  assert.equal(stillIdle?.progress.check?.flag, 'did-not-finish')
  const backToWork = tracker.onStatus(
    statusEvent({ state: 'working', mainAgent: { state: 'working', stateStartedAt: 800 } }),
    [run],
    { [key]: dnf }
  )
  assert.equal(backToWork?.progress.check, null)

  // Dead flag is preserved across late events until a health check clears it.
  const dead: AgentProgress = {
    ...base,
    check: { ...base.check!, flag: 'dead', reason: 'gone', terminalConnected: false }
  }
  const late = tracker.onStatus(
    statusEvent({ state: 'done', mainAgent: { state: 'done', stateStartedAt: 900 } }),
    [run],
    { [key]: dead }
  )
  assert.equal(late?.progress.check?.flag, 'dead')
})
