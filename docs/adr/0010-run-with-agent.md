# 0010. Run with agent: one synchronous request that launches or rolls back

- **Status:** Accepted
- **Date:** 2026-11-17
- **Decides:** issue #7 (DO-07)

## Context

DO-07 runs a ready task with an Orca agent. The task gets an Orca worktree linked to its issue,
Dispatch records the worktree and starts the task as the agent, and the agent starts with a
brief. ADR 0002 says to do this through the orca CLI. ADR 0003 says the agent finishes the task
itself. ADR 0009 says the worktree carries the task's issue.

The following was checked on 2026-11-17 against Dispatch master (6cf4823, built into a temp
dir) and Orca 1.4.256. The live runs used a scratch board and a scratch repo, which was
registered in Orca for the test and removed afterwards.

**Dispatch**
- `workspace adopt <task> --actor <a> --path <dir> [--sequence] [--external <tool>:<id>] --json`
  refuses unless the task is ready and unassigned.
  - It answers the workspace envelope. With `--sequence`, `workspaces[0]` carries
    `sequence_tasks` and `review_gate`.
  - `start --actor <a>` works for any actor name. No `agent create` is needed. The actor must
    match the workspace's actor (`workspace_owner_mismatch`).
- `unassign <task> --actor user` takes a `doing` task back to `ready`.
- `workspace remove` refuses while the task is `doing` (`invalid_state`). On an adopted record it
  clears only the record.
- `--external` takes an id part of at most 200 printable ASCII characters with no space.
  - An Orca worktree id is `<repo id>::<path>`, so a long path or a path with a space is refused
    with `invalid_external_id`. The scratchpad path used for recording was long enough to trip
    this.
- The installed build (ba42f53) has no `workspace adopt`.
  - `workspace adopt … --json` prints the workspace usage, which lists `workspace create` but not
    `adopt`, and exits 1. The board is unchanged.
  - `dispatch workspace --help` prints the same text in about 4 ms.

**Orca**
- `orca worktree create … --json` answered in about 1 s on a repo with no setup script.
  - `result.worktree` has `id`, `path`, `branch` (`refs/heads/…`), `displayName` and
    `identity.key` (`wt2:local:<instance>`).
- `orca agent launch --agent claude --surface terminal --worktree id:<id> --prompt <brief>
  --json` answered in under 1 s.
  - The answer was `outcome: {kind: "terminal", handle}` and
    `prompt: {delivery: "submit", outcome: "handed-to-terminal"}`.
  - The terminal showed the whole multi-line brief as one message, and claude answered it.
- `orca terminal close --terminal <handle>` on that agent's terminal answered `runtime_error:
  tab_not_found`, yet it had stopped the agent.
  - `terminal show` then reported `connected: false`, `orphaned: true`.
  - On plain shells, the same command answered `ptyKilled: true`. With `--tab` it answered
    `ptyKilled: false` and left the shell connected.
- `orca worktree rm --worktree id:<id> --delete-branch` removes a clean, fresh worktree and its
  branch. On a worktree with an untracked file it refuses (`runtime_error`) and leaves it.
- Errors come back as `ok: false` envelopes with codes such as `selector_not_found`,
  `repo_not_found` and `invalid_argument` (`Unknown TUI agent "…"`).
- No command lists the agent kinds Orca can launch.
  - `agents.list` is the running agents of the focused workspace. `account list` lists accounts.
- **`plugin.request` waits at most 120 s**, and so does `orca plugin dev request --timeout-ms`.
  An idle worker can be stopped (plugin authoring guide).

## Decision

**One request, `task.run { dir, repoId, id, agent, sequence? }`, runs the whole flow in the
worker** (`src/run-task.ts`). It answers when the agent has its brief, or when everything it did
has been undone. Nothing keeps running in the background after the answer, so a stopped worker
can never leave a half-done run.

1. **Check, before anything is created.** The checks run in this order:
   - the id and the agent (`claude` or `codex`);
   - `dispatch show <id>`: the task must be `ready`, unassigned and without a workspace;
   - `dispatch workspace --help` must list `workspace adopt`, or the answer is
     `adopt_unsupported` ("Update Dispatch …");
   - `orca repo list` must have the repo;
   - the board's `repo_path` must be that repo.

   A missing binary shows up here as `not_installed` or `orca_not_found`, with the setting to fix.
2. `orca worktree create --repo id:<repo> --name <agent>-<task> --no-parent [--issue N | --reference
   URL]`, planned by `worktreeCreateArgs`. Then `orca reference add <url>` when the plan says so
   (ADR 0009).
3. `dispatch workspace adopt <task> --actor <agent> --path <worktree> [--sequence] --external
   orca:<worktree id>`.
   - When the worktree id does not fit Dispatch's rule, the external id is
     `orca:<identity key>`, which is also an Orca selector.
   - If neither fits, there is no external id. DO-08 matches by path anyway (ADR 0003).
4. `dispatch start <task> --actor <agent>`.
5. `orca agent launch --agent <agent> --surface terminal --worktree id:<id> --prompt <brief>`.
   - The outcome must be a terminal. The brief counts as confirmed only if `prompt.outcome` is
     `handed-to-terminal`.
   - *Amended by AG-10 (2026-11-25):* any other prompt outcome, or none, no longer fails the run.
     The agent is already running, so nothing is rolled back. The run is kept with
     `prompt.confirmed: false`, the worker logs the outcome, and the panel shows "Brief not
     confirmed: check the agent's terminal" with an Open terminal button. That button calls
     `terminal.switch { handle }`, which runs `orca terminal switch --terminal <handle>`.
   - The host's `agent.launch` is not used (ADR 0002).

**Rollback.** On a failure at any step, what was done is undone newest first. Every rollback
step runs and reports itself, so the answer lists what was undone and what was left:
- **close the agent's terminal:** `terminal close`. If that errors, `terminal show` with
  `connected: false` counts as closed;
- **unassign:** `dispatch unassign <task> --actor user`, because the panel acts as `user`
  (ADR 0008);
- **unadopt:** `dispatch workspace remove <workspace>`;
- **remove the worktree:** only if this run created it, it is not the repo itself, and
  `git status --porcelain` there prints nothing. Then `orca worktree rm --worktree id:<id>
  --delete-branch`. A worktree with changes is left in place, and the answer says so.

**Timeouts fit the 120 s request:** worktree create gets 75 s, agent launch 35 s, and every
other call is far below that. If create times out, the error says the worktree may still
appear. Its id is unknown, so it cannot be rolled back.

**The brief** (`agentBrief`) is self-contained:
- the task's title, description (up to 4,000 characters) and issue;
- the worktree and branch;
- the board directory and the exact dispatch command, spelled out once. This is the plugin's own
  `dispatchPath`, so the agent and the plugin use the same build;
- that the task is already started;
- the protocol: read the task, do the work, commit on the branch, never push or open a PR,
  `dispatch commit add`, `dispatch finish --actor <agent>`, and stop if review is needed;
- Dispatch's critical rules (state only through the CLI; never read or edit `dispatch.json`;
  `--actor <agent>` on every change) and the absolute path of the board's AGENTS.md, to read
  before planning or creating tasks. The worktree is outside the board directory, so the agent
  never loads that file on its own (AG-05);
- for a sequence, the chain with titles, where it stops for review, and how to start each next
  task.

**Sequence.** On a no-review task with dependents, the panel offers "Whole sequence". It passes
`--sequence` to adopt, and Dispatch decides the chain. The plugin starts only the first task; the
agent starts each next one, as Dispatch's own protocol says.

**After a run.**
- The run (`AgentRun`: worktree, workspace, external id, terminal handle, chain, prompt delivery)
  is kept in plugin storage under `runs`, keyed by `<dir>\n<task>` and capped at 100 entries.
  DO-08 follows its terminal from there. This adds the `storage:own` capability.
- The board is read again and `board.changed` is posted, after a failed run too.

**In the panel** (`src/run-panel.tsx`):
- The inspector of a ready, unassigned task with no workspace shows "Run with an agent". It has an
  agent picker (remembered) and Run, whose tooltip lists the commands.
- While the request runs, the step the worker posts (`run.progress`) is shown, and no second run
  can start.
- Afterwards the inspector shows where the agent works (worktree, branch, terminal, chain).
  Otherwise it shows the error with the step and command that failed, and each rollback step
  marked "undone" or "left".
- If the worker never answered, the panel says the run may still be going.

## Consequences

- One click gives a worktree linked to the issue, a running agent that has its brief, and the
  task in `doing` under the agent's name. This was verified live with claude on a scratch board.
  The rollback was also verified live on the real Dispatch and Orca, for a failed start and for
  a failed launch of a sequence.
- A run never leaves Dispatch half-changed without saying so. The one case it cannot clean up is
  an Orca create that times out.
- Once the agent has its brief, the plugin changes nothing more: the agent moves the task on with
  `dispatch` commands (ADR 0003), and DO-08 watches it.
- A slow repo setup can exceed 75 s and fail the run. If that happens in practice, revisit: pass
  `--setup skip` and run setup separately, or split the request so the worker reports its result
  through storage.
- The agent list is fixed (claude, codex). Revisit when Orca exposes the agent kinds it can
  launch.
- Recorded output in `src/fixtures-run.ts` pins Dispatch's and Orca's shapes, including the one
  real launch. The stub `orca` replays it per command.
