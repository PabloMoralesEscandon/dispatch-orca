// DO-07 in the panel: "Run with an agent" in the inspector. The worker is stubbed (`requests`); the
// board and the tasks come from Dispatch output recorded for the run (src/fixtures-run.ts).
import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import * as panel from './panel'
import { parseTaskDetail } from './board.ts'
import { recordedBoard } from './fixtures.ts'
import { recordedHarnessList } from './fixtures-harnesses.ts'
import { RUN_DISPATCH } from './fixtures-run.ts'
import { recordedReport, recordedSkills } from './fixtures-setup-report.ts'
import type {
  AgentRun,
  BoardData,
  BoardView,
  HarnessList,
  RunAnswer,
  ReviewCallback,
  ReviewRecipient,
  RunnerSkillsCheck,
  RunRequest,
  SendBriefAnswer,
  SetupReport,
  SkillsAnswer,
  TaskDetail,
  TerminalSwitchAnswer
} from './protocol.ts'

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

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Polls until `check` holds, letting the panel render between looks, for at most `ms`: a slow runner
 * waits for the render instead of failing on a single tick. `settled()` does not resolve while a press
 * is still waiting on its request, which is when these tests look, so each wait for it is bounded too.
 */
async function until(check: () => boolean, ms = 1500): Promise<boolean> {
  const end = Date.now() + ms
  while (Date.now() < end && !check()) {
    await wait(20)
    await Promise.race([view?.settled(), wait(20)])
  }
  return check()
}

type OpenOptions = {
  /** What `agents.installed` answers (or throws); the recorded five-agent list by default. */
  harnesses?: (req: { repoId: string; force?: boolean }) => HarnessList
  /** The plugin's persisted atoms besides the inspector screen. */
  persisted?: Record<string, unknown>
  skills?: (req: { dir: string; agent: string }) => RunnerSkillsCheck | Promise<RunnerSkillsCheck>
  setupSkills?: (req: { dir: string | null; action: 'install' | 'update'; runners: string[] }) => SkillsAnswer | Promise<SkillsAnswer>
  setupReport?: () => SetupReport
  /** What `run.sendBrief` answers (AG-13). */
  sendBrief?: (req: { dir: string; id: string }) => SendBriefAnswer | Promise<SendBriefAnswer>
  /** The board's review callbacks `reviewCallback.list` answers with, each time it is asked (AG-16); none by default. */
  callbacks?: () => Record<string, ReviewCallback>
  /** Stores what the inspector's Review callback row sets (a callback) or clears (null) for task `id` (BP-06). */
  changeCallback?: (id: string, callback: ReviewCallback | null) => void
  /** What `reviewCallback.recipients` answers (BP-06); no live terminal by default. */
  recipients?: ReviewRecipient[]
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
  const skillsChecks: { dir: string; agent: string }[] = []
  const skillActions: { dir: string | null; action: 'install' | 'update'; runners: string[] }[] = []
  const setupChecks: { dir: string | null; repoId?: string | null; force?: boolean }[] = []
  const briefs: { dir: string; id: string }[] = []
  const callbackLists: { dir: string }[] = []
  const host = mockHost({
    requests: {
      'reviewCallback.get': (req: { dir: string; id: string }) => ({ ok: true, callback: (o.callbacks ? o.callbacks() : {})[req.id] ?? null }),
      'reviewCallback.set': (req: { dir: string; id: string; callback: ReviewCallback }) => {
        o.changeCallback?.(req.id, req.callback)
        return { ok: true, callback: req.callback }
      },
      'reviewCallback.clear': (req: { dir: string; id: string }) => {
        o.changeCallback?.(req.id, null)
        return { ok: true, callback: null }
      },
      'reviewCallback.recipients': () => ({ ok: true, recipients: o.recipients ?? [], complete: true }),
      'reviewCallback.list': (req: { dir: string }) => {
        callbackLists.push(req)
        return { ok: true, dir: req.dir, callbacks: o.callbacks ? o.callbacks() : {} }
      },
      'run.sendBrief': async (req: { dir: string; id: string }) => {
        briefs.push(req)
        return o.sendBrief ? o.sendBrief(req) : { ok: false, error: { code: 'no_run', message: 'not scripted' } }
      },
      'agents.installed': (req: { repoId: string; force?: boolean }) => {
        listed.push(req)
        return (o.harnesses ?? (() => recordedHarnessList('installed')))(req)
      },
      'terminal.switch': (req: unknown) => {
        switches.push(req)
        return switchAnswer()
      },
      'board.current': () => bound(BOARD),
      'setup.check': (req: { dir: string | null; repoId?: string | null; force?: boolean }) => {
        setupChecks.push(req)
        if (o.setupReport) return o.setupReport()
        let harnesses: HarnessList | undefined
        if (o.harnesses) {
          try {
            harnesses = o.harnesses({ repoId: req.repoId ?? REPO.id, force: req.force })
          } catch {
            harnesses = undefined
          }
        }
        return recordedReport({ dir: DIR, ...(harnesses ? { harnesses } : {}) })
      },
      'task.show': () => ({ ok: true, task, stamp: 'stamp-1' }),
      'task.skills': async (req: { dir: string; agent: string }): Promise<RunnerSkillsCheck> => {
        skillsChecks.push(req)
        if (o.skills) return o.skills(req)
        if (req.agent === 'claude' || req.agent === 'codex' || req.agent === 'opencode')
          return { status: 'present' as const, runner: req.agent, dispatchVersion: '0.1.0' }
        return { status: 'unsupported' as const, runner: req.agent, detail: `This dispatch build does not manage skills for ${req.agent}.` }
      },
      'setup.skills': async (req: { dir: string | null; action: 'install' | 'update'; runners: string[] }) => {
        skillActions.push(req)
        return o.setupSkills
          ? o.setupSkills(req)
          : { ok: true, message: `Installed skills for ${req.runners.join(' and ')} globally: 3 installed.`, warnings: [] }
      },
      'task.run': async (req: RunRequest) => {
        runs.push(req)
        return answer(req)
      }
    }
  })
  view = await mount(panel, { host, persisted: { plugin: { screens: { [DIR]: { kind: 'task', id: task.id } }, ...o.persisted } } })
  await view.emit('workspace.changed', { context: { displayName: 'main', branch: 'main', terminals: [] } })
  return { runs, switches, listed, skillsChecks, skillActions, setupChecks, briefs, callbackLists }
}

test('a ready task offers Run with Orca\'s default; it checks skills, sends task.run with skills: true and says where the agent works', async () => {
  const { runs, listed, skillsChecks } = await open(READY)
  assert.deepEqual(listed, [{ repoId: REPO.id }], 'the panel asks for the repo\'s installed agents')
  assert.ok(shows('Run with an agent'))
  assert.equal(view?.valueOf({ label: 'Agent' }), 'claude')
  assert.ok(view?.find({ type: 'Button', text: 'Run with Claude' }))
  assert.ok(!view?.find({ label: 'Whole sequence' }), 'DE-01 needs review: no sequence to offer')
  await view?.press({ text: 'Run with Claude' })
  assert.deepEqual(skillsChecks, [{ dir: DIR, agent: 'claude' }])
  assert.deepEqual(runs, [{ dir: DIR, repoId: REPO.id, id: 'DE-01', agent: 'claude', skills: true }])
  assert.ok(shows('claude is working on DE-01'))
  assert.ok(shows('claude took the brief in terminal term_567f4a07-6976-4bb0-9e94-18eb922c8adb.'))
  assert.ok(shows('claude-DE-01'))
  assert.equal(view?.find({ type: 'Callout', label: 'claude is working on DE-01' })?.props.tone, 'success')
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
})

test('the picker offers every installed harness by display name; the id is what runs and is remembered for the board', async () => {
  const antigravityRun: AgentRun = {
    ...RUN,
    agent: 'antigravity',
    worktree: {
      id: `${REPO.id}::/work/workspaces/repo/antigravity-DE-01`,
      path: '/work/workspaces/repo/antigravity-DE-01',
      branch: 'PabloMoralesEscandon/antigravity-DE-01',
      name: 'antigravity-DE-01'
    },
    externalId: `orca:${REPO.id}::/work/workspaces/repo/antigravity-DE-01`,
    terminal: 'term_7523f9ad-13e0-4cf7-9966-080b9a63e86a',
    prompt: { delivery: 'supported', outcome: 'turn_started', confirmed: true }
  }
  const { runs, switches, skillsChecks } = await open(READY, () => ({ ok: true, run: antigravityRun, board: null }))
  const text = tree()
  for (const name of ['"Claude"', '"Claude Agent Teams"', '"Codex"', '"Antigravity"', '"Cursor"']) assert.ok(text.includes(name), `offers ${name}`)
  await view?.select({ label: 'Agent' }, 'antigravity')
  assert.ok(view?.find({ type: 'Button', text: 'Run with Antigravity' }))
  assert.ok(shows('Creates the worktree antigravity-DE-01'))
  assert.ok(shows('This dispatch build does not manage skills for antigravity. antigravity will launch with the rules-only brief.'))
  await view?.press({ text: 'Run with Antigravity' })
  assert.deepEqual(skillsChecks, [{ dir: DIR, agent: 'antigravity' }])
  assert.deepEqual(runs, [{ dir: DIR, repoId: REPO.id, id: 'DE-01', agent: 'antigravity' }], 'rules-only brief when dispatch does not manage skills for the picked harness')
  assert.ok(shows('antigravity is working on DE-01'))
  assert.ok(shows('antigravity took the brief in terminal term_7523f9ad-13e0-4cf7-9966-080b9a63e86a.'))
  assert.ok(shows('PabloMoralesEscandon/antigravity-DE-01'))
  assert.ok(shows('Launched with the rules-only brief: This dispatch build does not manage skills for antigravity.'))
  assert.equal(view?.find({ type: 'Callout', label: 'antigravity is working on DE-01' })?.props.tone, 'warning', 'warning tone carries the rules-only brief note')
  await view?.press({ text: 'Open terminal' })
  assert.deepEqual(switches, [{ handle: 'term_7523f9ad-13e0-4cf7-9966-080b9a63e86a' }])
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
    await until(() => shows('Handing the agent its brief…'))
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
  assert.deepEqual(runs, [{ dir: DIR, repoId: REPO.id, id: 'DE-03', agent: 'claude', sequence: true, skills: true }])
})

test('a run whose brief Orca did not confirm is shown as kept, with a link to the agent\'s terminal', async () => {
  const unconfirmed: AgentRun = { ...RUN, prompt: { delivery: 'supported', outcome: 'input_accepted', confirmed: false } }
  const { switches } = await open(READY, () => ({ ok: true, run: unconfirmed, board: null }))
  await view?.press({ text: 'Run with Claude' })
  assert.ok(shows("Brief not confirmed: check the agent's terminal"))
  assert.ok(shows('prompt outcome: input_accepted'))
  assert.ok(shows('The run is kept: open the terminal to see whether claude has the brief, and send it again if it does not.'))
  assert.ok(shows('Send brief again'))
  assert.ok(!shows('claude is working on DE-01'), 'not shown as a confirmed run')
  assert.ok(!shows('Rolled back'))
  await view?.press({ text: 'Open terminal' })
  assert.deepEqual(switches, [{ handle: 'term_567f4a07-6976-4bb0-9e94-18eb922c8adb' }])
  assert.deepEqual(view?.errors, [])
})

test('Send brief again on an unconfirmed brief asks the worker, and a confirmed send shows the agent working (AG-13)', async () => {
  const unconfirmed: AgentRun = { ...RUN, prompt: { delivery: 'supported', outcome: 'input_accepted', confirmed: false, readiness: 'signing-in', resent: true } }
  let finish: (a: SendBriefAnswer) => void = () => {}
  const { briefs } = await open(READY, () => ({ ok: true, run: unconfirmed, board: null }), undefined, {
    sendBrief: () => new Promise<SendBriefAnswer>((resolve) => (finish = resolve))
  })
  await view?.press({ text: 'Run with Claude' })
  assert.ok(shows('prompt outcome: input_accepted, sent twice). claude was still signing in.'), tree())
  const pressed = view?.press({ text: 'Send brief again' })
  assert.ok(await until(() => shows('Sending brief…')), 'busy while the worker waits for the agent')
  finish({ ok: true, taskId: 'DE-01', agent: 'claude', terminal: RUN.terminal, prompt: { delivery: 'supported', outcome: 'turn_started', confirmed: true, readiness: 'ready', resent: false } })
  await pressed
  assert.deepEqual(briefs, [{ dir: DIR, id: 'DE-01' }])
  assert.ok(shows('claude is working on DE-01'), tree())
  assert.ok(!shows('Send brief again'), 'nothing left to send')
  assert.deepEqual(view?.errors, [])
})

test('Send brief again that fails, or is still not confirmed, says so and stays unconfirmed (AG-13)', async () => {
  const unconfirmed: AgentRun = { ...RUN, prompt: { delivery: null, outcome: 'agent_prompt_blocked', confirmed: false, readiness: 'dialog', resent: false } }
  const answers: SendBriefAnswer[] = [
    { ok: false, error: { code: 'agent_prompt_blocked', message: 'claude is showing a permission or trust prompt. Open its terminal and answer it, then send the brief again.' } },
    { ok: true, taskId: 'DE-01', agent: 'claude', terminal: RUN.terminal, prompt: { delivery: 'supported', outcome: 'input_accepted', confirmed: false, readiness: 'ready', resent: false } }
  ]
  await open(READY, () => ({ ok: true, run: unconfirmed, board: null }), undefined, { sendBrief: () => answers.shift() as SendBriefAnswer })
  await view?.press({ text: 'Run with Claude' })
  assert.ok(shows('claude was showing a dialog.'))
  await view?.press({ text: 'Send brief again' })
  assert.ok(shows('Open its terminal and answer it, then send the brief again.'))
  assert.ok(shows("Brief not confirmed: check the agent's terminal"))
  await view?.press({ text: 'Send brief again' })
  assert.ok(shows('Sent again, but Orca still did not confirm a turn started (prompt outcome: input_accepted).'), tree())
  assert.ok(shows("Brief not confirmed: check the agent's terminal"))
  await view?.press({ text: 'Dismiss' })
  assert.ok(!shows('Sent again'), 'the note goes with its outcome')
})

test('a brief confirmed on the second send says so', async () => {
  const resent: AgentRun = { ...RUN, prompt: { delivery: 'supported', outcome: 'turn_started', confirmed: true, readiness: 'ready', resent: true } }
  await open(READY, () => ({ ok: true, run: resent, board: null }))
  await view?.press({ text: 'Run with Claude' })
  assert.ok(shows('claude took the brief in terminal term_567f4a07-6976-4bb0-9e94-18eb922c8adb when it was sent a second time: the first was lost while it started.'))
  assert.ok(!shows('Send brief again'))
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

// ------------------------------------------------------------------------------- AG-07 pre-run skills

const MISSING_NONE: RunnerSkillsCheck = {
  status: 'missing',
  runner: 'claude',
  missing: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
  projectOnly: [],
  allSkills: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
  dispatchVersion: '0.1.0'
}

const MISSING_BOARD_ONLY = (runner = 'claude'): RunnerSkillsCheck => ({
  status: 'missing',
  runner,
  missing: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
  projectOnly: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
  allSkills: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
  dispatchVersion: '0.1.0'
})

const OUTDATED_GLOBAL = (runner = 'claude'): RunnerSkillsCheck => ({
  status: 'outdated',
  runner,
  outdated: [
    { skill: 'dispatch-board', installedVersion: '0.0.9' },
    { skill: 'dispatch-plan', installedVersion: '0.0.9' },
    { skill: 'dispatch-work', installedVersion: '0.0.9' }
  ],
  dispatchVersion: '0.1.0'
})

test('pre-run check: missing skills pause before launch; Install skills and run installs globally, re-checks, refreshes Setup and launches with skills: true', async () => {
  let installed = false
  const { runs, skillsChecks, skillActions, setupChecks } = await open(READY, undefined, undefined, {
    skills: ({ agent }) => (installed ? { status: 'present', runner: agent, dispatchVersion: '0.1.0' } : MISSING_NONE),
    setupReport: () => recordedReport({ dir: DIR, skills: recordedSkills(installed ? 'list_global' : 'list_none') }),
    setupSkills: () => {
      installed = true
      return {
        ok: true,
        message: 'Installed skills for claude globally: 3 installed.',
        warnings: ['kept /work/home/.claude/skills/dispatch-work: it was edited after it was installed']
      }
    }
  })
  await view?.press({ text: 'Run with Claude' })
  assert.deepEqual(runs, [], 'paused before task.run')
  assert.ok(shows('Dispatch skills are missing for claude'))
  assert.ok(shows('The Dispatch skills are not installed globally for claude.'))
  assert.ok(view?.find({ type: 'Button', text: 'Install skills and run' }))
  assert.ok(view?.find({ type: 'Button', text: 'Run without skills' }))

  await view?.press({ type: 'Button', text: 'Install skills and run' })
  assert.deepEqual(skillActions, [{ dir: DIR, action: 'install', runners: ['claude'] }])
  assert.equal(skillsChecks.length, 2, 'checked before prompt and again after install')
  assert.deepEqual(setupChecks, [{ dir: DIR, repoId: REPO.id }, { dir: DIR, repoId: REPO.id }], 'Setup refreshed for the same repo after install')
  assert.deepEqual(runs, [{ dir: DIR, repoId: REPO.id, id: 'DE-01', agent: 'claude', skills: true }])
  assert.ok(shows('claude is working on DE-01'))
  assert.ok(shows('kept /work/home/.claude/skills/dispatch-work: it was edited after it was installed'))
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
})

test('pre-run check: board-only skills warn that worktrees won’t see them; Run without skills launches rules-only brief with a warning', async () => {
  const { runs, skillActions } = await open(CHAIN_HEAD, undefined, undefined, {
    skills: ({ agent }) => MISSING_BOARD_ONLY(agent),
    setupReport: () => recordedReport({ dir: DIR, skills: recordedSkills('list_current') })
  })
  await view?.press({ text: 'Run with Claude' })
  assert.deepEqual(runs, [])
  assert.ok(shows('Dispatch skills for claude are in the board only'))
  assert.ok(shows('agents started in Orca worktrees outside it won’t see them.'))
  // Toggling Whole sequence while the prompt is open is respected on launch.
  await view?.toggle({ label: 'Whole sequence' })

  await view?.press({ type: 'Button', text: 'Run without skills' })
  assert.deepEqual(skillActions, [], 'did not install')
  assert.deepEqual(runs, [{ dir: DIR, repoId: REPO.id, id: 'DE-03', agent: 'claude', sequence: true }], 'skills omitted for rules-only brief')
  assert.equal(view?.find({ type: 'Callout', label: 'claude is working on DE-01' })?.props.tone, 'warning')
  assert.ok(shows('Launched with the rules-only brief: the Dispatch skills for claude were in the board only, not installed globally.'))
})

test('pre-run check: a failed skill install stays on the prompt with the error, and Run without skills still works', async () => {
  const { runs } = await open(READY, undefined, undefined, {
    skills: () => MISSING_NONE,
    setupSkills: () => ({ ok: false, message: 'dispatch skills install: permission denied', warnings: [] })
  })
  await view?.press({ text: 'Run with Claude' })
  await view?.press({ type: 'Button', text: 'Install skills and run' })
  assert.deepEqual(runs, [], 'not launched after failed install')
  assert.ok(shows('dispatch skills install: permission denied'))
  assert.ok(view?.find({ type: 'Button', text: 'Install skills and run' }))

  await view?.press({ type: 'Button', text: 'Run without skills' })
  assert.deepEqual(runs, [{ dir: DIR, repoId: REPO.id, id: 'DE-01', agent: 'claude' }])
  assert.ok(shows('Launched with the rules-only brief: the Dispatch skills were not installed globally for claude.'))
})

test('pre-run check: if skills are still missing or become outdated after install, does not launch with skills: true', async () => {
  let stage: 'missing' | 'still-missing' | 'outdated' = 'missing'
  const { runs } = await open(READY, undefined, undefined, {
    skills: ({ agent }) => (stage === 'outdated' ? OUTDATED_GLOBAL(agent) : MISSING_NONE),
    setupSkills: () => {
      stage = stage === 'missing' ? 'still-missing' : 'outdated'
      return { ok: true, message: 'Installed skills for claude globally: 1 installed.', warnings: [] }
    }
  })
  await view?.press({ text: 'Run with Claude' })
  await view?.press({ type: 'Button', text: 'Install skills and run' })
  assert.deepEqual(runs, [], 'refuses to launch skills brief while still missing')
  assert.ok(shows('Dispatch skills are still missing globally for claude after installation.'))

  // Retry: now missing skill is installed, leaving outdated skills -> transitions to Update prompt.
  await view?.press({ type: 'Button', text: 'Install skills and run' })
  assert.deepEqual(runs, [], 'pauses to offer updating the outdated skills')
  assert.ok(shows('Dispatch skills for claude are outdated'))
  assert.ok(view?.find({ type: 'Button', text: 'Update skills and run' }))
})

test('pre-run check: Cancel dismisses the prompt, and switching the picked agent clears it', async () => {
  const { runs } = await open(READY, undefined, undefined, {
    skills: ({ agent }) => (agent === 'codex' ? MISSING_BOARD_ONLY('codex') : { status: 'present', runner: agent, dispatchVersion: '0.1.0' }),
    setupReport: () => recordedReport({ dir: DIR, skills: recordedSkills('list_claude_global') })
  })
  // Claude is present: no inline hint in RunForm; switching to codex shows the board-only hint.
  assert.ok(!shows('in the board only; worktrees won’t see them'))
  await view?.select({ label: 'Agent' }, 'codex')
  assert.ok(shows('The Dispatch skills for codex are in the board only; worktrees won’t see them.'))

  await view?.press({ text: 'Run with Codex' })
  assert.ok(shows('Dispatch skills for codex are in the board only'))
  await view?.press({ type: 'Button', text: 'Cancel' })
  assert.ok(!view?.find({ type: 'Button', text: 'Install skills and run' }))
  assert.deepEqual(runs, [])

  // Open prompt for codex, then switch back to claude: prompt clears and claude launches immediately with skills: true.
  await view?.press({ text: 'Run with Codex' })
  assert.ok(view?.find({ type: 'Button', text: 'Install skills and run' }))
  await view?.select({ label: 'Agent' }, 'claude')
  assert.ok(!view?.find({ type: 'Button', text: 'Install skills and run' }))
  await view?.press({ text: 'Run with Claude' })
  assert.deepEqual(runs, [{ dir: DIR, repoId: REPO.id, id: 'DE-01', agent: 'claude', skills: true }])
})

test('pre-run check: outdated skills offer Update skills and run, or Run anyway with an outdated warning', async () => {
  let updated = false
  const { runs, skillActions } = await open(READY, undefined, undefined, {
    skills: ({ agent }) => (updated ? { status: 'present', runner: agent, dispatchVersion: '0.1.0' } : OUTDATED_GLOBAL(agent)),
    setupReport: () => recordedReport({ dir: DIR, skills: recordedSkills(updated ? 'list_global' : 'list_outdated_global') }),
    setupSkills: () => {
      updated = true
      return { ok: true, message: 'Updated skills for claude globally and in /work/board: 3 updated, 3 unchanged.', warnings: [] }
    }
  })
  assert.ok(shows('Global Dispatch skills for claude are older than dispatch 0.1.0 (installed by 0.0.9).'))
  await view?.press({ text: 'Run with Claude' })
  assert.deepEqual(runs, [])
  assert.ok(shows('Dispatch skills for claude are outdated'))
  assert.ok(shows('The global dispatch-board, dispatch-plan and dispatch-work for claude are older than dispatch 0.1.0 (installed by 0.0.9).'))
  assert.ok(view?.find({ type: 'Button', text: 'Update skills and run' }))
  assert.ok(view?.find({ type: 'Button', text: 'Run anyway' }))

  await view?.press({ type: 'Button', text: 'Update skills and run' })
  assert.deepEqual(skillActions, [{ dir: DIR, action: 'update', runners: ['claude'] }])
  assert.deepEqual(runs, [{ dir: DIR, repoId: REPO.id, id: 'DE-01', agent: 'claude', skills: true }])
  assert.equal(view?.find({ type: 'Callout', label: 'claude is working on DE-01' })?.props.tone, 'success')
})

test('pre-run check: Run anyway on outdated skills launches with skills: true and shows the outdated warning', async () => {
  const { runs, skillActions } = await open(READY, undefined, undefined, {
    skills: ({ agent }) => OUTDATED_GLOBAL(agent),
    setupReport: () => recordedReport({ dir: DIR, skills: recordedSkills('list_outdated_global') })
  })
  await view?.press({ text: 'Run with Claude' })
  await view?.press({ type: 'Button', text: 'Run anyway' })
  assert.deepEqual(skillActions, [])
  assert.deepEqual(runs, [{ dir: DIR, repoId: REPO.id, id: 'DE-01', agent: 'claude', skills: true }])
  assert.equal(view?.find({ type: 'Callout', label: 'claude is working on DE-01' })?.props.tone, 'warning')
  assert.ok(shows('Launched with outdated Dispatch skills for claude (installed by 0.0.9; dispatch is 0.1.0).'))
})

test('pre-run check: a harness Dispatch manages skills for outside setup.skills (opencode) shows the CLI command and Run without skills', async () => {
  const withOpencode: HarnessList = {
    ...recordedHarnessList('installed'),
    harnesses: [
      ...recordedHarnessList('installed').harnesses,
      { id: 'opencode', name: 'OpenCode', default: false }
    ]
  }
  const { runs, skillsChecks, skillActions } = await open(READY, undefined, undefined, {
    harnesses: () => withOpencode,
    persisted: { runAgents: { [DIR]: 'opencode' } },
    skills: ({ agent }) => ({ ...MISSING_NONE, runner: agent, canInstall: false }),
    setupReport: () => recordedReport({ dir: DIR, skills: recordedSkills('list_none') })
  })
  assert.ok(shows('show the install command'))
  await view?.press({ text: 'Run with OpenCode' })
  assert.deepEqual(skillsChecks, [{ dir: DIR, agent: 'opencode' }])
  assert.deepEqual(runs, [])
  assert.ok(shows('dispatch skills install --global --runner opencode'))
  assert.equal(view?.find({ type: 'Button', text: 'Install skills and run' }), null, 'no broken install button when setup.skills cannot install for it')
  await view?.press({ type: 'Button', text: 'Run without skills' })
  assert.deepEqual(skillActions, [])
  assert.deepEqual(runs, [{ dir: DIR, repoId: REPO.id, id: 'DE-01', agent: 'opencode' }])
  assert.ok(shows('Launched with the rules-only brief: the Dispatch skills were not installed globally for opencode.'))
})

test('pre-run check: unsupported dispatch or check error launches with the rules-only brief and a warning', async () => {
  const unsupported = await open(READY, undefined, undefined, {
    skills: ({ agent }) => ({ status: 'unsupported', runner: agent, detail: 'This dispatch build has no skills command.' }),
    setupReport: () => recordedReport({ dir: DIR, skills: recordedSkills('old') })
  })
  await view?.press({ text: 'Run with Claude' })
  assert.deepEqual(unsupported.runs, [{ dir: DIR, repoId: REPO.id, id: 'DE-01', agent: 'claude' }])
  assert.equal(view?.find({ type: 'Callout', label: 'claude is working on DE-01' })?.props.tone, 'warning')
  assert.ok(shows('Launched with the rules-only brief: This dispatch build has no skills command.'))
  await view?.unmount()

  const errored = await open(READY, undefined, undefined, {
    skills: () => {
      throw new Error('skills check timed out')
    }
  })
  await view?.press({ text: 'Run with Claude' })
  assert.deepEqual(errored.runs, [{ dir: DIR, repoId: REPO.id, id: 'DE-01', agent: 'claude' }])
  assert.equal(view?.find({ type: 'Callout', label: 'claude is working on DE-01' })?.props.tone, 'warning')
  assert.ok(shows('Launched with the rules-only brief: could not check Dispatch skills (skills check timed out).'))
})

test('pre-run check: a thrown setup.skills error clears stale warnings, stays on the prompt and still allows Run anyway', async () => {
  let attempt = 0
  const { runs } = await open(READY, undefined, undefined, {
    skills: ({ agent }) => OUTDATED_GLOBAL(agent),
    setupSkills: () => {
      attempt++
      if (attempt === 1) return { ok: false, message: 'update refused', warnings: ['kept old edited copy'] }
      throw new Error('worker gone')
    }
  })
  await view?.press({ text: 'Run with Claude' })
  await view?.press({ type: 'Button', text: 'Update skills and run' })
  assert.ok(shows('update refused'))
  assert.ok(shows('kept old edited copy'))

  await view?.press({ type: 'Button', text: 'Update skills and run' })
  assert.ok(shows('Could not update skills: worker gone'))
  assert.ok(!shows('kept old edited copy'), 'stale warning from the earlier attempt is cleared')
  assert.deepEqual(runs, [])

  await view?.press({ type: 'Button', text: 'Run anyway' })
  assert.deepEqual(runs, [{ dir: DIR, repoId: REPO.id, id: 'DE-01', agent: 'claude', skills: true }])
})

// ------------------------------------------------------------------------------- AG-16 review callback

const REVIEWER = 'term_a85a89a3-88d0-46bb-9f86-9343e67df4b1'

test('a task with a review callback shows it under Run before launch; one set since is read again on Run (AG-16)', async () => {
  let callbacks: Record<string, ReviewCallback> = { 'DE-01': { to: REVIEWER, label: 'claude in claude-MV-10' } }
  const { runs, callbackLists } = await open(READY, undefined, undefined, { callbacks: () => callbacks })
  assert.ok(
    await until(() => shows(`Review callback: when DE-01 is finished, Claude sends \\"DE-01 ready for review\\" to claude in claude-MV-10 (${REVIEWER}) and waits for its reply.`)),
    'shown before Run is pressed'
  )
  assert.deepEqual(callbackLists[0], { dir: DIR })
  const asked = callbackLists.length
  callbacks = { 'DE-01': { to: 'run:run_42', label: 'Orchestrator' } }
  await view?.press({ text: 'Run with Claude' })
  assert.equal(callbackLists.length, asked + 1, 'read again before launching')
  assert.deepEqual(runs, [{ dir: DIR, repoId: REPO.id, id: 'DE-01', agent: 'claude', skills: true }], 'task.run itself is unchanged: the worker reads the callback for the brief')
  assert.ok(await until(() => shows('to Orchestrator (run:run_42) and waits for its reply.')))
  assert.deepEqual(view?.errors, [])
})

test('with no review callback the Run form says nothing about one (AG-16)', async () => {
  const { callbackLists } = await open(READY, undefined, undefined, { callbacks: () => ({ 'DE-02': { to: REVIEWER, label: 'Elsewhere' } }) })
  assert.ok(await until(() => callbackLists.length > 0))
  await view?.settled()
  // The inspector's own Review callback row (BP-06) says User; the Run form says nothing.
  assert.ok(!shows('Review callback: when') && !shows('Elsewhere'))
})

test("setting and clearing the callback in the inspector's Review callback row updates the Run form (BP-06)", async () => {
  let callbacks: Record<string, ReviewCallback> = {}
  const reviewer: ReviewRecipient = { to: REVIEWER, agent: 'claude', worktree: 'claude-MV-10', title: 'Graph', label: 'claude in claude-MV-10' }
  const { callbackLists } = await open(READY, undefined, undefined, {
    callbacks: () => callbacks,
    changeCallback: (id, callback) => {
      callbacks = { ...callbacks }
      if (callback) callbacks[id] = callback
      else delete callbacks[id]
    },
    recipients: [reviewer]
  })
  assert.ok(await until(() => callbackLists.length > 0 && view?.find({ type: 'Button', text: 'Edit' }) !== null))
  assert.ok(!shows('Review callback: when'), 'none yet')

  const picker = () => view?.find({ type: 'Select', label: 'Review callback' }) ?? null
  await view?.press({ type: 'Button', text: 'Edit' })
  assert.ok(await until(() => (picker()?.props.options as unknown[] | undefined)?.length === 2))
  await view?.select(picker()!, REVIEWER)
  let asked = callbackLists.length
  await view?.press({ type: 'Button', text: 'Save' })
  assert.ok(await until(() => callbackLists.length > asked), 'the Run form reads the callbacks again')
  assert.ok(
    await until(() => shows(`Review callback: when DE-01 is finished, Claude sends \\"DE-01 ready for review\\" to claude in claude-MV-10 (${REVIEWER}) and waits for its reply.`)),
    'the Run form shows the callback just set'
  )

  await view?.press({ type: 'Button', text: 'Edit' })
  assert.ok(await until(() => picker()?.props.value === REVIEWER))
  await view?.select(picker()!, 'user')
  asked = callbackLists.length
  await view?.press({ type: 'Button', text: 'Save' })
  assert.ok(await until(() => callbackLists.length > asked))
  assert.ok(await until(() => !shows('Review callback: when')), 'and drops it once cleared')
  assert.deepEqual(view?.errors, [])
})

test('Whole sequence also shows the callbacks of the tasks the sequence may reach (AG-16)', async () => {
  await open(CHAIN_HEAD, undefined, undefined, { callbacks: () => ({ 'DE-05': { to: 'run:run_42', label: 'Orchestrator' } }) })
  assert.ok(await until(() => Boolean(view?.find({ label: 'Whole sequence' }))))
  assert.ok(!shows('Later in the sequence'), 'not while only DE-03 runs')
  await view?.toggle({ label: 'Whole sequence' })
  assert.ok(await until(() => shows('Later in the sequence, if it reaches them: DE-05 → Orchestrator (run:run_42).')), tree().slice(0, 2000))
})
