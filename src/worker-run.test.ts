// DO-07: "Run with agent" through the worker (`task.run`), with the stub dispatch and the stub orca
// replaying output recorded from Dispatch master and Orca 1.4.256 (src/fixtures-run.ts). Since AG-12
// the agent starts in the worktree's first tab (`worktree create --agent`) and gets its brief from
// `terminal send` after `dispatch start`. Since AG-13 the brief waits for the agent to be ready
// (`terminal wait --for tui-idle`, `terminal show`, `terminal read --screen`, answered from
// src/fixtures-brief.ts). Each test
// checks the exact commands run, in order, and for failures what was rolled back. The worktree the
// stub orca "creates" is a real directory, so the clean check before removing it runs real git.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import * as main from './worker.ts'
import { HARNESS_ORCA } from './fixtures-harnesses.ts'
import { RUN_DISPATCH, RUN_ORCA, WORKSPACE_HELP } from './fixtures-run.ts'
import { BRIEF_ORCA } from './fixtures-brief.ts'
import { SKILLS } from './fixtures-skills.ts'
import type { RecordedRun } from './fixtures-actions.ts'
import type { RunAnswer, RunnerSkillsCheck, RunRequest, SendBriefAnswer } from './protocol.ts'
import { runProcess } from './run.ts'
import { answerWith, orcaAnswerWith, orcaTerminalShowAnswer, repoRow, sandbox, writeBoard } from './test-stubs.ts'

const REPO_ID = '2095c085-d1ae-479e-b9f7-d66d2d4c40bf'
/** The agent's terminal: the first tab of the recorded `worktree create --agent`. */
const TERMINAL = 'term_2f56262d-b95b-4973-b10e-299e564090d8'
/** The calls that check the agent is ready before its brief (AG-13). */
const readiness = (handle: string) => [
  `terminal wait --terminal ${handle} --for tui-idle --timeout-ms 29500 --json`,
  `terminal show --terminal ${handle} --json`,
  `terminal read --terminal ${handle} --screen --json`
]
const SLUG = 'PabloMoralesEscandon/dispatch-orca'
const ISSUE_URL = 'https://github.com/PabloMoralesEscandon/dispatch-orca/issues/7'

/** A recorded run with its /work paths moved under `root` (and, optionally, other words swapped). */
function localize(run: RecordedRun, root: string, swap: [string, string][] = []): RecordedRun {
  const fix = (s: string) => swap.reduce((t, [a, b]) => t.split(a).join(b), s.replace(/\/work(?=[/"\\\s]|$)/g, root))
  return { ...run, stdout: fix(run.stdout), stderr: fix(run.stderr) }
}

type Options = { slug?: string | null; task?: string; dirty?: boolean; dispatchPath?: string; orcaPath?: string }

/**
 * A board at <root>/board for the repo <root>/board/repo, a worktree directory where Orca's recorded
 * answer puts it, the happy path's answers loaded, and the worker mounted.
 */
async function setup(o: Options = {}) {
  const box = await sandbox()
  const root = box.root
  const task = o.task ?? 'DE-01'
  const dir = await box.dir('board')
  const repo = await box.dir('board', 'repo')
  const wtPath = await box.dir('workspaces', 'repo', `claude-${task}`)
  const git = await runProcess('git', ['init', '-q'], { cwd: wtPath, timeoutMs: 15_000 })
  assert.equal(git.kind === 'exit' && git.code, 0, 'git init the stand-in worktree')
  if (o.dirty) await writeFile(path.join(wtPath, 'notes.txt'), 'work in progress\n')
  const swap: [string, string][] = task === 'DE-01' ? [] : [['claude-DE-01', `claude-${task}`]]
  const list = JSON.parse(localize(RUN_DISPATCH.list_all, root).stdout)
  const status = JSON.parse(localize(RUN_DISPATCH.status, root).stdout)
  await writeBoard(dir, repo, { list, status })
  await answerWith(dir, 'show', localize(RUN_DISPATCH.show_ready, root))
  await answerWith(dir, 'workspace_--help', WORKSPACE_HELP.master)
  await answerWith(dir, 'workspace_adopt', localize(RUN_DISPATCH.adopt, root))
  await answerWith(dir, 'start', localize(RUN_DISPATCH.start, root))
  await answerWith(dir, 'unassign', localize(RUN_DISPATCH.unassign, root))
  await answerWith(dir, 'workspace_remove', localize(RUN_DISPATCH.remove, root))
  await box.orcaAnswers({ repos: [repoRow(REPO_ID, repo, o.slug === undefined ? SLUG : o.slug)] })
  await orcaAnswerWith(box, 'agent_installed', localize(HARNESS_ORCA.installed, root))
  await orcaAnswerWith(box, 'worktree_create', localize(RUN_ORCA.worktree_create_agent, root, swap))
  await orcaAnswerWith(box, 'reference_add', localize(RUN_ORCA.reference_add, root, swap))
  await orcaAnswerWith(box, 'terminal_send', localize(RUN_ORCA.terminal_send_brief, root, swap))
  await orcaAnswerWith(box, 'worktree_rm', localize(RUN_ORCA.worktree_rm, root, swap))
  await orcaAnswerWith(box, 'terminal_close', localize(RUN_ORCA.terminal_close_first_tab, root, swap))
  await orcaAnswerWith(box, 'terminal_show', localize(RUN_ORCA.terminal_show_closed, root, swap))
  // The agent is ready for its brief: tui-idle, a live terminal that last wrote long ago, and a drawn screen (AG-13).
  await orcaAnswerWith(box, 'terminal_wait', BRIEF_ORCA.wait_tui_idle)
  await orcaTerminalShowAnswer(box, TERMINAL, localize(RUN_ORCA.terminal_show_live, root, swap))
  await orcaAnswerWith(box, 'terminal_read', BRIEF_ORCA.screen_ready)
  const worker = await mountWorker(main, {
    host: mockHost({ settings: { boards: '', dispatchPath: o.dispatchPath ?? box.dispatch, orcaPath: o.orcaPath ?? box.orca } })
  })
  const wtId = `${REPO_ID}::${wtPath}`
  return { box, root, dir, repo, wtPath, wtId, worker, task }
}
type Setup = Awaited<ReturnType<typeof setup>>

/** Runs `task.run`; answers it with the dispatch argv (cwd checked, then dropped) and the orca argv, in order. */
async function run(t: Setup, req: Partial<RunRequest> = {}) {
  const answer = (await t.worker.request('task.run', { dir: t.dir, repoId: REPO_ID, id: t.task, agent: 'claude', ...req })) as RunAnswer
  const dispatch = (await t.box.dispatchCalls()).map((c) => {
    assert.ok(c.startsWith(`${t.dir} | `), `dispatch runs in the board directory: ${c}`)
    return c.slice(t.dir.length + 3)
  })
  const orca = await t.box.orcaCalls()
  const steps = t.worker.posts.filter((p) => p.event === 'run.progress').map((p) => (p.payload as { step: string }).step)
  const storage = t.worker.host.data().storage
  await t.worker.deactivate()
  return { answer, dispatch, orca, steps, storage }
}

function failed(answer: RunAnswer) {
  assert.equal(answer.ok, false, JSON.stringify(answer).slice(0, 400))
  if (answer.ok) throw new Error('ok')
  return answer
}

const sendOf = (orca: string[]) => orca.find((c) => c.startsWith('terminal send ')) ?? ''

test('run: worktree with the issue and the agent as its first tab, adopt, start, then the brief; the run is kept', async () => {
  const t = await setup()
  const { answer, dispatch, orca, steps, storage } = await run(t)
  assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 400))
  if (!answer.ok) return
  assert.deepEqual(orca.slice(0, 4), [
    'repo list --json',
    `agent installed --worktree id:${REPO_ID}::${t.repo} --json`,
    `worktree create --repo id:${REPO_ID} --name claude-DE-01 --no-parent --issue 7 --agent claude --surface terminal --json`,
    `reference add ${ISSUE_URL} --worktree id:${t.wtId} --json`
  ])
  assert.deepEqual(orca.slice(4, 7), readiness(TERMINAL), 'the agent is checked ready before the brief')
  assert.ok(orca[7].startsWith(`terminal send --terminal ${TERMINAL} --text You are claude`), orca[7].slice(0, 200))
  assert.ok(orca[7].endsWith(' --enter --wait-submit 25 --json'), orca[7].slice(-80))
  assert.equal(orca.length, 8, 'nothing else ran in Orca: no agent launch, no second tab, no second send')
  assert.deepEqual(dispatch, [
    'show DE-01 --json',
    'workspace --help',
    `workspace adopt DE-01 --actor claude --path ${t.wtPath} --external orca:${t.wtId} --json`,
    'start DE-01 --actor claude --json',
    'list all --json',
    'status --json'
  ])
  // The brief: the task, its issue, where to work, and Dispatch's protocol.
  const brief = sendOf(orca)
  for (const part of [
    'Task DE-01: Say hello',
    `GitHub issue: PabloMoralesEscandon/dispatch-orca#7 (${ISSUE_URL})`,
    'Add hello.txt with one line: hello.',
    `Worktree: ${t.wtPath}, branch claude-DE-01`,
    `cd ${t.dir} && ${t.box.dispatch} <command>`,
    'Do not push',
    'dispatch commit add DE-01 <sha> --actor claude',
    'dispatch finish DE-01 --actor claude',
    'Never read or edit dispatch.json',
    'Leave any task you create proposed'
  ])
    assert.ok(brief.includes(part), `the brief has: ${part}`)
  assert.ok(!brief.includes('Dispatch skills:'), 'rules-only brief when skills is omitted')
  assert.ok(!brief.includes('AGENTS.md') && !brief.includes('CLAUDE.md'), 'a skills-only board has neither file, and the brief names none (AG-14)')
  const r = answer.run
  assert.deepEqual(
    [r.taskId, r.agent, r.terminal, r.worktree.path, r.worktree.branch, r.workspace, r.externalId, r.tasks, r.issueUrl, r.prompt],
    [
      'DE-01',
      'claude',
      TERMINAL,
      t.wtPath,
      'claude-DE-01',
      'DE-01',
      `orca:${t.wtId}`,
      ['DE-01'],
      ISSUE_URL,
      { delivery: 'supported', outcome: 'turn_started', confirmed: true, readiness: 'ready', resent: false }
    ]
  )
  assert.ok(answer.board, 'the board is read again')
  // The brief is the last step, after Dispatch has started the task as the agent.
  assert.deepEqual(steps, ['check', 'worktree', 'reference', 'adopt', 'start', 'brief'])
  const runs = storage.runs as Record<string, { terminal: string; brief?: string }>
  assert.equal(runs[`${t.dir}\nDE-01`]?.terminal, TERMINAL, 'the terminal is kept with the task for DO-08')
  assert.equal(runs[`${t.dir}\nDE-01`]?.brief, brief.slice(`terminal send --terminal ${TERMINAL} --text `.length, -' --enter --wait-submit 25 --json'.length), 'and the brief, for Send brief again')
  assert.ok(!('brief' in answer.run), 'the brief is not sent to the panel')
})

test('run: an issue in another repo goes in as --reference, with no follow-up', async () => {
  const t = await setup({ slug: 'acme/widgets' })
  const { answer, orca } = await run(t)
  assert.equal(answer.ok, true)
  assert.equal(orca[2], `worktree create --repo id:${REPO_ID} --name claude-DE-01 --no-parent --reference ${ISSUE_URL} --agent claude --surface terminal --json`)
  assert.ok(!orca.some((c) => c.startsWith('reference add')))
})

test('run: --sequence adopts the chain and the brief walks it', async () => {
  const t = await setup({ task: 'DE-03' })
  await answerWith(t.dir, 'show', localize(RUN_DISPATCH.show_ready, t.root, [['"DE-01"', '"DE-03"']]))
  await answerWith(t.dir, 'workspace_adopt', localize(RUN_DISPATCH.adopt_sequence, t.root))
  await answerWith(t.dir, 'start', localize(RUN_DISPATCH.start_sequence, t.root))
  const { answer, dispatch, orca } = await run(t, { sequence: true })
  assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 300))
  if (!answer.ok) return
  assert.equal(dispatch[2], `workspace adopt DE-03 --actor claude --path ${t.wtPath} --sequence --external orca:${t.wtId} --json`)
  assert.equal(dispatch[4], 'list all --json', 'the chain is read for its titles before the brief')
  assert.deepEqual([answer.run.tasks, answer.run.reviewGate], [['DE-03', 'DE-04', 'DE-05'], 'DE-05'])
  const brief = sendOf(orca)
  for (const part of ['DE-03 → DE-04 → DE-05; DE-05 needs review', '- DE-04: Seq B', '- DE-05: Seq C', 'dispatch start <id> --actor claude'])
    assert.ok(brief.includes(part), `the brief has: ${part}`)
})

test('run: with skills installed, the brief points to dispatch-work and dispatch-plan and drops the protocol they cover', async () => {
  const t = await setup()
  const { answer, orca } = await run(t, { skills: true })
  assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 400))
  const brief = sendOf(orca)
  for (const part of [
    'Task DE-01: Say hello',
    `GitHub issue: PabloMoralesEscandon/dispatch-orca#7 (${ISSUE_URL})`,
    `Worktree: ${t.wtPath}, branch claude-DE-01. Make every change here. Do not push, and do not open a pull request.`,
    `cd ${t.dir} && ${t.box.dispatch} <command>`,
    'This worktree is already adopted, and DE-01 is already started and assigned to you (actor "claude").',
    'Use the dispatch-work skill for this task.',
    'Use the dispatch-plan skill before planning or creating tasks.',
    'Change workflow state only with dispatch commands.',
    'Never read or edit dispatch.json',
    'Pass --actor claude',
    "The dispatch-work and dispatch-plan skills hold Dispatch's full rules: follow them."
  ])
    assert.ok(brief.includes(part), `the brief has: ${part}`)
  for (const dropped of ['Protocol:', 'dispatch commit add', 'dispatch finish', 'AGENTS.md', 'CLAUDE.md'])
    assert.ok(!brief.includes(dropped), `the brief drops: ${dropped}`)
})

test("run: a board with its own AGENTS.md and CLAUDE.md gets both named in the brief, and nothing else changes (AG-14)", async () => {
  const t = await setup()
  await writeFile(path.join(t.dir, 'AGENTS.md'), '# Board notes\n')
  await writeFile(path.join(t.dir, 'CLAUDE.md'), '# Board notes\n')
  const { answer, dispatch, orca } = await run(t, { skills: true })
  assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 400))
  const brief = sendOf(orca)
  assert.ok(
    brief.includes(`The board's own notes for agents are in ${t.dir}/AGENTS.md and ${t.dir}/CLAUDE.md. Read them before planning or creating tasks or groups.`),
    brief.slice(-400)
  )
  assert.ok(brief.includes("The dispatch-work and dispatch-plan skills hold Dispatch's full rules"))
  // Reading the board's files changes no task state: the same dispatch calls as any run.
  assert.deepEqual(dispatch, [
    'show DE-01 --json',
    'workspace --help',
    `workspace adopt DE-01 --actor claude --path ${t.wtPath} --external orca:${t.wtId} --json`,
    'start DE-01 --actor claude --json',
    'list all --json',
    'status --json'
  ])
})

test('run: --sequence with skills keeps the chain and review gate and points to dispatch-work', async () => {
  const t = await setup({ task: 'DE-03' })
  await answerWith(t.dir, 'show', localize(RUN_DISPATCH.show_ready, t.root, [['"DE-01"', '"DE-03"']]))
  await answerWith(t.dir, 'workspace_adopt', localize(RUN_DISPATCH.adopt_sequence, t.root))
  await answerWith(t.dir, 'start', localize(RUN_DISPATCH.start_sequence, t.root))
  const { answer, orca } = await run(t, { sequence: true, skills: true })
  assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 300))
  const brief = sendOf(orca)
  for (const part of [
    'Sequence: this worktree covers DE-03 → DE-04 → DE-05; DE-05 needs review.',
    '- DE-04: Seq B',
    '- DE-05: Seq C',
    'Use the dispatch-work skill to work through this sequence.',
    'Use the dispatch-plan skill before planning or creating tasks.',
    'Do not push, and do not open a pull request.',
    'Never read or edit dispatch.json',
    "The dispatch-work and dispatch-plan skills hold Dispatch's full rules"
  ])
    assert.ok(brief.includes(part), `the brief has: ${part}`)
  for (const dropped of ['After finishing a task, start the next one:', 'dispatch start <id>', 'Protocol'])
    assert.ok(!brief.includes(dropped), `the brief drops: ${dropped}`)
})

test('check: a task that is not ready is refused before anything is created', async () => {
  const t = await setup()
  await answerWith(t.dir, 'show', localize(RUN_DISPATCH.show_doing, t.root))
  const { answer, dispatch, orca } = await run(t)
  const f = failed(answer)
  assert.deepEqual([f.error.step, f.error.code, f.rollback], ['check', 'invalid_state', []])
  assert.match(f.error.message, /DE-01 is doing, assigned to claude.*Only a ready, unassigned task/)
  assert.deepEqual(dispatch, ['show DE-01 --json'])
  assert.deepEqual(orca, [])
  assert.equal(f.board, null, 'nothing changed: no board read')
})

test('check: a dispatch without workspace adopt is refused before anything is created', async () => {
  const t = await setup()
  await answerWith(t.dir, 'workspace_--help', WORKSPACE_HELP.old)
  const { answer, dispatch, orca } = await run(t)
  const f = failed(answer)
  assert.deepEqual([f.error.step, f.error.code], ['check', 'adopt_unsupported'])
  assert.match(f.error.message, /no "workspace adopt".*Nothing was changed/)
  assert.deepEqual(dispatch, ['show DE-01 --json', 'workspace --help'])
  assert.deepEqual(orca, [])
})

test('check: a missing dispatch or orca binary is explained, and nothing runs after it', async () => {
  const noDispatch = await setup({ dispatchPath: '/nonexistent/dispatch' })
  const a = await run(noDispatch)
  assert.deepEqual([failed(a.answer).error.step, failed(a.answer).error.code], ['check', 'not_installed'])
  assert.match(failed(a.answer).error.message, /Could not find the dispatch binary \(\/nonexistent\/dispatch\)/)
  assert.deepEqual(a.orca, [])

  const noOrca = await setup({ orcaPath: '/nonexistent/orca' })
  const b = await run(noOrca)
  assert.deepEqual([failed(b.answer).error.step, failed(b.answer).error.code], ['check', 'orca_not_found'])
  assert.match(failed(b.answer).error.message, /Could not run the orca CLI \(\/nonexistent\/orca\)\. Set its path in Settings\./)
  assert.deepEqual(b.dispatch, ['show DE-01 --json', 'workspace --help'], 'no Dispatch change')
})

test('check: an agent id that could read as an option, an unknown repo or a board of another repo is refused', async () => {
  const agent = await run(await setup(), { agent: '--agent' })
  assert.deepEqual([failed(agent.answer).error.code, agent.dispatch, agent.orca], ['invalid_action', [], []])

  const repo = await run(await setup(), { repoId: 'ffffffff-0000-0000-0000-000000000000' })
  assert.deepEqual([failed(repo.answer).error.code, repo.orca], ['unknown_repo', ['repo list --json']])

  const t = await setup()
  await t.box.orcaAnswers({ repos: [repoRow(REPO_ID, await t.box.dir('elsewhere'), SLUG)] })
  const other = await run(t)
  assert.deepEqual([failed(other.answer).error.code, other.orca], ['board_mismatch', ['repo list --json']])
})

test('check: an agent Orca does not list for the repo is refused before anything is created (AG-09)', async () => {
  const t = await setup()
  const { answer, dispatch, orca } = await run(t, { agent: 'gemini' })
  const f = failed(answer)
  assert.deepEqual([f.error.step, f.error.code, f.rollback], ['check', 'unknown_agent', []])
  assert.equal(f.error.message, 'gemini is not an agent Orca can launch here. Pick one of claude, claude-agent-teams, codex, antigravity, cursor.')
  assert.deepEqual(orca, ['repo list --json', `agent installed --worktree id:${REPO_ID}::${t.repo} --json`])
  assert.deepEqual(dispatch, ['show DE-01 --json', 'workspace --help'])
  assert.equal(f.board, null)
})

test('run: any installed harness is accepted; its id names the worktree and is the actor (AG-09)', async () => {
  const t = await setup()
  const { answer, dispatch, orca } = await run(t, { agent: 'antigravity' })
  assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 400))
  assert.equal(orca[2], `worktree create --repo id:${REPO_ID} --name antigravity-DE-01 --no-parent --issue 7 --agent antigravity --surface terminal --json`)
  assert.equal(dispatch[2], `workspace adopt DE-01 --actor antigravity --path ${t.wtPath} --external orca:${t.wtId} --json`)
  assert.equal(dispatch[3], 'start DE-01 --actor antigravity --json')
  assert.ok(sendOf(orca).includes('You are antigravity'))
})

test('run: recorded Orca 1.4.278 antigravity launch confirms turn_started, preserves prefixed branch and uses rules-only brief (AG-11)', async () => {
  const t = await setup()
  const agWtPath = await t.box.dir('workspaces', 'repo', 'antigravity-DE-01')
  const agWtId = `${REPO_ID}::${agWtPath}`
  const agTerm = 'term_7523f9ad-13e0-4cf7-9966-080b9a63e86a'
  await answerWith(t.dir, 'workspace_adopt', localize(RUN_DISPATCH.adopt, t.root, [['claude-DE-01', 'antigravity-DE-01'], ['"claude"', '"antigravity"']]))
  await answerWith(t.dir, 'start', localize(RUN_DISPATCH.start, t.root, [['claude-DE-01', 'antigravity-DE-01'], ['"claude"', '"antigravity"']]))
  await orcaAnswerWith(t.box, 'worktree_create', localize(RUN_ORCA.worktree_create_antigravity, t.root))
  await orcaAnswerWith(t.box, 'reference_add', localize(RUN_ORCA.reference_add, t.root, [['claude-DE-01', 'antigravity-DE-01']]))
  await orcaAnswerWith(t.box, 'terminal_send', localize(RUN_ORCA.terminal_send_antigravity, t.root))
  await orcaTerminalShowAnswer(t.box, agTerm, localize(RUN_ORCA.terminal_show_antigravity, t.root))

  const { answer, dispatch, orca, steps, storage } = await run(t, { agent: 'antigravity' })
  assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 400))
  if (!answer.ok) return
  assert.equal(orca.length, 8, 'only repo list, agent installed, worktree create, reference add, the readiness check and terminal send ran')
  assert.deepEqual(orca.slice(4, 7), readiness(agTerm))
  assert.deepEqual(orca.slice(0, 4), [
    'repo list --json',
    `agent installed --worktree id:${REPO_ID}::${t.repo} --json`,
    `worktree create --repo id:${REPO_ID} --name antigravity-DE-01 --no-parent --issue 7 --agent antigravity --surface terminal --json`,
    `reference add ${ISSUE_URL} --worktree id:${agWtId} --json`
  ])
  const brief = sendOf(orca)
  assert.ok(brief.startsWith(`terminal send --terminal ${agTerm} --text You are antigravity`), brief.slice(0, 200))
  assert.ok(brief.endsWith(' --enter --wait-submit 25 --json'), brief.slice(-80))
  for (const part of [
    `Worktree: ${agWtPath}, branch PabloMoralesEscandon/antigravity-DE-01`,
    'Commit on branch PabloMoralesEscandon/antigravity-DE-01. Do not push, and do not open a pull request.',
    'dispatch commit add DE-01 <sha> --actor antigravity',
    'dispatch finish DE-01 --actor antigravity',
    'Pass --actor antigravity on every dispatch command that changes something.'
  ])
    assert.ok(brief.includes(part), `antigravity brief has: ${part}`)
  assert.ok(!brief.includes('Dispatch skills:'), 'rules-only brief when Dispatch does not manage skills for antigravity')
  assert.deepEqual(dispatch, [
    'show DE-01 --json',
    'workspace --help',
    `workspace adopt DE-01 --actor antigravity --path ${agWtPath} --external orca:${agWtId} --json`,
    'start DE-01 --actor antigravity --json',
    'list all --json',
    'status --json'
  ])
  assert.deepEqual(steps, ['check', 'worktree', 'reference', 'adopt', 'start', 'brief'])
  assert.deepEqual(
    [answer.run.agent, answer.run.terminal, answer.run.worktree, answer.run.prompt],
    [
      'antigravity',
      agTerm,
      { id: agWtId, path: agWtPath, branch: 'PabloMoralesEscandon/antigravity-DE-01', name: 'antigravity-DE-01' },
      { delivery: 'supported', outcome: 'turn_started', confirmed: true, readiness: 'ready', resent: false }
    ]
  )
  const runs = storage.runs as Record<string, { agent: string; terminal: string }>
  assert.deepEqual([runs[`${t.dir}\nDE-01`]?.agent, runs[`${t.dir}\nDE-01`]?.terminal], ['antigravity', agTerm])
})

test('run: rollback on a recorded antigravity start failure closes the terminal, unadopts and removes the clean worktree (AG-11)', async () => {
  const t = await setup()
  const agWtPath = await t.box.dir('workspaces', 'repo', 'antigravity-DE-01')
  const git = await runProcess('git', ['init', '-q'], { cwd: agWtPath, timeoutMs: 15_000 })
  assert.equal(git.kind === 'exit' && git.code, 0)
  const agWtId = `${REPO_ID}::${agWtPath}`
  const agTerm = 'term_7523f9ad-13e0-4cf7-9966-080b9a63e86a'
  await answerWith(t.dir, 'workspace_adopt', localize(RUN_DISPATCH.adopt, t.root, [['claude-DE-01', 'antigravity-DE-01'], ['"claude"', '"antigravity"']]))
  await answerWith(t.dir, 'start', localize(RUN_DISPATCH.start_owner_mismatch, t.root))
  await orcaAnswerWith(t.box, 'worktree_create', localize(RUN_ORCA.worktree_create_antigravity, t.root))
  await orcaAnswerWith(t.box, 'reference_add', localize(RUN_ORCA.reference_add, t.root, [['claude-DE-01', 'antigravity-DE-01']]))
  await orcaAnswerWith(t.box, 'terminal_close', localize(RUN_ORCA.terminal_close_antigravity, t.root))
  await orcaAnswerWith(t.box, 'worktree_rm', localize(RUN_ORCA.worktree_rm, t.root, [['claude-DE-01', 'antigravity-DE-01']]))

  const { answer, dispatch, orca } = await run(t, { agent: 'antigravity' })
  const f = failed(answer)
  assert.deepEqual([f.error.step, f.error.code], ['start', 'workspace_owner_mismatch'])
  assert.deepEqual(
    f.rollback.map((s) => [s.step, s.ok, s.command]),
    [
      ['close-terminal', true, `orca terminal close --terminal ${agTerm} --json`],
      ['unadopt', true, 'dispatch workspace remove DE-01 --json'],
      ['remove-worktree', true, `orca worktree rm --worktree id:${agWtId} --delete-branch --json`]
    ]
  )
  assert.deepEqual(orca, [
    'repo list --json',
    `agent installed --worktree id:${REPO_ID}::${t.repo} --json`,
    `worktree create --repo id:${REPO_ID} --name antigravity-DE-01 --no-parent --issue 7 --agent antigravity --surface terminal --json`,
    `reference add ${ISSUE_URL} --worktree id:${agWtId} --json`,
    `terminal close --terminal ${agTerm} --json`,
    `worktree rm --worktree id:${agWtId} --delete-branch --json`
  ])
  assert.deepEqual(dispatch, [
    'show DE-01 --json',
    'workspace --help',
    `workspace adopt DE-01 --actor antigravity --path ${agWtPath} --external orca:${agWtId} --json`,
    'start DE-01 --actor antigravity --json',
    'workspace remove DE-01 --json',
    'list all --json',
    'status --json'
  ])
})

test('run: rollback confirms a closed antigravity terminal via terminal show when terminal close answers tab_not_found (AG-11)', async () => {
  const t = await setup()
  const agWtPath = await t.box.dir('workspaces', 'repo', 'antigravity-DE-01')
  const git = await runProcess('git', ['init', '-q'], { cwd: agWtPath, timeoutMs: 15_000 })
  assert.equal(git.kind === 'exit' && git.code, 0)
  const agWtId = `${REPO_ID}::${agWtPath}`
  const agTerm = 'term_7523f9ad-13e0-4cf7-9966-080b9a63e86a'
  await answerWith(t.dir, 'workspace_adopt', localize(RUN_DISPATCH.adopt, t.root, [['claude-DE-01', 'antigravity-DE-01'], ['"claude"', '"antigravity"']]))
  await answerWith(t.dir, 'start', localize(RUN_DISPATCH.start_owner_mismatch, t.root))
  await orcaAnswerWith(t.box, 'worktree_create', localize(RUN_ORCA.worktree_create_antigravity, t.root))
  await orcaAnswerWith(t.box, 'reference_add', localize(RUN_ORCA.reference_add, t.root, [['claude-DE-01', 'antigravity-DE-01']]))
  await orcaAnswerWith(t.box, 'terminal_close', localize(RUN_ORCA.terminal_close_agent, t.root))
  await orcaAnswerWith(t.box, 'terminal_show', localize(RUN_ORCA.terminal_show_antigravity_closed, t.root))
  await orcaAnswerWith(t.box, 'worktree_rm', localize(RUN_ORCA.worktree_rm, t.root, [['claude-DE-01', 'antigravity-DE-01']]))

  const { answer, orca } = await run(t, { agent: 'antigravity' })
  const f = failed(answer)
  assert.deepEqual(
    f.rollback.map((s) => [s.step, s.ok]),
    [['close-terminal', true], ['unadopt', true], ['remove-worktree', true]]
  )
  assert.deepEqual(orca.slice(4), [
    `terminal close --terminal ${agTerm} --json`,
    `terminal show --terminal ${agTerm} --json`,
    `worktree rm --worktree id:${agWtId} --delete-branch --json`
  ])
})

test('run: the list the panel was offered is what a run accepts, until Refresh lists again (AG-09)', async () => {
  const t = await setup()
  await t.worker.request('agents.installed', { repoId: REPO_ID })
  await orcaAnswerWith(t.box, 'agent_installed', localize(HARNESS_ORCA.installed_some_off, t.root))
  const kept = (await t.worker.request('task.run', { dir: t.dir, repoId: REPO_ID, id: 'DE-01', agent: 'gemini' })) as RunAnswer
  assert.match(failed(kept).error.message, /antigravity, cursor\.$/, 'the cached list, not a new listing')
  await t.worker.request('agents.installed', { repoId: REPO_ID, force: true })
  const { answer, orca } = await run(t, { agent: 'antigravity' })
  assert.equal(failed(answer).error.code, 'unknown_agent')
  assert.match(failed(answer).error.message, /Pick one of claude, claude-agent-teams, codex\.$/)
  assert.equal(orca.filter((c) => c.startsWith('agent installed')).length, 2, 'the panel and the runs share one cached list')
})

test('run: an Orca that cannot list agents accepts claude and codex only (AG-09)', async () => {
  const t = await setup()
  await orcaAnswerWith(t.box, 'agent_installed', HARNESS_ORCA.missing_command)
  const refused = (await t.worker.request('task.run', { dir: t.dir, repoId: REPO_ID, id: 'DE-01', agent: 'antigravity' })) as RunAnswer
  assert.equal(failed(refused).error.message, 'antigravity is not an agent Orca can launch here. Pick one of claude, codex.')
  const { answer } = await run(t, { agent: 'codex' })
  assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 300))
})

test('worktree create fails: Orca\'s code is shown, and there is nothing to roll back', async () => {
  const t = await setup()
  await orcaAnswerWith(t.box, 'worktree_create', RUN_ORCA.worktree_create_bad_repo)
  const { answer, dispatch, orca } = await run(t)
  const f = failed(answer)
  assert.deepEqual([f.error.step, f.error.code, f.rollback], ['worktree', 'repo_not_found', []])
  assert.equal(f.error.message, 'Orca could not create the worktree with claude: repo_not_found')
  assert.equal(orca.length, 3)
  assert.deepEqual(dispatch, ['show DE-01 --json', 'workspace --help'])
})

test('worktree create refuses the agent: nothing was created, nothing to roll back', async () => {
  const t = await setup()
  await orcaAnswerWith(t.box, 'worktree_create', RUN_ORCA.worktree_create_unknown_agent)
  const { answer, dispatch, orca } = await run(t)
  const f = failed(answer)
  assert.deepEqual([f.error.step, f.error.code, f.rollback], ['worktree', 'invalid_argument', []])
  assert.match(f.error.message, /Unknown TUI agent/)
  assert.equal(orca.length, 3)
  assert.deepEqual(dispatch, ['show DE-01 --json', 'workspace --help'])
})

test('worktree create starts no agent terminal: the new worktree is removed before Dispatch is asked', async () => {
  const t = await setup()
  await orcaAnswerWith(t.box, 'worktree_create', localize(RUN_ORCA.worktree_create_reference, t.root))
  const { answer, dispatch, orca } = await run(t)
  const f = failed(answer)
  assert.deepEqual([f.error.step, f.error.code], ['worktree', 'bad_output'])
  assert.match(f.error.message, /did not start claude in a terminal \(launch outcome missing\)/)
  assert.deepEqual(f.rollback.map((s) => [s.step, s.ok]), [['remove-worktree', true]])
  assert.equal(orca.at(-1), `worktree rm --worktree id:${t.wtId} --delete-branch --json`)
  assert.deepEqual(dispatch.slice(0, 2), ['show DE-01 --json', 'workspace --help'])
  assert.ok(!dispatch.some((c) => c.startsWith('workspace adopt')))
})

test('reference add fails: the idle agent is closed and the clean new worktree removed', async () => {
  const t = await setup()
  await orcaAnswerWith(t.box, 'reference_add', RUN_ORCA.reference_add_bad_worktree)
  const { answer, dispatch, orca } = await run(t)
  const f = failed(answer)
  assert.deepEqual([f.error.step, f.error.code], ['reference', 'selector_not_found'])
  assert.deepEqual(f.rollback.map((s) => [s.step, s.ok, s.command]), [
    ['close-terminal', true, `orca terminal close --terminal ${TERMINAL} --json`],
    ['remove-worktree', true, `orca worktree rm --worktree id:${t.wtId} --delete-branch --json`]
  ])
  assert.ok(!orca.some((c) => c.startsWith('terminal send')), 'the agent never got a brief')
  assert.equal(orca.at(-1), `worktree rm --worktree id:${t.wtId} --delete-branch --json`)
  assert.ok(!dispatch.some((c) => c.startsWith('workspace adopt')), 'Dispatch was never asked')
})

test('adopt fails: Dispatch\'s refusal is shown and only the worktree is undone', async () => {
  const t = await setup()
  await answerWith(t.dir, 'workspace_adopt', localize(RUN_DISPATCH.adopt_not_a_worktree, t.root))
  const { answer, dispatch, orca } = await run(t)
  const f = failed(answer)
  assert.deepEqual([f.error.step, f.error.code, f.error.taskId], ['adopt', 'not_a_worktree', 'DE-01'])
  assert.deepEqual(f.rollback.map((s) => [s.step, s.ok]), [['close-terminal', true], ['remove-worktree', true]])
  assert.ok(!dispatch.some((c) => c.startsWith('unassign') || c.startsWith('workspace remove')))
  assert.ok(!orca.some((c) => c.startsWith('terminal send')))
})

test('start fails: the agent, the workspace record and the worktree are undone, and no brief is sent', async () => {
  const t = await setup()
  await answerWith(t.dir, 'start', localize(RUN_DISPATCH.start_owner_mismatch, t.root))
  const { answer, dispatch, orca } = await run(t)
  const f = failed(answer)
  assert.deepEqual([f.error.step, f.error.code], ['start', 'workspace_owner_mismatch'])
  assert.deepEqual(f.rollback.map((s) => [s.step, s.ok, s.command]), [
    ['close-terminal', true, `orca terminal close --terminal ${TERMINAL} --json`],
    ['unadopt', true, 'dispatch workspace remove DE-01 --json'],
    ['remove-worktree', true, `orca worktree rm --worktree id:${t.wtId} --delete-branch --json`]
  ])
  assert.deepEqual(dispatch.slice(3), ['start DE-01 --actor claude --json', 'workspace remove DE-01 --json', 'list all --json', 'status --json'])
  assert.ok(!orca.some((c) => c.startsWith('terminal send')))
})

test('the brief finds the agent\'s terminal gone: closed, unassigned, unadopted and the worktree removed, newest first', async () => {
  const t = await setup()
  await orcaAnswerWith(t.box, 'terminal_send', localize(RUN_ORCA.terminal_send_closed, t.root))
  await orcaTerminalShowAnswer(t.box, TERMINAL, localize(RUN_ORCA.terminal_show_closed, t.root))
  const { answer, dispatch, orca } = await run(t)
  const f = failed(answer)
  assert.deepEqual([f.error.step, f.error.code], ['brief', 'terminal_not_writable'])
  assert.equal(f.error.command, `orca terminal send --terminal ${TERMINAL} --text <brief> --enter --wait-submit 25 --json`, 'the error names the command without the brief')
  assert.deepEqual(f.rollback.map((s) => [s.step, s.ok]), [['close-terminal', true], ['unassign', true], ['unadopt', true], ['remove-worktree', true]])
  // The readiness check already sees it closed (wait, one show), the send is refused, and the live check confirms it.
  assert.deepEqual(orca.slice(4, 6), readiness(TERMINAL).slice(0, 2))
  assert.ok(orca[6].startsWith('terminal send '))
  assert.deepEqual(orca.slice(7, 9), [`terminal show --terminal ${TERMINAL} --json`, `terminal close --terminal ${TERMINAL} --json`])
  assert.deepEqual(dispatch.slice(4, 6), ['unassign DE-01 --actor user --json', 'workspace remove DE-01 --json'])
  assert.equal(orca.at(-1), `worktree rm --worktree id:${t.wtId} --delete-branch --json`)
  assert.ok(f.board, 'the board is read again after the rollback')
})

test('a brief Orca did not confirm (agent_prompt_blocked): the run is kept, nothing is rolled back, and it is logged', async () => {
  // Refused while a dialog covers the agent (codex's update prompt): the terminal is still live.
  const t = await setup()
  await orcaAnswerWith(t.box, 'terminal_send', localize(RUN_ORCA.terminal_send_blocked, t.root))
  const { answer, dispatch, orca, storage } = await run(t)
  const logs = t.worker.logs
  assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 400))
  if (!answer.ok) return
  assert.equal(answer.run.terminal, TERMINAL)
  assert.deepEqual(answer.run.prompt, { delivery: null, outcome: 'agent_prompt_blocked', confirmed: false, readiness: 'ready', resent: false })
  assert.deepEqual(orca.slice(8), [`terminal show --terminal ${TERMINAL} --json`], 'a refused send checks that the agent is still there, and is not sent again')
  // The agent is running: its terminal stays open and Dispatch keeps the task started as the agent.
  assert.ok(!orca.some((c) => c.startsWith('terminal close') || c.startsWith('worktree rm')), orca.join('\n'))
  assert.ok(!dispatch.some((c) => c.startsWith('unassign') || c.startsWith('workspace remove')), dispatch.join('\n'))
  assert.ok(answer.board, 'the board is read again')
  const runs = storage.runs as Record<string, { prompt: { confirmed: boolean } }>
  assert.equal(runs[`${t.dir}\nDE-01`]?.prompt.confirmed, false, 'the run is kept for DO-08')
  assert.ok(logs.some((l) => l.includes('brief is not confirmed (prompt outcome: agent_prompt_blocked')), `the outcome is logged: ${logs.join(' | ')}`)
})

/** The brief's `terminal send` calls: `fresh` without --retry-request, `observe` with it. */
const briefSends = (orca: string[]) =>
  orca.filter((c) => c.startsWith('terminal send ')).map((c) => (c.includes(' --retry-request ') ? `observe ${c.slice(c.indexOf('--wait-submit'))}` : `fresh ${c.slice(c.indexOf('--wait-submit'))}`))

test('a brief stuck at input_accepted is rechecked by its request id, then sent once more to the ready agent; still unconfirmed, the run is kept (AG-13)', async () => {
  // Typed, but no turn start seen: what an agent still signing in does with it.
  const t = await setup()
  await orcaAnswerWith(t.box, 'terminal_send', localize(RUN_ORCA.terminal_send_no_turn, t.root))
  const { answer, dispatch, orca, storage } = await run(t)
  const logs = t.worker.logs
  assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 400))
  if (!answer.ok) return
  assert.deepEqual(answer.run.prompt, { delivery: 'supported', outcome: 'input_accepted', confirmed: false, readiness: 'ready', resent: true })
  assert.deepEqual(briefSends(orca), [
    'fresh --wait-submit 25 --json',
    'observe --wait-submit 5 --retry-request a7f3d866-a620-476d-8baf-854096dd20d8 --json',
    'fresh --wait-submit 20 --json'
  ])
  assert.ok(!orca.some((c) => c.startsWith('terminal close') || c.startsWith('worktree rm')), orca.join('\n'))
  assert.ok(!dispatch.some((c) => c.startsWith('unassign') || c.startsWith('workspace remove')), 'no task state changes')
  const runs = storage.runs as Record<string, { prompt: { confirmed: boolean; resent?: boolean } }>
  assert.deepEqual([runs[`${t.dir}\nDE-01`]?.prompt.confirmed, runs[`${t.dir}\nDE-01`]?.prompt.resent], [false, true])
  assert.ok(logs.some((l) => l.includes('brief is not confirmed (prompt outcome: input_accepted') && l.includes('sent twice')), logs.join(' | '))
})

test('a brief stuck at input_accepted that shows on the agent\'s screen is not sent twice (AG-13)', async () => {
  const t = await setup()
  await orcaAnswerWith(t.box, 'terminal_send', localize(RUN_ORCA.terminal_send_no_turn, t.root))
  // The recorded screen with the text typed but not submitted, the brief's first line in its place.
  const typed = BRIEF_ORCA.screen_typed_not_submitted
  await orcaAnswerWith(t.box, 'terminal_read', { ...typed, stdout: typed.stdout.split('Reply with the single word ok. Do not run any tools.').join('You are claude, working on Dispatch task DE-01 in this Orca worktree.') })
  const { answer, orca } = await run(t)
  assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 400))
  if (!answer.ok) return
  assert.deepEqual(answer.run.prompt, { delivery: 'supported', outcome: 'input_accepted', confirmed: false, readiness: 'ready', resent: false })
  assert.deepEqual(briefSends(orca), ['fresh --wait-submit 25 --json', 'observe --wait-submit 5 --retry-request a7f3d866-a620-476d-8baf-854096dd20d8 --json'])
})

test('a worktree with changes is never removed: the rollback says it was left', async () => {
  const t = await setup({ dirty: true })
  await answerWith(t.dir, 'start', localize(RUN_DISPATCH.start_owner_mismatch, t.root))
  const { answer, orca } = await run(t)
  const f = failed(answer)
  const wt = f.rollback.find((s) => s.step === 'remove-worktree')
  assert.equal(wt?.ok, false)
  assert.match(wt?.message ?? '', /Left the worktree .* in place: it has changes/)
  assert.ok(!orca.some((c) => c.startsWith('worktree rm')), 'orca worktree rm is not even asked')
})

test('a rollback step that fails is reported, and the later steps still run', async () => {
  const t = await setup()
  await orcaAnswerWith(t.box, 'terminal_send', localize(RUN_ORCA.terminal_send_closed, t.root))
  await orcaTerminalShowAnswer(t.box, TERMINAL, localize(RUN_ORCA.terminal_show_closed, t.root))
  await answerWith(t.dir, 'unassign', localize(RUN_DISPATCH.unassign_not_assigned, t.root))
  await answerWith(t.dir, 'workspace_remove', localize(RUN_DISPATCH.remove_doing, t.root))
  await orcaAnswerWith(t.box, 'worktree_rm', localize(RUN_ORCA.worktree_rm_dirty, t.root))
  const { answer } = await run(t)
  const f = failed(answer)
  assert.deepEqual(
    f.rollback.map((s) => [s.step, s.ok, s.message]),
    [
      ['close-terminal', true, `Closed the agent's terminal ${TERMINAL}.`],
      ['unassign', false, 'Could not unassign DE-01: Task DE-01 is not assigned'],
      ['unadopt', false, "Could not remove Dispatch's workspace record DE-01: Workspace task DE-01 is doing; use --force to remove"],
      ['remove-worktree', false, `Could not remove the worktree ${t.wtPath}: Failed to delete worktree at ${t.root}/workspaces/repo/claude-DE-01. ?? untracked.txt`]
    ]
  )
})

// ------------------------------------------------------------------------------- AG-13 Send brief again

/** A run whose brief was not confirmed, kept in the worker's storage; the worker stays mounted. */
async function unconfirmedRun() {
  const t = await setup()
  await orcaAnswerWith(t.box, 'terminal_send', localize(RUN_ORCA.terminal_send_blocked, t.root))
  const ran = (await t.worker.request('task.run', { dir: t.dir, repoId: REPO_ID, id: 'DE-01', agent: 'claude' })) as RunAnswer
  assert.equal(ran.ok && ran.run.prompt.confirmed, false)
  const before = { dispatch: (await t.box.dispatchCalls()).length, orca: (await t.box.orcaCalls()).length }
  return { t, before }
}

test('Send brief again types the run\'s own brief once more after a read-only show and the readiness check, and keeps the outcome', async () => {
  const { t, before } = await unconfirmedRun()
  await answerWith(t.dir, 'show', localize(RUN_DISPATCH.show_doing, t.root))
  await orcaAnswerWith(t.box, 'terminal_send', localize(RUN_ORCA.terminal_send_brief, t.root))
  const answer = (await t.worker.request('run.sendBrief', { dir: t.dir, id: 'DE-01' })) as SendBriefAnswer
  assert.deepEqual(answer, {
    ok: true,
    taskId: 'DE-01',
    agent: 'claude',
    terminal: TERMINAL,
    prompt: { delivery: 'supported', outcome: 'turn_started', confirmed: true, readiness: 'ready', resent: false }
  })
  const dispatch = (await t.box.dispatchCalls()).slice(before.dispatch).map((c) => c.slice(t.dir.length + 3))
  assert.deepEqual(dispatch, ['show DE-01 --json'], 'only a read: task state never changes')
  const orca = (await t.box.orcaCalls()).slice(before.orca)
  assert.deepEqual(orca.slice(0, 3), readiness(TERMINAL))
  assert.equal(orca.length, 4)
  const storage = t.worker.host.data().storage
  const stored = (storage.runs as Record<string, { brief: string; prompt: { confirmed: boolean } }>)[`${t.dir}\nDE-01`]
  assert.equal(orca[3], `terminal send --terminal ${TERMINAL} --text ${stored.brief} --enter --wait-submit 25 --json`, 'the same brief the run sent')
  assert.equal(stored.prompt.confirmed, true, 'the stored run now has its brief confirmed')
  // A stale or second panel pressing it again does not type the brief twice.
  const calls = (await t.box.orcaCalls()).length
  const again = (await t.worker.request('run.sendBrief', { dir: t.dir, id: 'DE-01' })) as SendBriefAnswer
  assert.equal(!again.ok && again.error.code, 'brief_confirmed')
  assert.equal((await t.box.orcaCalls()).length, calls, 'nothing more was typed')
  await t.worker.deactivate()
})

test('Send brief again refuses a task the agent no longer holds, an unknown run, and a bad id, without typing anything', async () => {
  const { t, before } = await unconfirmedRun()
  await answerWith(t.dir, 'show', localize(RUN_DISPATCH.show_ready, t.root))
  const moved = (await t.worker.request('run.sendBrief', { dir: t.dir, id: 'DE-01' })) as SendBriefAnswer
  assert.equal(moved.ok, false)
  if (!moved.ok) assert.deepEqual([moved.error.code, moved.error.message], ['invalid_state', 'DE-01 is ready now: the brief is only sent to claude while it holds the task.'])
  const unknown = (await t.worker.request('run.sendBrief', { dir: t.dir, id: 'DE-09' })) as SendBriefAnswer
  assert.equal(!unknown.ok && unknown.error.code, 'no_run')
  const bad = (await t.worker.request('run.sendBrief', { dir: t.dir, id: '--force' })) as SendBriefAnswer
  assert.equal(!bad.ok && bad.error.code, 'invalid_action')
  assert.deepEqual((await t.box.orcaCalls()).slice(before.orca), [], 'nothing was typed')
  await t.worker.deactivate()
})

test('terminal.switch brings the agent\'s terminal to the front', async () => {
  const t = await setup()
  await orcaAnswerWith(t.box, 'terminal_switch', localize(RUN_ORCA.terminal_switch, t.root))
  const answer = await t.worker.request('terminal.switch', { handle: 'term_567f4a07-6976-4bb0-9e94-18eb922c8adb' })
  assert.deepEqual(answer, { ok: true })
  assert.deepEqual(await t.box.orcaCalls(), ['terminal switch --terminal term_567f4a07-6976-4bb0-9e94-18eb922c8adb --json'])
  await t.worker.deactivate()
})

test('terminal.switch on a terminal Orca no longer has says so', async () => {
  const t = await setup()
  await orcaAnswerWith(t.box, 'terminal_switch', RUN_ORCA.terminal_switch_stale)
  const answer = (await t.worker.request('terminal.switch', { handle: 'term_567f4a07-6976-4bb0-9e94-18eb922c8adb' })) as { ok: boolean; error?: { message: string; detail?: string } }
  assert.equal(answer.ok, false)
  assert.match(answer.error?.message ?? '', /no longer has the terminal term_567f4a07/)
  assert.equal(answer.error?.detail, 'terminal_handle_stale')
  await t.worker.deactivate()
})

test('terminal.switch refuses anything but a terminal handle, without running orca', async () => {
  const t = await setup()
  for (const handle of ['--help', 'id:x', '', 42]) {
    const answer = (await t.worker.request('terminal.switch', { handle } as never)) as { ok: boolean; error?: { code: string } }
    assert.deepEqual([answer.ok, answer.error?.code], [false, 'invalid_action'], String(handle))
  }
  assert.deepEqual(await t.box.orcaCalls(), [])
  await t.worker.deactivate()
})

// ------------------------------------------------------------------------------- AG-07 pre-run skills

test('task.skills: checks global skills for the chosen runner (present, missing, board-only, outdated, unsupported)', async () => {
  const t = await setup()
  await answerWith(t.dir, 'skills_list', SKILLS.list_global)
  assert.deepEqual(await t.worker.request('task.skills', { dir: t.dir, agent: 'claude' }), {
    status: 'present',
    runner: 'claude',
    dispatchVersion: '0.1.0'
  })
  assert.deepEqual(await t.worker.request('task.skills', { dir: t.dir, agent: 'opencode' }), {
    status: 'present',
    runner: 'opencode',
    dispatchVersion: '0.1.0'
  })
  assert.deepEqual(await t.worker.request('task.skills', { dir: t.dir, agent: 'antigravity' }), {
    status: 'unsupported',
    runner: 'antigravity',
    detail: 'This dispatch build does not manage skills for antigravity.'
  })

  await answerWith(t.dir, 'skills_list', SKILLS.list_claude_global)
  assert.equal(((await t.worker.request('task.skills', { dir: t.dir, agent: 'claude' })) as RunnerSkillsCheck).status, 'present')
  const codex = (await t.worker.request('task.skills', { dir: t.dir, agent: 'codex' })) as RunnerSkillsCheck
  assert.equal(codex.status, 'missing')
  if (codex.status === 'missing') assert.deepEqual(codex.projectOnly, ['dispatch-board', 'dispatch-plan', 'dispatch-work'])

  await answerWith(t.dir, 'skills_list', SKILLS.list_none)
  const none = (await t.worker.request('task.skills', { dir: t.dir, agent: 'claude' })) as RunnerSkillsCheck
  assert.equal(none.status, 'missing')
  if (none.status === 'missing') {
    assert.deepEqual(none.projectOnly, [])
    assert.equal(none.canInstall, undefined)
  }
  const opencodeMissing = (await t.worker.request('task.skills', { dir: t.dir, agent: 'opencode' })) as RunnerSkillsCheck
  assert.equal(opencodeMissing.status, 'missing')
  if (opencodeMissing.status === 'missing') assert.equal(opencodeMissing.canInstall, false)

  await answerWith(t.dir, 'skills_list', SKILLS.list_outdated_global)
  const outdated = (await t.worker.request('task.skills', { dir: t.dir, agent: 'claude' })) as RunnerSkillsCheck
  assert.equal(outdated.status, 'outdated')
  if (outdated.status === 'outdated') {
    assert.equal(outdated.dispatchVersion, '0.1.0')
    assert.deepEqual(outdated.outdated.map((o) => [o.skill, o.installedVersion]), [
      ['dispatch-board', '0.0.9'],
      ['dispatch-plan', '0.0.9'],
      ['dispatch-work', '0.0.9']
    ])
  }

  await answerWith(t.dir, 'skills_list', SKILLS.old)
  assert.equal(((await t.worker.request('task.skills', { dir: t.dir, agent: 'claude' })) as RunnerSkillsCheck).status, 'unsupported')

  const calls = await t.box.dispatchCalls()
  assert.equal(calls.filter((c) => c === `${t.dir} | skills list --json`).length, 9, 'every pre-run check runs fresh in the board dir')
  await t.worker.deactivate()
})

test('task.skills: install or update via setup.skills makes the next check present, and runs the skills brief', async () => {
  const t = await setup()
  await answerWith(t.dir, 'skills_list', SKILLS.list_current)
  const before = (await t.worker.request('task.skills', { dir: t.dir, agent: 'claude' })) as RunnerSkillsCheck
  assert.equal(before.status, 'missing')

  await answerWith(t.dir, 'skills_install', SKILLS.install_global_board)
  await answerWith(t.dir, 'skills_list', SKILLS.list_outdated_global)
  const installed = await t.worker.request('setup.skills', { dir: t.dir, action: 'install', runners: ['claude'] })
  assert.equal(installed.ok, true)

  const stale = (await t.worker.request('task.skills', { dir: t.dir, agent: 'claude' })) as RunnerSkillsCheck
  assert.equal(stale.status, 'outdated')

  await answerWith(t.dir, 'skills_update', SKILLS.update_global)
  await answerWith(t.dir, 'skills_list', SKILLS.list_global)
  const updated = await t.worker.request('setup.skills', { dir: t.dir, action: 'update', runners: ['claude'] })
  assert.equal(updated.ok, true)

  const after = (await t.worker.request('task.skills', { dir: t.dir, agent: 'claude' })) as RunnerSkillsCheck
  assert.equal(after.status, 'present')

  const { answer, orca } = await run(t, { skills: true })
  assert.equal(answer.ok, true)
  assert.ok(sendOf(orca).includes('Use the dispatch-work skill for this task.'))
})

test('task.skills: refuses an invalid agent id or relative board directory without running dispatch', async () => {
  const t = await setup()
  const badAgent = (await t.worker.request('task.skills', { dir: t.dir, agent: '--agent' })) as RunnerSkillsCheck
  assert.equal(badAgent.status, 'error')
  const badDir = (await t.worker.request('task.skills', { dir: 'relative/board', agent: 'claude' })) as RunnerSkillsCheck
  assert.equal(badDir.status, 'error')
  assert.deepEqual(await t.box.dispatchCalls(), [])
  await t.worker.deactivate()
})

test('task.skills: reports an error when dispatch skills list fails', async () => {
  const t = await setup()
  await answerWith(t.dir, 'skills_list', SKILLS.install_no_board)
  const failedCheck = (await t.worker.request('task.skills', { dir: t.dir, agent: 'claude' })) as RunnerSkillsCheck
  assert.equal(failedCheck.status, 'error')
  if (failedCheck.status === 'error') assert.match(failedCheck.message, /^No dispatch board in this directory/)
  await t.worker.deactivate()
})

// ------------------------------------------------------------------------------- AG-16 review callback

const REVIEWER = 'term_a85a89a3-88d0-46bb-9f86-9343e67df4b1'
/** The brief as the run stored it: the `--text` of a recorded `terminal send` call. */
const textOf = (send: string) => send.slice(`terminal send --terminal ${TERMINAL} --text `.length, -' --enter --wait-submit 25 --json'.length)

test('run with a review callback: the brief ends with the exact send and the wait; the run changes nothing else (AG-16)', async () => {
  for (const skills of [false, true]) {
    const t = await setup()
    const set = await t.worker.request('reviewCallback.set', { dir: t.dir, id: 'DE-01', callback: { to: REVIEWER, label: 'claude in claude-MV-10' } })
    assert.equal((set as { ok: boolean }).ok, true)
    const { answer, dispatch, orca, storage } = await run(t, skills ? { skills: true } : {})
    assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 400))
    const sent = textOf(sendOf(orca))
    const stored = (storage.runs as Record<string, { brief: string }>)[`${t.dir}\nDE-01`].brief
    assert.ok(!stored.includes('Review callback'), 'the run keeps the brief without the step: Send brief again writes it anew')
    assert.equal(
      sent.slice(stored.length),
      [
        '',
        '',
        'Review callback (instead of waiting for the user):',
        '- After dispatch finish DE-01 (whether it goes to review or done), tell claude in claude-MV-10 by running exactly:',
        `  orca orchestration send --to ${REVIEWER} --from ${TERMINAL} --subject "DE-01 ready for review" --task-id DE-01 --body "<summary>; branch claude-DE-01; commit <sha>; checks: <checks run>"`,
        '  In the body, on one line, replace each <…>: <summary> with what you changed, <sha> with the commit (git rev-parse HEAD), <checks run> with the checks you ran and their results.',
        `  Then stop and wait for claude in claude-MV-10's reply: orca orchestration check --terminal ${TERMINAL} --wait`,
        '- If the send fails (for example terminal_not_found or terminal_handle_stale: the recipient is closed or gone), say so in this terminal with the error, do not send it anywhere else, and wait for the user.',
        '- Sending or waiting never changes the task: change workflow state only with dispatch commands, as above.'
      ].join('\n'),
      `skills: ${skills}`
    )
    assert.ok(sent.startsWith(stored))
    assert.equal(sent.includes('Dispatch skills:'), skills)
    assert.deepEqual(
      dispatch,
      ['show DE-01 --json', 'workspace --help', `workspace adopt DE-01 --actor claude --path ${t.wtPath} --external orca:${t.wtId} --json`, 'start DE-01 --actor claude --json', 'list all --json', 'status --json'],
      'the same dispatch calls as a run without a callback'
    )
    assert.ok(!orca.some((c) => c.startsWith('orchestration')), 'the plugin sends nothing itself: the agent does, when it finishes')
  }
})

test('run --sequence: each task with a callback gets its own send, in the chain\'s order (AG-16)', async () => {
  const t = await setup({ task: 'DE-03' })
  await answerWith(t.dir, 'show', localize(RUN_DISPATCH.show_ready, t.root, [['"DE-01"', '"DE-03"']]))
  await answerWith(t.dir, 'workspace_adopt', localize(RUN_DISPATCH.adopt_sequence, t.root))
  await answerWith(t.dir, 'start', localize(RUN_DISPATCH.start_sequence, t.root))
  await t.worker.request('reviewCallback.set', { dir: t.dir, id: 'DE-05', callback: { to: 'run:run_42', label: 'Orchestrator' } })
  await t.worker.request('reviewCallback.set', { dir: t.dir, id: 'DE-03', callback: { to: REVIEWER, label: 'Reviewer' } })
  await t.worker.request('reviewCallback.set', { dir: t.dir, id: 'DE-09', callback: { to: REVIEWER, label: 'Not in the chain' } })
  const { answer, orca } = await run(t, { sequence: true })
  assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 300))
  const brief = sendOf(orca)
  const sends = brief.split('\n').filter((l) => l.includes('orca orchestration send'))
  assert.equal(sends.length, 2)
  assert.ok(sends[0].includes(`--to ${REVIEWER} --from ${TERMINAL} --subject "DE-03 ready for review" --task-id DE-03`), sends[0])
  assert.ok(sends[1].includes(`--to run:run_42 --from ${TERMINAL} --subject "DE-05 ready for review" --task-id DE-05`), sends[1])
  assert.ok(!brief.includes('Not in the chain'))
  assert.ok(brief.includes('Act on what the reply asks before you go on to the next task in the sequence.'))
})

test('Send brief again writes the review callback step from the callbacks set now, and only reads Dispatch (AG-16)', async () => {
  const { t, before } = await unconfirmedRun()
  await answerWith(t.dir, 'show', localize(RUN_DISPATCH.show_doing, t.root))
  await orcaAnswerWith(t.box, 'terminal_send', localize(RUN_ORCA.terminal_send_brief, t.root))
  // Set after the run: the brief typed again carries it.
  await t.worker.request('reviewCallback.set', { dir: t.dir, id: 'DE-01', callback: { to: 'run:run_42', label: 'Orchestrator' } })
  const answer = (await t.worker.request('run.sendBrief', { dir: t.dir, id: 'DE-01' })) as SendBriefAnswer
  assert.equal(answer.ok, true, JSON.stringify(answer))
  const orca = (await t.box.orcaCalls()).slice(before.orca)
  const sent = textOf(orca[3])
  const stored = ((t.worker.host.data().storage.runs as Record<string, { brief: string }>)[`${t.dir}\nDE-01`]).brief
  assert.ok(sent.startsWith(`${stored}\n\nReview callback (instead of waiting for the user):`), sent.slice(stored.length, stored.length + 200))
  assert.ok(sent.includes(`orca orchestration send --to run:run_42 --from ${TERMINAL} --subject "DE-01 ready for review" --task-id DE-01`))
  assert.ok(!orca.some((c) => c.startsWith('orchestration')))
  const dispatch = (await t.box.dispatchCalls()).slice(before.dispatch).map((c) => c.slice(t.dir.length + 3))
  assert.deepEqual(dispatch, ['show DE-01 --json'], 'only a read: task state never changes')
  await t.worker.deactivate()
})

test('Send brief again with the callback cleared since the run sends the brief without the step (AG-16)', async () => {
  const t = await setup()
  await t.worker.request('reviewCallback.set', { dir: t.dir, id: 'DE-01', callback: { to: REVIEWER, label: 'Reviewer' } })
  await orcaAnswerWith(t.box, 'terminal_send', localize(RUN_ORCA.terminal_send_blocked, t.root))
  const ran = (await t.worker.request('task.run', { dir: t.dir, repoId: REPO_ID, id: 'DE-01', agent: 'claude' })) as RunAnswer
  assert.equal(ran.ok && ran.run.prompt.confirmed, false)
  assert.ok(sendOf(await t.box.orcaCalls()).includes('Review callback'), 'the first brief had it')
  const before = (await t.box.orcaCalls()).length
  await t.worker.request('reviewCallback.clear', { dir: t.dir, id: 'DE-01' })
  await answerWith(t.dir, 'show', localize(RUN_DISPATCH.show_doing, t.root))
  await orcaAnswerWith(t.box, 'terminal_send', localize(RUN_ORCA.terminal_send_brief, t.root))
  const answer = (await t.worker.request('run.sendBrief', { dir: t.dir, id: 'DE-01' })) as SendBriefAnswer
  assert.equal(answer.ok, true, JSON.stringify(answer))
  const sent = textOf((await t.box.orcaCalls()).slice(before)[3])
  assert.equal(sent, ((t.worker.host.data().storage.runs as Record<string, { brief: string }>)[`${t.dir}\nDE-01`]).brief)
  await t.worker.deactivate()
})

test('reviewCallback.list gives one board\'s callbacks by task id, reading only plugin storage (AG-16)', async () => {
  const t = await setup()
  await t.worker.request('reviewCallback.set', { dir: t.dir, id: 'DE-01', callback: { to: REVIEWER, label: 'Reviewer' } })
  const other = await t.box.dir('other')
  await writeBoard(other, t.repo, { list: JSON.parse(localize(RUN_DISPATCH.list_all, t.root).stdout), status: JSON.parse(localize(RUN_DISPATCH.status, t.root).stdout) })
  await t.worker.request('reviewCallback.set', { dir: other, id: 'DE-02', callback: { to: 'run:run_42', label: 'Elsewhere' } })
  assert.deepEqual(await t.worker.request('reviewCallback.list', { dir: t.dir }), { ok: true, dir: t.dir, callbacks: { 'DE-01': { to: REVIEWER, label: 'Reviewer' } } })
  const bad = (await t.worker.request('reviewCallback.list', { dir: 'relative' } as never)) as { ok: boolean; error?: { code: string } }
  assert.deepEqual([bad.ok, bad.error?.code], [false, 'invalid_action'])
  assert.deepEqual(await t.box.dispatchCalls(), [])
  assert.deepEqual(await t.box.orcaCalls(), [])
  await t.worker.deactivate()
})
