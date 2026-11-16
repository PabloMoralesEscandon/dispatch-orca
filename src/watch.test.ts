// The dispatch.json watcher on its own: what counts as a change, and letting idle boards go.
import { assert, test } from 'orca/testing'
import { mkdtemp, realpath, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { BoardWatchers, boardStamp } from './watch.ts'

async function boardDir() {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(), 'dispatch-orca-watch-')))
  await writeFile(path.join(dir, 'dispatch.json'), '{}')
  return dir
}

async function until(check: () => boolean, ms = 4000) {
  const end = Date.now() + ms
  while (Date.now() < end && !check()) await new Promise((r) => setTimeout(r, 25))
  return check()
}

test('the stamp changes with each save and is null without dispatch.json', async () => {
  const dir = await boardDir()
  const before = await boardStamp(dir)
  await writeFile(path.join(dir, 'x.tmp'), '{"a":1}')
  await rename(path.join(dir, 'x.tmp'), path.join(dir, 'dispatch.json'))
  assert.notEqual(await boardStamp(dir), before)
  assert.equal(await boardStamp(path.join(dir, 'nope')), null)
})

test('a burst of events is one change; other files are not changes', async () => {
  const dir = await boardDir()
  const changes: string[] = []
  const w = new BoardWatchers({ onChange: (d) => changes.push(d), debounceMs: 100 })
  w.arm(dir, await boardStamp(dir))
  await writeFile(path.join(dir, 'dispatch.log'), 'line\n')
  await writeFile(path.join(dir, 'AGENTS.md'), '#')
  for (let i = 0; i < 3; i++) await writeFile(path.join(dir, 'dispatch.json'), `{"n":${i}}`)
  assert.ok(await until(() => changes.length > 0))
  await new Promise((r) => setTimeout(r, 300))
  assert.deepEqual(changes, [dir])
  w.closeAll()
})

test('a board nobody re-arms within idleMs is unwatched; a missing directory is skipped', async () => {
  let now = 1_000
  const logs: string[] = []
  const w = new BoardWatchers({ onChange: () => {}, idleMs: 100, now: () => now, log: (m) => logs.push(m) })
  const a = await boardDir()
  const b = await boardDir()
  w.arm(a)
  now += 50
  w.arm(b)
  now += 60
  w.sweep()
  assert.deepEqual(w.dirs(), [b])
  w.arm(path.join(a, 'missing'))
  assert.deepEqual(w.dirs(), [b])
  assert.equal(logs.length, 1)
  w.closeAll()
  assert.deepEqual(w.dirs(), [])
})
