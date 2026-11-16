# DO-02 spike: what the plugin worker can actually do

Run on 2026-11-16 against Orca 1.4.256 (host API 1.5), macOS (darwin), from the branch
`do-02-worker-spike`. The experiment is a separate, branch-only dev plugin in [`spike/`](../spike)
(`local.dispatch-orca-spike`) so the real scaffold in `src/` stays untouched. Every probe is a
`orca.panels.handle` handler in [`spike/src/worker.ts`](../spike/src/worker.ts), called with
`orca plugin dev request spike <handler> --data '<json>'`. All live tests used the
`dispatch-orca` repo only. The single test worktree (`spike-do02-wt`) and its branch were removed
afterwards.

| # | Question | Answer |
|---|---|---|
| 1 | Can `activate()` use `child_process` to run `dispatch`, `orca`, `gh`, `git`? | **Yes.** You get the user's login PATH, but cwd is `/` |
| 2 | Can the worker create an issue-linked worktree with `orca worktree create --issue` and attach issues with `orca reference add`? | **Yes**, from cwd `/` with no `ORCA_*` env |
| 3 | Does host `agent.launch` with a `prompt` work for claude and codex? | **No.** The agent starts but the prompt is dropped (3/3 tries, both agents). Use `orca agent launch --prompt` through the CLI instead, which works |
| 4 | Is `agent.status.changed` (with `mainAgent.outcome`) reliable enough to drive task state? | **No, not on its own.** It's a good hint for *working* and *cancelled*, but there is no success outcome, failures go unreported, and killed terminals send no final event |

## Approvals granted

The repo owner allowed approving this worktree's plugins. One approval was made:

| When (UTC) | Plugin key | Approval fingerprint | Resulting consent fingerprint | Granted |
|---|---|---|---|---|
| 2026-11-16 11:32 | `local.dispatch-orca-spike` 0.0.1 (dev folder `spike/`) | `ap1-ec2eeae3ecddddbca8e49e9326638954` | `sha256-VzLZK2xr3wvv6W1+rYttOy43+f2+hSHD5mmpqj8URKs=` | execution `trusted-worker`; capabilities `storage:own`, `workspace:read`, `agent:read`, `agent:launch`, `terminal:read`; events `agent.status.changed`, `workspace.created`, `workspace.removed` |

The command was `orca plugin dev load spike --json --approve ap1-ec2eeae3ecddddbca8e49e9326638954`, as
Orca printed it. The main `dispatch-orca` plugin was not loaded or approved, and no other plugin was touched.

## 1. child_process from the worker: yes

`spike.env` runs from inside `activate()`'s handlers. The real worker reported:

| | Value |
|---|---|
| process | `/Applications/Orca.app/Contents/Frameworks/Orca Helper.app/Contents/MacOS/Orca Helper`, Node `v24.22.1`, `ELECTRON_RUN_AS_NODE=1` |
| **cwd** | **`/`** (read-only on macOS) |
| HOME | the user's home; `SHELL` **unset** |
| `ORCA_*` env | none |
| PATH | the user's login-shell PATH: `~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin`, `/usr/bin`, volta/asdf/fnm/mise/pnpm/bun shims, … It does **not** include `/Applications/Orca.app/Contents/Resources/bin` |
| `dispatch --help` | ok, 4 ms (`~/.local/bin/dispatch`) |
| `orca --version` | ok, `1.4.256`, 98 ms (found via the `/opt/homebrew/bin/orca` symlink into the app bundle) |
| `gh --version` / `gh issue view 2 --json …` | ok (authenticated with the user's `gh` login) |
| `git --version` | ok; `git rev-parse` from `/` fails with "not a git repository" (expected) |
| `dispatch status` from cwd `/` | **fails**: `could not acquire board lock: Read-only file system` |

Consequences:

- Always pass an explicit `cwd` (the board directory for `dispatch`, the worktree for `git`).
  Dispatch takes its lock in the current directory, so even read-only commands fail from `/`.
- Don't rely on `orca` being on PATH. It is here only because of a Homebrew symlink. Derive it from
  `process.execPath`, which lives inside the same app bundle.
- `orca plugin test` (`mountWorker`) also runs child processes, because it is plain Node. Only the
  `dev request` run above proves the real worker allows it.

```ts
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'
const run = promisify(execFile)

// <App>.app/Contents/Frameworks/Orca Helper.app/Contents/MacOS/Orca Helper -> <App>.app/Contents/Resources/bin/orca
const ORCA_BIN = path.resolve(process.execPath, '../../../../../Resources/bin/orca')

export default function activate(orca) {
  orca.panels.handle('board.status', async () => {
    const { stdout } = await run('dispatch', ['status'], { cwd: BOARD_DIR, timeout: 30_000 })
    return { text: stdout }
  })
}
```

There is one more gotcha. A handler's answer must be strict JSON, and a field left `undefined` makes
the request fail with `action_failed: … answered with a non-JSON value`. The spike wraps every answer
in `JSON.parse(JSON.stringify(x))`.

## 2. Worktree linked to an issue, and `orca reference add`: yes

`spike.worktree` ran, from the worker (cwd `/`, no Orca env):

```
orca worktree create --repo id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf --name spike-do02-wt --issue 2 --no-parent --setup skip --json
  -> ok in 1027 ms; worktree.id "2095c085…::/Users/…/workspaces/dispatch-orca/spike-do02-wt",
     linkedIssue: 2, linkedItems [{github issue 2}], baseRef refs/remotes/origin/main
orca reference add https://github.com/PabloMoralesEscandon/dispatch-orca/issues/1 --worktree id:<worktree.id> --json
  -> ok in 159 ms; references: issue 2 (selected) + issue 1; changes [{operation: add, changed: true}]
orca worktree rm --worktree id:<worktree.id> --force --delete-branch --json   (cleanup)
  -> ok in 2389 ms; removed: true; branch spike-do02-wt gone
```

The worker also heard `workspace.created` (about 30 ms after the create returned) and `workspace.removed`.

```ts
const create = JSON.parse((await run(ORCA_BIN, [
  'worktree', 'create', '--repo', `id:${repoId}`, '--name', name, '--issue', String(issue),
  '--no-parent', '--setup', 'skip', '--json'
], { timeout: 120_000 })).stdout)
const worktreeId = create.result.worktree.id            // "<repoId>::<path>"
await run(ORCA_BIN, ['reference', 'add', issueUrl, '--worktree', `id:${worktreeId}`, '--json'])
```

Notes:

- Pass `--no-parent`. Otherwise Orca infers a parent from cwd or caller context.
- Pass `--setup skip|run` explicitly.
- `worktree create` can also take `--agent claude --prompt …`, so one call covers "create and start".
  That route was not exercised here; the separate `orca agent launch` below was.

## 3. Host `agent.launch` with a prompt: no, the prompt is dropped. CLI launch: yes

`spike.launch` calls `orca.host.call('agent.launch', { workspaceId, agent, prompt })`. It returned
`{ terminalId }` in about 25 ms every time, and the agent CLI did start. But every time Orca logged, about 150 ms later:

```
agent.launch: the prompt did not reach term_9a41cf56…: agent_launch_terminal_not_running_agent   (claude)
agent.launch: the prompt did not reach term_4a4637a2…: agent_launch_terminal_not_running_agent   (codex)
agent.launch: the prompt did not reach term_5374fa87…: agent_launch_terminal_not_running_agent   (claude, 2nd id format)
```

`terminal.read` showed an empty input box (claude) and codex's own "Update available" screen. The
worker is **not told**: the call resolves successfully, and only `orca plugin logs` shows the drop.
This looks like an Orca bug, a race between "agent ready" detection and prompt delivery. It is
worth reporting to Orca.

Other observations on the host method:

- Both id formats are accepted: `identity:wt2:local:<instance>` (what `workspace.list` returns) and
  `<repoId>::<path>` (what events and the CLI use).
- Bad input fails fast: an unknown workspace gives `action_failed: selector_not_found`, and an unknown
  agent gives `invalid_params: agent: unknown agent`.

What works is the CLI, run from the worker:

```ts
const out = JSON.parse((await run(ORCA_BIN, [
  'agent', 'launch', '--agent', agent, '--surface', 'terminal',
  '--worktree', `id:${worktreeId}`, '--prompt', prompt, '--json'
], { timeout: 110_000 })).stdout)
// out.result.outcome.handle = terminal id, out.result.prompt = { delivery: 'submit', outcome: 'handed-to-terminal' }
```

- **claude** (CLI launch): got the prompt, answered `PONG`, and the status went working → done in about 2.5 s.
- **codex** (CLI launch): got the prompt and started working, then failed with an OpenAI 400
  (`'gpt-5.6-sol' model is not supported when using Codex with a ChatGPT account`). That is a local
  codex config problem, not Orca. Prompt delivery to codex is verified; a successful codex turn is not.
- The same worker can drive an already-running agent with
  `orca terminal send --terminal <id> --text <prompt> --enter --wait-submit 10 --json`. The reply
  carries `stages: ["input_accepted","turn_started"]`. This also rescues a terminal whose
  `agent.launch` prompt was dropped.

## 4. `agent.status.changed` as a driver of task state: not on its own

What was observed (all recorded in plugin storage by `spike.events`):

| Situation | Events seen |
|---|---|
| agent starts, idle | `done` / `mainAgent.done`, **no outcome**, 1–2 events |
| prompt submitted | `working` within about 50–500 ms |
| claude finishes normally | `done`, **`outcome` absent** (never `success`) |
| claude interrupted (Escape via `terminal send`) | `done` with **`outcome: "cancellation"`**, about 0.4 s after the key |
| codex errors (API 400) | stays **`working`**: no further event for more than 100 s, although the terminal title became "Codex ready" |
| codex stuck on its update screen | no events at all |
| worktree removed with 4 agents in it | `workspace.removed` only; **no final status** for any of the killed agents |
| worker stopped (`orca plugin restart`), then an agent changes state | Orca **starts the worker** for the event and delivers it (activated about 90 ms after the event, first event 1 ms later) |

The events also carry noise and quirks:

- **Repeats:** 116 of 130 recorded events repeated the previous state for the same pane (mostly
  title-spinner updates). Dedupe on `(paneKey, state, mainAgent.state, mainAgent.outcome, mainAgent.stateStartedAt)`.
- **Global scope:** events arrive for every agent in every repo, including this very session. Filter by `workspaceId`/`terminalId`.
- **Different ids:** `workspaceId` is `<repoId>::<path>`, but `workspace.list` returns
  `identity:wt2:local:<instance>`. Map them by `path`.
- **Undocumented field:** payloads carry `worktreeId` (same as `workspaceId`), which is not in the typings.
- **`agents.list` is scoped:** it only covers the *focused* workspace, so it cannot reconcile agents in background worktrees.
- **Not verified:** `blocked` (agents ran with bypass permissions), and the outcomes `failure`,
  `superseded`, `interruption`, `unconfirmed`. None were emitted in this run.

So events can move a task to *in progress* (`working`) and detect *cancelled*. A bare `done` only
means "the agent is idle", which also happens before the first prompt and after an error. Failures
and killed terminals produce no event. Recommended use:

```ts
const last = new Map<string, string>()
orca.events.on('agent.status.changed', async (e) => {
  const task = await taskForTerminal(e.terminalId)            // our own terminalId -> task map
  if (!task) return
  const key = [e.state, e.mainAgent?.state, e.mainAgent?.outcome, e.mainAgent?.stateStartedAt].join('|')
  if (last.get(e.paneKey) === key) return                     // drop repeats
  last.set(e.paneKey, key)
  if (e.state === 'working') await markRunning(task)          // hint: dispatch start was already called
  else if (e.mainAgent?.outcome === 'cancellation') await markStopped(task)
  else if (e.state === 'done' || e.state === 'blocked') await markNeedsAttention(task) // never "finished"
})
orca.events.on('workspace.removed', (e) => reconcileWorkspace(e.workspaceId))
```

The authoritative "finished" signal should be explicit: the agent runs `dispatch finish <id>`
(Dispatch's existing workflow), or a person reviews it. A periodic reconcile with
`orca terminal show --terminal <id> --json` (fields `connected`, `title`, `lastOutputAt`,
`agentIdentity`) catches agents that died or stalled without an event.

## Could not verify

- **A successful codex turn.** The local codex is 0.153.4 with a model that this ChatGPT account
  rejects, and an update prompt in front. This needs fixing in the user's codex config; it was not
  changed here.
- **The `blocked` state and the outcomes `failure`, `superseded`, `interruption`, `unconfirmed`.**
  None occurred in this run.
- **Whether the `agent.launch` prompt drop is a race or always happens.** It was 3/3 here, and the
  CLI path in the same Orca works. Re-test on the next Orca release and report it upstream.
- **SSH or remote hosts.** Everything ran on the local host.
- **Type-checking (`npx tsc`).** Node/npx are not on this machine's shell PATH.
  `orca plugin test spike` passes, and the real worker loads and runs the file.

## Recommendation for DO-01

**Option A, CLI-backed.** Nothing found here blocks it. The worker can run `dispatch`, `orca`, `gh`
and `git` with the user's PATH and credentials, so there is no reason to port Dispatch's board
logic into TypeScript. To build on that:

1. Run `dispatch` with an explicit `cwd` (the board directory) and parse `--json` output
   (PabloMoralesEscandon/Dispatch#2, #3).
2. Create worktrees and start agents through the `orca` CLI (`worktree create --issue`,
   `reference add`, `agent launch --prompt`), resolving the binary from `process.execPath`. Use the
   host `agent.launch` only after Orca fixes prompt delivery, or launch without a prompt and then
   `orca terminal send`.
3. Treat `agent.status.changed` as a progress hint (deduped, filtered to the plugin's own
   terminals). Let `dispatch finish`/`review` and a reconcile loop decide the final task state.
