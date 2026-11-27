// ST-04: the worker's `setup.check` over the stub binaries (src/test-stubs.ts): the dispatch probes
// answered as a recorded build did, doctor on the bound board, the stub orca and a stub gh. The
// results are cached until a setting changes or the panel forces a run.
import { settings } from 'orca'
import { afterEach, assert, mockHost, mount, mountWorker, test } from 'orca/testing'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import * as main from './worker.ts'
import { DOCTOR } from './fixtures-doctor.ts'
import { HARNESS_ORCA, type HarnessScenario } from './fixtures-harnesses.ts'
import { SKILLS } from './fixtures-skills.ts'
import { SETUP_DISPATCH, type SetupBuild } from './fixtures-setup.ts'
import { SETUP_GH } from './fixtures-setup-cli.ts'
import type { HarnessList, SetupCheckView, SetupReport } from './protocol.ts'
import { answerWith, ghStub, orcaAnswerWith, probeAnswers, repoRow, sandbox, writeBoard, type Sandbox } from './test-stubs.ts'

const REPO_ID = '2095c085-d1ae-479e-b9f7-d66d2d4c40bf'

// Each test points the worker at its own gh stub; put the default back so no later test runs it.
afterEach(() => {
  main.setupTesting.ghBin = 'gh'
})

async function world(
  build: SetupBuild,
  auth: 'json_logged_in' | 'json_logged_out' = 'json_logged_in',
  harnesses: HarnessScenario = 'installed'
) {
  const box = await sandbox()
  const runs = SETUP_DISPATCH[build]
  await probeAnswers(box, {
    '--version': runs.version,
    status: runs.json_reads,
    start: runs.json_mutations,
    'task_--help': runs.issue_links,
    'workspace_--help': runs.workspace_adopt,
    skills_list: SKILLS.list_no_board
  })
  main.setupTesting.ghBin = await ghStub(box, SETUP_GH.version, SETUP_GH[auth])
  const board = path.join(box.root, 'board')
  const repo = path.join(box.root, 'repo')
  await writeBoard(board, repo)
  await writeFile(path.join(board, 'CLAUDE.md'), '')
  await answerWith(board, 'doctor_--json', DOCTOR.no_instructions)
  await answerWith(board, 'skills_list', SKILLS.list_global)
  await box.orcaAnswers({ repos: [repoRow(REPO_ID, repo, 'PabloMoralesEscandon/dispatch-orca')] })
  await orcaAnswerWith(box, 'agent_installed', HARNESS_ORCA[harnesses])
  const host = mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca } })
  const worker = await mountWorker(main, { host })
  return { box, board, repo, host, worker }
}

const probes = async (box: Sandbox) => (await box.dispatchCalls()).filter((c) => !c.includes('doctor') && !c.includes('skills')).length
const skillsCalls = async (box: Sandbox) => (await box.dispatchCalls()).filter((c) => c.includes('| skills '))
const doctors = async (box: Sandbox) => (await box.dispatchCalls()).filter((c) => c.includes('doctor')).length
const harnessCalls = async (box: Sandbox) => (await box.orcaCalls()).filter((c) => c.startsWith('agent installed'))
const ghCalls = async (box: Sandbox) => (await readFile(path.join(box.root, 'gh-calls.log'), 'utf8').catch(() => '')).split('\x1e\n').filter(Boolean)
const check = (r: SetupReport, id: SetupCheckView['id']) => r.checks.find((c) => c.id === id) as SetupCheckView

test('setup.check reports every check from the stubs, and an old build turns actions off', async () => {
  const { box, board, worker } = await world('issue_links', 'json_logged_out')
  const r = (await worker.request('setup.check', { dir: board })) as SetupReport
  assert.deepEqual(
    r.checks.map((c) => [c.id, c.status]),
    [['dispatch', 'fail'], ['board', 'warn'], ['skills', 'ok'], ['orca', 'ok'], ['harnesses', 'ok'], ['gh', 'warn']]
  )
  assert.equal(r.ok, false)
  assert.equal(r.dir, board)
  assert.ok(r.blocked.actions && r.blocked.run && r.blocked.issues)
  assert.deepEqual(r.checks[1].problems.map((p) => p.cause), ['AGENTS.md missing in workflow directory'], 'CLAUDE.md is there')
  assert.equal(r.checks[3].summary, 'orca 1.4.256')
  assert.equal(check(r, 'harnesses').summary, 'Claude (default), Claude Agent Teams, Codex, Antigravity, Cursor')
  // Probes run in a fresh directory, never the board; doctor and the skills list run in the board.
  const calls = await box.dispatchCalls()
  assert.ok(calls.filter((c) => !c.includes('doctor') && !c.includes('skills')).every((c) => !c.startsWith(`${board} |`)))
  assert.ok(calls.includes(`${board} | doctor --json`))
  assert.ok(calls.includes(`${board} | skills list --json`))
  assert.deepEqual(await ghCalls(box), ['--version', 'auth status --json hosts'])
  await worker.deactivate()
})

test('results are cached until forced or a setting changes', async () => {
  const { box, board, host, worker } = await world('master')
  const first = (await worker.request('setup.check', { dir: board })) as SetupReport
  assert.equal(first.checks[0].status, 'ok')
  const p = await probes(box)
  assert.equal(p, 5, '--version and four feature probes')
  assert.equal(await doctors(box), 1)

  await worker.request('setup.check', { dir: board })
  assert.equal(await probes(box), 5, 'cached')
  assert.equal(await doctors(box), 1)
  assert.equal((await ghCalls(box)).length, 2)

  await worker.request('setup.check', { dir: board, force: true })
  assert.equal(await probes(box), 10, 'forced')
  assert.equal(await doctors(box), 2)
  assert.equal((await ghCalls(box)).length, 4)

  // A setting changed: the worker drops what it cached and tells panels, which ask again.
  const panel = await mount(() => null, { host })
  await settings.set('orcaPath', box.orca)
  assert.ok(worker.posts.some((p) => p.event === 'board.changed'))
  await worker.request('setup.check', { dir: board })
  assert.equal(await probes(box), 15, 'run again after the settings change')
  await panel.unmount()
  await worker.deactivate()
})

test('no board: doctor does not run, and a missing dispatch skips it', async () => {
  const { box, worker } = await world('master')
  const r = (await worker.request('setup.check', { dir: null })) as SetupReport
  assert.equal(r.checks[1].status, 'skip')
  assert.equal(await doctors(box), 0)
  await worker.deactivate()
})

// ---------------------------------------------------------------------------------- ST-05 skills

test('skills: listed in the board; with no board, in a fresh directory for the global copies', async () => {
  const { box, board, worker } = await world('master')
  const r = (await worker.request('setup.check', { dir: board })) as SetupReport
  assert.equal(r.checks[2].status, 'ok')
  assert.equal(r.checks[2].summary, 'Installed globally for claude and codex (dispatch 0.1.0)')
  const n = (await worker.request('setup.check', { dir: null })) as SetupReport
  assert.equal(n.checks[2].status, 'ok')
  assert.ok(n.checks[2].details.includes('No board bound: only global skills were checked.'))
  const calls = await skillsCalls(box)
  assert.equal(calls.length, 2)
  assert.equal(calls[0], `${board} | skills list --json`)
  assert.ok(!calls[1].startsWith(`${board} |`) && !calls[1].startsWith(`${box.root} |`), 'a temp directory')
  await worker.deactivate()
})

test('board-only skills: setup.skills installs globally per runner, never with --force, and drops the cached list', async () => {
  const { box, board, worker } = await world('master')
  await answerWith(board, 'skills_list', SKILLS.list_current)
  const before = (await worker.request('setup.check', { dir: board })) as SetupReport
  assert.equal(before.checks[2].status, 'warn', 'project copies alone do not reach agents in worktrees')
  await answerWith(board, 'skills_install', SKILLS.install_global_board)
  await answerWith(board, 'skills_list', SKILLS.list_global)
  const answer = await worker.request('setup.skills', { dir: board, action: 'install', runners: ['claude', 'codex', 'opencode', 'claude'] })
  assert.deepEqual(answer, { ok: true, message: 'Installed skills for claude and codex globally: 6 installed.', warnings: [] })
  const installs = (await skillsCalls(box)).filter((c) => c.includes('install'))
  assert.deepEqual(
    installs,
    [`${board} | skills install --json --runner claude --global`, `${board} | skills install --json --runner codex --global`],
    'global even with a board bound; only Run with agent’s runners, once each'
  )
  const after = (await worker.request('setup.check', { dir: board })) as SetupReport
  assert.equal(after.checks[2].status, 'ok', 'listed again')
  assert.equal(await probes(box), 5, 'the other checks stayed cached')
  await worker.deactivate()
})

test('setup.skills without a board installs globally too; update and kept copies are reported', async () => {
  const { box, board, worker } = await world('master')
  await answerWith(await box.dir('probe-answers'), 'skills_install', SKILLS.install_global)
  const global = await worker.request('setup.skills', { dir: null, action: 'install', runners: ['claude'] })
  assert.equal(global.ok, true)
  assert.match(global.message, /^Installed skills for claude globally: 9 installed\.$/)
  assert.ok((await skillsCalls(box)).some((c) => c.endsWith('| skills install --json --runner claude --global')))

  await answerWith(board, 'skills_update', SKILLS.update_global)
  const update = await worker.request('setup.skills', { dir: board, action: 'update', runners: ['claude'] })
  assert.equal(update.message, `Updated skills for claude globally and in ${board}: 3 updated, 3 unchanged.`)
  assert.ok((await skillsCalls(box)).includes(`${board} | skills update --json --runner claude`), 'run in the board, so it covers both scopes')
  await answerWith(board, 'skills_install', SKILLS.install_modified)
  const kept = await worker.request('setup.skills', { dir: board, action: 'install', runners: ['claude'] })
  assert.equal(kept.ok, true)
  assert.match(kept.warnings[0], /^kept \.claude\/skills\/dispatch-work: it was edited/)
  await worker.deactivate()
})

test('setup.skills refuses an unknown action or no runner, and reports a refusal from dispatch', async () => {
  const { box, board, worker } = await world('master')
  assert.equal((await worker.request('setup.skills', { dir: board, action: 'remove' as 'install', runners: ['claude'] })).ok, false)
  assert.equal((await worker.request('setup.skills', { dir: board, action: 'install', runners: ['opencode'] })).ok, false)
  assert.deepEqual(await skillsCalls(box), [])
  await answerWith(board, 'skills_install', SKILLS.old)
  const old = await worker.request('setup.skills', { dir: board, action: 'install', runners: ['claude', 'codex'] })
  assert.equal(old.ok, false)
  assert.match(old.message, /^dispatch skills install --json --runner claude --global: This dispatch build has no skills command \(PabloMoralesEscandon\/Dispatch#22\)/)
  assert.equal((await skillsCalls(box)).length, 1, 'stops at the first refusal')
  await worker.deactivate()
})

// ------------------------------------------------------------------------------- ST-06 harnesses

test('harnesses: listed for the repo worktree when repoId is given, or this host without one', async () => {
  const { box, board, repo, worker } = await world('master')
  const forRepo = (await worker.request('setup.check', { dir: board, repoId: REPO_ID })) as SetupReport
  const hRepo = check(forRepo, 'harnesses')
  assert.equal(hRepo.status, 'ok')
  assert.equal(hRepo.summary, 'Claude (default), Claude Agent Teams, Codex, Antigravity, Cursor')
  assert.equal(hRepo.details.includes('Listed for this host.'), false)

  const forHost = (await worker.request('setup.check', { dir: null })) as SetupReport
  const hHost = check(forHost, 'harnesses')
  assert.equal(hHost.status, 'ok')
  assert.ok(hHost.details.includes('Listed for this host.'))

  assert.deepEqual(await harnessCalls(box), [
    `agent installed --worktree id:${REPO_ID}::${repo} --json`,
    'agent installed --json'
  ])
  await worker.deactivate()
})

test('harnesses: shares cache with agents.installed and refreshes on force or settings change', async () => {
  const { box, board, host, worker } = await world('master')
  await worker.request('setup.check', { dir: board, repoId: REPO_ID })
  const list = (await worker.request('agents.installed', { repoId: REPO_ID })) as HarnessList
  assert.equal(list.source, 'orca')
  assert.equal((await harnessCalls(box)).length, 1, 'agents.installed reuses setup.check cache')

  // Forcing setup.check refreshes HarnessCache too.
  await orcaAnswerWith(box, 'agent_installed', HARNESS_ORCA.installed_some_off)
  const forcedSetup = (await worker.request('setup.check', { dir: board, repoId: REPO_ID, force: true })) as SetupReport
  assert.equal(check(forcedSetup, 'harnesses').summary, 'Claude (default), Claude Agent Teams, Codex')
  const afterForce = (await worker.request('agents.installed', { repoId: REPO_ID })) as HarnessList
  assert.deepEqual(afterForce.harnesses.map((h) => h.id), ['claude', 'claude-agent-teams', 'codex'])
  assert.equal((await harnessCalls(box)).length, 2)

  // Forcing agents.installed clears setup's harness cache without re-running dispatch probes.
  const probesBefore = await probes(box)
  await orcaAnswerWith(box, 'agent_installed', HARNESS_ORCA.installed)
  await worker.request('agents.installed', { repoId: REPO_ID, force: true })
  const updatedSetup = (await worker.request('setup.check', { dir: board, repoId: REPO_ID })) as SetupReport
  assert.equal(check(updatedSetup, 'harnesses').summary, 'Claude (default), Claude Agent Teams, Codex, Antigravity, Cursor')
  assert.equal((await harnessCalls(box)).length, 3, 'setup.check reuses forced agents.installed cache')
  assert.equal(await probes(box), probesBefore, 'dispatch probes stayed cached')

  // Settings change clears both caches.
  const panel = await mount(() => null, { host })
  await settings.set('orcaPath', box.orca)
  await worker.request('setup.check', { dir: board, repoId: REPO_ID })
  assert.equal((await harnessCalls(box)).length, 4)
  await panel.unmount()
  await worker.deactivate()
})

test('harnesses: old Orca and failed command warn in setup.check; missing orca skips harnesses', async () => {
  const old = await world('master', 'json_logged_in', 'missing_command')
  const oldReport = (await old.worker.request('setup.check', { dir: old.board, repoId: REPO_ID })) as SetupReport
  assert.equal(check(oldReport, 'harnesses').status, 'warn')
  assert.match(check(oldReport, 'harnesses').summary, /1\.4\.263/)
  assert.deepEqual(oldReport.blocked, {})
  await old.worker.deactivate()

  const failed = await world('master', 'json_logged_in', 'selector_not_found')
  const failedReport = (await failed.worker.request('setup.check', { dir: failed.board, repoId: REPO_ID })) as SetupReport
  assert.equal(check(failedReport, 'harnesses').status, 'warn')
  assert.equal(check(failedReport, 'harnesses').summary, 'Could not list harnesses from Orca')
  assert.match(check(failedReport, 'harnesses').problems[0].cause, /selector_not_found/)
  await failed.worker.deactivate()

  const box = await sandbox()
  const runs = SETUP_DISPATCH.master
  await probeAnswers(box, {
    '--version': runs.version,
    status: runs.json_reads,
    start: runs.json_mutations,
    'task_--help': runs.issue_links,
    'workspace_--help': runs.workspace_adopt,
    skills_list: SKILLS.list_no_board
  })
  main.setupTesting.ghBin = await ghStub(box, SETUP_GH.version, SETUP_GH.json_logged_in)
  const missingOrcaWorker = await mountWorker(main, {
    host: mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: path.join(box.root, 'no-such-orca') } })
  })
  const missingReport = (await missingOrcaWorker.request('setup.check', { dir: null, repoId: REPO_ID })) as SetupReport
  assert.equal(check(missingReport, 'orca').status, 'fail')
  assert.equal(check(missingReport, 'harnesses').status, 'skip')
  assert.deepEqual(await harnessCalls(box), [])
  await missingOrcaWorker.deactivate()
})

// ------------------------------------------------------------------------------- AG-07 pre-run skills

test('task.skills refreshes Setup’s skills cache on checked results, without caching transient errors', async () => {
  const { box, board, worker } = await world('master')
  const initial = (await worker.request('setup.check', { dir: board })) as SetupReport
  assert.equal(initial.runnerSkills?.claude.status, 'present')
  assert.equal((await skillsCalls(box)).length, 1)

  // Skills became outdated outside the panel: task.skills sees it fresh and updates Setup's cache.
  await answerWith(board, 'skills_list', SKILLS.list_outdated_global)
  const preRun = await worker.request('task.skills', { dir: board, agent: 'claude' })
  assert.equal(preRun.status, 'outdated')
  assert.equal((await skillsCalls(box)).length, 2)

  const after = (await worker.request('setup.check', { dir: board })) as SetupReport
  assert.equal(after.runnerSkills?.claude.status, 'outdated')
  assert.equal((await skillsCalls(box)).length, 2, 'setup.check reused the fresh skills check without listing again')

  // A transient error from task.skills does not overwrite Setup's cached skills result.
  await answerWith(board, 'skills_list', SKILLS.install_no_board)
  const errored = await worker.request('task.skills', { dir: board, agent: 'claude' })
  assert.equal(errored.status, 'error')
  const stillCached = (await worker.request('setup.check', { dir: board })) as SetupReport
  assert.equal(stillCached.runnerSkills?.claude.status, 'outdated')
  assert.equal((await skillsCalls(box)).length, 3)
  await worker.deactivate()
})
