// DO-07 in the panel: "Run with an agent" in the inspector. The worker is stubbed (`requests`); the
// board and the tasks come from Dispatch output recorded for the run (src/fixtures-run.ts).
import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import * as panel from './panel'
import { parseTaskDetail } from './board.ts'
import { recordedBoard } from './fixtures.ts'
import { recordedHarnessList } from './fixtures-harnesses.ts'
import { RUN_DISPATCH } from './fixtures-run.ts'
import type { AgentRun, BoardData, BoardView, HarnessList, RunAnswer, RunRequest, TaskDetail, TerminalSwitchAnswer } from './protocol.ts'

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
  prompt: { delivery: 'supported', outcome: 'turn_started', confirmed: true },
  startedAt: 1794924554820
}

const tree = () => JSON.stringify(view?.tree())
const shows = (part: string) => tree().includes(part)

type OpenOptions = {
  /** What `agents.installed` answers (or throws); the recorded five-agent list by default. */
  harnesses?: (req: { repoId: string; force?: boolean }) => HarnessList
  /** The plugin's persisted atoms besides the inspector screen. */
  persisted?: Record<string, unknown>
}

async function open(
  task: TaskDetail,
  answer: (req: RunRequest) => RunAnswer | Promise<RunAnswer> = () => ({ ok: true, run: RUN, board: null }),
  switchAnswer: () => TerminalSwitchAnswer = () => ({ ok: true }),
  o: OpenOptions = {}
) {
  const runs: RunRequest[] = []
  const switches: unknown[] = []
  const listed: unknown[] = []
  const host = mockHost({
    requests: {
      'agents.installed': (req: { repoId: string; force?: boolean }) => {
        listed.push(req)
        return (o.harnesses ?? (() => recordedHarnessList('installed')))(req)
      },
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
  view = await mount(panel, { host, persisted: { plugin: { screens: { [DIR]: { kind: 'task', id: task.id } }, ...o.persisted } } })
  await view.emit('workspace.changed', { context: { displayName: 'main', branch: 'main', terminals: [] } })
  return { runs, switches, listed }
}

test('a ready task offers Run with Orca\'s default; it sends task.run and then says where the agent works', async () => {
  const { runs, listed } = await open(READY)
  assert.deepEqual(listed, [{ repoId: REPO.id }], 'the panel asks for the repo\'s installed agents')
  assert.ok(shows('Run with an agent'))
  assert.equal(view?.valueOf({ label: 'Agent' }), 'claude')
  assert.ok(view?.find({ type: 'Button', text: 'Run with Claude' }))
  assert.ok(!view?.find({ label: 'Whole sequence' }), 'DE-01 needs review: no sequence to offer')
  await view?.press({ text: 'Run with Claude' })
  assert.deepEqual(runs, [{ dir: DIR, repoId: REPO.id, id: 'DE-01', agent: 'claude' }])
  assert.ok(shows('claude is working on DE-01'))
  assert.ok(shows('claude took the brief in terminal term_567f4a07-6976-4bb0-9e94-18eb922c8adb.'))
  assert.ok(shows('claude-DE-01'))
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
})

test('the picker offers every installed harness by display name; the id is what runs and is remembered for the board', async () => {
  const { runs } = await open(READY)
  const text = tree()
  for (const name of ['"Claude"', '"Claude Agent Teams"', '"Codex"', '"Antigravity"', '"Cursor"']) assert.ok(text.includes(name), `offers ${name}`)
  await view?.select({ label: 'Agent' }, 'antigravity')
  assert.ok(view?.find({ type: 'Button', text: 'Run with Antigravity' }))
  assert.ok(shows('Creates the worktree antigravity-DE-01'))
  await view?.press({ text: 'Run with Antigravity' })
  assert.equal(runs[0]?.agent, 'antigravity')
  assert.deepEqual(view?.persisted.plugin.runAgents, { [DIR]: 'antigravity' })
})

test('the board\'s last choice is preselected while Orca still lists it, else Orca\'s default', async () => {
  await open(READY, undefined, undefined, { persisted: { runAgents: { [DIR]: 'cursor' } } })
  assert.equal(view?.valueOf({ label: 'Agent' }), 'cursor')
  view?.unmount()
  await open(READY, undefined, undefined, { persisted: { runAgents: { [DIR]: 'cursor' } }, harnesses: () => recordedHarnessList('installed_some_off') })
  assert.equal(view?.valueOf({ label: 'Agent' }), 'claude', 'cursor was turned off in Orca: back to the default')
  view?.unmount()
  await open(READY, undefined, undefined, { persisted: { runAgents: { '/other/board': 'codex' } } })
  assert.equal(view?.valueOf({ label: 'Agent' }), 'claude', 'another board\'s choice does not carry over')
})

test('an Orca that cannot list agents offers claude and codex, saying why', async () => {
  await open(READY, undefined, undefined, { harnesses: () => recordedHarnessList('missing_command') })
  assert.ok(view?.find({ type: 'Button', text: 'Run with Claude' }))
  assert.ok(shows('needs Orca 1.4.263 or newer. Offering claude and codex.'))
  assert.ok(!shows('Antigravity'))
})

test('when the worker does not answer the listing, claude and codex are offered with the reason', async () => {
  await open(READY, undefined, undefined, {
    harnesses: () => {
      throw new Error('worker gone')
    }
  })
  assert.ok(view?.find({ type: 'Button', text: 'Run with Claude' }))
  assert.ok(shows('Could not ask for the installed agents:'))
  assert.ok(shows('Offering claude and codex.'))
})

test('no installed agents: no Run button, and the note says what to do', async () => {
  const none: HarnessList = { ...recordedHarnessList('installed'), harnesses: [], message: 'Orca reports no installed agents that can start. Install one, or turn one on in Settings → Agents.' }
  await open(READY, undefined, undefined, { harnesses: () => none })
  assert.ok(shows('Run with an agent'))
  assert.ok(shows('Orca reports no installed agents that can start.'))
  assert.ok(!view?.find({ type: 'Button', text: 'Run with Claude' }))
})

test('a run the worker refuses because Orca no longer lists the agent says so, and nothing changed', async () => {
  await open(READY, () => ({
    ok: false,
    error: {
      step: 'check',
      code: 'unknown_agent',
      message: 'cursor is not an agent Orca can launch here. Pick one of claude, claude-agent-teams, codex.',
      command: `orca agent installed --worktree id:${REPO.id}::${REPO.path} --json`
    },
    rollback: [],
    board: null
  }), undefined, { persisted: { runAgents: { [DIR]: 'cursor' } } })
  await view?.press({ text: 'Run with Cursor' })
  assert.ok(shows('Orca cannot launch that agent here'))
  assert.ok(shows('cursor is not an agent Orca can launch here. Pick one of claude, claude-agent-teams, codex.'))
  assert.ok(shows('Nothing had been changed.'))
})

test('Refresh lists the agents again in Orca', async () => {
  const { listed } = await open(READY)
  await view?.press({ type: 'IconButton', label: 'Refresh' })
  assert.deepEqual(listed.at(-1), { repoId: REPO.id, force: true })
})

test('while the worker runs, the panel says which step it is on', async () => {
  // A press settles only once the request is answered, so the worker's progress post and the look
  // at the panel happen inside the stubbed request, as they would while the real worker runs.
  let during = ''
  let button: unknown = 'not looked at'
  await open(READY, async () => {
    void view?.post('run.progress', { dir: DIR, id: 'DE-01', step: 'brief' })
    await new Promise((r) => setTimeout(r, 50))
    during = tree()
    button = view?.find({ type: 'Button', text: 'Run with Claude' })
    return { ok: true, run: RUN, board: null }
  })
  await view?.press({ text: 'Run with Claude' })
  assert.ok(during.includes('Running DE-01 with Claude'), during.slice(0, 300))
  assert.ok(during.includes('Handing the agent its brief…'))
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
  await view?.press({ text: 'Run with Claude' })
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
  await view?.press({ text: 'Run with Claude' })
  assert.ok(shows('This dispatch cannot adopt worktrees'))
  assert.ok(shows('Nothing had been changed.'))
})

test('when the worker does not answer, the panel says the run may still be going', async () => {
  await open(READY, () => {
    throw Object.assign(new Error('The worker did not answer in time.'), { code: 'timeout' })
  })
  await view?.press({ text: 'Run with Claude' })
  assert.ok(shows('may still be going in the worker'))
  assert.ok(!shows('Nothing had been changed'), 'what was done is unknown')
})

test('a task that is not ready, or already has an agent, offers no run', async () => {
  await open(DOING)
  assert.ok(!shows('Run with an agent'))
  assert.ok(!view?.find({ type: 'Button', text: 'Run with Claude' }))
})

test('a no-review task with dependents offers the whole sequence', async () => {
  const { runs } = await open(CHAIN_HEAD)
  assert.ok(view?.find({ label: 'Whole sequence' }))
  await view?.toggle({ label: 'Whole sequence' })
  await view?.press({ text: 'Run with Claude' })
  assert.deepEqual(runs, [{ dir: DIR, repoId: REPO.id, id: 'DE-03', agent: 'claude', sequence: true }])
})

test('a run whose brief Orca did not confirm is shown as kept, with a link to the agent\'s terminal', async () => {
  const unconfirmed: AgentRun = { ...RUN, prompt: { delivery: 'supported', outcome: 'input_accepted', confirmed: false } }
  const { switches } = await open(READY, () => ({ ok: true, run: unconfirmed, board: null }))
  await view?.press({ text: 'Run with Claude' })
  assert.ok(shows("Brief not confirmed: check the agent's terminal"))
  assert.ok(shows('prompt outcome: input_accepted'))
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
  await view?.press({ text: 'Run with Claude' })
  assert.ok(shows('prompt outcome: none'))
  await view?.press({ text: 'Open terminal' })
  assert.ok(shows("the agent's tab was closed"))
  await view?.press({ text: 'Dismiss' })
  assert.ok(!shows("the agent's tab was closed"), 'the error goes with the outcome it belongs to')
})
