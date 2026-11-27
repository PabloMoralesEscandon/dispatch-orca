# 0003. Task state changes only through Dispatch commands

- **Status:** Accepted
- **Date:** 2026-11-16

## Context

The idea was to drive task state from Orca's `agent.status.changed` event and its
`mainAgent.outcome`. The DO-02 spike ([`docs/spike-worker.md`](../spike-worker.md), section 4)
showed on Orca 1.4.256 that it cannot carry that weight:

**Reliable signals**
- `working` arrives within about 0.5 s of a prompt.
- An interrupt arrives as `done` with `outcome: "cancellation"`.

**Missing or ambiguous signals**
- A normal finish is a bare `done` with no outcome, the same as an idle agent before its first prompt.
- A codex API error left the agent `working` with no further event.
- Removing a worktree killed four agents and produced no final event for any of them.

**Noise and quirks**
- 116 of 130 events repeated the previous state for the same pane.
- Events arrive for every agent in every repo.
- Event `workspaceId` is `<repoId>::<path>`, but `workspace.list` returns `identity:wt2:local:<instance>`.
- A stopped worker is started to receive an event, so delivery itself is dependable.

## Decision

- A task changes state only through a Dispatch command:
  - the agent runs `dispatch finish <id>` as part of its brief;
  - the user reviews with `dispatch review`;
  - the user acts explicitly from the panel (start, unassign, finish on the agent's behalf).
- `agent.status.changed` is a **progress hint** shown in the panel. It never changes `dispatch.json`.
  The worker:
  - ignores events for terminals and workspaces it did not launch;
  - matches events to Dispatch workspaces by worktree **path**, not by id string;
  - drops repeats, keyed on `(paneKey, state, mainAgent.state, mainAgent.outcome, mainAgent.stateStartedAt)`;
  - shows `working`, `blocked`/`waiting`, `done` (meaning idle, not finished) and `cancellation` as agent state next to the task.
- A **periodic check** covers what events miss. For each task in `doing` with a recorded terminal,
  the worker reads `orca terminal show --terminal <id> --json` and `orca worktree list --json`, and
  flags the task as needing attention when:
  - the terminal or worktree is gone (dead);
  - it has been `working` with no output (`lastOutputAt`) for longer than a threshold (stalled);
  - the agent is idle (`done`) while the task is still `doing` (did not finish).
- `workspace.removed` triggers the same check at once for tasks in that workspace.
- A run that starts needing attention, or gets one of these flags, raises one desktop notification
  per change (AG-04). On did not finish the panel offers Finish (the Dispatch command, as `user`)
  or sending the agent back with `orca terminal send`; sending back types text to the agent and
  never changes task state, so the agent still finishes the task itself.

## Consequences

- Board state stays correct even when Orca's status is wrong or missing. A bad event can at worst
  produce a wrong hint, never a wrong task state.
- The agent's brief must tell it to run `dispatch finish`. An agent that forgets leaves its task
  in `doing`, and the "idle while doing" flag puts it in front of the user.
- "Attention" is plugin-side, derived state. It lives in plugin storage or memory, not in
  `dispatch.json`.
- The check runs a few CLI calls per active task. Keep the interval coarse (tens of seconds) and
  skip it while no tasks are in `doing`.
- `blocked` and the outcomes `failure`, `superseded`, `interruption` and `unconfirmed` were not
  observed in the spike. Handle them as hints, and confirm their behaviour when DO-08 tests them.
