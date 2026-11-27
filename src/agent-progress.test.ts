// Pure unit tests for src/agent-progress.ts (AG-02, DO-08, ADR 0003): hint display labels/tones/
// summaries, matching active progress to `doing` tasks and sequences, attention task ids, merging
// storage with live updates, and terminal link tooltips.
import { assert, test } from 'orca/testing'
import { runStorageKey } from './agent-events.ts'
import {
  attentionTaskIds,
  flagDisplay,
  hintDisplay,
  mergeAgentProgress,
  progressBadge,
  progressByTask,
  progressForTask,
  terminalLinkTooltip
} from './agent-progress.ts'
import type { AgentProgress, BoardData, TaskView } from './protocol.ts'

const DIR = '/work/board'

function makeProgress(overrides: Partial<AgentProgress> = {}): AgentProgress {
  const taskId = overrides.taskId ?? 'DE-01'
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
    stateStartedAt: 1_700_000_000_000,
    receivedAt: 1_700_000_000_100,
    paneKey: 'pane-1',
    title: 'Claude Code',
    workspaceRemoved: false,
    workspaceRemovedAt: null,
    updatedAt: 1_700_000_000_100,
    ...overrides
  }
}

function makeTask(overrides: Partial<TaskView> = {}): TaskView {
  return {
    id: 'DE-01',
    title: 'Do the thing',
    description: '',
    group: 'DE',
    state: 'doing',
    requiresReview: true,
    commits: 0,
    assignedTo: 'claude',
    startedBy: 'claude',
    completedBy: null,
    blockedBy: [],
    issue: null,
    workspace: { actor: 'claude', branch: 'claude-DE-01' },
    dependsOn: [],
    dependents: [],
    ...overrides
  }
}

test('hintDisplay maps every hint, state and outcome to clear labels, tones and summaries', () => {
  assert.deepEqual(hintDisplay(makeProgress({ hint: 'working', state: 'working' })), {
    hint: 'working',
    label: 'agent working',
    tone: 'accent',
    summary: 'claude is working.'
  })

  assert.deepEqual(hintDisplay(makeProgress({ hint: 'needs-attention', state: 'blocked', mainAgentState: 'blocked' })), {
    hint: 'needs-attention',
    label: 'agent needs attention',
    tone: 'warning',
    summary: 'claude is blocked and needs attention.'
  })

  assert.deepEqual(hintDisplay(makeProgress({ hint: 'needs-attention', state: 'waiting', mainAgentState: 'waiting' })), {
    hint: 'needs-attention',
    label: 'agent needs attention',
    tone: 'warning',
    summary: 'claude is waiting for input.'
  })

  assert.deepEqual(
    hintDisplay(makeProgress({ hint: 'needs-attention', state: 'done', mainAgentState: 'done', outcome: 'failure' })),
    {
      hint: 'needs-attention',
      label: 'agent needs attention',
      tone: 'danger',
      summary: 'claude reported a failure and needs attention.'
    }
  )

  assert.deepEqual(hintDisplay(makeProgress({ hint: 'idle', state: 'done', mainAgentState: 'done', outcome: null })), {
    hint: 'idle',
    label: 'agent idle',
    tone: 'neutral',
    summary: 'claude is idle (not finished). Task stays doing until Dispatch finishes it.'
  })

  assert.deepEqual(
    hintDisplay(makeProgress({ hint: 'stopped', state: 'done', mainAgentState: 'done', outcome: 'cancellation' })),
    {
      hint: 'stopped',
      label: 'agent stopped',
      tone: 'warning',
      summary: 'claude was stopped (cancelled) while this task is still doing.'
    }
  )

  assert.deepEqual(
    hintDisplay(makeProgress({ hint: 'stopped', state: 'done', mainAgentState: 'done', outcome: 'interruption' })),
    {
      hint: 'stopped',
      label: 'agent stopped',
      tone: 'warning',
      summary: 'claude was stopped (interrupted) while this task is still doing.'
    }
  )

  assert.equal(hintDisplay(makeProgress({ hint: null, state: null, mainAgentState: null })), null)
  assert.equal(hintDisplay(makeProgress({ agent: '', hint: 'working' }))?.summary, 'The agent is working.')
})

test('progressForTask only matches doing tasks on the same board and matching actor', () => {
  const entry = makeProgress({ dir: `${DIR}/`, taskId: 'DE-01', agent: 'claude' })
  const entries = { [runStorageKey(DIR, 'DE-01')]: entry }

  assert.equal(progressForTask(DIR, makeTask({ id: 'DE-01', state: 'doing', assignedTo: 'claude' }), entries), entry)
  assert.equal(progressForTask(DIR, makeTask({ id: 'DE-01', state: 'doing', assignedTo: null }), entries), entry)

  for (const state of ['proposed', 'ready', 'blocked', 'review', 'done', 'paused']) {
    assert.equal(progressForTask(DIR, makeTask({ id: 'DE-01', state }), entries), null, `ignored in ${state}`)
  }
  assert.equal(progressForTask('/work/other-board', makeTask({ id: 'DE-01', state: 'doing' }), entries), null, 'other board ignored')
  assert.equal(
    progressForTask(DIR, makeTask({ id: 'DE-01', state: 'doing', assignedTo: 'codex' }), entries),
    null,
    'reassigned to another actor ignored'
  )
})

test('progressByTask follows sequence runs and picks the newest matching record', () => {
  const seq = makeProgress({
    taskId: 'DE-03',
    tasks: ['DE-03', 'DE-04', 'DE-05'],
    terminal: 'term_seq-1',
    updatedAt: 200
  })
  const olderDirect = makeProgress({
    taskId: 'DE-04',
    tasks: ['DE-04'],
    terminal: 'term_old-4',
    updatedAt: 100
  })
  const entries = {
    [runStorageKey(DIR, 'DE-03')]: seq,
    [runStorageKey(DIR, 'DE-04')]: olderDirect
  }
  const board: Pick<BoardData, 'dir' | 'tasks'> = {
    dir: DIR,
    tasks: [
      makeTask({ id: 'DE-03', state: 'done', assignedTo: null, completedBy: 'claude' }),
      makeTask({ id: 'DE-04', state: 'doing', assignedTo: 'claude' }),
      makeTask({ id: 'DE-05', state: 'blocked', assignedTo: null })
    ]
  }
  const map = progressByTask(board, entries)
  assert.deepEqual([...map.keys()], ['DE-04'])
  assert.equal(map.get('DE-04')?.terminal, 'term_seq-1', 'newer sequence run wins over older direct run')

  // On equal updatedAt, a direct entry for the task wins over a sequence entry.
  const tiedDirect = { ...olderDirect, updatedAt: 200 }
  const tied = progressByTask(board, { ...entries, [runStorageKey(DIR, 'DE-04')]: tiedDirect })
  assert.equal(tied.get('DE-04')?.terminal, 'term_old-4')
})

test('attentionTaskIds includes needs-attention hints and dead, stalled, did-not-finish flags', () => {
  const mkCheck = (flag: 'dead' | 'stalled' | 'did-not-finish' | null) => ({
    flag,
    reason: flag ? `reason ${flag}` : null,
    flaggedAt: flag ? 100 : null,
    lastOutputAt: 50,
    checkedAt: 100,
    terminalConnected: flag !== 'dead',
    worktreePresent: flag !== 'dead'
  })
  const map = new Map<string, AgentProgress>([
    ['DE-01', makeProgress({ taskId: 'DE-01', hint: 'working', check: mkCheck(null) })],
    ['DE-02', makeProgress({ taskId: 'DE-02', hint: 'needs-attention', state: 'waiting' })],
    ['DE-03', makeProgress({ taskId: 'DE-03', hint: 'idle', state: 'done' })],
    ['DE-04', makeProgress({ taskId: 'DE-04', hint: 'stopped', state: 'done', outcome: 'cancellation' })],
    ['DE-05', makeProgress({ taskId: 'DE-05', hint: 'needs-attention', state: 'done', outcome: 'failure' })],
    ['DE-06', makeProgress({ taskId: 'DE-06', hint: null, state: null })],
    ['DE-07', makeProgress({ taskId: 'DE-07', hint: null, state: null, check: mkCheck('dead') })],
    ['DE-08', makeProgress({ taskId: 'DE-08', hint: 'working', check: mkCheck('stalled') })],
    ['DE-09', makeProgress({ taskId: 'DE-09', hint: 'idle', state: 'done', check: mkCheck('did-not-finish') })]
  ])
  assert.deepEqual([...attentionTaskIds(map)].sort(), ['DE-02', 'DE-05', 'DE-07', 'DE-08', 'DE-09'])
})

test('flagDisplay and progressBadge map dead, stalled and did-not-finish flags and prioritize them over hints', () => {
  assert.equal(flagDisplay(makeProgress({ check: null })), null)
  assert.equal(
    flagDisplay(
      makeProgress({
        check: { flag: null, reason: null, flaggedAt: null, lastOutputAt: 1, checkedAt: 2, terminalConnected: true, worktreePresent: true }
      })
    ),
    null
  )

  const dead = makeProgress({
    hint: 'working',
    check: {
      flag: 'dead',
      reason: "claude's terminal was closed while this task is still doing.",
      flaggedAt: 500,
      lastOutputAt: 100,
      checkedAt: 500,
      terminalConnected: false,
      worktreePresent: true
    }
  })
  assert.deepEqual(flagDisplay(dead), {
    flag: 'dead',
    label: 'agent dead',
    tone: 'danger',
    summary: "claude's terminal was closed while this task is still doing."
  })
  assert.equal(progressBadge(dead)?.label, 'agent dead')
  assert.equal(progressBadge(dead)?.tone, 'danger')
  assert.equal(progressBadge(dead)?.flag, 'dead')
  assert.equal(progressBadge(dead)?.hint, 'working')

  const stalled = makeProgress({
    hint: 'working',
    check: {
      flag: 'stalled',
      reason: 'claude is still working with no new output for over 5 min.',
      flaggedAt: 600,
      lastOutputAt: 100,
      checkedAt: 600,
      terminalConnected: true,
      worktreePresent: true
    }
  })
  assert.equal(progressBadge(stalled)?.label, 'agent stalled')
  assert.equal(progressBadge(stalled)?.tone, 'warning')

  const dnf = makeProgress({
    hint: 'idle',
    state: 'done',
    check: {
      flag: 'did-not-finish',
      reason: 'claude is idle while this task is still doing.',
      flaggedAt: 700,
      lastOutputAt: 650,
      checkedAt: 700,
      terminalConnected: true,
      worktreePresent: true
    }
  })
  assert.equal(progressBadge(dnf)?.label, 'did not finish')
  assert.equal(progressBadge(dnf)?.tone, 'warning')

  // Falls back to hint when no flag is active, and null when neither is present.
  assert.equal(progressBadge(makeProgress({ hint: 'working', check: null }))?.label, 'agent working')
  assert.equal(progressBadge(makeProgress({ hint: null, state: null, check: null })), null)
})

test('mergeAgentProgress parses storage defensively and merges live updates by updatedAt', () => {
  const k1 = runStorageKey(DIR, 'DE-01')
  const k2 = runStorageKey(DIR, 'DE-02')
  const stored1 = makeProgress({ taskId: 'DE-01', hint: 'working', updatedAt: 200 })
  const liveOlder = makeProgress({ taskId: 'DE-01', hint: 'idle', updatedAt: 100 })
  const liveNewer = makeProgress({ taskId: 'DE-01', hint: 'stopped', updatedAt: 200 })
  const liveOnly = makeProgress({ taskId: 'DE-02', hint: 'needs-attention', updatedAt: 150 })

  const mergedOlder = mergeAgentProgress({ [k1]: stored1, broken: { dir: DIR } }, { [k1]: liveOlder, [k2]: liveOnly })
  assert.equal(mergedOlder[k1]?.hint, 'working', 'newer storage entry is kept over older live event')
  assert.equal(mergedOlder[k2]?.hint, 'needs-attention')
  assert.equal(mergedOlder.broken, undefined)

  const mergedTied = mergeAgentProgress({ [k1]: stored1 }, { [k1]: liveNewer })
  assert.equal(mergedTied[k1]?.hint, 'stopped', 'live event wins on equal timestamp')

  // Trailing slash differences in dir reconcile under one canonical key rather than duplicating.
  const slashedLive = makeProgress({ dir: `${DIR}/`, taskId: 'DE-01', hint: 'idle', updatedAt: 100 })
  const mergedSlashed = mergeAgentProgress({ [k1]: stored1 }, { [runStorageKey(`${DIR}/`, 'DE-01')]: slashedLive })
  assert.deepEqual(Object.keys(mergedSlashed), [k1])
  assert.equal(mergedSlashed[k1]?.hint, 'working', 'older live event with trailing slash does not shadow newer storage entry')
})

test('terminalLinkTooltip names the agent, task and exact orca terminal switch command', () => {
  assert.equal(
    terminalLinkTooltip('DE-02', makeProgress({ agent: 'codex', terminal: 'term_abc-123' })),
    'Open codex terminal for DE-02: orca terminal switch --terminal term_abc-123'
  )
  assert.equal(
    terminalLinkTooltip('DE-02', makeProgress({ agent: '', terminal: 'term_abc-123' })),
    'Open agent terminal for DE-02: orca terminal switch --terminal term_abc-123'
  )
})
