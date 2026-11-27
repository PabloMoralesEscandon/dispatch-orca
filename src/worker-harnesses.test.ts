// AG-08: `agents.installed` through the worker, with the stub orca replaying recorded
// `orca agent installed` runs (src/fixtures-harnesses.ts). The list is cached per repo until a
// setting changes or the panel forces it (Refresh), and falls back to claude and codex with a reason.
import { settings } from 'orca'
import { assert, mockHost, mount, mountWorker, test } from 'orca/testing'
import * as main from './worker.ts'
import { HARNESS_ORCA, type HarnessScenario } from './fixtures-harnesses.ts'
import type { HarnessList } from './protocol.ts'
import { orcaAnswerWith, repoRow, sandbox } from './test-stubs.ts'

const REPO_ID = '2095c085-d1ae-479e-b9f7-d66d2d4c40bf'

async function world(run: HarnessScenario = 'installed') {
  const box = await sandbox()
  const repo = await box.dir('board', 'repo')
  await box.orcaAnswers({ repos: [repoRow(REPO_ID, repo, 'PabloMoralesEscandon/dispatch-orca')] })
  await orcaAnswerWith(box, 'agent_installed', HARNESS_ORCA[run])
  const host = mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca } })
  const worker = await mountWorker(main, { host })
  const installedCalls = async () => (await box.orcaCalls()).filter((c) => c.startsWith('agent installed'))
  return { box, repo, host, worker, installedCalls }
}

test('lists what Orca reports for the repo\'s own worktree', async () => {
  const { repo, worker, installedCalls } = await world()
  const list = (await worker.request('agents.installed', { repoId: REPO_ID })) as HarnessList
  assert.equal(list.source, 'orca')
  assert.deepEqual(list.harnesses.map((h) => h.id), ['claude', 'claude-agent-teams', 'codex', 'antigravity', 'cursor'])
  assert.deepEqual(list.harnesses.filter((h) => h.default).map((h) => h.id), ['claude'])
  assert.deepEqual(await installedCalls(), [`agent installed --worktree id:${REPO_ID}::${repo} --json`])
  assert.equal(list.command, `orca agent installed --worktree id:${REPO_ID}::${repo} --json`)
  await worker.deactivate()
})

test('cached until Refresh forces it or a setting changes', async () => {
  const { box, host, worker, installedCalls } = await world()
  await worker.request('agents.installed', { repoId: REPO_ID })
  await worker.request('agents.installed', { repoId: REPO_ID })
  assert.equal((await installedCalls()).length, 1, 'cached')

  // Antigravity and Cursor turned off in Orca: Refresh sees it.
  await orcaAnswerWith(box, 'agent_installed', HARNESS_ORCA.installed_some_off)
  const forced = (await worker.request('agents.installed', { repoId: REPO_ID, force: true })) as HarnessList
  assert.equal((await installedCalls()).length, 2, 'forced')
  assert.deepEqual(forced.harnesses.map((h) => h.id), ['claude', 'claude-agent-teams', 'codex'])

  await orcaAnswerWith(box, 'agent_installed', HARNESS_ORCA.installed)
  const panel = await mount(() => null, { host })
  await settings.set('orcaPath', box.orca)
  await worker.request('agents.installed', { repoId: REPO_ID })
  assert.equal((await installedCalls()).length, 3, 'listed again after the settings change')
  await panel.unmount()
  await worker.deactivate()
})

test('Orca without the command: claude and codex, saying why, and kept like any answer', async () => {
  const { worker, installedCalls } = await world('missing_command')
  const list = (await worker.request('agents.installed', { repoId: REPO_ID })) as HarnessList
  assert.equal(list.source, 'fallback')
  assert.equal(list.reason, 'unsupported')
  assert.deepEqual(list.harnesses.map((h) => h.id), ['claude', 'codex'])
  assert.match(list.message ?? '', /1\.4\.263/)
  await worker.request('agents.installed', { repoId: REPO_ID })
  assert.equal((await installedCalls()).length, 1)
  await worker.deactivate()
})

test('a failed listing falls back with Orca\'s reason', async () => {
  const { worker } = await world('selector_not_found')
  const list = (await worker.request('agents.installed', { repoId: REPO_ID })) as HarnessList
  assert.equal(list.source, 'fallback')
  assert.equal(list.reason, 'failed')
  assert.equal(list.code, 'selector_not_found')
  await worker.deactivate()
})

test('a repo Orca does not list, or a bad id, asks about this host without --worktree', async () => {
  const { worker, installedCalls } = await world()
  await worker.request('agents.installed', { repoId: 'not-a-repo' })
  await worker.request('agents.installed', { repoId: '--worktree' })
  assert.deepEqual(await installedCalls(), ['agent installed --json', 'agent installed --json'])
  assert.ok(worker.logs.some((l) => l.includes("no Orca repo not-a-repo; listing this host's agents")), worker.logs.join(' | '))
  assert.ok(worker.logs.some((l) => l.includes("no Orca repo (none given); listing this host's agents")))
  await worker.deactivate()
})
