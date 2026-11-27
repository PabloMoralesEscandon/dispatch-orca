// Pure tests for src/workspaces.ts: parsing Dispatch workspaces and Orca worktrees, pairing them
// by external id or normalized path, sorting, porcelain status parsing and summary counts.
import { assert, test } from 'orca/testing'
import { ORCA_WORKTREES_MIXED, WORKSPACE_LIST_MIXED, WS_REPO_ID } from './fixtures-workspaces.ts'
import type { DispatchWorkspace, OrcaWorktree, WorkspaceEntry } from './protocol.ts'
import {
  externalWorktreeSelector,
  openWorkspaceTooltip,
  pairWorkspaces,
  parseDispatchWorkspace,
  parseOrcaWorktree,
  parsePorcelainStatus,
  sortWorkspaceEntries,
  workspaceOpenError,
  workspaceSummary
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
    otherWorktrees: 1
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
