// ST-04: the worker's `setup.check` over the stub binaries (src/test-stubs.ts): the dispatch probes
// answered as a recorded build did, doctor on the bound board, the stub orca and a stub gh. The
// results are cached until a setting changes or the panel forces a run.
import { settings } from 'orca'
import { afterEach, assert, mockHost, mount, mountWorker, test } from 'orca/testing'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import * as main from './worker.ts'
import { DOCTOR } from './fixtures-doctor.ts'
import { SETUP_DISPATCH, type SetupBuild } from './fixtures-setup.ts'
import { SETUP_GH } from './fixtures-setup-cli.ts'
import type { SetupReport } from './protocol.ts'
import { answerWith, ghStub, probeAnswers, sandbox, writeBoard, type Sandbox } from './test-stubs.ts'

// Each test points the worker at its own gh stub; put the default back so no later test runs it.
afterEach(() => {
  main.setupTesting.ghBin = 'gh'
})

async function world(build: SetupBuild, auth: 'json_logged_in' | 'json_logged_out' = 'json_logged_in') {
  const box = await sandbox()
  const runs = SETUP_DISPATCH[build]
  await probeAnswers(box, {
    '--version': runs.version,
    status: runs.json_reads,
    start: runs.json_mutations,
    'task_--help': runs.issue_links,
    'workspace_--help': runs.workspace_adopt
  })
  main.setupTesting.ghBin = await ghStub(box, SETUP_GH.version, SETUP_GH[auth])
  const board = path.join(box.root, 'board')
  await writeBoard(board, path.join(box.root, 'repo'))
  await writeFile(path.join(board, 'CLAUDE.md'), '')
  await answerWith(board, 'doctor_--json', DOCTOR.no_instructions)
  const host = mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca } })
  const worker = await mountWorker(main, { host })
  return { box, board, host, worker }
}

const probes = async (box: Sandbox) => (await box.dispatchCalls()).filter((c) => !c.includes('doctor')).length
const doctors = async (box: Sandbox) => (await box.dispatchCalls()).filter((c) => c.includes('doctor')).length
const ghCalls = async (box: Sandbox) => (await readFile(path.join(box.root, 'gh-calls.log'), 'utf8').catch(() => '')).split('\x1e\n').filter(Boolean)

test('setup.check reports every check from the stubs, and an old build turns actions off', async () => {
  const { box, board, worker } = await world('issue_links', 'json_logged_out')
  const r = (await worker.request('setup.check', { dir: board })) as SetupReport
  assert.deepEqual(r.checks.map((c) => [c.id, c.status]), [['dispatch', 'fail'], ['board', 'warn'], ['orca', 'ok'], ['gh', 'warn']])
  assert.equal(r.ok, false)
  assert.equal(r.dir, board)
  assert.ok(r.blocked.actions && r.blocked.run && r.blocked.issues)
  assert.deepEqual(r.checks[1].problems.map((p) => p.cause), ['AGENTS.md missing in workflow directory'], 'CLAUDE.md is there')
  assert.equal(r.checks[2].summary, 'orca 1.4.256')
  // Probes run in a fresh directory, never the board; doctor runs in the board.
  const calls = await box.dispatchCalls()
  assert.ok(calls.filter((c) => !c.includes('doctor')).every((c) => !c.startsWith(`${board} |`)))
  assert.ok(calls.includes(`${board} | doctor --json`))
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
