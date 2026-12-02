// The plugin's worker. The panel sends the focused workspace (from `workspace.changed`); the worker
// finds its Orca repo with the orca CLI, looks up the repo's board in the Boards setting, and reads
// it with `dispatch list all --json` and `dispatch status --json`. It watches the board's
// dispatch.json and tells the panel when it changes (ADR 0006). It also keeps the status bar item
// (`contributes.statusBarItems`) current with the focused board's ready and review counts, and
// handles its click command (`open-panel`) by opening the Dispatch panel. `board.openEditor` and
// the `open-board` palette command write `board.dispatch` into the focused workspace when missing
// (kept out of Git through info/exclude) and open it in the main-area board editor (MV-03, MV-07,
// ADR 0012). The panel's actions run
// one `dispatch … --json` mutation each, as actor `user` (ADR 0008). "Run with agent" gives a ready
// task an Orca worktree and a launched agent (src/run-task.ts, ADR 0010). `agent.status.changed` and
// `workspace.removed` are matched to launched runs by worktree path with repeats dropped, as
// plugin-side progress hints that never write dispatch.json (src/agent-events.ts, ADR 0003).
// A launched agent that starts needing attention, or that the health check flags, raises a desktop
// notification; `agent.sendBack` types a nudge into a did-not-finish agent's terminal (AG-04,
// src/agent-attention.ts). `run.sendBrief` types a run's brief into its agent once more when it
// was not confirmed (AG-13, src/brief-delivery.ts).
// `setup.check` runs the Setup checks and caches them until a setting changes (src/setup.ts);
// `setup.skills` runs Install skills / Update skills (src/setup-skills.ts).
// `agents.installed` lists the harnesses Orca can launch for a repo, falling back to claude and
// codex, and caches them the same way (src/harnesses.ts); `task.run` accepts only an agent from that
// list (AG-09). `board.log` reads `dispatch log --json` with the Logs tab's filters (LG-01).
// `task.diff` answers a task's changes from its recorded commits or its workspace, read-only (BP-04).
// Orca transpiles this file on load.
import type { Disposable, OrcaWorkerApi } from 'orca/worker'
import { appendFile, mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { actionArgs } from './actions.ts'
import { deliverBrief, realClock, sendBriefError } from './brief-delivery.ts'
import { flagNotice, SEND_BACK_TIMEOUT_MS, SEND_BACK_WAIT_S, sendBackError, sendBackRun, sendBackText, statusNotice, type AttentionNotice } from './agent-attention.ts'
import {
  AgentEventTracker,
  normalizeWorktreePath,
  parseStoredProgress,
  parseStoredRuns,
  PROGRESS_KEY,
  runStorageKey,
  worktreePathFromWorkspaceId,
  type AgentStatusEvent,
  type TrackedRun,
  type WorkspaceRemovedEvent
} from './agent-events.ts'
import {
  activeRunsForDoingTasks,
  applyHealthCheck,
  evaluateAgentHealth,
  findRunWorktree,
  HEALTH_CHECK_INTERVAL_MS,
  resolveStaleTerminal,
  STALL_THRESHOLD_MS,
  terminalListProbeFromOrca,
  terminalProbeFromOrca,
  worktreeListProbeFromOrca,
  type DoingTask,
  type HealthCheckUpdate,
  type TerminalProbe
} from './agent-health.ts'
import { findBinding, parseBindings, slugFromCanonicalKey, withBinding, type RepoKeys } from './bindings.ts'
import { boardData, parseTask, parseTaskDetail } from './board.ts'
import {
  dispatchInit,
  dispatchListAll,
  dispatchLog,
  dispatchShow,
  dispatchStatus,
  dispatchWorkspaceList,
  runMutation,
  type DispatchError,
  type DispatchResult
} from './dispatch.ts'
import { HarnessCache, harnessListFrom, isHarnessId, repoWorktreeSelector } from './harnesses.ts'
import { BOARD_EDITOR_ID, formatLauncher, LAUNCHER_FILENAME, OPEN_BOARD_COMMAND_ID } from './launcher.ts'
import { LOG_LIMIT, logArgs, normalizeLogFilters, parseLogRecord } from './logs.ts'
import { resolveOrcaBin, runOrca, type OrcaError } from './orca-cli.ts'
import type {
  ActionAnswer,
  ActionError,
  AgentProgress,
  AgentRun,
  BoardData,
  BoardOpenEditorAnswer,
  BoardView,
  DispatchWorkspace,
  HarnessList,
  LogAnswer,
  LogRecord,
  OrcaWorktree,
  PruneItemOutcome,
  RepoSummary,
  ReviewCallback,
  ReviewCallbackAnswer,
  ReviewCallbackListAnswer,
  ReviewRecipientsAnswer,
  RunAnswer,
  RunnerSkillsCheck,
  RunRequest,
  SendBackAnswer,
  SendBriefAnswer,
  SkillsAnswer,
  StateCounts,
  TaskAction,
  TaskDetailAnswer,
  TaskDiffAnswer,
  TerminalSwitchAnswer,
  UnmatchedWorktree,
  ViewError,
  WorkspaceContext,
  WorkspaceEntry,
  WorkspaceOpenAnswer,
  WorkspacesAnswer,
  WorkspacesPruneAnswer,
  WorkspacesPruneRequest,
  WorktreeStatus
} from './protocol.ts'
import { matchWorkspace, type RepoRow, type TerminalRow, type WorktreeRow } from './resolve.ts'
import { expandHome, runProcess } from './run.ts'
import {
  checkReviewCallback,
  parseStoredCallbacks,
  pruneCallbacks,
  REVIEW_CALLBACKS_KEY,
  REVIEW_CALLBACKS_LIMIT,
  reviewCallbackKey,
  reviewRecipients,
  withCallback
} from './review-callback.ts'
import { briefCallbackSection, runTask } from './run-task.ts'
import { readTaskDiff } from './task-diff.ts'
import {
  findPluginKey,
  OPEN_PANEL_COMMAND_ID,
  PANEL_ID,
  PLUGIN_ID,
  statusBarForBoard,
  statusBarForError,
  statusBarHidden,
  statusBarPatchEqual,
  type PluginListRow,
  type StatusBarPatch
} from './status-bar.ts'
import { BoardWatchers, boardStamp } from './watch.ts'
import { defaultRunners, SetupChecker } from './setup.ts'
import { checkSkills, isSkillRunner, runnerSkillsCheck, runSkillsAction } from './setup-skills.ts'
import { parseBriefSend, withReviewCallbacks } from './run-plan.ts'
import {
  boardTaskIndex,
  classifyPruneEntry,
  externalWorktreeSelector,
  matchTrackedRunForWorktree,
  pairWorkspaces,
  parseDispatchWorkspace,
  parseOrcaWorktree,
  parsePorcelainStatus,
  planPruneDone,
  sortWorkspaceEntries,
  workspaceLabel,
  workspaceOpenError
} from './workspaces.ts'

export { HEALTH_CHECK_INTERVAL_MS, PROGRESS_KEY, STALL_THRESHOLD_MS }

/**
 * For tests only: the gh the Setup check runs. The plugin has no gh setting and finds `gh` on
 * PATH; worker tests point this at a stub before mounting the worker.
 */
export const setupTesting = { ghBin: 'gh' }

const defaultHealthSetInterval = (fn: () => unknown, ms: number): unknown =>
  setInterval(() => {
    void fn()
  }, ms)
const defaultHealthClearInterval = (timer: unknown): void => {
  clearInterval(timer as ReturnType<typeof setInterval>)
}

/**
 * For tests only: overrides the periodic health-check interval, stall threshold, clock and timer.
 * Worker tests adjust these before mounting the worker and restore them afterwards.
 */
export const healthTesting = {
  intervalMs: HEALTH_CHECK_INTERVAL_MS,
  stallThresholdMs: STALL_THRESHOLD_MS,
  now: (): number => Date.now(),
  setInterval: defaultHealthSetInterval,
  clearInterval: defaultHealthClearInterval,
  reset(): void {
    this.intervalMs = HEALTH_CHECK_INTERVAL_MS
    this.stallThresholdMs = STALL_THRESHOLD_MS
    this.now = () => Date.now()
    this.setInterval = defaultHealthSetInterval
    this.clearInterval = defaultHealthClearInterval
  }
}

type Config = { boards: string; dispatchPath: string; orcaPath: string }
type Repo = RepoSummary & { canonicalKey: string | null }
type RepoLookup =
  | { ok: true; repo: Repo }
  | { ok: false; kind: 'no-repo'; reason: 'ambiguous' | 'unknown'; candidates: string[] }
  | { ok: false; kind: 'error'; error: ViewError }
type StatusRead = {
  dir: string
  boardName: string
  repoPath: string
  total: number
  counts: StateCounts
  stamp: string | null
}
type StatusOutcome =
  | { kind: 'unbound' }
  | { kind: 'bound'; repoName: string; board: StatusRead }
  | { kind: 'busy'; dir: string; repoName: string }
  | { kind: 'error'; dir: string; repoName: string; stamp: string | null; error: ViewError }
type StatusState =
  | { kind: 'unset' }
  | { kind: 'hidden'; reason: 'no-workspace' | 'no-repo' | 'unbound' | 'error' }
  | { kind: 'bound'; dir: string; repoName: string; stamp: string | null }
  | { kind: 'error'; dir: string; repoName: string | null; stamp: string | null }

const REPO_CACHE_MS = 30_000
/** How often the worker checks dispatch.json's stamp for the status bar while no panel is open. */
export const STATUS_WATCH_INTERVAL_MS = 30_000
const STATUS_BUSY_RETRY_MS = 1_000
/** Plugin storage key of the runs this plugin started, by `<dir>\n<task id>` (for DO-08). */
export const RUNS_KEY = 'runs'
/** How many runs storage keeps; the oldest go first. */
const RUNS_LIMIT = 100
/** An Orca terminal handle, as `orca worktree create --agent` gives it; never read as an option. */
const TERMINAL_HANDLE = /^term_[A-Za-z0-9-]{1,100}$/
/** "Send brief again" finishes inside the panel's 120 s request, readiness wait included. */
const SEND_BRIEF_DEADLINE_MS = 100_000
/** An Orca repo id passed to `--repo id:<id>`; never starts with `-` or holds spaces. */
const REPO_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/
/** A Dispatch task id such as `DE-01`: never starts with `-`, so dispatch cannot read it as an option. */
const TASK_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/
/** A Dispatch workspace id passed to `dispatch workspace remove <id>`; never starts with `-` or holds spaces. */
const WORKSPACE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
/** Max concurrent local `git status --porcelain` probes when listing workspaces. */
const WORKTREE_PROBE_CONCURRENCY = 6
/** Max concurrent `orca terminal show` probes per periodic health check sweep. */
const HEALTH_PROBE_CONCURRENCY = 4
/** Per-worktree timeout for `git status --porcelain`. */
const GIT_STATUS_TIMEOUT_MS = 10_000
/** Timeout for `orca worktree rm` when pruning a clean done worktree. */
const WORKTREE_RM_TIMEOUT_MS = 60_000
/** How many focused contexts the worker remembers the repo of, for `board.current` with `reuse`. */
const RESOLVED_LIMIT = 32

let cleanup: (() => void) | null = null

export default function activate(orca: OrcaWorkerApi): void {
  cleanup?.()
  let deactivated = false
  let repoCache: { at: number; bin: string; repos: Repo[] } | null = null
  let pluginKeyCache: { at: number; bin: string; key: string; hasBoardEditor: boolean } | null = null
  /** Context key -> repo id, from the last time that context was resolved. */
  const resolved = new Map<string, string>()
  let focusedContext: WorkspaceContext | null | undefined = undefined
  let statusState: StatusState = { kind: 'unset' }
  let lastStatusPatch: StatusBarPatch | null = null
  let statusSeq = 0
  let statusBusyTimer: ReturnType<typeof setTimeout> | null = null
  let suppressSettingsSync = false
  let skillsGen = 0
  const harnesses = new HarnessCache()
  const setup = new SetupChecker(
    defaultRunners(setupTesting.ghBin, process.execPath, (orcaPath, repoId) =>
      listHarnesses(resolveOrcaBin(orcaPath), repoId, null, false, false)
    )
  )
  /** Install / Update skills run one at a time: two at once would write the same folders. */
  let skillsQueue: Promise<unknown> = Promise.resolve()
  /** Safe workspace pruning runs one at a time so concurrent requests never race on the same worktrees. */
  let pruneQueue: Promise<unknown> = Promise.resolve()

  /**
   * Pre-run skills check for one runner before `task.run` (AG-07, issue #22). Waits for any
   * in-flight `setup.skills` install/update first, runs `dispatch skills list --json` fresh, and
   * updates Setup's skills cache so the Setup section stays in sync without listing twice.
   */
  async function checkRunSkills(
    input: { dir?: unknown; agent?: unknown } | undefined,
    signal?: AbortSignal
  ): Promise<RunnerSkillsCheck> {
    const agent = typeof input?.agent === 'string' ? input.agent.trim() : ''
    if (!isHarnessId(agent))
      return { status: 'error', runner: agent, message: `Not a valid agent id: ${agent || String(input?.agent)}.` }
    const dir = boardDir(input?.dir)
    if (!dir) return { status: 'error', runner: agent, message: `Not a board directory: ${String(input?.dir)}` }
    await skillsQueue
    if (signal?.aborted) return { status: 'error', runner: agent, message: 'Cancelled.' }
    const gen = skillsGen
    const cfg = await config()
    const checked = await checkSkills({ bin: cfg.dispatchPath, dir, signal })
    if (gen === skillsGen && checked.status !== 'error') setup.cacheSkills(cfg.dispatchPath, dir, checked)
    return runnerSkillsCheck(checked, agent)
  }

  async function skillsAction(input: { dir?: unknown; action?: unknown; runners?: unknown } | undefined): Promise<SkillsAnswer> {
    const action = input?.action
    if (action !== 'install' && action !== 'update') return { ok: false, message: `Unknown skills action: ${String(action)}.`, warnings: [] }
    const asked: unknown = input?.runners
    const runners = [...new Set(Array.isArray(asked) ? asked.filter(isSkillRunner) : [])]
    if (runners.length === 0) return { ok: false, message: 'No runner to install skills for.', warnings: [] }
    const cfg = await config()
    const dir = boardDir(input?.dir)
    skillsGen++
    const run = skillsQueue.then(() => runSkillsAction({ bin: cfg.dispatchPath, dir, action, runners }))
    skillsQueue = run.catch(() => {})
    try {
      const answer = await run.catch((e: unknown): SkillsAnswer => ({ ok: false, message: `Could not run dispatch skills ${action}: ${e instanceof Error ? e.message : String(e)}`, warnings: [] }))
      orca.log(`skills ${action} (${runners.join(', ')}) in ${dir ?? 'global'}: ${answer.message}`)
      return answer
    } finally {
      skillsGen++
      setup.clearSkills()
    }
  }

  function clearBusyTimer(): void {
    if (statusBusyTimer !== null) {
      clearTimeout(statusBusyTimer)
      statusBusyTimer = null
    }
  }

  const watchers = new BoardWatchers({
    onChange: (dir, stamp) => {
      orca.log(`dispatch.json changed in ${dir}`)
      orca.panels.post('board.changed', { reason: 'disk', dir, stamp })
      if ((statusState.kind === 'bound' || statusState.kind === 'error') && statusState.dir === dir) {
        if (statusState.stamp !== stamp)
          void refreshStatusBoard(dir, statusState.repoName ?? '')
      }
    },
    log: (m) => orca.log(m)
  })
  const tracker = new AgentEventTracker({ now: () => healthTesting.now() })
  /** Cached `doing` tasks per normalized board directory, keyed by `dispatch.json` stamp (ADR 0006). */
  const doingByBoard = new Map<string, { stamp: string; doing: DoingTask[] }>()
  let eventQueue: Promise<void> = Promise.resolve()
  /**
   * Counts `reviewCallback.set`s in this worker. `callbackSetAt` keeps the count each key was last
   * set at, so a board read never prunes a callback set after its `list all` ran (a task created
   * meanwhile is not in that list yet). Bounded like storage; older entries predate any read.
   */
  let callbackGen = 0
  const callbackSetAt = new Map<string, number>()
  let healthCheckInFlight = false

  function enqueueEvent<T>(task: () => Promise<T>): Promise<T> {
    const next = eventQueue.then(task, task)
    eventQueue = next.then(
      () => {},
      () => {}
    )
    return next
  }

  function recordDoing(dir: string, stamp: string | null, doing: DoingTask[]): void {
    const norm = normalizeWorktreePath(dir)
    if (!norm) return
    if (stamp) doingByBoard.set(norm, { stamp, doing })
    else doingByBoard.delete(norm)
  }

  async function config(): Promise<Config> {
    const s = await orca.settings.get()
    const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback)
    return { boards: str(s.boards, ''), dispatchPath: str(s.dispatchPath, 'dispatch'), orcaPath: str(s.orcaPath, '') }
  }

  async function repos(bin: string, signal?: AbortSignal): Promise<{ ok: true; repos: Repo[] } | { ok: false; error: ViewError }> {
    if (repoCache && repoCache.bin === bin && Date.now() - repoCache.at < REPO_CACHE_MS)
      return { ok: true, repos: repoCache.repos }
    const out = await runOrca<{ repos?: RepoRow[] }>(['repo', 'list'], { bin, signal })
    if (!out.ok) return { ok: false, error: fromOrca(out.error) }
    const list = (out.value?.repos ?? []).map(toRepo)
    repoCache = { at: Date.now(), bin, repos: list }
    return { ok: true, repos: list }
  }

  async function resolveRepo(
    context: WorkspaceContext,
    bin: string,
    reuse: boolean,
    signal?: AbortSignal
  ): Promise<RepoLookup> {
    const key = contextKey(context)
    const remembered = reuse ? resolved.get(key) : undefined
    if (remembered) {
      const known = await repos(bin, signal)
      const repo = known.ok ? known.repos.find((r) => r.id === remembered) : undefined
      if (repo) return { ok: true, repo }
    }
    const worktrees = await runOrca<{ worktrees?: WorktreeRow[] }>(['worktree', 'list'], { bin, signal })
    if (!worktrees.ok) return { ok: false, kind: 'error', error: fromOrca(worktrees.error) }
    const match = await matchWorkspace(context, worktrees.value?.worktrees ?? [], async () => {
      const out = await runOrca<{ terminals?: TerminalRow[] }>(['terminal', 'list'], { bin, signal })
      return out.ok ? (out.value?.terminals ?? []) : null
    })
    if (match.kind !== 'found')
      return {
        ok: false,
        kind: 'no-repo',
        reason: match.kind === 'ambiguous' ? 'ambiguous' : 'unknown',
        candidates: match.kind === 'ambiguous' ? match.candidates.map((c) => c.path) : []
      }
    const known = await repos(bin, signal)
    if (!known.ok) return { ok: false, kind: 'error', error: known.error }
    const repo = known.repos.find((r) => r.id === match.repoId)
    if (!repo)
      return {
        ok: false,
        kind: 'error',
        error: { code: 'unknown_repo', message: `Orca does not list the repo of ${match.worktreePath}.` }
      }
    resolved.delete(key)
    resolved.set(key, repo.id)
    if (resolved.size > RESOLVED_LIMIT) resolved.delete(resolved.keys().next().value as string)
    return { ok: true, repo }
  }

  async function current(context: WorkspaceContext | null, reuse: boolean, signal?: AbortSignal): Promise<BoardView> {
    if (!context) return { state: 'no-workspace' }
    const cfg = await config()
    const found = await resolveRepo(context, resolveOrcaBin(cfg.orcaPath), reuse, signal)
    if (!found.ok) {
      if (found.kind === 'no-repo')
        return { state: 'no-repo', workspace: context.displayName, reason: found.reason, candidates: found.candidates }
      return { state: 'error', repo: null, dir: null, error: found.error }
    }
    return viewForRepo(found.repo, cfg, signal)
  }

  async function create(repoId: string, rawDir: string, signal?: AbortSignal): Promise<BoardView> {
    const cfg = await config()
    const known = await repos(resolveOrcaBin(cfg.orcaPath), signal)
    if (!known.ok) return { state: 'error', repo: null, dir: null, error: known.error }
    const repo = known.repos.find((r) => r.id === repoId)
    if (!repo)
      return { state: 'error', repo: null, dir: null, error: { code: 'unknown_repo', message: `Orca does not list repo ${repoId}.` } }
    const dir = path.normalize(expandHome(rawDir.trim()))
    const fail = (error: ViewError): BoardView => ({ state: 'error', repo: summary(repo), dir, error })
    if (!path.isAbsolute(dir))
      return fail({ code: 'invalid_dir', message: 'The board directory must be an absolute path or start with ~.' })
    if (await isInside(dir, repo.path))
      return fail({
        code: 'inside_repo',
        message:
          'Choose a directory outside the repository: dispatch init writes dispatch.json, dispatch.log and the agent skills there.'
      })
    try {
      await mkdir(dir, { recursive: true })
    } catch (e) {
      return fail({ code: 'invalid_dir', message: `Could not create ${dir}: ${(e as Error).message}` })
    }
    const opts = { bin: cfg.dispatchPath, cwd: dir, signal }
    const init = await dispatchInit(repo.path, opts)
    if (!init.ok) return fail(fromDispatch(init.error))
    const status = await dispatchStatus(opts)
    if (!status.ok) return fail(fromDispatch(status.error))
    const recorded = path.resolve(dir, status.value.board.repo_path)
    if (!(await samePath(recorded, repo.path)))
      return fail({ code: 'board_mismatch', message: `${dir} already holds a board for ${recorded}. Choose another directory.` })
    const createdFor = focusedContext
    const focusedMatches = Boolean(createdFor && resolved.get(contextKey(createdFor)) === repo.id)
    const boards = withBinding(cfg.boards, keys(repo), repo.slug ?? repo.id, dir)
    suppressSettingsSync = true
    try {
      await orca.settings.set('boards', boards)
    } finally {
      suppressSettingsSync = false
    }
    orca.log(`bound ${repo.slug ?? repo.id} to ${dir}`)
    const view = await viewForRepo(repo, { ...cfg, boards }, signal)
    if (focusedMatches && sameWorkspace(focusedContext, createdFor)) await syncStatusFromView(view)
    return view
  }

  async function viewForRepo(repo: Repo, cfg: Config, signal?: AbortSignal): Promise<BoardView> {
    const parsed = parseBindings(cfg.boards)
    const problems = parsed.problems.map((p) => `Boards line ${p.line}: ${p.reason}`)
    const binding = findBinding(parsed.bindings, keys(repo))
    const r = summary(repo)

    if (binding) {
      if (!(await exists(binding.dir))) return { state: 'unbound', repo: r, dir: binding.dir, fromSetting: true, problems }
      const read = await readBoard(binding.dir, cfg, signal)
      if (!read.ok) {
        if (read.error.code === 'no_board')
          return { state: 'unbound', repo: r, dir: binding.dir, fromSetting: true, problems }
        return { state: 'error', repo: r, dir: binding.dir, error: fromDispatch(read.error) }
      }
      const board = read.value
      const mismatch = (await samePath(board.repoPath, repo.path))
        ? null
        : `This board records ${board.repoPath}, not ${repo.path}.`
      return { state: 'bound', repo: r, board, source: 'setting', mismatch, problems }
    }

    // Dispatch's recommended layout: the workflow directory is the repo's parent.
    const parent = path.dirname(repo.path)
    if (await exists(path.join(parent, 'dispatch.json'))) {
      const status = await dispatchStatus({ bin: cfg.dispatchPath, cwd: parent, signal })
      if (!status.ok && status.error.code !== 'no_board')
        return { state: 'error', repo: r, dir: parent, error: fromDispatch(status.error) }
      // Only a board that records this repo is taken as its board; then read it whole.
      if (status.ok && (await samePath(path.resolve(parent, status.value.board.repo_path), repo.path))) {
        const read = await readBoard(parent, cfg, signal)
        if (!read.ok) return { state: 'error', repo: r, dir: parent, error: fromDispatch(read.error) }
        return { state: 'bound', repo: r, board: read.value, source: 'detected', mismatch: null, problems }
      }
    }
    return { state: 'unbound', repo: r, dir: suggestDir(repo.path), fromSetting: false, problems }
  }

  /**
   * The board a board file names (`board.open`, ADR 0012): read like a bound board, its repo the
   * Orca repo at the path dispatch.json records. Boards is only consulted, never written: a
   * directory no line binds to this repo still opens, marked `file`.
   */
  async function openBoard(rawDir: unknown, signal?: AbortSignal): Promise<BoardView> {
    const raw = typeof rawDir === 'string' ? expandHome(rawDir.trim()) : ''
    const fail = (error: ViewError, at: string | null): BoardView => ({ state: 'error', repo: null, dir: at, error })
    if (!path.isAbsolute(raw))
      return fail({ code: 'invalid_dir', message: 'The board file must name an absolute directory, or one starting with ~.' }, null)
    // resolve, not normalize: `/boards/x/` is the same board as `/boards/x`.
    const dir = path.resolve(raw)
    if (!(await dirExists(dir))) return fail({ code: 'missing_dir', message: `${dir} does not exist or is not a directory.` }, dir)
    if (!(await exists(path.join(dir, 'dispatch.json'))))
      return fail({ code: 'no_board', message: `${dir} holds no dispatch.json. Create the board from the Dispatch panel, or run dispatch init there.` }, dir)
    const cfg = await config()
    const read = await readBoard(dir, cfg, signal)
    if (!read.ok) return fail(fromDispatch(read.error), dir)
    const board = read.value
    const known = await repos(resolveOrcaBin(cfg.orcaPath), signal)
    if (!known.ok) return fail(known.error, dir)
    let repo: Repo | undefined
    for (const r of known.repos)
      if (await samePath(r.path, board.repoPath)) {
        repo = r
        break
      }
    if (!repo)
      return fail({
        code: 'unknown_repo',
        message: `This board records ${board.repoPath}, which is not a repo in Orca. Add that repo to Orca to open its board here.`
      }, dir)
    const parsed = parseBindings(cfg.boards)
    const problems = parsed.problems.map((p) => `Boards line ${p.line}: ${p.reason}`)
    const binding = findBinding(parsed.bindings, keys(repo))
    const source = binding
      ? (await samePath(binding.dir, dir))
        ? 'setting'
        : 'file'
      : (await samePath(path.dirname(repo.path), dir))
        ? 'detected'
        : 'file'
    return { state: 'bound', repo: summary(repo), board, source, mismatch: null, problems }
  }

  /**
   * The whole board in `dir`: `list all` for tasks and groups, then `status` for its warnings. The
   * stamp is taken first, so a change landing during the reads still counts as a change, and the
   * directory is watched from here on (ADR 0006).
   */
  async function readBoard(dir: string, cfg: Config, signal?: AbortSignal): Promise<DispatchResult<BoardData>> {
    const stamp = await boardStamp(dir)
    const callbacksBefore = callbackGen
    const opts = { bin: cfg.dispatchPath, cwd: dir, signal }
    const list = await dispatchListAll(opts)
    if (!list.ok) return list
    const status = await dispatchStatus(opts)
    if (!status.ok) return status
    watchers.arm(dir, stamp)
    const repoPath = path.resolve(dir, list.value.board.repo_path)
    const data = boardData({ dir, repoPath, list: list.value, status: status.value, stamp })
    recordDoing(
      dir,
      stamp,
      data.tasks.filter((t) => t.state === 'doing').map((t) => ({ id: t.id, assignedTo: t.assignedTo }))
    )
    await dropCallbacks(dir, data.tasks.map((t) => t.id), callbacksBefore)
    return { ok: true, value: data }
  }

  /**
   * One-command read (`dispatch status --json`) for the status bar when no panel is open. The stamp
   * is taken before running Dispatch so a save during the read is still caught.
   */
  async function readStatusSummary(dir: string, cfg: Config, signal?: AbortSignal): Promise<DispatchResult<StatusRead>> {
    const stamp = await boardStamp(dir)
    const status = await dispatchStatus({ bin: cfg.dispatchPath, cwd: dir, signal })
    if (!status.ok) return status
    if (status.value.summary.states.doing === 0) recordDoing(dir, stamp, [])
    const repoPath = path.resolve(dir, status.value.board.repo_path)
    return {
      ok: true,
      value: {
        dir,
        boardName: status.value.board.name,
        repoPath,
        total: status.value.summary.total,
        counts: status.value.summary.states,
        stamp
      }
    }
  }

  async function statusForRepo(repo: Repo, cfg: Config): Promise<StatusOutcome> {
    const parsed = parseBindings(cfg.boards)
    const binding = findBinding(parsed.bindings, keys(repo))
    if (binding) {
      if (!(await exists(binding.dir))) return { kind: 'unbound' }
      const read = await readStatusSummary(binding.dir, cfg)
      if (!read.ok) {
        if (read.error.code === 'no_board') return { kind: 'unbound' }
        if (read.error.code === 'busy') return { kind: 'busy', dir: binding.dir, repoName: repo.name }
        const stamp = await boardStamp(binding.dir)
        watchers.arm(binding.dir, stamp)
        return { kind: 'error', dir: binding.dir, repoName: repo.name, stamp, error: fromDispatch(read.error) }
      }
      watchers.arm(binding.dir, read.value.stamp)
      return { kind: 'bound', repoName: repo.name, board: read.value }
    }

    const parent = path.dirname(repo.path)
    if (await exists(path.join(parent, 'dispatch.json'))) {
      const read = await readStatusSummary(parent, cfg)
      if (!read.ok) {
        if (read.error.code === 'no_board') return { kind: 'unbound' }
        if (read.error.code === 'busy') return { kind: 'busy', dir: parent, repoName: repo.name }
        const stamp = await boardStamp(parent)
        watchers.arm(parent, stamp)
        return { kind: 'error', dir: parent, repoName: repo.name, stamp, error: fromDispatch(read.error) }
      }
      if (await samePath(read.value.repoPath, repo.path)) {
        watchers.arm(parent, read.value.stamp)
        return { kind: 'bound', repoName: repo.name, board: read.value }
      }
    }
    return { kind: 'unbound' }
  }

  async function pushStatusBar(patch: StatusBarPatch): Promise<void> {
    if (deactivated || !orca.host.has('statusBar.update')) return
    if (statusBarPatchEqual(lastStatusPatch, patch)) return
    lastStatusPatch = patch
    try {
      await orca.host.call('statusBar.update', patch)
    } catch (e) {
      if (lastStatusPatch === patch) lastStatusPatch = null
      orca.log(`statusBar.update failed: ${(e as Error).message}`)
    }
  }

  async function syncStatusFromView(view: BoardView): Promise<void> {
    clearBusyTimer()
    statusSeq++
    switch (view.state) {
      case 'no-workspace':
      case 'no-repo':
      case 'unbound':
        statusState = { kind: 'hidden', reason: view.state }
        await pushStatusBar(statusBarHidden())
        return
      case 'bound':
        statusState = { kind: 'bound', dir: view.board.dir, repoName: view.repo.name, stamp: view.board.stamp }
        await pushStatusBar(
          statusBarForBoard({
            repoName: view.repo.name,
            boardName: view.board.name,
            dir: view.board.dir,
            total: view.board.total,
            counts: view.board.counts
          })
        )
        return
      case 'error':
        if (view.error.code === 'busy' && statusState.kind === 'bound' && statusState.dir === view.dir) return
        if (view.dir) {
          const stamp = await boardStamp(view.dir)
          watchers.arm(view.dir, stamp)
          statusState = { kind: 'error', dir: view.dir, repoName: view.repo?.name ?? null, stamp }
          await pushStatusBar(statusBarForError({ repoName: view.repo?.name ?? null, error: view.error }))
        } else {
          statusState = { kind: 'hidden', reason: 'error' }
          await pushStatusBar(statusBarHidden())
        }
    }
  }

  async function syncStatusFromBoard(board: BoardData): Promise<void> {
    if ((statusState.kind !== 'bound' && statusState.kind !== 'error') || statusState.dir !== board.dir) return
    clearBusyTimer()
    statusSeq++
    const repoName = statusState.repoName ?? board.name
    statusState = { kind: 'bound', dir: board.dir, repoName, stamp: board.stamp }
    await pushStatusBar(
      statusBarForBoard({
        repoName,
        boardName: board.name,
        dir: board.dir,
        total: board.total,
        counts: board.counts
      })
    )
  }

  async function syncStatusForContext(
    context: WorkspaceContext | null,
    { reuse = false, retried = false }: { reuse?: boolean; retried?: boolean } = {}
  ): Promise<void> {
    clearBusyTimer()
    const mine = ++statusSeq
    if (!context) {
      statusState = { kind: 'hidden', reason: 'no-workspace' }
      await pushStatusBar(statusBarHidden())
      return
    }
    const cfg = await config()
    const found = await resolveRepo(context, resolveOrcaBin(cfg.orcaPath), reuse)
    if (mine !== statusSeq || deactivated) return
    if (!found.ok) {
      statusState = { kind: 'hidden', reason: found.kind === 'no-repo' ? 'no-repo' : 'error' }
      await pushStatusBar(statusBarHidden())
      return
    }
    const out = await statusForRepo(found.repo, cfg)
    if (mine !== statusSeq || deactivated) return
    switch (out.kind) {
      case 'unbound':
        statusState = { kind: 'hidden', reason: 'unbound' }
        await pushStatusBar(statusBarHidden())
        return
      case 'bound':
        statusState = { kind: 'bound', dir: out.board.dir, repoName: out.repoName, stamp: out.board.stamp }
        await pushStatusBar(
          statusBarForBoard({
            repoName: out.repoName,
            boardName: out.board.boardName,
            dir: out.board.dir,
            total: out.board.total,
            counts: out.board.counts
          })
        )
        return
      case 'busy':
        // Keep counts only when this same board was already shown; switching onto a different busy
        // board must not leave the previous repo's counts on screen or let its watcher cancel retry.
        if (statusState.kind !== 'bound' || statusState.dir !== out.dir) {
          statusState = { kind: 'hidden', reason: 'error' }
          await pushStatusBar(statusBarHidden())
        }
        if (!retried) {
          statusBusyTimer = setTimeout(() => {
            statusBusyTimer = null
            if (mine === statusSeq && !deactivated) void syncStatusForContext(context, { reuse: true, retried: true })
          }, STATUS_BUSY_RETRY_MS)
          unrefTimer(statusBusyTimer)
        }
        return
      case 'error':
        statusState = { kind: 'error', dir: out.dir, repoName: out.repoName, stamp: out.stamp }
        await pushStatusBar(statusBarForError({ repoName: out.repoName, error: out.error }))
    }
  }

  async function refreshStatusBoard(
    dir: string,
    repoName: string,
    { retried = false }: { retried?: boolean } = {}
  ): Promise<void> {
    clearBusyTimer()
    const mine = ++statusSeq
    const cfg = await config()
    const read = await readStatusSummary(dir, cfg)
    if (mine !== statusSeq || deactivated) return
    if (!read.ok) {
      if (read.error.code === 'no_board') {
        statusState = { kind: 'hidden', reason: 'unbound' }
        await pushStatusBar(statusBarHidden())
        return
      }
      if (read.error.code === 'busy') {
        if (!retried) {
          statusBusyTimer = setTimeout(() => {
            statusBusyTimer = null
            if (mine === statusSeq && !deactivated) void refreshStatusBoard(dir, repoName, { retried: true })
          }, STATUS_BUSY_RETRY_MS)
          unrefTimer(statusBusyTimer)
        }
        return
      }
      const stamp = await boardStamp(dir)
      watchers.arm(dir, stamp)
      statusState = { kind: 'error', dir, repoName, stamp }
      await pushStatusBar(statusBarForError({ repoName, error: fromDispatch(read.error) }))
      return
    }
    watchers.arm(dir, read.value.stamp)
    statusState = { kind: 'bound', dir, repoName, stamp: read.value.stamp }
    await pushStatusBar(
      statusBarForBoard({
        repoName,
        boardName: read.value.boardName,
        dir,
        total: read.value.total,
        counts: read.value.counts
      })
    )
  }

  async function checkStatusStamp(): Promise<void> {
    if (deactivated || (statusState.kind !== 'bound' && statusState.kind !== 'error')) return
    const { dir, repoName, stamp: known } = statusState
    watchers.arm(dir)
    const stamp = await boardStamp(dir)
    if (deactivated || (statusState.kind !== 'bound' && statusState.kind !== 'error') || statusState.dir !== dir) return
    if (stamp !== known) await refreshStatusBoard(dir, repoName ?? '')
  }

  async function resolvePluginKey(
    bin: string,
    force: boolean,
    editorId: string | null,
    signal?: AbortSignal
  ): Promise<{ ok: true; key: string; cached: boolean } | { ok: false; error: ViewError }> {
    if (
      !force &&
      pluginKeyCache &&
      pluginKeyCache.bin === bin &&
      Date.now() - pluginKeyCache.at < REPO_CACHE_MS &&
      (!editorId || pluginKeyCache.hasBoardEditor)
    )
      return { ok: true, key: pluginKeyCache.key, cached: true }
    const out = await runOrca<{ plugins?: PluginListRow[] }>(['plugin', 'list'], { bin, signal })
    if (!out.ok) return { ok: false, error: fromOrca(out.error) }
    const rows = out.value?.plugins ?? []
    const key = findPluginKey(rows, { pluginId: PLUGIN_ID, panelId: PANEL_ID, ...(editorId ? { editorId } : {}) })
    if (!key)
      return {
        ok: false,
        error: {
          code: 'plugin_not_found',
          message: editorId
            ? 'Could not find the enabled Dispatch Orca plugin to open the board editor.'
            : 'Could not find the enabled Dispatch Orca plugin to open its panel.'
        }
      }
    const hasBoardEditor =
      editorId === BOARD_EDITOR_ID ||
      findPluginKey(rows, { pluginId: PLUGIN_ID, panelId: PANEL_ID, editorId: BOARD_EDITOR_ID }) === key
    pluginKeyCache = { at: Date.now(), bin, key, hasBoardEditor }
    return { ok: true, key, cached: false }
  }

  async function runPluginOpen(
    bin: string,
    targetArgs: readonly string[],
    { editorId, label, signal }: { editorId: string | null; label: string; signal?: AbortSignal }
  ): Promise<{ ok: true } | { ok: false; error: ViewError }> {
    const resolvedKey = await resolvePluginKey(bin, false, editorId, signal)
    if (!resolvedKey.ok) {
      orca.log(`${label}: ${resolvedKey.error.message}`)
      return resolvedKey
    }
    let opened = await runOrca(['plugin', 'open', resolvedKey.key, ...targetArgs], { bin, signal })
    if (!opened.ok && resolvedKey.cached) {
      pluginKeyCache = null
      const fresh = await resolvePluginKey(bin, true, editorId, signal)
      if (!fresh.ok) {
        orca.log(`${label}: ${fresh.error.message}`)
        return fresh
      }
      if (fresh.key !== resolvedKey.key)
        opened = await runOrca(['plugin', 'open', fresh.key, ...targetArgs], { bin, signal })
    }
    if (!opened.ok) {
      pluginKeyCache = null
      const error = fromOrca(opened.error)
      orca.log(`${label}: ${error.message}`)
      return { ok: false, error }
    }
    return { ok: true }
  }

  async function openPanel(signal?: AbortSignal): Promise<void> {
    const cfg = await config()
    const bin = resolveOrcaBin(cfg.orcaPath)
    const opened = await runPluginOpen(bin, ['--panel', PANEL_ID], { editorId: null, label: 'open-panel', signal })
    if (!opened.ok) throw new Error(opened.error.message)
  }

  /**
   * The focused workspace's local root, where Open board writes its board file so Orca opens the
   * editor in place instead of adding a folder project for the board directory (MV-07): a Git
   * worktree's root, or a folder workspace's folder. Uses `given` (the panel's context) when it is
   * one, else the worker's own focus. Never creates anything.
   */
  async function focusedWorkspaceRoot(
    given: unknown,
    bin: string,
    signal?: AbortSignal
  ): Promise<{ ok: true; root: string } | { ok: false; error: ViewError }> {
    let ctx: WorkspaceContext | null | undefined = isContext(given) ? given : focusedContext
    if (ctx === undefined && orca.host.has('workspace.readContext')) {
      try {
        ctx = await orca.host.call('workspace.readContext', undefined, signal ? { signal } : undefined)
      } catch {
        ctx = null
      }
    }
    if (!ctx)
      return {
        ok: false,
        error: { code: 'no_workspace', message: 'No workspace is focused. Focus a local workspace to open its Dispatch board there.' }
      }
    const notLocal = (where: string): { ok: false; error: ViewError } => ({
      ok: false,
      error: {
        code: 'not_local',
        message: `"${ctx!.displayName}" is not a local workspace (${where}). Open board writes ${LAUNCHER_FILENAME} in the focused workspace, so focus a local one.`
      }
    })
    const listed = await runOrca<{ worktrees?: WorktreeRow[] }>(['worktree', 'list'], { bin, signal })
    if (!listed.ok) return { ok: false, error: fromOrca(listed.error) }
    const rows = listed.value?.worktrees ?? []
    const match = await matchWorkspace(ctx, rows, async () => {
      const out = await runOrca<{ terminals?: TerminalRow[] }>(['terminal', 'list'], { bin, signal })
      return out.ok ? (out.value?.terminals ?? []) : null
    })
    if (match.kind === 'found') {
      const row = rows.find((w) => w.path === match.worktreePath)
      if (!isLocalHost(row?.hostId)) return notLocal(`it is on ${String(row?.hostId)}`)
      if (!path.isAbsolute(match.worktreePath) || !(await dirExists(match.worktreePath)))
        return notLocal(`${match.worktreePath} is not a directory here`)
      return { ok: true, root: match.worktreePath }
    }
    const folder = await focusedFolder(ctx, signal)
    if (folder) {
      if (!isLocalHost(folder.hostId)) return notLocal(`it is on ${String(folder.hostId)}`)
      if (!path.isAbsolute(folder.path) || !(await dirExists(folder.path))) return notLocal(`${folder.path} is not a directory here`)
      return { ok: true, root: folder.path }
    }
    return {
      ok: false,
      error: {
        code: 'no_workspace',
        message:
          match.kind === 'ambiguous'
            ? `Could not tell which worktree "${ctx.displayName}" is (${match.candidates.length} matching worktrees). Open a terminal in this workspace and try again.`
            : `"${ctx.displayName}" is not a worktree or folder workspace Orca lists.`
      }
    }
  }

  /**
   * Writes `<root>/board.dispatch` naming the board in `dir` (checked by `boardDirError`) when
   * missing, never overwriting an existing file and never touching `dispatch.json`, after keeping it
   * out of Git (`excludeBoardFile`).
   */
  async function ensureLauncherFile(
    dir: string,
    root: string
  ): Promise<{ ok: true; file: string; created: boolean } | { ok: false; error: ViewError }> {
    const file = path.join(root, LAUNCHER_FILENAME)
    const excluded = await excludeBoardFile(root)
    orca.log(`open-board: ${excluded}`)
    try {
      await writeFile(file, formatLauncher(dir), { flag: 'wx', encoding: 'utf8' })
      return { ok: true, file, created: true }
    } catch (e) {
      const code = (e as { code?: unknown })?.code
      if (code === 'EEXIST') {
        try {
          const info = await stat(file)
          if (info.isFile()) return { ok: true, file, created: false }
          return { ok: false, error: { code: 'launcher_failed', message: `${file} already exists and is not a regular file.` } }
        } catch (statErr) {
          return {
            ok: false,
            error: { code: 'launcher_failed', message: `Could not read ${file}: ${(statErr as Error).message}` }
          }
        }
      }
      return { ok: false, error: { code: 'launcher_failed', message: `Could not create ${file}: ${(e as Error).message}` } }
    }
  }

  /**
   * Writes `board.dispatch` for the board in `dir` into the focused workspace (MV-07) when missing
   * and opens it in Orca's main-area board editor (`orca plugin open <key> --editor <file>`, MV-03).
   */
  async function openBoardInMain(rawDir: unknown, context: unknown, signal?: AbortSignal): Promise<BoardOpenEditorAnswer> {
    const raw = typeof rawDir === 'string' ? expandHome(rawDir.trim()) : ''
    if (!raw || !path.isAbsolute(raw))
      return { ok: false, error: { code: 'invalid_dir', message: `Not a board directory: ${String(rawDir)}` } }
    if (signal?.aborted) return { ok: false, error: { code: 'cancelled', message: 'Cancelled.' } }
    const dir = path.resolve(raw)
    // The board directory is checked first: it needs no CLI call, and its error is the one to fix.
    const badDir = await boardDirError(dir)
    if (badDir) {
      orca.log(`open-board: ${badDir.message}`)
      return { ok: false, error: badDir }
    }
    const cfg = await config()
    const bin = resolveOrcaBin(cfg.orcaPath)
    const root = await focusedWorkspaceRoot(context, bin, signal)
    if (!root.ok) {
      orca.log(`open-board: ${root.error.message}`)
      return root
    }
    if (signal?.aborted) return { ok: false, error: { code: 'cancelled', message: 'Cancelled.' } }
    const ensured = await ensureLauncherFile(dir, root.root)
    if (!ensured.ok) {
      orca.log(`open-board: ${ensured.error.message}`)
      return ensured
    }
    if (signal?.aborted) return { ok: false, error: { code: 'cancelled', message: 'Cancelled.' } }
    const opened = await runPluginOpen(bin, ['--editor', ensured.file], {
      editorId: BOARD_EDITOR_ID,
      label: 'open-board',
      signal
    })
    if (!opened.ok) return opened
    orca.log(`open-board: opened ${ensured.file}${ensured.created ? ' (created)' : ''}`)
    return { ok: true, file: ensured.file, created: ensured.created }
  }

  /** The focused workspace's row in `workspace.list` when it is a folder workspace (any host), or null. */
  async function focusedFolder(
    ctx: WorkspaceContext,
    signal?: AbortSignal
  ): Promise<{ path: string; hostId: unknown } | null> {
    if (!orca.host.has('workspace.list')) return null
    try {
      const listed = await orca.host.call('workspace.list', undefined, signal ? { signal } : undefined)
      const folders = (listed?.workspaces ?? []).filter((w) => w.kind === 'folder' && typeof w.path === 'string' && w.path !== '')
      const rawId = (ctx as { workspaceId?: unknown }).workspaceId
      const ctxId = typeof rawId === 'string' && rawId !== '' ? rawId : null
      let match = ctxId ? folders.find((w) => w.id === ctxId) : undefined
      if (!match && ctx.branch === '') {
        const byName = folders.filter((w) => w.name === ctx.displayName)
        if (byName.length === 1) match = byName[0]
      }
      return match ? { path: match.path, hostId: (match as { hostId?: unknown }).hostId } : null
    } catch {
      return null
    }
  }

  /**
   * When the focused workspace is a local folder workspace (not a Git worktree) that holds
   * `dispatch.json` — for example the board folder an earlier Open board made Orca add — returns its path.
   */
  async function folderBoardDir(ctx: WorkspaceContext, signal?: AbortSignal): Promise<string | null> {
    const folder = await focusedFolder(ctx, signal)
    if (!folder || !isLocalHost(folder.hostId)) return null
    return (await exists(path.join(folder.path, 'dispatch.json'))) ? folder.path : null
  }

  /**
   * Resolves the board directory for `repo` without reading all tasks: uses a Boards binding
   * directly when its `dispatch.json` exists, otherwise checks Dispatch's parent-dir layout with
   * `dispatch status --json` to confirm it belongs to this repo.
   */
  async function boardDirForRepo(
    repo: Repo,
    cfg: Config,
    signal?: AbortSignal
  ): Promise<
    | { kind: 'bound'; dir: string }
    | { kind: 'unbound'; fromSetting: true; dir: string }
    | { kind: 'unbound'; fromSetting: false }
    | { kind: 'error'; error: ViewError }
  > {
    const parsed = parseBindings(cfg.boards)
    const binding = findBinding(parsed.bindings, keys(repo))
    if (binding) {
      if ((await dirExists(binding.dir)) && (await exists(path.join(binding.dir, 'dispatch.json'))))
        return { kind: 'bound', dir: binding.dir }
      return { kind: 'unbound', fromSetting: true, dir: binding.dir }
    }
    const parent = path.dirname(repo.path)
    if (await exists(path.join(parent, 'dispatch.json'))) {
      const status = await dispatchStatus({ bin: cfg.dispatchPath, cwd: parent, signal })
      if (!status.ok) {
        if (status.error.code === 'no_board') return { kind: 'unbound', fromSetting: false }
        return { kind: 'error', error: fromDispatch(status.error) }
      }
      if (await samePath(path.resolve(parent, status.value.board.repo_path), repo.path))
        return { kind: 'bound', dir: parent }
    }
    return { kind: 'unbound', fromSetting: false }
  }

  /** Command palette entry `open-board`: resolves the focused workspace's board and opens it in the main area. */
  async function openBoardCommand(signal?: AbortSignal): Promise<void> {
    let ctx = focusedContext
    if (ctx === undefined && orca.host.has('workspace.readContext')) {
      try {
        ctx = await orca.host.call('workspace.readContext', undefined, signal ? { signal } : undefined)
      } catch {
        ctx = null
      }
    }
    if (!ctx) {
      const msg = 'No workspace is focused. Open a workspace to open its Dispatch board.'
      orca.log(`open-board: ${msg}`)
      throw new Error(msg)
    }
    const cfg = await config()
    const found = await resolveRepo(ctx, resolveOrcaBin(cfg.orcaPath), false, signal)
    let dir: string | null = null
    if (!found.ok) {
      if (found.kind === 'error') {
        orca.log(`open-board: ${found.error.message}`)
        throw new Error(found.error.message)
      }
      const folderDir = await folderBoardDir(ctx, signal)
      if (folderDir) {
        dir = folderDir
      } else {
        const msg =
          found.reason === 'ambiguous'
            ? `Could not tell which repo "${ctx.displayName}" belongs to (${found.candidates.length} matching worktrees). Open a terminal in this workspace and try again.`
            : `"${ctx.displayName}" is not a worktree of a repo Orca knows.`
        orca.log(`open-board: ${msg}`)
        throw new Error(msg)
      }
    } else {
      const resolvedBoard = await boardDirForRepo(found.repo, cfg, signal)
      if (resolvedBoard.kind === 'error') {
        orca.log(`open-board: ${resolvedBoard.error.message}`)
        throw new Error(resolvedBoard.error.message)
      }
      if (resolvedBoard.kind === 'unbound') {
        const name = found.repo.slug ?? found.repo.name
        const msg = resolvedBoard.fromSetting
          ? `Boards binds ${name} to ${resolvedBoard.dir}, but it has no dispatch.json yet. Open the Dispatch panel to create the board there.`
          : `No Dispatch board is bound for ${name}. Open the Dispatch panel to create one, or bind it in Settings → Boards.`
        orca.log(`open-board: ${msg}`)
        throw new Error(msg)
      }
      dir = resolvedBoard.dir
    }
    const opened = await openBoardInMain(dir, ctx, signal)
    if (!opened.ok) throw new Error(opened.error.message)
  }

  /**
   * Runs one panel action in the board directory `dir`, then reads the board again so the panel
   * that asked can draw the change at once. Other panels hear it through `board.changed`, posted
   * with the new stamp (the fresh read leaves the watcher nothing to report).
   */
  async function act(rawDir: string, action: TaskAction, signal?: AbortSignal): Promise<ActionAnswer> {
    const dir = boardDir(rawDir)
    if (!dir) return { ok: false, error: { code: 'invalid_action', message: `Not a board directory: ${rawDir}` } }
    const built = actionArgs(action)
    if (!built.ok) return { ok: false, error: { code: 'invalid_action', message: built.message } }
    const cfg = await config()
    const done = await runMutation(built.args, { bin: cfg.dispatchPath, cwd: dir, signal })
    if (!done.ok) {
      orca.log(`${done.error.command}: ${done.error.reason ?? done.error.code}`)
      return { ok: false, error: fromAction(done.error) }
    }
    orca.log(`${done.value.command}: ${done.value.action}${done.value.changed ? '' : ' (no change)'}`)
    if (action.kind === 'delete' && done.value.changed) await clearCallback(dir, action.id)
    const read = await readBoard(dir, cfg, signal)
    const board = read.ok ? read.value : null
    if (board) {
      await syncStatusFromBoard(board)
      orca.panels.post('board.changed', { reason: 'disk', dir, stamp: board.stamp })
    }
    return { ok: true, result: done.value, board }
  }

  /**
   * Review callbacks (AG-15) live in plugin storage only, written one change at a time. Nothing
   * on this path runs `dispatch` or writes Dispatch state.
   */
  let callbackQueue: Promise<void> = Promise.resolve()

  function changeCallbacks<T>(task: (stored: Record<string, ReviewCallback>) => { next: Record<string, ReviewCallback> | null; value: T }): Promise<T> {
    const run = callbackQueue.then(async () => {
      const { next, value } = task(parseStoredCallbacks(await orca.storage.get(REVIEW_CALLBACKS_KEY)))
      if (next) await orca.storage.set(REVIEW_CALLBACKS_KEY, next as never)
      return value
    })
    callbackQueue = run.then(
      () => {},
      () => {}
    )
    return run
  }

  /** The board directory and task id of a `reviewCallback.*` request, or why they are refused. */
  function callbackTarget(input: unknown): { ok: true; dir: string; id: string } | { ok: false; error: ViewError } {
    const { dir: rawDir, id } = (typeof input === 'object' && input !== null ? input : {}) as { dir?: unknown; id?: unknown }
    const dir = boardDir(rawDir)
    if (!dir) return { ok: false, error: { code: 'invalid_action', message: `Not a board directory: ${String(rawDir)}` } }
    if (typeof id !== 'string' || !TASK_ID.test(id)) return { ok: false, error: { code: 'invalid_action', message: `Not a task id: ${String(id)}` } }
    return { ok: true, dir, id }
  }

  /** The stored callbacks of `ids` on the board in `dir`, by task id; tasks without one are left out. Read-only. */
  async function callbacksOf(dir: string, ids: readonly string[] | null): Promise<Record<string, ReviewCallback>> {
    const stored = parseStoredCallbacks(await orca.storage.get(REVIEW_CALLBACKS_KEY))
    const prefix = reviewCallbackKey(dir, '')
    const out: Record<string, ReviewCallback> = {}
    for (const [key, callback] of Object.entries(stored)) {
      if (!key.startsWith(prefix)) continue
      const id = key.slice(prefix.length)
      if (ids === null || ids.includes(id)) out[id] = callback
    }
    return out
  }

  /** `reviewCallback.list`: every task's callback on one board, for Run with agent (AG-16). */
  async function listCallbacks(input: unknown): Promise<ReviewCallbackListAnswer> {
    const rawDir = typeof input === 'object' && input !== null ? (input as { dir?: unknown }).dir : undefined
    const dir = boardDir(rawDir)
    if (!dir) return { ok: false, error: { code: 'invalid_action', message: `Not a board directory: ${String(rawDir)}` } }
    try {
      return { ok: true, dir, callbacks: await callbacksOf(dir, null) }
    } catch (e) {
      return { ok: false, error: { code: 'storage_failed', message: `Could not read the review callbacks: ${(e as Error).message}` } }
    }
  }

  async function getCallback(input: unknown): Promise<ReviewCallbackAnswer> {
    const target = callbackTarget(input)
    if (!target.ok) return target
    const stored = parseStoredCallbacks(await orca.storage.get(REVIEW_CALLBACKS_KEY))
    return { ok: true, callback: stored[reviewCallbackKey(target.dir, target.id)] ?? null }
  }

  async function setCallback(input: unknown): Promise<ReviewCallbackAnswer> {
    const target = callbackTarget(input)
    if (!target.ok) return target
    const checked = checkReviewCallback((input as { callback?: unknown }).callback)
    if (!checked.ok) return { ok: false, error: { code: 'invalid_action', message: checked.message } }
    const missing = await boardDirError(target.dir)
    if (missing) return { ok: false, error: missing }
    const key = reviewCallbackKey(target.dir, target.id)
    try {
      await changeCallbacks((stored) => {
        callbackSetAt.delete(key)
        callbackSetAt.set(key, ++callbackGen)
        if (callbackSetAt.size > REVIEW_CALLBACKS_LIMIT) callbackSetAt.delete(callbackSetAt.keys().next().value as string)
        return { next: withCallback(stored, key, checked.value), value: null }
      })
    } catch (e) {
      return { ok: false, error: { code: 'storage_failed', message: `Could not keep the review callback of ${target.id}: ${(e as Error).message}` } }
    }
    orca.log(`review callback of ${target.id} in ${target.dir}: ${checked.value.to}`)
    return { ok: true, callback: checked.value }
  }

  async function clearCallbackRequest(input: unknown): Promise<ReviewCallbackAnswer> {
    const target = callbackTarget(input)
    if (!target.ok) return target
    try {
      await clearCallback(target.dir, target.id, true)
    } catch (e) {
      return { ok: false, error: { code: 'storage_failed', message: `Could not clear the review callback of ${target.id}: ${(e as Error).message}` } }
    }
    return { ok: true, callback: null }
  }

  /**
   * The live agent terminals a review callback may name (BP-06): `orca terminal list --json` over
   * every worktree, read-only. Changes no plugin storage and no Dispatch state.
   */
  async function listRecipients(signal?: AbortSignal): Promise<ReviewRecipientsAnswer> {
    const cfg = await config()
    const out = await runOrca<unknown>(['terminal', 'list'], { bin: resolveOrcaBin(cfg.orcaPath), timeoutMs: 15_000, signal })
    if (!out.ok) {
      orca.log(`${out.error.command}: ${out.error.orcaCode ?? out.error.code}`)
      return { ok: false, error: fromOrca(out.error) }
    }
    const probe = terminalListProbeFromOrca(out)
    if (probe.kind !== 'ok') return { ok: false, error: { code: 'bad_output', message: probe.message, command: 'orca terminal list --json' } }
    return { ok: true, recipients: reviewRecipients(probe.terminals), complete: !probe.truncated && probe.omittedHostIds.length === 0 }
  }

  /** Drops task `id`'s callback on the board in `dir`, if it has one. Logs instead of throwing unless `strict`. */
  async function clearCallback(dir: string, id: string, strict = false): Promise<void> {
    const key = reviewCallbackKey(dir, id)
    try {
      await changeCallbacks((stored) => {
        if (!(key in stored)) return { next: null, value: null }
        const next = { ...stored }
        delete next[key]
        return { next, value: null }
      })
    } catch (e) {
      if (strict) throw e
      orca.log(`could not drop the review callback of ${id}: ${(e as Error).message}`)
    }
  }

  /**
   * Drops the callbacks of tasks the board in `dir` no longer has (deleted from the panel or the
   * CLI). `liveIds` is the board as read when `callbackGen` was `before`: callbacks set since are kept.
   */
  async function dropCallbacks(dir: string, liveIds: readonly string[], before: number): Promise<void> {
    try {
      await changeCallbacks((stored) => {
        const keep = new Set(liveIds)
        const prefix = reviewCallbackKey(dir, '')
        for (const [key, at] of callbackSetAt) if (at > before && key.startsWith(prefix)) keep.add(key.slice(prefix.length))
        return { next: pruneCallbacks(stored, dir, keep), value: null }
      })
    } catch (e) {
      orca.log(`could not prune review callbacks in ${dir}: ${(e as Error).message}`)
    }
  }

  async function show(rawDir: string, id: string, signal?: AbortSignal): Promise<TaskDetailAnswer> {
    const dir = boardDir(rawDir)
    if (!dir) return { ok: false, error: { code: 'invalid_action', message: `Not a board directory: ${rawDir}` } }
    const cfg = await config()
    const stamp = await boardStamp(dir)
    const read = await dispatchShow(id, { bin: cfg.dispatchPath, cwd: dir, signal })
    if (!read.ok) return { ok: false, error: fromAction(read.error) }
    const task = parseTaskDetail(read.value.tasks[0])
    if (!task) return { ok: false, error: { code: 'bad_output', message: `dispatch show ${id} --json printed no task.` } }
    return { ok: true, task, stamp }
  }

  /**
   * `task.diff` (BP-04): reads the task with `dispatch show` (never a mutation), then its changes
   * with read-only git (src/task-diff.ts).
   */
  async function diff(rawDir: unknown, rawId: unknown, signal?: AbortSignal): Promise<TaskDiffAnswer> {
    const dir = boardDir(rawDir)
    if (!dir) return { ok: false, error: { code: 'invalid_action', message: `Not a board directory: ${String(rawDir)}` } }
    if (typeof rawId !== 'string' || !TASK_ID.test(rawId))
      return { ok: false, error: { code: 'invalid_action', message: `Not a task id: ${String(rawId)}` } }
    const cfg = await config()
    const stamp = await boardStamp(dir)
    const read = await dispatchShow(rawId, { bin: cfg.dispatchPath, cwd: dir, signal })
    if (!read.ok) return { ok: false, error: fromAction(read.error) }
    const task = parseTaskDetail(read.value.tasks[0])
    if (!task) return { ok: false, error: { code: 'bad_output', message: `dispatch show ${rawId} --json printed no task.` } }
    return readTaskDiff({
      dir,
      id: task.id,
      repoPath: read.value.board.repo_path,
      commitRefs: task.commitRefs,
      workspace: task.workspace,
      stamp,
      signal
    })
  }

  /** `dispatch log --json` in `rawDir` with the Logs tab's filters, newest record first (LG-01). */
  async function readLog(rawDir: unknown, rawFilters: unknown, signal?: AbortSignal): Promise<LogAnswer> {
    const dir = boardDir(rawDir)
    if (!dir) return { ok: false, error: { code: 'invalid_action', message: `Not a board directory: ${String(rawDir)}` } }
    const filters = normalizeLogFilters(rawFilters)
    const cfg = await config()
    const stamp = await boardStamp(dir)
    const res = await dispatchLog(logArgs(filters, LOG_LIMIT), { bin: cfg.dispatchPath, cwd: dir, signal })
    if (!res.ok) return { ok: false, error: fromAction(res.error) }
    const records = res.value.records.map(parseLogRecord).filter((r): r is LogRecord => r !== null)
    records.sort((a, b) => b.line - a.line)
    const { total, matched, skipped } = res.value.summary
    return { ok: true, data: { dir, filters, records, total, matched, skipped, warnings: res.value.warnings, stamp } }
  }

  /**
   * Lists Dispatch workspaces in `rawDir` paired with Orca worktrees of `rawRepoId`, probing local
   * worktrees for filesystem existence and `git status --porcelain` cleanliness (WS-01, DO-09).
   */
  async function listWorkspaces(rawDir: string, rawRepoId: string, signal?: AbortSignal): Promise<WorkspacesAnswer> {
    const dir = boardDir(rawDir)
    if (!dir) return { ok: false, error: { code: 'invalid_action', message: `Not a board directory: ${String(rawDir)}` } }
    const repoId = typeof rawRepoId === 'string' ? rawRepoId.trim() : ''
    if (!REPO_ID.test(repoId))
      return { ok: false, error: { code: 'invalid_action', message: `Not a valid repo id: ${String(rawRepoId)}` } }
    const cfg = await config()
    const stamp = await boardStamp(dir)
    const [wsRes, wtRes] = await Promise.all([
      dispatchWorkspaceList({ bin: cfg.dispatchPath, cwd: dir, signal }),
      runOrca<{ worktrees?: unknown[]; truncated?: unknown }>(['worktree', 'list', '--repo', `id:${repoId}`], {
        bin: resolveOrcaBin(cfg.orcaPath),
        signal
      })
    ])
    if (!wsRes.ok) return { ok: false, error: fromAction(wsRes.error) }
    if (!wtRes.ok) return { ok: false, error: fromOrca(wtRes.error) }

    const dispatchWorkspaces = wsRes.value.workspaces
      .map((w) => parseDispatchWorkspace(w, dir))
      .filter((w): w is DispatchWorkspace => w !== null)
    const rawWorktrees = Array.isArray(wtRes.value?.worktrees) ? wtRes.value.worktrees : []
    const repoWorktrees = rawWorktrees
      .map(parseOrcaWorktree)
      .filter((w): w is OrcaWorktree => w !== null && w.repoId === repoId)

    const normalize = await canonicalNormalizer([
      ...dispatchWorkspaces.map((w) => w.path),
      ...dispatchWorkspaces.map((w) => worktreePathFromWorkspaceId(externalWorktreeSelector(w.externalId)) ?? ''),
      ...repoWorktrees.map((w) => w.path)
    ])
    const { pairs, otherWorktrees } = pairWorkspaces(dispatchWorkspaces, repoWorktrees, normalize)

    const jobs = new Map<string, { path: string; isLocal: boolean }>()
    const jobKey = (targetPath: string, isLocal: boolean) => `${isLocal ? 'L' : 'R'}\n${normalize(targetPath) || targetPath}`
    for (const p of pairs) {
      const isLocal = !p.worktree || p.worktree.hostId === 'local'
      const k = jobKey(p.path, isLocal)
      if (!jobs.has(k)) jobs.set(k, { path: p.path, isLocal })
    }
    for (const wt of otherWorktrees) {
      const isLocal = wt.hostId === 'local'
      const k = jobKey(wt.path, isLocal)
      if (!jobs.has(k)) jobs.set(k, { path: wt.path, isLocal })
    }

    const statuses = new Map<string, WorktreeStatus>()
    const queue = [...jobs.entries()]
    const workers = Array.from({ length: Math.min(WORKTREE_PROBE_CONCURRENCY, queue.length) }, async () => {
      for (;;) {
        if (signal?.aborted) return
        const next = queue.shift()
        if (!next) return
        const [k, job] = next
        statuses.set(k, await probeWorktree(job.path, job.isLocal, signal))
      }
    })
    await Promise.all(workers)
    if (signal?.aborted) return { ok: false, error: { code: 'cancelled', message: 'Cancelled.' } }

    let boardRuns: ReturnType<typeof parseStoredRuns> = []
    let runNormalize: (p: string) => string = normalize
    if (otherWorktrees.length > 0) {
      await eventQueue
      if (signal?.aborted) return { ok: false, error: { code: 'cancelled', message: 'Cancelled.' } }
      let storedRuns: ReturnType<typeof parseStoredRuns> = []
      try {
        storedRuns = parseStoredRuns(await orca.storage.get(RUNS_KEY))
      } catch {
        // Storage read failure must not prevent listing workspaces.
      }
      if (storedRuns.length > 0) {
        const dirNormalize = await canonicalNormalizer([dir, ...storedRuns.map((r) => r.dir)])
        const wantDir = dirNormalize(dir)
        boardRuns = storedRuns.filter((r) => dirNormalize(r.dir) === wantDir)
        if (boardRuns.length > 0) {
          const pathNormalize = await canonicalNormalizer([
            ...otherWorktrees.map((wt) => wt.path),
            ...boardRuns.map((r) => r.worktree.path)
          ])
          const boardDirs = new Set([dir, ...boardRuns.map((r) => r.dir)])
          runNormalize = (p: string) => (boardDirs.has(p) ? wantDir : pathNormalize(p))
        }
      }
    }
    if (signal?.aborted) return { ok: false, error: { code: 'cancelled', message: 'Cancelled.' } }

    const unknownStatus: WorktreeStatus = { exists: null, dirty: null, dirtyFiles: null }
    const entries: WorkspaceEntry[] = sortWorkspaceEntries(
      pairs.map((p) => {
        const isLocal = !p.worktree || p.worktree.hostId === 'local'
        return { ...p, status: statuses.get(jobKey(p.path, isLocal)) ?? unknownStatus }
      })
    )
    const unmatched: UnmatchedWorktree[] = otherWorktrees.map((wt) => {
      const isLocal = wt.hostId === 'local'
      return {
        worktree: wt,
        status: statuses.get(jobKey(wt.path, isLocal)) ?? unknownStatus,
        trackedRun: boardRuns.length > 0 ? matchTrackedRunForWorktree(wt.path, dir, boardRuns, runNormalize) : null
      }
    })

    return {
      ok: true,
      data: {
        dir,
        repoId,
        entries,
        otherWorktrees: unmatched,
        orcaTruncated: wtRes.value?.truncated === true,
        stamp
      }
    }
  }

  /** Shows an Orca worktree workspace in Orca using host `workspace.open` (WS-02, DO-09). */
  async function openWorkspace(input: unknown, signal?: AbortSignal): Promise<WorkspaceOpenAnswer> {
    const raw = typeof input === 'object' && input !== null ? (input as { workspaceId?: unknown }).workspaceId : undefined
    if (typeof raw !== 'string' || raw.trim() === '' || raw.includes('\0'))
      return { ok: false, error: { code: 'invalid_action', message: 'No Orca workspace id was given.' } }
    const workspaceId = raw
    if (signal?.aborted) return { ok: false, error: workspaceOpenError('cancelled', '', workspaceId) }
    if (!orca.host.has('workspace.open')) {
      orca.log(`workspace.open ${workspaceId}: unsupported on this Orca host`)
      return {
        ok: false,
        error: workspaceOpenError('unknown_method', 'workspace.open is not available on this Orca host.', workspaceId)
      }
    }
    try {
      await orca.host.call('workspace.open', { workspaceId }, signal ? { signal } : undefined)
      return { ok: true }
    } catch (e) {
      if (signal?.aborted) return { ok: false, error: workspaceOpenError('cancelled', '', workspaceId) }
      const err = e as { code?: unknown; message?: unknown }
      const code = typeof err?.code === 'string' && err.code !== '' ? err.code : 'action_failed'
      const message = typeof err?.message === 'string' ? err.message.trim() : ''
      orca.log(`workspace.open ${workspaceId}: ${code}${message ? ` (${message})` : ''}`)
      return { ok: false, error: workspaceOpenError(code, message, workspaceId) }
    }
  }

  /**
   * Safely prunes confirmed done workspaces (WS-04, DO-09): re-reads Dispatch workspaces, all
   * board tasks and Orca worktrees, verifies every safety invariant (every task in the workspace
   * including sequence tasks is `done`, local non-main worktree, not shared with another active
   * workspace, directory exists and `git status --porcelain` is clean), removes each clean
   * worktree without `--force` or `--delete-branch` plus its Dispatch workspace record, and
   * returns per-item outcomes plus the fresh workspace list and board.
   */
  async function pruneWorkspaces(input: WorkspacesPruneRequest): Promise<WorkspacesPruneAnswer> {
    const dir = boardDir(input?.dir)
    if (!dir) return { ok: false, error: { code: 'invalid_action', message: `Not a board directory: ${String(input?.dir)}` } }
    const repoId = typeof input?.repoId === 'string' ? input.repoId.trim() : ''
    if (!REPO_ID.test(repoId))
      return { ok: false, error: { code: 'invalid_action', message: `Not a valid repo id: ${String(input?.repoId)}` } }
    const rawIds: unknown = input?.workspaceIds
    if (!Array.isArray(rawIds))
      return { ok: false, error: { code: 'invalid_action', message: 'No workspaces were selected to prune.' } }
    const requestedIds: string[] = []
    const seen = new Set<string>()
    for (const raw of rawIds) {
      if (typeof raw !== 'string' || !WORKSPACE_ID.test(raw) || raw === '--json') {
        return { ok: false, error: { code: 'invalid_action', message: `Not a valid workspace id: ${String(raw)}` } }
      }
      if (!seen.has(raw)) {
        seen.add(raw)
        requestedIds.push(raw)
      }
    }
    if (requestedIds.length === 0)
      return { ok: false, error: { code: 'invalid_action', message: 'No workspaces were selected to prune.' } }

    const run = pruneQueue.then(() => executePrune(dir, repoId, requestedIds))
    pruneQueue = run.catch(() => {})
    return run
  }

  async function executePrune(dir: string, repoId: string, requestedIds: readonly string[]): Promise<WorkspacesPruneAnswer> {
    const cfg = await config()
    const orcaBin = resolveOrcaBin(cfg.orcaPath)
    const [wsRes, listRes, wtRes] = await Promise.all([
      dispatchWorkspaceList({ bin: cfg.dispatchPath, cwd: dir }),
      dispatchListAll({ bin: cfg.dispatchPath, cwd: dir }),
      runOrca<{ worktrees?: unknown[]; truncated?: unknown }>(['worktree', 'list', '--repo', `id:${repoId}`], { bin: orcaBin })
    ])
    if (!wsRes.ok) return { ok: false, error: fromAction(wsRes.error) }
    if (!listRes.ok) return { ok: false, error: fromAction(listRes.error) }
    if (!wtRes.ok) return { ok: false, error: fromOrca(wtRes.error) }

    const dispatchWorkspaces = wsRes.value.workspaces
      .map((w) => parseDispatchWorkspace(w, dir))
      .filter((w): w is DispatchWorkspace => w !== null)
    const rawWorktrees = Array.isArray(wtRes.value?.worktrees) ? wtRes.value.worktrees : []
    const repoWorktrees = rawWorktrees
      .map(parseOrcaWorktree)
      .filter((w): w is OrcaWorktree => w !== null && w.repoId === repoId)
    const orcaTruncated = wtRes.value?.truncated === true

    const parsedTasks = listRes.value.tasks
      .map(parseTask)
      .filter((t): t is NonNullable<ReturnType<typeof parseTask>> => t !== null)
    const freshBoardIndex = boardTaskIndex({ tasks: parsedTasks, groups: [] })
    const boardRepoPath = path.resolve(dir, listRes.value.board.repo_path)
    const repoMainWorktree = repoWorktrees.find((w) => w.isMainWorktree) ?? null
    const mainPaths = [boardRepoPath, ...repoWorktrees.filter((w) => w.isMainWorktree).map((w) => w.path)]

    const normalize = await canonicalNormalizer([
      ...dispatchWorkspaces.map((w) => w.path),
      ...dispatchWorkspaces.map((w) => worktreePathFromWorkspaceId(externalWorktreeSelector(w.externalId)) ?? ''),
      ...repoWorktrees.map((w) => w.path),
      ...mainPaths
    ])
    if (repoMainWorktree && normalize(repoMainWorktree.path) !== normalize(boardRepoPath)) {
      return {
        ok: false,
        error: {
          code: 'board_mismatch',
          message: `The board records ${boardRepoPath}, not ${repoMainWorktree.path}: refusing to prune workspaces for a mismatched repo.`
        }
      }
    }
    const mainNorms = new Set(mainPaths.map((p) => normalize(p)).filter(Boolean))
    const { pairs } = pairWorkspaces(dispatchWorkspaces, repoWorktrees, normalize)

    const requestedSet = new Set(requestedIds)
    const unknownStatus: WorktreeStatus = { exists: null, dirty: null, dirtyFiles: null }
    const entries: WorkspaceEntry[] = []
    for (const p of pairs) {
      if (requestedSet.has(p.workspace.id)) {
        const isLocal = !p.worktree || p.worktree.hostId === 'local'
        entries.push({ ...p, status: await probeWorktree(p.path, isLocal) })
      } else {
        entries.push({ ...p, status: unknownStatus })
      }
    }

    const plan = planPruneDone({ entries, orcaTruncated }, freshBoardIndex, {
      normalize,
      requireAllTasksOnBoard: true
    })
    const entryById = new Map(entries.map((e) => [e.workspace.id, e]))
    const candidateById = new Map(plan.candidates.map((c) => [c.entry.workspace.id, c]))
    const skippedById = new Map(plan.skippedDone.map((s) => [s.entry.workspace.id, s]))

    const items: PruneItemOutcome[] = []
    let dispatchChanged = false
    let attemptedRemoval = false

    for (const wsId of requestedIds) {
      const entry = entryById.get(wsId)
      if (!entry) {
        items.push({
          workspaceId: wsId,
          taskId: wsId,
          label: wsId,
          path: '',
          branch: null,
          status: 'skipped',
          code: 'not-found',
          reason: 'Workspace record is no longer on the board.'
        })
        continue
      }

      const label = workspaceLabel(entry)
      const base = {
        workspaceId: entry.workspace.id,
        taskId: entry.workspace.taskId,
        label,
        path: entry.path,
        branch: entry.branch
      }
      const skip = (code: string, reason: string) => {
        items.push({ ...base, status: 'skipped', code, reason })
      }
      const fail = (code: string, reason: string, command?: string) => {
        items.push({ ...base, status: 'failed', code, reason, ...(command ? { command } : {}) })
      }

      const candidate = candidateById.get(wsId)
      if (!candidate) {
        const plannedSkip = skippedById.get(wsId)
        if (plannedSkip) {
          skip(plannedSkip.reason, plannedSkip.message)
        } else {
          const decision = classifyPruneEntry(entry, freshBoardIndex, {
            orcaTruncated,
            requireAllTasksOnBoard: true
          })
          if (!decision.eligible) skip(decision.reason, decision.message)
          else skip('ineligible', 'Workspace is not eligible for pruning.')
        }
        continue
      }

      if (!entry.path || !path.isAbsolute(entry.path)) {
        skip('main-worktree', 'Workspace path is not absolute.')
        continue
      }
      const entryNorm = normalize(entry.path)
      if (mainNorms.has(entryNorm)) {
        skip('main-worktree', 'Cannot remove the main repository worktree.')
        continue
      }
      if (candidate.mode === 'orca' && (!entry.worktree || !entry.worktree.id || entry.worktree.id.includes('\0'))) {
        skip('invalid_action', 'Orca worktree id is invalid.')
        continue
      }

      // If an earlier item in this batch ran a CLI command, re-probe cleanliness immediately before removing this one.
      if (attemptedRemoval) {
        const live = await probeWorktree(entry.path, true)
        if (live.exists !== true) {
          skip('missing-worktree', 'Worktree directory is no longer on disk.')
          continue
        }
        if (live.dirty === true) {
          const detail = live.dirtyFiles ? ` (${live.dirtyFiles} ${live.dirtyFiles === 1 ? 'change' : 'changes'})` : ''
          skip('dirty-worktree', `Worktree has uncommitted changes${detail}.`)
          continue
        }
        if (live.dirty !== false) {
          skip('status-unknown', 'Could not verify that the worktree is clean (git status unknown).')
          continue
        }
      }

      attemptedRemoval = true

      if (candidate.mode === 'orca' && entry.worktree && entry.workspace.adopted) {
        // Adopted Orca worktree: remove in Orca first (no --force, no --delete-branch) so a refusal
        // leaves Dispatch's record intact; then remove the Dispatch workspace record.
        const rm = await runOrca(['worktree', 'rm', '--worktree', `id:${entry.worktree.id}`], {
          bin: orcaBin,
          timeoutMs: WORKTREE_RM_TIMEOUT_MS
        })
        if (!rm.ok) {
          fail(rm.error.orcaCode ?? rm.error.code, rm.error.message, rm.error.command)
          continue
        }
        const disp = await runMutation(['workspace', 'remove', entry.workspace.id], { bin: cfg.dispatchPath, cwd: dir })
        if (disp.ok) {
          dispatchChanged = true
          items.push({ ...base, status: 'pruned', code: null, reason: null })
        } else if (disp.error.code === 'rejected' && disp.error.reason === 'workspace_not_found') {
          items.push({ ...base, status: 'pruned', code: null, reason: null })
        } else {
          fail(
            disp.error.reason ?? disp.error.code,
            `Removed the Orca worktree, but could not remove Dispatch's workspace record ${entry.workspace.id}: ${disp.error.message}`,
            disp.error.command
          )
        }
        continue
      }

      if (candidate.mode === 'orca' && entry.worktree && !entry.workspace.adopted) {
        // Non-adopted workspace created by `dispatch workspace create` and also listed in Orca:
        // Dispatch must run `workspace remove` while the git worktree still exists (otherwise it
        // rejects with `not_a_worktree`), and refuses cleanly if dirty. Then tell Orca to drop any
        // remaining entry/session for that worktree.
        const disp = await runMutation(['workspace', 'remove', entry.workspace.id], { bin: cfg.dispatchPath, cwd: dir })
        if (!disp.ok) {
          fail(disp.error.reason ?? disp.error.code, disp.error.message, disp.error.command)
          continue
        }
        dispatchChanged = true
        const rm = await runOrca(['worktree', 'rm', '--worktree', `id:${entry.worktree.id}`], {
          bin: orcaBin,
          timeoutMs: WORKTREE_RM_TIMEOUT_MS
        })
        if (rm.ok || rm.error.orcaCode === 'selector_not_found') {
          items.push({ ...base, status: 'pruned', code: null, reason: null })
        } else {
          items.push({
            ...base,
            status: 'pruned',
            code: null,
            reason: null,
            warning: `Removed the worktree and Dispatch record, but Orca reported: ${rm.error.message}`
          })
        }
        continue
      }

      // Dispatch-created clean local worktree not tracked by Orca.
      const disp = await runMutation(['workspace', 'remove', entry.workspace.id], { bin: cfg.dispatchPath, cwd: dir })
      if (disp.ok) {
        dispatchChanged = true
        items.push({ ...base, status: 'pruned', code: null, reason: null })
      } else {
        fail(disp.error.reason ?? disp.error.code, disp.error.message, disp.error.command)
      }
    }

    let freshBoard: BoardData | null = null
    if (dispatchChanged) {
      const read = await readBoard(dir, cfg)
      if (read.ok) {
        freshBoard = read.value
        await syncStatusFromBoard(freshBoard)
        orca.panels.post('board.changed', { reason: 'disk', dir, stamp: freshBoard.stamp })
      }
    }
    const freshWs = await listWorkspaces(dir, repoId)
    const workspaces = freshWs.ok ? freshWs.data : null

    const prunedCount = items.filter((i) => i.status === 'pruned').length
    const skippedCount = items.filter((i) => i.status === 'skipped').length
    const failedCount = items.filter((i) => i.status === 'failed').length
    orca.log(`workspaces.prune in ${dir}: pruned ${prunedCount}, skipped ${skippedCount}, failed ${failedCount}`)

    return { ok: true, result: { dir, repoId, items, workspaces, board: freshBoard } }
  }

  /**
   * Runs a ready task with an agent (ADR 0010). The board is read again either way, since a run
   * that failed late has rolled back changes of its own; other panels hear it through `board.changed`.
   */
  async function runWithAgent(input: RunRequest): Promise<RunAnswer> {
    const dir = boardDir(input?.dir)
    if (!dir)
      return { ok: false, error: { step: 'check', code: 'invalid_action', message: `Not a board directory: ${String(input?.dir)}` }, rollback: [], board: null }
    const cfg = await config()
    const id = String(input.id)
    const orcaBin = resolveOrcaBin(cfg.orcaPath)
    const out = await runTask(
      { dir, repoId: String(input.repoId), id, agent: String(input.agent), sequence: input.sequence === true, skills: input.skills === true },
      {
        dispatchBin: cfg.dispatchPath,
        orcaBin,
        harnesses: (repo) => listHarnesses(orcaBin, repo.id, repo),
        log: (m) => orca.log(m),
        progress: (step) => orca.panels.post('run.progress', { dir, id, step }),
        // The task is started by then: a storage error leaves the callback out (logged) rather than stopping the run.
        reviewCallbacks: (ids) =>
          callbacksOf(dir, ids).catch((e: Error) => {
            orca.log(`run ${id}: could not read the review callbacks, so the brief names none: ${e.message}`)
            return {}
          })
      }
    )
    if (out.ok) await remember(out.run, out.brief)
    const changed = out.ok || out.rollback.length > 0
    const read = changed ? await readBoard(dir, cfg) : null
    const board = read?.ok ? read.value : null
    if (board) {
      await syncStatusFromBoard(board)
      orca.panels.post('board.changed', { reason: 'disk', dir, stamp: board.stamp })
    }
    return out.ok ? { ok: true, run: out.run, board } : { ok: false, error: out.error, rollback: out.rollback, board }
  }

  /**
   * Keeps the run with its task in plugin storage: DO-08 follows its terminal from there. Its brief
   * is kept beside it (`brief`, never sent to the panel) for "Send brief again" (AG-13).
   */
  async function remember(run: AgentRun, brief: string): Promise<void> {
    await enqueueEvent(async () => {
      try {
        const stored = await orca.storage.get(RUNS_KEY)
        const runs = stored && typeof stored === 'object' && !Array.isArray(stored) ? { ...(stored as Record<string, unknown>) } : {}
        const key = runStorageKey(run.dir, run.taskId)
        delete runs[key]
        runs[key] = { ...json(run), brief }
        const keys = Object.keys(runs)
        for (const old of keys.slice(0, Math.max(0, keys.length - RUNS_LIMIT))) delete runs[old]
        await orca.storage.set(RUNS_KEY, runs as never)

        // Clear any progress and repeat memory from an earlier run of this task.
        tracker.forgetRun(key)
        const prevProgress = parseStoredProgress(await orca.storage.get(PROGRESS_KEY))
        if (key in prevProgress) {
          delete prevProgress[key]
          await orca.storage.set(PROGRESS_KEY, json(prevProgress) as never)
        }
      } catch (e) {
        orca.log(`could not store the run of ${run.taskId}: ${(e as Error).message}`)
      }
    })
  }

  /**
   * Matches `agent.status.changed` to a run this plugin launched by worktree path, ignores foreign
   * workspaces/terminals, and drops repeats (AG-01, ADR 0003). Never touches dispatch.json.
   */
  async function onAgentStatus(event: AgentStatusEvent): Promise<void> {
    try {
      const runs = parseStoredRuns(await orca.storage.get(RUNS_KEY))
      if (runs.length === 0) return
      const term = typeof event.terminalId === 'string' && event.terminalId !== '' ? event.terminalId : null
      const candidates = term ? runs.filter((r) => r.terminal === term) : runs
      if (candidates.length === 0) return
      let normalize: (p: string) => string = normalizeWorktreePath
      if (event.workspaceId !== null) {
        const rawEventPath = worktreePathFromWorkspaceId(event.workspaceId)
        if (!rawEventPath) return
        normalize = await canonicalNormalizer([...candidates.map((r) => r.worktree.path), rawEventPath])
      } else if (!term) {
        return
      }
      const stored = parseStoredProgress(await orca.storage.get(PROGRESS_KEY))
      const update = tracker.onStatus(event, candidates, stored, normalize)
      if (!update) return
      const notice = statusNotice(stored[update.key], update.progress)
      await saveProgress(stored, [update])
      orca.log(
        `agent ${update.progress.taskId} (${update.progress.agent}): ${update.progress.hint} (state=${update.progress.state}${update.progress.outcome ? `, outcome=${update.progress.outcome}` : ''})`
      )
      orca.panels.post('agent.progress', json({ kind: update.kind, progress: update.progress }))
      if (notice) await notify(notice)
    } catch (e) {
      orca.log(`agent.status.changed failed: ${(e as Error).message}`)
    }
  }

  /**
   * A desktop notification that a launched agent needs attention (AG-04). Best effort: without
   * `notifications.show` (an older Orca, or the grant was refused) the panel's hints still show it.
   */
  async function notify(notice: AttentionNotice): Promise<void> {
    if (deactivated) return
    try {
      if (!orca.grantedCapabilities.includes('notifications:show') || !orca.host.has('notifications.show')) return
      const shown = await orca.host.call('notifications.show', notice)
      orca.log(`notified: ${notice.title}${shown.delivered ? '' : ' (not delivered)'}`)
    } catch (e) {
      orca.log(`could not notify "${notice.title}": ${(e as Error).message}`)
    }
  }

  /**
   * Sends a did-not-finish agent back to work (AG-04): one line typed into the terminal of the run
   * this plugin launched for the task, with `orca terminal send --enter --wait-submit`. It reads
   * the task first (`dispatch show`, read-only) and refuses unless it is still `doing` as that
   * run's agent, so a task the agent finished meanwhile is left alone. Never changes task state.
   */
  async function sendBack(input: unknown, signal?: AbortSignal): Promise<SendBackAnswer> {
    const raw = typeof input === 'object' && input !== null ? (input as { dir?: unknown; id?: unknown }) : {}
    const dir = boardDir(raw.dir)
    const id = typeof raw.id === 'string' ? raw.id.trim() : ''
    if (!dir) return { ok: false, error: { code: 'invalid_action', message: `Not a board directory: ${String(raw.dir)}` } }
    if (!id || id.startsWith('-')) return { ok: false, error: { code: 'invalid_action', message: `Not a task id: ${String(raw.id)}` } }
    const runs = parseStoredRuns(await orca.storage.get(RUNS_KEY))
    const newest = sendBackRun(dir, id, runs)
    if (!newest) return { ok: false, error: { code: 'no_run', message: `No agent was started on ${id} from this panel, so there is no terminal to send it back to.` } }
    const shown = await show(dir, id, signal)
    if (!shown.ok) return { ok: false, error: shown.error }
    const task = shown.task
    if (task.state !== 'doing')
      return { ok: false, error: { code: 'invalid_state', message: `${id} is ${task.state} now, not doing: there is nothing to send ${newest.agent || 'the agent'} back to.` } }
    // The run the board's hint shows: the newest one by the task's assignee.
    const run = sendBackRun(dir, id, runs, task.assignedTo)
    if (!run)
      return { ok: false, error: { code: 'invalid_state', message: `${id} is assigned to ${task.assignedTo} now, and no agent of that name was started on it from this panel.` } }
    if (!TERMINAL_HANDLE.test(run.terminal))
      return { ok: false, error: { code: 'invalid_action', message: `Not a terminal handle: ${run.terminal}` } }
    const cfg = await config()
    const text = sendBackText({ id, agent: run.agent, dir })
    const out = await runOrca<unknown>(['terminal', 'send', '--terminal', run.terminal, '--text', text, '--enter', '--wait-submit', String(SEND_BACK_WAIT_S)], {
      bin: resolveOrcaBin(cfg.orcaPath),
      timeoutMs: SEND_BACK_TIMEOUT_MS,
      signal
    })
    const command = `orca terminal send --terminal ${run.terminal} --text <nudge> --enter --wait-submit ${SEND_BACK_WAIT_S} --json`
    if (!out.ok) {
      orca.log(`send back ${id} (${run.agent}): ${out.error.orcaCode ?? out.error.code}`)
      return { ok: false, error: sendBackError({ ...out.error, command }, run.agent) }
    }
    const sent = parseBriefSend(out.value)
    orca.log(`sent ${run.agent} back to ${id} (${sent.stage ?? 'no stage'})`)
    return { ok: true, taskId: id, agent: run.agent, terminal: run.terminal, confirmed: sent.confirmed, stage: sent.stage }
  }

  /**
   * "Send brief again" (AG-13): types the brief a run was started with into its agent's terminal
   * once more, for a run whose brief Orca did not confirm. Like `sendBack`, it reads the task first
   * (`dispatch show`, read-only) and refuses unless it is still `doing` as the run's agent; then it
   * waits for the agent to be ready and sends once, with no automatic second send: the person
   * chose to send it. A run whose brief is already confirmed is refused, so a stale or second panel
   * cannot deliver it twice. The review callback step (AG-16) is written again from the callbacks
   * of the run's tasks as they are now, so one set, changed or cleared since the run goes in as it
   * is. Never changes task state.
   */
  async function sendBriefAgain(input: unknown, signal?: AbortSignal): Promise<SendBriefAnswer> {
    const raw = typeof input === 'object' && input !== null ? (input as { dir?: unknown; id?: unknown }) : {}
    const dir = boardDir(raw.dir)
    const id = typeof raw.id === 'string' ? raw.id.trim() : ''
    if (!dir) return { ok: false, error: { code: 'invalid_action', message: `Not a board directory: ${String(raw.dir)}` } }
    if (!TASK_ID.test(id)) return { ok: false, error: { code: 'invalid_action', message: `Not a task id: ${String(raw.id)}` } }
    const stored = await orca.storage.get(RUNS_KEY)
    const run = parseStoredRuns(stored).find((r) => r.taskId === id && boardDir(r.dir) === dir) ?? null
    const record = run && stored && typeof stored === 'object' ? (stored as Record<string, unknown>)[runStorageKey(run.dir, run.taskId)] : null
    const brief = record && typeof record === 'object' ? (record as { brief?: unknown }).brief : null
    if (!run) return { ok: false, error: { code: 'no_run', message: `No agent was started on ${id} from this panel, so there is no brief to send.` } }
    const stillOpen = record && typeof record === 'object' ? (record as { prompt?: { confirmed?: unknown } }).prompt?.confirmed !== true : false
    if (!stillOpen)
      return { ok: false, error: { code: 'brief_confirmed', message: `${run.agent || 'The agent'} already took the brief for ${id}, so it is not sent again.` } }
    if (typeof brief !== 'string' || brief === '')
      return { ok: false, error: { code: 'no_brief', message: `The run of ${id} was started before the panel kept briefs. Open its terminal to see what ${run.agent || 'the agent'} has.` } }
    const shown = await show(dir, id, signal)
    if (!shown.ok) return { ok: false, error: shown.error }
    const task = shown.task
    if (task.state !== 'doing' || (run.agent && task.assignedTo !== run.agent))
      return {
        ok: false,
        error: { code: 'invalid_state', message: `${id} is ${task.state}${task.assignedTo ? `, assigned to ${task.assignedTo}` : ''} now: the brief is only sent to ${run.agent || 'the agent'} while it holds the task.` }
      }
    if (!TERMINAL_HANDLE.test(run.terminal)) return { ok: false, error: { code: 'invalid_action', message: `Not a terminal handle: ${run.terminal}` } }
    const cfg = await config()
    const bin = resolveOrcaBin(cfg.orcaPath)
    const wt = (record as { worktree?: { branch?: unknown; name?: unknown } }).worktree
    const branch = typeof wt?.branch === 'string' && wt.branch !== '' ? wt.branch : typeof wt?.name === 'string' ? wt.name : ''
    let callbacks: Record<string, ReviewCallback>
    try {
      callbacks = await callbacksOf(dir, run.tasks)
    } catch (e) {
      // Nothing is typed yet: refuse rather than send a brief that may have lost its callback step.
      return { ok: false, error: { code: 'storage_failed', message: `Could not read the review callbacks of ${id}, so the brief was not sent again: ${(e as Error).message}` } }
    }
    const section = briefCallbackSection({ terminal: run.terminal, branch, tasks: run.tasks, callbacks })
    const out = await deliverBrief({
      handle: run.terminal,
      agent: run.agent,
      text: withReviewCallbacks(brief, section),
      orca: (args, timeoutMs = 30_000) => runOrca<unknown>(args, { bin, timeoutMs, signal }),
      clock: realClock,
      deadline: Date.now() + SEND_BRIEF_DEADLINE_MS,
      resend: false,
      log: (m) => orca.log(`send brief ${id}: ${m}`)
    })
    if (!out.ok) {
      orca.log(`send brief ${id} (${run.agent}): ${out.error.orcaCode ?? out.error.code}`)
      return { ok: false, error: sendBriefError(out.error, run.agent) }
    }
    orca.log(`sent ${run.agent} its brief for ${id} again (${out.prompt.outcome ?? 'no stage'})`)
    await keepPrompt(run.dir, run.taskId, run.terminal, out.prompt)
    return { ok: true, taskId: id, agent: run.agent, terminal: run.terminal, prompt: out.prompt }
  }

  /** Updates the stored run's `prompt` after "Send brief again", if it is still that run. */
  async function keepPrompt(dir: string, taskId: string, terminal: string, prompt: AgentRun['prompt']): Promise<void> {
    await enqueueEvent(async () => {
      try {
        const stored = await orca.storage.get(RUNS_KEY)
        if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return
        const key = runStorageKey(dir, taskId)
        const record = (stored as Record<string, unknown>)[key]
        if (!record || typeof record !== 'object' || (record as { terminal?: unknown }).terminal !== terminal) return
        await orca.storage.set(RUNS_KEY, { ...(stored as Record<string, unknown>), [key]: { ...(record as Record<string, unknown>), prompt: json(prompt) } } as never)
      } catch (e) {
        orca.log(`could not store the brief outcome of ${taskId}: ${(e as Error).message}`)
      }
    })
  }

  /**
   * Brings a run's agent terminal to the front (`orca terminal switch`): the link a run whose brief
   * is not confirmed shows, so the person can check the agent (AG-10).
   */
  async function switchTerminal(input: unknown, signal?: AbortSignal): Promise<TerminalSwitchAnswer> {
    const raw = typeof input === 'object' && input !== null ? (input as { handle?: unknown }).handle : undefined
    const handle = typeof raw === 'string' ? raw : ''
    if (!TERMINAL_HANDLE.test(handle)) return { ok: false, error: { code: 'invalid_action', message: `Not a terminal handle: ${handle || String(raw)}` } }
    const cfg = await config()
    const out = await runOrca(['terminal', 'switch', '--terminal', handle], { bin: resolveOrcaBin(cfg.orcaPath), timeoutMs: 15_000, signal })
    if (out.ok) return { ok: true }
    orca.log(`${out.error.command}: ${out.error.orcaCode ?? out.error.code}`)
    const gone = out.error.orcaCode === 'terminal_handle_stale' || out.error.orcaCode === 'terminal_not_found'
    return {
      ok: false,
      error: gone ? { ...fromOrca(out.error), message: `Orca no longer has the terminal ${handle}: the agent's tab was closed.` } : fromOrca(out.error)
    }
  }

  /**
   * Matches `workspace.removed` to runs at that worktree path and ignores foreign workspaces
   * (AG-01, ADR 0003). Returns matched run keys so the caller can run the immediate health check
   * outside `eventQueue`. Never touches dispatch.json.
   */
  async function onWorkspaceRemoved(event: WorkspaceRemovedEvent): Promise<string[]> {
    try {
      const runs = parseStoredRuns(await orca.storage.get(RUNS_KEY))
      if (runs.length === 0) return []
      const rawEventPath = event.path || worktreePathFromWorkspaceId(event.workspaceId)
      if (!rawEventPath) return []
      const normalize = await canonicalNormalizer([...runs.map((r) => r.worktree.path), rawEventPath])
      const stored = parseStoredProgress(await orca.storage.get(PROGRESS_KEY))
      const updates = tracker.onWorkspaceRemoved(event, runs, stored, normalize)
      if (updates.length === 0) return []
      await saveProgress(stored, updates)
      for (const update of updates) {
        orca.log(`workspace removed for ${update.progress.taskId}: ${update.progress.worktreePath}`)
        orca.panels.post('agent.progress', json({ kind: update.kind, progress: update.progress }))
      }
      return updates.map((u) => u.key)
    } catch (e) {
      orca.log(`workspace.removed failed: ${(e as Error).message}`)
      return []
    }
  }

  /**
   * Reads `doing` tasks for board `dir`, reusing the cached list when `dispatch.json`'s stamp has
   * not changed (avoiding unnecessary `dispatch` locks, ADR 0006). Returns `[]` when no board
   * exists, or `null` when a transient error (e.g. `busy`) prevented reading.
   */
  async function doingTasksForBoard(
    dir: string,
    cfg: Config,
    { force = false, signal }: { force?: boolean; signal?: AbortSignal } = {}
  ): Promise<DoingTask[] | null> {
    const stamp = await boardStamp(dir)
    const norm = normalizeWorktreePath(dir)
    if (!stamp) {
      doingByBoard.delete(norm)
      return []
    }
    const cached = doingByBoard.get(norm)
    if (!force && cached && cached.stamp === stamp) return cached.doing
    const listed = await dispatchListAll({ bin: cfg.dispatchPath, cwd: dir, signal })
    if (!listed.ok) {
      if (listed.error.code === 'no_board' || listed.error.code === 'invalid_cwd') {
        doingByBoard.delete(norm)
        return []
      }
      return null
    }
    const doing: DoingTask[] = []
    for (const raw of listed.value.tasks) {
      const t = parseTask(raw)
      if (t && t.state === 'doing') doing.push({ id: t.id, assignedTo: t.assignedTo })
    }
    recordDoing(dir, stamp, doing)
    return doing
  }

  /**
   * Periodic health check (AG-03, DO-08, ADR 0003): for each task in `doing` with a recorded
   * terminal, reads `orca worktree list --json` and `orca terminal show --terminal <id> --json`,
   * flags `dead`, `stalled` and `did-not-finish` in plugin storage, and posts `agent.progress`
   * updates when a flag changes. Skips all Orca calls while no tasks are in `doing`. Never writes
   * `dispatch.json`.
   */
  async function checkHealth({
    dir: filterDir,
    onlyKeys,
    force = false,
    signal
  }: {
    dir?: string
    onlyKeys?: ReadonlySet<string>
    force?: boolean
    signal?: AbortSignal
  } = {}): Promise<number> {
    if (deactivated || signal?.aborted) return 0
    try {
      const storedRuns = parseStoredRuns(await orca.storage.get(RUNS_KEY))
      if (storedRuns.length === 0) return 0
      const wantDir = filterDir ? normalizeWorktreePath(filterDir) : null
      const candidates = wantDir ? storedRuns.filter((r) => normalizeWorktreePath(r.dir) === wantDir) : storedRuns
      if (candidates.length === 0) return 0

      const byDir = new Map<string, { dir: string; runs: TrackedRun[] }>()
      for (const run of candidates) {
        const norm = normalizeWorktreePath(run.dir)
        const group = byDir.get(norm)
        if (group) group.runs.push(run)
        else byDir.set(norm, { dir: run.dir, runs: [run] })
      }

      const cfg = await config()
      const active: { key: string; run: TrackedRun }[] = []
      for (const group of byDir.values()) {
        if (onlyKeys && !group.runs.some((r) => onlyKeys.has(runStorageKey(r.dir, r.taskId)))) continue
        if (deactivated || signal?.aborted) return 0
        const doing = await doingTasksForBoard(group.dir, cfg, { force, signal })
        if (!doing || doing.length === 0) continue
        // Match against ALL runs on the board before filtering by `onlyKeys`, so removing an older
        // superseded run's worktree cannot shadow a newer active run covering the same doing task.
        for (const match of activeRunsForDoingTasks(group.dir, doing, group.runs)) {
          if (onlyKeys && !onlyKeys.has(match.key)) continue
          active.push({ key: match.key, run: match.run })
        }
      }
      if (active.length === 0 || deactivated || signal?.aborted) return 0

      const orcaBin = resolveOrcaBin(cfg.orcaPath)
      const wtRaw = await runOrca<unknown>(['worktree', 'list'], { bin: orcaBin, timeoutMs: 15_000, signal })
      if (deactivated || signal?.aborted) return 0
      const worktrees = worktreeListProbeFromOrca(wtRaw)

      const normalize = await canonicalNormalizer([
        ...active.map((a) => a.run.worktree.path),
        ...(worktrees.kind === 'ok' ? worktrees.worktrees.map((w) => w.path) : [])
      ])
      if (deactivated || signal?.aborted) return 0

      // Terminal handles from other runs, so stale-handle re-attachment never steals another run's terminal.
      const terminalProbes = new Map<string, { probe: TerminalProbe; reattached: string | null }>()
      const queue = [...active]
      const workers = Array.from({ length: Math.min(HEALTH_PROBE_CONCURRENCY, queue.length) }, async () => {
        for (;;) {
          if (deactivated || signal?.aborted) return
          const item = queue.shift()
          if (!item) return
          const handle = item.run.terminal
          let probe: TerminalProbe
          if (!TERMINAL_HANDLE.test(handle)) {
            probe = { kind: 'gone', code: 'invalid_handle', message: `Not a terminal handle: ${handle}` }
          } else {
            const out = await runOrca<unknown>(['terminal', 'show', '--terminal', handle], {
              bin: orcaBin,
              timeoutMs: 15_000,
              signal
            })
            probe = terminalProbeFromOrca(out)
          }
          if (deactivated || signal?.aborted) return

          // A stale/unknown handle does not prove the agent died (handles reset on Orca restarts/updates).
          // While the worktree may still exist, look up a connected terminal in that worktree whose
          // `agentIdentity` matches the run's agent and re-attach to its new handle.
          let reattached: string | null = null
          if (probe.kind === 'gone') {
            const matchedWt = findRunWorktree(item.run, worktrees, normalize)
            const worktreeGone =
              worktrees.kind === 'ok' &&
              matchedWt === null &&
              !worktrees.truncated &&
              !worktrees.omittedHostIds.includes('local')
            if (!worktreeGone) {
              const wtId = matchedWt?.id ?? item.run.worktree.id ?? null
              const selector = wtId ? `id:${wtId}` : `path:${item.run.worktree.path}`
              const listed = await runOrca<unknown>(['terminal', 'list', '--worktree', selector], {
                bin: orcaBin,
                timeoutMs: 15_000,
                signal
              })
              if (deactivated || signal?.aborted) return
              const listProbe = terminalListProbeFromOrca(listed)
              const otherHandles = new Set(
                storedRuns
                  .filter((r) => runStorageKey(r.dir, r.taskId) !== item.key)
                  .map((r) => r.terminal)
              )
              const resolved = resolveStaleTerminal(probe, listProbe, item.run, {
                worktreeId: wtId,
                excludeHandles: otherHandles,
                normalize
              })
              if (resolved.reattached && TERMINAL_HANDLE.test(resolved.reattached)) {
                probe = resolved.probe
                reattached = resolved.reattached
              } else if (resolved.reattached === null) {
                probe = resolved.probe
              }
            }
          }
          terminalProbes.set(item.key, { probe, reattached })
        }
      })
      await Promise.all(workers)
      if (deactivated || signal?.aborted) return 0

      await enqueueEvent(async () => {
        if (deactivated) return
        const rawRunsStored = await orca.storage.get(RUNS_KEY)
        const rawRuns =
          rawRunsStored && typeof rawRunsStored === 'object' && !Array.isArray(rawRunsStored)
            ? { ...(rawRunsStored as Record<string, unknown>) }
            : {}
        const latestRuns = new Map<string, { rawKey: string; run: TrackedRun }>()
        for (const [rawKey, entry] of Object.entries(rawRuns)) {
          const parsed = parseStoredRuns({ one: entry })[0]
          if (parsed) latestRuns.set(runStorageKey(parsed.dir, parsed.taskId), { rawKey, run: parsed })
        }
        const stored = parseStoredProgress(await orca.storage.get(PROGRESS_KEY))
        const at = healthTesting.now()
        const updates: HealthCheckUpdate[] = []
        let runsDirty = false

        for (const item of active) {
          const latest = latestRuns.get(item.key)
          if (!latest || latest.run.terminal !== item.run.terminal) continue
          const probed = terminalProbes.get(item.key)
          if (!probed) continue

          const oldTerminal = latest.run.terminal
          let effectiveRun = latest.run
          const reattachedHandle =
            probed.reattached && probed.reattached !== oldTerminal ? probed.reattached : null
          if (reattachedHandle) {
            effectiveRun = { ...latest.run, terminal: reattachedHandle }
            const existingRaw = rawRuns[latest.rawKey]
            if (existingRaw && typeof existingRaw === 'object' && !Array.isArray(existingRaw)) {
              rawRuns[latest.rawKey] = json({ ...(existingRaw as Record<string, unknown>), terminal: reattachedHandle })
              runsDirty = true
            }
            tracker.forgetRun(item.key)
            orca.log(`agent ${effectiveRun.taskId} (${effectiveRun.agent}): re-attached terminal ${oldTerminal} -> ${reattachedHandle}`)
          }

          const prev = stored[item.key]
          const evalProgress =
            reattachedHandle && prev && prev.terminal === oldTerminal
              ? { ...prev, terminal: reattachedHandle }
              : (prev ?? null)
          const nextCheck = evaluateAgentHealth({
            run: effectiveRun,
            progress: evalProgress,
            terminal: probed.probe,
            worktrees,
            now: at,
            stallThresholdMs: healthTesting.stallThresholdMs,
            normalize
          })
          const update = applyHealthCheck(effectiveRun, prev, nextCheck, at, {
            reattachedFrom: reattachedHandle ? oldTerminal : null
          })
          if (update) updates.push(update)
        }

        if (runsDirty) await orca.storage.set(RUNS_KEY, rawRuns as never)
        if (updates.length === 0) return
        await saveProgress(stored, updates)
        for (const u of updates) {
          if (u.nextFlag) {
            orca.log(
              `agent ${u.progress.taskId} (${u.progress.agent}): flagged ${u.nextFlag}${u.progress.check?.reason ? ` — ${u.progress.check.reason}` : ''}`
            )
          } else if (u.previousFlag) {
            orca.log(`agent ${u.progress.taskId} (${u.progress.agent}): cleared ${u.previousFlag}`)
          }
          orca.panels.post('agent.progress', json({ kind: 'check', progress: u.progress }))
          const notice = flagNotice(u.previousFlag, u.progress)
          if (notice) await notify(notice)
        }
      })

      return active.length
    } catch (e) {
      orca.log(`agent health check failed: ${(e as Error).message}`)
      return 0
    }
  }

  async function handleAgentCheck(
    input: { dir?: string; force?: boolean } | undefined,
    signal?: AbortSignal
  ): Promise<{ checked: number; progress: Record<string, AgentProgress> }> {
    const rawDir = input?.dir
    if (rawDir !== undefined) {
      const dir = boardDir(rawDir)
      if (!dir) return { checked: 0, progress: {} }
      const checked = await checkHealth({ dir, force: input?.force === true, signal })
      const { progress } = await readProgress(dir)
      return { checked, progress }
    }
    const checked = await checkHealth({ force: input?.force === true, signal })
    const { progress } = await readProgress()
    return { checked, progress }
  }

  async function saveProgress(
    stored: Record<string, AgentProgress>,
    updates: readonly { key: string; progress: AgentProgress }[]
  ): Promise<void> {
    const next: Record<string, AgentProgress> = { ...stored }
    for (const u of updates) {
      delete next[u.key]
      next[u.key] = json(u.progress)
    }
    const keys = Object.keys(next)
    for (const old of keys.slice(0, Math.max(0, keys.length - RUNS_LIMIT))) delete next[old]
    await orca.storage.set(PROGRESS_KEY, next as never)
  }

  async function readProgress(rawDir?: string): Promise<{ progress: Record<string, AgentProgress> }> {
    await eventQueue
    const stored = parseStoredProgress(await orca.storage.get(PROGRESS_KEY))
    if (rawDir === undefined) return { progress: stored }
    const dir = boardDir(rawDir)
    if (!dir) return { progress: {} }
    const want = normalizeWorktreePath(dir)
    const filtered: Record<string, AgentProgress> = {}
    for (const [k, v] of Object.entries(stored)) {
      if (normalizeWorktreePath(v.dir) === want) filtered[k] = v
    }
    return { progress: filtered }
  }
  /**
   * `orca agent installed --worktree <the repo's checkout> --json` (AG-08), so Orca checks where
   * that repo runs agents (an SSH host, a WSL distro). A repo Orca does not list is asked about
   * without `--worktree`: this host's agents.
   */
  async function installedHarnesses(input: unknown): Promise<HarnessList> {
    const raw = typeof input === 'object' && input !== null ? (input as { repoId?: unknown; force?: unknown }) : {}
    const repoId = typeof raw.repoId === 'string' && REPO_ID.test(raw.repoId) ? raw.repoId : null
    const force = raw.force === true
    const cfg = await config()
    if (force) setup.clearHarnesses()
    return listHarnesses(resolveOrcaBin(cfg.orcaPath), repoId, null, force, true)
  }

  /**
   * The cached list for `repoId`, kept per orca binary and repo. `given` is the repo when the
   * caller already has it from `orca repo list` (a run, AG-09), so it is not listed again; the panel
   * and a run then share one entry, and a run accepts what the panel offered. Also shared by
   * `setup.check` (ST-06).
   */
  function listHarnesses(
    bin: string,
    repoId: string | null,
    given: { id: string; path: string } | null,
    force = false,
    logMissingRepo = true
  ): Promise<HarnessList> {
    return harnesses.get(
      `${bin}\n${repoId ?? ''}`,
      async () => {
        const known = given || !repoId ? null : await repos(bin)
        const repo = given ?? (known?.ok ? known.repos.find((r) => r.id === repoId) : undefined)
        if (!repo && (logMissingRepo || repoId !== null))
          orca.log(
            `agents.installed: ${known && !known.ok ? `orca repo list failed (${known.error.code})` : `no Orca repo ${repoId ?? '(none given)'}`}; listing this host's agents`
          )
        const args = ['agent', 'installed', ...(repo ? ['--worktree', repoWorktreeSelector(repo)] : [])]
        const out = await runOrca(args, { bin, timeoutMs: 15_000 })
        const list = harnessListFrom(out, ['orca', ...args, '--json'].join(' '), Date.now())
        orca.log(
          list.source === 'orca'
            ? `${args.join(' ')}: ${list.harnesses.map((h) => (h.default ? `${h.id} (default)` : h.id)).join(', ') || 'none'}`
            : `${args.join(' ')}: ${list.code ?? 'failed'}; ${list.message}`
        )
        return list
      },
      force
    )
  }

  async function watchBoard(rawDir: string): Promise<{ stamp: string | null }> {
    const dir = path.normalize(rawDir)
    if (!path.isAbsolute(dir)) return { stamp: null }
    const stamp = await boardStamp(dir)
    // A new watch (say, after the worker restarted) starts from what is on disk now; the panel
    // compares the answer with its own stamp to catch anything that happened in between.
    watchers.arm(dir, watchers.dirs().includes(dir) ? undefined : stamp)
    return { stamp }
  }

  orca.panels.handle('board.current', async ({ context, reuse }, { signal }) => {
    const view = await current(context, reuse === true, signal)
    if (focusedContext !== undefined && sameWorkspace(focusedContext, context)) await syncStatusFromView(view)
    return json(view)
  })
  orca.panels.handle('board.open', async ({ dir }, { signal }) => json(await openBoard(dir, signal)))
  orca.panels.handle('board.openEditor', async (input, { signal }) => json(await openBoardInMain(input?.dir, input?.context, signal)))
  orca.panels.handle('board.create', async ({ repoId, dir }, { signal }) => json(await create(repoId, dir, signal)))
  orca.panels.handle('board.watch', async ({ dir }) => json(await watchBoard(dir)))
  orca.panels.handle('board.act', async ({ dir, action }, { signal }) => json(await act(dir, action, signal)))
  orca.panels.handle('board.log', async (input, { signal }) => json(await readLog(input?.dir, input?.filters, signal)))
  orca.panels.handle('task.show', async ({ dir, id }, { signal }) => json(await show(dir, id, signal)))
  orca.panels.handle('task.diff', async (input, { signal }) => json(await diff(input?.dir, input?.id, signal)))
  // No signal: a run that has begun finishes or rolls back, even if the panel stops waiting.
  orca.panels.handle('task.run', async (input) => json(await runWithAgent(input)))
  orca.panels.handle('task.skills', async (input, { signal }) => json(await checkRunSkills(input, signal)))
  orca.panels.handle('reviewCallback.get', async (input) => json(await getCallback(input)))
  orca.panels.handle('reviewCallback.list', async (input) => json(await listCallbacks(input)))
  orca.panels.handle('reviewCallback.set', async (input) => json(await setCallback(input)))
  orca.panels.handle('reviewCallback.clear', async (input) => json(await clearCallbackRequest(input)))
  orca.panels.handle('reviewCallback.recipients', async (_input, { signal }) => json(await listRecipients(signal)))
  orca.panels.handle('terminal.switch', async (input, { signal }) => json(await switchTerminal(input, signal)))
  orca.panels.handle('agent.progress', async (input) => json(await readProgress(input?.dir)))
  orca.panels.handle('agent.sendBack', async (input, { signal }) => json(await sendBack(input, signal)))
  orca.panels.handle('run.sendBrief', async (input, { signal }) => json(await sendBriefAgain(input, signal)))
  orca.panels.handle('agent.check', async (input, { signal }) => json(await handleAgentCheck(input, signal)))
  orca.panels.handle('setup.check', async (input) => {
    const cfg = await config()
    const dir = boardDir(input?.dir)
    const rawRepo = input?.repoId
    const repoId = typeof rawRepo === 'string' && REPO_ID.test(rawRepo) ? rawRepo : null
    const force = input?.force === true
    if (force) harnesses.clear()
    return json(await setup.report(cfg, dir, force, repoId))
  })
  orca.panels.handle('agents.installed', async (input) => json(await installedHarnesses(input)))
  // No signal: an install that has begun finishes, even if the panel stops waiting.
  orca.panels.handle('setup.skills', async (input) => json(await skillsAction(input)))
  orca.panels.handle('workspaces.list', async ({ dir, repoId }, { signal }) => json(await listWorkspaces(dir, repoId, signal)))
  orca.panels.handle('workspaces.open', async (input, { signal }) => json(await openWorkspace(input, signal)))
  // No signal: once confirmed, pruning finishes removing the current workspace cleanly rather than stopping mid-way.
  orca.panels.handle('workspaces.prune', async (input) => json(await pruneWorkspaces(input)))

  const subscriptions: Disposable[] = [
    orca.events.on('agent.status.changed', (event) => enqueueEvent(() => onAgentStatus(event))),
    orca.events.on('workspace.removed', async (event) => {
      const matchedKeys = await enqueueEvent(() => onWorkspaceRemoved(event))
      if (matchedKeys.length > 0 && !deactivated) {
        await checkHealth({ onlyKeys: new Set(matchedKeys) })
      }
    }),
    orca.commands.register(OPEN_PANEL_COMMAND_ID, async (_args, { signal }) => {
      await openPanel(signal)
    }),
    orca.commands.register(OPEN_BOARD_COMMAND_ID, async (_args, { signal }) => {
      await openBoardCommand(signal)
    }),
    orca.events.on('workspace.changed', async ({ context: next }) => {
      const previous = focusedContext
      focusedContext = next
      // Terminal changes only matter while the repo is unknown: a terminal can tell it.
      if (
        sameWorkspace(previous, next) &&
        statusState.kind !== 'unset' &&
        !(statusState.kind === 'hidden' && statusState.reason === 'no-repo')
      )
        return
      await syncStatusForContext(next)
    }),
    orca.settings.onDidChange(() => {
      skillsGen++
      repoCache = null
      pluginKeyCache = null
      resolved.clear()
      doingByBoard.clear()
      setup.clear()
      harnesses.clear()
      orca.panels.post('board.changed', { reason: 'settings' })
      if (!suppressSettingsSync && focusedContext !== undefined) void syncStatusForContext(focusedContext)
    })
  ]

  const statusWatchTimer = setInterval(() => {
    void checkStatusStamp()
  }, STATUS_WATCH_INTERVAL_MS)
  unrefTimer(statusWatchTimer)

  const healthAbort = new AbortController()
  const clearHealthInterval = healthTesting.clearInterval
  const runPeriodicHealthCheck = (): Promise<void> => {
    if (deactivated || healthCheckInFlight) return Promise.resolve()
    healthCheckInFlight = true
    return checkHealth({ signal: healthAbort.signal }).then(
      () => {
        healthCheckInFlight = false
      },
      () => {
        healthCheckInFlight = false
      }
    )
  }
  const healthCheckTimer = healthTesting.setInterval(runPeriodicHealthCheck, healthTesting.intervalMs)
  unrefTimer(healthCheckTimer)

  cleanup = () => {
    deactivated = true
    healthAbort.abort()
    clearBusyTimer()
    clearInterval(statusWatchTimer)
    clearHealthInterval(healthCheckTimer)
    for (const sub of subscriptions) sub.dispose()
    watchers.closeAll()
  }
}

export function deactivate(): void {
  cleanup?.()
  cleanup = null
}

/** Same workspace (name and branch) as before: only terminals changed. */
function sameWorkspace(a: WorkspaceContext | null | undefined, b: WorkspaceContext | null | undefined): boolean {
  if (!a || !b) return a === b
  return a.displayName === b.displayName && a.branch === b.branch
}

function unrefTimer(timer: unknown): void {
  if (typeof timer === 'object' && timer !== null && 'unref' in timer && typeof (timer as { unref?: unknown }).unref === 'function')
    (timer as { unref(): void }).unref()
}

/** Why `dir` cannot be opened as a board (missing, or no dispatch.json), or null when it can. */
async function boardDirError(dir: string): Promise<ViewError | null> {
  if (!(await dirExists(dir))) return { code: 'missing_dir', message: `${dir} does not exist or is not a directory.` }
  if (!(await exists(path.join(dir, 'dispatch.json'))))
    return {
      code: 'no_board',
      message: `${dir} holds no dispatch.json. Create the board from the Dispatch panel, or run dispatch init there.`
    }
  return null
}

/** A `WorkspaceContext` as the panel sends it (`workspace.changed`); anything else is ignored. */
function isContext(v: unknown): v is WorkspaceContext {
  const c = v as Partial<WorkspaceContext> | null
  return typeof c === 'object' && c !== null && typeof c.displayName === 'string' && typeof c.branch === 'string' && Array.isArray(c.terminals)
}

/** Orca marks local workspaces `hostId: 'local'`; project-group folders carry none. */
function isLocalHost(hostId: unknown): boolean {
  return hostId === undefined || hostId === null || hostId === 'local'
}

/**
 * Keeps the board file out of Git (MV-07): adds `board.dispatch` to `info/exclude` in the repo's
 * common git dir (`git rev-parse --git-common-dir`), so every worktree of the repo ignores it.
 * Never edits .gitignore. Skips a folder that is no Git repo and a name Git already ignores.
 * Never throws: answers what it did, for the log.
 */
async function excludeBoardFile(root: string): Promise<string> {
  const git = (args: string[]) => runProcess('git', args, { cwd: root, timeoutMs: GIT_STATUS_TIMEOUT_MS })
  const common = await git(['rev-parse', '--git-common-dir'])
  if (common.kind !== 'exit' || common.code !== 0 || common.stdout.trim() === '')
    return `${root} is not in a Git repo; nothing to exclude`
  const ignored = await git(['check-ignore', '-q', '--no-index', '--', LAUNCHER_FILENAME])
  if (ignored.kind === 'exit' && ignored.code === 0) return `${LAUNCHER_FILENAME} is already ignored in ${root}`
  const exclude = path.join(path.resolve(root, common.stdout.trim()), 'info', 'exclude')
  try {
    let before = ''
    try {
      before = await readFile(exclude, 'utf8')
    } catch (e) {
      if ((e as { code?: unknown })?.code !== 'ENOENT') throw e
    }
    if (before.split(/\r?\n/).some((line) => line.trim() === LAUNCHER_FILENAME || line.trim() === `/${LAUNCHER_FILENAME}`))
      return `${LAUNCHER_FILENAME} is already in ${exclude}`
    await mkdir(path.dirname(exclude), { recursive: true })
    await appendFile(exclude, `${before === '' || before.endsWith('\n') ? '' : '\n'}${LAUNCHER_FILENAME}\n`, 'utf8')
    return `added ${LAUNCHER_FILENAME} to ${exclude}`
  } catch (e) {
    return `could not add ${LAUNCHER_FILENAME} to ${exclude}: ${(e as Error).message}`
  }
}

/** Same workspace and terminals as an earlier `board.current`. */
function contextKey(context: WorkspaceContext): string {
  return JSON.stringify([context.displayName, context.branch, context.terminals.map((t) => t.id).sort()])
}

/** Where Create board points by default: the parent in Dispatch's layout (`work/repo` -> `work`), else a sibling. */
export function suggestDir(repoPath: string): string {
  const parent = path.dirname(repoPath)
  const name = path.basename(repoPath)
  return path.basename(parent).toLowerCase() === name.toLowerCase() ? parent : path.join(parent, `${name}-board`)
}

function toRepo(row: RepoRow): Repo {
  const canonicalKey = row.gitRemoteIdentity?.canonicalKey ?? null
  return { id: row.id, name: row.displayName, path: row.path, slug: slugFromCanonicalKey(canonicalKey), canonicalKey }
}

function summary(repo: Repo): RepoSummary {
  return { id: repo.id, name: repo.name, path: repo.path, slug: repo.slug }
}

function keys(repo: Repo): RepoKeys {
  return { id: repo.id, slug: repo.slug, canonicalKey: repo.canonicalKey }
}

function fromDispatch(e: DispatchError): ViewError {
  return { code: e.code, message: e.message, command: e.command, detail: e.stderr }
}

/** Dispatch's own code when it refused (`invalid_state`, …), else the plugin's (`busy`, `json_unsupported`, …). */
function fromAction(e: DispatchError): ActionError {
  return { code: e.reason ?? e.code, message: e.message, command: e.command, detail: e.reason ? undefined : e.stderr, taskId: e.taskId ?? null }
}

/** An absolute, normalized board directory, or null. runDispatch checks it exists. */
function boardDir(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null
  const dir = path.normalize(raw)
  return path.isAbsolute(dir) ? dir : null
}

function fromOrca(e: OrcaError): ViewError {
  return { code: e.code, message: e.message, command: e.command, detail: e.orcaCode }
}

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p)
    return true
  } catch {
    return false
  }
}

async function dirExists(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isDirectory()
  } catch {
    return false
  }
}

/**
 * Checks whether a local worktree directory exists on disk and whether `git status --porcelain`
 * reports uncommitted or untracked changes. Remote worktrees (`!isLocal`) are not probed locally.
 * Checking `<dir>/.git` prevents `git` from climbing out of a non-git folder into a parent repo.
 */
async function probeWorktree(targetPath: string, isLocal: boolean, signal?: AbortSignal): Promise<WorktreeStatus> {
  if (!isLocal) return { exists: null, dirty: null, dirtyFiles: null }
  if (!targetPath || !path.isAbsolute(targetPath)) return { exists: false, dirty: null, dirtyFiles: null }
  if (!(await dirExists(targetPath))) return { exists: false, dirty: null, dirtyFiles: null }
  if (!(await exists(path.join(targetPath, '.git')))) return { exists: true, dirty: null, dirtyFiles: null }
  const status = await runProcess('git', ['status', '--porcelain'], {
    cwd: targetPath,
    timeoutMs: GIT_STATUS_TIMEOUT_MS,
    signal
  })
  if (status.kind !== 'exit' || status.code !== 0) return { exists: true, dirty: null, dirtyFiles: null }
  const { dirty, dirtyFiles } = parsePorcelainStatus(status.stdout)
  return { exists: true, dirty, dirtyFiles }
}

async function canonical(p: string): Promise<string> {
  try {
    return await realpath(p)
  } catch {
    return path.resolve(p)
  }
}

async function samePath(a: string, b: string): Promise<boolean> {
  return (await canonical(a)) === (await canonical(b))
}

/** True when `p` is `root` or below it (after resolving symlinks that exist). */
async function isInside(p: string, root: string): Promise<boolean> {
  const rel = path.relative(await canonical(root), await canonicalPrefix(p))
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/** realpath of the longest existing prefix of `p`, with the rest appended (`p` may not exist yet). */
async function canonicalPrefix(p: string): Promise<string> {
  let head = path.resolve(p)
  const tail: string[] = []
  for (;;) {
    try {
      return path.join(await realpath(head), ...tail)
    } catch {
      const up = path.dirname(head)
      if (up === head) return path.resolve(p)
      tail.unshift(path.basename(head))
      head = up
    }
  }
}

/** Resolves symlinks on each path's longest existing prefix so deleted worktrees still match. */
async function canonicalNormalizer(paths: readonly string[]): Promise<(p: string) => string> {
  const unique = [...new Set(paths.filter(Boolean))]
  const resolved = await Promise.all(unique.map(async (p) => [p, normalizeWorktreePath(await canonicalPrefix(p))] as const))
  const map = new Map(resolved)
  return (p: string) => map.get(p) ?? normalizeWorktreePath(p)
}

/** Answers must be strict JSON: an undefined field fails the request (docs/spike-worker.md). */
function json<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
