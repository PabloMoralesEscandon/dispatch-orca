# 0002. Create worktrees and launch agents through the orca CLI

- **Status:** Accepted
- **Date:** 2026-11-16

## Context

The plugin host API (1.5) has no method to create a worktree or link an issue, and its
`agent.launch` method takes a `prompt`. The DO-02 spike
([`docs/spike-worker.md`](../spike-worker.md), sections 2 and 3) found on Orca 1.4.256:

- **Worktrees and issues:** from the worker, `orca worktree create --repo id:<id> --name <n>
  --issue <N> --no-parent --setup skip --json` and `orca reference add <url> --worktree id:<id>`
  both work, with no `ORCA_*` environment and cwd `/`.
- **Host `agent.launch` with a prompt:** the agent CLI starts, but the prompt never arrives. This
  happened 3/3 times, for both claude and codex. Orca logs `the prompt did not reach <terminal>:
  agent_launch_terminal_not_running_agent`, while the call still resolves successfully.
  The report is in [`docs/upstream/orca-agent-launch-prompt.md`](../upstream/orca-agent-launch-prompt.md).
- **CLI launch:** `orca agent launch --agent <a> --surface terminal --worktree id:<id> --prompt <p>
  --json` delivers the prompt (`prompt.outcome: handed-to-terminal`). Claude answered it and codex
  received it.
- **Locating `orca`:** the worker's PATH does not include
  `/Applications/Orca.app/Contents/Resources/bin`. `orca` was found only through a Homebrew symlink.
  The worker's `process.execPath` is the Orca helper inside the same app bundle.

## Decision

- The worker creates worktrees, links issues and launches agents by running the `orca` CLI with
  `--json`:
  - `orca worktree create … --issue <N> --no-parent --json`
  - `orca reference add … --json`
  - `orca agent launch … --prompt … --json`
  - *Since AG-12 (ADR 0010):* Run with agent starts the agent with `orca worktree create … --agent
    <a> --surface terminal --json`, as the worktree's first tab, and types the brief with `orca
    terminal send … --enter --wait-submit <s> --json` once the task is started. Still the CLI.
- It does not use the host `agent.launch` method.
- The `orca` binary is resolved from the Orca app bundle, not from PATH:
  `path.resolve(process.execPath, '../../../../../Resources/bin/orca')` on macOS, checked with
  `existsSync`. PATH is used only as a fallback, with a clear error in the panel when neither works.
- To give an already-running agent more work, use `orca terminal send --terminal <id> --text <p>
  --enter --wait-submit <s> --json`.

## Consequences

- One mechanism, the CLI with `--json`, for both Dispatch and Orca. Errors come back as `error.code`
  values that the worker can branch on.
- The plugin depends on the CLI's flags and JSON shapes, which are less formally versioned than
  the host API. Parse defensively, and pin behaviour with tests that use recorded CLI output.
- The app-bundle path derivation is macOS-specific. Linux and Windows packaging need their own
  rule before the plugin supports them.
- The plugin does not need the `agent:launch` capability while this ADR stands, which means one
  less grant for the user to approve.
- **Revisit** when Orca fixes prompt delivery for host `agent.launch`. Re-run `spike.launch` from
  `spike/`; the host method is preferable because it returns a typed `terminalId` without a
  process spawn.
