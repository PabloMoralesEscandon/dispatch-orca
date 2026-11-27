// Worker tests for `workspaces.list`, `workspaces.open` and `workspaces.prune` (WS-01, WS-02,
// WS-03, WS-04, DO-09): runs src/worker.ts against stub `dispatch` and `orca` binaries with real
// temporary git repositories so filesystem existence, `git status --porcelain` cleanliness, host
// `workspace.open` calls and safe done-workspace pruning are tested end-to-end without touching
// any real board.
import { assert, hostError, mockHost, mountWorker, test } from 'orca/testing'
import { symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import * as main from './worker.ts'
import type { RecordedRun } from './fixtures-actions.ts'
import { RUN_DISPATCH, RUN_ORCA } from './fixtures-run.ts'
import { ORCA_WORKTREES_MIXED, WORKSPACE_LIST_RUNS, WS_REPO_ID } from './fixtures-workspaces.ts'
import type { WorkspaceOpenAnswer, WorkspacesAnswer, WorkspacesPruneAnswer } from './protocol.ts'
import { runProcess } from './run.ts'
import { answerWith, orcaAnswerWith, sandbox, writeBoard } from './test-stubs.ts'

function localizeText(text: string, root: string): string {
  return text.replace(/\/work(?=[/"\\\s]|$)/g, root)
}

function localizeRun(run: RecordedRun, root: string): RecordedRun {
  return { ...run, stdout: localizeText(run.stdout, root), stderr: localizeText(run.stderr, root) }
}

async function initGitRepo(dir: string, files: Record<string, string> = {}): Promise<void> {
  const init = await runProcess('git', ['init', '-q'], { cwd: dir, timeoutMs: 15_000 })
  assert.equal(init.kind === 'exit' && init.code, 0, `git init ${dir}`)
  for (const [name, content] of Object.entries(files)) {
    await writeFile(path.join(dir, name), content)
  }
}

test('workspaces.list pairs Dispatch workspaces with Orca worktrees and probes exists and dirty', async () => {
  const box = await sandbox()
  const dir = await box.dir('board')
  const repo = await box.dir('board', 'repo')
  await writeBoard(dir, repo)
  await answerWith(dir, 'workspace_list', localizeRun(WORKSPACE_LIST_RUNS.mixed, box.root))

  // Create real directories for each state:
  // - antigravity-DE-01: clean git worktree
  // - codex-DE-02: dirty git worktree (2 untracked files)
  // - claude-DE-03: clean git worktree (matched by identity key)
  // - claude-DE-04: existing directory WITHOUT .git (git status unknown, must not climb to ancestor)
  // - claude-DE-05: does NOT exist on disk and NOT in Orca
  // - local-only-DO-01: exists on disk and dirty, NOT in Orca
  // - manual-spike: unmatched non-main Orca worktree, clean
  const wt1 = await box.dir('workspaces', 'repo', 'antigravity-DE-01')
  const wt2 = await box.dir('workspaces', 'repo', 'codex-DE-02')
  await box.dir('workspaces', 'repo', 'claude-DE-04')
  const wtLocalOnly = await box.dir('workspaces', 'repo', 'local-only-DO-01')
  const wtManual = await box.dir('workspaces', 'repo', 'manual-spike')

  await initGitRepo(wt1)
  await initGitRepo(wt2, { 'a.txt': 'change 1\n', 'b.txt': 'change 2\n' })
  // Create a real git worktree (whose `.git` is a file, not a directory) for claude-DE-03.
  await initGitRepo(repo, { 'README.md': 'repo\n' })
  const add = await runProcess('git', ['add', 'README.md'], { cwd: repo, timeoutMs: 15_000 })
  assert.equal(add.kind === 'exit' && add.code, 0)
  const commit = await runProcess(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', 'init'],
    { cwd: repo, timeoutMs: 15_000 }
  )
  assert.equal(commit.kind === 'exit' && commit.code, 0)
  const wt3Parent = await box.dir('workspaces', 'repo')
  const wt3 = path.join(wt3Parent, 'claude-DE-03')
  const wtAdd = await runProcess('git', ['worktree', 'add', '-q', '-b', 'claude-DE-03', wt3], { cwd: repo, timeoutMs: 15_000 })
  assert.equal(wtAdd.kind === 'exit' && wtAdd.code, 0, 'git worktree add creates a real linked worktree')
  // Modify a tracked file inside the linked worktree to verify tracked-file dirty detection too.
  await writeFile(path.join(wt3, 'README.md'), 'repo modified in worktree\n')
  await initGitRepo(wtLocalOnly, { 'wip.txt': 'untracked\n' })
  await initGitRepo(wtManual)

  const worktrees = JSON.parse(localizeText(JSON.stringify(ORCA_WORKTREES_MIXED), box.root))
  await box.orcaAnswers({ worktrees })

  const worker = await mountWorker(main, {
    host: mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca } })
  })
  const answer = (await worker.request('workspaces.list', { dir, repoId: WS_REPO_ID })) as WorkspacesAnswer
  await worker.deactivate()

  assert.equal(answer.ok, true, JSON.stringify(answer))
  if (!answer.ok) return

  assert.deepEqual(await box.dispatchCalls(), [`${dir} | workspace list --json`])
  assert.deepEqual(await box.orcaCalls(), [`worktree list --repo id:${WS_REPO_ID} --json`])
  assert.equal(answer.data.orcaTruncated, false)
  assert.equal(typeof answer.data.stamp, 'string')

  // Active (`doing`) first, then `review`, then `done`.
  assert.deepEqual(
    answer.data.entries.map((e) => e.workspace.id),
    ['DE-01', 'DE-03', 'DO-01', 'DE-02', 'DE-05', 'DE-04']
  )

  const byId = new Map(answer.data.entries.map((e) => [e.workspace.id, e]))
  assert.deepEqual(byId.get('DE-01')?.status, { exists: true, dirty: false, dirtyFiles: 0 })
  assert.equal(byId.get('DE-01')?.matchedBy, 'external-id')
  assert.equal(byId.get('DE-01')?.branch, 'antigravity-DE-01')

  assert.deepEqual(byId.get('DE-02')?.status, { exists: true, dirty: true, dirtyFiles: 2 })
  assert.equal(byId.get('DE-02')?.matchedBy, 'path')
  assert.equal(byId.get('DE-02')?.branch, 'hotfix-DE-02')
  assert.equal(byId.get('DE-02')?.workspace.branch, 'codex-DE-02')

  assert.deepEqual(byId.get('DE-03')?.status, { exists: true, dirty: true, dirtyFiles: 1 })
  assert.equal(byId.get('DE-03')?.matchedBy, 'external-id')
  assert.deepEqual(byId.get('DE-03')?.workspace.sequenceTasks, ['DE-03', 'DE-06'])

  assert.deepEqual(byId.get('DE-04')?.status, { exists: true, dirty: null, dirtyFiles: null })
  assert.deepEqual(byId.get('DE-05')?.status, { exists: false, dirty: null, dirtyFiles: null })
  assert.equal(byId.get('DE-05')?.worktree, null)

  assert.deepEqual(byId.get('DO-01')?.status, { exists: true, dirty: true, dirtyFiles: 1 })
  assert.equal(byId.get('DO-01')?.worktree, null)

  assert.equal(answer.data.otherWorktrees.length, 1, 'excludes main worktree and other repos')
  assert.equal(answer.data.otherWorktrees[0].worktree.displayName, 'manual-spike')
  assert.deepEqual(answer.data.otherWorktrees[0].status, { exists: true, dirty: false, dirtyFiles: 0 })
  assert.equal(answer.data.otherWorktrees[0].trackedRun, null)
})

test('workspaces.list attaches plugin-stored run provenance to unmatched Orca worktrees (WS-03)', async () => {
  const box = await sandbox()
  const dir = await box.dir('board')
  const repo = await box.dir('board', 'repo')
  const wtOrphanReal = await box.dir('real', 'claude-DE-99')
  await initGitRepo(wtOrphanReal)
  const linkDir = await box.dir('links')
  const wtOrphanLink = path.join(linkDir, 'claude-DE-99')
  await symlink(wtOrphanReal, wtOrphanLink)
  const wtManual = await box.dir('real', 'manual-spike')
  await initGitRepo(wtManual)

  await writeBoard(dir, repo)
  await answerWith(dir, 'workspace_list', WORKSPACE_LIST_RUNS.empty)
  await box.orcaAnswers({
    worktrees: [
      {
        id: `${WS_REPO_ID}::${repo}`,
        repoId: WS_REPO_ID,
        hostId: 'local',
        path: repo,
        branch: 'refs/heads/main',
        displayName: 'main',
        isMainWorktree: true
      },
      {
        id: `${WS_REPO_ID}::${wtOrphanReal}`,
        repoId: WS_REPO_ID,
        hostId: 'local',
        path: wtOrphanReal,
        branch: 'refs/heads/renamed-branch',
        displayName: 'renamed-worktree',
        isMainWorktree: false
      },
      {
        id: `${WS_REPO_ID}::${wtManual}`,
        repoId: WS_REPO_ID,
        hostId: 'local',
        path: wtManual,
        branch: 'refs/heads/manual-spike',
        displayName: 'manual-spike',
        isMainWorktree: false
      }
    ]
  })

  const worker = await mountWorker(main, {
    host: mockHost({
      settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
      storage: {
        [main.RUNS_KEY]: {
          // Earlier run on the same symlinked path (should be superseded by the newer run).
          [`${dir}\nDE-88`]: {
            dir,
            taskId: 'DE-88',
            tasks: ['DE-88'],
            agent: 'codex',
            worktree: { path: wtOrphanLink },
            workspace: 'DE-88',
            terminal: 'term_old',
            startedAt: 100
          },
          // Newer run on the symlinked path for this board.
          [`${dir}\nDE-99`]: {
            dir,
            taskId: 'DE-99',
            tasks: ['DE-99', 'DE-100'],
            agent: 'claude',
            worktree: { path: wtOrphanLink },
            workspace: 'DE-99',
            terminal: 'term_new',
            startedAt: 200
          },
          // Run for another board pointing at manual-spike (must be ignored for this board).
          [`/other/board\nZZ-01`]: {
            dir: '/other/board',
            taskId: 'ZZ-01',
            tasks: ['ZZ-01'],
            agent: 'claude',
            worktree: { path: wtManual },
            workspace: 'ZZ-01',
            terminal: 'term_other',
            startedAt: 300
          }
        }
      }
    })
  })
  const answer = (await worker.request('workspaces.list', { dir, repoId: WS_REPO_ID })) as WorkspacesAnswer
  await worker.deactivate()

  assert.equal(answer.ok, true)
  if (!answer.ok) return
  assert.deepEqual(await box.dispatchCalls(), [`${dir} | workspace list --json`], 'no extra dispatch CLI calls')
  assert.deepEqual(await box.orcaCalls(), [`worktree list --repo id:${WS_REPO_ID} --json`], 'no extra orca CLI calls')

  const byName = new Map(answer.data.otherWorktrees.map((w) => [w.worktree.displayName, w]))
  assert.deepEqual(byName.get('renamed-worktree')?.trackedRun, {
    taskId: 'DE-99',
    tasks: ['DE-99', 'DE-100'],
    agent: 'claude'
  })
  assert.equal(byName.get('manual-spike')?.trackedRun, null)

  // A failing storage.get must not break workspaces.list.
  const badStorageWorker = await mountWorker(main, {
    host: mockHost({
      settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca },
      results: {
        'storage.get': () => {
          throw new Error('storage offline')
        }
      }
    })
  })
  const fallback = (await badStorageWorker.request('workspaces.list', { dir, repoId: WS_REPO_ID })) as WorkspacesAnswer
  await badStorageWorker.deactivate()
  assert.equal(fallback.ok, true)
  if (fallback.ok) {
    assert.equal(fallback.data.otherWorktrees.every((w) => w.trackedRun === null), true)
  }
})

test('workspaces.list pairs symlinked paths and skips local probes on remote worktrees', async () => {
  const box = await sandbox()
  const dir = await box.dir('board')
  const repo = await box.dir('board', 'repo')
  const realWt = await box.dir('real', 'claude-DE-01')
  await initGitRepo(realWt, { 'dirty.txt': 'x\n' })
  const linkParent = await box.dir('links')
  const linkWt = path.join(linkParent, 'claude-DE-01')
  await symlink(realWt, linkWt)

  await writeBoard(dir, repo)
  await answerWith(dir, 'workspace_list', {
    code: 0,
    stderr: '',
    stdout: JSON.stringify({
      schema_version: 1,
      command: 'workspace list',
      board: { name: 'Dispatch', repo_path: repo },
      summary: { total: 2, returned: 2, active: 2, removed: 0 },
      workspaces: [
        {
          id: 'DE-01',
          task_id: 'DE-01',
          task_state: 'doing',
          actor: 'claude',
          path: linkWt,
          branch: 'claude-DE-01',
          state: 'active',
          adopted: true,
          external_id: null
        },
        {
          id: 'DE-02',
          task_id: 'DE-02',
          task_state: 'doing',
          actor: 'codex',
          path: '/remote/worktrees/codex-DE-02',
          branch: 'codex-DE-02',
          state: 'active',
          adopted: true,
          external_id: `orca:${WS_REPO_ID}::/remote/worktrees/codex-DE-02`
        }
      ]
    })
  })
  await orcaAnswerWith(box, 'worktree_list', {
    code: 0,
    stderr: '',
    stdout: JSON.stringify({
      id: 'stub',
      ok: true,
      result: {
        truncated: true,
        worktrees: [
          {
            id: `${WS_REPO_ID}::${realWt}`,
            repoId: WS_REPO_ID,
            hostId: 'local',
            path: realWt,
            branch: 'refs/heads/claude-DE-01',
            displayName: 'claude-DE-01',
            isMainWorktree: false
          },
          {
            id: `${WS_REPO_ID}::/remote/worktrees/codex-DE-02`,
            repoId: WS_REPO_ID,
            hostId: 'ssh:devbox',
            path: '/remote/worktrees/codex-DE-02',
            branch: 'refs/heads/codex-DE-02',
            displayName: 'codex-DE-02',
            isMainWorktree: false
          }
        ]
      }
    })
  })

  const worker = await mountWorker(main, {
    host: mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca } })
  })
  const answer = (await worker.request('workspaces.list', { dir, repoId: WS_REPO_ID })) as WorkspacesAnswer
  await worker.deactivate()

  assert.equal(answer.ok, true)
  if (!answer.ok) return
  assert.equal(answer.data.orcaTruncated, true)
  const de01 = answer.data.entries.find((e) => e.workspace.id === 'DE-01')!
  assert.equal(de01.matchedBy, 'path')
  assert.equal(de01.worktree?.path, realWt)
  assert.deepEqual(de01.status, { exists: true, dirty: true, dirtyFiles: 1 })

  const de02 = answer.data.entries.find((e) => e.workspace.id === 'DE-02')!
  assert.equal(de02.matchedBy, 'external-id')
  assert.equal(de02.worktree?.hostId, 'ssh:devbox')
  assert.deepEqual(de02.status, { exists: null, dirty: null, dirtyFiles: null }, 'remote worktrees are not probed locally')
})

test('workspaces.list reports invalid inputs, old Dispatch builds and Orca failures cleanly', async () => {
  const box = await sandbox()
  const dir = await box.dir('board')
  const repo = await box.dir('board', 'repo')
  await writeBoard(dir, repo)
  const worker = await mountWorker(main, {
    host: mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca } })
  })

  const badDir = (await worker.request('workspaces.list', { dir: 'relative', repoId: WS_REPO_ID })) as WorkspacesAnswer
  assert.equal(!badDir.ok && badDir.error.code, 'invalid_action')

  const badRepo = (await worker.request('workspaces.list', { dir, repoId: '--flag' })) as WorkspacesAnswer
  assert.equal(!badRepo.ok && badRepo.error.code, 'invalid_action')

  await answerWith(dir, 'workspace_list', WORKSPACE_LIST_RUNS.old_usage)
  const old = (await worker.request('workspaces.list', { dir, repoId: WS_REPO_ID })) as WorkspacesAnswer
  assert.equal(!old.ok && old.error.code, 'json_unsupported')

  await answerWith(dir, 'workspace_list', WORKSPACE_LIST_RUNS.empty)
  await orcaAnswerWith(box, 'worktree_list', {
    code: 1,
    stderr: '',
    stdout: JSON.stringify({ id: 'stub', ok: false, error: { code: 'repo_not_found', message: 'Unknown repo' } })
  })
  const orcaFail = (await worker.request('workspaces.list', { dir, repoId: WS_REPO_ID })) as WorkspacesAnswer
  assert.equal(!orcaFail.ok && orcaFail.error.code, 'orca_failed')
  assert.equal(!orcaFail.ok && orcaFail.error.detail, 'repo_not_found')

  await worker.deactivate()
})

test('workspaces.open calls host workspace.open with the workspaceId and maps errors cleanly', async () => {
  const workspaceId = `${WS_REPO_ID}::/work/workspaces/repo/antigravity-DE-01`
  const host = mockHost({
    results: {
      'workspace.open': { opened: true }
    }
  })
  const worker = await mountWorker(main, { host })

  const ok = (await worker.request('workspaces.open', { workspaceId })) as WorkspaceOpenAnswer
  assert.deepEqual(ok, { ok: true })
  assert.deepEqual(host.callsOf('workspace.open'), [{ workspaceId }])
  assert.deepEqual(worker.refusals, [], 'manifest grants workspace:write for workspace.open')

  // Invalid inputs are refused before calling host workspace.open.
  const blank = (await worker.request('workspaces.open', { workspaceId: '   ' })) as WorkspaceOpenAnswer
  assert.equal(!blank.ok && blank.error.code, 'invalid_action')
  const nul = (await worker.request('workspaces.open', { workspaceId: 'a\0b' })) as WorkspaceOpenAnswer
  assert.equal(!nul.ok && nul.error.code, 'invalid_action')
  const missingInput = (await worker.request('workspaces.open', {} as { workspaceId: string })) as WorkspaceOpenAnswer
  assert.equal(!missingInput.ok && missingInput.error.code, 'invalid_action')
  assert.equal(host.callsOf('workspace.open').length, 1)

  // Deleted/stale workspace maps selector_not_found to workspace_not_found.
  host.respond('workspace.open', () => {
    throw hostError('action_failed', 'selector_not_found: workspace no longer exists')
  })
  const missing = (await worker.request('workspaces.open', { workspaceId })) as WorkspaceOpenAnswer
  assert.equal(!missing.ok && missing.error.code, 'workspace_not_found')
  assert.match(!missing.ok ? missing.error.message : '', /no longer has this workspace/i)
  assert.equal(!missing.ok && missing.error.detail, 'selector_not_found: workspace no longer exists')

  // Unavailable desktop window preserves unavailable error.
  host.respond('workspace.open', () => {
    throw hostError('unavailable', 'Desktop window is not active')
  })
  const unavailable = (await worker.request('workspaces.open', { workspaceId })) as WorkspaceOpenAnswer
  assert.equal(!unavailable.ok && unavailable.error.code, 'unavailable')
  assert.equal(!unavailable.ok && unavailable.error.message, 'Desktop window is not active')

  // Unsupported method and consent refusal map cleanly.
  host.respond('workspace.open', () => {
    throw hostError('unknown_method', 'Method not available')
  })
  const unsupported = (await worker.request('workspaces.open', { workspaceId })) as WorkspaceOpenAnswer
  assert.equal(!unsupported.ok && unsupported.error.code, 'workspace_open_unsupported')

  host.respond('workspace.open', () => {
    throw hostError('consent_required', 'Plugin approval required')
  })
  const consent = (await worker.request('workspaces.open', { workspaceId })) as WorkspaceOpenAnswer
  assert.equal(!consent.ok && consent.error.code, 'consent_required')
  assert.match(!consent.ok ? consent.error.message : '', /workspace:write/)

  await worker.deactivate()

  // Without workspace:write capability granted, host refuses with capability_denied and worker explains approval.
  const deniedHost = mockHost({
    capabilities: ['settings:own', 'storage:own', 'workspace:read', 'agent:read']
  })
  const deniedWorker = await mountWorker(main, { host: deniedHost })
  const denied = (await deniedWorker.request('workspaces.open', { workspaceId })) as WorkspaceOpenAnswer
  assert.equal(!denied.ok && denied.error.code, 'capability_denied')
  assert.match(!denied.ok ? denied.error.message : '', /workspace:write/)
  assert.equal(deniedWorker.refusals.length, 1)
  assert.equal(deniedWorker.refusals[0].method, 'workspace.open')
  assert.equal(deniedWorker.refusals[0].code, 'capability_denied')
  await deniedWorker.deactivate()
})

function listEnvelope(repo: string, tasks: { id: string; state: string }[]) {
  return {
    schema_version: 1,
    command: 'list',
    board: { name: 'Dispatch', repo_path: repo, groups: [{ id: 'DE', name: 'Dev', prefix: 'DE', description: '' }] },
    query: { task_id: null, group: null, include_done: true, states: [] },
    summary: {
      total: tasks.length,
      returned: tasks.length,
      states: { proposed: 0, ready: 0, blocked: 0, doing: 0, review: 0, done: tasks.filter((t) => t.state === 'done').length, paused: 0 }
    },
    tasks: tasks.map((t) => ({
      id: t.id,
      title: t.id,
      description: '',
      group: 'DE',
      state: t.state,
      stored_state: t.state,
      requires_review: false,
      priority: 0,
      assigned_to: null,
      started_by: 'claude',
      completed_by: t.state === 'done' ? 'claude' : null,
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

function statusEnvelope(repo: string, total: number, done: number) {
  return {
    schema_version: 1,
    command: 'status',
    board: { name: 'Dispatch', repo_path: repo, groups: [{ id: 'DE', name: 'Dev', prefix: 'DE', description: '' }] },
    query: { task_id: null, group: null, include_done: null, states: ['ready', 'review'] },
    summary: {
      total,
      returned: 0,
      states: { proposed: 0, ready: 0, blocked: 0, doing: 0, review: 0, done, paused: 0 }
    },
    tasks: [],
    warnings: []
  }
}

function removeOk(id: string, worktreeDeleted = false) {
  return {
    code: 0,
    stderr: '',
    stdout: JSON.stringify({
      schema_version: 1,
      command: 'workspace remove',
      board: { name: 'Dispatch', repo_path: '/work/board/repo' },
      query: { workspace: id },
      summary: { total: 0, returned: 1, active: 0, removed: 0 },
      workspaces: [],
      result: {
        action: 'workspace_remove',
        changed: true,
        task: id,
        previous_state: 'done',
        new_state: 'done',
        targets: [{ task: id, previous_state: 'done', new_state: 'done' }],
        newly_ready: [],
        workspace: id,
        force: false,
        worktree_deleted: worktreeDeleted
      }
    })
  }
}

test('workspaces.prune re-verifies clean done worktrees, skips unsafe ones, keeps branches and refreshes state (WS-04)', async () => {
  const box = await sandbox()
  const dir = await box.dir('board')
  const repo = await box.dir('board', 'repo')
  await initGitRepo(repo)

  const wtClean = await box.dir('wt', 'claude-DE-01')
  const wtDirty = await box.dir('wt', 'claude-DE-02')
  const wtDoing = await box.dir('wt', 'claude-DE-03')
  const wtSeqPartial = await box.dir('wt', 'claude-DE-04')
  const wtSeqDone = await box.dir('wt', 'claude-DE-06')
  const wtDispatchOnly = await box.dir('wt', 'dispatch-DE-08')
  const linkDir = await box.dir('links')
  const wtMainLink = path.join(linkDir, 'main-alias')
  await symlink(repo, wtMainLink)
  const wtMissing = path.join(box.root, 'wt', 'gone-DE-10')

  await initGitRepo(wtClean)
  await initGitRepo(wtDirty, { 'wip.txt': 'uncommitted\n' })
  await initGitRepo(wtDoing)
  await initGitRepo(wtSeqPartial)
  await initGitRepo(wtSeqDone)
  await initGitRepo(wtDispatchOnly)

  const tasks = [
    { id: 'DE-01', state: 'done' },
    { id: 'DE-02', state: 'done' },
    { id: 'DE-03', state: 'doing' },
    { id: 'DE-04', state: 'done' },
    { id: 'DE-05', state: 'ready' },
    { id: 'DE-06', state: 'done' },
    { id: 'DE-07', state: 'done' },
    { id: 'DE-08', state: 'done' },
    { id: 'DE-09', state: 'done' },
    { id: 'DE-10', state: 'done' }
  ]
  await writeBoard(dir, repo, {
    list: listEnvelope(repo, tasks),
    status: statusEnvelope(repo, tasks.length, tasks.filter((t) => t.state === 'done').length)
  })
  await answerWith(dir, 'workspace_list', {
    code: 0,
    stderr: '',
    stdout: JSON.stringify({
      schema_version: 1,
      command: 'workspace list',
      board: { name: 'Dispatch', repo_path: repo },
      summary: { total: 8, returned: 8, active: 8, removed: 0 },
      workspaces: [
        { id: 'DE-01', task_id: 'DE-01', task_state: 'done', actor: 'claude', path: wtClean, branch: 'claude-DE-01', state: 'active', adopted: true, external_id: `orca:${WS_REPO_ID}::${wtClean}` },
        { id: 'DE-02', task_id: 'DE-02', task_state: 'done', actor: 'claude', path: wtDirty, branch: 'claude-DE-02', state: 'active', adopted: true, external_id: `orca:${WS_REPO_ID}::${wtDirty}` },
        { id: 'DE-03', task_id: 'DE-03', task_state: 'doing', actor: 'claude', path: wtDoing, branch: 'claude-DE-03', state: 'active', adopted: true, external_id: `orca:${WS_REPO_ID}::${wtDoing}` },
        { id: 'DE-04', task_id: 'DE-04', task_state: 'done', actor: 'claude', path: wtSeqPartial, branch: 'claude-DE-04', state: 'active', sequence_tasks: ['DE-04', 'DE-05'], adopted: true, external_id: `orca:${WS_REPO_ID}::${wtSeqPartial}` },
        { id: 'DE-06', task_id: 'DE-06', task_state: 'done', actor: 'claude', path: wtSeqDone, branch: 'claude-DE-06', state: 'active', sequence_tasks: ['DE-06', 'DE-07'], adopted: true, external_id: `orca:${WS_REPO_ID}::${wtSeqDone}` },
        { id: 'DE-08', task_id: 'DE-08', task_state: 'done', actor: 'codex', path: wtDispatchOnly, branch: 'agent/codex/DE-08', state: 'active', adopted: false, external_id: null },
        { id: 'DE-09', task_id: 'DE-09', task_state: 'done', actor: 'claude', path: wtMainLink, branch: 'main', state: 'active', adopted: false, external_id: null },
        { id: 'DE-10', task_id: 'DE-10', task_state: 'done', actor: 'claude', path: wtMissing, branch: 'claude-DE-10', state: 'active', adopted: true, external_id: null }
      ]
    })
  })
  await answerWith(dir, 'workspace_remove_DE-01', removeOk('DE-01', false))
  await answerWith(dir, 'workspace_remove_DE-06', removeOk('DE-06', false))
  await answerWith(dir, 'workspace_remove_DE-08', removeOk('DE-08', true))

  await box.orcaAnswers({
    worktrees: [
      { id: `${WS_REPO_ID}::${repo}`, repoId: WS_REPO_ID, hostId: 'local', path: repo, branch: 'refs/heads/main', displayName: 'main', isMainWorktree: true },
      { id: `${WS_REPO_ID}::${wtClean}`, repoId: WS_REPO_ID, hostId: 'local', path: wtClean, branch: 'refs/heads/claude-DE-01', displayName: 'claude-DE-01', isMainWorktree: false },
      { id: `${WS_REPO_ID}::${wtDirty}`, repoId: WS_REPO_ID, hostId: 'local', path: wtDirty, branch: 'refs/heads/claude-DE-02', displayName: 'claude-DE-02', isMainWorktree: false },
      { id: `${WS_REPO_ID}::${wtDoing}`, repoId: WS_REPO_ID, hostId: 'local', path: wtDoing, branch: 'refs/heads/claude-DE-03', displayName: 'claude-DE-03', isMainWorktree: false },
      { id: `${WS_REPO_ID}::${wtSeqPartial}`, repoId: WS_REPO_ID, hostId: 'local', path: wtSeqPartial, branch: 'refs/heads/claude-DE-04', displayName: 'claude-DE-04', isMainWorktree: false },
      { id: `${WS_REPO_ID}::${wtSeqDone}`, repoId: WS_REPO_ID, hostId: 'local', path: wtSeqDone, branch: 'refs/heads/claude-DE-06', displayName: 'claude-DE-06', isMainWorktree: false }
    ]
  })
  await orcaAnswerWith(box, 'worktree_rm', RUN_ORCA.worktree_rm)

  const host = mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca } })
  const worker = await mountWorker(main, { host })
  const answer = (await worker.request('workspaces.prune', {
    dir,
    repoId: WS_REPO_ID,
    workspaceIds: ['DE-01', 'DE-02', 'DE-03', 'DE-04', 'DE-06', 'DE-08', 'DE-09', 'DE-10', 'DE-99']
  })) as WorkspacesPruneAnswer
  await worker.deactivate()

  assert.equal(answer.ok, true, JSON.stringify(answer))
  if (!answer.ok) return

  const byId = new Map(answer.result.items.map((i) => [i.workspaceId, i]))
  assert.equal(byId.get('DE-01')?.status, 'pruned')
  assert.equal(byId.get('DE-02')?.status, 'skipped')
  assert.equal(byId.get('DE-02')?.code, 'dirty-worktree')
  assert.equal(byId.get('DE-03')?.status, 'skipped')
  assert.equal(byId.get('DE-03')?.code, 'task-not-done')
  assert.equal(byId.get('DE-04')?.status, 'skipped')
  assert.equal(byId.get('DE-04')?.code, 'task-not-done')
  assert.equal(byId.get('DE-06')?.status, 'pruned')
  assert.equal(byId.get('DE-08')?.status, 'pruned')
  assert.equal(byId.get('DE-09')?.status, 'skipped')
  assert.equal(byId.get('DE-09')?.code, 'main-worktree')
  assert.equal(byId.get('DE-10')?.status, 'skipped')
  assert.equal(byId.get('DE-10')?.code, 'missing-worktree')
  assert.equal(byId.get('DE-99')?.status, 'skipped')
  assert.equal(byId.get('DE-99')?.code, 'not-found')

  // Only the 2 adopted Orca worktrees (DE-01 and DE-06) call `orca worktree rm`, never with --force or --delete-branch.
  const orcaRmCalls = (await box.orcaCalls()).filter((c) => c.startsWith('worktree rm '))
  assert.deepEqual(orcaRmCalls, [
    `worktree rm --worktree id:${WS_REPO_ID}::${wtClean} --json`,
    `worktree rm --worktree id:${WS_REPO_ID}::${wtSeqDone} --json`
  ])
  assert.equal(orcaRmCalls.some((c) => c.includes('--force') || c.includes('--delete-branch')), false)

  // Only DE-01, DE-06, DE-08 call `dispatch workspace remove`, never with --force or --delete-worktree.
  const removeCalls = (await box.dispatchCalls()).filter((c) => c.includes('workspace remove'))
  assert.deepEqual(removeCalls, [
    `${dir} | workspace remove DE-01 --json`,
    `${dir} | workspace remove DE-06 --json`,
    `${dir} | workspace remove DE-08 --json`
  ])
  assert.ok(answer.result.board, 'returns fresh board when Dispatch changed')
  assert.ok(answer.result.workspaces, 'returns fresh workspace list after pruning')
  assert.ok(
    worker.posts.some((p) => p.event === 'board.changed' && (p.payload as { dir?: string }).dir === dir),
    'broadcasts board.changed after pruning'
  )
})

test('workspaces.prune handles failure safety for adopted and non-adopted paired worktrees without creating orphans (WS-04)', async () => {
  const box = await sandbox()
  const dir = await box.dir('board')
  const repo = await box.dir('board', 'repo')
  await initGitRepo(repo)

  const wtOrcaFail = await box.dir('wt', 'claude-DE-01')
  const wtDispFail = await box.dir('wt', 'claude-DE-02')
  const wtNonAdoptedOk = await box.dir('wt', 'codex-DE-03')
  const wtNonAdoptedWarn = await box.dir('wt', 'codex-DE-04')
  const wtNonAdoptedDirty = await box.dir('wt', 'codex-DE-05')
  for (const w of [wtOrcaFail, wtDispFail, wtNonAdoptedOk, wtNonAdoptedWarn, wtNonAdoptedDirty]) {
    await initGitRepo(w)
  }

  const tasks = ['DE-01', 'DE-02', 'DE-03', 'DE-04', 'DE-05'].map((id) => ({ id, state: 'done' }))
  await writeBoard(dir, repo, { list: listEnvelope(repo, tasks), status: statusEnvelope(repo, tasks.length, tasks.length) })
  await answerWith(dir, 'workspace_list', {
    code: 0,
    stderr: '',
    stdout: JSON.stringify({
      schema_version: 1,
      command: 'workspace list',
      board: { name: 'Dispatch', repo_path: repo },
      summary: { total: 5, returned: 5, active: 5, removed: 0 },
      workspaces: [
        { id: 'DE-01', task_id: 'DE-01', task_state: 'done', actor: 'claude', path: wtOrcaFail, branch: 'claude-DE-01', state: 'active', adopted: true, external_id: `orca:${WS_REPO_ID}::${wtOrcaFail}` },
        { id: 'DE-02', task_id: 'DE-02', task_state: 'done', actor: 'claude', path: wtDispFail, branch: 'claude-DE-02', state: 'active', adopted: true, external_id: `orca:${WS_REPO_ID}::${wtDispFail}` },
        { id: 'DE-03', task_id: 'DE-03', task_state: 'done', actor: 'codex', path: wtNonAdoptedOk, branch: 'codex-DE-03', state: 'active', adopted: false, external_id: null },
        { id: 'DE-04', task_id: 'DE-04', task_state: 'done', actor: 'codex', path: wtNonAdoptedWarn, branch: 'codex-DE-04', state: 'active', adopted: false, external_id: null },
        { id: 'DE-05', task_id: 'DE-05', task_state: 'done', actor: 'codex', path: wtNonAdoptedDirty, branch: 'codex-DE-05', state: 'active', adopted: false, external_id: null }
      ]
    })
  })
  await box.orcaAnswers({
    worktrees: [
      { id: `${WS_REPO_ID}::${repo}`, repoId: WS_REPO_ID, hostId: 'local', path: repo, branch: 'refs/heads/main', displayName: 'main', isMainWorktree: true },
      { id: `${WS_REPO_ID}::${wtOrcaFail}`, repoId: WS_REPO_ID, hostId: 'local', path: wtOrcaFail, branch: 'refs/heads/claude-DE-01', displayName: 'claude-DE-01', isMainWorktree: false },
      { id: `${WS_REPO_ID}::${wtDispFail}`, repoId: WS_REPO_ID, hostId: 'local', path: wtDispFail, branch: 'refs/heads/claude-DE-02', displayName: 'claude-DE-02', isMainWorktree: false },
      { id: `${WS_REPO_ID}::${wtNonAdoptedOk}`, repoId: WS_REPO_ID, hostId: 'local', path: wtNonAdoptedOk, branch: 'refs/heads/codex-DE-03', displayName: 'codex-DE-03', isMainWorktree: false },
      { id: `${WS_REPO_ID}::${wtNonAdoptedWarn}`, repoId: WS_REPO_ID, hostId: 'local', path: wtNonAdoptedWarn, branch: 'refs/heads/codex-DE-04', displayName: 'codex-DE-04', isMainWorktree: false },
      { id: `${WS_REPO_ID}::${wtNonAdoptedDirty}`, repoId: WS_REPO_ID, hostId: 'local', path: wtNonAdoptedDirty, branch: 'refs/heads/codex-DE-05', displayName: 'codex-DE-05', isMainWorktree: false }
    ]
  })

  // DE-01: orca worktree rm refuses (dirty race) -> Dispatch workspace remove MUST NOT run.
  await orcaAnswerWith(box, 'worktree_rm_claude-DE-01', RUN_ORCA.worktree_rm_dirty)
  // DE-02: orca worktree rm succeeds, Dispatch workspace remove fails (board_locked -> busy).
  await orcaAnswerWith(box, 'worktree_rm_claude-DE-02', RUN_ORCA.worktree_rm)
  await answerWith(dir, 'workspace_remove_DE-02', {
    code: 1,
    stdout: '',
    stderr: JSON.stringify({ schema_version: 1, command: 'workspace remove', error: { code: 'board_locked', message: 'Board locked', task_id: 'DE-02' } })
  })
  // DE-03 (adopted: false, in Orca): Dispatch remove succeeds, Orca returns selector_not_found -> cleanly pruned!
  await answerWith(dir, 'workspace_remove_DE-03', removeOk('DE-03', true))
  await orcaAnswerWith(box, 'worktree_rm_codex-DE-03', {
    code: 1,
    stderr: '',
    stdout: JSON.stringify({ id: 'stub', ok: false, error: { code: 'selector_not_found', message: 'Already removed' } })
  })
  // DE-04 (adopted: false, in Orca): Dispatch remove succeeds, Orca returns unexpected error -> pruned with warning.
  await answerWith(dir, 'workspace_remove_DE-04', removeOk('DE-04', true))
  await orcaAnswerWith(box, 'worktree_rm_codex-DE-04', {
    code: 1,
    stderr: '',
    stdout: JSON.stringify({ id: 'stub', ok: false, error: { code: 'runtime_error', message: 'Session cleanup failed' } })
  })
  // DE-05 (adopted: false, in Orca): Dispatch remove refuses (workspace_dirty) -> Orca rm MUST NOT run.
  await answerWith(dir, 'workspace_remove_DE-05', {
    code: 1,
    stdout: '',
    stderr: JSON.stringify({ schema_version: 1, command: 'workspace remove', error: { code: 'workspace_dirty', message: 'Workspace has uncommitted changes', task_id: 'DE-05' } })
  })

  const worker = await mountWorker(main, {
    host: mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca } })
  })
  const answer = (await worker.request('workspaces.prune', {
    dir,
    repoId: WS_REPO_ID,
    workspaceIds: ['DE-01', 'DE-02', 'DE-03', 'DE-04', 'DE-05']
  })) as WorkspacesPruneAnswer
  await worker.deactivate()

  assert.equal(answer.ok, true)
  if (!answer.ok) return
  const byId = new Map(answer.result.items.map((i) => [i.workspaceId, i]))

  assert.equal(byId.get('DE-01')?.status, 'failed')
  assert.equal(byId.get('DE-01')?.code, 'runtime_error')
  assert.match(byId.get('DE-01')?.reason ?? '', /untracked\.txt/)

  assert.equal(byId.get('DE-02')?.status, 'failed')
  assert.equal(byId.get('DE-02')?.code, 'busy')
  assert.match(byId.get('DE-02')?.reason ?? '', /Removed the Orca worktree, but could not remove Dispatch/)

  assert.equal(byId.get('DE-03')?.status, 'pruned')
  assert.equal(byId.get('DE-03')?.warning, undefined)

  assert.equal(byId.get('DE-04')?.status, 'pruned')
  assert.match(byId.get('DE-04')?.warning ?? '', /Session cleanup failed/)

  assert.equal(byId.get('DE-05')?.status, 'failed')
  assert.equal(byId.get('DE-05')?.code, 'workspace_dirty')

  const dispatchRemoves = (await box.dispatchCalls()).filter((c) => c.includes('workspace remove'))
  assert.equal(dispatchRemoves.some((c) => c.includes('DE-01')), false, 'DE-01 Dispatch record kept intact when Orca rm failed')
  const orcaRms = (await box.orcaCalls()).filter((c) => c.startsWith('worktree rm '))
  assert.equal(orcaRms.some((c) => c.includes('codex-DE-05')), false, 'DE-05 Orca rm not called when Dispatch remove refused')
})

test('workspaces.prune rejects invalid inputs and reports top-level CLI errors cleanly (WS-04)', async () => {
  const box = await sandbox()
  const dir = await box.dir('board')
  const repo = await box.dir('board', 'repo')
  await writeBoard(dir, repo)
  const worker = await mountWorker(main, {
    host: mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca } })
  })

  const badDir = (await worker.request('workspaces.prune', { dir: 'rel', repoId: WS_REPO_ID, workspaceIds: ['DE-01'] })) as WorkspacesPruneAnswer
  assert.equal(!badDir.ok && badDir.error.code, 'invalid_action')

  const badRepo = (await worker.request('workspaces.prune', { dir, repoId: '--bad', workspaceIds: ['DE-01'] })) as WorkspacesPruneAnswer
  assert.equal(!badRepo.ok && badRepo.error.code, 'invalid_action')

  const emptyIds = (await worker.request('workspaces.prune', { dir, repoId: WS_REPO_ID, workspaceIds: [] })) as WorkspacesPruneAnswer
  assert.equal(!emptyIds.ok && emptyIds.error.code, 'invalid_action')

  const flagId = (await worker.request('workspaces.prune', { dir, repoId: WS_REPO_ID, workspaceIds: ['--force'] })) as WorkspacesPruneAnswer
  assert.equal(!flagId.ok && flagId.error.code, 'invalid_action')

  const jsonId = (await worker.request('workspaces.prune', { dir, repoId: WS_REPO_ID, workspaceIds: ['--json'] })) as WorkspacesPruneAnswer
  assert.equal(!jsonId.ok && jsonId.error.code, 'invalid_action')

  await answerWith(dir, 'workspace_list', WORKSPACE_LIST_RUNS.locked_json)
  const busy = (await worker.request('workspaces.prune', { dir, repoId: WS_REPO_ID, workspaceIds: ['DE-01'] })) as WorkspacesPruneAnswer
  assert.equal(!busy.ok && busy.error.code, 'busy')

  // Adopted workspace whose Dispatch record was already removed concurrently counts as pruned.
  const wt = await box.dir('wt', 'claude-DE-01')
  await initGitRepo(wt)
  await writeBoard(dir, repo, { list: listEnvelope(repo, [{ id: 'DE-01', state: 'done' }]), status: statusEnvelope(repo, 1, 1) })
  await answerWith(dir, 'workspace_list', {
    code: 0,
    stderr: '',
    stdout: JSON.stringify({
      schema_version: 1,
      command: 'workspace list',
      board: { name: 'Dispatch', repo_path: repo },
      summary: { total: 1, returned: 1, active: 1, removed: 0 },
      workspaces: [
        { id: 'DE-01', task_id: 'DE-01', task_state: 'done', actor: 'claude', path: wt, branch: 'claude-DE-01', state: 'active', adopted: true, external_id: `orca:${WS_REPO_ID}::${wt}` }
      ]
    })
  })
  await box.orcaAnswers({
    worktrees: [
      { id: `${WS_REPO_ID}::${repo}`, repoId: WS_REPO_ID, hostId: 'local', path: repo, branch: 'refs/heads/main', displayName: 'main', isMainWorktree: true },
      { id: `${WS_REPO_ID}::${wt}`, repoId: WS_REPO_ID, hostId: 'local', path: wt, branch: 'refs/heads/claude-DE-01', displayName: 'claude-DE-01', isMainWorktree: false }
    ]
  })
  await orcaAnswerWith(box, 'worktree_rm', RUN_ORCA.worktree_rm)
  await answerWith(dir, 'workspace_remove_DE-01', RUN_DISPATCH.remove_missing)
  const alreadyRemoved = (await worker.request('workspaces.prune', { dir, repoId: WS_REPO_ID, workspaceIds: ['DE-01'] })) as WorkspacesPruneAnswer
  assert.equal(alreadyRemoved.ok, true)
  if (alreadyRemoved.ok) {
    assert.equal(alreadyRemoved.result.items[0]?.status, 'pruned')
  }

  // Board/repo mismatch: refuses to prune without calling orca worktree rm or dispatch workspace remove.
  const otherRepo = await box.dir('other-repo')
  await initGitRepo(otherRepo)
  await box.orcaAnswers({
    worktrees: [
      { id: `${WS_REPO_ID}::${otherRepo}`, repoId: WS_REPO_ID, hostId: 'local', path: otherRepo, branch: 'refs/heads/main', displayName: 'main', isMainWorktree: true }
    ]
  })
  const mismatch = (await worker.request('workspaces.prune', { dir, repoId: WS_REPO_ID, workspaceIds: ['DE-01'] })) as WorkspacesPruneAnswer
  assert.equal(!mismatch.ok && mismatch.error.code, 'board_mismatch')

  // Shared worktree + truncated Orca list: both are safely skipped without deleting anything.
  const wtShared = await box.dir('wt', 'shared-wt')
  const wtUnmatched = await box.dir('wt', 'dispatch-DE-03')
  await initGitRepo(wtShared)
  await initGitRepo(wtUnmatched)
  await writeBoard(dir, repo, {
    list: listEnvelope(repo, [
      { id: 'DE-01', state: 'done' },
      { id: 'DE-02', state: 'doing' },
      { id: 'DE-03', state: 'done' }
    ]),
    status: statusEnvelope(repo, 3, 2)
  })
  await answerWith(dir, 'workspace_list', {
    code: 0,
    stderr: '',
    stdout: JSON.stringify({
      schema_version: 1,
      command: 'workspace list',
      board: { name: 'Dispatch', repo_path: repo },
      summary: { total: 3, returned: 3, active: 3, removed: 0 },
      workspaces: [
        { id: 'DE-01', task_id: 'DE-01', task_state: 'done', actor: 'claude', path: wtShared, branch: 'shared', state: 'active', adopted: true, external_id: `orca:${WS_REPO_ID}::${wtShared}` },
        { id: 'DE-02', task_id: 'DE-02', task_state: 'doing', actor: 'codex', path: wtShared, branch: 'shared', state: 'active', adopted: true, external_id: `orca:${WS_REPO_ID}::${wtShared}` },
        { id: 'DE-03', task_id: 'DE-03', task_state: 'done', actor: 'claude', path: wtUnmatched, branch: 'agent/claude/DE-03', state: 'active', adopted: false, external_id: null }
      ]
    })
  })
  await orcaAnswerWith(box, 'worktree_list', {
    code: 0,
    stderr: '',
    stdout: JSON.stringify({
      id: 'stub',
      ok: true,
      result: {
        truncated: true,
        worktrees: [
          { id: `${WS_REPO_ID}::${repo}`, repoId: WS_REPO_ID, hostId: 'local', path: repo, branch: 'refs/heads/main', displayName: 'main', isMainWorktree: true },
          { id: `${WS_REPO_ID}::${wtShared}`, repoId: WS_REPO_ID, hostId: 'local', path: wtShared, branch: 'refs/heads/shared', displayName: 'shared', isMainWorktree: false }
        ]
      }
    })
  })
  const callsBefore = (await box.dispatchCalls()).filter((c) => c.includes('workspace remove')).length
  const orcaBefore = (await box.orcaCalls()).filter((c) => c.startsWith('worktree rm ')).length
  const safeSkipped = (await worker.request('workspaces.prune', {
    dir,
    repoId: WS_REPO_ID,
    workspaceIds: ['DE-01', 'DE-03']
  })) as WorkspacesPruneAnswer
  assert.equal(safeSkipped.ok, true)
  if (safeSkipped.ok) {
    const byId = new Map(safeSkipped.result.items.map((i) => [i.workspaceId, i]))
    assert.equal(byId.get('DE-01')?.status, 'skipped')
    assert.equal(byId.get('DE-01')?.code, 'shared-worktree')
    assert.equal(byId.get('DE-03')?.status, 'skipped')
    assert.equal(byId.get('DE-03')?.code, 'not-in-orca')
  }
  assert.equal((await box.dispatchCalls()).filter((c) => c.includes('workspace remove')).length, callsBefore)
  assert.equal((await box.orcaCalls()).filter((c) => c.startsWith('worktree rm ')).length, orcaBefore)

  await worker.deactivate()
})
