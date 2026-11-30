// Output recorded on 2026-11-30 from git 2.50.1 with the argv src/diff.ts builds, on a scratch repo:
// main has keep.txt, old.txt, move-me.txt and link-target; branch `task` has one commit ("Change
// things") that edits keep.txt, deletes old.txt, renames move-me.txt to moved.txt with an edit, adds
// "with space.txt" and the binary blob.bin, and turns link-target into a symlink (a type change).
// The worktree, on `task`, then has keep.txt edited again and staged, moved.txt edited, and an
// untracked notes.md. `missing` is rev-parse on a commit the repo lacks. Tests use these; Orca never
// loads this file. `recordedTaskDiff` turns them into `task.diff` answers for the panel (BP-05).
import { attachPatches, limitDiff, parseCommitHeader, parseRawNumstat, totals, untrackedFiles } from './diff.ts'
import type { ActionError, DiffFile, DiffPart, TaskDiff } from './protocol.ts'

export type GitRun = { code: number; stdout: string }

export const GIT_DIFF: { sha: string; base: string } & Record<'header' | 'stats' | 'patch' | 'branchStats' | 'branchPatch' | 'workStats' | 'workPatch' | 'untracked' | 'missing', GitRun> = {
  "sha": "3d1a587b39811ec391933f5f6482ec3a655814f2",
  "base": "75e50e71fb7744c6ec5dad61cb7c66057c04660e",
  "header": {
    "code": 0,
    "stdout": "3d1a587b39811ec391933f5f6482ec3a655814f2\u000075e50e71fb7744c6ec5dad61cb7c66057c04660e\u0000Tester\u00002026-11-30T10:00:00Z\u0000Change things\n"
  },
  "stats": {
    "code": 0,
    "stdout": ":000000 100644 0000000 6772730 A\u0000blob.bin\u0000:100644 100644 4cb29ea 6addb9b M\u0000keep.txt\u0000:100644 120000 c1b0730 1764325 T\u0000link-target\u0000:100644 100644 47d03ac 2209255 R080\u0000move-me.txt\u0000moved.txt\u0000:100644 000000 286c5f5 0000000 D\u0000old.txt\u0000:000000 100644 0000000 fa49b07 A\u0000with space.txt\u0000-\t-\tblob.bin\u00002\t1\tkeep.txt\u00001\t1\tlink-target\u00001\t0\t\u0000move-me.txt\u0000moved.txt\u00000\t1\told.txt\u00001\t0\twith space.txt\u0000"
  },
  "patch": {
    "code": 0,
    "stdout": "diff --git a/blob.bin b/blob.bin\nnew file mode 100644\nindex 0000000..6772730\nBinary files /dev/null and b/blob.bin differ\ndiff --git a/keep.txt b/keep.txt\nindex 4cb29ea..6addb9b 100644\n--- a/keep.txt\n+++ b/keep.txt\n@@ -1,3 +1,4 @@\n one\n-two\n+TWO\n three\n+four\ndiff --git a/link-target b/link-target\ndeleted file mode 100644\nindex c1b0730..0000000\n--- a/link-target\n+++ /dev/null\n@@ -1 +0,0 @@\n-x\n\\ No newline at end of file\ndiff --git a/link-target b/link-target\nnew file mode 120000\nindex 0000000..1764325\n--- /dev/null\n+++ b/link-target\n@@ -0,0 +1 @@\n+keep.txt\n\\ No newline at end of file\ndiff --git a/move-me.txt b/moved.txt\nsimilarity index 80%\nrename from move-me.txt\nrename to moved.txt\nindex 47d03ac..2209255 100644\n--- a/move-me.txt\n+++ b/moved.txt\n@@ -2,3 +2,4 @@ line a\n line b\n line c\n line d\n+line e\ndiff --git a/old.txt b/old.txt\ndeleted file mode 100644\nindex 286c5f5..0000000\n--- a/old.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-gone\ndiff --git a/with space.txt b/with space.txt\nnew file mode 100644\nindex 0000000..fa49b07\n--- /dev/null\n+++ b/with space.txt\t\n@@ -0,0 +1 @@\n+new file\n"
  },
  "branchStats": {
    "code": 0,
    "stdout": ":000000 100644 0000000 6772730 A\u0000blob.bin\u0000:100644 100644 4cb29ea 6addb9b M\u0000keep.txt\u0000:100644 120000 c1b0730 1764325 T\u0000link-target\u0000:100644 100644 47d03ac 2209255 R080\u0000move-me.txt\u0000moved.txt\u0000:100644 000000 286c5f5 0000000 D\u0000old.txt\u0000:000000 100644 0000000 fa49b07 A\u0000with space.txt\u0000-\t-\tblob.bin\u00002\t1\tkeep.txt\u00001\t1\tlink-target\u00001\t0\t\u0000move-me.txt\u0000moved.txt\u00000\t1\told.txt\u00001\t0\twith space.txt\u0000"
  },
  "branchPatch": {
    "code": 0,
    "stdout": "diff --git a/blob.bin b/blob.bin\nnew file mode 100644\nindex 0000000..6772730\nBinary files /dev/null and b/blob.bin differ\ndiff --git a/keep.txt b/keep.txt\nindex 4cb29ea..6addb9b 100644\n--- a/keep.txt\n+++ b/keep.txt\n@@ -1,3 +1,4 @@\n one\n-two\n+TWO\n three\n+four\ndiff --git a/link-target b/link-target\ndeleted file mode 100644\nindex c1b0730..0000000\n--- a/link-target\n+++ /dev/null\n@@ -1 +0,0 @@\n-x\n\\ No newline at end of file\ndiff --git a/link-target b/link-target\nnew file mode 120000\nindex 0000000..1764325\n--- /dev/null\n+++ b/link-target\n@@ -0,0 +1 @@\n+keep.txt\n\\ No newline at end of file\ndiff --git a/move-me.txt b/moved.txt\nsimilarity index 80%\nrename from move-me.txt\nrename to moved.txt\nindex 47d03ac..2209255 100644\n--- a/move-me.txt\n+++ b/moved.txt\n@@ -2,3 +2,4 @@ line a\n line b\n line c\n line d\n+line e\ndiff --git a/old.txt b/old.txt\ndeleted file mode 100644\nindex 286c5f5..0000000\n--- a/old.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-gone\ndiff --git a/with space.txt b/with space.txt\nnew file mode 100644\nindex 0000000..fa49b07\n--- /dev/null\n+++ b/with space.txt\t\n@@ -0,0 +1 @@\n+new file\n"
  },
  "workStats": {
    "code": 0,
    "stdout": ":100644 100644 6addb9b 02b5054 M\u0000keep.txt\u0000:100644 100644 2209255 0000000 M\u0000moved.txt\u00001\t0\tkeep.txt\u00001\t0\tmoved.txt\u0000"
  },
  "workPatch": {
    "code": 0,
    "stdout": "diff --git a/keep.txt b/keep.txt\nindex 6addb9b..02b5054 100644\n--- a/keep.txt\n+++ b/keep.txt\n@@ -2,3 +2,4 @@ one\n TWO\n three\n four\n+five\ndiff --git a/moved.txt b/moved.txt\nindex 2209255..f9988cc 100644\n--- a/moved.txt\n+++ b/moved.txt\n@@ -3,3 +3,4 @@ line b\n line c\n line d\n line e\n+line f\n"
  },
  "untracked": {
    "code": 0,
    "stdout": "notes.md\u0000"
  },
  "missing": {
    "code": 1,
    "stdout": ""
  }
}

function filesOf(stats: GitRun, patch: GitRun): DiffFile[] {
  return attachPatches(parseRawNumstat(stats.stdout) ?? [], patch.stdout) ?? []
}

function partOf(kind: DiffPart['kind'], title: string, files: DiffFile[], more: Partial<DiffPart> = {}): DiffPart {
  return { kind, title, commit: null, base: null, baseRef: null, files, ...totals(files), omittedFiles: 0, warning: null, ...more }
}

/** The recorded commit as `git show` gave it: one commit part. */
function commitPart(): DiffPart {
  const header = parseCommitHeader(GIT_DIFF.header.stdout)!
  return partOf('commit', header.subject, filesOf(GIT_DIFF.stats, GIT_DIFF.patch), { commit: { ...header, ref: header.sha.slice(0, 7) } })
}

/** `count` files of `lines` removed and `lines` added each: more than the worker's limits carry. */
function bigFiles(count: number, lines: number): DiffFile[] {
  return Array.from({ length: count }, (_, n) => {
    const name = `src/generated/file-${String(n).padStart(3, '0')}.ts`
    const body = [
      `diff --git a/${name} b/${name}`,
      'index 1111111..2222222 100644',
      `--- a/${name}`,
      `+++ b/${name}`,
      `@@ -1,${lines} +1,${lines} @@`,
      ...Array.from({ length: lines }, (_, k) => `-export const value${k} = ${k} // the old line ${k} of ${name}`),
      ...Array.from({ length: lines }, (_, k) => `+export const value${k} = ${k * 2} // the new line ${k} of ${name}`)
    ]
    return { path: name, oldPath: null, status: 'modified' as const, additions: lines, deletions: lines, binary: false, patch: `${body.join('\n')}\n`, truncated: false }
  })
}

const BASE = { dir: '/Users/me/orca/dispatch-board', id: 'DE-02', limits: { patchChars: 256 * 1024, files: 500 }, stamp: 'stamp-1' }

/**
 * `task.diff` answers for DE-02 built from the recorded git output, cut by the worker's own
 * `limitDiff`: `small` (the recorded commit), `workspace` (branch, uncommitted, untracked),
 * `large` (past both limits) and `empty` (a workspace with nothing changed yet).
 */
export function recordedTaskDiff(name: 'small' | 'workspace' | 'large' | 'empty', dir = BASE.dir): TaskDiff {
  const gitDir = name === 'small' ? '/Users/me/orca/dispatch-orca' : '/Users/me/orca/workspaces/dispatch-orca/claude-DE-02'
  const base = GIT_DIFF.base
  let parts: DiffPart[]
  if (name === 'small') parts = [commitPart()]
  else if (name === 'empty')
    parts = [
      partOf('branch', `task against origin/main (merge base ${base.slice(0, 7)})`, [], { base, baseRef: 'origin/main' }),
      partOf('uncommitted', 'Uncommitted changes', [], { base: GIT_DIFF.sha })
    ]
  else if (name === 'workspace')
    parts = [
      partOf('branch', `task against origin/main (merge base ${base.slice(0, 7)})`, filesOf(GIT_DIFF.branchStats, GIT_DIFF.branchPatch), { base, baseRef: 'origin/main' }),
      partOf('uncommitted', 'Uncommitted changes', [...filesOf(GIT_DIFF.workStats, GIT_DIFF.workPatch), ...untrackedFiles(GIT_DIFF.untracked.stdout)], { base: GIT_DIFF.sha })
    ]
  else parts = [partOf('commit', 'Generate the tables', bigFiles(520, 150), { commit: { ...parseCommitHeader(GIT_DIFF.header.stdout)!, subject: 'Generate the tables', ref: GIT_DIFF.sha } })]
  const limited = limitDiff(parts)
  return { ...BASE, dir, source: name === 'small' || name === 'large' ? 'commits' : 'workspace', gitDir, parts: limited.parts, truncated: limited.truncated, note: limited.note }
}

/** `task.diff` errors as the worker words them (src/task-diff.ts). */
export const DIFF_ERRORS: Record<'no_commits' | 'commit_not_found' | 'git_failed', ActionError> = {
  no_commits: {
    code: 'no_commits',
    message: 'DE-02 has no recorded commits and no active workspace, so it has no changes to show. Record a commit with dispatch commit add DE-02 <sha>.',
    taskId: 'DE-02'
  },
  commit_not_found: {
    code: 'commit_not_found',
    message: 'DE-02 records commit 0123abcd, which is not in the repo at /Users/me/orca/dispatch-orca. Fetch it, or record the right commit.',
    command: 'git --no-optional-locks rev-parse --verify --quiet 0123abcd^{commit}'
  },
  git_failed: {
    code: 'git_failed',
    message: 'git failed showing commit 3d1a587 (exit 128).',
    command: 'git --no-optional-locks show --format= --patch --no-color 3d1a587b39811ec391933f5f6482ec3a655814f2',
    detail: 'fatal: unable to read 6772730: object file is empty'
  }
}
