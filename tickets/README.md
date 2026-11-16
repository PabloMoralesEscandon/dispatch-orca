# dispatch-orca tickets

These are drafts. File them on GitHub once this repo has a remote.

| ID | Pri | Title | Depends |
|----|-----|-------|---------|
| DO-01 | P0 | Decide the architecture: Dispatch CLI as backend, or a native port | - |
| DO-02 | P0 | Spike: what the plugin worker can actually do | - |
| DO-03 | P1 | Bind an Orca project to a Dispatch board | DO-01, DO-02 |
| DO-04 | P1 | Board panel: tasks grouped by group, with filters | DO-03 |
| DO-05 | P1 | Task inspector and lifecycle actions | DO-04 |
| DO-06 | P1 | GitHub issue per task | Dispatch #1 |
| DO-07 | P1 | Run a task with an Orca agent | DO-02, DO-05, Dispatch #4 |
| DO-08 | P2 | Track agent progress on tasks | DO-07 |
| DO-09 | P2 | Workspaces view | DO-07 |
| DO-10 | P3 | Logs view and status bar item | Dispatch #2, DO-04 |
| DO-11 | P2 | Tests, CI and release | - |

## Related Dispatch issues (PabloMoralesEscandon/Dispatch)
- #1 Link a GitHub issue to a task (P1)
- #2 JSON output for agents, workspaces and log (P1)
- #3 JSON result for mutating commands (P1)
- #4 Register a worktree created outside Dispatch (P1)
- #5 Create a task from a GitHub issue (P2)
- #6 Warn when a task and its linked issue disagree (P2)
- #7 Document unassign and repo show/set (P3)
