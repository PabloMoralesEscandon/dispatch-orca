# 0009. GitHub issue per task: linked through Dispatch, opened from a press, passed to the worktree

- **Status:** Accepted
- **Date:** 2026-11-17
- **Decides:** issue #6 (DO-06)

## Context

DO-06 asks for four things. The panel links and unlinks a task's GitHub issue. It shows the issue
on the board and opens it. "New task from issue" creates a task from an issue. And when DO-07
gives a task an Orca worktree, the worktree carries the issue. Checked on 2026-11-17 against
Dispatch master (the stack at 5d8f6e1, built into a temp directory) and Orca 1.4.256:

- **Dispatch issue links** (Dispatch#1, PR #9; Dispatch's ADR 0001):
  - The commands are `task add --issue <ref>`, `task edit <id> --issue <ref>` and
    `task edit <id> --clear-issue`.
  - `<ref>` is `#12`, `12`, `owner/repo#12` or an issue URL. A bare number resolves against the
    board repo's `origin`, which must be a GitHub remote.
  - Dispatch stores the canonical `owner/repo#12`. It never calls GitHub, so it does not check
    that the issue exists.
  - A bad value fails with `invalid_issue`. A bare number with no GitHub `origin` fails with
    `issue_unresolvable`. Pull request URLs count as bad values.
  - Linking the issue already linked, and clearing an absent link, succeed with `changed: false`.
    Linking another issue unlinks the old one first.
- **The `task_edit` result has no issue fields.** The envelope prints the edited task as the change
  left it, and that task's `issue` is `{repo, number, url}` or `null`.
- **Builds before issue links** refuse with `Unknown task edit option: --issue` (or
  `Unknown task option: --issue`) and change nothing, as the installed `~/.local/bin/dispatch`
  does.
- **"Create a task from a GitHub issue"** (Dispatch#5, `task add --from-issue`) is open and not
  implemented.
- **`shell.openExternal`** is a panel method. It needs a press, and Orca may ask the person before
  opening a host the plugin has not been allowed. It answers `{opened, reason}`, where `reason` is
  `cancelled` or `consent-unavailable`.
- **Orca worktree links:**
  - `orca worktree create --issue <N>` takes a number only and links issue N of the worktree's
    own repo. Orca stores it as a "legacy" link with no repo and no URL.
  - `orca reference find <issue URL>` does not find such a worktree. This was checked on this
    repo's worktrees, which were created with `--issue`: `do-06-issue-per-task` has
    `linkedIssue: 6`, and the search returned no matches.
  - `orca reference add <issue URL> --worktree …` on such a worktree turns its link into one with
    the URL, keeping `linkedIssue`. After that, `reference find` finds it, matching the URL
    without regard to case.
  - This was checked live on this worktree and then put back with
    `orca worktree set --issue 6`. Its link is a legacy link again.
  - `--reference <URL>` cannot be combined with `--issue` on `worktree create`.

## Decision

**Linking is a Dispatch command** (ADR 0003, ADR 0008):
- Two panel actions: `link-issue` runs `task edit <id> --issue <ref> --actor user`, and
  `unlink-issue` runs `task edit <id> --clear-issue --actor user`. `create` adds `--issue <ref>`
  when one was typed.
- The reference goes to Dispatch as typed, only trimmed. The panel does not parse or check it.
  Dispatch owns the accepted forms and resolving bare numbers against the board repo's `origin`.
  Its `invalid_issue` and `issue_unresolvable` are the error the panel shows.
- A result carries `issue`, the issue its task links after the change. The worker reads it from the
  envelope's task, so the panel can say `Linked DE-01 to acme/widgets#7.` without a second read.
  No-ops read as such ("already links …", "has no linked issue").
- A build without issue links answers `issue_unsupported`, whether it refuses as text or as a
  JSON `usage` document: "Update Dispatch to a build with issue links … Nothing was changed."

**In the panel:**
- **Inspector.** A "GitHub issue" section shows:
  - the badge (`#6` for the board's own repo, else `owner/repo#6`), with the full reference beside a
    short badge;
  - **Open issue**, which calls `shell.openExternal` from the press, and **Unlink**;
  - a field with **Link** (or **Replace** when one is linked) that also submits on Enter.
  The field is a form draft (`formDrafts`, key `<dir>\nissue:<id>`, persisted). A refusal stays under
  it with the field marked until the next edit, as the other forms do (ADR 0008). That is also what
  lets `orca plugin check` draw the error (`link-issue-error`).
- **New task** has an optional "GitHub issue" field, marked the same way when Dispatch refuses it
  (`new-task-issue-error`).
- **Board rows** keep the issue badge (ADR 0007) and add a small **Open** button beside it (tooltip
  "Open issue #N: <url>"). It is a `Button`, not an `IconButton`: in Orca 1.4.256 a press on the
  row's IconButton was refused as not a gesture, while the inspector's Button worked (#24).
- **Opening.** A cancel says nothing. Any other failure, such as Orca's window being hidden, shows
  next to the button that was pressed. The panel never opens anything on load.

**"New task from issue" is left out.** No control, and no "needs Dispatch #5" message. It would
need Dispatch to fetch the issue's title and body, which is what #5 adds. Until then the New task
form links an issue and the person types the title. Adding it later is one action
(`task add --from-issue <ref>`) and a button in the form.

**Worktrees (for DO-07)** are planned by `worktreeCreateArgs` in `src/worktree.ts`, a pure function:
- An issue in the repo's own GitHub repo (`RepoSummary.slug`, compared without regard to case) goes
  in as `--issue <N>`, so Orca shows it as the workspace's issue. The plan also returns the URL to
  attach afterwards with `referenceAddArgs` (`orca reference add <url> --worktree id:<id>`), so
  `orca reference find <url>` can locate the worktree.
- An issue in another repo, or in a repo whose remote Orca does not know, goes in as
  `--reference <URL>`. Orca would read `--issue N` as this repo's issue N.
- Ids and names that could be read as options are refused, and so are non-https URLs.

## Consequences

- Linking costs what any panel action costs: one mutation plus the board read (ADR 0008). The
  panel holds no rules about issue references, so it follows Dispatch if the accepted forms change.
- Dispatch does not check that an issue exists, so neither does the panel. A typo'd number links
  and opens a 404. `status` warns `duplicate_issue` for two tasks linking the same issue, and the
  board's warnings already show that.
- Issue actions need a Dispatch with issue links (Dispatch#1) and JSON mutation results
  (Dispatch#10). Both were merged into Dispatch master on 2026-11-17. With the installed build,
  every issue action answers `issue_unsupported` and changes nothing. Reading a board still works,
  and boards without links read as before.
- DO-07 must run the follow-up `reference add` after `worktree create` when the plan says so.
  Otherwise a worktree made with `--issue` cannot be found by URL. If a later Orca makes `--issue`
  store the URL itself, the follow-up becomes a harmless no-op ("Existing links are unchanged").
- Recorded output in `src/fixtures-issues.ts` pins Dispatch's shapes and messages. The stub
  `dispatch` replays it in the worker tests.
- **Revisit** when Dispatch#5 lands (add New task from issue), and when Orca's `--issue` takes a
  repo or URL.
