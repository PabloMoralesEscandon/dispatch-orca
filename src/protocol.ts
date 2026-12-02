// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
// Types only, so the panel can import it without pulling in the worker's Node modules.

/** What the focused workspace is, as `workspace.changed` reports it. */
export type WorkspaceContext = {
  branch: string
  displayName: string
  terminals: { id: string; title?: string }[]
}

export type RepoSummary = {
  /** Orca repo id. */
  id: string
  name: string
  /** The repo's main worktree: the path `dispatch init` records. */
  path: string
  /** `owner/repo` of its remote, when Orca knows one. */
  slug: string | null
}

export type StateCounts = {
  proposed: number
  ready: number
  blocked: number
  doing: number
  review: number
  done: number
  paused: number
}

/** A Dispatch group, in board order. */
export type GroupView = { id: string; name: string; prefix: string; description: string }

/** The GitHub issue a task links (Dispatch#1). Older Dispatch builds have no such field: null. */
export type IssueLink = { repo: string; number: number; url: string }

/** One task as the board shows it: the fields of Dispatch's task object the panel reads. */
export type TaskView = {
  id: string
  title: string
  /** Shortened to `DESCRIPTION_LIMIT` characters: it is only searched here; the inspector reads it in full. */
  description: string
  /** Group id (equal to its prefix in Dispatch today). */
  group: string
  /** Presentation state (`TaskState`), kept as text so a state added by a newer Dispatch still shows. */
  state: string
  requiresReview: boolean
  commits: number
  assignedTo: string | null
  startedBy: string | null
  completedBy: string | null
  blockedBy: string[]
  issue: IssueLink | null
  /** The active workspace covering the task, when there is one. */
  workspace: { actor: string; branch: string } | null
  /** Direct dependencies (`depends_on`), done ones included. */
  dependsOn: string[]
  /** Tasks that depend on this one (`blocks`): deleting it needs `--force` while there are any. */
  dependents: string[]
}

/** One `history` entry of a task, as Dispatch records it. */
export type HistoryEntry = { actor: string; action: string; note: string; at: number | null }

/** The whole task, from `dispatch show <id> --json`: what the inspector draws. */
export type TaskDetail = Omit<TaskView, 'workspace'> & {
  /** Persisted lifecycle state; can differ from `state` (the presentation state). */
  storedState: string
  commitRefs: string[]
  workspace: { id: string; actor: string; path: string; branch: string; state: string } | null
  /** Unix milliseconds, or null when unset. */
  createdAt: number | null
  startedAt: number | null
  completedAt: number | null
  updatedAt: number | null
  /** Oldest first, at most `HISTORY_LIMIT` (the latest). */
  history: HistoryEntry[]
  /** How many entries Dispatch has in all. */
  historyTotal: number
}

export type WarningView = { code: string; message: string; taskId: string | null }

export type BoardSummary = {
  /** The workflow directory that holds dispatch.json. */
  dir: string
  name: string
  /** The repo path the board records, resolved against `dir`. */
  repoPath: string
  total: number
  counts: StateCounts
  /** What `dispatch status --json` warns about. */
  warnings: WarningView[]
}

/** The whole board: `dispatch list all --json` plus the warnings of `dispatch status --json`. */
export type BoardData = BoardSummary & {
  groups: GroupView[]
  tasks: TaskView[]
  /** dispatch.json's identity when it was read (see `board.watch`); null if it could not be stat'ed. */
  stamp: string | null
}

export type ViewError = {
  /** A `DispatchErrorCode`, an `OrcaErrorCode`, or `inside_repo` / `board_mismatch` / `invalid_dir` / `unknown_repo`. */
  code: string
  message: string
  /** The command that failed, when one did. */
  command?: string
  /** Dispatch's or orca's own error text. */
  detail?: string
}

/**
 * A change the panel asks for. Each maps to one `dispatch … --json` command run in the board's
 * directory (src/actions.ts); the actor is always `user` (ADR 0008).
 */
export type TaskAction =
  | { kind: 'ready'; id: string; noReview?: boolean }
  | { kind: 'start'; id: string }
  | { kind: 'finish'; id: string }
  | { kind: 'review'; id: string }
  | { kind: 'unassign'; id: string }
  | { kind: 'create'; group: string; title: string; description?: string; noReview?: boolean; issue?: string }
  | { kind: 'edit'; id: string; title?: string; description?: string }
  /** `issue` as the person typed it (`#12`, `12`, `owner/repo#12`, an issue URL); Dispatch validates it (ADR 0009). */
  | { kind: 'link-issue'; id: string; issue: string }
  | { kind: 'unlink-issue'; id: string }
  | { kind: 'move'; id: string; group: string }
  | { kind: 'delete'; id: string; force?: boolean }
  | { kind: 'dep-add'; dependency: string; dependent: string }
  | { kind: 'dep-remove'; dependency: string; dependent: string }
  | { kind: 'group-add'; name: string; prefix?: string; description?: string }
  | { kind: 'group-ready'; group: string; noReview?: boolean }

export type ActionKind = TaskAction['kind']

/** Dispatch's mutation `result` (Dispatch#10), in the plugin's names. States are presentation states. */
export type ActionResult = {
  /** Dispatch's action name: `start`, `task_add`, `dependency_remove`, … */
  action: string
  changed: boolean
  /** The single target, or null for none or several. */
  task: string | null
  previousState: string | null
  newState: string | null
  targets: { task: string; previousState: string | null; newState: string | null }[]
  newlyReady: string[]
  /** The per-action extras the panel reads. */
  group: string | null
  /** For `dep add|remove`: the task depended on (`task` is the dependent). */
  dependency: string | null
  fromGroup: string | null
  toGroup: string | null
  reviewRequired: boolean | null
  previousAssignee: string | null
  force: boolean | null
  /** The issue `task` links after the change, from the task Dispatch printed with the result; null for none. */
  issue: IssueLink | null
  /** The command that ran: `dispatch start DE-01 --actor user --json`. */
  command: string
}

/**
 * Why an action failed. `code` is Dispatch's own error code when it reported one (`invalid_state`,
 * `has_dependents`, `dependency_cycle`, …; see its JSON contract), else the plugin's:
 * `json_unsupported` (the dispatch binary predates JSON mutation results), `invalid_action`
 * (refused before running anything), or a `DispatchErrorCode` such as `busy` or `not_installed`.
 */
export type ActionError = ViewError & { taskId?: string | null }

export type ActionAnswer =
  /** `board` is the board read right after the change; null if that read failed (the watch catches up). */
  | { ok: true; result: ActionResult; board: BoardData | null }
  | { ok: false; error: ActionError }

export type TaskDetailAnswer = { ok: true; task: TaskDetail; stamp: string | null } | { ok: false; error: ViewError }

/** An agent harness Orca can launch (`orca agent installed`, AG-08): its `--agent` id, display name and whether it is Orca's default. */
export type Harness = { id: string; name: string; default: boolean }

/**
 * The harnesses "Run with agent" offers (src/harnesses.ts). `source: 'orca'` is what
 * `orca agent installed` listed (possibly none, with `message` saying so). `source: 'fallback'` is
 * claude and codex, because the command is missing (`reason: 'unsupported'`, Orca older than
 * 1.4.263) or failed (`'failed'`); `message` says why, `command` and `code` are what ran and how
 * it failed. `listedAt` is when it ran: the worker keeps the list until a setting changes or Refresh.
 */
export type HarnessList = {
  source: 'orca' | 'fallback'
  harnesses: Harness[]
  reason: 'unsupported' | 'failed' | null
  message: string | null
  command: string
  code: string | null
  listedAt: number
}

/**
 * "Run with agent" on a ready task (DO-07, ADR 0010): `repoId` is the Orca repo the board is bound
 * to. `agent` is a harness id from the worker's current `agents.installed` list for that repo
 * (AG-09); it is also the worktree's name prefix and the task's actor. `skills`: true when the Dispatch skills
 * are installed for `agent`, so the brief points to `dispatch-work` and `dispatch-plan` instead of
 * repeating what they cover (AG-06); omitted or false sends the self-contained rules-only brief.
 */
export type RunRequest = { dir: string; repoId: string; id: string; agent: string; sequence?: boolean; skills?: boolean }

/** The steps of a run, in order; an error names the one that failed. */
export type RunStep = 'check' | 'worktree' | 'reference' | 'adopt' | 'start' | 'brief'

/** One thing a failed run undid, or tried to. */
export type RollbackStep = {
  step: 'close-terminal' | 'unassign' | 'unadopt' | 'remove-worktree'
  /** False when it failed or was skipped on purpose (a worktree with changes is left in place). */
  ok: boolean
  /** What happened, in a sentence. */
  message: string
  command: string | null
}

/** A started run: what the panel shows and what DO-08 keeps watching. */
export type AgentRun = {
  dir: string
  taskId: string
  agent: string
  worktree: { id: string; path: string; branch: string; name: string }
  /** The Dispatch workspace record (`workspace adopt`), normally the task id. */
  workspace: string
  /** The `--external` value Dispatch stores, or null when adopt ran without one. */
  externalId: string | null
  /** The agent's terminal: the worktree's first tab (`result.launch.outcome.handle` of `orca worktree create --agent`). */
  terminal: string
  /** `--sequence`: the chain the worktree covers, the task itself first; else just the task. */
  tasks: string[]
  reviewGate: string | null
  issueUrl: string | null
  /**
   * How Orca reported the brief (`orca terminal send --wait-submit`): `delivery` is Orca's
   * observation (`supported`), `outcome` the furthest stage (`turn_started`, `input_accepted`) or
   * Orca's refusal (`agent_prompt_blocked`). `confirmed` only for `turn_started`; otherwise the
   * agent runs but may not have the brief (AG-10). Runs kept before AG-12 have `orca agent launch`'s
   * `submit` / `handed-to-terminal`. Since AG-13: `readiness`, what the check before the (last) send
   * saw (`ready`, or `signing-in`, `dialog`, `busy`, `launching`, `gone`, `unknown` when it stopped
   * waiting), and `resent` when a first brief lost at `input_accepted` was sent once more.
   */
  prompt: { delivery: string | null; outcome: string | null; confirmed: boolean; readiness?: string | null; resent?: boolean }
  /** Unix milliseconds. */
  startedAt: number
}

export type RunError = ActionError & { step: RunStep }

/** `terminal.switch { handle }`: Orca brought the terminal to the front, or why it could not. */
export type TerminalSwitchAnswer = { ok: true } | { ok: false; error: ViewError }

export type RunAnswer =
  | { ok: true; run: AgentRun; board: BoardData | null }
  | { ok: false; error: RunError; rollback: RollbackStep[]; board: BoardData | null }

/** Raw agent pane state from Orca's `agent.status.changed`. */
export type AgentRawState = 'working' | 'blocked' | 'waiting' | 'done'

/** Raw `mainAgent.outcome` from Orca's `agent.status.changed`. */
export type AgentOutcome = 'success' | 'failure' | 'cancellation' | 'superseded' | 'interruption' | 'unconfirmed'

/**
 * Progress hint derived from `agent.status.changed` (DO-08, ADR 0003): never task state.
 * - `working`: the agent is running;
 * - `needs-attention`: `blocked`, `waiting`, or `outcome: failure`;
 * - `idle`: `done` (the agent is idle, *not* finished);
 * - `stopped`: `outcome: cancellation` (or `interruption`).
 */
export type AgentHint = 'working' | 'needs-attention' | 'idle' | 'stopped'

/**
 * Attention flag raised by the periodic health check (AG-03, DO-08, ADR 0003). Plugin-side state
 * only, never written to `dispatch.json`:
 * - `dead`: the terminal or worktree is gone;
 * - `stalled`: still `working` with no new output (`lastOutputAt`) for longer than a threshold;
 * - `did-not-finish`: the agent is idle while the task is still `doing`.
 */
export type AgentFlag = 'dead' | 'stalled' | 'did-not-finish'

/** Result of the worker's periodic `orca terminal show` + `orca worktree list` check (AG-03). */
export type AgentHealthCheck = {
  /** Active attention flag, or null when the last check saw no problem. */
  flag: AgentFlag | null
  /** Short human explanation of why the flag was raised, or null. */
  reason: string | null
  /** Unix ms when this flag was first raised (kept across unchanged re-checks), or null. */
  flaggedAt: number | null
  /** Unix ms of the terminal's `lastOutputAt` from `orca terminal show`, or null. */
  lastOutputAt: number | null
  /** Unix ms when the periodic check last inspected this run. */
  checkedAt: number
  /** Whether `orca terminal show` reported the terminal connected (`false` when closed/gone, null if unknown). */
  terminalConnected: boolean | null
  /** Whether `orca worktree list` still included this run's worktree (`false` when gone, null if unknown). */
  worktreePresent: boolean | null
}

/**
 * Latest matched agent progress for a launched run (DO-08, ADR 0003). Plugin-side state only
 * (stored under `agentProgress`, never in `dispatch.json`), keyed by `<dir>\n<taskId>` like `runs`.
 */
export type AgentProgress = {
  dir: string
  taskId: string
  /** `--sequence`: every task the run's worktree covers, `taskId` first; else `[taskId]`. */
  tasks: string[]
  agent: string
  /** Dispatch workspace record id (from `AgentRun.workspace`). */
  workspace: string
  /** Worktree path matched against events (from `AgentRun.worktree.path`). */
  worktreePath: string
  /** The agent's terminal handle (from `AgentRun.terminal`). */
  terminal: string
  /** Progress hint from the last `agent.status.changed`, or null if none arrived yet. */
  hint: AgentHint | null
  /** Raw pane state from the last `agent.status.changed`, or null. */
  state: AgentRawState | null
  /** `mainAgent.state` from the last `agent.status.changed`, or null. */
  mainAgentState: AgentRawState | null
  /** `mainAgent.outcome` from the last `agent.status.changed`, or null. */
  outcome: AgentOutcome | null
  /** `mainAgent.stateStartedAt` (Unix ms), or null when `mainAgent` was absent. */
  stateStartedAt: number | null
  /** `receivedAt` (Unix ms) of the last `agent.status.changed`, or null. */
  receivedAt: number | null
  /** `paneKey` of the last `agent.status.changed`, or null. */
  paneKey: string | null
  /** `title` of the last `agent.status.changed`, or null. */
  title: string | null
  /** True once `workspace.removed` matched this run's worktree path. */
  workspaceRemoved: boolean
  /** Unix ms when `workspace.removed` was observed, or null. */
  workspaceRemovedAt: number | null
  /** Latest periodic health check result (dead / stalled / did-not-finish), or null before any check. */
  check?: AgentHealthCheck | null
  /** Unix ms when this record was last updated. */
  updatedAt: number
}

/**
 * `agent.sendBack` (AG-04): the nudge reached the agent's terminal. `confirmed` when Orca saw the
 * agent start a turn on it (`turn_started`); `stage` is the furthest stage it saw. Task state is
 * untouched: the agent still finishes the task itself with `dispatch finish`.
 */
export type SendBackAnswer =
  | { ok: true; taskId: string; agent: string; terminal: string; confirmed: boolean; stage: string | null }
  | { ok: false; error: ViewError }

/**
 * `run.sendBrief` (AG-13): "Send brief again" on a run whose brief is not confirmed. The run's own
 * brief was typed once more into its terminal, after waiting for the agent to be ready; `prompt` is
 * how Orca reported it. Task state is untouched.
 */
export type SendBriefAnswer =
  | { ok: true; taskId: string; agent: string; terminal: string; prompt: AgentRun['prompt'] }
  | { ok: false; error: ViewError }

export type AgentProgressEvent = { kind: 'status' | 'workspace-removed' | 'check'; progress: AgentProgress }

/**
 * One Setup check's verdict (ST-04, issue #21). `fail`: something the panel uses is missing, and
 * what needs it is turned off. `warn`: something is wrong or could not be told, but nothing is
 * turned off. `skip`: there was nothing to check (no board bound, or no dispatch to run doctor with).
 */
export type SetupStatus = 'ok' | 'warn' | 'fail' | 'skip'

/** How a problem is fixed. */
export type SetupFix =
  /** A command to run in a terminal; `cwd` when it has to run in a particular directory. */
  | { kind: 'command'; command: string; cwd?: string }
  /** A button that writes one of the plugin's settings. */
  | { kind: 'setting'; key: 'dispatchPath' | 'orcaPath'; value: string; label: string }
  /** A button that opens a page (an install guide, the Dispatch change a feature needs). */
  | { kind: 'link'; url: string; label: string }
  /**
   * Install skills / Update skills (ST-05): `setup.skills` runs `dispatch skills install --global`
   * or `dispatch skills update` for `runners`. Install is always global: agents started in Orca
   * worktrees load only the global copies. `global` on an update: no board was listed, so it
   * reaches only the global copies.
   */
  | { kind: 'skills'; action: 'install' | 'update'; runners: string[]; global: boolean; label: string }

export type SetupProblem = {
  /** What is wrong, in a sentence. */
  cause: string
  /** What it turns off or affects, when anything. */
  affects?: string
  fixes: SetupFix[]
  /** How to fix it when there is no command or button for it. */
  note?: string
}

export type SetupCheckView = {
  id: 'dispatch' | 'board' | 'skills' | 'orca' | 'harnesses' | 'gh'
  title: string
  status: SetupStatus
  /** One line: what was found, or the main problem. */
  summary: string
  problems: SetupProblem[]
  /** What was found, line by line (path, version, features, …). */
  details: string[]
}

/** What a failed check turns off in the panel; each with the reason shown next to it. */
export type SetupGate = 'actions' | 'run' | 'issues'

/**
 * Pre-run Dispatch skills verdict for one runner (AG-07, issue #22): whether the runner's global
 * skill copies (the only ones loaded in Orca worktrees) are ready for the short skills brief.
 * - `present`: every bundled skill has a global copy that is current, modified, unmanaged or newer.
 * - `missing`: at least one bundled skill has no global copy (`projectOnly` lists the subset found
 *   in the board only, which agents in worktrees do not load).
 * - `outdated`: every bundled skill has a global copy (so the runner loads them), and at least one
 *   was installed by an older dispatch build.
 * - `unsupported`: this dispatch build has no `skills` command (Dispatch#22), or does not manage
 *   skills for this runner.
 * - `error`: `dispatch skills list --json` failed or printed unexpected output.
 */
export type RunnerSkillsCheck =
  | { status: 'present'; runner: string; dispatchVersion: string | null }
  | {
      status: 'missing'
      runner: string
      missing: string[]
      projectOnly: string[]
      allSkills: string[]
      dispatchVersion: string | null
      /** False when Dispatch lists this runner but `setup.skills` does not install for it directly. */
      canInstall?: boolean
    }
  | {
      status: 'outdated'
      runner: string
      outdated: { skill: string; installedVersion: string | null }[]
      dispatchVersion: string | null
      /** False when Dispatch lists this runner but `setup.skills` does not update for it directly. */
      canInstall?: boolean
    }
  | { status: 'unsupported'; runner: string; detail: string }
  | { status: 'error'; runner: string; message: string }

export type SetupReport = {
  /** Unix ms of the oldest check in the report (results are cached until settings change or Refresh). */
  checkedAt: number
  /** The board directory doctor ran in, or null when none is bound. */
  dir: string | null
  /** Every check is `ok` or `skip`. */
  ok: boolean
  checks: SetupCheckView[]
  /** Only gates that are closed are present. */
  blocked: Partial<Record<SetupGate, string>>
  /** Per-runner skills status from `dispatch skills list --json` (AG-07); omitted when dispatch was not found. */
  runnerSkills?: Record<string, RunnerSkillsCheck>
}

/** What Install skills or Update skills did (ST-05). `warnings`: copies Dispatch kept (edited, unstamped, newer). */
export type SkillsAnswer = { ok: boolean; message: string; warnings: string[] }

/** One Dispatch workspace record, from `dispatch workspace list --json`. */
export type DispatchWorkspace = {
  id: string
  taskId: string
  /** Task's presentation state as Dispatch reported it, or null when absent (e.g. task gone). */
  taskState: string | null
  actor: string
  path: string
  branch: string
  /** Workspace record state in Dispatch (`active`, `removed`, …). */
  state: string
  /** Sequence task ids when created or adopted with `--sequence`, else empty. */
  sequenceTasks: string[]
  reviewGate: string | null
  adopted: boolean
  /** External id such as `orca:<repoId>::<path>` or `orca:wt2:local:<instance>`, or null. */
  externalId: string | null
  /** Unix milliseconds, or null when unset. */
  createdAt: number | null
  updatedAt: number | null
}

/** One Orca worktree row, from `orca worktree list --repo id:<repoId> --json`. */
export type OrcaWorktree = {
  /** Orca worktree id (`<repoId>::<path>`). */
  id: string
  /** Orca identity key (`wt2:local:<instance>`), when Orca printed `identity.key`. */
  identityKey: string | null
  repoId: string
  /** Execution host id (`local`, or a remote host id). */
  hostId: string
  path: string
  /** Short branch name (`refs/heads/` stripped), or null for detached HEAD / unset. */
  branch: string | null
  displayName: string
  isMainWorktree: boolean
  isArchived: boolean
  linkedIssue: number | null
}

/** Filesystem and Git check for a worktree path on the local host. */
export type WorktreeStatus = {
  /** Whether the directory still exists on disk; null when not checkable locally (remote host). */
  exists: boolean | null
  /** Whether `git status --porcelain` has changes; null when missing, remote, or not a git worktree. */
  dirty: boolean | null
  /** Number of changed/untracked lines from `git status --porcelain`, or null when `dirty` is null. */
  dirtyFiles: number | null
}

/** One Dispatch workspace paired with its matching Orca worktree (if any) and local status. */
export type WorkspaceEntry = {
  workspace: DispatchWorkspace
  worktree: OrcaWorktree | null
  matchedBy: 'external-id' | 'path' | null
  /** Live branch of the Orca worktree when matched (null if detached), else Dispatch's recorded branch. */
  branch: string | null
  /** Effective path: the Orca worktree's path when matched, else Dispatch's recorded path. */
  path: string
  status: WorktreeStatus
}

/** Plugin-recorded run provenance for an unmatched Orca worktree (used to detect deleted tasks). */
export type TrackedWorktreeRun = {
  taskId: string
  /** Sequence task ids when launched with `--sequence`, else `[taskId]`. */
  tasks: string[]
  agent: string
}

/** One non-main Orca worktree of this repo that has no matching Dispatch workspace record. */
export type UnmatchedWorktree = {
  worktree: OrcaWorktree
  status: WorktreeStatus
  /** The plugin-launched run that created this worktree on this board, if any (WS-03). */
  trackedRun?: TrackedWorktreeRun | null
}

export type WorkspacesData = {
  dir: string
  repoId: string
  entries: WorkspaceEntry[]
  otherWorktrees: UnmatchedWorktree[]
  /** True when `orca worktree list` truncated its output, so unmatched entries may be incomplete. */
  orcaTruncated: boolean
  stamp: string | null
}

export type WorkspacesAnswer = { ok: true; data: WorkspacesData } | { ok: false; error: ViewError }

/** The Logs tab's filters (LG-01): exact values `dispatch log` matches, '' for any. */
export type LogFilters = { task: string; actor: string; agent: string; workspace: string }

/** One record of `dispatch log --json`, with the fields the Logs tab draws. */
export type LogRecord = {
  /** 1-based line in dispatch.log: stable, since the log is append-only. */
  line: number
  /** RFC 3339, as stored. */
  timestamp: string
  /** `timestamp` in Unix milliseconds, or null when it does not parse. */
  at: number | null
  actor: string
  command: string
  action: string
  /** The record's string targets (`task`, `group`, `workspace`, `agent`, …). */
  targets: Record<string, string>
  outcome: string | null
  message: string | null
}

export type LogData = {
  dir: string
  /** The filters Dispatch applied. */
  filters: LogFilters
  /** Newest first, at most `LOG_LIMIT`. */
  records: LogRecord[]
  /** Records in dispatch.log. */
  total: number
  /** Records matching the filters, before the limit. */
  matched: number
  /** Lines Dispatch skipped as malformed or of another version. */
  skipped: number
  warnings: string[]
  stamp: string | null
}

export type LogAnswer = { ok: true; data: LogData } | { ok: false; error: ViewError }

/** How git lists a changed file; `untracked` is a file git does not track yet (workspace diffs only). */
export type DiffFileStatus = 'added' | 'modified' | 'deleted' | 'renamed' | 'copied' | 'type_changed' | 'unmerged' | 'untracked' | 'unknown'

/** One changed file of a `task.diff` part (BP-04). */
export type DiffFile = {
  path: string
  /** The path before a rename or copy, else null. */
  oldPath: string | null
  status: DiffFileStatus
  /** Lines added and removed; null for a binary or untracked file. */
  additions: number | null
  deletions: number | null
  binary: boolean
  /** The file's `diff --git` section(s), possibly cut (`truncated`); empty for an untracked file. */
  patch: string
  /** The patch was cut to the size limit, or dropped once the limit was reached. */
  truncated: boolean
}

/**
 * One source of a task's changes: a recorded commit (`git show`), the workspace branch against its
 * merge base with the main branch, or the workspace's uncommitted changes (against HEAD, with
 * untracked files listed without a patch).
 */
export type DiffPart = {
  kind: 'commit' | 'branch' | 'uncommitted'
  /** commit: its subject; branch: `<branch> against <main> (merge base <sha7>)`; uncommitted: `Uncommitted changes`. */
  title: string
  /** commit: the recorded commit; else null. */
  commit: { sha: string; ref: string; parents: string[]; author: string; date: string | null; subject: string } | null
  /** branch: the merge base; uncommitted: HEAD; commit: null. */
  base: string | null
  /** branch: the main branch it was compared with (`origin/main`); else null. */
  baseRef: string | null
  files: DiffFile[]
  /** Over all the part's files, including any left out by the file limit. */
  additions: number
  deletions: number
  /** Files of this part left out by the file limit. */
  omittedFiles: number
  /** Something about this part worth saying (a patch that could not be split per file), else null. */
  warning: string | null
}

export type TaskDiff = {
  dir: string
  id: string
  /** `commits`: the task's recorded commits; `workspace`: its active workspace, which has none yet. */
  source: 'commits' | 'workspace'
  /** Where git ran: the board's repo, or the workspace's worktree. */
  gitDir: string
  parts: DiffPart[]
  /** Something was cut to the limits; `note` says what. */
  truncated: boolean
  note: string | null
  limits: { patchChars: number; files: number }
  stamp: string | null
}

/**
 * `task.diff` failed. Besides Dispatch's and the plugin's codes (`task_not_found`, `busy`, …):
 * `no_commits` (none recorded and no active workspace), `commit_not_found` (a recorded commit is
 * not in the repo), `not_git_repo`, `git_failed`.
 */
export type TaskDiffAnswer = { ok: true; data: TaskDiff } | { ok: false; error: ActionError }

/**
 * Who to tell when a task reaches review (AG-15, issue #76), kept by the plugin since Dispatch has
 * no such field. No callback means the user, as before.
 */
export type ReviewCallback = {
  /**
   * An address `orca orchestration send --to` accepts: a terminal handle (`term_…`) today, or
   * `run:<id>`, `dispatch:<id>` or `bot:<name>` (src/review-callback.ts checks it).
   */
  to: string
  /** What the panel shows: `claude in claude-MV-10`, `Orchestrator`. */
  label: string
}

/** `reviewCallback.get|set|clear`: the task's callback after the request (null: the user). */
export type ReviewCallbackAnswer = { ok: true; callback: ReviewCallback | null } | { ok: false; error: ViewError }

/** `reviewCallback.list { dir }` (AG-16): the board's callbacks by task id; a task without one is left out. Read-only. */
export type ReviewCallbackListAnswer = { ok: true; dir: string; callbacks: Record<string, ReviewCallback> } | { ok: false; error: ViewError }

/** A live Orca agent terminal the inspector offers as a review callback (BP-06). */
export type ReviewRecipient = {
  /** Its terminal handle (`term_…`): the callback's `to`. */
  to: string
  /** Orca's `agentIdentity`: `claude`, `codex`. */
  agent: string
  /** The worktree's folder name: `claude-MV-10`. */
  worktree: string
  /** The terminal's tab title, possibly empty. */
  title: string
  /** The label the callback is stored with: `claude in claude-MV-10`. */
  label: string
}

/**
 * `reviewCallback.recipients`: the live agent terminals (`orca terminal list`). `complete` is false
 * when Orca cut the list or left hosts out, so a terminal missing from it may still be live.
 */
export type ReviewRecipientsAnswer = { ok: true; recipients: ReviewRecipient[]; complete: boolean } | { ok: false; error: ViewError }

/** `workspaces.open { workspaceId }`: Orca showed the workspace (`workspace.open`), or why it could not. */
export type WorkspaceOpenAnswer = { ok: true } | { ok: false; error: ViewError }

/**
 * `board.openEditor { dir, context }`: writes `board.dispatch` naming `dir` into the focused
 * workspace when missing and opens it in the main area (MV-03, MV-07).
 */
export type BoardOpenEditorAnswer =
  | { ok: true; file: string; created: boolean }
  | { ok: false; error: ViewError }

/** `workspaces.prune`: safely remove confirmed clean worktrees whose tasks are done (WS-04, DO-09). */
export type WorkspacesPruneRequest = {
  dir: string
  repoId: string
  /** Exact Dispatch workspace ids the user confirmed for pruning. */
  workspaceIds: string[]
}

export type PruneItemOutcome = {
  workspaceId: string
  taskId: string
  /** Display label of the worktree or branch (e.g. `claude-DE-04`). */
  label: string
  path: string
  branch: string | null
  status: 'pruned' | 'skipped' | 'failed'
  /** Why it was skipped or failed (null when cleanly pruned). */
  reason: string | null
  /** Machine-readable code for skipped or failed items (e.g. `dirty-worktree`, `task-not-done`, `orca_failed`). */
  code: string | null
  /** Command that failed, if any. */
  command?: string | null
  /** Follow-up warning when the worktree and Dispatch record were removed but extra cleanup reported an issue. */
  warning?: string | null
}

export type WorkspacesPruneResult = {
  dir: string
  repoId: string
  items: PruneItemOutcome[]
  /** Fresh workspace list after pruning, or null if the follow-up read failed. */
  workspaces: WorkspacesData | null
  /** Fresh board after pruning when Dispatch changed, or null if unchanged or the follow-up read failed. */
  board: BoardData | null
}

export type WorkspacesPruneAnswer = { ok: true; result: WorkspacesPruneResult } | { ok: false; error: ViewError }

export type BoardView =
  /** No workspace is focused. */
  | { state: 'no-workspace' }
  /** The focused workspace could not be tied to one Orca repo. */
  | { state: 'no-repo'; workspace: string; reason: 'ambiguous' | 'unknown'; candidates: string[] }
  | {
      state: 'bound'
      repo: RepoSummary
      board: BoardData
      /**
       * `setting`: a line in Boards; `detected`: dispatch.json found next to the repo; `file`: a
       * board file (`.dispatch`, `board.open`) names a directory no Boards line binds this repo to.
       */
      source: 'setting' | 'detected' | 'file'
      /** Set when the board records a different repo than this one. */
      mismatch: string | null
      problems: string[]
    }
  | {
      state: 'unbound'
      repo: RepoSummary
      /** The directory Create board will use: the bound one, or a suggestion. */
      dir: string
      /** True when a Boards line names `dir` but it holds no dispatch.json yet. */
      fromSetting: boolean
      problems: string[]
    }
  | { state: 'error'; repo: RepoSummary | null; dir: string | null; error: ViewError }

declare module 'orca' {
  interface PluginRequests {
    /**
     * Which board the focused workspace's repo is bound to, with all its tasks. `reuse` lets the
     * worker skip finding the repo again when it already did for this same context (a re-read
     * after the board changed on disk); the panel leaves it out when focus moves or on Refresh.
     */
    'board.current': { input: { context: WorkspaceContext | null; reuse?: boolean }; output: BoardView }
    /**
     * Keeps the worker watching `dir`'s dispatch.json (ADR 0006) and answers its current stamp.
     * The panel calls it on a slow timer while visible: a restarted worker re-arms its watcher,
     * and a stamp unlike the one in the last `BoardData` means a change was missed.
     */
    'board.watch': { input: { dir: string }; output: { stamp: string | null } }
    /**
     * The board in `dir`, as a board file (`.dispatch`) names it: read like a bound board, its repo
     * found by the path dispatch.json records. Never creates or binds anything.
     */
    'board.open': { input: { dir: string }; output: BoardView }
    /**
     * Writes `board.dispatch` naming the board in `dir` into the focused workspace's root (`context`,
     * else the worker's focus) when missing, adds it to the repo's `info/exclude`, and opens it in
     * Orca's main area (`orca plugin open --editor`), so the editor opens in that workspace (MV-07).
     * Never overwrites an existing file, never touches `dispatch.json`, and refuses when no local
     * workspace is focused.
     */
    'board.openEditor': { input: { dir: string; context?: WorkspaceContext | null }; output: BoardOpenEditorAnswer }
    /** Runs `dispatch init <repo path>` in `dir`, binds it in Boards and answers the new view. */
    'board.create': { input: { repoId: string; dir: string }; output: BoardView }
    /** Runs one action on the board in `dir` and answers its result and the fresh board. */
    'board.act': { input: { dir: string; action: TaskAction }; output: ActionAnswer }
    /** `dispatch show <id> --json` in `dir`: the task in full, for the inspector. */
    'task.show': { input: { dir: string; id: string }; output: TaskDetailAnswer }
    /**
     * The task's changes, read-only (BP-04): each recorded commit as `git show` in the board's
     * repo; with none recorded and an active workspace, that worktree's branch against its merge
     * base with the main branch, plus its uncommitted changes apart. Files with counts and patches,
     * cut to `DIFF_PATCH_LIMIT` / `DIFF_FILE_LIMIT`. Runs only `dispatch show` and read-only git.
     */
    'task.diff': { input: { dir: string; id: string }; output: TaskDiffAnswer }
    /**
     * Runs a ready task with an agent (ADR 0010): an Orca worktree with the task's issue and the
     * agent as its first tab, `dispatch workspace adopt` and `start` as the agent, then the brief
     * typed into the agent with `orca terminal send`. A failure
     * undoes what was done and says what it undid.
     */
    'task.run': { input: RunRequest; output: RunAnswer }
    /**
     * Pre-run skills check for one runner before `task.run` (AG-07, issue #22): runs
     * `dispatch skills list --json` in `dir` and reports whether `agent`'s global skills are
     * present, missing (including board-only), outdated, unsupported or failed.
     */
    'task.skills': { input: { dir: string; agent: string }; output: RunnerSkillsCheck }
    /**
     * The harnesses "Run with agent" can launch for the Orca repo `repoId`:
     * `orca agent installed --worktree <the repo's worktree> --json`, or claude and codex with the
     * reason when that is missing or fails. Cached until a setting changes; `force` (Refresh) lists
     * them again.
     */
    'agents.installed': { input: { repoId: string; force?: boolean }; output: HarnessList }
    /**
     * The review callback of task `id` on the board in `dir` (AG-15), from plugin storage: null
     * when it has none (the user is told). Reads no Dispatch state.
     */
    'reviewCallback.get': { input: { dir: string; id: string }; output: ReviewCallbackAnswer }
    /** Every task's review callback on the board in `dir`, for Run with agent to show before launch (AG-16). */
    'reviewCallback.list': { input: { dir: string }; output: ReviewCallbackListAnswer }
    /**
     * Sets task `id`'s review callback, refused unless `callback.to` looks like an Orca recipient
     * and `dir` holds a board. Kept across board reloads; dropped when the task is deleted. Only
     * plugin storage changes: never Dispatch state.
     */
    'reviewCallback.set': { input: { dir: string; id: string; callback: ReviewCallback }; output: ReviewCallbackAnswer }
    /** Clears task `id`'s review callback, so the user is told again. Only plugin storage changes. */
    'reviewCallback.clear': { input: { dir: string; id: string }; output: ReviewCallbackAnswer }
    /**
     * The live Orca agent terminals a review callback may name (BP-06): `orca terminal list --json`
     * (read-only), connected agent terminals only. Changes nothing.
     */
    'reviewCallback.recipients': { input: undefined; output: ReviewRecipientsAnswer }
    /** Brings a launched agent's terminal to the front (`orca terminal switch --terminal <handle>`). */
    'terminal.switch': { input: { handle: string }; output: TerminalSwitchAnswer }
    /**
     * Matched agent progress for runs this plugin launched (DO-08, ADR 0003), keyed by
     * `<dir>\n<taskId>`. Pass `{ dir }` to read one board, or omit for all boards.
     */
    'agent.progress': { input: { dir?: string } | undefined; output: { progress: Record<string, AgentProgress> } }
    /**
     * Runs one health check over tasks in `doing` with a recorded terminal (AG-03, DO-08), reading
     * `orca terminal show` and `orca worktree list` and updating plugin-side attention flags. Never
     * writes `dispatch.json`. Pass `{ dir }` to check one board, or omit for all boards with runs.
     */
    'agent.check': {
      input: { dir?: string; force?: boolean } | undefined
      output: { checked: number; progress: Record<string, AgentProgress> }
    }
    /**
     * Sends a did-not-finish agent back to work (AG-04): types a one-line nudge into the terminal of
     * the run this plugin launched for task `id` (`orca terminal send --enter --wait-submit`). Only
     * while `dispatch show` says the task is still `doing` and assigned to that run's agent. Never
     * changes task state; Finish stays `board.act`.
     */
    'agent.sendBack': { input: { dir: string; id: string }; output: SendBackAnswer }
    /**
     * "Send brief again" (AG-13): types the brief the run of `id` was started with into its agent's
     * terminal once more, after `dispatch show` (read-only) finds the task still `doing` as that
     * agent and the agent is ready for input. Never changes task state.
     */
    'run.sendBrief': { input: { dir: string; id: string }; output: SendBriefAnswer }
    /**
     * The Setup checks (ST-04): the dispatch binary and its features, `dispatch doctor` on the
     * board in `dir` (none when null), the Dispatch skills (ST-05), the orca CLI, the available
     * agent harnesses for `repoId` (ST-06, or this host when null) and gh. Results are cached
     * until a setting changes; `force` (Refresh, Check again) runs them all again.
     */
    'setup.check': { input: { dir: string | null; repoId?: string | null; force?: boolean }; output: SetupReport }
    /**
     * Install skills / Update skills (ST-05): `dispatch skills install --global` or `dispatch
     * skills update`, with `--json --runner <r>` for each of `runners` (Run with agent's runners
     * only), never with --force. Run in the board in `dir` (update then covers its copies too), or a
     * temp directory when null. Drops the cached skills check, so the next `setup.check` reads
     * them again.
     */
    'setup.skills': { input: { dir: string | null; action: 'install' | 'update'; runners: string[] }; output: SkillsAnswer }
    /**
     * Dispatch workspaces in `dir` paired with Orca worktrees of `repoId`, with filesystem
     * existence and git dirty status for each local worktree (WS-01, DO-09).
     */
    'workspaces.list': { input: { dir: string; repoId: string }; output: WorkspacesAnswer }
    /**
     * `dispatch log --json` in `dir` with `filters` (task, actor, agent, workspace) and
     * `--limit LOG_LIMIT`: the newest matching records, newest first (LG-01).
     */
    'board.log': { input: { dir: string; filters: LogFilters }; output: LogAnswer }
    /** Shows an Orca worktree workspace in Orca using host `workspace.open` (WS-02, DO-09). */
    'workspaces.open': { input: { workspaceId: string }; output: WorkspaceOpenAnswer }
    /**
     * Safely prunes confirmed done workspaces whose local worktrees are still verified clean:
     * re-checks task state, sequence tasks, main-worktree boundaries and `git status --porcelain`
     * right before removing each worktree (without `--force` or `--delete-branch`) and its Dispatch
     * workspace record (WS-04, DO-09).
     */
    'workspaces.prune': { input: WorkspacesPruneRequest; output: WorkspacesPruneAnswer }
  }
  interface PluginPanelEvents {
    /**
     * Ask `board.current` again. `settings`: a setting changed, so find the repo again. `disk`:
     * dispatch.json in `dir` changed, whoever ran the Dispatch command (an agent, a terminal, this
     * plugin), so re-read that board. `stamp` is dispatch.json's stamp after the change: a panel
     * already showing that stamp (the one whose action caused it) has nothing to read.
     */
    'board.changed': { reason: 'settings' } | { reason: 'disk'; dir: string; stamp?: string | null }
    /** The step a `task.run` is on, so the panel can say what it is waiting for. */
    'run.progress': { dir: string; id: string; step: RunStep }
    /**
     * A launched run's agent changed state (`status`), its worktree was removed
     * (`workspace-removed`), or the periodic health check raised/cleared a flag (`check`), after
     * ignoring foreign workspaces and dropping repeats (DO-08).
     */
    'agent.progress': AgentProgressEvent
  }
}
