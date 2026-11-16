// Runs the spike worker over a mock host. child_process is real here (Node), so this only
// proves the worker module loads and its handlers answer; the real proof is `dev request`.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

test('spike.env answers and records events', async () => {
  const host = mockHost({})
  const worker = await mountWorker(main, { host })
  const env = (await worker.request('spike.env')) as { cwd: string; probes: { cmd: string }[] }
  assert.equal(typeof env.cwd, 'string')
  assert.equal(env.probes.length, 6)
  await worker.emit('agent.status.changed', { workspaceId: null, paneKey: 'p', state: 'done', receivedAt: 1 })
  const events = (await worker.request('spike.events')) as unknown[]
  assert.equal(events.length, 1)
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})
