// Worker tests for `workspaces.list` and `workspaces.open` (WS-01, WS-02, DO-09): runs src/worker.ts
// against stub `dispatch` and `orca` binaries with real temporary git repositories so filesystem
// existence, `git status --porcelain` cleanliness and host `workspace.open` calls are tested
// end-to-end without touching any real board.
import { assert, hostError, mockHost, mountWorker, test } from 'orca/testing'
import { symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import * as main from './worker.ts'
import type { RecordedRun } from './fixtures-actions.ts'
import { ORCA_WORKTREES_MIXED, WORKSPACE_LIST_RUNS, WS_REPO_ID } from './fixtures-workspaces.ts'
import type { WorkspaceOpenAnswer, WorkspacesAnswer } from './protocol.ts'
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
