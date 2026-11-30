// Runs the read-only git commands of `task.diff` (BP-04) and assembles the answer; src/diff.ts
// builds the argv and reads the output. The worker has already read the task with `dispatch show`
// and passes what it needs: its recorded commits, its workspace, the board's repo. Nothing here
// changes task state, refs, the index or any file.
import { realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import {
  attachPatches,
  commitHeaderArgs,
  commitPatchArgs,
  commitStatsArgs,
  DIFF_FILE_LIMIT,
  DIFF_PATCH_LIMIT,
  diffPatchArgs,
  diffStatsArgs,
  gitArgs,
  limitDiff,
  mainBranchCandidates,
  parseCommitHeader,
  parseRawNumstat,
  shortRef,
  totals,
  untrackedArgs,
  untrackedFiles,
  validCommitRef,
  verifyCommitArgs,
  withoutPatches,
  type DiffBudget,
  type DiffEntry
} from './diff.ts'
import type { ActionError, DiffFile, DiffPart, TaskDiff } from './protocol.ts'
import { runProcess, type RunOutcome } from './run.ts'

export const GIT_DIFF_TIMEOUT_MS = 20_000

export type TaskDiffInput = {
  dir: string
  id: string
  /** The board's product repo (`board.repo_path`). */
  repoPath: string
  commitRefs: readonly string[]
  workspace: { path: string; branch: string; state: string } | null
  stamp: string | null
  signal?: AbortSignal
  /** For tests: a smaller limit. */
  budget?: DiffBudget
  /** For tests: the git binary. */
  git?: string
  /** For tests: a shorter git timeout. */
  timeoutMs?: number
}

export type TaskDiffResult = { ok: true; data: TaskDiff } | { ok: false; error: ActionError }

class GitFailure extends Error {
  constructor(readonly error: ActionError) {
    super(error.message)
  }
}

export async function readTaskDiff(input: TaskDiffInput): Promise<TaskDiffResult> {
  const { id } = input
  const refs = input.commitRefs
  const ws = input.workspace && input.workspace.state === 'active' && input.workspace.path ? input.workspace : null
  try {
    if (refs.length > 0) {
      const cwd = await gitRoot(input.repoPath, 'The board’s repo', input)
      const parts: DiffPart[] = []
      for (const ref of refs) parts.push(await commitPart(cwd, ref, id, input))
      return answer(input, 'commits', cwd, parts)
    }
    if (!ws)
      return fail(
        'no_commits',
        `${id} has no recorded commits and no active workspace, so it has no changes to show. Record a commit with dispatch commit add ${id} <sha>.`,
        id
      )
    const cwd = await gitRoot(ws.path, `${id}’s workspace`, input)
    return answer(input, 'workspace', cwd, await workspaceParts(cwd, ws.branch, input))
  } catch (e) {
    if (e instanceof GitFailure) return { ok: false, error: { ...e.error, taskId: id } }
    throw e
  }
}

function answer(input: TaskDiffInput, source: TaskDiff['source'], gitDir: string, parts: DiffPart[]): TaskDiffResult {
  const budget = input.budget ?? { patchChars: DIFF_PATCH_LIMIT, files: DIFF_FILE_LIMIT }
  const limited = limitDiff(parts, budget)
  return {
    ok: true,
    data: {
      dir: input.dir,
      id: input.id,
      source,
      gitDir,
      parts: limited.parts,
      truncated: limited.truncated,
      note: limited.note,
      limits: budget,
      stamp: input.stamp
    }
  }
}

function fail(code: string, message: string, taskId: string | null = null, command?: string, detail?: string): { ok: false; error: ActionError } {
  return { ok: false, error: { code, message, taskId, command, detail } }
}

async function git(cwd: string, args: string[], input: TaskDiffInput): Promise<RunOutcome> {
  return runProcess(input.git ?? 'git', args, { cwd, timeoutMs: input.timeoutMs ?? GIT_DIFF_TIMEOUT_MS, signal: input.signal })
}

function commandText(args: readonly string[]): string {
  return `git ${args.join(' ')}`
}

/** Throws `git_failed` with git's own words unless the command exited 0. */
async function gitOk(cwd: string, args: string[], input: TaskDiffInput, what: string): Promise<string> {
  const out = await git(cwd, args, input)
  if (out.kind === 'exit' && out.code === 0) return out.stdout
  throw new GitFailure(gitError(out, args, what, input.timeoutMs))
}

function gitError(out: RunOutcome, args: readonly string[], what: string, timeoutMs = GIT_DIFF_TIMEOUT_MS): ActionError {
  const command = commandText(args)
  switch (out.kind) {
    case 'spawn_error':
      return {
        code: 'git_failed',
        message: out.errno === 'ENOENT' ? 'git is not installed or not on the PATH Orca gives plugins.' : `Could not run git (${out.errno}).`,
        command,
        detail: out.message
      }
    case 'timeout':
      return { code: 'git_failed', message: `git took too long ${what} (over ${timeoutMs / 1000} s) or printed too much.`, command, detail: out.stderr.trim() || undefined }
    case 'cancelled':
      return { code: 'cancelled', message: 'The panel stopped waiting for the diff.', command }
    case 'exit':
      return { code: 'git_failed', message: `git failed ${what} (exit ${out.code}).`, command, detail: out.stderr.trim() || undefined }
  }
}

/**
 * `dir` as the top of a Git work tree. Refuses a missing directory, and a directory that is not
 * itself a repo's top (git would otherwise use a parent repo it happens to sit in).
 */
async function gitRoot(dir: string, label: string, input: TaskDiffInput): Promise<string> {
  if (!dir || !path.isAbsolute(dir)) throw new GitFailure({ code: 'not_git_repo', message: `${label} has no absolute path (${dir || 'none'}).` })
  try {
    if (!(await stat(dir)).isDirectory()) throw new Error('not a directory')
  } catch {
    throw new GitFailure({ code: 'not_git_repo', message: `${label} at ${dir} does not exist.` })
  }
  const args = gitArgs(['rev-parse', '--show-toplevel'])
  const out = await git(dir, args, input)
  if (out.kind === 'exit' && out.code !== 0 && /not a git repository/i.test(out.stderr))
    throw new GitFailure({ code: 'not_git_repo', message: `${label} at ${dir} is not a Git repo.`, command: commandText(args), detail: out.stderr.trim() })
  if (out.kind !== 'exit' || out.code !== 0) throw new GitFailure(gitError(out, args, `finding the repo at ${dir}`, input.timeoutMs))
  const top = out.stdout.trim()
  if ((await canonical(top)) !== (await canonical(dir)))
    throw new GitFailure({ code: 'not_git_repo', message: `${label} at ${dir} is not a Git repo (it is inside ${top}).`, command: commandText(args) })
  return dir
}

async function canonical(p: string): Promise<string> {
  try {
    return await realpath(p)
  } catch {
    return path.resolve(p)
  }
}

/** Files and patches of one diff: `statsArgs` (`--raw --numstat -z`) and `patchArgs` (`--patch`). */
async function diffFiles(cwd: string, statsArgs: string[], patchArgs: string[], input: TaskDiffInput, what: string) {
  const entries = parseRawNumstat(await gitOk(cwd, statsArgs, input, what))
  if (!entries) throw new GitFailure({ code: 'git_failed', message: `git printed a file list the plugin cannot read ${what}.`, command: commandText(statsArgs) })
  const sum = totals(entries)
  const budget = input.budget?.patchChars ?? DIFF_PATCH_LIMIT
  const out = await git(cwd, patchArgs, input)
  let patch: string
  let cut = false
  if (out.kind === 'exit' && out.code === 0) patch = out.stdout
  else if (out.kind === 'timeout' && out.stdout.length > budget) {
    // Too much output for the worker's buffer: what arrived is already more than the limit shows.
    patch = out.stdout.slice(0, out.stdout.lastIndexOf('\ndiff --git ') + 1)
    cut = true
  } else throw new GitFailure(gitError(out, patchArgs, what, input.timeoutMs))
  let files: DiffFile[] | null = cut ? null : attachPatches(entries, patch)
  let warning: string | null = null
  if (cut) {
    // The sections that arrived whole still line up with the first entries.
    files = withoutPatches(entries)
    const whole = attachPatches(entries.slice(0, countEntries(entries, patch)), patch)
    if (whole) whole.forEach((f, k) => (files![k] = f))
    files = files.map((f) => (f.patch === '' && f.status !== 'untracked' ? { ...f, truncated: true } : f))
  } else if (!files) {
    files = withoutPatches(entries)
    warning = 'The patch could not be split per file, so it is left out; the file list and counts are complete.'
  }
  return { files, ...sum, warning }
}

/** How many leading entries the whole sections of `patch` cover. */
function countEntries(entries: readonly DiffEntry[], patch: string): number {
  let sections = (patch.match(/(^|\n)diff --git /g) ?? []).length
  let n = 0
  for (const e of entries) {
    const need = e.status === 'type_changed' ? 2 : 1
    if (sections < need) break
    sections -= need
    n++
  }
  return n
}

async function commitPart(cwd: string, ref: string, id: string, input: TaskDiffInput): Promise<DiffPart> {
  if (!validCommitRef(ref)) throw new GitFailure({ code: 'commit_not_found', message: `${id} records ${JSON.stringify(ref)}, which is not a commit id.` })
  const verify = verifyCommitArgs(ref)
  const found = await git(cwd, verify, input)
  if (found.kind === 'exit' && found.code !== 0)
    throw new GitFailure({
      code: 'commit_not_found',
      message: `${id} records commit ${ref}, which is not in the repo at ${cwd}. Fetch it, or record the right commit.`,
      command: commandText(verify),
      detail: found.stderr.trim() || undefined
    })
  if (found.kind !== 'exit') throw new GitFailure(gitError(found, verify, `looking up ${ref}`, input.timeoutMs))
  const sha = found.stdout.trim()
  const header = parseCommitHeader(await gitOk(cwd, commitHeaderArgs(sha), input, `reading commit ${ref}`))
  if (!header) throw new GitFailure({ code: 'git_failed', message: `git printed a commit header the plugin cannot read for ${ref}.`, command: commandText(commitHeaderArgs(sha)) })
  const { files, additions, deletions, warning } = await diffFiles(cwd, commitStatsArgs(sha), commitPatchArgs(sha), input, `showing commit ${ref}`)
  return {
    kind: 'commit',
    title: header.subject,
    commit: { ...header, ref },
    base: null,
    baseRef: null,
    files,
    additions,
    deletions,
    omittedFiles: 0,
    warning
  }
}

/** The workspace branch against its merge base with the main branch, then the uncommitted changes. */
async function workspaceParts(cwd: string, branch: string, input: TaskDiffInput): Promise<DiffPart[]> {
  const head = (await gitOk(cwd, gitArgs(['rev-parse', '--verify', 'HEAD^{commit}']), input, 'reading the workspace’s HEAD')).trim()
  const originHead = await git(cwd, gitArgs(['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']), input)
  let mainRef: string | null = null
  for (const ref of mainBranchCandidates(originHead.kind === 'exit' && originHead.code === 0 ? originHead.stdout : null)) {
    const out = await git(cwd, gitArgs(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]), input)
    if (out.kind === 'exit' && out.code === 0) {
      mainRef = ref
      break
    }
    if (out.kind !== 'exit') throw new GitFailure(gitError(out, gitArgs(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]), 'looking for the main branch', input.timeoutMs))
  }
  if (!mainRef)
    throw new GitFailure({ code: 'git_failed', message: `Found no main branch to compare the workspace with (tried origin/HEAD, origin/main, origin/master, main, master).` })
  const mergeBase = (await gitOk(cwd, gitArgs(['merge-base', mainRef, 'HEAD']), input, `finding the merge base with ${shortRef(mainRef)}`)).trim()
  const label = branch || 'HEAD'
  const committed = await diffFiles(cwd, diffStatsArgs(mergeBase, 'HEAD'), diffPatchArgs(mergeBase, 'HEAD'), input, `comparing ${label} with ${shortRef(mainRef)}`)
  const working = await diffFiles(cwd, diffStatsArgs('HEAD'), diffPatchArgs('HEAD'), input, 'reading the uncommitted changes')
  const untracked = untrackedFiles(await gitOk(cwd, untrackedArgs(), input, 'listing untracked files'))
  return [
    {
      kind: 'branch',
      title: `${label} against ${shortRef(mainRef)} (merge base ${mergeBase.slice(0, 7)})`,
      commit: null,
      base: mergeBase,
      baseRef: shortRef(mainRef),
      files: committed.files,
      additions: committed.additions,
      deletions: committed.deletions,
      omittedFiles: 0,
      warning: committed.warning
    },
    {
      kind: 'uncommitted',
      title: 'Uncommitted changes',
      commit: null,
      base: head,
      baseRef: null,
      files: [...working.files, ...untracked],
      additions: working.additions,
      deletions: working.deletions,
      omittedFiles: 0,
      warning: working.warning
    }
  ]
}
