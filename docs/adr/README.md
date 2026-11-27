# Architecture decision records

Each record states one decision, why it was made and what follows from it. Records are not
edited once accepted; a later record supersedes an earlier one and both say so.

| ADR | Title | Status | Date |
|-----|-------|--------|------|
| [0001](0001-cli-backed-architecture.md) | CLI-backed architecture: Dispatch stays the backend | Accepted | 2026-11-16 |
| [0002](0002-orca-cli-for-worktrees-and-agents.md) | Create worktrees and launch agents through the orca CLI | Accepted | 2026-11-16 |
| [0003](0003-task-state-only-through-dispatch.md) | Task state changes only through Dispatch commands | Accepted | 2026-11-16 |
| [0004](0004-dispatch-is-the-board.md) | Dispatch is the plugin's board, not Orca's orchestration tasks | Accepted | 2026-11-16 |
| [0005](0005-board-binding.md) | Bind repos to boards in a setting; find the focused repo through the orca CLI | Accepted | 2026-11-16 |
| [0006](0006-board-refresh.md) | Refresh the board by watching dispatch.json, with a slow re-arm from the panel | Accepted | 2026-11-16 |
| [0007](0007-board-view.md) | The board view: one full read, filtered in the panel with the TUI's rules | Accepted | 2026-11-16 |
| [0008](0008-panel-actions.md) | Panel actions: one Dispatch mutation with --json each, as actor `user` | Accepted | 2026-11-16 |
| [0009](0009-issue-links.md) | GitHub issue per task: linked through Dispatch, opened from a press, passed to the worktree | Accepted | 2026-11-17 |
| [0010](0010-run-with-agent.md) | Run with agent: one synchronous request that launches or rolls back | Accepted | 2026-11-17 |
| [0011](0011-ci.md) | CI: the orca CLI from Orca's Linux .deb, and tests that cannot reach a real dispatch or orca | Accepted | 2026-11-17 |
| [0012](0012-board-editor.md) | The board in the main area: a `.dispatch` board file and a custom editor drawn by a DOM stand-in for `orca` | Accepted | 2026-11-27 |

Evidence for these decisions: [`docs/spike-worker.md`](../spike-worker.md) (DO-02, issue #2).

New record: copy the format (Title, Status, Date, Context, Decision, Consequences), take the next
number, and add a row here.
