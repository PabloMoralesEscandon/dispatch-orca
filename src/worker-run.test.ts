// DO-07: "Run with agent" through the worker (`task.run`), with the stub dispatch and the stub orca
// replaying output recorded from Dispatch master and Orca 1.4.256 (src/fixtures-run.ts). Each test
// checks the exact commands run, in order, and for failures what was rolled back. The worktree the
// stub orca "creates" is a real directory, so the clean check before removing it runs real git.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import * as main from './worker.ts'
import { RUN_DISPATCH, RUN_ORCA, WORKSPACE_HELP } from './fixtures-run.ts'
import type { RecordedRun } from './fixtures-actions.ts'
import type { RunAnswer, RunRequest } from './protocol.ts'
import { runProcess } from './run.ts'
import { answerWith, orcaAnswerWith, repoRow, sandbox, writeBoard } from './test-stubs.ts'

const REPO_ID = '2095c085-d1ae-479e-b9f7-d66d2d4c40bf'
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
  await orcaAnswerWith(box, 'worktree_create', localize(RUN_ORCA.worktree_create_reference, root, swap))
  await orcaAnswerWith(box, 'reference_add', localize(RUN_ORCA.reference_add, root, swap))
  await orcaAnswerWith(box, 'agent_launch', localize(RUN_ORCA.agent_launch, root, swap))
  await orcaAnswerWith(box, 'worktree_rm', localize(RUN_ORCA.worktree_rm, root, swap))
  await orcaAnswerWith(box, 'terminal_close', localize(RUN_ORCA.terminal_close_agent, root, swap))
  await orcaAnswerWith(box, 'terminal_show', localize(RUN_ORCA.terminal_show_closed, root, swap))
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

const launchOf = (orca: string[]) => orca.find((c) => c.startsWith('agent launch ')) ?? ''

test('run: worktree with the issue, adopt, start as the agent, launch with the brief; the run is kept', async () => {
  const t = await setup()
  const { answer, dispatch, orca, steps, storage } = await run(t)
  assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 400))
  if (!answer.ok) return
  assert.deepEqual(orca.slice(0, 3), [
    'repo list --json',
    `worktree create --repo id:${REPO_ID} --name claude-DE-01 --no-parent --issue 7 --json`,
    `reference add ${ISSUE_URL} --worktree id:${t.wtId} --json`
  ])
  assert.ok(launchOf(orca).startsWith(`agent launch --agent claude --surface terminal --worktree id:${t.wtId} --prompt You are claude`), launchOf(orca).slice(0, 200))
  assert.ok(launchOf(orca).endsWith(' --json'))
  assert.equal(orca.length, 4, 'nothing else ran in Orca')
  assert.deepEqual(dispatch, [
    'show DE-01 --json',
    'workspace --help',
    `workspace adopt DE-01 --actor claude --path ${t.wtPath} --external orca:${t.wtId} --json`,
    'start DE-01 --actor claude --json',
    'list all --json',
    'status --json'
  ])
  // The brief: the task, its issue, where to work, and Dispatch's protocol.
  const brief = launchOf(orca)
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
    `The board's full rules are in ${t.dir}/AGENTS.md.`
  ])
    assert.ok(brief.includes(part), `the brief has: ${part}`)
  const r = answer.run
  assert.deepEqual(
    [r.taskId, r.agent, r.terminal, r.worktree.path, r.worktree.branch, r.workspace, r.externalId, r.tasks, r.issueUrl, r.prompt],
    [
      'DE-01',
      'claude',
      'term_567f4a07-6976-4bb0-9e94-18eb922c8adb',
      t.wtPath,
      'claude-DE-01',
      'DE-01',
      `orca:${t.wtId}`,
      ['DE-01'],
      ISSUE_URL,
      { delivery: 'submit', outcome: 'handed-to-terminal', confirmed: true }
    ]
  )
  assert.ok(answer.board, 'the board is read again')
  assert.deepEqual(steps, ['check', 'worktree', 'reference', 'adopt', 'start', 'launch'])
  const runs = storage.runs as Record<string, { terminal: string }>
  assert.equal(runs[`${t.dir}\nDE-01`]?.terminal, 'term_567f4a07-6976-4bb0-9e94-18eb922c8adb', 'the terminal is kept with the task for DO-08')
})

test('run: an issue in another repo goes in as --reference, with no follow-up', async () => {
  const t = await setup({ slug: 'acme/widgets' })
  const { answer, orca } = await run(t)
  assert.equal(answer.ok, true)
  assert.equal(orca[1], `worktree create --repo id:${REPO_ID} --name claude-DE-01 --no-parent --reference ${ISSUE_URL} --json`)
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
  assert.equal(dispatch[4], 'list all --json', 'the chain is read for its titles before the launch')
  assert.deepEqual([answer.run.tasks, answer.run.reviewGate], [['DE-03', 'DE-04', 'DE-05'], 'DE-05'])
  const brief = launchOf(orca)
  for (const part of ['DE-03 → DE-04 → DE-05; DE-05 needs review', '- DE-04: Seq B', '- DE-05: Seq C', 'dispatch start <id> --actor claude'])
    assert.ok(brief.includes(part), `the brief has: ${part}`)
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

test('check: an unknown agent, an unknown repo or a board of another repo is refused', async () => {
  const agent = await run(await setup(), { agent: 'gemini' })
  assert.deepEqual([failed(agent.answer).error.code, agent.dispatch, agent.orca], ['invalid_action', [], []])

  const repo = await run(await setup(), { repoId: 'ffffffff-0000-0000-0000-000000000000' })
  assert.deepEqual([failed(repo.answer).error.code, repo.orca], ['unknown_repo', ['repo list --json']])

  const t = await setup()
  await t.box.orcaAnswers({ repos: [repoRow(REPO_ID, await t.box.dir('elsewhere'), SLUG)] })
  const other = await run(t)
  assert.deepEqual([failed(other.answer).error.code, other.orca], ['board_mismatch', ['repo list --json']])
})

test('worktree create fails: Orca\'s code is shown, and there is nothing to roll back', async () => {
  const t = await setup()
  await orcaAnswerWith(t.box, 'worktree_create', RUN_ORCA.worktree_create_bad_repo)
  const { answer, dispatch, orca } = await run(t)
  const f = failed(answer)
  assert.deepEqual([f.error.step, f.error.code, f.rollback], ['worktree', 'repo_not_found', []])
  assert.equal(f.error.message, 'Orca could not create the worktree: repo_not_found')
  assert.equal(orca.length, 2)
  assert.deepEqual(dispatch, ['show DE-01 --json', 'workspace --help'])
})

test('reference add fails: the clean new worktree is removed', async () => {
  const t = await setup()
  await orcaAnswerWith(t.box, 'reference_add', RUN_ORCA.reference_add_bad_worktree)
  const { answer, dispatch, orca } = await run(t)
  const f = failed(answer)
  assert.deepEqual([f.error.step, f.error.code], ['reference', 'selector_not_found'])
  assert.deepEqual(f.rollback.map((s) => [s.step, s.ok]), [['remove-worktree', true]])
  assert.equal(orca.at(-1), `worktree rm --worktree id:${t.wtId} --delete-branch --json`)
  assert.ok(!dispatch.some((c) => c.startsWith('workspace adopt')), 'Dispatch was never asked')
})

test('adopt fails: Dispatch\'s refusal is shown and only the worktree is undone', async () => {
  const t = await setup()
  await answerWith(t.dir, 'workspace_adopt', localize(RUN_DISPATCH.adopt_not_a_worktree, t.root))
  const { answer, dispatch, orca } = await run(t)
  const f = failed(answer)
  assert.deepEqual([f.error.step, f.error.code, f.error.taskId], ['adopt', 'not_a_worktree', 'DE-01'])
  assert.deepEqual(f.rollback.map((s) => [s.step, s.ok]), [['remove-worktree', true]])
  assert.ok(!dispatch.some((c) => c.startsWith('unassign') || c.startsWith('workspace remove')))
  assert.ok(!orca.some((c) => c.startsWith('agent launch')))
})

test('start fails: the workspace record and the worktree are undone', async () => {
  const t = await setup()
  await answerWith(t.dir, 'start', localize(RUN_DISPATCH.start_owner_mismatch, t.root))
  const { answer, dispatch, orca } = await run(t)
  const f = failed(answer)
  assert.deepEqual([f.error.step, f.error.code], ['start', 'workspace_owner_mismatch'])
  assert.deepEqual(f.rollback.map((s) => [s.step, s.ok, s.command]), [
    ['unadopt', true, 'dispatch workspace remove DE-01 --json'],
    ['remove-worktree', true, `orca worktree rm --worktree id:${t.wtId} --delete-branch --json`]
  ])
  assert.deepEqual(dispatch.slice(3), ['start DE-01 --actor claude --json', 'workspace remove DE-01 --json', 'list all --json', 'status --json'])
  assert.ok(!orca.some((c) => c.startsWith('agent launch')))
})

test('launch fails: unassigned, unadopted and the worktree removed, newest first', async () => {
  const t = await setup()
  await orcaAnswerWith(t.box, 'agent_launch', RUN_ORCA.agent_launch_bad_worktree)
  const { answer, dispatch, orca } = await run(t)
  const f = failed(answer)
  assert.deepEqual([f.error.step, f.error.code], ['launch', 'selector_not_found'])
  assert.ok(f.error.command?.endsWith('--prompt <brief> --json'), 'the error names the command without the brief')
  assert.deepEqual(f.rollback.map((s) => [s.step, s.ok]), [['unassign', true], ['unadopt', true], ['remove-worktree', true]])
  assert.deepEqual(dispatch.slice(4, 6), ['unassign DE-01 --actor user --json', 'workspace remove DE-01 --json'])
  assert.equal(orca.at(-1), `worktree rm --worktree id:${t.wtId} --delete-branch --json`)
  assert.ok(f.board, 'the board is read again after the rollback')
})

for (const outcome of ['not-ready', null]) {
  test(`a brief Orca did not confirm (prompt outcome ${outcome ?? 'missing'}): the run is kept, nothing is rolled back, and it is logged`, async () => {
    const t = await setup()
    const doc = JSON.parse(localize(RUN_ORCA.agent_launch, t.root).stdout)
    if (outcome) doc.result.prompt.outcome = outcome
    else delete doc.result.prompt
    await orcaAnswerWith(t.box, 'agent_launch', { code: 0, stdout: JSON.stringify(doc), stderr: '' })
    const { answer, dispatch, orca, storage } = await run(t)
    const logs = t.worker.logs
    assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 400))
    if (!answer.ok) return
    assert.equal(answer.run.terminal, 'term_567f4a07-6976-4bb0-9e94-18eb922c8adb')
    assert.deepEqual(answer.run.prompt, { delivery: outcome ? 'submit' : null, outcome, confirmed: false })
    // The agent is running: its terminal stays open and Dispatch keeps the task started as the agent.
    assert.ok(!orca.some((c) => c.startsWith('terminal close') || c.startsWith('worktree rm')), orca.join('\n'))
    assert.ok(!dispatch.some((c) => c.startsWith('unassign') || c.startsWith('workspace remove')), dispatch.join('\n'))
    assert.ok(answer.board, 'the board is read again')
    const runs = storage.runs as Record<string, { prompt: { confirmed: boolean } }>
    assert.equal(runs[`${t.dir}\nDE-01`]?.prompt.confirmed, false, 'the run is kept for DO-08')
    assert.ok(
      logs.some((l) => l.includes(`brief is not confirmed (prompt outcome: ${outcome ?? 'none'}`)),
      `the outcome is logged: ${logs.join(' | ')}`
    )
  })
}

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
  await orcaAnswerWith(t.box, 'agent_launch', RUN_ORCA.agent_launch_bad_worktree)
  await answerWith(t.dir, 'unassign', localize(RUN_DISPATCH.unassign_not_assigned, t.root))
  await answerWith(t.dir, 'workspace_remove', localize(RUN_DISPATCH.remove_doing, t.root))
  await orcaAnswerWith(t.box, 'worktree_rm', localize(RUN_ORCA.worktree_rm_dirty, t.root))
  const { answer } = await run(t)
  const f = failed(answer)
  assert.deepEqual(
    f.rollback.map((s) => [s.step, s.ok, s.message]),
    [
      ['unassign', false, 'Could not unassign DE-01: Task DE-01 is not assigned'],
      ['unadopt', false, "Could not remove Dispatch's workspace record DE-01: Workspace task DE-01 is doing; use --force to remove"],
      ['remove-worktree', false, `Could not remove the worktree ${t.wtPath}: Failed to delete worktree at ${t.root}/workspaces/repo/claude-DE-01. ?? untracked.txt`]
    ]
  )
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
