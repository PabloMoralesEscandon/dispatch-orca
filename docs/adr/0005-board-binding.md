# 0005. Bind repos to boards in a setting; find the focused repo through the orca CLI

- **Status:** Accepted
- **Date:** 2026-11-16
- **Decides:** issue #3 (DO-03)

## Context

The panel has to show the Dispatch board of the focused workspace's repo, and offer
"Create board" (`dispatch init <repo-path>`) when there is none. Checked on Orca 1.4.256:

- **The focused workspace says little.** `workspace.changed` and `workspace.readContext` carry only
  `{ branch, displayName, terminals: [{ id, title }] }`, with no path, repo id or worktree id. The real
  payload was probed from the worker and has no undocumented extra fields, unlike `agent.status.changed`.
- **Names repeat across repos.** On this Mac four repos have a main worktree named `master` on
  `master`, and four more are named `main`. Name and branch alone cannot always pick the repo.
- **Terminal ids are a key.** The context's terminal ids (`term_…`) are the `handle`s that
  `orca terminal list --json` prints, and each row there carries `worktreeId` (`<repoId>::<path>`).
- **The CLI knows repos.** `orca worktree list --json` gives `repoId`, `path`, `branch`
  (`refs/heads/…`) and `displayName`. `orca repo list --json` gives each repo's main `path` and
  `gitRemoteIdentity.canonicalKey` (`github.com/owner/repo`).
- **Dispatch's layout puts the board above the repo.** `dispatch init <repo>` writes `dispatch.json`,
  `dispatch.log`, `AGENTS.md` and `CLAUDE.md` into its cwd, the workflow directory, which Dispatch
  recommends be the repo's parent. `init` does not take `--json` yet (PabloMoralesEscandon/Dispatch#3).
- **Settings hold scalars only.** `contributes.settings` types are string, number, integer and boolean.

## Decision

**Finding the repo** (worker, `src/resolve.ts`):
1. Match `displayName` and branch (without `refs/heads/`) against `orca worktree list`. A unique
   match decides, with one CLI call.
2. Otherwise, when the workspace has terminals, look its terminal ids up in `orca terminal list`.
   The owning row's `worktreeId` gives the repo.
3. Otherwise answer `no-repo` and list the candidates. The panel asks the person to open a
   terminal in the workspace. It never guesses, for example by most recent activity.
4. The repo's main `path` and `owner/repo` come from `orca repo list`, cached for 30 s.

The panel subscribes to `workspace.changed` itself and sends the context with each
`board.current` request. A change that only touches terminals re-asks only while the repo is unknown.

**Binding** (`boards` setting, `src/bindings.ts`):
- It is a multi-line string with one `<repo> = <workflow directory>` per line. `#` starts a comment.
  The directory is absolute or starts with `~`.
- `<repo>` is the Orca repo id (exact match), `owner/repo` or `host/owner/repo` (case-insensitive).
  Bad lines are shown in the panel, not dropped silently.
- With no binding, a `dispatch.json` in the repo's parent counts as the board ("Found"). This holds
  only when `dispatch status` reports that board's `repo_path` as this repo.
- Create board:
  - suggests the parent directory when it is named like the repo (`work/repo` → `work`), else
    `<parent>/<repo>-board`, and the person can edit it;
  - refuses any directory inside the repo;
  - runs `dispatch init <main repo path>` there, then `dispatch status --json`;
  - refuses a directory whose existing board names another repo;
  - writes the binding as `owner/repo = dir` (the repo id when there is no remote), replacing that
    repo's line if one exists.
- A setting change posts `board.changed` to open panels, which re-ask.

**Running binaries:**
- `dispatch` comes from the `dispatchPath` setting (default `dispatch` on PATH).
- `orca` comes from `orcaPath`, which is empty by default: then the app bundle is used, then PATH,
  as in [0002](0002-orca-cli-for-worktrees-and-agents.md). The override also lets tests use a stub.
- Both run through `src/run.ts` with an explicit cwd (see [0001](0001-cli-backed-architecture.md)).
  Failures come back as typed codes (`not_installed`, `no_board`, `busy`, `bad_output`,
  `orca_not_found`, …), not exceptions.

## Consequences

- The issue's "done when" holds: two workspaces in different repos show different boards. When
  both are main worktrees with the same name, this needs a terminal open in each, which is nearly
  always true in Orca.
- Each focus change costs one or two short `orca` CLI runs plus one `dispatch status`. That is
  acceptable for a human-driven event, and no polling was added.
- A binding by `owner/repo` survives Orca re-adding the repo under a new id, and it reads well in
  Settings. Two local clones of the same remote share a line; bind one of them by id to separate them.
- Board-level warnings such as a board recording another repo are shown, not fixed. The panel never
  edits `dispatch.json` (ADR 0003).
- The plugin needs `settings:own` and `workspace:read`. It no longer asks for `storage:own`,
  which the template had.
- The orca CLI's JSON shapes are pinned by tests that use rows in the recorded shape
  (`src/test-stubs.ts`).
- **Revisit** when `workspace.changed` gains a path or worktree id: the CLI lookups and the
  `no-repo` state can then go.
