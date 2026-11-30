// How `task.diff` reads git (BP-04): the recorded runs in src/fixtures-diff.ts through the parsers
// of src/diff.ts, and the size limit.
import { assert, test } from 'orca/testing'
import {
  attachPatches,
  commitPatchArgs,
  commitStatsArgs,
  diffStatsArgs,
  limitDiff,
  mainBranchCandidates,
  parseCommitHeader,
  parseRawNumstat,
  splitPatch,
  totals,
  untrackedFiles,
  validCommitRef
} from './diff.ts'
import { GIT_DIFF } from './fixtures-diff.ts'
import type { DiffPart } from './protocol.ts'

test('the commit header gives sha, parents, author, date and subject', () => {
  assert.deepEqual(parseCommitHeader(GIT_DIFF.header.stdout), {
    sha: GIT_DIFF.sha,
    parents: [GIT_DIFF.base],
    author: 'Tester',
    date: '2026-11-30T10:00:00Z',
    subject: 'Change things'
  })
  assert.equal(parseCommitHeader('not a header'), null)
})

test('--raw --numstat -z gives each file its status, old path and counts; a binary file has none', () => {
  const entries = parseRawNumstat(GIT_DIFF.stats.stdout)
  assert.deepEqual(entries, [
    { path: 'blob.bin', oldPath: null, status: 'added', additions: null, deletions: null, binary: true },
    { path: 'keep.txt', oldPath: null, status: 'modified', additions: 2, deletions: 1, binary: false },
    { path: 'link-target', oldPath: null, status: 'type_changed', additions: 1, deletions: 1, binary: false },
    { path: 'moved.txt', oldPath: 'move-me.txt', status: 'renamed', additions: 1, deletions: 0, binary: false },
    { path: 'old.txt', oldPath: null, status: 'deleted', additions: 0, deletions: 1, binary: false },
    { path: 'with space.txt', oldPath: null, status: 'added', additions: 1, deletions: 0, binary: false }
  ])
  assert.deepEqual(totals(entries!), { additions: 5, deletions: 3 })
  assert.deepEqual(parseRawNumstat(''), [])
  assert.equal(parseRawNumstat('garbage\0'), null)
})

test('each file gets its own patch section; a type change gets both of its sections', () => {
  const files = attachPatches(parseRawNumstat(GIT_DIFF.stats.stdout)!, GIT_DIFF.patch.stdout)
  assert.ok(files)
  if (!files) return
  assert.equal(splitPatch(GIT_DIFF.patch.stdout).length, 7)
  for (const f of files) assert.ok(f.patch.startsWith('diff --git '), f.path)
  assert.ok(files[0].patch.includes('Binary files /dev/null and b/blob.bin differ'))
  assert.ok(files[1].patch.includes('+TWO\n') && files[1].patch.includes('+four\n'))
  assert.equal((files[2].patch.match(/^diff --git /gm) ?? []).length, 2)
  assert.ok(files[3].patch.includes('rename from move-me.txt\nrename to moved.txt\n'))
  assert.ok(files[4].patch.includes('-gone\n'))
  assert.ok(files[5].patch.includes('+new file\n'))
  assert.equal(files.map((f) => f.patch).join(''), GIT_DIFF.patch.stdout, 'nothing lost or repeated')
  // Sections that do not line up with the list are refused rather than shown under the wrong name.
  assert.equal(attachPatches(parseRawNumstat(GIT_DIFF.stats.stdout)!.slice(1), GIT_DIFF.patch.stdout), null)
})

test('the workspace diffs: the branch against its merge base, uncommitted changes and untracked files', () => {
  const branch = attachPatches(parseRawNumstat(GIT_DIFF.branchStats.stdout)!, GIT_DIFF.branchPatch.stdout)
  assert.deepEqual(branch?.map((f) => f.path), ['blob.bin', 'keep.txt', 'link-target', 'moved.txt', 'old.txt', 'with space.txt'])
  const work = attachPatches(parseRawNumstat(GIT_DIFF.workStats.stdout)!, GIT_DIFF.workPatch.stdout)
  assert.deepEqual(
    work?.map((f) => [f.path, f.status, f.additions, f.deletions]),
    [
      ['keep.txt', 'modified', 1, 0],
      ['moved.txt', 'modified', 1, 0]
    ]
  )
  assert.deepEqual(untrackedFiles(GIT_DIFF.untracked.stdout).map((f) => [f.path, f.status, f.patch]), [['notes.md', 'untracked', '']])
})

test('a commit the repo lacks: rev-parse --verify --quiet exits 1 and prints nothing', () => {
  assert.deepEqual(GIT_DIFF.missing, { code: 1, stdout: '' })
})

test('only hex commit ids are looked up, and nothing can be read as an option', () => {
  assert.ok(validCommitRef('3f2c9a1') && validCommitRef(GIT_DIFF.sha))
  for (const bad of ['--all', 'HEAD', 'abc', 'main', '3f2c9a1 x', 42]) assert.equal(validCommitRef(bad), false, String(bad))
  for (const args of [commitStatsArgs('abc1234'), commitPatchArgs('abc1234'), diffStatsArgs('abc1234', 'HEAD')]) {
    assert.equal(args[0], '--no-optional-locks', 'never refreshes the index')
    for (const flag of ['--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/']) assert.ok(args.includes(flag), flag)
  }
})

test('the main branch: origin/HEAD first, then origin and local main and master', () => {
  assert.deepEqual(mainBranchCandidates('refs/remotes/origin/trunk\n'), [
    'refs/remotes/origin/trunk',
    'refs/remotes/origin/main',
    'refs/remotes/origin/master',
    'refs/heads/main',
    'refs/heads/master'
  ])
  assert.deepEqual(mainBranchCandidates(null)[0], 'refs/remotes/origin/main')
  assert.deepEqual(mainBranchCandidates('--evil')[0], 'refs/remotes/origin/main')
})

function part(files: DiffPart['files']): DiffPart {
  return { kind: 'commit', title: 't', commit: null, base: null, baseRef: null, files, additions: 0, deletions: 0, omittedFiles: 0, warning: null }
}

test('the size limit cuts a patch at a whole line, drops the ones after it and says so', () => {
  const files = attachPatches(parseRawNumstat(GIT_DIFF.stats.stdout)!, GIT_DIFF.patch.stdout)!
  const whole = limitDiff([part(files)])
  assert.equal(whole.truncated, false)
  assert.equal(whole.note, null)
  assert.deepEqual(whole.parts[0].files, files)

  const room = files[0].patch.length + 40
  const cut = limitDiff([part(files)], { patchChars: room, files: 500 })
  assert.equal(cut.truncated, true)
  const [first, second, ...rest] = cut.parts[0].files
  assert.equal(first.truncated, false)
  assert.equal(second.truncated, true)
  assert.ok(second.patch.length <= 40 && second.patch.endsWith('\n') && files[1].patch.startsWith(second.patch))
  for (const f of rest) assert.deepEqual([f.patch, f.truncated], ['', true], f.path)
  assert.equal(cut.parts[0].files.length, files.length, 'every file is still listed with its counts')
  assert.ok(cut.note?.includes(`patches cut at ${room} characters (5 files`), cut.note ?? '')
})

test('files past the file limit are left out and counted, across parts', () => {
  const files = attachPatches(parseRawNumstat(GIT_DIFF.stats.stdout)!, GIT_DIFF.patch.stdout)!
  const cut = limitDiff([part(files), part(files)], { patchChars: 1_000_000, files: 8 })
  assert.deepEqual(cut.parts.map((p) => [p.files.length, p.omittedFiles]), [[6, 0], [2, 4]])
  assert.equal(cut.omittedFiles, 4)
  assert.equal(cut.note, 'The diff was cut: 4 more files past the first 8 not listed.')
})
