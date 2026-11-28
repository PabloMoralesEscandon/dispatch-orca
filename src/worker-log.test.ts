// Worker tests for `board.log` (LG-01): runs src/worker.ts against the stub `dispatch` answering
// with recorded `dispatch log --json` runs (src/fixtures-log.ts).
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker.ts'
import { LOG_RUNS } from './fixtures-log.ts'
import type { LogAnswer } from './protocol.ts'
import { answerWith, sandbox, writeBoard } from './test-stubs.ts'

async function readLog(run: keyof typeof LOG_RUNS | { code: number; stdout: string; stderr: string }, filters: unknown) {
  const box = await sandbox()
  const dir = await box.dir('board')
  await writeBoard(dir, await box.dir('board', 'repo'))
  await answerWith(dir, 'log', typeof run === 'string' ? LOG_RUNS[run] : run)
  const worker = await mountWorker(main, { host: mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca } }) })
  const answer = (await worker.request('board.log', { dir, filters } as never)) as LogAnswer
  await worker.deactivate()
  return { answer, calls: await box.dispatchCalls(), dir }
}

test('board.log runs dispatch log with the filters set and answers records newest first', async () => {
  const { answer, calls, dir } = await readLog('task', { task: 'DE-01', actor: '', agent: '', workspace: '' })
  assert.deepEqual(calls, [`${dir} | log --task DE-01 --limit 200 --json`])
  assert.equal(answer.ok, true, JSON.stringify(answer))
  if (!answer.ok) return
  assert.deepEqual(answer.data.filters, { task: 'DE-01', actor: '', agent: '', workspace: '' })
  assert.deepEqual(answer.data.records.map((r) => r.line), [7, 6, 5, 3])
  assert.deepEqual([answer.data.total, answer.data.matched, answer.data.skipped], [7, 4, 0])
  assert.equal(answer.data.dir, dir)
  assert.equal(typeof answer.data.stamp, 'string')
})

test('board.log never passes a value Dispatch would read as an option', async () => {
  const { calls, dir } = await readLog('all', { task: '--json', actor: 'codex', agent: ' x', workspace: 3 })
  assert.deepEqual(calls, [`${dir} | log --actor codex --limit 200 --json`])
})

test('board.log reports skipped lines and Dispatch refusals', async () => {
  const skipped = await readLog('skipped', undefined)
  assert.equal(skipped.answer.ok, true)
  if (skipped.answer.ok) {
    assert.equal(skipped.answer.data.skipped, 1)
    assert.deepEqual(skipped.answer.data.warnings, ['skipped 1 malformed line in dispatch.log, first at line 8'])
  }
  const usage = await readLog('usage', {})
  assert.equal(usage.answer.ok, false)
  if (!usage.answer.ok) assert.equal(usage.answer.error.code, 'usage')
})

test('board.log says to update Dispatch when the build has no log command', async () => {
  const { answer } = await readLog({ code: 1, stdout: '', stderr: 'Unknown Dispatch command: log\n' }, {})
  assert.equal(answer.ok, false)
  if (!answer.ok) {
    assert.equal(answer.error.code, 'json_unsupported')
    assert.ok(answer.error.message.includes('log --json'))
  }
})

test('board.log refuses a relative board directory without running dispatch', async () => {
  const box = await sandbox()
  const worker = await mountWorker(main, { host: mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca } }) })
  const answer = (await worker.request('board.log', { dir: 'board', filters: {} } as never)) as LogAnswer
  await worker.deactivate()
  assert.equal(answer.ok, false)
  assert.deepEqual(await box.dispatchCalls(), [])
})
