// Output recorded on 2026-11-30 from git 2.50.1 with the argv src/diff.ts builds, on a scratch repo:
// main has keep.txt, old.txt, move-me.txt and link-target; branch `task` has one commit ("Change
// things") that edits keep.txt, deletes old.txt, renames move-me.txt to moved.txt with an edit, adds
// "with space.txt" and the binary blob.bin, and turns link-target into a symlink (a type change).
// The worktree, on `task`, then has keep.txt edited again and staged, moved.txt edited, and an
// untracked notes.md. `missing` is rev-parse on a commit the repo lacks. Tests use these; Orca never
// loads this file.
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
