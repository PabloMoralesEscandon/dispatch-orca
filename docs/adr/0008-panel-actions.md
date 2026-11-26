# 0008. Panel actions: one Dispatch mutation with --json each, as actor `user`

- **Status:** Accepted
- **Date:** 2026-11-16
- **Decides:** issue #5 (DO-05)

## Context

DO-05 adds a task inspector and the actions the Dispatch TUI has: ready (with or without
`--no-review`), start, finish, review, unassign; task create, edit, move and delete; dependency
add and remove; group add and group ready. Errors from Dispatch must show in the panel, not be
swallowed. Checked against Dispatch PR #10 (branch `issue-3-json-mutations`, 264425a, not merged
yet) and the installed build (ba42f53):

- **#10 gives every one of these commands `--json`.** Success prints the task envelope plus a
  `result` (`action`, `changed`, `task`, `previous_state`, `new_state`, `targets`, `newly_ready`
  and per-action extras). Failure keeps the non-zero exit, prints nothing on stdout and one
  `{schema_version, command, error: {code, message, task_id}}` document on stderr, with stable
  codes (`invalid_state`, `has_dependents`, `dependency_cycle`, `board_locked`, …).
- **The installed build refuses `--json` on all 13 commands**, with exit 1 and a usage or
  "Unknown … option: --json" line, and leaves `dispatch.json` unchanged (checked on a scratch
  board; recorded in `src/fixtures-actions.ts`).
- **Actors.** `ready`, `review`, `group ready`, `task add|edit|move` default to `user`; `start`,
  `finish` and `unassign` require `--actor`. `task delete`, `dep` and `group add` take none and
  log as `user`. `start` assigns the task to its actor.
- **`show <id> --json`** is a read command: its errors are text ("No task with id DE-99").
- **Dispatch removes every `--json` argument** before parsing, wherever it appears.
- **`task delete --force`** removes the task from its dependents' `depends_on`; without it, a
  task with dependents is refused with `has_dependents`.
- **Orca check scenarios cannot press anything:** a state is reachable only through persisted
  atoms and stubbed requests.

## Decision

**One action, one command.** The panel sends `board.act { dir, action }`; the worker turns the
action into argv (`src/actions.ts`) and runs `dispatch <argv> --json` in the board directory
(`runMutation` in `src/dispatch.ts`). There is no client-side state machine: the panel only
decides which buttons to offer, and Dispatch decides what is allowed.

| Action | Command |
|---|---|
| ready | `ready <id> --actor user [--no-review]` |
| start, finish, unassign, review | `<verb> <id> --actor user` |
| create | `task add <group> <title> [--description d] --actor user [--no-review]` |
| edit | `task edit <id> [--title t] [--description d] --actor user` (only changed fields) |
| move | `task move <id> <group> --actor user` |
| delete | `task delete <id> [--force]` |
| dependency add, remove | `dep add\|remove <dependency> <dependent>` |
| group add | `group add <name> [--prefix XX] [--description d]` |
| group ready | `group ready <group> --actor user [--no-review]` |

- **Actor `user`** for everything done in the panel. Agents keep running `dispatch` themselves
  with their own name (ADR 0003); the panel never acts on an agent's behalf under its name.
- **Errors.** A JSON error document passes its code through to the panel (`board_locked` becomes
  `busy`, `board_missing` `no_board`), with the message, task id and command. A failure without
  a document whose text mentions `--json` or is a usage line is `json_unsupported`: the panel
  says to update Dispatch to a build with #10 and that nothing changed. Reading the board keeps
  working with such a build; only actions are unavailable.
- **Guarded argv.** Ids, group refs and prefixes must not start with `-`, a title must not be
  empty, and no value may be exactly `--json`. Anything else, such as a title with an id in it,
  is Dispatch's to refuse, and its error is shown.
- **Fresh board in the answer.** After a successful mutation the worker reads the board again
  (`list all`, `status`) and answers it with the result, so the panel that asked redraws at
  once. Because that read stores the new stamp, the watcher (ADR 0006) has nothing to report, so
  the worker posts `board.changed { reason: 'disk', dir, stamp }` itself. A panel whose board
  already has that stamp skips the read; one that hears a change while its own action is running
  compares stamps once the answer arrives.
- **Which actions are offered** follows Dispatch's checks (`dispatch_task_*`): Ready on proposed
  and paused; Start on ready and unassigned; Finish on doing; Accept review on review; Unassign
  with an assignee outside review and done; "without review" where it only drops the review step
  from a task nobody started. Each button's tooltip is the exact command.
- **Inspector.** A task title opens it. It asks `task.show { dir, id }` (`dispatch show <id>
  --json`) for the whole task and asks again when the board's stamp changes. It shows the
  description, state and review flag, the linked issue (a link to its URL), group and actors,
  depends-on with blockers, dependents, commits, the workspace, and the newest 20 history
  entries (the worker keeps the latest 100 and the total). Dependencies are added from a picker
  of the board's other tasks and removed per row; dependents open their own inspector.
- **Delete always asks first.** With dependents, the confirmation names them, says what
  `--force` does, and sends it. A `has_dependents` refusal (the board was stale) offers the
  forced delete.
- **Where results show (#24, #35).** Next to what caused them: under the inspector's actions, in
  the group section, or under the form.
  - **Routine successes show no message (#35).** When the action succeeds and the board or inspector
    already shows the change (`ready`, `start`, `finish`, `review`, `unassign`, `create`, `edit`,
    `link-issue`, `unlink-issue`, `move`, `delete`, `dep-add`, `dep-remove`, and `group-ready` when
    tasks changed and no other tasks were unblocked), no success callout is shown and any earlier
    error or notice at that scope is cleared. Forms still close on success.
  - **Non-obvious successes show a short self-clearing notice (#35).** Only results the board does
    not show at a glance render a compact muted note (not a `Callout`, which Orca labels "Tip") that
    clears itself after 5 seconds (`NOTICE_TIMEOUT_MS`), or on the next action at that scope:
    - **Unblocked tasks** (`Now ready: <ids>.`): when `newly_ready` names tasks beyond the action's
      direct target(s) that transitioned to `ready` (for example accepting review, finishing a
      no-review task, or deleting a task with `--force`).
    - **No-ops** (`changed: false`, or `group_ready` with no targets): `Nothing changed.`,
      `Nothing to ready in <group>.`, `<task> already links <owner/repo#N>. Nothing changed.`, or
      `<task> has no linked issue. Nothing changed.`.
    - **New empty group** (`Added group <prefix>.`): `group_add`, because empty groups are omitted
      from the board's task sections (`visibleSections`) and Dispatch may have chosen the prefix.
  - **Errors stay until Dismiss (#24).** Action refusals and open failures show in an `ErrorCallout`
    with Dismiss (kept for the panel run only, and cleared by Dismiss or the next action at that
    scope). A form's error is stored with its unsent draft (`formDrafts`, `persist: 'plugin'`) and
    cleared by the next edit or by Dismiss (which keeps the draft), so a reopened panel still says
    why the draft was refused.
  - **Persisted screen.** Which screen is open (a task, its edit form, New task, New group) is kept
    per board (`screens`, `persist: 'plugin'`). Together with `formDrafts`, that is also what lets
    `orca plugin check` draw the inspector and an inline error.
- **The board's title is the repo's name**, not the board name (often just "Dispatch").

## Consequences

- Actions need Dispatch#10. Until it is merged and installed, the panel explains why actions fail
  and changes nothing; the board still reads. Pin #10's JSON with the recorded output in
  `src/fixtures-actions.ts`: a change in Dispatch's result or error shape shows up as a failing
  test.
- An action costs three `dispatch` runs (the mutation, `list all`, `status`), plus one `show`
  when the inspector is open. All are user-driven; nothing polls.
- Issue links are shown but not edited here (DO-06). `task priority`, `group edit`, `commit add`,
  `workspace` commands and batch actions over several tasks are not offered.
- `start` from the panel assigns the task to `user`. Running a task with an agent, which assigns
  it to the agent's name, is DO-07.
