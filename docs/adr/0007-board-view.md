# 0007. The board view: one full read, filtered in the panel with the TUI's rules

- **Status:** Accepted
- **Date:** 2026-11-16
- **Decides:** the board part of issue #4 (DO-04)

## Context

DO-04 asks for parity with the Dispatch TUI's board: tasks grouped by group, with state, review
flag, commit count and actor; the filters not-done, all, ready, blocked, review, doing, done and
attention; group and actor filters; and search. Each task also shows its linked issue when it has
one. Checked against Dispatch d183c5b (installed) and the issue-link branch c6a73f0:

- `dispatch list all --json` returns every task in board order, the complete group list (empty
  groups included) and `summary` counts for the whole board. `dispatch status --json` returns only
  ready and review tasks, plus the board's `warnings`.
- The task object carries `state` (the presentation state), `requires_review`, `commits`,
  `assigned_to`, `started_by`, `completed_by` and `blocked_by`. The issue-link build adds `issue`
  (`{ repo, number, url }` or `null`). Builds before Dispatch#1 have no `issue` field at all.
- In the TUI (`src/dispatch_tui.c`):
  - **attention** is ready, review or proposed;
  - the **actor filter** matches assignee, starter or completer, and cycles through the board's agents;
  - **search** is a case-insensitive substring of id, title, description, assignee or completer;
  - the **actor tag** on a row is `@assignee`, else `by completer`.
- There is no `agent list --json` yet (Dispatch#2).
- A components panel is limited to 5000 nodes and 512 KiB per render, and a worker answer to 1 MiB.

## Decision

- **One read per refresh.** `board.current` runs `dispatch list all --json`, then
  `dispatch status --json` for the warnings, and answers the whole board (`BoardData`). The
  worker parses it (`src/board.ts`) into the fields the panel draws. Fields of the wrong type fall
  back to defaults instead of failing the board. A missing, `null` or malformed `issue` becomes
  `null`, and an issue URL is kept only if it is `https`. Descriptions are cut to 300 characters,
  because the board only searches them; the inspector (DO-05) reads the task in full.
- **Filtering happens in the panel** (`src/filters.ts`, pure functions). Changing a filter or
  typing a search never asks the worker or runs `dispatch`. The rules copy the TUI's, including
  attention = ready | review | proposed. ADR 0003's agent-derived attention (dead, stalled, idle
  while doing) is plugin-side state that DO-08 will add to this filter.
- **The actor list comes from the tasks**: every assignee, starter and completer, sorted. When
  Dispatch#2 lands it can come from `agent list --json` instead.
- **Search** also matches the linked issue, as `#12` or `owner/repo#12`.
- **Controls.** The TUI cycles group and actor with a key. In the panel, Show, Group and Actor are
  Selects; each Show option carries its count under the other filters, for example `Not done (5)`.
- **What is remembered.** The state filter is shared by all boards. The group and actor filters
  are kept per board directory, because groups and actors differ between boards; one that no longer
  exists on the board counts as "all". Collapsed groups are kept per board and group. All of these
  are panel atoms with `persist: 'plugin'`. Search is kept only for the current run.
- **Layout.** Each group with visible tasks is a Collapsible titled `<prefix> · <name>`, with its
  count, in board order. Tasks keep board order. A task whose group the board does not list goes
  under "Ungrouped". Each row shows:
  - the id and title;
  - the state badge;
  - `requires review`;
  - the issue badge (`#N` for the board's own repo, else `owner/repo#N`);
  - the commit count;
  - the TUI's actor tag;
  - for blocked tasks, what they wait on.
- **Empty states.** An empty board explains how to add tasks and hides the filters. On a board where
  every task is done, the default filter shows "All tasks are done" with a button to show them all.
  Any other empty result offers "Clear filters".
- **Size.** At most 200 rows are drawn, with a note to narrow the filters when more match. This
  keeps a large board inside the render limits.

## Consequences

- Filtering is instant and costs nothing on the board, and the worker stays a thin CLI adapter.
- The answer grows with the board: about 270 bytes per task with a short description, and 700 with
  a full 300-character one. That reaches the 1 MiB answer limit at somewhere between about 1,500
  and 4,000 tasks. A board that large would need filtering in the worker (`dispatch list [group]`)
  or paging.
- Tests and check scenarios use output recorded from both Dispatch builds (`src/fixtures.ts`),
  parsed by the same code the worker runs. A change in Dispatch's JSON shows up as a failing
  fixture, not a silently wrong board.
- The panel is read-only. Lifecycle and task actions, and an inspector with the full description,
  history and dependencies, are DO-05. Making the issue badge open the issue belongs there or in DO-06.
