// `orca plugin check` renders the panel once per scenario. The worker's answer is stubbed
// (`requests`) because the real one runs the orca and dispatch binaries of this machine; the
// worker itself is covered by src/worker.test.ts with stub binaries.
import { defineCheck } from 'orca/testing'
import type { BoardView } from './protocol.ts'

const repo = { id: 'repo-id', name: 'Dispatch', path: '/Users/me/orca/Dispatch', slug: 'PabloMoralesEscandon/Dispatch' }
const focused = [
  {
    event: 'workspace.changed' as const,
    payload: { context: { branch: 'issue-1', displayName: 'issue-1', terminals: [{ id: 'term_1', title: 'Terminal 1' }] } }
  }
]
const answer = (v: BoardView) => ({ 'board.current': () => v })

export default defineCheck({
  bound: {
    events: focused,
    requests: answer({
      state: 'bound',
      repo,
      board: {
        dir: '/Users/me/orca/dispatch-board',
        name: 'Dispatch',
        repoPath: repo.path,
        total: 9,
        counts: { proposed: 1, ready: 2, blocked: 1, doing: 2, review: 1, done: 2, paused: 0 },
        warnings: 1
      },
      source: 'setting',
      mismatch: null,
      problems: []
    })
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
