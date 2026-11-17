# Dispatch Orca

An Orca plugin that brings [Dispatch](https://github.com/PabloMoralesEscandon/Dispatch) task boards
into an Orca sidebar panel. Dispatch stays the backend: the worker runs the `dispatch` CLI with
`--json` in the board's directory and never touches `dispatch.json` itself (see [`docs/adr/`](docs/adr)).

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
- **Inspector:** a task's title opens it: the full description, dependencies (with blockers) and
  dependents, commits, workspace, linked issue and history.
- **Actions**, each one `dispatch … --json` as actor `user` ([ADR 0008](docs/adr/0008-panel-actions.md)):
  - lifecycle in the inspector: Ready (or Ready without review), Start, Finish, Accept review,
    Unassign, offered by state;
  - task: New task, Edit, Move to group, Delete (always confirmed; `--force` when other tasks
    depend on it), and add or remove dependencies;
  - group: New group, and per group "Ready N proposed" with or without review.
  Dispatch's own errors (`invalid_state`, `dependency_cycle`, …) show next to the action or under
  the form.
- **GitHub issue per task** ([ADR 0009](docs/adr/0009-issue-links.md)): the inspector shows the
  linked issue's badge, opens it (Open issue), unlinks it, and links or replaces one from a field
  that takes `#12`, `12`, `owner/repo#12` or the issue URL. New task takes one too. Dispatch checks
  the reference (`invalid_issue`, `issue_unresolvable`), and its error shows under the field. Each
  board row's `#12` badge has a button that opens the issue. "New task from issue" waits for
  [Dispatch#5](https://github.com/PabloMoralesEscandon/Dispatch/issues/5) and is not offered.
- **Run with an agent** ([ADR 0010](docs/adr/0010-run-with-agent.md)): on a ready, unassigned task,
  pick claude or codex and press Run. The worker then:
  - creates an Orca worktree `<agent>-<task>` with the task's issue;
  - records it with `dispatch workspace adopt --external orca:<worktree id>`;
  - starts the task as the agent;
  - launches the agent with `orca agent launch --prompt`, giving it a brief: the task, the issue,
    and the Dispatch protocol (commit on the branch, never push, `dispatch finish`).

  The panel shows each step. If a step fails, the run is undone: the agent's terminal closed, the
  task unassigned, the workspace record removed, and the worktree removed if it is still clean. The
  panel then says what was undone and what was left. "Whole sequence" covers a chain of no-review
  tasks with one worktree (`--sequence`). Running needs a Dispatch with `workspace adopt`
  ([Dispatch#4](https://github.com/PabloMoralesEscandon/Dispatch/issues/4), on master), and the
  plugin's storage keeps each run's terminal for DO-08.

Actions need a Dispatch with JSON mutation results
([Dispatch#10](https://github.com/PabloMoralesEscandon/Dispatch/pull/10)), and issue links need
[Dispatch#1](https://github.com/PabloMoralesEscandon/Dispatch/pull/9); both are on Dispatch's
master. With an older `dispatch` the board still reads, and each action says to update Dispatch
and changes nothing.

A repo with no board gets a **Create board** form that runs `dispatch init <repo path>` in a
directory you choose and binds it. Data comes from `dispatch list all --json` and
`dispatch status --json` ([ADR 0007](docs/adr/0007-board-view.md)).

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
| `src/panel.tsx` | The components panel. |
| `src/inspector.tsx` | The task inspector, the task and group forms, and running actions. |
| `src/actions.ts` | Actions → dispatch argv, Dispatch's results, which actions a task offers (pure). |
| `src/worktree.ts` | The `orca worktree create` argv that links a task's issue (pure). |
| `src/run-task.ts` | "Run with agent": worktree, adopt, start, launch, and the rollback. |
| `src/run-plan.ts` | The agents, the worktree name, the `--external` id, the brief, orca output parsing (pure). |
| `src/run-panel.tsx` | The inspector's "Run with an agent" block: picker, progress, outcome. |
| `src/acting.ts` | The one panel action running now, shared by the inspector and the run block. |
| `src/filters.ts` | The board's filters, search and grouping (pure; the panel uses them). |
| `src/worker.ts` | `board.current`, `board.create`, `board.watch`, `board.act`, `task.show` and `task.run` handlers. |
| `src/board.ts` | Dispatch's task JSON → the board the panel draws. |
| `src/watch.ts` | Watches `dispatch.json` in each shown board directory. |
| `src/protocol.ts` | The panel ↔ worker contract. |
| `src/dispatch.ts` | Runs `dispatch` with `--json` and an explicit cwd; parsed JSON or a typed error. |
| `src/orca-cli.ts` | Runs `orca … --json`; resolves the binary from the app bundle. |
| `src/resolve.ts` | Focused workspace → Orca repo. |
| `src/bindings.ts` | Parses and edits the Boards setting. |
| `src/run.ts` | The child-process runner both use. |
| `src/node.d.ts` | The Node typings the plugin uses, so `tsc` needs no `@types/node`. |
| `src/fixtures.ts` | Recorded `dispatch … --json` output for tests and check scenarios. |
| `src/fixtures-actions.ts` | Recorded mutation results and errors (Dispatch#10 build), and the old build's refusals. |
| `src/fixtures-issues.ts` | Recorded issue link, unlink and refusal output (Dispatch#1 build), and the old build's refusals. |
| `src/fixtures-run.ts` | Recorded `workspace adopt`/`start`/`unassign`/`workspace remove` and orca worktree, reference, agent launch and terminal output. |

## Develop

```sh
orca plugin test .        # unit tests; worker tests use stub dispatch/orca binaries (src/test-stubs.ts)
orca plugin check .       # renders the panel per scenario in src/panel.check.ts (empty, mixed, inspector, linked-task, run-ready, run-sequence, …)
orca plugin validate .
npx tsc -p .              # after `orca plugin types .`
orca plugin dev watch .   # loads the folder into Orca, streams logs and reloads; Ctrl-C unloads
orca plugin dev request . board.current --data '{"context":{"branch":"main","displayName":"main","terminals":[]}}'
```

Orca transpiles the sources on load, so there is no build step. `spike/` is the DO-02 experiment
plugin (`local.dispatch-orca-spike`), kept for reference.
