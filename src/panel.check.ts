// `orca plugin check` renders the panel once per scenario. The worker's answer is stubbed
// (`requests`) because the real one runs the orca and dispatch binaries of this machine; the
// worker itself is covered by src/worker.test.ts with stub binaries. The boards are recorded
// dispatch output (src/fixtures.ts) parsed by the worker's own code.
import { defineCheck } from 'orca/testing'
import { parseTaskDetail } from './board.ts'
import { LIST_RICH, RECORDED, SHOW_RICH, STATUS_RICH } from './fixtures-actions.ts'
import { LIST_DONE, LIST_EMPTY, LIST_MIXED, recordedBoard, STATUS_DONE, STATUS_EMPTY, STATUS_MIXED } from './fixtures.ts'
import { LIST_ISSUE, RECORDED_ISSUES, SHOW_ISSUE, STATUS_ISSUE } from './fixtures-issues.ts'
import { RUN_DISPATCH } from './fixtures-run.ts'
import type { BoardData, BoardView, TaskDetail } from './protocol.ts'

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

/** The board recorded for DO-07 (src/fixtures-run.ts) and its tasks as Dispatch printed them. */
const runDoc = (name: string) => JSON.parse(RUN_DISPATCH[name].stdout) as { tasks: { id: string }[] }
const RUN_BOARD = recordedBoard(runDoc('list_all'), runDoc('status'), DIR)
const RUN_READY = parseTaskDetail(runDoc('show_ready').tasks[0]) as TaskDetail
const RUN_CHAIN = { ...(parseTaskDetail(runDoc('list_all').tasks.find((t) => t.id === 'DE-03')) as TaskDetail), state: 'ready', assignedTo: null, startedBy: null, workspace: null }

export default defineCheck({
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
  /** DE-01 ready, unassigned and linked to #7: Run with an agent, with the agent picked last time (codex). */
  'run-ready': {
    events: focused,
    persisted: { plugin: { screens: { [DIR]: { kind: 'task', id: 'DE-01' } }, runAgent: 'codex' } },
    requests: {
      'board.current': () => bound(RUN_BOARD),
      'task.show': () => ({ ok: true, task: RUN_READY, stamp: 'stamp-1' })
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
})
