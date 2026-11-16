# 0004. Dispatch is the plugin's board, not Orca's orchestration tasks

- **Status:** Accepted
- **Date:** 2026-11-16

## Context

Issue #1 asked what the plugin adds on top of Orca's built-in orchestration tasks
(`orca orchestration task-*`) and the tasks view (`view.tasks`, `workspace.openBoard`), so that it
does not build a second, competing task list.

As of Orca 1.4.256, orchestration tasks:
- belong to a coordinator's orchestration **Run**;
- take a spec, an optional parent and `--deps` within that Run;
- move through `pending`, `ready`, `dispatched`, `completed`, `failed` and `blocked`.

They are built for one coordinating agent handing work to supervised workers. They have none of
the following, all of which a Dispatch board has:
- a GitHub issue link per task;
- groups;
- a review or proposal step (`reviews`, `proposed`, `review`);
- a board that persists across Runs;
- a store shared with a CLI outside Orca.

ADR [0001](0001-cli-backed-architecture.md) keeps `dispatch.json` as the source of truth.
Evidence: [`docs/spike-worker.md`](../spike-worker.md).

## Decision

- The plugin's board is the Dispatch board. For now the plugin does not create, mirror or read
  Orca orchestration tasks.
- It does not open or feed Orca's tasks view as its board; the plugin's sidebar panel is the board UI.
- What the plugin uses from Orca is execution, not planning: worktrees, issue references, agent
  launch, terminals and status events (ADRs [0002](0002-orca-cli-for-worktrees-and-agents.md) and
  [0003](0003-task-state-only-through-dispatch.md)).

## Consequences

- There is one task list per project, Dispatch's. That avoids two sources of truth drifting apart.
- Users who also use Orca orchestration Runs will see those tasks separately from the Dispatch board.
  The panel should not try to reconcile the two.
- The plugin forgoes Orca's built-in tasks UI and builds its own panel (DO-04, DO-05).
- **Revisit** if orchestration tasks gain issue links and board-level dependencies that persist
  outside a single Run. At that point, mirroring Dispatch tasks into them, or reading from them,
  may cost less than a separate panel.
