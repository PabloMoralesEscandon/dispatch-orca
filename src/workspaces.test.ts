// Pure tests for src/workspaces.ts: parsing Dispatch workspaces and Orca worktrees, pairing them
// by external id or normalized path, orphan detection (WS-03), sorting, porcelain status parsing
// and summary counts.
import { assert, test } from 'orca/testing'
import type { TrackedRun } from './agent-events.ts'
import { ORCA_WORKTREES_MIXED, WORKSPACE_LIST_MIXED, WS_REPO_ID } from './fixtures-workspaces.ts'
import type { DispatchWorkspace, OrcaWorktree, PruneItemOutcome, TaskView, UnmatchedWorktree, WorkspaceEntry } from './protocol.ts'
import {
  boardTaskIndex,
  classifyPruneEntry,
  externalWorktreeSelector,
  inferWorktreeTaskIds,
  matchTrackedRunForWorktree,
  openWorkspaceTooltip,
  orphanSummarySentence,
  pairWorkspaces,
  parseDispatchWorkspace,
  parseOrcaWorktree,
  parsePorcelainStatus,
  planPruneDone,
  pruneButtonTooltip,
  pruneErrorTitle,
  pruneOutcomeSummary,
  skippedDoneSummary,
  sortWorkspaceEntries,
  unmatchedWorktreeOrphan,
  workspaceOpenError,
  workspaceOrphan,
  workspaceSummary,
  workspaceTaskIds
} from './workspaces.ts'

test('parseDispatchWorkspace reads recorded Dispatch workspace list records and resolves relative paths', () => {
  const parsed = WORKSPACE_LIST_MIXED.workspaces
    .map((w) => parseDispatchWorkspace(w, '/work/board'))
    .filter((w): w is DispatchWorkspace => w !== null)
  assert.equal(parsed.length, 6)
  assert.deepEqual(
    parsed.find((w) => w.id === 'DE-03'),
    {
      id: 'DE-03',
      taskId: 'DE-03',
      taskState: 'doing',
      actor: 'claude',
      path: '/work/workspaces/repo/claude-DE-03',
      branch: 'claude-DE-03',
      state: 'active',
      sequenceTasks: ['DE-03', 'DE-06'],
      reviewGate: 'DE-06',
      adopted: true,
      externalId: 'orca:wt2:local:11111111-2222-3333-4444-555555555555',
      createdAt: 1795680610 * 1000,
      updatedAt: 1795680610 * 1000
    }
  )

  const rel = parseDispatchWorkspace({ id: 'DE-09', path: '../wt/de-09', branch: 'b' }, '/work/board')
  assert.equal(rel?.path, '/work/wt/de-09')
  assert.equal(rel?.taskId, 'DE-09')
  assert.equal(rel?.taskState, null)
  assert.equal(rel?.state, 'active')
  assert.equal(parseDispatchWorkspace(null), null)
  assert.equal(parseDispatchWorkspace({}), null)
})

test('parseOrcaWorktree reads recorded Orca worktrees, strips refs/heads/ and skips malformed rows', () => {
  const parsed = ORCA_WORKTREES_MIXED.map(parseOrcaWorktree).filter((w): w is OrcaWorktree => w !== null)
  assert.equal(parsed.length, 7)
  const main = parsed[0]
  assert.equal(main.isMainWorktree, true)
  assert.equal(main.branch, 'main')
  assert.equal(main.identityKey, 'wt2:local:00000000-0000-0000-0000-000000000001')

  const detached = parseOrcaWorktree({ id: 'r::/w', repoId: 'r', path: '/w', branch: null, displayName: 'detached' })
  assert.deepEqual(detached, {
    id: 'r::/w',
    identityKey: null,
    repoId: 'r',
    hostId: 'local',
    path: '/w',
    branch: null,
    displayName: 'detached',
    isMainWorktree: false,
    isArchived: false,
    linkedIssue: null
  })
  assert.equal(parseOrcaWorktree({ id: 'only-id' }), null)
})

test('externalWorktreeSelector strips only the orca: prefix', () => {
  assert.equal(externalWorktreeSelector('orca:abc::/x'), 'abc::/x')
  assert.equal(externalWorktreeSelector('orca:wt2:local:123'), 'wt2:local:123')
  assert.equal(externalWorktreeSelector('other:abc'), null)
  assert.equal(externalWorktreeSelector('orca:   '), null)
  assert.equal(externalWorktreeSelector(null), null)
})

test('pairWorkspaces matches by worktree id, identity key and path, keeping unmatched non-main worktrees', () => {
  const dispatch = WORKSPACE_LIST_MIXED.workspaces
    .map((w) => parseDispatchWorkspace(w, '/work/board'))
    .filter((w): w is DispatchWorkspace => w !== null)
  const orca = ORCA_WORKTREES_MIXED.map(parseOrcaWorktree)
    .filter((w): w is OrcaWorktree => w !== null && w.repoId === WS_REPO_ID)

  const { pairs, otherWorktrees } = pairWorkspaces(dispatch, orca)
  const byId = new Map(pairs.map((p) => [p.workspace.id, p]))

  assert.equal(byId.get('DE-01')?.matchedBy, 'external-id')
  assert.equal(byId.get('DE-01')?.worktree?.displayName, 'antigravity-DE-01')
  assert.equal(byId.get('DE-01')?.branch, 'antigravity-DE-01')

  assert.equal(byId.get('DE-02')?.matchedBy, 'path', 'non-adopted workspace matches by path')
  assert.equal(byId.get('DE-02')?.branch, 'hotfix-DE-02', 'live Orca branch wins over stale Dispatch branch')
  assert.equal(byId.get('DE-02')?.workspace.branch, 'codex-DE-02')

  assert.equal(byId.get('DE-03')?.matchedBy, 'external-id', 'identity key external_id matches')
  assert.equal(byId.get('DE-03')?.worktree?.displayName, 'claude-DE-03')

  assert.equal(byId.get('DE-04')?.matchedBy, 'external-id')
  assert.equal(byId.get('DE-05')?.worktree, null, 'removed worktree has no Orca match')
  assert.equal(byId.get('DE-05')?.matchedBy, null)
  assert.equal(byId.get('DO-01')?.worktree, null)

  assert.deepEqual(
    otherWorktrees.map((w) => w.displayName),
    ['manual-spike'],
    'main worktree and paired worktrees are excluded from otherWorktrees'
  )
})

test('pairWorkspaces handles custom path normalizer (symlinks) and detached HEAD worktrees', () => {
  const ws = parseDispatchWorkspace({
    id: 'DE-01',
    task_id: 'DE-01',
    task_state: 'doing',
    actor: 'claude',
    path: '/var/wt/de-01',
    branch: 'claude-DE-01',
    external_id: 'orca:r::/var/wt/de-01'
  })!
  const wt = parseOrcaWorktree({
    id: 'r::/private/var/wt/de-01',
    repoId: 'r',
    path: '/private/var/wt/de-01',
    branch: null,
    displayName: 'claude-DE-01'
  })!
  const { pairs, otherWorktrees } = pairWorkspaces([ws], [wt], (p) => p.replace(/^\/var\//, '/private/var/'))
  assert.equal(pairs[0].matchedBy, 'external-id')
  assert.equal(pairs[0].worktree?.path, '/private/var/wt/de-01')
  assert.equal(pairs[0].branch, null, 'detached live worktree shows null rather than stale Dispatch branch')
  assert.deepEqual(otherWorktrees, [])

  const wsIdentity = parseDispatchWorkspace({
    id: 'DE-02',
    task_id: 'DE-02',
    task_state: 'doing',
    actor: 'claude',
    path: '/other/path',
    branch: 'b',
    external_id: 'orca:identity:wt2:local:9999'
  })!
  const wtIdentity = parseOrcaWorktree({
    id: 'r::/real/path',
    identity: { key: 'wt2:local:9999' },
    repoId: 'r',
    path: '/real/path',
    branch: 'refs/heads/b',
    displayName: 'b'
  })!
  const matchedIdentity = pairWorkspaces([wsIdentity], [wtIdentity])
  assert.equal(matchedIdentity.pairs[0].matchedBy, 'external-id')
  assert.equal(matchedIdentity.pairs[0].worktree?.path, '/real/path')
})

test('sortWorkspaceEntries puts doing, then review, then other active, then done, stably', () => {
  const entry = (id: string, taskState: string | null): WorkspaceEntry => ({
    workspace: parseDispatchWorkspace({ id, task_id: id, task_state: taskState, path: `/w/${id}`, branch: id })!,
    worktree: null,
    matchedBy: null,
    branch: id,
    path: `/w/${id}`,
    status: { exists: false, dirty: null, dirtyFiles: null }
  })
  const sorted = sortWorkspaceEntries([
    entry('A', 'done'),
    entry('B', 'blocked'),
    entry('C', 'review'),
    entry('D', 'doing'),
    entry('E', null),
    entry('F', 'doing'),
    entry('G', 'done')
  ])
  assert.deepEqual(
    sorted.map((e) => e.workspace.id),
    ['D', 'F', 'C', 'B', 'E', 'A', 'G']
  )
})

test('parsePorcelainStatus counts non-empty lines without dropping leading status spaces', () => {
  assert.deepEqual(parsePorcelainStatus(''), { dirty: false, dirtyFiles: 0 })
  assert.deepEqual(parsePorcelainStatus(' M src/panel.tsx\n?? notes.txt\n'), { dirty: true, dirtyFiles: 2 })
  assert.deepEqual(parsePorcelainStatus('A  a.ts\r\n M b.ts\r\n'), { dirty: true, dirtyFiles: 2 })
})

test('workspaceSummary counts paired, dirty, clean, missing, notInOrca and other worktrees', () => {
  const mk = (
    id: string,
    hasWt: boolean,
    status: WorkspaceEntry['status']
  ): WorkspaceEntry => ({
    workspace: parseDispatchWorkspace({ id, task_id: id, task_state: 'doing', path: `/w/${id}`, branch: id })!,
    worktree: hasWt ? parseOrcaWorktree({ id: `r::/w/${id}`, repoId: 'r', path: `/w/${id}`, branch: id, displayName: id }) : null,
    matchedBy: hasWt ? 'path' : null,
    branch: id,
    path: `/w/${id}`,
    status
  })
  const summary = workspaceSummary({
    entries: [
      mk('W-1', true, { exists: true, dirty: false, dirtyFiles: 0 }),
      mk('W-2', true, { exists: true, dirty: true, dirtyFiles: 3 }),
      mk('W-3', false, { exists: false, dirty: null, dirtyFiles: null }),
      mk('W-4', false, { exists: true, dirty: true, dirtyFiles: 1 })
    ],
    otherWorktrees: [
      {
        worktree: parseOrcaWorktree({ id: 'r::/w/extra', repoId: 'r', path: '/w/extra', branch: 'extra', displayName: 'extra' })!,
        status: { exists: true, dirty: false, dirtyFiles: 0 }
      }
    ]
  })
  assert.deepEqual(summary, {
    total: 4,
    inOrca: 2,
    missing: 1,
    notInOrca: 1,
    dirty: 2,
    clean: 1,
    otherWorktrees: 1,
    orphans: 2,
    noWorktree: 2,
    taskGone: 0,
    dangerOrphans: 1
  })
})

test('openWorkspaceTooltip names the worktree and remote host when applicable', () => {
  assert.equal(
    openWorkspaceTooltip({ displayName: 'antigravity-DE-01', branch: 'antigravity-DE-01', path: '/w/1', hostId: 'local' }),
    'Open antigravity-DE-01 in Orca (workspace.open)'
  )
  assert.equal(
    openWorkspaceTooltip({ displayName: '', branch: 'hotfix', path: '/w/2', hostId: 'local' }),
    'Open hotfix in Orca (workspace.open)'
  )
  assert.equal(
    openWorkspaceTooltip({ displayName: '', branch: null, path: '/w/3', hostId: 'ssh:devbox' }),
    'Open /w/3 on ssh:devbox in Orca (workspace.open)'
  )
})

test('workspaceOpenError maps Orca host errors to clear ViewErrors', () => {
  const denied = workspaceOpenError('capability_denied', 'workspace:write is required', 'r::/w')
  assert.equal(denied.code, 'capability_denied')
  assert.match(denied.message, /workspace:write/)
  assert.equal(denied.detail, 'workspace:write is required')
  assert.equal(denied.command, 'workspace.open')

  const consent = workspaceOpenError('consent_required', '', 'r::/w')
  assert.equal(consent.code, 'consent_required')
  assert.equal(consent.detail, undefined)

  const unsupported = workspaceOpenError('unknown_method', 'Unknown method: workspace.open', 'r::/w')
  assert.equal(unsupported.code, 'workspace_open_unsupported')
  assert.equal(unsupported.detail, 'Unknown method: workspace.open')

  const missing = workspaceOpenError('action_failed', 'selector_not_found: r::/gone', 'r::/gone')
  assert.equal(missing.code, 'workspace_not_found')
  assert.match(missing.message, /no longer has this workspace/i)
  assert.equal(missing.detail, 'selector_not_found: r::/gone')

  const otherNotFound = workspaceOpenError('action_failed', 'Desktop window not found', 'r::/w')
  assert.equal(otherNotFound.code, 'action_failed', 'unrelated "not found" error is not misclassified as workspace_not_found')
  assert.equal(otherNotFound.message, 'Desktop window not found')

  const unavailable = workspaceOpenError('unavailable', '', 'r::/w')
  assert.equal(unavailable.code, 'unavailable')
  assert.match(unavailable.message, /desktop window/i)

  const cancelled = workspaceOpenError('cancelled', 'aborted', 'r::/w')
  assert.deepEqual(cancelled, { code: 'cancelled', message: 'Cancelled.', command: 'workspace.open' })

  const fallback = workspaceOpenError('', '', 'r::/w')
  assert.deepEqual(fallback, { code: 'action_failed', message: 'Could not open workspace r::/w.', command: 'workspace.open' })
})

test('workspaceOrphan flags missing worktrees, unmatched Dispatch records and deleted tasks, respecting truncation', () => {
  const board = boardTaskIndex({
    groups: [
      { id: 'DE', name: 'Dev', prefix: 'DE', description: '' },
      { id: 'DO', name: 'Docs', prefix: 'DO', description: '' }
    ],
    tasks: [
      { id: 'DE-01', title: 'One', description: '', group: 'DE', state: 'doing', requiresReview: false, commits: 0, assignedTo: 'claude', startedBy: 'claude', completedBy: null, blockedBy: [], issue: null, workspace: null, dependsOn: [], dependents: [] }
    ]
  })
  const mkEntry = (over: {
    id?: string
    taskState?: string | null
    state?: string
    hasWt?: boolean
    hostId?: string
    status?: WorkspaceEntry['status']
  }): WorkspaceEntry => {
    const id = over.id ?? 'DE-01'
    const wt =
      over.hasWt === false
        ? null
        : parseOrcaWorktree({
            id: `r::/w/${id}`,
            repoId: 'r',
            hostId: over.hostId ?? 'local',
            path: `/w/${id}`,
            branch: id,
            displayName: id
          })
    return {
      workspace: parseDispatchWorkspace({
        id,
        task_id: id,
        task_state: over.taskState === undefined ? 'doing' : over.taskState,
        state: over.state ?? 'active',
        path: `/w/${id}`,
        branch: id
      })!,
      worktree: wt,
      matchedBy: wt ? 'path' : null,
      branch: id,
      path: `/w/${id}`,
      status: over.status ?? { exists: true, dirty: false, dirtyFiles: 0 }
    }
  }

  // Healthy paired workspace and healthy remote workspace are not orphans.
  assert.equal(workspaceOrphan(mkEntry({}), { board }), null)
  assert.equal(
    workspaceOrphan(mkEntry({ hostId: 'ssh:box', status: { exists: null, dirty: null, dirtyFiles: null } }), { board }),
    null
  )

  // Missing on disk + not in Orca -> danger missing-worktree, even when Orca truncated.
  const missingBoth = workspaceOrphan(
    mkEntry({ hasWt: false, status: { exists: false, dirty: null, dirtyFiles: null } }),
    { orcaTruncated: true, board }
  )
  assert.deepEqual(missingBoth?.reasons, ['missing-worktree'])
  assert.equal(missingBoth?.tone, 'danger')
  assert.equal(missingBoth?.badge, 'orphan · no worktree')
  assert.ok(missingBoth?.message.includes('missing on disk and not in Orca'))

  // Stale Orca worktree whose directory is missing on disk -> danger missing-worktree.
  const staleOrca = workspaceOrphan(mkEntry({ hasWt: true, status: { exists: false, dirty: null, dirtyFiles: null } }), { board })
  assert.deepEqual(staleOrca?.reasons, ['missing-worktree'])
  assert.equal(staleOrca?.tone, 'danger')
  assert.ok(staleOrca?.message.includes('worktree directory is missing on disk'))

  // Exists on disk, not in Orca -> warning no-orca-worktree when not truncated, suppressed when truncated.
  const localOnly = mkEntry({ hasWt: false, status: { exists: true, dirty: true, dirtyFiles: 1 } })
  const notInOrca = workspaceOrphan(localOnly, { orcaTruncated: false, board })
  assert.deepEqual(notInOrca?.reasons, ['no-orca-worktree'])
  assert.equal(notInOrca?.tone, 'warning')
  assert.equal(notInOrca?.badge, 'orphan · no matching worktree')
  assert.equal(workspaceOrphan(localOnly, { orcaTruncated: true, board }), null, 'truncation suppresses no-orca-worktree')

  // Paired worktree whose task was deleted -> danger task-gone.
  const deletedTask = workspaceOrphan(mkEntry({ id: 'DE-99', taskState: null, hasWt: true }), { board })
  assert.deepEqual(deletedTask?.reasons, ['task-gone'])
  assert.equal(deletedTask?.tone, 'danger')
  assert.equal(deletedTask?.badge, 'orphan · task gone')

  // Both missing worktree and task gone -> combined reasons, single danger orphan.
  const bothMissing = workspaceOrphan(
    mkEntry({ id: 'ZZ-99', taskState: null, hasWt: true, status: { exists: false, dirty: null, dirtyFiles: null } }),
    { board }
  )
  assert.deepEqual(bothMissing?.reasons, ['missing-worktree', 'task-gone'])
  assert.equal(bothMissing?.tone, 'danger')
  assert.equal(bothMissing?.badge, 'orphan · task gone · no worktree')

  // Unmatched on disk + task gone -> combined reasons; under truncation, flags only task-gone with workspace wording.
  const unmatchedDeleted = mkEntry({ id: 'ZZ-98', taskState: null, hasWt: false, status: { exists: true, dirty: false, dirtyFiles: 0 } })
  const bothNotInOrca = workspaceOrphan(unmatchedDeleted, { orcaTruncated: false, board })
  assert.deepEqual(bothNotInOrca?.reasons, ['no-orca-worktree', 'task-gone'])
  assert.equal(bothNotInOrca?.tone, 'danger')
  assert.equal(bothNotInOrca?.badge, 'orphan · task gone · not in Orca')
  const truncatedDeleted = workspaceOrphan(unmatchedDeleted, { orcaTruncated: true, board })
  assert.deepEqual(truncatedDeleted?.reasons, ['task-gone'])
  assert.equal(truncatedDeleted?.badge, 'orphan · task gone')
  assert.ok(truncatedDeleted?.message.startsWith('Orphaned workspace: task ZZ-98'))

  // Task present on board overrides null taskState (defensive for older/quirky Dispatch).
  assert.equal(workspaceOrphan(mkEntry({ id: 'DE-01', taskState: null, hasWt: true }), { board }), null)

  // Removed Dispatch workspace record without a worktree is not an orphan; one still paired to a live
  // worktree with a gone task flags only task-gone.
  assert.equal(
    workspaceOrphan(mkEntry({ id: 'DE-99', taskState: null, state: 'removed', hasWt: false, status: { exists: false, dirty: null, dirtyFiles: null } }), { board }),
    null
  )
  const removedWithLiveWt = workspaceOrphan(
    mkEntry({ id: 'DE-99', taskState: null, state: 'removed', hasWt: true, status: { exists: true, dirty: false, dirtyFiles: 0 } }),
    { board }
  )
  assert.deepEqual(removedWithLiveWt?.reasons, ['task-gone'])
})

test('inferWorktreeTaskIds extracts board-prefix task ids safely without matching unrelated branches', () => {
  const wt = (displayName: string, branch: string | null, p = `/work/wt/${displayName}`) => ({ displayName, branch, path: p })
  const prefixes = ['DE', 'DO', 'D', 'WS']

  assert.deepEqual(inferWorktreeTaskIds(wt('claude-DE-09', 'PabloMoralesEscandon/claude-DE-09'), prefixes), ['DE-09'])
  assert.deepEqual(inferWorktreeTaskIds(wt('review', 'agent/codex/WS-12-review-gate'), prefixes), ['WS-12'])
  assert.deepEqual(inferWorktreeTaskIds(wt('seq', 'DE-01-DE-02'), prefixes), ['DE-01', 'DE-02'])
  assert.deepEqual(inferWorktreeTaskIds(wt('renamed', 'hotfix', '/work/DE-01-root/codex-DO-04'), prefixes), ['DO-04'], 'checks only path basename, not parent dirs')
  assert.deepEqual(inferWorktreeTaskIds(wt('manual-spike', 'manual-spike'), prefixes), [])
  assert.deepEqual(inferWorktreeTaskIds(wt('do-01-notes', 'de-09-wip'), prefixes), [], 'case-sensitive')
  assert.deepEqual(inferWorktreeTaskIds(wt('CODE-09', 'DE-09a'), prefixes), [], 'enforces separator boundaries')
  assert.deepEqual(inferWorktreeTaskIds(wt('fix-PR-42', 'fix/PR-42'), prefixes), [], 'ignores unknown prefixes')
  assert.deepEqual(inferWorktreeTaskIds(wt('claude-DE-09', 'claude-DE-09'), []), [], 'empty prefixes match nothing')
})

test('matchTrackedRunForWorktree matches by board dir and normalized path and picks newest run', () => {
  const runs: TrackedRun[] = [
    { dir: '/other/board', taskId: 'DE-01', agent: 'claude', worktree: { path: '/w/wt1' }, workspace: 'DE-01', terminal: 'term_0', tasks: ['DE-01'], startedAt: 300 },
    { dir: '/var/board', taskId: 'DE-07', agent: 'claude', worktree: { path: '/var/wt/claude-DE-07' }, workspace: 'DE-07', terminal: 'term_1', tasks: ['DE-07'], startedAt: 100 },
    { dir: '/private/var/board', taskId: 'DE-08', agent: 'codex', worktree: { path: '/private/var/wt/claude-DE-07' }, workspace: 'DE-08', terminal: 'term_2', tasks: ['DE-08', 'DE-09'], startedAt: 200 }
  ]
  const norm = (p: string) => p.replace(/^\/var\//, '/private/var/')
  assert.deepEqual(matchTrackedRunForWorktree('/var/wt/claude-DE-07', '/private/var/board', runs, norm), {
    taskId: 'DE-08',
    tasks: ['DE-08', 'DE-09'],
    agent: 'codex'
  })
  assert.equal(matchTrackedRunForWorktree('/w/wt1', '/private/var/board', runs, norm), null, 'ignores runs from other boards')
})

test('unmatchedWorktreeOrphan flags worktrees whose task is gone via trackedRun or prefix name inference', () => {
  const board = boardTaskIndex({
    groups: [
      { id: 'DE', name: 'Dev', prefix: 'DE', description: '' },
      { id: 'WS', name: 'Workspaces', prefix: 'WS', description: '' }
    ],
    tasks: [
      { id: 'DE-01', title: 'Existing', description: '', group: 'DE', state: 'done', requiresReview: false, commits: 1, assignedTo: null, startedBy: 'claude', completedBy: 'claude', blockedBy: [], issue: null, workspace: null, dependsOn: [], dependents: [] }
    ]
  })
  const mkItem = (displayName: string, branch: string | null, trackedRun: UnmatchedWorktree['trackedRun'] = null): UnmatchedWorktree => ({
    worktree: parseOrcaWorktree({ id: `r::/w/${displayName}`, repoId: 'r', path: `/w/${displayName}`, branch, displayName })!,
    status: { exists: true, dirty: false, dirtyFiles: 0 },
    trackedRun
  })

  // Tracked run whose task was deleted (even if renamed and group deleted) -> danger orphan.
  const runGone = unmatchedWorktreeOrphan(
    mkItem('renamed-wt', 'custom-branch', { taskId: 'OLD-01', tasks: ['OLD-01'], agent: 'claude' }),
    board
  )
  assert.equal(runGone?.source, 'run')
  assert.equal(runGone?.tone, 'danger')
  assert.equal(runGone?.taskId, 'OLD-01')
  assert.equal(runGone?.badge, 'orphan · task gone')
  assert.ok(runGone?.message.includes('launched with claude for task OLD-01'))

  // Tracked sequence run where one task still exists -> not orphaned.
  assert.equal(
    unmatchedWorktreeOrphan(mkItem('seq-wt', 'seq', { taskId: 'DE-00', tasks: ['DE-00', 'DE-01'], agent: 'codex' }), board),
    null
  )

  // Tracked sequence run where all tasks are gone -> danger orphan listing sequence.
  const seqGone = unmatchedWorktreeOrphan(
    mkItem('seq-wt', 'seq', { taskId: 'DE-08', tasks: ['DE-08', 'DE-09'], agent: 'codex' }),
    board
  )
  assert.equal(seqGone?.source, 'run')
  assert.ok(seqGone?.message.includes('DE-08 → DE-09'))

  // Name-inferred missing task -> warning orphan.
  const nameGone = unmatchedWorktreeOrphan(mkItem('codex-WS-99', 'PabloMoralesEscandon/codex-WS-99'), board)
  assert.equal(nameGone?.source, 'name')
  assert.equal(nameGone?.tone, 'warning')
  assert.equal(nameGone?.taskId, 'WS-99')
  assert.equal(nameGone?.badge, 'orphan · task gone')

  // Name matching an existing board task (even alongside a missing task id) -> not orphaned.
  assert.equal(unmatchedWorktreeOrphan(mkItem('claude-DE-01', 'claude-DE-01'), board), null)
  assert.equal(unmatchedWorktreeOrphan(mkItem('claude-DE-01', 'rebased-from-DE-99'), board), null)

  // Name matching multiple missing task ids -> plural warning message.
  const multiNameGone = unmatchedWorktreeOrphan(mkItem('seq', 'DE-88-DE-99'), board)
  assert.equal(multiNameGone?.source, 'name')
  assert.equal(multiNameGone?.tone, 'warning')
  assert.equal(multiNameGone?.message, 'Orphaned worktree: names DE-88, DE-99, none of which are on the board.')

  // Unrelated manual worktree -> not orphaned.
  assert.equal(unmatchedWorktreeOrphan(mkItem('manual-spike', 'manual-spike'), board), null)

  // Without a board index -> never flags.
  assert.equal(unmatchedWorktreeOrphan(mkItem('codex-WS-99', 'codex-WS-99')), null)
})

test('orphanSummarySentence summarizes every breakdown accurately without double-counting', () => {
  assert.equal(orphanSummarySentence({ orphans: 0, noWorktree: 0, taskGone: 0 }), '')
  assert.equal(
    orphanSummarySentence({ orphans: 1, noWorktree: 1, taskGone: 0 }),
    '1 Dispatch record has no matching worktree.'
  )
  assert.equal(
    orphanSummarySentence({ orphans: 2, noWorktree: 0, taskGone: 2 }),
    '2 worktrees belong to tasks no longer on the board.'
  )
  assert.equal(
    orphanSummarySentence({ orphans: 3, noWorktree: 1, taskGone: 2 }),
    '1 Dispatch record has no matching worktree; 2 worktrees belong to tasks no longer on the board.'
  )
  assert.equal(
    orphanSummarySentence({ orphans: 1, noWorktree: 1, taskGone: 1 }),
    '1 Dispatch record has no matching worktree and a task no longer on the board.'
  )
  assert.equal(
    orphanSummarySentence({ orphans: 3, noWorktree: 2, taskGone: 2 }),
    '2 Dispatch records have no matching worktree and 2 items have tasks no longer on the board (1 has both).'
  )
})

test('workspaceTaskIds deduplicates primary and sequence task ids', () => {
  assert.deepEqual(workspaceTaskIds({ taskId: 'DE-01', sequenceTasks: [] }), ['DE-01'])
  assert.deepEqual(workspaceTaskIds({ taskId: 'DE-01', sequenceTasks: ['DE-01', 'DE-02', 'DE-01'] }), ['DE-01', 'DE-02'])
  assert.deepEqual(workspaceTaskIds({ taskId: 'DE-01', sequenceTasks: ['DE-02'] }), ['DE-01', 'DE-02'])
})

test('planPruneDone selects only clean, local, non-main, unshared worktrees whose tasks are all done (WS-04)', () => {
  const mkTask = (id: string, state: string): TaskView => ({
    id,
    title: id,
    description: '',
    group: 'DE',
    state,
    requiresReview: false,
    commits: 1,
    assignedTo: null,
    startedBy: 'claude',
    completedBy: state === 'done' ? 'claude' : null,
    blockedBy: [],
    issue: null,
    workspace: null,
    dependsOn: [],
    dependents: []
  })
  const board = boardTaskIndex({
    groups: [{ id: 'DE', name: 'Dev', prefix: 'DE', description: '' }],
    tasks: [
      mkTask('DE-01', 'done'),
      mkTask('DE-02', 'done'),
      mkTask('DE-03', 'doing'),
      mkTask('DE-04', 'done'),
      mkTask('DE-05', 'ready'),
      mkTask('DE-06', 'done'),
      mkTask('DE-07', 'done'),
      mkTask('DE-08', 'done'),
      mkTask('DE-09', 'done'),
      mkTask('DE-10', 'done'),
      mkTask('DE-11', 'done'),
      mkTask('DE-12', 'done'),
      mkTask('DE-13', 'done'),
      mkTask('DE-14', 'done'),
      mkTask('DE-15', 'doing'),
      mkTask('DE-16', 'done')
    ]
  })
  const mkEntry = (over: {
    id: string
    taskState?: string | null
    state?: string
    adopted?: boolean
    sequenceTasks?: string[]
    hasWt?: boolean
    isMain?: boolean
    hostId?: string
    path?: string
    status?: WorkspaceEntry['status']
  }): WorkspaceEntry => {
    const p = over.path ?? `/work/wt/${over.id}`
    const wt =
      over.hasWt === false
        ? null
        : parseOrcaWorktree({
            id: `r::${p}`,
            repoId: 'r',
            hostId: over.hostId ?? 'local',
            path: p,
            branch: `refs/heads/${over.id}`,
            displayName: over.id,
            isMainWorktree: over.isMain === true
          })
    return {
      workspace: parseDispatchWorkspace({
        id: over.id,
        task_id: over.id,
        task_state: over.taskState === undefined ? 'done' : over.taskState,
        state: over.state ?? 'active',
        adopted: over.adopted ?? true,
        sequence_tasks: over.sequenceTasks ?? [],
        path: p,
        branch: over.id
      })!,
      worktree: wt,
      matchedBy: wt ? 'external-id' : null,
      branch: over.id,
      path: p,
      status: over.status ?? { exists: true, dirty: false, dirtyFiles: 0 }
    }
  }

  const entries: WorkspaceEntry[] = [
    // Eligible: done, clean, local Orca worktree
    mkEntry({ id: 'DE-01' }),
    // Skipped done: dirty worktree
    mkEntry({ id: 'DE-02', status: { exists: true, dirty: true, dirtyFiles: 2 } }),
    // Active doing: not eligible and not in skippedDone
    mkEntry({ id: 'DE-03', taskState: 'doing' }),
    // Skipped done: sequence workspace with unfinished later task DE-05
    mkEntry({ id: 'DE-04', sequenceTasks: ['DE-04', 'DE-05'] }),
    // Eligible: sequence workspace where ALL tasks (DE-06, DE-07) are done
    mkEntry({ id: 'DE-06', sequenceTasks: ['DE-06', 'DE-07'] }),
    // Skipped done: missing on disk
    mkEntry({ id: 'DE-08', hasWt: false, status: { exists: false, dirty: null, dirtyFiles: null } }),
    // Skipped done: git status unknown
    mkEntry({ id: 'DE-09', status: { exists: true, dirty: null, dirtyFiles: null } }),
    // Skipped done: remote host
    mkEntry({ id: 'DE-10', hostId: 'ssh:devbox', status: { exists: null, dirty: null, dirtyFiles: null } }),
    // Skipped done: main worktree
    mkEntry({ id: 'DE-11', isMain: true }),
    // Skipped done: adopted workspace not in Orca
    mkEntry({ id: 'DE-12', adopted: true, hasWt: false }),
    // Eligible: Dispatch-created (adopted: false) clean local worktree not in Orca
    mkEntry({ id: 'DE-13', adopted: false, hasWt: false }),
    // Skipped done: shares worktree path (via symlink) with active doing task DE-15
    mkEntry({ id: 'DE-14', path: '/var/shared/wt' }),
    mkEntry({ id: 'DE-15', taskState: 'doing', path: '/private/var/shared/wt' }),
    // Already removed record: ignored
    mkEntry({ id: 'DE-16', state: 'removed' }),
    // Orphan deleted task: never eligible and not in skippedDone
    mkEntry({ id: 'ZZ-99', taskState: null })
  ]

  const norm = (p: string) => p.replace(/^\/var\//, '/private/var/')
  const plan = planPruneDone({ entries, orcaTruncated: false }, board, { normalize: norm })

  assert.deepEqual(
    plan.candidates.map((c) => ({ id: c.entry.workspace.id, mode: c.mode })),
    [
      { id: 'DE-01', mode: 'orca' },
      { id: 'DE-06', mode: 'orca' },
      { id: 'DE-13', mode: 'dispatch' }
    ]
  )
  assert.deepEqual(
    plan.skippedDone.map((s) => ({ id: s.entry.workspace.id, reason: s.reason })),
    [
      { id: 'DE-02', reason: 'dirty-worktree' },
      { id: 'DE-04', reason: 'task-not-done' },
      { id: 'DE-08', reason: 'missing-worktree' },
      { id: 'DE-09', reason: 'status-unknown' },
      { id: 'DE-10', reason: 'remote-worktree' },
      { id: 'DE-11', reason: 'main-worktree' },
      { id: 'DE-12', reason: 'not-in-orca' },
      { id: 'DE-14', reason: 'shared-worktree' }
    ]
  )

  // Under orcaTruncated, even non-adopted unmatched worktree DE-13 is kept safe.
  const truncatedPlan = planPruneDone({ entries: [mkEntry({ id: 'DE-13', adopted: false, hasWt: false })], orcaTruncated: true }, board)
  assert.equal(truncatedPlan.candidates.length, 0)
  assert.equal(truncatedPlan.skippedDone[0]?.reason, 'not-in-orca')

  // Contradiction between ws.taskState ('done') and board state ('doing') blocks pruning.
  const staleWs = mkEntry({ id: 'DE-03', taskState: 'done' })
  const staleDecision = classifyPruneEntry(staleWs, board)
  assert.equal(staleDecision.eligible, false)
  if (!staleDecision.eligible) {
    assert.equal(staleDecision.reason, 'task-not-done')
    assert.equal(staleDecision.primaryDone, false)
  }

  // Strict worker mode (requireAllTasksOnBoard) rejects a done task absent from the fresh board.
  const unlisted = mkEntry({ id: 'DE-77', taskState: 'done' })
  assert.equal(classifyPruneEntry(unlisted, board, { requireAllTasksOnBoard: false }).eligible, true)
  assert.equal(classifyPruneEntry(unlisted, board, { requireAllTasksOnBoard: true }).eligible, false)
})

test('prune tooltip, skipped summary, outcome summary and error titles cover every state (WS-04)', () => {
  const emptyPlan = { candidates: [], skippedDone: [] }
  assert.equal(pruneButtonTooltip(emptyPlan), 'No clean worktrees whose tasks are done')
  assert.equal(pruneButtonTooltip(emptyPlan, 'Actions blocked'), 'Actions blocked')

  const dummyEntry: WorkspaceEntry = {
    workspace: parseDispatchWorkspace({ id: 'DE-01', task_id: 'DE-01', task_state: 'done', path: '/w/1', branch: 'b' })!,
    worktree: null,
    matchedBy: null,
    branch: 'b',
    path: '/w/1',
    status: { exists: true, dirty: true, dirtyFiles: 1 }
  }
  assert.equal(
    pruneButtonTooltip({ candidates: [{ entry: dummyEntry, mode: 'orca', label: 'b' }], skippedDone: [] }),
    'Remove 1 clean worktree whose task is done (asks for confirmation)'
  )
  assert.equal(
    pruneButtonTooltip({
      candidates: [],
      skippedDone: [
        { entry: dummyEntry, reason: 'dirty-worktree', message: 'dirty' },
        { entry: dummyEntry, reason: 'missing-worktree', message: 'missing' }
      ]
    }),
    'No clean done worktrees to prune (1 dirty, 1 missing on disk)'
  )

  assert.equal(skippedDoneSummary([]), '')
  assert.equal(
    skippedDoneSummary([
      { taskId: 'DE-02', reason: 'dirty-worktree' },
      { taskId: 'DE-05', reason: 'missing-worktree' }
    ]),
    'Leaving 2 done workspaces untouched: DE-02 (dirty), DE-05 (missing on disk).'
  )
  assert.equal(
    skippedDoneSummary(
      [
        { taskId: 'DE-01', reason: 'dirty-worktree' },
        { taskId: 'DE-02', reason: 'dirty-worktree' },
        { taskId: 'DE-03', reason: 'dirty-worktree' }
      ],
      2
    ),
    'Leaving 3 done workspaces untouched: DE-01 (dirty), DE-02 (dirty), +1 more.'
  )

  const item = (over: Partial<PruneItemOutcome>): PruneItemOutcome => ({
    workspaceId: 'DE-01',
    taskId: 'DE-01',
    label: 'claude-DE-01',
    path: '/w/1',
    branch: 'claude-DE-01',
    status: 'pruned',
    reason: null,
    code: null,
    ...over
  })

  const ok = pruneOutcomeSummary([item({ taskId: 'DE-01' }), item({ workspaceId: 'DE-02', taskId: 'DE-02' })])
  assert.equal(ok.tone, 'success')
  assert.equal(ok.title, 'Pruned 2 done workspaces')
  assert.ok(ok.message.includes('DE-01, DE-02'))

  const allSkipped = pruneOutcomeSummary([item({ status: 'skipped', code: 'dirty-worktree', reason: 'dirty' })])
  assert.equal(allSkipped.tone, 'warning')
  assert.equal(allSkipped.title, 'Skipped 1 workspace')

  const partial = pruneOutcomeSummary([
    item({ taskId: 'DE-01', status: 'pruned' }),
    item({ workspaceId: 'DE-02', taskId: 'DE-02', status: 'skipped', code: 'dirty-worktree', reason: 'dirty' })
  ])
  assert.equal(partial.tone, 'warning')
  assert.equal(partial.title, 'Pruned 1 workspace, skipped 1')

  const warned = pruneOutcomeSummary([item({ taskId: 'DE-01', status: 'pruned', warning: 'Orca warning' })])
  assert.equal(warned.tone, 'warning')
  assert.equal(warned.title, 'Pruned 1 workspace with 1 warning')

  const failed = pruneOutcomeSummary([
    item({ taskId: 'DE-01', status: 'pruned' }),
    item({ workspaceId: 'DE-02', taskId: 'DE-02', status: 'failed', code: 'orca_failed', reason: 'boom' })
  ])
  assert.equal(failed.tone, 'danger')
  assert.equal(failed.title, 'Pruned 1 workspace, 1 failure')

  assert.equal(pruneErrorTitle('json_unsupported'), 'This dispatch cannot prune workspaces from the panel')
  assert.equal(pruneErrorTitle('busy'), 'Board is busy')
  assert.equal(pruneErrorTitle('board_mismatch'), 'Board is for another repo')
  assert.equal(pruneErrorTitle('other'), 'Could not prune workspaces')
})
