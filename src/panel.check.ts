// `orca plugin check` renders the panel once per scenario. The worker's answer is stubbed
// (`requests`) because the real one runs the orca and dispatch binaries of this machine; the
// worker itself is covered by src/worker.test.ts with stub binaries. The boards are recorded
// dispatch output (src/fixtures.ts) parsed by the worker's own code. Every scenario answers
// `setup.check` with a recorded report (src/fixtures-setup-report.ts): all checks passing unless
// the scenario names another.
import { defineCheck, type CheckScenario } from 'orca/testing'
import { PROGRESS_KEY, runStorageKey } from './agent-events.ts'
import { parseTaskDetail } from './board.ts'
import { LIST_RICH, RECORDED, SHOW_RICH, STATUS_RICH } from './fixtures-actions.ts'
import { LIST_DONE, LIST_EMPTY, LIST_MIXED, recordedBoard, STATUS_DONE, STATUS_EMPTY, STATUS_MIXED } from './fixtures.ts'
import { LIST_ISSUE, RECORDED_ISSUES, SHOW_ISSUE, STATUS_ISSUE } from './fixtures-issues.ts'
import { DIFF_ERRORS, recordedTaskDiff } from './fixtures-diff.ts'
import { recordedHarnessList } from './fixtures-harnesses.ts'
import { RUN_DISPATCH, RUN_ORCA } from './fixtures-run.ts'
import { DISPATCH_MISSING, recordedDispatch, recordedDoctor, recordedGh, recordedHarnesses, recordedReport, recordedSkills } from './fixtures-setup-report.ts'
import { LOG_RUNS } from './fixtures-log.ts'
import { parseLogRecord } from './logs.ts'
import { ORCA_WORKTREES_MIXED, WORKSPACE_LIST_MIXED, WS_REPO_ID } from './fixtures-workspaces.ts'
import type { AgentProgress, BoardData, BoardView, DispatchWorkspace, LogData, LogRecord, OrcaWorktree, SetupReport, TaskDetail, TaskDiffAnswer, WorkspacesData } from './protocol.ts'
import { pairWorkspaces, parseDispatchWorkspace, parseOrcaWorktree, sortWorkspaceEntries } from './workspaces.ts'

const repo = { id: 'repo-id', name: 'dispatch-orca', path: '/Users/me/orca/dispatch-orca', slug: 'PabloMoralesEscandon/dispatch-orca' }
const focused = [
  {
    event: 'workspace.changed' as const,
    payload: { context: { branch: 'issue-1', displayName: 'issue-1', terminals: [{ id: 'term_1', title: 'Terminal 1' }] } }
  }
]
const answer = (v: BoardView) => ({ 'board.current': () => v })

const DIR = '/Users/me/orca/dispatch-board'
const bound = (board: BoardData): BoardView => ({ state: 'bound', repo, board, source: 'setting', mismatch: null, problems: [] })
const RICH = recordedBoard(LIST_RICH, STATUS_RICH, DIR)
const inspectorOn = (id: string) => ({ plugin: { screens: { [DIR]: { kind: 'task', id } } } })
/** Dispatch's recorded refusal of `task add DE "DE-09 Fix it"`, as the worker passes it on. */
const titleError = (() => {
  const doc = JSON.parse(RECORDED.task_add_bad_title.stderr) as { error: { code: string; message: string; task_id: string | null } }
  return { code: doc.error.code, message: doc.error.message, command: 'dispatch task add DE DE-09 Fix it --actor user --json', taskId: doc.error.task_id }
})()

const ISSUES = recordedBoard(LIST_ISSUE, STATUS_ISSUE, DIR)
/** Dispatch's recorded refusal of a recorded run, as the worker passes it on. */
const refusalOf = (name: string) => {
  const run = RECORDED_ISSUES[name]
  const doc = JSON.parse(run.stderr) as { error: { code: string; message: string; task_id: string | null } }
  return { code: doc.error.code, message: doc.error.message, command: `dispatch ${run.argv.join(' ')}`, taskId: doc.error.task_id }
}
/** DE-01 of the issue board, with its link cleared: what Link issue starts from. */
const UNLINKED = { ...(parseTaskDetail(LIST_ISSUE.tasks[0]) as TaskDetail), issue: null }

/** The diff screen on DE-02 (BP-05) with these files of its first part open. */
const diffOn = (paths: string[]) => ({
  plugin: { screens: { [DIR]: { kind: 'diff', id: 'DE-02' } }, diffOpenFiles: Object.fromEntries(paths.map((p) => [`${DIR}\nDE-02\n0\n${p}`, true])) }
})
const diffAnswer = (answer: TaskDiffAnswer) => ({
  'board.current': () => bound(RICH),
  'task.show': () => ({ ok: true as const, task: parseTaskDetail(SHOW_RICH.tasks[0]) as TaskDetail, stamp: 'stamp-1' }),
  'task.diff': () => answer
})
const LARGE_DIFF = recordedTaskDiff('large', DIR)
/** Whole files past the render budget, then the one the worker cut and one it left without a patch. */
const LARGE_OPEN = [
  ...LARGE_DIFF.parts[0].files.slice(0, 6).map((f) => f.path),
  LARGE_DIFF.parts[0].files.find((f) => f.truncated && f.patch !== '')!.path,
  LARGE_DIFF.parts[0].files[499].path
]

/** The board recorded for DO-07 (src/fixtures-run.ts) and its tasks as Dispatch printed them. */
const runDoc = (name: string) => JSON.parse(RUN_DISPATCH[name].stdout) as { tasks: { id: string }[] }
const RUN_BOARD = recordedBoard(runDoc('list_all'), runDoc('status'), DIR)
const RUN_READY = parseTaskDetail(runDoc('show_ready').tasks[0]) as TaskDetail
const RUN_CHAIN = { ...(parseTaskDetail(runDoc('list_all').tasks.find((t) => t.id === 'DE-03')) as TaskDetail), state: 'ready', assignedTo: null, startedBy: null, workspace: null }
/** Recorded Antigravity run (AG-11, Orca 1.4.278 and Dispatch 0.1.0): live terminal handle and finished task. */
const ANTIGRAVITY_TERMINAL = (JSON.parse(RUN_ORCA.terminal_show_antigravity.stdout) as { result: { terminal: { handle: string; title: string; lastOutputAt: number } } }).result.terminal
const RUN_ANTIGRAVITY_DONE = parseTaskDetail(runDoc('show_antigravity_done').tasks[0]) as TaskDetail
const RUN_ANTIGRAVITY_DOING: TaskDetail = {
  ...RUN_ANTIGRAVITY_DONE,
  state: 'doing',
  storedState: 'doing',
  assignedTo: 'antigravity',
  completedBy: null,
  completedAt: null,
  updatedAt: RUN_ANTIGRAVITY_DONE.startedAt,
  commitRefs: [],
  commits: 0,
  history: RUN_ANTIGRAVITY_DONE.history.slice(0, 5),
  historyTotal: 5
}
const boardWithTask = (task: TaskDetail): BoardData => ({
  ...RUN_BOARD,
  total: 1,
  counts: { proposed: 0, ready: 0, blocked: 0, doing: task.state === 'doing' ? 1 : 0, review: 0, done: task.state === 'done' ? 1 : 0, paused: 0 },
  tasks: [
    {
      id: task.id,
      title: task.title,
      description: task.description,
      group: task.group,
      state: task.state,
      requiresReview: task.requiresReview,
      commits: task.commits,
      assignedTo: task.assignedTo,
      startedBy: task.startedBy,
      completedBy: task.completedBy,
      blockedBy: task.blockedBy,
      issue: task.issue,
      workspace: task.workspace ? { actor: task.workspace.actor, branch: task.workspace.branch } : null,
      dependsOn: task.dependsOn,
      dependents: task.dependents
    }
  ]
})
const RUN_ANTIGRAVITY_DOING_BOARD = boardWithTask(RUN_ANTIGRAVITY_DOING)
const RUN_ANTIGRAVITY_DONE_BOARD = boardWithTask(RUN_ANTIGRAVITY_DONE)

/** The recorded log (src/fixtures-log.ts), newest first, as `board.log` answers it with an actor filter (LG-01). */
const LOG_RECORDS = ((JSON.parse(LOG_RUNS.all.stdout) as { records: unknown[] }).records.map(parseLogRecord) as LogRecord[]).reverse()
const LOG_DATA: LogData = {
  dir: DIR,
  filters: { task: '', actor: 'codex', agent: '', workspace: '' },
  records: LOG_RECORDS.filter((r) => r.actor === 'codex'),
  total: LOG_RECORDS.length,
  matched: 2,
  skipped: 0,
  warnings: [],
  stamp: 'stamp-1'
}

/** Recorded workspaces paired with Orca worktrees for the Workspaces tab check scenario (WS-01). */
const WS_DATA: WorkspacesData = (() => {
  const ws = WORKSPACE_LIST_MIXED.workspaces
    .map((w) => parseDispatchWorkspace(w, DIR))
    .filter((w): w is DispatchWorkspace => w !== null)
  const wts = ORCA_WORKTREES_MIXED.map(parseOrcaWorktree).filter((w): w is OrcaWorktree => w !== null && w.repoId === WS_REPO_ID)
  const { pairs, otherWorktrees } = pairWorkspaces(ws, wts)
  const statuses: Record<string, { exists: boolean | null; dirty: boolean | null; dirtyFiles: number | null }> = {
    'DE-01': { exists: true, dirty: false, dirtyFiles: 0 },
    'DE-02': { exists: true, dirty: true, dirtyFiles: 2 },
    'DE-03': { exists: true, dirty: false, dirtyFiles: 0 },
    'DE-04': { exists: true, dirty: false, dirtyFiles: 0 },
    'DE-05': { exists: false, dirty: null, dirtyFiles: null },
    'DO-01': { exists: true, dirty: true, dirtyFiles: 1 }
  }
  return {
    dir: DIR,
    repoId: repo.id,
    entries: sortWorkspaceEntries(
      pairs.map((p) => ({ ...p, status: statuses[p.workspace.id] ?? { exists: false, dirty: null, dirtyFiles: null } }))
    ),
    otherWorktrees: otherWorktrees.map((worktree) => ({ worktree, status: { exists: true, dirty: false, dirtyFiles: 0 } })),
    orcaTruncated: false,
    stamp: 'stamp-1'
  }
})()

/** Workspaces tab scenario with every orphan category (WS-03): missing worktree, not in Orca, deleted task and unmatched orphan worktrees. */
const WS_ORPHANS_DATA: WorkspacesData = {
  dir: DIR,
  repoId: repo.id,
  entries: sortWorkspaceEntries([
    ...WS_DATA.entries.filter((e) => e.workspace.id === 'DE-01' || e.workspace.id === 'DE-05' || e.workspace.id === 'DO-01'),
    {
      workspace: parseDispatchWorkspace({
        id: 'DE-08',
        task_id: 'DE-08',
        task_state: null,
        actor: 'claude',
        path: '/work/workspaces/repo/claude-DE-08',
        branch: 'claude-DE-08'
      })!,
      worktree: parseOrcaWorktree({
        id: `${WS_REPO_ID}::/work/workspaces/repo/claude-DE-08`,
        repoId: WS_REPO_ID,
        hostId: 'local',
        path: '/work/workspaces/repo/claude-DE-08',
        branch: 'refs/heads/claude-DE-08',
        displayName: 'claude-DE-08'
      })!,
      matchedBy: 'path',
      branch: 'claude-DE-08',
      path: '/work/workspaces/repo/claude-DE-08',
      status: { exists: true, dirty: false, dirtyFiles: 0 }
    },
    {
      workspace: parseDispatchWorkspace({
        id: 'ZZ-99',
        task_id: 'ZZ-99',
        task_state: null,
        actor: 'codex',
        path: '/work/workspaces/repo/codex-ZZ-99',
        branch: 'codex-ZZ-99'
      })!,
      worktree: null,
      matchedBy: null,
      branch: 'codex-ZZ-99',
      path: '/work/workspaces/repo/codex-ZZ-99',
      status: { exists: false, dirty: null, dirtyFiles: null }
    }
  ]),
  otherWorktrees: [
    {
      worktree: parseOrcaWorktree({
        id: `${WS_REPO_ID}::/work/workspaces/repo/claude-DE-09`,
        repoId: WS_REPO_ID,
        hostId: 'local',
        path: '/work/workspaces/repo/claude-DE-09',
        branch: 'refs/heads/claude-DE-09',
        displayName: 'claude-DE-09'
      })!,
      status: { exists: true, dirty: true, dirtyFiles: 1 },
      trackedRun: { taskId: 'DE-09', tasks: ['DE-09'], agent: 'claude' }
    },
    {
      worktree: parseOrcaWorktree({
        id: `${WS_REPO_ID}::/work/workspaces/repo/codex-DE-10`,
        repoId: WS_REPO_ID,
        hostId: 'local',
        path: '/work/workspaces/repo/codex-DE-10',
        branch: 'refs/heads/codex-DE-10',
        displayName: 'codex-DE-10'
      })!,
      status: { exists: true, dirty: false, dirtyFiles: 0 },
      trackedRun: null
    },
    ...WS_DATA.otherWorktrees
  ],
  orcaTruncated: false,
  stamp: 'stamp-1'
}

/** Board with four doing tasks so every AG-02 progress hint renders in `orca plugin check`. */
const PROGRESS_BOARD: BoardData = {
  ...RICH,
  total: 4,
  counts: { proposed: 0, ready: 0, blocked: 0, doing: 4, review: 0, done: 0, paused: 0 },
  tasks: [
    { ...RICH.tasks[1], id: 'DE-01', title: 'Working agent', state: 'doing', assignedTo: 'claude' },
    { ...RICH.tasks[1], id: 'DE-02', title: 'Waiting agent', state: 'doing', assignedTo: 'codex' },
    { ...RICH.tasks[1], id: 'DE-03', title: 'Idle agent', state: 'doing', assignedTo: 'claude' },
    { ...RICH.tasks[1], id: 'DE-04', title: 'Stopped agent', state: 'doing', assignedTo: 'codex' }
  ]
}
const progressRecord = (over: Partial<AgentProgress> & { taskId: string }): AgentProgress => ({
  dir: DIR,
  tasks: [over.taskId],
  agent: 'claude',
  workspace: over.taskId,
  worktreePath: `/Users/me/orca/workspaces/dispatch-orca/claude-${over.taskId}`,
  terminal: `term_${over.taskId.toLowerCase()}`,
  hint: 'working',
  state: 'working',
  mainAgentState: 'working',
  outcome: null,
  stateStartedAt: 1_794_924_554_000,
  receivedAt: 1_794_924_554_100,
  paneKey: `pane-${over.taskId}`,
  title: 'Claude Code',
  workspaceRemoved: false,
  workspaceRemovedAt: null,
  updatedAt: 1_794_924_554_100,
  ...over
})
const PROGRESS_STORAGE: Record<string, AgentProgress> = {
  [runStorageKey(DIR, 'DE-01')]: progressRecord({ taskId: 'DE-01', hint: 'working', state: 'working' }),
  [runStorageKey(DIR, 'DE-02')]: progressRecord({ taskId: 'DE-02', agent: 'codex', hint: 'needs-attention', state: 'waiting', mainAgentState: 'waiting', title: 'Codex waiting' }),
  [runStorageKey(DIR, 'DE-03')]: progressRecord({ taskId: 'DE-03', hint: 'idle', state: 'done', mainAgentState: 'done', title: 'Claude ready' }),
  [runStorageKey(DIR, 'DE-04')]: progressRecord({ taskId: 'DE-04', agent: 'codex', hint: 'stopped', state: 'done', mainAgentState: 'done', outcome: 'cancellation' })
}

/** Board storage showing AG-03 health-check flags (`agent dead`, `agent stalled`, `did not finish`). */
const FLAGS_STORAGE: Record<string, AgentProgress> = {
  [runStorageKey(DIR, 'DE-01')]: progressRecord({
    taskId: 'DE-01',
    hint: 'working',
    state: 'working',
    check: {
      flag: 'stalled',
      reason: 'claude is still working with no new output for over 5 min.',
      flaggedAt: 1_794_924_900_000,
      lastOutputAt: 1_794_924_554_000,
      checkedAt: 1_794_924_900_000,
      terminalConnected: true,
      worktreePresent: true
    }
  }),
  [runStorageKey(DIR, 'DE-02')]: progressRecord({
    taskId: 'DE-02',
    agent: 'codex',
    hint: null,
    state: null,
    mainAgentState: null,
    check: {
      flag: 'dead',
      reason: "codex's terminal was closed while this task is still doing.",
      flaggedAt: 1_794_924_900_000,
      lastOutputAt: 1_794_924_500_000,
      checkedAt: 1_794_924_900_000,
      terminalConnected: false,
      worktreePresent: true
    }
  }),
  [runStorageKey(DIR, 'DE-03')]: progressRecord({
    taskId: 'DE-03',
    hint: 'idle',
    state: 'done',
    mainAgentState: 'done',
    title: 'Claude ready',
    check: {
      flag: 'did-not-finish',
      reason: 'claude is idle while this task is still doing.',
      flaggedAt: 1_794_924_900_000,
      lastOutputAt: 1_794_924_880_000,
      checkedAt: 1_794_924_900_000,
      terminalConnected: true,
      worktreePresent: true
    }
  }),
  [runStorageKey(DIR, 'DE-04')]: progressRecord({
    taskId: 'DE-04',
    agent: 'codex',
    hint: 'working',
    state: 'working',
    check: null
  })
}

/**
 * Answers `setup.check` with `report` (all passing by default), and `agents.installed` with the
 * recorded five-agent list (AG-09), where a scenario does not.
 */
const withSetup = (scenarios: Record<string, CheckScenario>, report: SetupReport = recordedReport()): Record<string, CheckScenario> =>
  Object.fromEntries(
    Object.entries(scenarios).map(([name, sc]) => [
      name,
      { ...sc, requests: { 'setup.check': () => report, 'agents.installed': () => recordedHarnessList('installed'), ...sc.requests } }
    ])
  )
const setupAnswer = (report: SetupReport) => ({ 'setup.check': () => report })

export default defineCheck(withSetup({
  /** Setup all passing: the section is collapsed above the mixed board. */
  'setup-ok': { events: focused, requests: answer(bound(recordedBoard(LIST_MIXED, STATUS_MIXED, DIR))) },
  /**
   * An old Dispatch (ad108b3: JSON reads and issue links, no JSON mutation results or workspace
   * adopt): Setup open with the cause and the Dispatch changes to update to; on the inspector of a
   * ready task, the actions and Run with agent are off with the reason.
   */
  'setup-old-dispatch': {
    events: focused,
    persisted: { plugin: { screens: { [DIR]: { kind: 'task', id: 'DE-01' } } } },
    requests: {
      ...setupAnswer(recordedReport({ dispatch: recordedDispatch('issue_links') })),
      'board.current': () => bound(RUN_BOARD),
      'task.show': () => ({ ok: true, task: RUN_READY, stamp: 'stamp-1' })
    }
  },
  /** The oldest build with JSON reads (ba42f53): no mutation results, workspace adopt or issue links. */
  'setup-json-reads-only': {
    events: focused,
    requests: { ...setupAnswer(recordedReport({ dispatch: recordedDispatch('ba42f53') })), ...answer(bound(recordedBoard(LIST_MIXED, STATUS_MIXED, DIR))) }
  },
  /** An older board (Dispatch before skills-only) without AGENTS.md, and gh logged out: warnings with their fixes, nothing turned off. */
  'setup-doctor-warnings': {
    events: focused,
    requests: {
      ...setupAnswer(recordedReport({ doctor: recordedDoctor('old_no_agents_md'), gh: recordedGh('json_logged_out') })),
      ...answer(bound(recordedBoard(LIST_MIXED, STATUS_MIXED, DIR)))
    }
  },
  /** An older board's outdated AGENTS.md and CLAUDE.md: doctor's fix (dispatch skills install, then shorten them). */
  'setup-old-instructions': {
    events: focused,
    requests: { ...setupAnswer(recordedReport({ doctor: recordedDoctor('old_instructions') })), ...answer(bound(recordedBoard(LIST_MIXED, STATUS_MIXED, DIR))) }
  },
  /** No Dispatch skills anywhere (ST-05): Install skills globally for claude and codex. */
  'setup-missing-skills': {
    events: focused,
    requests: { ...setupAnswer(recordedReport({ skills: recordedSkills('list_none') })), ...answer(bound(recordedBoard(LIST_MIXED, STATUS_MIXED, DIR))) }
  },
  /**
   * Skills in the board only, as `dispatch init` leaves them (ST-05): agents in worktrees won't see
   * them, so Install skills globally.
   */
  'setup-board-only-skills': {
    events: focused,
    requests: { ...setupAnswer(recordedReport({ skills: recordedSkills('list_current') })), ...answer(bound(recordedBoard(LIST_MIXED, STATUS_MIXED, DIR))) }
  },
  /** Global skills installed by an older dispatch (ST-05): Update skills. */
  'setup-old-skills': {
    events: focused,
    requests: { ...setupAnswer(recordedReport({ skills: recordedSkills('list_outdated_global') })), ...answer(bound(recordedBoard(LIST_MIXED, STATUS_MIXED, DIR))) }
  },
  /** A dispatch from before `dispatch skills` (ST-05): update Dispatch, linked to Dispatch#22. */
  'setup-no-skills-command': {
    events: focused,
    requests: { ...setupAnswer(recordedReport({ skills: recordedSkills('old') })), ...answer(bound(recordedBoard(LIST_MIXED, STATUS_MIXED, DIR))) }
  },
  /** An Orca older than 1.4.263 without `orca agent installed` (ST-06): warns and notes the claude/codex fallback. */
  'setup-old-orca-harnesses': {
    events: focused,
    requests: { ...setupAnswer(recordedReport({ harnesses: recordedHarnesses('missing_command') })), ...answer(bound(recordedBoard(LIST_MIXED, STATUS_MIXED, DIR))) }
  },
  /** `orca agent installed` failed (ST-06): warns with the error, the command to run and the fallback. */
  'setup-harnesses-failed': {
    events: focused,
    requests: { ...setupAnswer(recordedReport({ harnesses: recordedHarnesses('selector_not_found') })), ...answer(bound(recordedBoard(LIST_MIXED, STATUS_MIXED, DIR))) }
  },
  /** Orca reported no installed harnesses (ST-06): warns and says to install or enable one. */
  'setup-no-harnesses': {
    events: focused,
    requests: { ...setupAnswer(recordedReport({ harnesses: recordedHarnesses('empty') })), ...answer(bound(recordedBoard(LIST_MIXED, STATUS_MIXED, DIR))) }
  },
  /** No dispatch at all: the board's error and Setup's fix (install it, or set its path). */
  'setup-no-dispatch': {
    events: focused,
    requests: {
      ...setupAnswer(recordedReport({ dispatch: DISPATCH_MISSING })),
      ...answer({
        state: 'error',
        repo,
        dir: DIR,
        error: { code: 'not_installed', message: 'Could not find the dispatch binary (dispatch). Install Dispatch or set its path in Settings.', command: 'dispatch status --json' }
      })
    }
  },
  /** Right after `dispatch init`: no groups, no tasks. */
  empty: { events: focused, requests: answer(bound(recordedBoard(LIST_EMPTY, STATUS_EMPTY, DIR))) },
  /** Every state but ready and paused, three groups (one empty), two linked issues; not-done shown. */
  mixed: { events: focused, requests: answer(bound(recordedBoard(LIST_MIXED, STATUS_MIXED, DIR))) },
  /** Three done tasks and a missing-commits warning: the default filter shows nothing. */
  'all-done': { events: focused, requests: answer(bound(recordedBoard(LIST_DONE, STATUS_DONE, DIR))) },
  /** The mixed board with the Attention filter remembered from an earlier run. */
  attention: {
    events: focused,
    persisted: { plugin: { stateFilter: 'attention' } },
    requests: answer(bound(recordedBoard(LIST_MIXED, STATUS_MIXED, DIR)))
  },
  /** The inspector on DE-02 (recorded `dispatch show`): doing for claude in a workspace, a dependency, a dependent, commits, an issue, history. */
  inspector: {
    events: focused,
    persisted: inspectorOn('DE-02'),
    requests: {
      'board.current': () => bound(RICH),
      'task.show': () => ({ ok: true, task: parseTaskDetail(SHOW_RICH.tasks[0]) as TaskDetail, stamp: 'stamp-1' })
    }
  },
  /** BP-05: DE-02's diff from its recorded commit (src/fixtures-diff.ts), keep.txt and the type change opened: tinted added, removed and hunk lines. */
  'diff-small': {
    events: focused,
    persisted: diffOn(['keep.txt', 'link-target']),
    requests: diffAnswer({ ok: true, data: recordedTaskDiff('small', DIR) })
  },
  /** BP-05: a diff past the worker's limits: the cut note, files left out, a cut patch open and the render budget's notice. */
  'diff-large': {
    events: focused,
    persisted: diffOn(LARGE_OPEN),
    requests: diffAnswer({ ok: true, data: LARGE_DIFF })
  },
  /** BP-05: a workspace with nothing changed yet against main. */
  'diff-empty': {
    events: focused,
    persisted: diffOn([]),
    requests: diffAnswer({ ok: true, data: recordedTaskDiff('empty', DIR) })
  },
  /** BP-05: git failed reading a recorded commit: the message, command and git's output, with Try again. */
  'diff-failed': {
    events: focused,
    persisted: diffOn([]),
    requests: diffAnswer({ ok: false, error: DIFF_ERRORS.git_failed })
  },
  /** New task with a draft Dispatch refused: its invalid_title error is shown under the form, the title marked. */
  'new-task-error': {
    events: focused,
    persisted: {
      plugin: {
        screens: { [DIR]: { kind: 'new-task' } },
        formDrafts: { [`${DIR}\nnew-task`]: { values: { group: 'DE', title: 'DE-09 Fix it', description: '' }, error: titleError } }
      }
    },
    requests: answer(bound(RICH))
  },
  /** DE-02 linked to #6 of the board's own repo (recorded `task add --issue #6`): badge, Open issue, Unlink, Replace. */
  'linked-task': {
    events: focused,
    persisted: inspectorOn('DE-02'),
    requests: {
      'board.current': () => bound(ISSUES),
      'task.show': () => ({ ok: true, task: parseTaskDetail(SHOW_ISSUE.tasks[0]) as TaskDetail, stamp: 'stamp-1' })
    }
  },
  /** Link issue on DE-01 with a pull request URL Dispatch refused (invalid_issue): the error under the field, the field marked. */
  'link-issue-error': {
    events: focused,
    persisted: {
      plugin: {
        screens: { [DIR]: { kind: 'task', id: 'DE-01' } },
        formDrafts: { [`${DIR}\nissue:DE-01`]: { values: { issue: 'https://github.com/acme/widgets/pull/7' }, error: refusalOf('task_edit_bad_issue') } }
      }
    },
    requests: {
      'board.current': () => bound(ISSUES),
      'task.show': () => ({ ok: true, task: UNLINKED, stamp: 'stamp-1' })
    }
  },
  /** New task with an issue reference Dispatch refused: the issue field marked, the error under the form. */
  'new-task-issue-error': {
    events: focused,
    persisted: {
      plugin: {
        screens: { [DIR]: { kind: 'new-task' } },
        formDrafts: { [`${DIR}\nnew-task`]: { values: { group: 'DE', title: 'Nowhere to link', description: '', issue: 'issue six' }, error: refusalOf('task_add_bad_issue') } }
      }
    },
    requests: answer(bound(ISSUES))
  },
  /** The inspector reopened on a task deleted since: Dispatch's error inline, with the way back. */
  'inspector-missing': {
    events: focused,
    persisted: inspectorOn('DE-07'),
    requests: {
      'board.current': () => bound(RICH),
      'task.show': () => ({ ok: false, error: { code: 'task_not_found', message: 'No task with id DE-07', command: 'dispatch show DE-07 --json' } })
    }
  },
  /** DE-01 ready, unassigned and linked to #7: Run with an agent, offering the five recorded harnesses, with the one this board picked last time (Antigravity). */
  'run-ready': {
    events: focused,
    persisted: { plugin: { screens: { [DIR]: { kind: 'task', id: 'DE-01' } }, runAgents: { [DIR]: 'antigravity' } } },
    requests: {
      'board.current': () => bound(RUN_BOARD),
      'task.show': () => ({ ok: true, task: RUN_READY, stamp: 'stamp-1' })
    }
  },
  /** DE-01 running with Antigravity (AG-11, recorded Orca 1.4.278 output): doing, prefixed branch, working progress and Open terminal. */
  'run-antigravity': {
    events: focused,
    persisted: inspectorOn('DE-01'),
    storage: {
      [PROGRESS_KEY]: {
        [runStorageKey(DIR, 'DE-01')]: progressRecord({
          taskId: 'DE-01',
          agent: 'antigravity',
          worktreePath: '/work/workspaces/repo/antigravity-DE-01',
          terminal: ANTIGRAVITY_TERMINAL.handle,
          hint: 'working',
          state: 'working',
          mainAgentState: 'working',
          title: ANTIGRAVITY_TERMINAL.title,
          stateStartedAt: ANTIGRAVITY_TERMINAL.lastOutputAt - 1_000,
          receivedAt: ANTIGRAVITY_TERMINAL.lastOutputAt,
          updatedAt: ANTIGRAVITY_TERMINAL.lastOutputAt
        })
      } as never
    },
    requests: {
      'board.current': () => bound(RUN_ANTIGRAVITY_DOING_BOARD),
      'task.show': () => ({ ok: true, task: RUN_ANTIGRAVITY_DOING, stamp: 'stamp-1' })
    }
  },
  /** DE-01 finished by Antigravity (AG-11, recorded Dispatch 0.1.0 `dispatch show` after `dispatch finish`): done, commit, workspace and full history. */
  'run-antigravity-done': {
    events: focused,
    persisted: inspectorOn('DE-01'),
    requests: {
      'board.current': () => bound(RUN_ANTIGRAVITY_DONE_BOARD),
      'task.show': () => ({ ok: true, task: RUN_ANTIGRAVITY_DONE, stamp: 'stamp-1' })
    }
  },
  /** DE-01 on an Orca older than 1.4.263: claude and codex offered, with why the list is short. */
  'run-fallback': {
    events: focused,
    persisted: inspectorOn('DE-01'),
    requests: {
      'board.current': () => bound(RUN_BOARD),
      'task.show': () => ({ ok: true, task: RUN_READY, stamp: 'stamp-1' }),
      'agents.installed': () => recordedHarnessList('missing_command')
    }
  },
  /** DE-03, a no-review task with no-review dependents: Run offers the whole sequence. */
  'run-sequence': {
    events: focused,
    persisted: inspectorOn('DE-03'),
    requests: {
      'board.current': () => bound(RUN_BOARD),
      'task.show': () => ({ ok: true, task: RUN_CHAIN, stamp: 'stamp-1' })
    }
  },
  /** DE-01 ready with codex selected while only claude has global skills (AG-07): inline skills hint. */
  'run-missing-skills': {
    events: focused,
    persisted: { plugin: { screens: { [DIR]: { kind: 'task', id: 'DE-01' } }, runAgents: { [DIR]: 'codex' } } },
    requests: {
      ...setupAnswer(recordedReport({ skills: recordedSkills('list_claude_global') })),
      'board.current': () => bound(RUN_BOARD),
      'task.show': () => ({ ok: true, task: RUN_READY, stamp: 'stamp-1' })
    }
  },
  /** DE-01 ready while global skills are older than dispatch (AG-07): inline outdated hint. */
  'run-outdated-skills': {
    events: focused,
    persisted: inspectorOn('DE-01'),
    requests: {
      ...setupAnswer(recordedReport({ skills: recordedSkills('list_outdated_global') })),
      'board.current': () => bound(RUN_BOARD),
      'task.show': () => ({ ok: true, task: RUN_READY, stamp: 'stamp-1' })
    }
  },
  /** Workspaces tab (WS-01, WS-02, WS-04): Dispatch workspaces paired with Orca worktrees, dirty/clean/missing states, Open buttons, Prune done and other worktrees. */
  workspaces: {
    events: focused,
    persisted: { plugin: { boardTab: 'workspaces' } },
    requests: {
      'board.current': () => bound(RICH),
      'workspaces.list': () => ({ ok: true, data: WS_DATA })
    }
  },
  /** Workspaces tab with orphans (WS-03): missing worktree, unmatched record, deleted tasks and orphaned Orca worktrees. */
  'workspaces-orphans': {
    events: focused,
    persisted: { plugin: { boardTab: 'workspaces' } },
    requests: {
      'board.current': () => bound(RICH),
      'workspaces.list': () => ({ ok: true, data: WS_ORPHANS_DATA })
    }
  },
  /** Logs tab (LG-01): the recorded log filtered to actor codex, newest first, with the four filters. */
  logs: {
    events: focused,
    persisted: { plugin: { boardTab: 'logs', logFilters: { [DIR]: LOG_DATA.filters } } },
    requests: {
      'board.current': () => bound(RICH),
      'board.log': () => ({ ok: true, data: LOG_DATA })
    }
  },
  /** Board rows showing working, needs attention, idle and stopped hints with terminal links. */
  'agent-progress': {
    events: focused,
    storage: { [PROGRESS_KEY]: PROGRESS_STORAGE as never },
    requests: answer(bound(PROGRESS_BOARD))
  },
  /** Inspector on DE-02 (doing by claude) with a needs-attention agent progress block and terminal link. */
  'inspector-progress': {
    events: focused,
    persisted: inspectorOn('DE-02'),
    storage: {
      [PROGRESS_KEY]: {
        [runStorageKey(DIR, 'DE-02')]: progressRecord({
          taskId: 'DE-02',
          agent: 'claude',
          hint: 'needs-attention',
          state: 'waiting',
          mainAgentState: 'waiting',
          title: 'Claude waiting for approval'
        })
      } as never
    },
    requests: {
      'board.current': () => bound(RICH),
      'task.show': () => ({ ok: true, task: parseTaskDetail(SHOW_RICH.tasks[0]) as TaskDetail, stamp: 'stamp-1' })
    }
  },
  /** Board rows showing AG-03 health-check flags: stalled, dead and did not finish. */
  'agent-flags': {
    events: focused,
    storage: { [PROGRESS_KEY]: FLAGS_STORAGE as never },
    requests: answer(bound(PROGRESS_BOARD))
  },
  /** Inspector on DE-02 (doing by claude) flagged did-not-finish by the periodic health check. */
  'inspector-flagged': {
    events: focused,
    persisted: inspectorOn('DE-02'),
    storage: {
      [PROGRESS_KEY]: {
        [runStorageKey(DIR, 'DE-02')]: progressRecord({
          taskId: 'DE-02',
          agent: 'claude',
          hint: 'idle',
          state: 'done',
          mainAgentState: 'done',
          title: 'Claude ready',
          check: {
            flag: 'did-not-finish',
            reason: 'claude is idle while this task is still doing.',
            flaggedAt: 1_794_924_900_000,
            lastOutputAt: 1_794_924_880_000,
            checkedAt: 1_794_924_900_000,
            terminalConnected: true,
            worktreePresent: true
          }
        })
      } as never
    },
    requests: {
      'board.current': () => bound(RICH),
      'task.show': () => ({ ok: true, task: parseTaskDetail(SHOW_RICH.tasks[0]) as TaskDetail, stamp: 'stamp-1' })
    }
  },
  unbound: {
    events: focused,
    requests: answer({ state: 'unbound', repo, dir: '/Users/me/orca/Dispatch-board', fromSetting: false, problems: ['Boards line 3: expected <repo> = <directory>'] })
  },
  error: {
    events: focused,
    requests: answer({
      state: 'error',
      repo,
      dir: '/Users/me/orca/dispatch-board',
      error: {
        code: 'not_installed',
        message: 'Could not find the dispatch binary (dispatch). Install Dispatch or set its path in Settings.',
        command: 'dispatch status --json'
      }
    })
  },
  ambiguous: {
    events: [{ event: 'workspace.changed', payload: { context: { branch: 'main', displayName: 'main', terminals: [] } } }],
    requests: answer({ state: 'no-repo', workspace: 'main', reason: 'ambiguous', candidates: ['/Users/me/orca/herald', '/Users/me/orca/CCFR/CCFR'] })
  },
  'no-workspace': {
    events: [{ event: 'workspace.changed', payload: { context: null } }],
    requests: answer({ state: 'no-workspace' })
  }
}))
