// Pure unit tests over recorded `orca terminal show --terminal <id> --json` and
// `orca worktree list --json` outputs (AG-03, DO-08, ADR 0003): dead, stalled and did-not-finish
// flags, precedence, recovery, transient/truncated tolerance, and active-run matching.
import { assert, test } from 'orca/testing'
import type { TrackedRun } from './agent-events.ts'
import {
  activeRunsForDoingTasks,
  applyHealthCheck,
  evaluateAgentHealth,
  findReattachedTerminal,
  formatStallThreshold,
  parseTerminalListOutput,
  parseTerminalShowOutput,
  parseWorktreeListOutput,
  resolveStaleTerminal,
  STALL_THRESHOLD_MS,
  type WorktreeListProbe
} from './agent-health.ts'
import {
  HEALTH_REPO_ID,
  HEALTH_TERMINAL_SHOW,
  recordedTerminalList,
  recordedTerminalShow,
  recordedWorktreeList
} from './fixtures-agent-health.ts'
import { RUN_ORCA } from './fixtures-run.ts'
import type { AgentProgress } from './protocol.ts'

const DIR = '/work/board'
const WT_PATH = '/work/workspaces/repo/claude-DE-01'
const LIVE_OUTPUT_AT = 1_795_760_924_900

function makeRun(overrides: Partial<TrackedRun> = {}): TrackedRun {
  const taskId = overrides.taskId ?? 'DE-01'
  return {
    dir: DIR,
    taskId,
    agent: 'claude',
    worktree: { path: WT_PATH, id: `${HEALTH_REPO_ID}::${WT_PATH}` },
    workspace: taskId,
    terminal: 'term_8a5375e4-ec10-4165-b31a-1415fb0c09c7',
    tasks: [taskId],
    startedAt: LIVE_OUTPUT_AT - 60_000,
    ...overrides
  }
}

function makeProgress(overrides: Partial<AgentProgress> = {}): AgentProgress {
  const taskId = overrides.taskId ?? 'DE-01'
  return {
    dir: DIR,
    taskId,
    tasks: [taskId],
    agent: 'claude',
    workspace: taskId,
    worktreePath: WT_PATH,
    terminal: 'term_8a5375e4-ec10-4165-b31a-1415fb0c09c7',
    hint: 'working',
    state: 'working',
    mainAgentState: 'working',
    outcome: null,
    stateStartedAt: LIVE_OUTPUT_AT - 30_000,
    receivedAt: LIVE_OUTPUT_AT - 29_900,
    paneKey: 'pane-1',
    title: 'Claude Code',
    workspaceRemoved: false,
    workspaceRemovedAt: null,
    check: null,
    updatedAt: LIVE_OUTPUT_AT - 29_900,
    ...overrides
  }
}

const worktreesPresent = (paths: string[] = [WT_PATH]): WorktreeListProbe =>
  parseWorktreeListOutput(recordedWorktreeList(paths.map((p) => ({ path: p }))))

const worktreesEmpty = (): WorktreeListProbe => parseWorktreeListOutput(recordedWorktreeList([]))

test('parses recorded orca terminal show outputs: live, no-output, closed, stale and transient errors', () => {
  const live = parseTerminalShowOutput(HEALTH_TERMINAL_SHOW.live_agent.stdout)
  assert.equal(live.kind, 'ok')
  if (live.kind === 'ok') {
    assert.equal(live.terminal.connected, true)
    assert.equal(live.terminal.orphaned, false)
    assert.equal(live.terminal.lastOutputAt, LIVE_OUTPUT_AT)
    assert.equal(live.terminal.agentIdentity, 'claude')
    assert.equal(live.terminal.exitCause, null)
  }

  const noOut = parseTerminalShowOutput(HEALTH_TERMINAL_SHOW.live_no_output.stdout)
  assert.equal(noOut.kind, 'ok')
  if (noOut.kind === 'ok') {
    assert.equal(noOut.terminal.connected, true)
    assert.equal(noOut.terminal.lastOutputAt, null)
    assert.equal(noOut.terminal.agentIdentity, 'codex')
  }

  const closed = parseTerminalShowOutput(HEALTH_TERMINAL_SHOW.closed_operator.stdout)
  assert.equal(closed.kind, 'ok')
  if (closed.kind === 'ok') {
    assert.equal(closed.terminal.connected, false)
    assert.equal(closed.terminal.orphaned, true)
    assert.deepEqual(closed.terminal.exitCause, { kind: 'operator_close' })
  }

  const stale = parseTerminalShowOutput(HEALTH_TERMINAL_SHOW.stale_handle.stdout)
  assert.equal(stale.kind, 'gone')
  if (stale.kind === 'gone') assert.equal(stale.code, 'terminal_handle_stale')

  const transient = parseTerminalShowOutput(HEALTH_TERMINAL_SHOW.transient_error.stdout)
  assert.equal(transient.kind, 'error')
  if (transient.kind === 'error') assert.equal(transient.code, 'runtime_busy')

  assert.equal(parseTerminalShowOutput('not json').kind, 'error')
})

test('flags dead when terminal is closed, orphaned, stale, or worktree is gone (recorded terminal show)', () => {
  const run = makeRun()
  const now = LIVE_OUTPUT_AT + 10_000

  // 1. Closed terminal (recorded RUN_ORCA.terminal_show_closed) with worktree still present.
  const closedCheck = evaluateAgentHealth({
    run,
    progress: makeProgress({ hint: 'working' }),
    terminal: parseTerminalShowOutput(HEALTH_TERMINAL_SHOW.closed_operator.stdout),
    worktrees: worktreesPresent(),
    now
  })
  assert.equal(closedCheck?.flag, 'dead')
  assert.equal(closedCheck?.terminalConnected, false)
  assert.equal(closedCheck?.worktreePresent, true)
  assert.equal(closedCheck?.flaggedAt, now)
  assert.match(closedCheck?.reason ?? '', /terminal was closed/)

  // 2. Stale terminal handle (`terminal_handle_stale`) with worktree still present.
  const staleCheck = evaluateAgentHealth({
    run,
    progress: null,
    terminal: parseTerminalShowOutput(HEALTH_TERMINAL_SHOW.stale_handle.stdout),
    worktrees: worktreesPresent(),
    now
  })
  assert.equal(staleCheck?.flag, 'dead')
  assert.equal(staleCheck?.terminalConnected, false)
  assert.equal(staleCheck?.worktreePresent, true)
  assert.match(staleCheck?.reason ?? '', /terminal is gone/)

  // 3. Worktree removed from `orca worktree list --json` while terminal is still connected.
  const missingWtCheck = evaluateAgentHealth({
    run,
    progress: makeProgress({ hint: 'working' }),
    terminal: parseTerminalShowOutput(HEALTH_TERMINAL_SHOW.live_agent.stdout),
    worktrees: worktreesEmpty(),
    now
  })
  assert.equal(missingWtCheck?.flag, 'dead')
  assert.equal(missingWtCheck?.terminalConnected, true)
  assert.equal(missingWtCheck?.worktreePresent, false)
  assert.match(missingWtCheck?.reason ?? '', /worktree is gone/)

  // 4. Both worktree and terminal gone.
  const bothGone = evaluateAgentHealth({
    run,
    progress: makeProgress({ hint: 'idle', state: 'done', mainAgentState: 'done' }),
    terminal: parseTerminalShowOutput(HEALTH_TERMINAL_SHOW.stale_handle.stdout),
    worktrees: worktreesEmpty(),
    now
  })
  assert.equal(bothGone?.flag, 'dead', 'dead takes precedence over did-not-finish')
  assert.equal(bothGone?.terminalConnected, false)
  assert.equal(bothGone?.worktreePresent, false)
  assert.match(bothGone?.reason ?? '', /worktree and terminal are gone/)

  // 5. `workspaceRemoved` event still flags dead even if `orca worktree list` transiently fails.
  const eventRemoved = evaluateAgentHealth({
    run,
    progress: makeProgress({ hint: 'working', workspaceRemoved: true, workspaceRemovedAt: now - 100 }),
    terminal: parseTerminalShowOutput(HEALTH_TERMINAL_SHOW.live_agent.stdout),
    worktrees: { kind: 'error', code: 'timeout', message: 'timed out' },
    now
  })
  assert.equal(eventRemoved?.flag, 'dead')
  assert.equal(eventRemoved?.worktreePresent, false)
})

test('does not falsely flag dead on truncated worktree list, omitted local host, or transient terminal error', () => {
  const run = makeRun()
  const now = LIVE_OUTPUT_AT + 10_000

  const truncatedWt = parseWorktreeListOutput(recordedWorktreeList([], { truncated: true }))
  const checkTruncated = evaluateAgentHealth({
    run,
    progress: makeProgress({ hint: 'working' }),
    terminal: parseTerminalShowOutput(HEALTH_TERMINAL_SHOW.live_agent.stdout),
    worktrees: truncatedWt,
    now
  })
  assert.equal(checkTruncated?.flag, null)
  assert.equal(checkTruncated?.worktreePresent, null)

  const omittedHost = parseWorktreeListOutput(recordedWorktreeList([], { omittedHostIds: ['local'] }))
  const checkOmitted = evaluateAgentHealth({
    run,
    progress: makeProgress({ hint: 'working' }),
    terminal: parseTerminalShowOutput(HEALTH_TERMINAL_SHOW.live_agent.stdout),
    worktrees: omittedHost,
    now
  })
  assert.equal(checkOmitted?.flag, null)
  assert.equal(checkOmitted?.worktreePresent, null)

  // Transient `orca terminal show` error while working returns null (inconclusive, keeps prior state).
  const checkTransient = evaluateAgentHealth({
    run,
    progress: makeProgress({ hint: 'working' }),
    terminal: parseTerminalShowOutput(HEALTH_TERMINAL_SHOW.transient_error.stdout),
    worktrees: worktreesPresent(),
    now
  })
  assert.equal(checkTransient, null)
})

test('flags stalled when working with no new output past threshold, and clears when output resumes', () => {
  const run = makeRun()
  const terminal = parseTerminalShowOutput(HEALTH_TERMINAL_SHOW.live_agent.stdout)

  // Fresh output (below threshold) -> healthy, no flag.
  const active = evaluateAgentHealth({
    run,
    progress: makeProgress({ hint: 'working' }),
    terminal,
    worktrees: worktreesPresent(),
    now: LIVE_OUTPUT_AT + STALL_THRESHOLD_MS - 1
  })
  assert.equal(active?.flag, null)
  assert.equal(active?.lastOutputAt, LIVE_OUTPUT_AT)
  assert.equal(active?.terminalConnected, true)
  assert.equal(active?.worktreePresent, true)

  // Silent at threshold -> flagged stalled.
  const stalledAt = LIVE_OUTPUT_AT + STALL_THRESHOLD_MS
  const stalled = evaluateAgentHealth({
    run,
    progress: makeProgress({ hint: 'working' }),
    terminal,
    worktrees: worktreesPresent(),
    now: stalledAt
  })
  assert.equal(stalled?.flag, 'stalled')
  assert.equal(stalled?.flaggedAt, stalledAt)
  assert.equal(stalled?.lastOutputAt, LIVE_OUTPUT_AT)
  assert.match(stalled?.reason ?? '', /no new output for over 5 min/)

  // Re-check later keeps original flaggedAt.
  const progressWithStall = makeProgress({ hint: 'working', check: stalled })
  const stillStalled = evaluateAgentHealth({
    run,
    progress: progressWithStall,
    terminal,
    worktrees: worktreesPresent(),
    now: stalledAt + 60_000
  })
  assert.equal(stillStalled?.flag, 'stalled')
  assert.equal(stillStalled?.flaggedAt, stalledAt, 'preserves original flaggedAt across unchanged re-checks')
  assert.equal(applyHealthCheck(run, progressWithStall, stillStalled, stalledAt + 60_000), null, 'unchanged re-check skips update')

  // Output resumes -> stalled flag clears and emits an update.
  const resumedTerminal = parseTerminalShowOutput(
    recordedTerminalShow({ handle: run.terminal, worktreePath: WT_PATH, lastOutputAt: stalledAt + 90_000 }).stdout
  )
  const recovered = evaluateAgentHealth({
    run,
    progress: progressWithStall,
    terminal: resumedTerminal,
    worktrees: worktreesPresent(),
    now: stalledAt + 95_000
  })
  assert.equal(recovered?.flag, null)
  assert.equal(recovered?.flaggedAt, null)
  const clearUpdate = applyHealthCheck(run, progressWithStall, recovered, stalledAt + 95_000)
  assert.ok(clearUpdate)
  assert.equal(clearUpdate?.previousFlag, 'stalled')
  assert.equal(clearUpdate?.nextFlag, null)
})

test('handles lastOutputAt: null, new working turns, no-event runs, and needs-attention hints cleanly', () => {
  const run = makeRun({
    agent: 'codex',
    terminal: 'term_c6276241-a623-4b6c-b3de-9bce33a8e395',
    worktree: { path: '/work/workspaces/repo/codex-DE-02', id: `${HEALTH_REPO_ID}::/work/workspaces/repo/codex-DE-02` },
    startedAt: 1_000_000
  })
  const noOutTerm = parseTerminalShowOutput(HEALTH_TERMINAL_SHOW.live_no_output.stdout)
  const wts = worktreesPresent(['/work/workspaces/repo/codex-DE-02'])

  // `lastOutputAt: null` below threshold -> not stalled.
  const young = evaluateAgentHealth({
    run,
    progress: null,
    terminal: noOutTerm,
    worktrees: wts,
    now: 1_000_000 + 60_000
  })
  assert.equal(young?.flag, null)
  assert.equal(applyHealthCheck(run, undefined, young, 1_060_000), null, 'does not create storage entry for healthy run without events')

  // `lastOutputAt: null` past threshold -> flagged stalled even with no prior status event.
  const old = evaluateAgentHealth({
    run,
    progress: null,
    terminal: noOutTerm,
    worktrees: wts,
    now: 1_000_000 + STALL_THRESHOLD_MS
  })
  assert.equal(old?.flag, 'stalled')
  assert.match(old?.reason ?? '', /no terminal output for over 5 min/)
  const created = applyHealthCheck(run, undefined, old, 1_000_000 + STALL_THRESHOLD_MS)
  assert.ok(created)
  assert.equal(created?.progress.hint, null)
  assert.equal(created?.progress.check?.flag, 'stalled')

  // A new working turn (`stateStartedAt` newer than stale `lastOutputAt`) is not falsely stalled.
  const liveOldOutput = parseTerminalShowOutput(
    recordedTerminalShow({ handle: run.terminal, worktreePath: run.worktree.path, lastOutputAt: 1_000_000 }).stdout
  )
  const freshTurn = evaluateAgentHealth({
    run,
    progress: makeProgress({
      agent: 'codex',
      terminal: run.terminal,
      worktreePath: run.worktree.path,
      hint: 'working',
      stateStartedAt: 2_000_000
    }),
    terminal: liveOldOutput,
    worktrees: wts,
    now: 2_005_000
  })
  assert.equal(freshTurn?.flag, null)

  // Waiting / blocked (`needs-attention`) is never flagged stalled even with old lastOutputAt.
  const waiting = evaluateAgentHealth({
    run,
    progress: makeProgress({
      agent: 'codex',
      terminal: run.terminal,
      worktreePath: run.worktree.path,
      hint: 'needs-attention',
      state: 'waiting',
      mainAgentState: 'waiting',
      stateStartedAt: 1_000_000
    }),
    terminal: liveOldOutput,
    worktrees: wts,
    now: 2_000_000
  })
  assert.equal(waiting?.flag, null)
})

test('flags did-not-finish when agent is idle or stopped while task is still doing', () => {
  const run = makeRun()
  const terminal = parseTerminalShowOutput(HEALTH_TERMINAL_SHOW.live_agent.stdout)
  const now = LIVE_OUTPUT_AT + 5_000

  const idleCheck = evaluateAgentHealth({
    run,
    progress: makeProgress({ hint: 'idle', state: 'done', mainAgentState: 'done', outcome: null }),
    terminal,
    worktrees: worktreesPresent(),
    now
  })
  assert.equal(idleCheck?.flag, 'did-not-finish')
  assert.equal(idleCheck?.flaggedAt, now)
  assert.equal(idleCheck?.terminalConnected, true)
  assert.match(idleCheck?.reason ?? '', /idle while this task is still doing/)

  const cancelledCheck = evaluateAgentHealth({
    run,
    progress: makeProgress({ hint: 'stopped', state: 'done', mainAgentState: 'done', outcome: 'cancellation' }),
    terminal,
    worktrees: worktreesPresent(),
    now
  })
  assert.equal(cancelledCheck?.flag, 'did-not-finish')
  assert.match(cancelledCheck?.reason ?? '', /cancelled while this task is still doing/)

  const interruptedCheck = evaluateAgentHealth({
    run,
    progress: makeProgress({ hint: 'stopped', state: 'done', mainAgentState: 'done', outcome: 'interruption' }),
    terminal,
    worktrees: worktreesPresent(),
    now
  })
  assert.equal(interruptedCheck?.flag, 'did-not-finish')
  assert.match(interruptedCheck?.reason ?? '', /interrupted while this task is still doing/)

  // Failure already has hint: 'needs-attention' and stays unflagged so its danger hint remains primary.
  const failedCheck = evaluateAgentHealth({
    run,
    progress: makeProgress({ hint: 'needs-attention', state: 'done', mainAgentState: 'done', outcome: 'failure' }),
    terminal,
    worktrees: worktreesPresent(),
    now
  })
  assert.equal(failedCheck?.flag, null)
})

test('activeRunsForDoingTasks matches single tasks, follows sequences, ignores reassigned tasks, and skips empty doing', () => {
  const seqRun = makeRun({ taskId: 'DE-03', tasks: ['DE-03', 'DE-04', 'DE-05'], terminal: 'term_seq', startedAt: 200 })
  const oldDirect = makeRun({ taskId: 'DE-04', tasks: ['DE-04'], terminal: 'term_old', startedAt: 100 })
  const otherBoard = makeRun({ dir: '/work/other-board', taskId: 'DE-01', terminal: 'term_other', startedAt: 300 })

  assert.deepEqual(activeRunsForDoingTasks(DIR, [], [seqRun]), [])

  // Sequence run covers DE-04 when DE-03 is done and DE-04 is doing.
  const active = activeRunsForDoingTasks(
    `${DIR}/`,
    [
      { id: 'DE-04', assignedTo: 'claude' },
      { id: 'DE-01', assignedTo: 'codex' }
    ],
    [seqRun, oldDirect, otherBoard]
  )
  assert.equal(active.length, 1)
  assert.equal(active[0].run.terminal, 'term_seq')
  assert.deepEqual(active[0].taskIds, ['DE-04'])

  // Reassigned to another actor -> ignored.
  assert.deepEqual(activeRunsForDoingTasks(DIR, [{ id: 'DE-04', assignedTo: 'codex' }], [seqRun]), [])
})

test('formatStallThreshold formats seconds, minutes and hours cleanly', () => {
  assert.equal(formatStallThreshold(30_000), '30 s')
  assert.equal(formatStallThreshold(5 * 60_000), '5 min')
  assert.equal(formatStallThreshold(90_000), '1 min 30 s')
  assert.equal(formatStallThreshold(60 * 60_000), '1 hr')
  assert.equal(formatStallThreshold(90 * 60_000), '1 hr 30 min')
})

test('resolveStaleTerminal re-attaches to a connected matching agent terminal in the worktree and flags dead only when none exists', () => {
  const run = makeRun({ agent: 'claude', terminal: 'term_stale-1' })
  const goneProbe = parseTerminalShowOutput(HEALTH_TERMINAL_SHOW.stale_handle.stdout)
  assert.equal(goneProbe.kind, 'gone')
  if (goneProbe.kind !== 'gone') return

  // Live claude terminal alongside a plain shell, a codex terminal, a disconnected claude terminal, and another worktree's claude terminal.
  const listWithMatch = parseTerminalListOutput(
    recordedTerminalList([
      { handle: 'term_shell-1', worktreePath: WT_PATH, agentIdentity: null, lastOutputAt: LIVE_OUTPUT_AT + 10_000 },
      { handle: 'term_codex-2', worktreePath: WT_PATH, agentIdentity: 'codex', lastOutputAt: LIVE_OUTPUT_AT + 10_000 },
      { handle: 'term_dead-3', worktreePath: WT_PATH, agentIdentity: 'claude', connected: false, lastOutputAt: LIVE_OUTPUT_AT + 10_000 },
      { handle: 'term_otherwt-4', worktreePath: '/work/workspaces/repo/other', agentIdentity: 'claude', lastOutputAt: LIVE_OUTPUT_AT + 10_000 },
      { handle: 'term_claude-old', worktreePath: WT_PATH, agentIdentity: 'claude', lastOutputAt: LIVE_OUTPUT_AT - 5_000 },
      { handle: 'term_claude-new', worktreePath: WT_PATH, agentIdentity: 'Claude', lastOutputAt: LIVE_OUTPUT_AT + 2_000 }
    ])
  )
  assert.equal(listWithMatch.kind, 'ok')
  const reattached = resolveStaleTerminal(goneProbe, listWithMatch, run)
  assert.equal(reattached.reattached, 'term_claude-new', 'picks connected matching agent with newest lastOutputAt')
  assert.equal(reattached.probe.kind, 'ok')
  if (reattached.probe.kind === 'ok') {
    assert.equal(reattached.probe.terminal.handle, 'term_claude-new')
    assert.equal(reattached.probe.terminal.connected, true)
  }

  // Excluded handle (claimed by another run) is skipped in favour of the next matching terminal.
  if (listWithMatch.kind === 'ok') {
    const fallback = findReattachedTerminal(listWithMatch.terminals, run, { excludeHandles: new Set(['term_claude-new']) })
    assert.equal(fallback?.handle, 'term_claude-old')
  }

  // No matching connected agent terminal -> stays gone (dead).
  const listNoMatch = parseTerminalListOutput(
    recordedTerminalList([
      { handle: 'term_shell-1', worktreePath: WT_PATH, agentIdentity: null },
      { handle: 'term_codex-2', worktreePath: WT_PATH, agentIdentity: 'codex' },
      { handle: 'term_closed-3', worktreePath: WT_PATH, agentIdentity: 'claude', connected: false, exitCause: { kind: 'operator_close' } }
    ])
  )
  const stillDead = resolveStaleTerminal(goneProbe, listNoMatch, run)
  assert.equal(stillDead.reattached, null)
  assert.equal(stillDead.probe.kind, 'gone')

  // Truncated / omitted / transient terminal list error -> inconclusive (`error`), never falsely dead.
  const truncatedList = parseTerminalListOutput(recordedTerminalList([], { truncated: true }))
  assert.equal(resolveStaleTerminal(goneProbe, truncatedList, run).probe.kind, 'error')

  const transientList = parseTerminalListOutput(HEALTH_TERMINAL_SHOW.transient_error.stdout)
  assert.equal(resolveStaleTerminal(goneProbe, transientList, run).probe.kind, 'error')

  // applyHealthCheck emits an update when a terminal handle re-attached even if flag stays null.
  const prev = makeProgress({ terminal: 'term_stale-1', hint: 'working', check: null })
  const reattachedRun = { ...run, terminal: 'term_claude-new' }
  const healthyCheck = evaluateAgentHealth({
    run: reattachedRun,
    progress: { ...prev, terminal: 'term_claude-new' },
    terminal: reattached.probe,
    worktrees: worktreesPresent(),
    now: LIVE_OUTPUT_AT + 5_000
  })
  assert.equal(healthyCheck?.flag, null)
  const update = applyHealthCheck(reattachedRun, prev, healthyCheck, LIVE_OUTPUT_AT + 5_000, { reattachedFrom: 'term_stale-1' })
  assert.ok(update, 're-attached terminal emits progress update even when healthy')
  assert.equal(update?.progress.terminal, 'term_claude-new')
  assert.equal(update?.progress.check?.flag, null)
})

test('recorded Orca 1.4.278 antigravity terminal show: live, closed and stale-handle re-attachment match agentIdentity (AG-11)', () => {
  const agPath = '/work/workspaces/repo/antigravity-DE-01'
  const agHandle = 'term_7523f9ad-13e0-4cf7-9966-080b9a63e86a'
  const agLastOutput = 1_795_809_819_800
  const agRun = makeRun({
    agent: 'antigravity',
    terminal: agHandle,
    worktree: { path: agPath, id: `${HEALTH_REPO_ID}::${agPath}` },
    startedAt: agLastOutput - 5_000
  })

  const live = parseTerminalShowOutput(RUN_ORCA.terminal_show_antigravity.stdout)
  assert.equal(live.kind, 'ok')
  if (live.kind === 'ok') {
    assert.equal(live.terminal.connected, true)
    assert.equal(live.terminal.title, 'Terminal 1')
    assert.equal(live.terminal.agentIdentity, 'antigravity')
    assert.equal(live.terminal.lastOutputAt, agLastOutput)
  }

  const healthy = evaluateAgentHealth({
    run: agRun,
    progress: makeProgress({
      agent: 'antigravity',
      terminal: agHandle,
      worktreePath: agPath,
      title: 'Terminal 1',
      stateStartedAt: agLastOutput - 1_000
    }),
    terminal: live,
    worktrees: worktreesPresent([agPath]),
    now: agLastOutput + 10_000
  })
  assert.equal(healthy?.flag, null)
  assert.equal(healthy?.terminalConnected, true)

  const closed = parseTerminalShowOutput(RUN_ORCA.terminal_show_antigravity_closed.stdout)
  assert.equal(closed.kind, 'ok')
  if (closed.kind === 'ok') {
    assert.equal(closed.terminal.connected, false)
    assert.equal(closed.terminal.orphaned, true)
    assert.equal(closed.terminal.agentIdentity, 'antigravity')
    assert.deepEqual(closed.terminal.exitCause, { kind: 'operator_close' })
  }
  const dead = evaluateAgentHealth({
    run: agRun,
    progress: makeProgress({ agent: 'antigravity', terminal: agHandle, worktreePath: agPath }),
    terminal: closed,
    worktrees: worktreesPresent([agPath]),
    now: agLastOutput + 60_000
  })
  assert.equal(dead?.flag, 'dead')
  assert.match(dead?.reason ?? '', /antigravity's terminal was closed/)

  const gone = parseTerminalShowOutput(HEALTH_TERMINAL_SHOW.stale_handle.stdout)
  assert.equal(gone.kind, 'gone')
  if (gone.kind !== 'gone') return
  const list = parseTerminalListOutput(
    recordedTerminalList([
      { handle: 'term_shell', worktreePath: agPath, title: 'Terminal 1', agentIdentity: null, lastOutputAt: agLastOutput + 2_000 },
      { handle: agHandle, worktreePath: agPath, title: 'Terminal 1', agentIdentity: 'antigravity', lastOutputAt: agLastOutput }
    ])
  )
  const reattached = resolveStaleTerminal(gone, list, agRun)
  assert.equal(reattached.reattached, agHandle, 're-attaches by agentIdentity: antigravity even though title is Terminal 1')
})
