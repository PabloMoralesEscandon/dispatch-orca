// AG-08: reading `orca agent installed --json` (src/fixtures-harnesses.ts, recorded from Orca
// 1.4.278) and the claude/codex fallback when the command is missing or fails. The recorded runs go
// through the real `runOrca` on a sandbox's stub orca, so the envelope is read as the worker reads it.
import { assert, test } from 'orca/testing'
import { HARNESS_ORCA, type HarnessScenario } from './fixtures-harnesses.ts'
import {
  FALLBACK_HARNESSES,
  HarnessCache,
  harnessListFrom,
  harnessRefusal,
  isHarnessId,
  isMissingCommand,
  parseInstalledAgents,
  pickHarness,
  repoWorktreeSelector
} from './harnesses.ts'
import { runOrca } from './orca-cli.ts'
import type { HarnessList } from './protocol.ts'
import { orcaAnswerWith, sandbox } from './test-stubs.ts'

const REPO = { id: '2095c085-d1ae-479e-b9f7-d66d2d4c40bf', path: '/work/board/repo' }
const COMMAND = `orca agent installed --worktree ${repoWorktreeSelector(REPO)} --json`

async function listFrom(name: HarnessScenario): Promise<HarnessList> {
  const box = await sandbox()
  await orcaAnswerWith(box, 'agent_installed', HARNESS_ORCA[name])
  const out = await runOrca(['agent', 'installed', '--worktree', repoWorktreeSelector(REPO)], { bin: box.orca })
  return harnessListFrom(out, COMMAND, 1)
}

test('the selector is Orca\'s worktree id for the repo\'s checkout, as recorded', () => {
  assert.deepEqual(HARNESS_ORCA.installed.argv, ['agent', 'installed', '--worktree', repoWorktreeSelector(REPO), '--json'])
})

test('several harnesses: every one Orca lists, in its order, with the default marked', async () => {
  const list = await listFrom('installed')
  assert.equal(list.source, 'orca')
  assert.equal(list.reason, null)
  assert.equal(list.message, null)
  assert.equal(list.code, null)
  assert.equal(list.command, COMMAND)
  assert.deepEqual(list.harnesses, [
    { id: 'claude', name: 'Claude', default: true },
    { id: 'claude-agent-teams', name: 'Claude Agent Teams', default: false },
    { id: 'codex', name: 'Codex', default: false },
    { id: 'antigravity', name: 'Antigravity', default: false },
    { id: 'cursor', name: 'Cursor', default: false }
  ])
})

test('harnesses turned off in Orca are absent: the list is what Orca printed, nothing added', async () => {
  const list = await listFrom('installed_some_off')
  assert.equal(list.source, 'orca')
  assert.deepEqual(list.harnesses.map((h) => h.id), ['claude', 'claude-agent-teams', 'codex'])
})

test('command missing (Orca older than 1.4.263): claude and codex, saying why', async () => {
  const list = await listFrom('missing_command')
  assert.equal(list.source, 'fallback')
  assert.equal(list.reason, 'unsupported')
  assert.equal(list.code, 'invalid_argument')
  assert.deepEqual(list.harnesses, FALLBACK_HARNESSES)
  assert.match(list.message ?? '', /needs Orca 1\.4\.263 or newer/)
  assert.match(list.message ?? '', /Offering claude and codex\.$/)
  assert.equal(list.command, COMMAND)
})

test('an error: claude and codex, with Orca\'s code and message', async () => {
  const list = await listFrom('selector_not_found')
  assert.equal(list.source, 'fallback')
  assert.equal(list.reason, 'failed')
  assert.equal(list.code, 'selector_not_found')
  assert.deepEqual(list.harnesses.map((h) => h.id), ['claude', 'codex'])
  assert.equal(list.message, 'Orca could not list installed agents: selector_not_found. Offering claude and codex.')
})

test('no orca CLI, a timeout or an answer without agents fall back too', () => {
  const failed = (code: string, message: string) =>
    harnessListFrom({ ok: false, error: { code, message, command: COMMAND } }, COMMAND, 1)
  assert.equal(failed('orca_not_found', 'Could not run the orca CLI (orca).').reason, 'failed')
  assert.equal(failed('timeout', 'The orca CLI did not answer in time.').code, 'timeout')
  const bad = harnessListFrom({ ok: true, value: { running: [] } }, COMMAND, 1)
  assert.equal(bad.source, 'fallback')
  assert.equal(bad.code, 'bad_output')
})

test('only an unknown-command refusal counts as missing', () => {
  assert.ok(isMissingCommand({ code: 'orca_failed', orcaCode: 'invalid_argument', message: 'Unknown command: agent installed' }))
  assert.equal(isMissingCommand({ code: 'orca_failed', orcaCode: 'invalid_argument', message: 'Unknown flag --worktree' }), false)
  assert.equal(isMissingCommand({ code: 'orca_failed', orcaCode: 'selector_not_found', message: 'Unknown command' }), false)
  assert.equal(isMissingCommand({ code: 'timeout', message: 'Unknown command' }), false)
})

test('none installed is Orca\'s answer, not a fallback, and says so', () => {
  const list = harnessListFrom({ ok: true, value: { agents: [] } }, COMMAND, 1)
  assert.equal(list.source, 'orca')
  assert.deepEqual(list.harnesses, [])
  assert.match(list.message ?? '', /no installed agents/)
})

test('rows without a usable id, repeats and extra defaults are dropped; a missing name is the id', () => {
  const parsed = parseInstalledAgents({
    agents: [
      { id: 'pi', default: true },
      { id: 'opencode', name: '  OpenCode ', default: true },
      { id: 'pi', name: 'Pi again' },
      { id: '-rm', name: 'Flag' },
      { id: 'has space', name: 'Space' },
      { name: 'No id' },
      'claude',
      null
    ]
  })
  assert.deepEqual(parsed, [
    { id: 'pi', name: 'pi', default: true },
    { id: 'opencode', name: 'OpenCode', default: false }
  ])
  assert.equal(parseInstalledAgents({}), null)
  assert.equal(parseInstalledAgents(null), null)
  for (const ok of ['claude', 'claude-agent-teams', 'gemini_2.5']) assert.ok(isHarnessId(ok), ok)
  for (const bad of ['', '-x', 'a b', 'a/b', 'x'.repeat(65), 1, null]) assert.equal(isHarnessId(bad), false, String(bad))
})

test('the cache keeps one list per key, shares a run in flight, and forgets on force, clear or a throw', async () => {
  const cache = new HarnessCache()
  let runs = 0
  const run = async () => {
    runs++
    return harnessListFrom({ ok: true, value: { agents: [{ id: 'claude', name: 'Claude', default: true }] } }, COMMAND, runs)
  }
  const [a, b] = await Promise.all([cache.get('k', run), cache.get('k', run)])
  assert.equal(runs, 1)
  assert.equal(a, b)
  await cache.get('k', run)
  assert.equal(runs, 1, 'kept')
  await cache.get('other', run)
  assert.equal(runs, 2, 'another key')
  assert.equal((await cache.get('k', run, true)).listedAt, 3, 'forced')
  cache.clear()
  await cache.get('k', run)
  assert.equal(runs, 4, 'cleared')
  await assert.rejects(cache.get('boom', async () => Promise.reject(new Error('boom'))))
  assert.equal((await cache.get('boom', run)).listedAt, 5, 'a throw is not kept')
})

test('AG-09: the picker preselects the board\'s last choice while listed, else Orca\'s default, else the first', async () => {
  const all = (await listFrom('installed')).harnesses
  assert.equal(pickHarness(all, 'antigravity')?.id, 'antigravity')
  assert.equal(pickHarness(all, null)?.id, 'claude')
  const off = (await listFrom('installed_some_off')).harnesses
  assert.equal(pickHarness(off, 'antigravity')?.id, 'claude', 'turned off since: back to the default')
  const noDefault = all.map((h) => ({ ...h, default: false }))
  assert.equal(pickHarness(noDefault, 'gone')?.id, 'claude', 'no default: the first')
  assert.equal(pickHarness([], 'claude'), null)
})

test('AG-09: a run accepts only an id from the current list, and says what it could pick', async () => {
  const all = await listFrom('installed')
  assert.equal(harnessRefusal(all, 'cursor'), null)
  assert.equal(harnessRefusal(all, 'gemini'), 'gemini is not an agent Orca can launch here. Pick one of claude, claude-agent-teams, codex, antigravity, cursor.')
  assert.equal(harnessRefusal(all, 'Claude'), 'Claude is not an agent Orca can launch here. Pick one of claude, claude-agent-teams, codex, antigravity, cursor.', 'the id, not the display name')
  const fallback = await listFrom('missing_command')
  assert.equal(harnessRefusal(fallback, 'codex'), null)
  assert.match(harnessRefusal(fallback, 'antigravity') ?? '', /Pick one of claude, codex\.$/)
  assert.match(harnessRefusal({ ...all, harnesses: [] }, 'claude') ?? '', /^Orca reports no installed agents that can start, so claude cannot be run\./)
})
