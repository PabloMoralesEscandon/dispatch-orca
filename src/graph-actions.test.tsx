// Quick actions for the selected graph task (MV-10): the main-area `<Board>` in Graph view, with a
// `renderGraph` that draws node buttons and, like TierGraph's selection bar, the selected task's
// `selectionActions`. The worker is stubbed (`requests`); action answers come from recorded
// Dispatch runs (src/fixtures-actions.ts). One test or more per state: proposed, paused, ready,
// review, a state with no quick actions, and Setup blocking actions.
import { Button, read, Stack, Text, type PanelContext } from 'orca'
import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import { parseActionResult } from './actions.ts'
import { connectBoard, refresh, setBoardSource, view as shown } from './board-session.tsx'
import { Board, type GraphViewProps } from './board-view.tsx'
import { LIST_RICH, RECORDED, STATUS_RICH } from './fixtures-actions.ts'
import { recordedHarnessList } from './fixtures-harnesses.ts'
import { recordedDispatch, recordedReport } from './fixtures-setup-report.ts'
import { recordedBoard } from './fixtures.ts'
import { quickActions, rowHasDiff } from './graph-actions.tsx'
import { setNoticeTimeout } from './inspector.tsx'
import type { ActionAnswer, AgentRun, BoardData, BoardView, RunAnswer, RunnerSkillsCheck, RunRequest, SetupReport, TaskAction, TaskView } from './protocol.ts'

let view: TestPanel | undefined
afterEach(async () => {
  if (view) {
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.warnings, [])
    await view.unmount()
    view = undefined
  }
  setNoticeTimeout()
})

const DIR = '/Users/me/boards/dispatch'
const REPO = { id: 'd-id', name: 'Dispatch', path: '/Users/me/orca/Dispatch', slug: 'PabloMoralesEscandon/dispatch-orca' }
const RICH = recordedBoard(LIST_RICH, STATUS_RICH, DIR, 'stamp-1')
const bound = (board: BoardData): BoardView => ({ state: 'bound', repo: REPO, board, source: 'setting', mismatch: null, problems: [] })

/** The recorded board with some tasks changed: DE-01, DE-02 and DO-01 put in the states a test needs. */
function boardWith(changes: Record<string, Partial<TaskView>>, stamp = 'stamp-1'): BoardData {
  return { ...RICH, stamp, tasks: RICH.tasks.map((t) => (changes[t.id] ? { ...t, ...changes[t.id] } : t)) }
}
const FREE = { assignedTo: null, startedBy: null, completedBy: null, workspace: null, commits: 0 }
/** DE-01 proposed (needs review), DE-02 in review with its workspace and commits, DO-01 ready. */
const MIXED = boardWith({
  'DE-01': { ...FREE, state: 'proposed', requiresReview: true },
  'DE-02': { state: 'review', assignedTo: null },
  'DO-01': { ...FREE, state: 'ready', blockedBy: [] }
})

/** A `board.act` success from a recorded run, answering `board`. */
const success = (name: string, board: BoardData): ActionAnswer => ({
  ok: true,
  result: parseActionResult((JSON.parse(RECORDED[name].stdout) as { result: unknown }).result, `dispatch ${RECORDED[name].argv.join(' ')}`)!,
  board
})
const refusal = (name: string): ActionAnswer => {
  const doc = JSON.parse(RECORDED[name].stderr) as { error: { code: string; message: string; task_id: string | null } }
  return { ok: false, error: { code: doc.error.code, message: doc.error.message, command: `dispatch ${RECORDED[name].argv.join(' ')}`, taskId: doc.error.task_id } }
}

const RUN: AgentRun = {
  dir: DIR,
  taskId: 'DO-01',
  agent: 'claude',
  worktree: { id: `${REPO.id}::/work/claude-DO-01`, path: '/work/claude-DO-01', branch: 'claude-DO-01', name: 'claude-DO-01' },
  workspace: 'DO-01',
  externalId: `orca:${REPO.id}::/work/claude-DO-01`,
  terminal: 'term_1',
  tasks: ['DO-01'],
  reviewGate: null,
  issueUrl: null,
  prompt: { delivery: 'supported', outcome: 'turn_started', confirmed: true },
  startedAt: 1794924554820
}

const shows = (part: string) => JSON.stringify(view?.tree()).includes(part)
const button = (text: string | RegExp) => view?.find({ type: 'Button', text })

type Options = {
  act?: (a: TaskAction) => ActionAnswer
  skills?: (req: { dir: string; agent: string }) => RunnerSkillsCheck
  run?: (req: RunRequest) => RunAnswer
  report?: SetupReport
  persisted?: Record<string, unknown>
}

/** Mounts the board in Graph view and selects `select`. */
async function openGraph(board: BoardData, select: string, o: Options = {}) {
  const calls = { acts: [] as TaskAction[], runs: [] as RunRequest[], skills: [] as { dir: string; agent: string }[], diffs: [] as unknown[] }
  let leftGraph = 0
  let selected: string | null = null
  const renderGraph = ({ board: b, selectedId, onSelectTask, onOpenTask, selectionActions }: GraphViewProps) => {
    selected = selectedId
    const task = selectedId ? b.tasks.find((t) => t.id === selectedId) : undefined
    return (
      <Stack gap="xs">
        {b.tasks.map((t) => (
          <Button key={t.id} onPress={() => (t.id === selectedId ? onOpenTask(t.id) : onSelectTask(t.id))}>
            {`node:${t.id}:${t.state}`}
          </Button>
        ))}
        {task ? (
          <Stack gap="xs">
            <Text>{`selected:${task.id}`}</Text>
            {selectionActions(task)}
          </Stack>
        ) : null}
      </Stack>
    )
  }
  const surface = {
    setup(ctx: PanelContext) {
      setBoardSource(() => Promise.resolve(bound(board)))
      connectBoard(ctx)
      void refresh()
    },
    default() {
      const v = read(shown)
      return v?.state === 'bound' ? <Board v={v} renderGraph={renderGraph} onLeaveGraph={() => leftGraph++} /> : <Text>Loading</Text>
    }
  }
  const host = mockHost({
    requests: {
      'board.act': ({ action }: { action: TaskAction }) => {
        calls.acts.push(action)
        return o.act ? o.act(action) : refusal('review_not_review')
      },
      'agents.installed': () => recordedHarnessList('installed'),
      'setup.check': () => o.report ?? recordedReport({ dir: DIR }),
      'task.skills': (req: { dir: string; agent: string }) => {
        calls.skills.push(req)
        return o.skills ? o.skills(req) : { status: 'present', runner: req.agent, dispatchVersion: '0.1.0' }
      },
      'task.run': (req: RunRequest) => {
        calls.runs.push(req)
        return o.run ? o.run(req) : { ok: true, run: RUN, board: null }
      },
      'task.diff': (req: unknown) => {
        calls.diffs.push(req)
        return { ok: false, error: { code: 'not_a_repo', message: 'stubbed' } }
      }
    } as never
  })
  view = await mount(surface, { host, persisted: { plugin: { tasksView: 'graph', ...o.persisted } } })
  await view.settled()
  await view.press({ text: new RegExp(`^node:${select}:`) })
  return {
    calls,
    get leftGraph() {
      return leftGraph
    },
    get selected() {
      return selected
    }
  }
}

test('quickActions and rowHasDiff pick what each state offers', () => {
  const task = (patch: Partial<TaskView>): TaskView => ({ ...MIXED.tasks[0], ...FREE, requiresReview: true, ...patch })
  const labels = (t: TaskView) => quickActions(t).map((o) => o.label)
  assert.deepEqual(labels(task({ state: 'proposed' })), ['Ready', 'Ready without review'])
  assert.deepEqual(labels(task({ state: 'proposed', requiresReview: false })), ['Ready'])
  assert.deepEqual(labels(task({ state: 'paused', startedBy: 'claude' })), ['Ready'])
  assert.deepEqual(labels(task({ state: 'review', startedBy: 'claude' })), ['Mark reviewed'])
  assert.deepEqual(quickActions(task({ state: 'review' }))[0].tooltip, 'dispatch review DE-01 --actor user --json')
  for (const state of ['ready', 'blocked', 'doing', 'done']) assert.deepEqual(labels(task({ state })), [], state)
  assert.equal(rowHasDiff({ commits: 0, workspace: null }), false)
  assert.equal(rowHasDiff({ commits: 1, workspace: null }), true)
  assert.equal(rowHasDiff({ commits: 0, workspace: { actor: 'claude', branch: 'b' } }), true)
})

test('a proposed task offers Ready and Ready without review; Ready runs dispatch ready, says so, and the bar follows the task into ready', async () => {
  const after = boardWith({ 'DE-01': { ...FREE, state: 'ready', requiresReview: true }, 'DE-02': { state: 'review', assignedTo: null }, 'DO-01': { ...FREE, state: 'ready', blockedBy: [] } }, 'stamp-2')
  const g = await openGraph(MIXED, 'DE-01', { act: () => success('ready', after) })
  assert.ok(shows('selected:DE-01'))
  assert.equal(button('Ready')?.props.tooltip, 'dispatch ready DE-01 --actor user --json')
  assert.equal(button('Ready without review')?.props.tooltip, 'dispatch ready DE-01 --actor user --no-review --json')
  assert.ok(!button(/^Run with/), 'not ready yet: no Run')
  await view?.press({ type: 'Button', text: 'Ready' })
  assert.deepEqual(g.calls.acts, [{ kind: 'ready', id: 'DE-01' }])
  assert.equal(g.selected, 'DE-01', 'the selection stays on the task')
  assert.ok(view?.find({ type: 'Button', text: 'node:DE-01:ready' }), 'the board the answer brought is drawn')
  assert.ok(shows('DE-01 is now ready.'))
  assert.ok(button('Run with Claude'), 'the bar now offers what a ready task allows')
  assert.ok(!view?.find({ type: 'Button', text: 'Ready without review' }))
})

test('Ready without review sends --no-review', async () => {
  const g = await openGraph(MIXED, 'DE-01', { act: () => success('ready_no_review', MIXED) })
  await view?.press({ text: 'Ready without review' })
  assert.deepEqual(g.calls.acts, [{ kind: 'ready', id: 'DE-01', noReview: true }])
})

test('a paused task offers Ready', async () => {
  const board = boardWith({ 'DE-01': { ...FREE, state: 'paused', startedBy: 'claude' } })
  const g = await openGraph(board, 'DE-01', { act: () => success('ready', board) })
  assert.ok(button('Ready'))
  await view?.press({ type: 'Button', text: 'Ready' })
  assert.deepEqual(g.calls.acts, [{ kind: 'ready', id: 'DE-01' }])
})

test('a refused action shows Dispatch\'s error in the bar until Dismiss', async () => {
  await openGraph(MIXED, 'DE-01', { act: () => refusal('start_blocked') })
  await view?.press({ type: 'Button', text: 'Ready' })
  assert.ok(shows('Cannot start DE-02: task is blocked, not ready'))
  assert.ok(shows('selected:DE-01'))
  await view?.press({ text: 'Dismiss' })
  assert.ok(!shows('Cannot start DE-02: task is blocked, not ready'))
})

test('a ready task offers Run with agent with the installed harnesses and the board\'s last choice, checking skills first', async () => {
  const g = await openGraph(MIXED, 'DO-01', { persisted: { runAgents: { [DIR]: 'codex' } } })
  assert.equal(view?.valueOf({ label: 'Agent' }), 'codex', 'the board\'s last choice')
  assert.ok(shows('"Antigravity"'), 'every installed harness is offered')
  assert.ok(!shows('Creates the worktree'), 'compact: no explanation in the bar')
  await view?.select({ label: 'Agent' }, 'claude')
  await view?.press({ text: 'Run with Claude' })
  assert.deepEqual(g.calls.skills, [{ dir: DIR, agent: 'claude' }])
  assert.deepEqual(g.calls.runs, [{ dir: DIR, repoId: REPO.id, id: 'DO-01', agent: 'claude', skills: true }])
  assert.ok(shows('claude is working on DO-01'))
  assert.deepEqual(view?.persisted.plugin.runAgents, { [DIR]: 'claude' })
})

test('a ready task whose runner lacks the skills pauses on the pre-run prompt in the bar', async () => {
  const g = await openGraph(MIXED, 'DO-01', {
    skills: (req) => ({
      status: 'missing',
      runner: req.agent,
      missing: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
      projectOnly: [],
      allSkills: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
      dispatchVersion: '0.1.0'
    })
  })
  await view?.press({ text: 'Run with Claude' })
  assert.deepEqual(g.calls.runs, [], 'nothing launched yet')
  assert.ok(shows('Install skills and run'))
})

test('a task in review offers Open diff and Mark reviewed', async () => {
  const done = boardWith({ 'DE-02': { state: 'done', assignedTo: null, completedBy: 'user' } }, 'stamp-2')
  const g = await openGraph(MIXED, 'DE-02', { act: () => success('review', done) })
  assert.equal(button('Mark reviewed')?.props.tooltip, 'dispatch review DE-02 --actor user --json')
  await view?.press({ text: 'Mark reviewed' })
  assert.deepEqual(g.calls.acts, [{ kind: 'review', id: 'DE-02' }])
  assert.equal(g.selected, 'DE-02')
  assert.ok(view?.find({ type: 'Button', text: 'node:DE-02:done' }))
  assert.ok(shows('DE-02 is now done.'), 'the bar says what changed')
  assert.ok(shows('No quick actions for a done task.'))
})

test('Open diff leaves the graph for the task\'s diff', async () => {
  const g = await openGraph(MIXED, 'DE-02')
  await view?.press({ text: 'Open diff' })
  assert.equal(g.leftGraph, 1)
  assert.deepEqual(view?.persisted.plugin.screens, { [DIR]: { kind: 'diff', id: 'DE-02' } })
  assert.deepEqual(g.calls.diffs, [{ dir: DIR, id: 'DE-02' }])
})

test('a review task with nothing to diff offers only Mark reviewed', async () => {
  await openGraph(boardWith({ 'DE-02': { ...FREE, state: 'review' } }), 'DE-02')
  assert.ok(button('Mark reviewed'))
  assert.ok(!button('Open diff'))
})

test('a doing task has no quick actions and says so', async () => {
  await openGraph(boardWith({ 'DE-02': { state: 'doing' } }), 'DE-02')
  assert.ok(shows('No quick actions for a doing task.'))
  assert.ok(!button('Ready') && !button(/^Run with/) && !button('Mark reviewed'))
})

test('while Setup blocks actions, the bar\'s buttons stay disabled with the reason', async () => {
  const report = recordedReport({ dir: DIR, dispatch: recordedDispatch('issue_links') })
  const why = report.blocked.actions as string
  assert.ok(why)
  await openGraph(MIXED, 'DE-01', { report })
  assert.equal(button('Ready')?.disabled, true)
  assert.equal(button('Ready without review')?.disabled, true)
  assert.ok(shows(JSON.stringify(why)))
  await view?.press({ text: 'node:DO-01:ready' })
  assert.equal(button(/^Run with/)?.disabled, true)
  await view?.press({ text: 'node:DE-02:review' })
  assert.equal(button('Mark reviewed')?.disabled, true)
  assert.equal(button('Open diff')?.disabled, false, 'reading the diff needs no dispatch mutation')
})
