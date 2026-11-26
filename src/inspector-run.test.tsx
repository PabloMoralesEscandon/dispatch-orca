// DO-07 in the panel: "Run with an agent" in the inspector. The worker is stubbed (`requests`); the
// board and the tasks come from Dispatch output recorded for the run (src/fixtures-run.ts).
import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import * as panel from './panel'
import { parseTaskDetail } from './board.ts'
import { recordedBoard } from './fixtures.ts'
import { RUN_DISPATCH } from './fixtures-run.ts'
import type { AgentRun, BoardData, BoardView, RunAnswer, RunRequest, TaskDetail, TerminalSwitchAnswer } from './protocol.ts'

let view: TestPanel | undefined
afterEach(() => view?.unmount())

const DIR = '/work/board'
const REPO = { id: '2095c085-d1ae-479e-b9f7-d66d2d4c40bf', name: 'repo', path: '/work/board/repo', slug: 'PabloMoralesEscandon/dispatch-orca' }
const doc = (name: string) => JSON.parse(RUN_DISPATCH[name].stdout) as { tasks: unknown[] }
const BOARD = recordedBoard(doc('list_all'), doc('status'), DIR, 'stamp-1')
const bound = (board: BoardData): BoardView => ({ state: 'bound', repo: REPO, board, source: 'setting', mismatch: null, problems: [] })
/** DE-01 before the run: ready, unassigned, no workspace, linked to #7. */
const READY = parseTaskDetail(doc('show_ready').tasks[0]) as TaskDetail
/** DE-01 while claude works on it. */
const DOING = parseTaskDetail(doc('show_doing').tasks[0]) as TaskDetail
/** DE-03 of the recorded board, with no-review dependents: the head of a sequence. */
const CHAIN_HEAD = { ...(parseTaskDetail(doc('list_all').tasks.find((t) => (t as { id: string }).id === 'DE-03')) as TaskDetail), state: 'ready', assignedTo: null, startedBy: null, workspace: null }

const RUN: AgentRun = {
  dir: DIR,
  taskId: 'DE-01',
  agent: 'claude',
  worktree: { id: `${REPO.id}::/work/workspaces/repo/claude-DE-01`, path: '/work/workspaces/repo/claude-DE-01', branch: 'claude-DE-01', name: 'claude-DE-01' },
  workspace: 'DE-01',
  externalId: `orca:${REPO.id}::/work/workspaces/repo/claude-DE-01`,
  terminal: 'term_567f4a07-6976-4bb0-9e94-18eb922c8adb',
  tasks: ['DE-01'],
  reviewGate: null,
  issueUrl: 'https://github.com/PabloMoralesEscandon/dispatch-orca/issues/7',
  prompt: { delivery: 'submit', outcome: 'handed-to-terminal', confirmed: true },
  startedAt: 1794924554820
}

const tree = () => JSON.stringify(view?.tree())
const shows = (part: string) => tree().includes(part)

async function open(
  task: TaskDetail,
  answer: (req: RunRequest) => RunAnswer | Promise<RunAnswer> = () => ({ ok: true, run: RUN, board: null }),
  switchAnswer: () => TerminalSwitchAnswer = () => ({ ok: true })
) {
  const runs: RunRequest[] = []
  const switches: unknown[] = []
  const host = mockHost({
    requests: {
      'terminal.switch': (req: unknown) => {
        switches.push(req)
        return switchAnswer()
      },
      'board.current': () => bound(BOARD),
      'task.show': () => ({ ok: true, task, stamp: 'stamp-1' }),
      'task.run': async (req: RunRequest) => {
        runs.push(req)
        return answer(req)
      }
    }
  })
  view = await mount(panel, { host, persisted: { plugin: { screens: { [DIR]: { kind: 'task', id: task.id } } } } })
  await view.emit('workspace.changed', { context: { displayName: 'main', branch: 'main', terminals: [] } })
  return { runs, switches }
}

test('a ready task offers Run with claude; it sends task.run and then says where the agent works', async () => {
  const { runs } = await open(READY)
  assert.ok(shows('Run with an agent'))
  assert.equal(view?.valueOf({ label: 'Agent' }), 'claude')
  assert.ok(view?.find({ type: 'Button', text: 'Run with claude' }))
  assert.ok(!view?.find({ label: 'Whole sequence' }), 'DE-01 needs review: no sequence to offer')
  await view?.press({ text: 'Run with claude' })
  assert.deepEqual(runs, [{ dir: DIR, repoId: REPO.id, id: 'DE-01', agent: 'claude' }])
  assert.ok(shows('claude is working on DE-01'))
  assert.ok(shows('The brief was handed to claude in terminal term_567f4a07-6976-4bb0-9e94-18eb922c8adb.'))
  assert.ok(shows('claude-DE-01'))
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
})

test('the agent picked is used and remembered', async () => {
  const { runs } = await open(READY)
  await view?.select({ label: 'Agent' }, 'codex')
  assert.ok(view?.find({ type: 'Button', text: 'Run with codex' }))
  await view?.press({ text: 'Run with codex' })
  assert.equal(runs[0]?.agent, 'codex')
  assert.equal(view?.persisted.plugin.runAgent, 'codex')
})

test('while the worker runs, the panel says which step it is on', async () => {
  // A press settles only once the request is answered, so the worker's progress post and the look
  // at the panel happen inside the stubbed request, as they would while the real worker runs.
  let during = ''
  let button: unknown = 'not looked at'
  await open(READY, async () => {
    void view?.post('run.progress', { dir: DIR, id: 'DE-01', step: 'launch' })
    await new Promise((r) => setTimeout(r, 50))
    during = tree()
    button = view?.find({ type: 'Button', text: 'Run with claude' })
    return { ok: true, run: RUN, board: null }
  })
  await view?.press({ text: 'Run with claude' })
  assert.ok(during.includes('Running DE-01 with claude'), during.slice(0, 300))
  assert.ok(during.includes('Launching the agent with its brief…'))
  assert.equal(button, null, 'no second run while one is going')
  assert.ok(shows('claude is working on DE-01'))
})

test('a failed run shows Dispatch\'s refusal, the step, and what was rolled back or left', async () => {
  await open(READY, () => ({
    ok: false,
    error: { step: 'start', code: 'workspace_owner_mismatch', message: 'Workspace for DE-01 belongs to claude', command: 'dispatch start DE-01 --actor codex --json', taskId: 'DE-01' },
    rollback: [
      { step: 'unadopt', ok: true, message: "Removed Dispatch's workspace record DE-01.", command: 'dispatch workspace remove DE-01 --json' },
      { step: 'remove-worktree', ok: false, message: 'Left the worktree /work/workspaces/repo/codex-DE-01 in place: it has changes (git status is not clean).', command: null }
    ],
    board: null
  }))
  await view?.press({ text: 'Run with claude' })
  assert.ok(shows('Workspace for DE-01 belongs to claude'))
  assert.ok(shows('Failed while: Starting the task as the agent · dispatch start DE-01 --actor codex --json · workspace_owner_mismatch'))
  assert.ok(view?.find({ type: 'Badge', text: 'undone' }))
  assert.ok(view?.find({ type: 'Badge', text: 'left' }))
  assert.ok(shows("Removed Dispatch's workspace record DE-01."))
  assert.ok(shows('in place: it has changes'))
  assert.ok(!shows('Nothing had been changed'))
  await view?.press({ text: 'Dismiss' })
  assert.ok(!shows('Workspace for DE-01 belongs to claude'))
})

test('a refusal before anything was created says nothing changed', async () => {
  await open(READY, () => ({
    ok: false,
    error: { step: 'check', code: 'adopt_unsupported', message: 'This dispatch (dispatch) cannot record a worktree Orca made. Nothing was changed.', command: 'dispatch workspace --help' },
    rollback: [],
    board: null
  }))
  await view?.press({ text: 'Run with claude' })
  assert.ok(shows('This dispatch cannot adopt worktrees'))
  assert.ok(shows('Nothing had been changed.'))
})

test('when the worker does not answer, the panel says the run may still be going', async () => {
  await open(READY, () => {
    throw Object.assign(new Error('The worker did not answer in time.'), { code: 'timeout' })
  })
  await view?.press({ text: 'Run with claude' })
  assert.ok(shows('may still be going in the worker'))
  assert.ok(!shows('Nothing had been changed'), 'what was done is unknown')
})

test('a task that is not ready, or already has an agent, offers no run', async () => {
  await open(DOING)
  assert.ok(!shows('Run with an agent'))
  assert.ok(!view?.find({ type: 'Button', text: 'Run with claude' }))
})

test('a no-review task with dependents offers the whole sequence', async () => {
  const { runs } = await open(CHAIN_HEAD)
  assert.ok(view?.find({ label: 'Whole sequence' }))
  await view?.toggle({ label: 'Whole sequence' })
  await view?.press({ text: 'Run with claude' })
  assert.deepEqual(runs, [{ dir: DIR, repoId: REPO.id, id: 'DE-03', agent: 'claude', sequence: true }])
})

test('a run whose brief Orca did not confirm is shown as kept, with a link to the agent\'s terminal', async () => {
  const unconfirmed: AgentRun = { ...RUN, prompt: { delivery: 'submit', outcome: 'not-ready', confirmed: false } }
  const { switches } = await open(READY, () => ({ ok: true, run: unconfirmed, board: null }))
  await view?.press({ text: 'Run with claude' })
  assert.ok(shows("Brief not confirmed: check the agent's terminal"))
  assert.ok(shows('prompt outcome: not-ready'))
  assert.ok(shows('The run is kept: open the terminal to see whether claude has the brief.'))
  assert.ok(!shows('claude is working on DE-01'), 'not shown as a confirmed run')
  assert.ok(!shows('Rolled back'))
  await view?.press({ text: 'Open terminal' })
  assert.deepEqual(switches, [{ handle: 'term_567f4a07-6976-4bb0-9e94-18eb922c8adb' }])
  assert.deepEqual(view?.errors, [])
})

test('when the terminal cannot be opened, the run says why', async () => {
  const unconfirmed: AgentRun = { ...RUN, prompt: { delivery: null, outcome: null, confirmed: false } }
  await open(
    READY,
    () => ({ ok: true, run: unconfirmed, board: null }),
    () => ({ ok: false, error: { code: 'orca_failed', message: 'Orca no longer has the terminal term_567f4a07-6976-4bb0-9e94-18eb922c8adb: the agent\'s tab was closed.' } })
  )
  await view?.press({ text: 'Run with claude' })
  assert.ok(shows('prompt outcome: none'))
  await view?.press({ text: 'Open terminal' })
  assert.ok(shows("the agent's tab was closed"))
  await view?.press({ text: 'Dismiss' })
  assert.ok(!shows("the agent's tab was closed"), 'the error goes with the outcome it belongs to')
})
