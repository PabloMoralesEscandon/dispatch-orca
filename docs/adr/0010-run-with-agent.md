# 0010. Run with agent: one synchronous request that launches or rolls back

- **Status:** Accepted
- **Date:** 2026-11-17
- **Decides:** issue #7 (DO-07)
- **Amended:** 2026-11-25 by AG-10 (a brief Orca does not confirm keeps the run); 2026-11-26 by
  AG-12, issue #36 (the agent is the worktree's first tab; the brief is sent after `start`);
  2026-11-27 by AG-08, AG-09 and AG-11, issue #23 (harnesses come from `orca agent installed`;
  verified live end-to-end with `antigravity` on Orca 1.4.278); 2026-12-02 by AG-13, issue #61
  (the brief waits until the agent is ready, and one lost at `input_accepted` is sent once more)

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

**Orca, checked for AG-12 on 2026-11-26** (Orca 1.4.256, throwaway worktrees of this repo, all
removed afterwards; the output is in `src/fixtures-run.ts`):
- A worktree made with `worktree create` and then `agent launch` has two tabs: an empty shell
  "Terminal 1" (which the workspace opens on) and the agent. This task's own worktree had exactly
  that.
- `orca worktree create … --agent claude --surface terminal --json`, with no `--prompt`, answered in
  about 1 s with the agent as the worktree's only tab (`terminal list`: one terminal, "Claude Code",
  `agentIdentity: claude`).
  - `result.launch.outcome` is `{kind: "terminal", handle}`. The help says an older host answers
    `result.agentTerminalHandle` instead.
  - With `--agent nosuchagent` it answered `invalid_argument` (`Unknown TUI agent`) and created
    nothing.
- `orca terminal send --terminal <handle> --text <text> --enter --wait-submit <s> --json` types a
  prompt into a running agent (bracketed paste, so a multi-line text is one message) and reports
  `result.send.accepted` and `result.send.prompt.stages`:
  - claude, sent right after create: `["input_accepted", "turn_started"]` in 2.5 s. Orca waited for
    the TUI; claude answered. Sent a few seconds later, the same.
  - claude busy with an earlier prompt, `--wait-submit 2`: `["input_accepted"]` and a warning that
    no turn start was seen.
  - codex showing its update dialog: `ok: false`, `agent_prompt_blocked`. The text sat unsubmitted
    in codex's input box; a `--retry-request` after dismissing the dialog answered
    `operation_unknown` and did not resend.
  - a plain shell: `["input_accepted"]`, `observation: "unsupported"`.
  - a closed terminal: `ok: false`, `terminal_not_writable`; `terminal show` then says
    `connected: false`.
- `orca terminal close` on the first-tab agent answered `ptyKilled: true` (unlike the
  `tab_not_found` seen for an `agent launch` terminal, which the rollback still handles).
- The real worker code (`runTask`, run with Orca's bundled Node on a scratch board bound to this
  repo) then:
  - ran a one-line task with claude: one tab, the whole brief as one message, `turn_started`
    about 4 s after the run began, and claude ran `dispatch show` and answered;
  - with a `dispatch` wrapper that refused `start`: closed the agent's terminal, removed the
    workspace record and the worktree and its branch, and left the task `ready`.

**Orca, checked for AG-11 on 2026-11-27** (Orca 1.4.278 and Dispatch 0.1.0, throwaway worktrees of
this repo on a scratch board, all worktrees and branches removed afterwards; the output is in
`src/fixtures-run.ts`):
- `orca agent installed --worktree id:<repo>::<path> --json` listed `antigravity` ("Antigravity")
  alongside `claude`, `claude-agent-teams`, `codex` and `cursor` (recorded in
  `src/fixtures-harnesses.ts`).
- `orca worktree create … --name antigravity-PR-01 --no-parent --agent antigravity --surface
  terminal --json` answered in ~1.1 s with `createdWithAgent: "antigravity"`,
  `result.launch.outcome: { kind: "terminal", handle, paneKey }`, and Antigravity as the worktree's
  single tab (`terminal list`: 1 terminal). With Orca's `gitUsername` set, the branch came back as
  `refs/heads/PabloMoralesEscandon/antigravity-PR-01`, which `parseCreatedWorktree` strips to
  `PabloMoralesEscandon/antigravity-PR-01` and passes into the brief.
- `orca terminal send --terminal <handle> --text <brief> --enter --wait-submit 25 --json` answered
  in ~1.9 s with `accepted: true`, `provider: "antigravity"`, `observation: "supported"`,
  `stages: ["input_accepted", "turn_started"]`, and `submit: { pastedAt, enteredAt }`: confirmed
  with no harness-specific handling.
- `orca terminal show` reported `connected: true`, `writable: true`, `agentIdentity: "antigravity"`
  and `title: "Terminal 1"` (health checks and stale-handle re-attachment match `agentIdentity`,
  not `title`).
- Dispatch 0.1.0 manages skills only for `claude`, `codex` and `opencode`, so the pre-run skills
  check (`AG-07`) launches `antigravity` with the self-contained rules-only brief (`skills: false`).
  Running `runTask` end-to-end on a scratch board bound to this repo: Antigravity read the task
  with `dispatch show`, created and committed `hello.txt` on its prefixed branch, recorded the
  commit with `dispatch commit add --actor antigravity`, and finished with `dispatch finish --actor
  antigravity` (`state: done`, 1 commit) in ~50 s.
- `orca terminal close` on the Antigravity terminal answered `ptyKilled: true` (`terminal show`
  then reported `connected: false`, `orphaned: true`, `exitCause: { kind: "operator_close" }`).
- With a `dispatch` wrapper that refused `start`, `runTask` closed the Antigravity terminal,
  removed the workspace record, removed the clean worktree and its branch, and left the task
  `ready`.
- No separate harness-specific handling or new ADR is needed for Antigravity.

**Orca and Antigravity, checked for AG-13 on 2026-12-02** (Orca 1.4.278, Antigravity CLI 1.5.19
and 1.5.22, throwaway worktrees of this repo, all removed; `src/fixtures-brief.ts`). Three runs
(AG-03, CI-03, LG-01) had lost their brief: `terminal send` stopped at `input_accepted` and no turn
started, while resending after Antigravity had signed in worked.
- `worktree create --agent antigravity` answers in about 1.2 s. The screen then shows only the
  shell line; at 1.5 s Antigravity draws its input box and "? for shortcuts" before it has signed
  in; at 2.4 s it adds its model to the header and to that footer (`Gemini 4 Neon · xhigh`); later
  a dismissable notice and an "Auto mode" placeholder. On a quick sign-in, a send right after
  create still reached `turn_started`.
- With sign-in stalled (agy started by hand behind an unreachable proxy), the input box stays
  without the model, output stops, and `terminal wait --for tui-idle` is satisfied anyway. A
  prompt submitted then is lost: Antigravity prints "failed to construct executor: plan model not
  specified", empties its input and starts no turn. That is the failure the three runs hit.
- `terminal show`'s `preview` and `terminal read` (the accumulated stream) end in "Signing in..."
  long after sign-in finished; only `terminal read --screen` shows the current state.
- `terminal send … --retry-request <id>` with the same text replays or observes the earlier request
  (`mutation.replayed: true`) and never types it again; with a later `--wait-submit` it reported
  `turn_started` for a send that had answered only `input_accepted`. Other text with that id is
  refused (`request_mismatch`).
- `terminal wait --for tui-idle --timeout-ms <ms>` answers `satisfied: true`, or the error
  `timeout` while the agent works.

## Decision

**One request, `task.run { dir, repoId, id, agent, sequence?, skills? }`, runs the whole flow in the
worker** (`src/run-task.ts`). It answers when the agent has its brief, or when everything it did
has been undone. Nothing keeps running in the background after the answer, so a stopped worker
can never leave a half-done run.

1. **Check, before anything is created.** The checks run in this order:
   - the id and the agent (must be a valid harness id offered by `orca agent installed` for the
     repo, or `claude` / `codex` when falling back on Orca < 1.4.263 or a listing failure, AG-08 /
     AG-09);
   - `dispatch show <id>`: the task must be `ready`, unassigned and without a workspace;
   - `dispatch workspace --help` must list `workspace adopt`, or the answer is
     `adopt_unsupported` ("Update Dispatch …");
   - `orca repo list` must have the repo;
   - the board's `repo_path` must be that repo.

   A missing binary shows up here as `not_installed` or `orca_not_found`, with the setting to fix.
2. `orca worktree create --repo id:<repo> --name <agent>-<task> --no-parent [--issue N | --reference
   URL] --agent <agent> --surface terminal`, planned by `worktreeCreateArgs` (AG-12). The agent is
   the worktree's first and only tab, so the workspace opens on it, and it starts with no prompt.
   - The answer must have the worktree and a terminal handle (`result.launch.outcome`, or the older
     `result.agentTerminalHandle`). Without a terminal, the worktree is rolled back.
   - Then `orca reference add <url>` when the plan says so (ADR 0009).
3. `dispatch workspace adopt <task> --actor <agent> --path <worktree> [--sequence] --external
   orca:<worktree id>`.
   - When the worktree id does not fit Dispatch's rule, the external id is
     `orca:<identity key>`, which is also an Orca selector.
   - If neither fits, there is no external id. DO-08 matches by path anyway (ADR 0003).
4. `dispatch start <task> --actor <agent>`.
5. `orca terminal send --terminal <handle> --text <brief> --enter --wait-submit 25` (AG-12). The
   brief goes in only after `start`, so the agent's first act is on a task that is already `doing`
   as it.
   - *AG-13:* first the worker waits, up to 30 s, until the agent is ready for input
     (`src/brief-delivery.ts`): `terminal wait --for tui-idle`, then `terminal show` (still
     `connected`, `lastOutputAt`) and `terminal read --screen` every 0.5 s until the screen shows
     no sign-in text, no trust or choice dialog and no agent at work ("Generating...", "esc to
     cancel/interrupt"), and output has been quiet for 1.5 s. Antigravity also needs its model on
     the "? for shortcuts" footer, its sign that it has signed in. A host without a rendered screen
     is judged by quiet output alone. When the wait runs out, the brief is sent anyway, and what
     the check saw is kept as `prompt.readiness`.
   - *AG-13:* a send that stops at `input_accepted` is rechecked with the same command and
     `--retry-request <its id> --wait-submit 5`, which never types it again. If that sees no turn
     either, the worker waits until the agent is ready again (up to 20 s) and sends the brief once
     more, only when the screen does not show the brief's first line or a folded paste, or shows
     it followed by a known refusal ("plan model not specified"). Never more than one resend;
     `prompt.resent` says it happened. Anything still unconfirmed falls to AG-10 below.
   - The brief counts as confirmed only when the send is accepted and its stages include
     `turn_started`. `AgentRun.prompt` keeps Orca's observation as `delivery` and the furthest
     stage, or Orca's refusal code, as `outcome`.
   - *AG-10 (2026-11-25), kept by AG-12:* a brief that is not confirmed does not fail the run. The
     run is kept with `prompt.confirmed: false`, the worker logs the outcome, and the panel shows
     "Brief not confirmed: check the agent's terminal" with an Open terminal button. That button
     calls `terminal.switch { handle }`, which runs `orca terminal switch --terminal <handle>`.
     Since AG-13 it also offers **Send brief again** (`run.sendBrief { dir, id }`): the worker
     keeps each run's brief beside it in plugin storage (never sent to the panel), checks with
     `dispatch show` that the task is still `doing` as the run's agent, waits for the agent to be
     ready and sends that brief once, with the recheck but no automatic second send: the person
     chose to send it. It never changes task state.
   - When the send fails outright (`agent_prompt_blocked`, a timeout, …), `terminal show` decides:
     a terminal still `connected` keeps the run as not confirmed (the brief may be in the agent's
     input, as with codex's update dialog). Otherwise no agent works on the task, and the run is
     rolled back.
   - Until AG-12 this step was `orca agent launch --agent <agent> --surface terminal --worktree
     id:<id> --prompt <brief>`, confirmed by `prompt.outcome: handed-to-terminal`. That left an
     empty "Terminal 1" before the agent's tab, and the agent got its brief only after the task
     was started anyway. Runs stored before AG-12 keep that `prompt` shape.
   - The host's `agent.launch` is not used (ADR 0002).

**Rollback.** On a failure at any step, what was done is undone newest first. Since AG-12 the agent's
terminal exists from step 2, so every rollback after create closes it. Every rollback
step runs and reports itself, so the answer lists what was undone and what was left:
- **close the agent's terminal:** `terminal close`. If that errors, `terminal show` with
  `connected: false` counts as closed;
- **unassign:** `dispatch unassign <task> --actor user`, because the panel acts as `user`
  (ADR 0008);
- **unadopt:** `dispatch workspace remove <workspace>`;
- **remove the worktree:** only if this run created it, it is not the repo itself, and
  `git status --porcelain` there prints nothing. Then `orca worktree rm --worktree id:<id>
  --delete-branch`. A worktree with changes is left in place, and the answer says so.

**Timeouts fit the 120 s request:** worktree create (with the agent) gets 75 s. The whole run has
a 110 s deadline, and the brief gets what is left of it: the readiness wait (up to 30 s, only when
the first send and the live check still fit after it), the send (`--wait-submit 25` plus a 10 s
margin), the recheck (5 s), a second readiness wait (20 s) and the resend (20 s), each cut to the
time left or skipped. The `terminal show` after a refused brief gets 5 s, and every other call is
far below that. Send brief again has its own 100 s deadline. If create times out,
the error says the worktree may still appear, with the agent idle in it. Its id is unknown, so it
cannot be rolled back.

**The brief** (`agentBrief`) always carries:
- the task's title, description (up to 4,000 characters, cut first when over the limit) and issue;
- the worktree and branch, and not pushing or opening a PR;
- the board directory and the exact dispatch command, spelled out once. This is the plugin's own
  `dispatchPath`, so the agent and the plugin use the same build;
- that the task is already started (and, with skills, that the worktree is already adopted so the
  agent does not create or adopt another workspace);
- Dispatch's critical rules (state only through the CLI; never read or edit `dispatch.json`;
  `--actor <agent>` on every change);
- the absolute path of the board's AGENTS.md and CLAUDE.md, only for those the board directory has
  (checked when the brief is written, read-only), to read before planning or creating tasks. The
  worktree is outside the board directory, so the agent never loads them on its own (AG-05).
  Dispatch is skills-only (its ADR 0014): a board need not have either, and the full rules live in
  the Dispatch skills (AG-14);
- for a sequence, the chain with titles and where it stops for review.

When `skills` is true (the Dispatch skills are installed for the agent, AG-06), the brief points
the agent to `dispatch-work` for the task or sequence and `dispatch-plan` before planning or
creating tasks, says those skills hold Dispatch's full rules, and drops the step-by-step protocol
and sequence instructions they cover. Otherwise (rules-only brief) it stays self-contained: read
the task, do the work, commit on the branch, `dispatch commit add`, `dispatch finish --actor
<agent>`, stop if review is needed, for a sequence how to start each next task, and, with the
critical rules, to leave any task it creates proposed and never ready or review a task itself.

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
  agent picker (remembered) and Run, whose tooltip lists the commands. When Setup already found the
  chosen runner's global Dispatch skills missing, outdated or unsupported, an inline warning note
  says so under the controls.
- Pressing Run first checks the chosen runner's global Dispatch skills (`task.skills`, AG-07,
  running `dispatch skills list --json` fresh and updating Setup's skills cache):
  - **Present** (all bundled skills have a global copy that is current, modified, unmanaged or
    newer): launches immediately with `skills: true` (the short skills brief).
  - **Missing** (no global copy, or installed in the board only where worktrees cannot load it):
    pauses with a warning callout offering **Install skills and run** (`setup.skills` with
    `--global --runner <agent>`, then re-checks and launches with `skills: true` once present) or
    **Run without skills** (launches with the self-contained rules-only brief and shows a warning
    on the run outcome).
  - **Outdated** (global copies older than the `dispatch` binary): pauses with a warning callout
    offering **Update skills and run** (`setup.skills` `update` for `<agent>`, then re-checks and
    launches with `skills: true`) or **Run anyway** (launches with `skills: true` and an outdated
    warning on the run outcome, since the runner still loads those global copies).
  - **Unsupported or check error**: launches immediately with the rules-only brief and shows a
    warning on the run outcome, so an older `dispatch` or failed check never blocks running.
- While the request runs, the step the worker posts (`run.progress`) is shown, and no second run
  can start.
- Afterwards the inspector shows where the agent works (worktree, branch, terminal, chain), plus
  any skills warning from the launch.
  Otherwise it shows the error with the step and command that failed, and each rollback step
  marked "undone" or "left".
- If the worker never answered, the panel says the run may still be going.

## Consequences

- One click gives a worktree linked to the issue that opens on its agent (no empty Terminal 1), an
  agent that got its brief only once the task was `doing` under its name. This was verified live
  with `claude` on a scratch board (DO-07 and AG-12) and end-to-end through `dispatch finish` with
  `antigravity` on Orca 1.4.278 (AG-11).
  The rollback was also verified live on the real Dispatch and Orca, for a failed start and for
  a failed launch of a sequence (DO-07), for a failed start with `claude` as the first tab
  (AG-12), and for a failed start with `antigravity` as the first tab (AG-11).
- An agent whose first screen is a dialog (codex's update prompt) holds the brief unsubmitted. The
  run is kept as not confirmed and the panel sends the person to the terminal. The run cannot
  answer the dialog itself: that is the person's choice.
- A run now takes a few seconds longer: the readiness check needs 1.5 s of quiet output after the
  agent has drawn (about 4–5 s after create for Antigravity). Readiness is judged from the screen,
  so it rests on what each agent draws: only Antigravity has a sign of its own (the model on its
  footer); other agents are judged by tui-idle, quiet output and the generic markers. A new agent
  that draws its input before it can take a prompt may need its own sign; until then the recheck
  and resend, and Send brief again, cover it.
- The automatic resend can type the brief twice only if the first was submitted, Orca saw no turn
  start, and the agent then cleared it from its screen without a known refusal. Every other case
  leaves the brief unconfirmed for the person.
- A run never leaves Dispatch half-changed without saying so. The one case it cannot clean up is
  an Orca create that times out.
- Once the agent has its brief, the plugin changes nothing more: the agent moves the task on with
  `dispatch` commands (ADR 0003), and DO-08 watches it.
- A slow repo setup can exceed 75 s and fail the run. If that happens in practice, revisit: pass
  `--setup skip` and run setup separately, or split the request so the worker reports its result
  through storage.
- Harnesses are discovered per repo via `orca agent installed` (AG-08 / AG-09, falling back to
  `claude` and `codex` on Orca older than 1.4.263 or when listing fails), and verified end-to-end
  with `antigravity` without harness-specific workarounds (AG-11).
- Recorded output in `src/fixtures-brief.ts` pins Antigravity's startup, sign-in, a stalled
  sign-in and a lost prompt as Orca shows them (AG-13).
- Recorded output in `src/fixtures-run.ts` pins Dispatch's and Orca's shapes, including real
  `worktree create --agent`, `terminal send`, `terminal show`, `terminal close` and finished
  `dispatch show` answers for both `claude` (Orca 1.4.256) and `antigravity` (Orca 1.4.278). The
  stub `orca` replays them per command.
