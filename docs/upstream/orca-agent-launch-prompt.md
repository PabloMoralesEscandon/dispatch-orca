# Bug report draft: plugin host `agent.launch` drops `prompt` and still reports success

> Ready to file with Orca (github.com/stablyai/orca). **Not filed yet.** Evidence is in
> [`docs/spike-worker.md`](../spike-worker.md), section 3. Decision taken because of it:
> [ADR 0002](../adr/0002-orca-cli-for-worktrees-and-agents.md).

## Summary

From a `trusted-worker` plugin, `orca.host.call('agent.launch', { workspaceId, agent, prompt })`
starts the agent CLI in a new terminal and resolves `{ terminalId }`, but the `prompt` is never
sent. About 150 ms later Orca writes this to the plugin's log:

```
agent.launch: the prompt did not reach <terminalId>: agent_launch_terminal_not_running_agent
```

The worker is not told: the call has already resolved successfully. The agent sits at an empty
input box. The CLI equivalent, `orca agent launch --prompt`, delivers the same prompt fine on the
same machine and into the same worktree.

## Versions

- Orca 1.4.256 (desktop app, macOS), plugin host API 1.5 (`pluginApi: 1`)
- macOS 26.6.2 (25G83), Apple silicon
- Worker runtime: `Orca Helper` with `ELECTRON_RUN_AS_NODE=1`, Node v24.22.1
- Agents: Claude Code 2.1.325, codex-cli 0.153.4
- Plugin loaded as a dev folder (`orca plugin dev load`), approved with `agent:launch`

## Reproduce

1. Minimal plugin. Manifest:

   ```json
   {
     "manifestVersion": 2,
     "id": "launch-repro",
     "name": "Launch repro",
     "version": "0.0.1",
     "engines": { "orca": ">=1.4.248" },
     "execution": "trusted-worker",
     "pluginApi": 1,
     "main": "worker.ts",
     "capabilities": [{ "kind": "agent:launch" }, { "kind": "workspace:read" }]
   }
   ```

   `worker.ts`:

   ```ts
   import type { OrcaWorkerApi } from 'orca/worker'
   export default function activate(orca: OrcaWorkerApi): void {
     orca.panels.handle('launch', async (input) => {
       const { workspaceId, agent } = input as { workspaceId: string; agent: string }
       return orca.host.call('agent.launch', { workspaceId, agent, prompt: 'Reply with exactly PONG and stop.' })
     })
   }
   ```

2. Load the plugin: `orca plugin dev load <dir> --json`, then approve with the printed
   `--approve <fingerprint>`.
3. Get a workspace id. `workspace.list` (an `identity:wt2:local:<instance>` id) or a
   `<repoId>::<path>` id both reproduce it.
4. Launch:
   `orca plugin dev request <dir> launch --data '{"workspaceId":"<id>","agent":"claude"}' --json`.
   This also reproduces with `"agent":"codex"`.
5. Read the logs (`orca plugin logs local.launch-repro --json`) and look at the new terminal.

## Expected

- The agent starts and the prompt is submitted once the agent is ready, as the host API reference
  says: "a `prompt` is sent once the agent is ready".
- If it cannot be delivered, the call rejects, or the result reports prompt delivery, like the
  CLI's `prompt.outcome`. A success result should not hide a dropped prompt.

## Actual

- `agent.launch` resolves in about 25–30 ms with `{ terminalId }`.
- About 150 ms after the call, the plugin log shows
  `agent.launch: the prompt did not reach <terminalId>: agent_launch_terminal_not_running_agent`.
- The agent finishes starting up a moment later and waits at an empty prompt.
  `agent.status.changed` reports only `done` (idle).

It failed 3 times out of 3: claude twice (once with each workspace id format) and codex once.

| Launch (local time, 2026-11-16) | Agent | Result | Log line at |
|---|---|---|---|
| `term_9a41cf56…` | claude | `{ terminalId }`, prompt dropped | +~240 ms |
| `term_4a4637a2…` | codex | `{ terminalId }`, prompt dropped | +~160 ms |
| `term_5374fa87…` | claude | `{ terminalId }`, prompt dropped | +~150 ms |

The early "terminal not running agent" check suggests Orca decides whether the agent is running
before the agent process has started, so the prompt is dropped instead of waiting for readiness.

## Workaround

Either of these works from the same worker:

- **Launch through the CLI** (needs no plugin capability, because it is a child process):

  ```sh
  orca agent launch --agent claude --surface terminal --worktree id:<repoId>::<path> \
    --prompt 'Reply with exactly PONG and stop.' --json
  # result.prompt = { "delivery": "submit", "outcome": "handed-to-terminal" }
  ```

- **Launch without a prompt, then send it:**

  ```sh
  orca terminal send --terminal <terminalId> --text '<prompt>' --enter --wait-submit 10 --json
  # result.send.prompt.stages = ["input_accepted", "turn_started"]
  ```

## Related, smaller observations (separate issues if wanted)

- **Undocumented field:** `agent.status.changed` payloads include `worktreeId`, which the typings
  don't declare.
- **Mismatched ids:** the event's `workspaceId` (`<repoId>::<path>`) has a different format from
  `workspace.list` ids (`identity:wt2:local:<instance>`). `agent.launch` accepts both.
- **No final events for killed agents:** removing a worktree with running agents emits
  `workspace.removed` but no final `agent.status.changed` for the agents it kills.
