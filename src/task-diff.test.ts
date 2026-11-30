// readTaskDiff (BP-04) when git's patch output never ends cleanly: more than the worker's buffer
// takes (which Node reports as a timeout with the output so far), or a real timeout. A stand-in
// `git` passes everything to the real one and, for `--patch`, then hangs until it is killed.
import { assert, test } from 'orca/testing'
import { chmod, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { runProcess } from './run.ts'
import { readTaskDiff } from './task-diff.ts'
import { sandbox } from './test-stubs.ts'

async function git(cwd: string, ...args: string[]) {
  const run = await runProcess('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd, timeoutMs: 15_000 })
  assert.equal(run.kind === 'exit' && run.code, 0, `git ${args.join(' ')}`)
  return run.kind === 'exit' ? run.stdout.trim() : ''
}

/** A repo with one commit adding a.txt (long), b.txt and c.txt, and a `git` that hangs after a patch. */
async function hangingWorld() {
  const box = await sandbox()
  const repo = await box.dir('repo')
  await git(repo, 'init', '-q', '-b', 'main')
  await writeFile(path.join(repo, 'a.txt'), 'line\n'.repeat(400))
  await writeFile(path.join(repo, 'b.txt'), 'b\n')
  await writeFile(path.join(repo, 'c.txt'), 'c\n')
  await git(repo, 'add', '.')
  await git(repo, 'commit', '-q', '-m', 'Add files')
  const sha = await git(repo, 'rev-parse', 'HEAD')
  const which = await runProcess('/bin/sh', ['-c', 'command -v git'], { cwd: repo, timeoutMs: 5_000 })
  const real = which.kind === 'exit' ? which.stdout.trim() : 'git'
  const fake = path.join(box.root, 'bin', 'hanging-git')
  await writeFile(
    fake,
    `#!/bin/sh\nfor a in "$@"; do [ "$a" = --patch ] && { '${real}' "$@"; exec sleep 30; }; done\nexec '${real}' "$@"\n`
  )
  await chmod(fake, 0o755)
  return { repo, sha, fake }
}

const input = (repo: string, sha: string, fake: string, patchChars: number) => ({
  dir: '/board',
  id: 'DE-01',
  repoPath: repo,
  commitRefs: [sha],
  workspace: null,
  stamp: null,
  git: fake,
  timeoutMs: 5_000,
  budget: { patchChars, files: 500 }
})

test('a patch git is still printing past the limit is cut to its whole sections, and says so', async () => {
  const { repo, sha, fake } = await hangingWorld()
  const answer = await readTaskDiff(input(repo, sha, fake, 1_000))
  assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 400))
  if (!answer.ok) return
  assert.equal(answer.data.truncated, true)
  assert.ok(answer.data.note?.includes('patches cut at 1,000 characters'), answer.data.note ?? '')
  const files = answer.data.parts[0].files
  assert.deepEqual(files.map((f) => [f.path, f.additions, f.truncated]), [
    ['a.txt', 400, true],
    ['b.txt', 1, true],
    ['c.txt', 1, true]
  ])
  assert.ok(files[0].patch.startsWith('diff --git a/a.txt b/a.txt\n') && files[0].patch.length <= 1_000)
  assert.deepEqual([answer.data.parts[0].additions, answer.data.parts[0].deletions], [402, 0], 'counts stay complete')
})

test('git timing out before printing more than the limit is git_failed', async () => {
  const { repo, sha, fake } = await hangingWorld()
  const answer = await readTaskDiff(input(repo, sha, fake, 1_000_000))
  assert.equal(answer.ok, false)
  if (!answer.ok) {
    assert.equal(answer.error.code, 'git_failed')
    assert.ok(answer.error.message.includes('took too long showing commit') && answer.error.message.includes('over 5 s'), answer.error.message)
    assert.equal(answer.error.taskId, 'DE-01')
  }
})
