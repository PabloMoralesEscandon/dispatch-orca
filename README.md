# Dispatch Orca

An Orca plugin that brings [Dispatch](https://github.com/PabloMoralesEscandon/Dispatch) task boards
into an Orca sidebar panel. Dispatch stays the backend: the worker runs the `dispatch` CLI with
`--json` in the board's directory and never touches `dispatch.json` itself (see [`docs/adr/`](docs/adr)).

## Install

You need:

- **Orca** 1.4.274 or newer, for the panel's path icon (developed on 1.4.256, checked on 1.4.278).
- **The `dispatch` CLI** from [PabloMoralesEscandon/Dispatch](https://github.com/PabloMoralesEscandon/Dispatch),
  built as its README says. It must be on your login PATH, or its path must be set in the plugin's settings. Any build
  reads the board; actions, issue links and Run with agent need the recent builds listed under
  [What it does now](#what-it-does-now-do-07).
- **Read access to this repository**, which is private. Orca clones it with the Git credentials of
  the machine it runs on (`gh auth setup-git`, osxkeychain, Git Credential Manager or an SSH agent),
  and never prompts. Without them, install fails with `git_auth_failed`.

```sh
orca plugin install PabloMoralesEscandon/dispatch-orca
```

The first run stops with `approval_required`. It lists the access below and prints the same
command with `--approve <fingerprint>`. Read the list, then run that command as printed. There is
no version tag yet, so Orca installs `main`, pinned to its current commit; `orca plugin update
<key>` (the key `orca plugin list` shows) moves to the newest commit. Then open the **Dispatch**
panel in the right sidebar and bind a board (below).

## Access and approvals

`orca plugin inspect .` shows what the plugin asks for:

| Grant | What it is used for |
|---|---|
| `trusted-worker` execution | The worker is a separate Node.js process on the Orca host, with **your user account's access to that machine**. It needs that to run `dispatch`, `orca`, `git` and, for the Setup check only, `gh --version` and `gh auth status` ([ADR 0001](docs/adr/0001-cli-backed-architecture.md)). |
| `settings:own` | Reads the Boards and binary settings; Create board adds a Boards line. |
| `storage:own` | Keeps each agent run's terminal and matched progress hints with its task, for DO-08, and each task's review callback (who to tell when it reaches review; AG-15), set in the inspector's Review callback row (BP-06), by board directory and task id ([ADR 0010](docs/adr/0010-run-with-agent.md), [ADR 0003](docs/adr/0003-task-state-only-through-dispatch.md)). |
| `workspace:read` | The focused workspace's name, branch and terminals, to find its repo ([ADR 0005](docs/adr/0005-board-binding.md)), keep the status bar counts current on focus changes (`workspace.changed`), and `workspace.removed` events for launched runs. |
| `workspace:write` | Opens a workspace in Orca (`workspace.open`) when you press Open in the Workspaces tab. |
| `agent:read` | `agent.status.changed` events, matched by worktree path to runs this plugin started (ignoring foreign workspaces and repeats) as read-only progress hints ([ADR 0003](docs/adr/0003-task-state-only-through-dispatch.md)). |
| `notifications:show` | A desktop notification when an agent this plugin started needs attention (`blocked`, `waiting`, a failure) or the health check flags it dead, stalled or not finished (AG-04). |

With that access, the plugin only:

- runs `dispatch` in a bound board's directory: `list all`, `status`, `show`, `workspace list` and
  `log` to read (when the panel opens, on Refresh, when switching to the Workspaces or Logs tab, when
  a Logs filter changes, and when `dispatch.json` changes; `status` alone for the status bar item while the panel is closed);
  `init` from Create board; `skills list` for the Setup check and before Run with agent, and
  `skills install --global` or `skills update` (one `--runner` each, never `--force`) when you
  press Install skills or Update skills; and
  the mutations of the action you press, as actor `user` ([ADR 0008](docs/adr/0008-panel-actions.md)).
  Run with agent adds `workspace adopt` and `start` as the agent, and to undo a run that failed
  part-way, `unassign` and `workspace remove` ([ADR 0010](docs/adr/0010-run-with-agent.md)).
  Confirming **Prune done** in the Workspaces tab runs `workspace remove` (never `--force`) on
  confirmed clean done workspaces. It never writes `dispatch.json` itself;
- runs `orca repo list`, `orca worktree list`, `orca terminal list` (also to offer the live agent
  terminals as a task's review callback, and flag one that is gone) and `orca agent installed
  --worktree <the repo's checkout>` (read-only, `--json`; the last lists the harnesses Run with
  agent can launch, kept until a setting changes or Refresh, with claude and codex when the command
  is missing before Orca 1.4.263 or fails),
  `git status --porcelain` in local worktrees shown on the Workspaces tab,
  read-only git for a task's diff (`task.diff`, BP-04): `git show` of each commit the task records,
  in the board's repo, or, while the task has an active workspace and no commits yet, `git diff`
  of the workspace branch against its merge base with the main branch and of its uncommitted
  changes, with `git ls-files --others` for untracked files. Every one runs as
  `git --no-optional-locks`, so it never rewrites the index; it changes no ref, file or task state,
  `workspace.open` when you press Open on a worktree in the Workspaces tab,
  `orca worktree rm` (never `--force` or `--delete-branch`) when you confirm **Prune done** on
  verified-clean local worktrees whose tasks are done, and
  `orca plugin list` and `orca plugin open` when you click the status bar item (or run "Open
  Dispatch panel") to show the panel, or press **Open board** (or run "Open Dispatch board") to
  write `board.dispatch` into the focused workspace when missing and open it in the main-area
  editor;
- when you press Run with agent: `orca worktree create --agent`, which starts the agent you chose
  as the first tab of a new worktree, where it works with that agent's own access, and `orca
  terminal send` to type its brief once the task is started, after `orca terminal wait --for
  tui-idle`, `orca terminal show` and `orca terminal read --screen` (read-only) say the agent is
  ready for input; a brief Orca saw only as `input_accepted` is rechecked with the same command
  and `--retry-request` (which never types it again) and sent once more only when the agent's
  screen does not hold it (AG-13). To undo a failed run, `orca terminal
  close`, `orca terminal show`, `git status --porcelain` in the new worktree and
  `orca worktree rm --delete-branch`, but only for a worktree the run created and left clean;
- when you press Send back on a task whose agent did not finish: `dispatch show` (read-only) to
  check the task is still `doing` as that agent, then `orca terminal send --enter --wait-submit`
  to type a one-line nudge into the terminal of the run this plugin started. It never changes
  task state;
- when you press Send brief again on a run whose brief is not confirmed: the same read-only
  `dispatch show` check, the readiness check above, and `orca terminal send --enter --wait-submit`
  with the brief that run was started with (kept with the run in plugin storage), its review
  callback step written again from the callbacks set now (AG-16). It never changes task state;
- watches `dispatch.json` in the focused board's directory (for the status bar item) and in the
  board directories open panels show;
- listens to `agent.status.changed` and `workspace.removed` for runs this plugin started, ignoring
  foreign workspaces and terminals and storing only plugin-side progress hints (never writing
  `dispatch.json`).

The approval fingerprint is bound to the plugin's version, files and access. An update from the
same repository that asks for no new access keeps its approval. One that asks for more stops with
`approval_required` and leaves the running version in place until you approve it. Re-enabling a
disabled plugin (`orca plugin enable`) and loading a development folder (`orca plugin dev load`)
also need `--approve`.

## What it does now (DO-07)

The **Dispatch** panel follows the focused workspace and shows its repo's board, titled with the
repo's name:

- **Tasks grouped by Dispatch group**, in board order. Each row has the id, title, state,
  `requires review`, the linked issue (`#12`), the commit count and the actor (`@agent` while
  assigned, `by agent` once finished).
- **Filters as in the TUI:** Show (not done (the default), all, ready, blocked, review, doing,
  done, attention = ready/review/proposed), Group, Actor, and a search over id, title,
  description, actors and issue. They are remembered across runs (group and actor per board).
- **Live:** the board re-reads itself when `dispatch.json` changes, for example when an agent
  runs `dispatch finish` (see [ADR 0006](docs/adr/0006-board-refresh.md)). Refresh reads it on demand.
- **Status bar item:** shows the focused board's ready and review counts (`<ready> ready · <review> review`),
  updating live as `dispatch.json` changes even while the panel is closed, and hiding when no board
  is focused. Clicking it opens the **Dispatch** panel.
- **Inspector:** a task's title opens it: the full description, dependencies (with blockers) and
  dependents, commits, workspace, linked issue and history. **Open diff** (for a task with recorded
  commits or an active workspace) shows its changes from `task.diff` in place of the inspector: each
  commit, or the workspace branch against main and its uncommitted changes, with the changed files
  and their counts; each file opens to its patch in monospace, added and removed lines tinted with
  the theme's success and danger tones, plus the note when the worker cut the diff and its errors.
  **Back to task** returns. Orca's own diff view is not used: plugins have no host method for it and
  `orca file diff` shows only a worktree's uncommitted changes. One render draws at most 96K
  characters of the open patches.
- **Workspaces tab:** lists the board's Dispatch workspaces next to their matching Orca worktrees
  (plus any other non-main Orca worktrees of the repo), showing branch, task state, whether the
  worktree is dirty (`git status --porcelain`), whether it still exists, an **Open** button
  (`workspace.open`) to focus any worktree in Orca, orphan flags (Dispatch records with no
  matching worktree, and worktrees whose task is no longer on the board), and safe **Prune done**
  (asks for confirmation, only touches verified-clean local worktrees whose tasks—including all
  tasks in a sequence—are `done`, re-checks cleanliness before removal, and keeps local git branches).
- **Logs tab:** the board's `dispatch log --json`, newest record first (the newest 200; the count
  says when more match), with **Task**, **Actor**, **Agent** and **Workspace** filters that Dispatch
  applies (exact matches, combined; remembered per board). Each record shows its command and action,
  task (a link to its inspector), actor, time, message and targets. It re-reads when the board
  changes. In the inspector, **Show log** opens it filtered to that task, and **Show workspace log**
  to the task's workspace. Needs a Dispatch build with `log --json` (PabloMoralesEscandon/Dispatch#2).
- **Actions**, each one `dispatch … --json` as actor `user` ([ADR 0008](docs/adr/0008-panel-actions.md)):
  - lifecycle in the inspector: Ready (or Ready without review), Start, Finish, Accept review,
    Unassign, offered by state;
  - task: New task, Edit, Move to group, Delete (always confirmed; `--force` when other tasks
    depend on it), and add or remove dependencies;
  - group: New group, and per group "Ready N proposed" with or without review.
  Dispatch's own errors (`invalid_state`, `dependency_cycle`, …) show next to the action or under
  the form until Dismiss. Routine actions show no success callout; results not visible at a glance
  (newly ready tasks, no-ops, a newly added empty group) show a short notice that clears itself
  after a few seconds.
- **GitHub issue per task** ([ADR 0009](docs/adr/0009-issue-links.md)): the inspector shows the
  linked issue's badge, opens it (Open issue), unlinks it, and links or replaces one from a field
  that takes `#12`, `12`, `owner/repo#12` or the issue URL. New task takes one too. Dispatch checks
  the reference (`invalid_issue`, `issue_unresolvable`), and its error shows under the field. Each
  board row's `#12` badge has an **Open** button that opens the issue. "New task from issue" waits for
  [Dispatch#5](https://github.com/PabloMoralesEscandon/Dispatch/issues/5) and is not offered.
- **Run with an agent** ([ADR 0010](docs/adr/0010-run-with-agent.md)): on a ready, unassigned task,
  pick an agent and press Run. The picker offers, by display name, the harnesses
  `orca agent installed` lists for the repo (claude and codex, with the reason, on an Orca older than
  1.4.263 or when the listing fails), and preselects the one last used on this board while Orca still
  lists it, else Orca's default. The worker refuses any agent that is not on its current list before
  it creates anything. The harness id names the worktree and is the task's actor. Before launching,
  the panel checks the chosen runner's global Dispatch skills (`dispatch skills list --json`): when
  present, it launches right away with the short skills brief; when missing (or in the board only,
  where worktrees won't load them), it offers **Install skills and run**
  (`dispatch skills install --global --runner <agent>`, or the command to run when Setup does not
  install for that runner directly) or **Run without skills** (rules-only brief with a warning); when
  outdated, it offers **Update skills and run** (or the command) or **Run anyway** with a warning; if
  `dispatch` has no `skills` command, does not manage skills for that runner, or the check fails, it
  launches with the rules-only brief and a warning. The worker then:
  - creates an Orca worktree `<agent>-<task>` with the task's issue and the agent as its first and
    only tab (`orca worktree create --agent`), so the workspace opens on the agent, with no empty
    Terminal 1. The agent waits without a prompt;
  - records it with `dispatch workspace adopt --external orca:<worktree id>`;
  - starts the task as the agent;
  - waits, up to 30 s, until the agent is ready for input: Orca's tui-idle, then the rendered
    screen shows no sign-in, dialog or work under way (for Antigravity, its model on the footer)
    and its output has been quiet for 1.5 s (AG-13);
  - only then types the brief into the agent (`orca terminal send --enter --wait-submit`): the
    task, the issue, the worktree and board paths, not pushing or opening a pull request,
    Dispatch's critical rules, and the path of the board's AGENTS.md or CLAUDE.md only when the
    board has one. When the Dispatch skills are installed (`skills: true`), the brief points the
    agent to `dispatch-work` and `dispatch-plan` for Dispatch's full rules instead of repeating the
    protocol steps they cover; otherwise it includes the full Dispatch protocol (`dispatch commit
    add`, `dispatch finish`, review stop) and the critical rules inline.
  - When a task of the run has a review callback (AG-16), the form shows it before launch (with
    "Whole sequence", also those of the tasks the chain may reach), and both briefs end with a
    step for it: after `dispatch finish`, run exactly `orca orchestration send --to <callback>
    --from <the agent's own terminal> --subject "<task> ready for review" --task-id <task> --body
    "…"`, then stop and wait for the reply (`orca orchestration check`); if the send fails
    (`terminal_not_found`, `terminal_handle_stale`), say so and wait for the user. The plugin
    sends nothing itself, and with no callback the brief is as before.

  The panel shows each step. If a step fails, the run is undone: the agent's terminal closed, the
  task unassigned, the workspace record removed, and the worktree removed if it is still clean. The
  panel then says what was undone and what was left. Once the brief is typed into a live agent
  nothing is undone: if Orca does not confirm that a turn started (`turn_started`), or refuses the
  send while a dialog covers the agent and its terminal is still live, the run is kept and the panel shows "Brief not confirmed: check the agent's
  terminal" with an Open terminal button (`orca terminal switch`) and **Send brief again**, which
  waits for the agent and types the same brief once more. Before that, a brief stuck at
  `input_accepted` (an Antigravity still signing in loses it: "plan model not specified") is
  rechecked and, when the agent is ready and its screen does not show the brief, sent once more by
  itself (AG-13). "Whole sequence" covers a chain
  of no-review tasks with one worktree (`--sequence`). Running needs a Dispatch with `workspace
  adopt` ([Dispatch#4](https://github.com/PabloMoralesEscandon/Dispatch/issues/4), on master), and the
  plugin's storage keeps each run's terminal for DO-08.
- **Agent progress hints** ([ADR 0003](docs/adr/0003-task-state-only-through-dispatch.md)): for
  tasks in `doing` that this plugin launched, the board row and inspector show a read-only hint from
  `agent.status.changed` (`agent working`, `agent needs attention` for `blocked`/`waiting`/`failure`,
  `agent idle` for bare `done` — never "finished", and `agent stopped` for cancellation/interruption),
  linked to the agent's terminal (`orca terminal switch`). Tasks whose agent needs attention also
  join the Attention filter. Progress hints live in plugin storage and never write `dispatch.json`.
- **Attention notifications and send back** (AG-04): when such an agent starts needing attention,
  or the periodic check flags it dead, stalled or not finished (idle or stopped while its task is
  still `doing`), Orca shows a desktop notification, once per change. On a not-finished flag the
  inspector's Agent progress offers **Finish** (`dispatch finish` as `user`, like the lifecycle
  button) and **Send back**, which types a nudge telling the agent to carry on and finish the task
  itself with `dispatch commit add` and `dispatch finish` as its own actor.

Actions need a Dispatch with JSON mutation results
([Dispatch#10](https://github.com/PabloMoralesEscandon/Dispatch/pull/10)), and issue links need
[Dispatch#1](https://github.com/PabloMoralesEscandon/Dispatch/pull/9); both are on Dispatch's
master. With an older `dispatch` the board still reads, and each action says to update Dispatch
and changes nothing.

**Setup** ([#21](https://github.com/PabloMoralesEscandon/dispatch-orca/issues/21)): a section at the top of
the panel, open when a check fails and collapsed when all pass. It checks:

- **Dispatch:** found (the dispatch binary setting or PATH), its version, and probes for JSON reads,
  JSON mutation results, `workspace adopt` and issue links (features are probed, not read off the
  version);
- **Board health:** the warnings of `dispatch doctor --json` for the bound board (shell completions
  and the workflow `dispatch` entry are only counted; doctor's skill warnings move to the next
  check). Dispatch is skills-only (its ADR 0014): boards need no AGENTS.md or CLAUDE.md, and
  doctor's `info` notes about leftover template copies are not warnings. Older Dispatch builds'
  `agents_md_missing` and `instructions_outdated` warnings are still shown, with their fixes;
- **Dispatch skills** (Dispatch#21 and #22): from `dispatch skills list --json`, whether
  `dispatch-plan`, `dispatch-work` and `dispatch-board` are installed **globally** (`~/.claude/skills`,
  `~/.agents/skills`) for claude and codex, and whether those
  copies are older than the binary. Only global copies count. Run with agent starts agents in Orca
  worktrees outside the workflow directory, where the board's own copies (which `dispatch init`
  installs) are not loaded (Dispatch#31). Skills found in the board only get a warning that
  worktrees won't see them. Missing skills offer **Install skills globally**
  (`dispatch skills install --global`, also with a board bound). Outdated ones offer **Update
  skills** (`dispatch skills update`, run in the board so it covers both scopes). Copies you edited
  are listed and left alone. A `dispatch` from before the skills says to update it. Nothing is
  turned off: agents still have their brief, with Dispatch's critical rules;
- **orca CLI:** found (the setting, inside Orca, or PATH) and its version;
- **Agent harnesses** ([#23](https://github.com/PabloMoralesEscandon/dispatch-orca/issues/23)): the
  harnesses `orca agent installed` reports for the focused repo (marking Orca's default), or why
  they could not be listed (an Orca older than 1.4.263 without `orca agent installed`, or a failed
  command, both falling back to claude and codex; or no harnesses installed/enabled). Shares its
  cache with `agents.installed`; nothing is turned off;
- **gh:** installed and logged in, naming the issue features that need it (only Run with agent on a
  task with an issue; nothing in the panel is turned off).

Each problem names its cause, what it affects, and the command to run (with the directory to run it
in) or a button that fixes it: put the dispatch or orca setting back to its default, or open the
install guide or the Dispatch change a feature needs. Actions that need a missing feature are
disabled with the reason next to them: every action without JSON mutation results, Run with agent
without `workspace adopt` or the orca CLI, and the issue field and Unlink without issue links. The
checks run when the panel opens, when a setting changes and on Refresh (or Check again); the worker
keeps their results until then; Install skills and Update skills check the skills again.

A repo with no board gets a **Create board** form that runs `dispatch init <repo path>` in a
directory you choose and binds it. Data comes from `dispatch list all --json` and
`dispatch status --json` ([ADR 0007](docs/adr/0007-board-view.md)).

**The board in the main area** ([ADR 0012](docs/adr/0012-board-editor.md)): a file with the
`.dispatch` extension opens in Orca's editor tab as the **Dispatch board** editor, with the same
board, filters, inspector, actions, Workspaces and Logs tabs and Setup as the sidebar, plus a **List / Graph**
switch in the Tasks tab (the sidebar has a narrower one, below). The Graph view lays tasks out in tier columns
left to right with SVG dependency lines, state colours, cycle and unknown-dependency warnings, and
hover/focus highlighting; a click selects a node (its whole dependency chain stays lit) and a
second click opens the same task inspector as the list, and filters and search dim non-matching
tasks in place. The selected task's bar offers **quick actions** by state, through the inspector's
own requests and Dispatch commands: **Ready** and **Ready without review** on a proposed or paused
task, **Run with agent** (the installed-harness picker with the board's last choice, and the
pre-run skills check) on a ready one, and **Open diff** and **Mark reviewed** (`dispatch review`)
on one in review. Outcomes and errors show in the bar, the board redraws from the action's answer
with the selection still on the task, and while Setup blocks actions the buttons stay disabled
with its reason. The **Hide filtered-out tasks** switch, kept per board,
leaves them out instead (by default the done ones): the graph is laid out again without them and
their dependency lines, while every task keeps the tier it has on the full board.

**The sidebar's Graph view** (BP-07, an experiment, [#83](https://github.com/PabloMoralesEscandon/dispatch-orca/issues/83)):
the panel's Tasks tab has the same **List / Graph** switch, opening on List. The panel can draw only
Orca components, so its graph is the same tier layout with the tiers stacked top to bottom in one
scroll area, each task a box in its state colour that names its dependency lines as text ("needs …",
"unblocks …"). Pressing a task's title selects it and marks its whole dependency chain (dependency
and dependent badges); pressing it again opens the inspector. The selected task's box holds Open
task, Clear selection and the same quick actions. Filters dim or hide tasks as in the editor. Without
SVG, hover or a pressable box, it has no drawn lines, no hover highlighting, and no background click
or Escape to clear the selection.
The file only names the board's workflow directory (absolute, or starting with `~`):

```json
{
  "board": "~/orca/dispatch-board"
}
```

The editor reads the board through the worker (`board.open`) and changes it only through Dispatch
commands, so an action in either surface shows in the other. It never writes `dispatch.json`; the
only file it writes is the `.dispatch` file, and only its `board` key, when the file names no
directory or one that cannot be opened. A board whose repo no Boards line binds to that directory
still opens, marked **Not bound**. Press **Open board** in the sidebar panel's header, or run
**Open Dispatch board** from the command palette, to open the board in the main area of the
workspace you are in. Orca opens an editor in the workspace that holds its file, so Open board
writes `board.dispatch` (naming the board directory) at the root of the focused workspace: the
worktree root, or the folder of a folder workspace. An existing `board.dispatch` is left as it is
and opened; `dispatch.json` is never touched. To keep the file out of Git, Open board adds
`board.dispatch` to `info/exclude` in the repo's common git dir (`git rev-parse
--git-common-dir`), so every worktree of the repo ignores it; it never edits `.gitignore`, and
skips this when Git already ignores the name. With no workspace focused, or a remote one, Open
board says so and writes nothing. (Before this, Open board wrote `<board dir>/board.dispatch`,
which made Orca add the board directory as a folder project; that project and that file are left
in place and still open, so remove them by hand if you no longer want them.)

Settings (Orca → Settings → Dispatch Orca):

| Setting | Default | |
|---|---|---|
| Boards | empty | One `<repo> = <workflow directory>` per line. `<repo>` is the Orca repo id or `owner/repo`; the directory holds `dispatch.json`. Create board adds lines. |
| dispatch binary | `dispatch` | Command or path of the Dispatch CLI. |
| orca binary | empty | Path to the `orca` CLI; empty uses the one inside Orca.app, then PATH. |

Without a Boards line, a `dispatch.json` in the repo's parent directory (Dispatch's recommended
`work/repo` layout) is used when it records that repo. How the focused repo is found and why is in
[ADR 0005](docs/adr/0005-board-binding.md).

## Layout

| File | |
|---|---|
| `src/panel.tsx` | The components panel: follows the focused workspace; the no-repo and Create board states. |
| `src/panel-graph.tsx` | The sidebar's Graph view from components only (BP-07): tiers stacked, dependency lines as text, selection and quick actions. |
| `src/board-view.tsx` | A bound board as every surface draws it: counts, filters, groups, task rows, optional List/Graph switch (used by the main-area editor and the sidebar), the inspector in place, the Workspaces and Logs tabs, and the error view. |
| `src/board-session.tsx` | The board a surface shows and how it stays current: re-reads on `board.changed`, the watch re-arm, action answers. Each surface sets how it asks for its board. |
| `src/editor/index.html`, `src/editor/main.tsx` | The board editor for `.dispatch` files: the board file's directory → `board.open`, the board-file states, drawn by the shared board modules with the List/Graph switch wired to `TierGraph`. |
| `src/editor/runtime.ts`, `src/editor/editor.css` | The `orca` module inside the editor frame: atoms, the worker bridge and Orca's components drawn as DOM, so the shared modules run there unchanged. |
| `src/editor/tier-graph.ts` | The tier graph view inside the editor frame: tier columns, SVG dependency lines, state colours, cycle and unknown-dependency warnings, hover highlighting, and the selected task's bar. |
| `src/graph-actions.tsx` | The selected graph task's quick actions by state (Ready, Run with agent, Open diff, Mark reviewed), through the inspector's requests. |
| `src/editor/launcher-doc.ts` | The board file as the editor syncs it with Orca (`orca.document.session`), and its one edit. |
| `src/launcher.ts` | The `.dispatch` board file format (pure). |
| `src/workspaces-panel.tsx` | The Workspaces tab: lists Dispatch workspaces next to their Orca worktrees, opens them in Orca, flags orphans and runs safe "Prune done" with confirmation. |
| `src/logs-panel.tsx` | The Logs tab: `board.log` with the Task, Actor, Agent and Workspace filters (per board), newest record first, re-read when the board changes; the inspector's Show log opens it filtered. |
| `src/logs.ts` | The Logs filters, their `dispatch log` argv, reading log records, each filter's choices and the summary line (pure). |
| `src/workspaces.ts` | Parses Dispatch workspaces and Orca worktrees, pairs them, classifies orphans, plans safe "Prune done", sorts them, computes summaries and formats `workspace.open` / prune errors and outcomes (pure). |
| `src/inspector.tsx` | The task inspector, the task and group forms, and running actions. |
| `src/diff-panel.tsx` | The inspector's diff screen (BP-05): `task.diff` as files with counts, collapsible tinted patches, the cut note and errors. |
| `src/actions.ts` | Actions → dispatch argv, Dispatch's results, which actions a task offers (pure). |
| `src/worktree.ts` | The `orca worktree create` argv that links a task's issue (pure). |
| `src/run-task.ts` | "Run with agent": worktree, adopt, start, launch, and the rollback. |
| `src/review-callback.ts` | A task's review callback (AG-15): the Orca recipient (`term_…`, `run:`, `dispatch:`, `bot:`) and label kept in plugin storage by board and task, its checks, and dropping it when the task is deleted. |
| `src/brief-delivery.ts` | Hands the agent its brief once it is ready for input: the readiness check, the send, the `--retry-request` recheck and the one resend (AG-13). |
| `src/run-plan.ts` | The agents, the worktree name, the `--external` id, the brief, pre-run skills decisions, orca output parsing (pure). |
| `src/run-panel.tsx` | The inspector's "Run with an agent" block: picker, pre-run skills check, progress, outcome. |
| `src/acting.ts` | The one panel action running now, shared by the inspector and the run block. |
| `src/filters.ts` | The board's filters, search and grouping (pure; the panel uses them). |
| `src/tiers.ts` | Task tiers from dependencies for the graph view, with cycles and unknown ids reported (pure). |
| `src/graph-layout.ts` | Tier graph column layout, crossing-reducing order, SVG edge routing and hover highlighting (pure). |
| `src/status-bar.ts` | Status bar counts formatting, tones, tooltips and plugin key selection (pure). |
| `src/worker.ts` | `board.current`, `board.open`, `board.openEditor`, `board.create`, `board.watch`, `board.act`, `task.show`, `task.skills`, `task.run`, `run.sendBrief`, `agents.installed`, `terminal.switch`, `agent.progress`, `setup.check`, `setup.skills`, `workspaces.list`, `workspaces.open`, `workspaces.prune` and `board.log` handlers, `agent.status.changed`, `workspace.removed` and `workspace.changed` listeners, status bar updates, `open-panel` and `open-board` commands. |
| `src/agent-events.ts` | Matches `agent.status.changed` and `workspace.removed` to launched runs by worktree path, drops repeats and classifies progress hints (pure). |
| `src/agent-progress.ts` | Formats agent progress hints, matches them to `doing` tasks and sequences, and derives Attention filter ids (pure). |
| `src/agent-progress-panel.tsx` | Board-row hint badge, inspector progress section and terminal switcher (`orca terminal switch`), reading plugin storage and live `agent.progress` posts. |
| `src/board.ts` | Dispatch's task JSON → the board the panel draws. |
| `src/watch.ts` | Watches `dispatch.json` in each shown board directory. |
| `src/protocol.ts` | The panel ↔ worker contract. |
| `src/dispatch.ts` | Runs `dispatch` with `--json` and an explicit cwd; parsed JSON or a typed error. |
| `src/setup-dispatch.ts` | Setup check of the dispatch binary: where it is, its version, and probes for JSON reads and mutations, `workspace adopt` and issue links. |
| `src/setup-doctor.ts` | Setup check of board health: the warnings of `dispatch doctor --json` (the text report on older builds). |
| `src/setup-skills.ts` | Setup check of the Dispatch skills (`dispatch skills list --json`) per runner, and Install skills / Update skills (`dispatch skills install` / `update --json`). |
| `src/orca-cli.ts` | Runs `orca … --json`; resolves the binary from the app bundle. |
| `src/setup-cli.ts` | Setup check of the orca CLI (setting, bundled or PATH; its version) and gh (installed, logged in; which issue features need it). |
| `src/setup.ts` | The Setup report: each check's cause and fix, which actions a missing feature turns off, and the worker's cache of the checks. |
| `src/setup-panel.tsx` | The panel's Setup section, its fix buttons, and the reasons the inspector shows next to actions Setup turned off. |
| `src/resolve.ts` | Focused workspace → Orca repo. |
| `src/bindings.ts` | Parses and edits the Boards setting. |
| `src/run.ts` | The child-process runner both use. |
| `src/node.d.ts` | The Node typings the plugin uses, so `tsc` needs no `@types/node`. |
| `src/fixtures.ts` | Recorded `dispatch … --json` output for tests and check scenarios. |
| `src/fixtures-actions.ts` | Recorded mutation results and errors (Dispatch#10 build), and the old build's refusals. |
| `src/fixtures-issues.ts` | Recorded issue link, unlink and refusal output (Dispatch#1 build), and the old build's refusals. |
| `src/fixtures-run.ts` | Recorded `workspace adopt`/`start`/`unassign`/`workspace remove`/`show` and orca worktree, reference, first-tab agent launch (claude and antigravity) and terminal output. |
| `src/fixtures-review-callback.ts` | Recorded `orca terminal list` and `orchestration send` refusals for each recipient form, including free text Orca takes as `--to` (AG-15), and the brief's own send delivered, refused for a gone recipient, and taken with a stale `--from` (AG-16). |
| `src/fixtures-brief.ts` | Recorded Antigravity startup, sign-in, a stalled sign-in and a lost prompt as `orca terminal show`, `read --screen`, `wait --for tui-idle` and `send` (with `--retry-request`) show them (AG-13). |
| `src/fixtures-workspaces.ts` | Recorded `dispatch workspace list --json` and `orca worktree list --json` output for Workspaces tests and check scenarios. |
| `src/fixtures-log.ts` | Recorded `dispatch log --json` output: the whole log, filtered, no match, a skipped line and a refused filter. |
| `src/fixtures-setup-cli.ts` | Recorded `orca --version`, `gh --version` and `gh auth status` output (logged in, logged out, bad token). |
| `src/fixtures-setup.ts` | Recorded Setup probe output from five Dispatch builds, from before JSON output to master. |
| `src/fixtures-setup-report.ts` | Setup reports built from the recorded Setup output, for tests and check scenarios. |
| `src/fixtures-skills.ts` | Recorded `dispatch skills list`, `install` and `update` output (installed, missing, outdated, edited, global, no board) and the build before `dispatch skills`. |
| `src/fixtures-doctor.ts` | Recorded `dispatch doctor` output: skills-only master boards (fresh, clean, template instruction files, a workspace outside the board, no board), older boards with missing or old instructions, and a build before `doctor --json`. |
| `src/test-stubs.ts` | Test sandboxes: a temp directory with copies of the `test/bin` stubs. |
| `test/bin/dispatch`, `test/bin/orca` | Stand-in binaries the tests run (copied per sandbox); run from `test/bin` itself, a tripwire. |
| `test/bin/gh` | Only a tripwire: Setup tests write their own gh stub (`ghStub`). |
| `test/run.sh` | `orca plugin validate`, `test` and `check`, failing if a test reaches `dispatch`, `orca` or `gh` on PATH. |
| `.github/workflows/ci.yml` | CI ([ADR 0011](docs/adr/0011-ci.md)). |
| `images/icon.png`, `images/icon.svg` | The plugin icon (plugin list, and the board tab, which defaults to it): the card-stack mark in white on a rounded blue square, 256×256. The SVG is its source. |

### Icon

The mark is a stack of task cards with one being sent out, drawn as one SVG path on a 24×24 grid.
The panel's activity bar icon is that path in `orca-plugin.json` (`mode: stroke`, drawn in the theme
color; a path icon needs Orca 1.4.274). The status bar item keeps the built-in `blocks`, since it
takes only built-in names. To redraw `images/icon.png` after changing `images/icon.svg` (keep its
`d` the same as the panel's `path`; a test checks), render it at 256×256 on a transparent
background, for example with headless Chrome on a page holding just the SVG:

```sh
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars \
  --default-background-color=00000000 --window-size=256,256 --screenshot=images/icon.png page.html
```

## Develop and test

Orca transpiles the sources on load, so there is no build step. `spike/` is the DO-02 experiment
plugin (`local.dispatch-orca-spike`), kept for reference; its test runs with the others.

### Tests

```sh
test/run.sh               # orca plugin validate, test and check, exactly as CI runs them
```

`test/run.sh` uses `orca` from PATH, or the CLI named in `DISPATCH_ORCA_CLI`. The three steps can also
run one at a time:

```sh
orca plugin validate .    # the manifest and files, as Orca loads them
orca plugin test .        # every *.test.ts(x), spike/ included
orca plugin check .       # renders the panel per scenario in src/panel.check.ts (empty, mixed, inspector, linked-task, run-ready, run-sequence, diff-small, diff-large, …)
```

They run on this machine and do not need the Orca app running. Tests run on `node` from PATH when
it is 20.6 or newer, else on Orca's own Node (24.22.1 in Orca 1.4.278), so no Node install is
needed.

The tests never touch a real board or the running Orca. Each worker test gets a sandbox
(`src/test-stubs.ts`): a temp directory with copies of `test/bin/dispatch` and `test/bin/orca`,
which it names in the plugin's settings. `test/run.sh` also puts `test/bin` first on PATH. Run
from there, those scripts refuse and the run fails, so a test that falls back to `dispatch` or
`orca` by name cannot pass. Plain `orca plugin test .` does not have that check.

### Type-check

```sh
orca plugin types .                          # writes .orca/types (Git ignores it); again after updating Orca
npx --package=typescript@5.9.3 -- tsc -p .   # needs Node on PATH
```

Without Node, run the compiler on Orca's own Node, from an unpacked `typescript-5.9.3.tgz` from npm:

```sh
ELECTRON_RUN_AS_NODE=1 /Applications/Orca.app/Contents/MacOS/Orca <unpacked>/package/lib/tsc.js -p .
```

### In Orca

```sh
orca plugin dev watch .   # loads the folder into Orca (asks for --approve), streams logs and reloads; Ctrl-C unloads
orca plugin dev request . board.current --data '{"context":{"branch":"main","displayName":"main","terminals":[]}}'
```

### CI

GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs on every push and pull
request, on Ubuntu 24.04. It unpacks the orca CLI from Orca 1.4.278's Linux `.deb` (checked against a
pinned sha512), writes the typings, type-checks with TypeScript 5.9.3 on Node 24.22.1 (Orca's own
Node version), and runs `test/run.sh`. It does not cover the real Orca app (loading, approval,
drawing the panel), the real `dispatch` and `orca` CLIs, macOS or Windows. The full list, and how
to bump the Orca version, is in [ADR 0011](docs/adr/0011-ci.md).
