// Worker tests for `task.diff` (BP-04): src/worker.ts against the stub `dispatch` answering `show`
// with the recorded SHOW_RICH document (src/fixtures-actions.ts) pointed at a real Git repo made in
// the sandbox, so the git side runs for real.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import * as main from './worker.ts'
import { DIFF_PATCH_LIMIT } from './diff.ts'
import { SHOW_RICH } from './fixtures-actions.ts'
import type { TaskDiffAnswer } from './protocol.ts'
import { runProcess } from './run.ts'
import { answerWith, sandbox, writeBoard, type Sandbox } from './test-stubs.ts'

const git = async (cwd: string, ...args: string[]) => {
  const run = await runProcess(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'init.defaultBranch=main', ...args],
    { cwd, timeoutMs: 15_000 }
  )
  assert.equal(run.kind === 'exit' && run.code, 0, `git ${args.join(' ')} in ${cwd}`)
  return run.kind === 'exit' ? run.stdout.trim() : ''
}

/** A repo whose main has one commit and a worktree `task` with one more, and a board for it. */
async function world(box: Sandbox, mainBranch = 'main') {
  const repo = await box.dir('work', 'repo')
  await git(repo, 'init', '-q', '-b', mainBranch)
  await writeFile(path.join(repo, 'keep.txt'), 'one\ntwo\n')
  await writeFile(path.join(repo, 'old.txt'), 'gone\n')
  await git(repo, 'add', '.')
  await git(repo, 'commit', '-q', '-m', 'base')
  const wt = path.join(box.root, 'work', 'wt-task')
  await git(repo, 'worktree', 'add', '-q', '-b', 'task', wt)
  await writeFile(path.join(wt, 'keep.txt'), 'one\nTWO\nthree\n')
  await git(wt, 'rm', '-q', 'old.txt')
  await git(wt, 'commit', '-q', '-am', 'Change keep')
  const sha = await git(wt, 'rev-parse', 'HEAD')
  const board = await box.dir('board')
  await writeBoard(board, repo)
  return { repo, wt, sha, board }
}

/** SHOW_RICH with this world's repo, `commits` and `workspace`. */
async function showAnswers(board: string, repo: string, commits: string[], workspace: { path: string; branch: string; state: string } | null) {
  const doc = JSON.parse(JSON.stringify(SHOW_RICH)) as { board: { repo_path: string }; tasks: { commits: string[]; workspace: unknown }[] }
  doc.board.repo_path = repo
  doc.tasks[0].commits = commits
  doc.tasks[0].workspace = workspace && { id: 'DE-02', actor: 'claude', ...workspace }
  await answerWith(board, 'show', { code: 0, stdout: JSON.stringify(doc), stderr: '' })
}

async function request(box: Sandbox, input: unknown) {
  const worker = await mountWorker(main, { host: mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca } }) })
  const answer = (await worker.request('task.diff', input as never)) as TaskDiffAnswer
  await worker.deactivate()
  return answer
}

/** Without the optional index refresh, so the check itself does not rewrite the index. */
const porcelain = (dir: string) => git(dir, '--no-optional-locks', 'status', '--porcelain=v1', '--untracked-files=all')

test('task.diff shows each recorded commit as git show, running only dispatch show', async () => {
  const box = await sandbox()
  const { repo, sha, board } = await world(box)
  await showAnswers(board, repo, [sha.slice(0, 7)], null)
  const answer = await request(box, { dir: board, id: 'DE-02' })
  assert.deepEqual(await box.dispatchCalls(), [`${board} | show DE-02 --json`])
  assert.equal(answer.ok, true, JSON.stringify(answer))
  if (!answer.ok) return
  const d = answer.data
  assert.deepEqual([d.id, d.source, d.gitDir, d.truncated, d.note], ['DE-02', 'commits', repo, false, null])
  assert.equal(d.parts.length, 1)
  const [p] = d.parts
  assert.equal(p.kind, 'commit')
  assert.equal(p.title, 'Change keep')
  assert.deepEqual([p.commit?.sha, p.commit?.ref, p.commit?.author], [sha, sha.slice(0, 7), 'Test'])
  assert.deepEqual(
    p.files.map((f) => [f.path, f.status, f.additions, f.deletions]),
    [
      ['keep.txt', 'modified', 2, 1],
      ['old.txt', 'deleted', 0, 1]
    ]
  )
  assert.ok(p.files[0].patch.includes('-two\n+TWO\n+three\n'))
  assert.deepEqual([p.additions, p.deletions], [2, 2])
})

test('task.diff with no commits and an active workspace: the branch against main, uncommitted changes apart, worktree untouched', async () => {
  const box = await sandbox()
  const { repo, wt, board } = await world(box)
  await writeFile(path.join(wt, 'keep.txt'), 'one\nTWO\nthree\nfour\n')
  await writeFile(path.join(wt, 'notes.md'), '# notes\n')
  await showAnswers(board, repo, [], { path: wt, branch: 'task', state: 'active' })
  const statusBefore = await porcelain(wt)
  const gitDir = await git(wt, 'rev-parse', '--absolute-git-dir')
  const indexBefore = (await stat(path.join(gitDir, 'index'))).mtimeMs
  const headBefore = await git(wt, 'rev-parse', 'HEAD')

  const answer = await request(box, { dir: board, id: 'DE-02' })
  assert.equal((await stat(path.join(gitDir, 'index'))).mtimeMs, indexBefore, 'index not rewritten')
  assert.equal(answer.ok, true, JSON.stringify(answer))
  if (!answer.ok) return
  assert.deepEqual([answer.data.source, answer.data.gitDir], ['workspace', wt])
  const [branch, uncommitted] = answer.data.parts
  assert.equal(branch.kind, 'branch')
  assert.equal(branch.baseRef, 'main')
  assert.equal(branch.base, await git(repo, 'rev-parse', 'main'))
  assert.ok(branch.title.startsWith('task against main (merge base '), branch.title)
  assert.deepEqual(branch.files.map((f) => f.path), ['keep.txt', 'old.txt'])
  assert.equal(uncommitted.kind, 'uncommitted')
  assert.equal(uncommitted.base, headBefore)
  assert.deepEqual(
    uncommitted.files.map((f) => [f.path, f.status, f.additions]),
    [
      ['keep.txt', 'modified', 1],
      ['notes.md', 'untracked', null]
    ]
  )
  assert.ok(uncommitted.files[0].patch.includes('+four\n'))

  assert.equal(await porcelain(wt), statusBefore, 'worktree status unchanged')
  assert.equal(await git(wt, 'rev-parse', 'HEAD'), headBefore)
  assert.equal(await readFile(path.join(board, 'dispatch.json'), 'utf8'), repo, 'board untouched')
  assert.deepEqual(await box.dispatchCalls(), [`${board} | show DE-02 --json`])
})

test('task.diff: no commits and no active workspace is no_commits', async () => {
  const box = await sandbox()
  const { repo, wt, board } = await world(box)
  for (const ws of [null, { path: wt, branch: 'task', state: 'removed' }]) {
    await showAnswers(board, repo, [], ws)
    const answer = await request(box, { dir: board, id: 'DE-02' })
    assert.equal(answer.ok, false)
    if (!answer.ok) {
      assert.equal(answer.error.code, 'no_commits')
      assert.ok(answer.error.message.includes('DE-02 has no recorded commits'), answer.error.message)
      assert.equal(answer.error.taskId, 'DE-02')
    }
  }
})

test('task.diff: a recorded commit missing from the repo, or not a commit id, is commit_not_found', async () => {
  const box = await sandbox()
  const { repo, sha, board } = await world(box)
  for (const ref of ['0123456789abcdef0123456789abcdef01234567', '--all']) {
    await showAnswers(board, repo, [sha, ref], null)
    const answer = await request(box, { dir: board, id: 'DE-02' })
    assert.equal(answer.ok, false)
    if (!answer.ok) {
      assert.equal(answer.error.code, 'commit_not_found')
      assert.ok(answer.error.message.includes(ref), answer.error.message)
    }
  }
})

test('task.diff: a repo path that is not a Git repo (or only inside one) is not_git_repo', async () => {
  const box = await sandbox()
  const { repo, sha, board } = await world(box)
  const plain = await box.dir('plain')
  const inside = await box.dir('work', 'repo', 'sub')
  for (const [dir, words] of [
    [plain, 'is not a Git repo'],
    [inside, 'is not a Git repo (it is inside'],
    [path.join(box.root, 'nowhere'), 'does not exist']
  ]) {
    await showAnswers(board, dir, [sha], null)
    const answer = await request(box, { dir: board, id: 'DE-02' })
    assert.equal(answer.ok, false)
    if (!answer.ok) {
      assert.equal(answer.error.code, 'not_git_repo')
      assert.ok(answer.error.message.includes(words), answer.error.message)
    }
  }
  void repo
})

test('task.diff: a workspace with no main branch to compare with is git_failed', async () => {
  const box = await sandbox()
  const { repo, wt, board } = await world(box, 'trunk')
  await showAnswers(board, repo, [], { path: wt, branch: 'task', state: 'active' })
  const answer = await request(box, { dir: board, id: 'DE-02' })
  assert.equal(answer.ok, false)
  if (!answer.ok) {
    assert.equal(answer.error.code, 'git_failed')
    assert.ok(answer.error.message.includes('no main branch'), answer.error.message)
  }
})

test('task.diff cuts a diff over the limit and says so', async () => {
  const box = await sandbox()
  const { repo, wt, board } = await world(box)
  const line = 'x'.repeat(99) + '\n'
  await writeFile(path.join(wt, 'big.txt'), line.repeat(Math.ceil(DIFF_PATCH_LIMIT / 100) + 50))
  await writeFile(path.join(wt, 'small.txt'), 'small\n')
  await git(wt, 'add', '.')
  await git(wt, 'commit', '-q', '-m', 'Big')
  const sha = await git(wt, 'rev-parse', 'HEAD')
  await showAnswers(board, repo, [sha], null)
  const answer = await request(box, { dir: board, id: 'DE-02' })
  assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 500))
  if (!answer.ok) return
  assert.equal(answer.data.truncated, true)
  assert.ok(answer.data.note?.startsWith('The diff was cut: patches cut at 262,144 characters'), answer.data.note ?? '')
  const [big, small] = answer.data.parts[0].files
  assert.deepEqual([big.path, big.truncated, big.additions], ['big.txt', true, Math.ceil(DIFF_PATCH_LIMIT / 100) + 50])
  assert.ok(big.patch.length <= DIFF_PATCH_LIMIT && big.patch.endsWith('\n'))
  assert.deepEqual([small.path, small.patch, small.truncated], ['small.txt', '', true])
})

test('task.diff refuses a bad board directory or task id without running dispatch', async () => {
  const box = await sandbox()
  for (const input of [{ dir: 'board', id: 'DE-02' }, { dir: box.root, id: '--json' }, { dir: box.root, id: 3 }]) {
    const answer = await request(box, input)
    assert.equal(answer.ok, false)
    if (!answer.ok) assert.equal(answer.error.code, 'invalid_action')
  }
  assert.deepEqual(await box.dispatchCalls(), [])
})

test('task.diff passes on Dispatch refusing the task', async () => {
  const box = await sandbox()
  const { board } = await world(box)
  await answerWith(board, 'show', { code: 1, stdout: '', stderr: 'No task with id DE-09\n' })
  const answer = await request(box, { dir: board, id: 'DE-09' })
  assert.equal(answer.ok, false)
  if (!answer.ok) assert.equal(answer.error.code, 'task_not_found')
})
