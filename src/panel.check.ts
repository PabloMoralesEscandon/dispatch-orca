// `orca plugin check` renders the panel once per scenario. The worker's answer is stubbed
// (`requests`) because the real one runs the orca and dispatch binaries of this machine; the
// worker itself is covered by src/worker.test.ts with stub binaries. The boards are recorded
// dispatch output (src/fixtures.ts) parsed by the worker's own code.
import { defineCheck } from 'orca/testing'
import { LIST_DONE, LIST_EMPTY, LIST_MIXED, recordedBoard, STATUS_DONE, STATUS_EMPTY, STATUS_MIXED } from './fixtures.ts'
import type { BoardData, BoardView } from './protocol.ts'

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
