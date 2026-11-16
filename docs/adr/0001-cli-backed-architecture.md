# 0001. CLI-backed architecture: Dispatch stays the backend

- **Status:** Accepted
- **Date:** 2026-11-16
- **Decides:** issue #1 (DO-01), option A

## Context

Dispatch (PabloMoralesEscandon/Dispatch) is a C CLI whose board lives in `dispatch.json`. It
already has locking, state invariants and tests. Issue #1 offered two ways to bring it into Orca:

- **A. CLI-backed:** the plugin worker runs `dispatch … --json`.
- **B. Native TypeScript port:** the board lives in plugin storage (`storage:own`). This duplicates
  Dispatch's logic and stops the CLI and the plugin sharing a board.

Option A only works if a plugin worker can run child processes. The DO-02 spike
([`docs/spike-worker.md`](../spike-worker.md), section 1) verified this on Orca 1.4.256:

- A `trusted-worker` runs `dispatch`, `orca`, `gh` and `git` through `node:child_process`, with
  the user's login-shell PATH and credentials.
- Its working directory is `/`, which is read-only on macOS. `dispatch status` run from there
  fails with `could not acquire board lock: Read-only file system`.

## Decision

- `dispatch.json` stays the single source of truth for tasks, groups, dependencies and workspaces.
- The plugin worker reads and changes the board only by running the `dispatch` CLI:
  - always with `--json`, parsing the result;
  - always with an explicit `cwd` set to the board directory, never the worker's default.
- There is no TypeScript port of Dispatch's logic. Plugin storage holds only plugin-side data,
  such as the binding from an Orca project to a board directory, UI preferences and caches.

### Mapping from Dispatch to Orca

| Dispatch | Orca |
|---|---|
| agents and runners (codex, claude, opencode), `run.sh`, session IDs, resume | `orca agent launch` and the `agent.status.changed` event (see [0002](0002-orca-cli-for-worktrees-and-agents.md), [0003](0003-task-state-only-through-dispatch.md)); Orca owns sessions |
| `workspace create` (git worktree) | `orca worktree create --issue`, recorded in Dispatch with `workspace adopt` (see [0002](0002-orca-cli-for-worktrees-and-agents.md)) |
| ncurses TUI | Orca sidebar panel (components) |
| `dispatch.log` | the panel's logs view |
| task lifecycle (`start`, `finish`, `review`) | unchanged: Dispatch commands (see [0003](0003-task-state-only-through-dispatch.md)) |

## Consequences

- The CLI and the Orca plugin share a board. A task started from a terminal shows up in the
  panel and the other way round, and Dispatch's existing tests keep guarding the logic.
- The plugin needs the `dispatch` binary on the Orca host. A missing or too-old binary must be
  detected and explained in the panel (DO-03).
- Depends on Dispatch work:
  - PabloMoralesEscandon/Dispatch#2: JSON output for agents, workspaces and log.
  - PabloMoralesEscandon/Dispatch#3: a JSON result for mutating commands.
  - PabloMoralesEscandon/Dispatch#4: `workspace adopt`, to register a worktree created outside Dispatch.
- Every board read runs a process. It is cheap (`dispatch --help` took 4 ms in the spike), but the
  panel should cache results and refresh on change rather than poll in tight loops.
