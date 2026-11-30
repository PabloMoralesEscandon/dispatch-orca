// A task's changes, read-only (BP-04): the git argv `task.diff` runs and how their output becomes
// files with counts and patches, cut to a size limit. The worker runs the commands
// (src/worker.ts); this file only builds them and reads what they print. Pure: no Node imports.
//
// Every command is read-only: `git --no-optional-locks` keeps `git diff` and `git ls-files` from
// refreshing the index, so reading a worktree never writes to it. Output options are pinned
// (`--no-color --no-ext-diff --no-textconv`, `a/` and `b/` prefixes) so the person's git config
// cannot change what is parsed. Checked on git 2.50.1 (src/fixtures-diff.ts):
// - `--raw --numstat -z` prints every raw entry (`:<modes> <shas> <status>\0<path>\0`, two paths
//   for a rename or copy) and then every numstat entry (`<add>\t<del>\t<path>\0`, or
//   `<add>\t<del>\t\0<old>\0<new>\0`), in the same order; `-\t-` is a binary file.
// - `--patch` prints one `diff --git` section per raw entry, in that order, except that a type
//   change (`T`, such as a file becoming a symlink) prints two: the old file deleted, the new added.
import type { DiffFile, DiffFileStatus, DiffPart } from './protocol.ts'

/** Characters of patch text one answer carries at most, over all its files. */
export const DIFF_PATCH_LIMIT = 256 * 1024
/** Files one answer lists at most, over all its parts; the rest are counted in `omittedFiles`. */
export const DIFF_FILE_LIMIT = 500

/** `git --no-optional-locks <args>`: never takes the index lock to refresh it. */
export function gitArgs(args: readonly string[]): string[] {
  return ['--no-optional-locks', ...args]
}

const DIFF_OPTS = ['--no-color', '--no-ext-diff', '--no-textconv', '--find-renames', '--src-prefix=a/', '--dst-prefix=b/']

/** A recorded commit ref Dispatch printed: hex, 4 to 64 characters (a short or full sha). */
export function validCommitRef(ref: unknown): ref is string {
  return typeof ref === 'string' && /^[0-9a-fA-F]{4,64}$/.test(ref)
}

/** `rev-parse --verify --quiet <ref>^{commit}`: the full sha, or exit 1 when the repo has no such commit. */
export function verifyCommitArgs(ref: string): string[] {
  return gitArgs(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])
}

/** One line per field, NUL-separated: sha, parents, author, author date (ISO 8601), subject. */
export function commitHeaderArgs(sha: string): string[] {
  return gitArgs(['show', '-s', '--no-color', '--format=%H%x00%P%x00%an%x00%aI%x00%s', sha])
}

/** A commit's files and counts, against its first parent for a merge. */
export function commitStatsArgs(sha: string): string[] {
  return gitArgs(['show', '--format=', '--raw', '--numstat', '-z', ...DIFF_OPTS, '--diff-merges=first-parent', sha])
}

/** A commit's patch, in the same file order as `commitStatsArgs`. */
export function commitPatchArgs(sha: string): string[] {
  return gitArgs(['show', '--format=', '--patch', ...DIFF_OPTS, '--diff-merges=first-parent', sha])
}

/** `diff <from> [<to>]`: the files and counts; no `to` compares with the working tree (staged and not). */
export function diffStatsArgs(from: string, to?: string): string[] {
  return gitArgs(['diff', '--raw', '--numstat', '-z', ...DIFF_OPTS, from, ...(to ? [to] : []), '--'])
}

export function diffPatchArgs(from: string, to?: string): string[] {
  return gitArgs(['diff', '--patch', ...DIFF_OPTS, from, ...(to ? [to] : []), '--'])
}

/** Files git does not track and does not ignore, NUL-separated. */
export function untrackedArgs(): string[] {
  return gitArgs(['ls-files', '--others', '--exclude-standard', '-z'])
}

/**
 * Where the main branch may be, in the order tried: what `origin/HEAD` names (`symbolic-ref`
 * output, when there is one), then origin's main and master, then the local ones. The remote ones
 * come first: a worktree branches from them, and a local main can be behind.
 */
export function mainBranchCandidates(originHead: string | null): string[] {
  const head = originHead?.trim() ?? ''
  const list = /^refs\/remotes\/\S+$/.test(head) ? [head] : []
  for (const r of ['refs/remotes/origin/main', 'refs/remotes/origin/master', 'refs/heads/main', 'refs/heads/master']) if (!list.includes(r)) list.push(r)
  return list
}

/** `refs/remotes/origin/main` -> `origin/main`, `refs/heads/main` -> `main`. */
export function shortRef(ref: string): string {
  return ref.replace(/^refs\/(remotes|heads)\//, '')
}

export type CommitHeader = { sha: string; parents: string[]; author: string; date: string | null; subject: string }

export function parseCommitHeader(stdout: string): CommitHeader | null {
  const [sha, parents, author, date, ...rest] = stdout.replace(/\n$/, '').split('\0')
  if (!sha || !/^[0-9a-f]{40,64}$/.test(sha) || author === undefined) return null
  return { sha, parents: parents ? parents.split(' ').filter(Boolean) : [], author, date: date || null, subject: rest.join('\0') }
}

/** One changed file as `--raw --numstat -z` lists it, before its patch is attached. */
export type DiffEntry = {
  path: string
  oldPath: string | null
  status: DiffFileStatus
  /** Null for a binary file, or when numstat did not list it. */
  additions: number | null
  deletions: number | null
  binary: boolean
}

const STATUS: Record<string, DiffFileStatus> = {
  A: 'added',
  M: 'modified',
  D: 'deleted',
  R: 'renamed',
  C: 'copied',
  T: 'type_changed',
  U: 'unmerged'
}

/** Reads `--raw --numstat -z` output. Null when it is not that shape. */
export function parseRawNumstat(stdout: string): DiffEntry[] | null {
  const tokens = stdout.split('\0')
  if (tokens[tokens.length - 1] === '') tokens.pop()
  const entries: DiffEntry[] = []
  const counts: { additions: number | null; deletions: number | null; binary: boolean }[] = []
  let i = 0
  while (i < tokens.length) {
    const t = tokens[i++]
    if (t.startsWith(':')) {
      const letter = t.trim().split(' ').pop()?.charAt(0) ?? ''
      const two = letter === 'R' || letter === 'C'
      const first = tokens[i++]
      const second = two ? tokens[i++] : undefined
      if (first === undefined || (two && second === undefined)) return null
      entries.push({
        path: two ? (second as string) : first,
        oldPath: two ? first : null,
        status: STATUS[letter] ?? 'unknown',
        additions: null,
        deletions: null,
        binary: false
      })
      continue
    }
    const m = /^(-|\d+)\t(-|\d+)\t(.*)$/s.exec(t)
    if (!m) return null
    // A rename or copy leaves the path empty and gives both paths as the next two tokens.
    if (m[3] === '') i += 2
    const binary = m[1] === '-' && m[2] === '-'
    counts.push({ additions: binary ? null : Number(m[1]), deletions: binary ? null : Number(m[2]), binary })
  }
  if (counts.length > 0 && counts.length !== entries.length) return null
  counts.forEach((c, k) => Object.assign(entries[k], c))
  return entries
}

/** A patch split into its `diff --git` sections, each with its trailing newline. */
export function splitPatch(patch: string): string[] {
  if (patch === '') return []
  const starts: number[] = []
  if (patch.startsWith('diff --git ')) starts.push(0)
  for (let at = patch.indexOf('\ndiff --git '); at !== -1; at = patch.indexOf('\ndiff --git ', at + 1)) starts.push(at + 1)
  return starts.map((s, k) => patch.slice(s, starts[k + 1] ?? patch.length))
}

/**
 * Attaches each section of `patch` to its entry, in order (a type change takes two). Answers null
 * when the sections do not line up with the entries, so the caller can say the patch was left out
 * rather than show one file's patch under another's name.
 */
export function attachPatches(entries: readonly DiffEntry[], patch: string): DiffFile[] | null {
  const sections = splitPatch(patch)
  const want = entries.reduce((n, e) => n + (e.status === 'type_changed' ? 2 : 1), 0)
  if (sections.length !== want) return null
  let k = 0
  return entries.map((e) => {
    const take = e.status === 'type_changed' ? 2 : 1
    const text = sections.slice(k, k + take).join('')
    k += take
    return { ...e, patch: text, truncated: false }
  })
}

/** The entries with no patch: for untracked files, or when the patch did not line up. */
export function withoutPatches(entries: readonly DiffEntry[]): DiffFile[] {
  return entries.map((e) => ({ ...e, patch: '', truncated: false }))
}

/** `ls-files --others -z` output as untracked files: no counts, no patch. */
export function untrackedFiles(stdout: string): DiffFile[] {
  return stdout
    .split('\0')
    .filter(Boolean)
    .map((p) => ({ path: p, oldPath: null, status: 'untracked' as const, additions: null, deletions: null, binary: false, patch: '', truncated: false }))
}

export type DiffBudget = { patchChars: number; files: number }

export type Limited = {
  parts: DiffPart[]
  truncated: boolean
  /** Files left out of the answer altogether (past `files`). */
  omittedFiles: number
  /** What was cut, in a sentence; null when nothing was. */
  note: string | null
}

/**
 * Cuts the parts to the budget, in order: a patch that does not fit is cut at its last whole line
 * that does, every patch after it is dropped, and files past the file limit are left out (each
 * part's `omittedFiles` counts them). Counts are never cut: a part's totals stay those of all its
 * files. Files whose patch was cut or dropped are marked `truncated`.
 */
export function limitDiff(parts: readonly DiffPart[], budget: DiffBudget = { patchChars: DIFF_PATCH_LIMIT, files: DIFF_FILE_LIMIT }): Limited {
  let chars = budget.patchChars
  let files = budget.files
  let cutPatches = 0
  let omitted = 0
  const out = parts.map((part) => {
    const kept: DiffFile[] = []
    let partOmitted = part.omittedFiles
    for (const f of part.files) {
      if (files <= 0) {
        partOmitted++
        omitted++
        continue
      }
      files--
      if (f.patch.length <= chars) {
        chars -= f.patch.length
        kept.push(f)
        continue
      }
      const cut = chars > 0 ? f.patch.lastIndexOf('\n', chars - 1) : -1
      const patch = cut >= 0 ? f.patch.slice(0, cut + 1) : ''
      chars = 0
      cutPatches++
      kept.push({ ...f, patch, truncated: true })
    }
    return { ...part, files: kept, omittedFiles: partOmitted }
  })
  const bits: string[] = []
  if (cutPatches > 0) bits.push(`patches cut at ${budget.patchChars.toLocaleString('en-US')} characters (${cutPatches} ${cutPatches === 1 ? 'file' : 'files'} shown in part or without a patch)`)
  if (omitted > 0) bits.push(`${omitted} more ${omitted === 1 ? 'file' : 'files'} past the first ${budget.files} not listed`)
  const note = bits.length > 0 ? `The diff was cut: ${bits.join('; ')}.` : null
  return { parts: out, truncated: note !== null, omittedFiles: omitted, note }
}

/** Sums the counts of a part's files (binary and untracked files count nothing). */
export function totals(files: readonly DiffEntry[]): { additions: number; deletions: number } {
  let additions = 0
  let deletions = 0
  for (const f of files) {
    additions += f.additions ?? 0
    deletions += f.deletions ?? 0
  }
  return { additions, deletions }
}

/** How the panel colours a stretch of patch lines (BP-05). */
export type PatchLineKind = 'meta' | 'hunk' | 'context' | 'added' | 'removed'

/** Consecutive patch lines of one kind, drawn as one monospace block. */
export type PatchRun = { kind: PatchLineKind; text: string; lines: number }

/** What the panel may still draw in one render: patch characters and runs (each a few nodes). */
export type RenderBudget = { chars: number; runs: number }

export type PatchView = {
  runs: PatchRun[]
  /** Lines drawn, and the lines the patch has; fewer drawn when the budget ran out. */
  shown: number
  total: number
}

/**
 * Splits a file's patch into runs of one kind, spending `budget` (it is changed in place, so the
 * caller can share it across files): headers (`diff --git` to the first `@@`) and `\ No newline`
 * notes are `meta`, `@@` lines `hunk`, then `+`, `-` and the rest. Stops at a whole line once the
 * budget is spent.
 */
export function patchRuns(patch: string, budget: RenderBudget): PatchView {
  const lines = patch === '' ? [] : patch.split('\n')
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  const runs: PatchRun[] = []
  let header = false
  let shown = 0
  for (const line of lines) {
    let kind: PatchLineKind
    if (line.startsWith('diff --git ')) {
      header = true
      kind = 'meta'
    } else if (line.startsWith('@@')) {
      header = false
      kind = 'hunk'
    } else if (header || line.startsWith('\\')) kind = 'meta'
    else if (line.startsWith('+')) kind = 'added'
    else if (line.startsWith('-')) kind = 'removed'
    else kind = 'context'
    const last = runs[runs.length - 1]
    const extends_ = last !== undefined && last.kind === kind
    if (budget.chars < line.length + 1 || (!extends_ && budget.runs < 1)) break
    budget.chars -= line.length + 1
    if (extends_) {
      last.text += `\n${line}`
      last.lines++
    } else {
      budget.runs--
      runs.push({ kind, text: line, lines: 1 })
    }
    shown++
  }
  return { runs, shown, total: lines.length }
}
