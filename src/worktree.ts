// The orca CLI argv that gives a task its worktree with its GitHub issue linked (ADR 0009). DO-07
// runs these through `runOrca` (which appends --json); DO-06 only builds and tests them. Pure: no
// Node imports.
//
// Checked on Orca 1.4.256:
// - `worktree create --issue <N>` takes a number only and links issue N of the worktree's own
//   repo. Orca stores it as a "legacy" link with no URL, so `orca reference find <issue URL>` does
//   not find the worktree.
// - `orca reference add <issue URL> --worktree …` on such a worktree turns that link into one with
//   the URL (the number stays), and from then on `reference find <URL>` finds it.
// - `--reference <URL>` cannot be combined with `--issue` on `worktree create`.
import type { IssueLink } from './protocol.ts'

export type WorktreeForTask = {
  /** Orca repo id (`orca repo list`). */
  repoId: string
  /** The worktree's name, such as `claude-DE-01`. */
  name: string
  /** The task's linked issue, or null. */
  issue: IssueLink | null
  /** `owner/repo` of the Orca repo's remote (`RepoSummary.slug`), or null when Orca knows none. */
  repoSlug: string | null
}

export type WorktreePlan =
  | {
      ok: true
      /** `orca worktree create …`, without --json. */
      create: string[]
      /**
       * The issue URL to attach once the worktree exists (`referenceAddArgs`), or null. Set when
       * `create` linked the issue by number, so `orca reference find <url>` can locate it too.
       */
      attach: string | null
    }
  | { ok: false; message: string }

/** No leading `-`, so an id or a name can never be read as an option. */
const SAFE = /^[^-\s][^\s]*$/

/**
 * The `orca worktree create` argv for a task's worktree. An issue in the repo's own GitHub repo
 * goes in as `--issue <N>`, so Orca shows it as the workspace's issue, and its URL is attached
 * afterwards. An issue in another repo (or a repo whose remote Orca does not know) cannot be named
 * by number, which Orca would read as this repo's issue: it goes in as `--reference <URL>`.
 */
export function worktreeCreateArgs(task: WorktreeForTask): WorktreePlan {
  if (!SAFE.test(task.repoId)) return { ok: false, message: `Not a valid Orca repo id: ${task.repoId}` }
  if (!SAFE.test(task.name)) return { ok: false, message: `Not a valid worktree name: ${task.name}` }
  const create = ['worktree', 'create', '--repo', `id:${task.repoId}`, '--name', task.name, '--no-parent']
  const issue = task.issue
  if (!issue) return { ok: true, create, attach: null }
  if (!Number.isInteger(issue.number) || issue.number <= 0) return { ok: false, message: `Not an issue number: ${issue.number}` }
  if (!/^https:\/\/\S+$/.test(issue.url)) return { ok: false, message: `Not an issue URL: ${issue.url}` }
  const sameRepo = task.repoSlug !== null && task.repoSlug.toLowerCase() === issue.repo.toLowerCase()
  return sameRepo
    ? { ok: true, create: [...create, '--issue', String(issue.number)], attach: issue.url }
    : { ok: true, create: [...create, '--reference', issue.url], attach: null }
}

/** `orca reference add <url> --worktree id:<worktree id>`, without --json. */
export function referenceAddArgs(url: string, worktreeId: string): string[] {
  return ['reference', 'add', url, '--worktree', `id:${worktreeId}`]
}
