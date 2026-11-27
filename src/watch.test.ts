// The dispatch.json watcher on its own: what counts as a change, and letting idle boards go.
import { assert, test } from 'orca/testing'
import { mkdtemp, realpath, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { BoardWatchers, boardStamp, type WatchFn, type WatchListener, type WatchTimers } from './watch.ts'

async function boardDir() {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(), 'dispatch-orca-watch-')))
  await writeFile(path.join(dir, 'dispatch.json'), '{}')
  return dir
}

function fakeClock() {
  let now = 0
  let nextId = 1
  const pending = new Map<number, { at: number; fn: () => void }>()
  const timers: WatchTimers = {
    setTimeout(fn, ms) {
      const id = nextId++
      pending.set(id, { at: now + ms, fn })
      return id
    },
    clearTimeout(id) {
      pending.delete(id as number)
    }
  }
  return {
    now: () => now,
    timers,
    pendingCount: () => pending.size,
    advance(ms: number) {
      const target = now + ms
      for (;;) {
        let next: [number, { at: number; fn: () => void }] | null = null
        for (const entry of pending.entries()) {
          if (entry[1].at <= target && (!next || entry[1].at < next[1].at)) next = entry
        }
        if (!next) break
        const [id, { at, fn }] = next
        pending.delete(id)
        now = at
        fn()
      }
      now = target
    }
  }
}

function fakeWatchSource() {
  const watchers = new Map<
    string,
    {
      listener: WatchListener
      options: { persistent?: boolean }
      closed: boolean
    }
  >()
  const watch: WatchFn = (dir, options, listener) => {
    const state = { listener, options, closed: false }
    watchers.set(dir, state)
    const handle = {
      close() {
        state.closed = true
      },
      on() {
        return handle
      }
    }
    return handle
  }
  return {
    watch,
    emit(dir: string, event: 'rename' | 'change', filename: string | null, opts?: { allowClosed?: boolean }) {
      const state = watchers.get(dir)
      if (!state || (!opts?.allowClosed && state.closed)) throw new Error(`no active watcher for ${dir}`)
      state.listener(event, filename)
    },
    isClosed: (dir: string) => watchers.get(dir)?.closed ?? false,
    options: (dir: string) => watchers.get(dir)?.options
  }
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
  const changes: { dir: string; stamp: string | null }[] = []
  const clock = fakeClock()
  const fsEvents = fakeWatchSource()
  const stamps: Promise<string | null>[] = []
  let stampCalls = 0
  const flushStamps = async () => {
    while (stamps.length > 0) await Promise.all(stamps.splice(0))
  }

  const w = new BoardWatchers({
    onChange: (d, stamp) => changes.push({ dir: d, stamp }),
    debounceMs: 100,
    now: clock.now,
    watch: fsEvents.watch,
    timers: clock.timers,
    stamp: (d) => {
      stampCalls++
      const p = boardStamp(d)
      stamps.push(p)
      return p
    }
  })
  w.arm(dir, await boardStamp(dir))
  assert.deepEqual(fsEvents.options(dir), { persistent: false })

  // Unrelated files are ignored before scheduling a debounce check.
  await writeFile(path.join(dir, 'dispatch.log'), 'line\n')
  fsEvents.emit(dir, 'rename', 'dispatch.log')
  await writeFile(path.join(dir, 'AGENTS.md'), '#')
  fsEvents.emit(dir, 'change', 'AGENTS.md')
  assert.equal(clock.pendingCount(), 0)
  clock.advance(300)
  await flushStamps()
  assert.equal(stampCalls, 0)
  assert.deepEqual(changes, [])

  // Lock-file churn matches the dispatch.json prefix, but an unchanged stamp is not a change.
  await writeFile(path.join(dir, 'dispatch.json.lock'), '')
  fsEvents.emit(dir, 'rename', 'dispatch.json.lock')
  clock.advance(100)
  await flushStamps()
  assert.equal(stampCalls, 1)
  assert.deepEqual(changes, [])

  // A burst of writes/events within the debounce window collapses into one stat and one change.
  const eventNames: (string | null)[] = ['dispatch.json.tmp.1', 'dispatch.json', null]
  for (let i = 0; i < 3; i++) {
    await writeFile(path.join(dir, 'dispatch.json'), `{"n":${i}}`)
    fsEvents.emit(dir, 'change', eventNames[i])
    clock.advance(50)
  }
  await flushStamps()
  assert.equal(stampCalls, 1, 'debounce has not fired while events keep arriving within debounceMs')
  assert.deepEqual(changes, [])

  clock.advance(50)
  await flushStamps()
  const settledStamp = await boardStamp(dir)
  assert.equal(stampCalls, 2)
  assert.deepEqual(changes, [{ dir, stamp: settledStamp }])

  clock.advance(300)
  await flushStamps()
  assert.equal(stampCalls, 2)
  assert.deepEqual(changes, [{ dir, stamp: settledStamp }])

  // Closing cancels any pending debounce timer, closes the watcher, and ignores late events.
  await writeFile(path.join(dir, 'dispatch.json'), '{"n":999}')
  fsEvents.emit(dir, 'change', 'dispatch.json')
  assert.equal(clock.pendingCount(), 1)
  w.closeAll()
  assert.equal(clock.pendingCount(), 0)
  assert.equal(fsEvents.isClosed(dir), true)
  fsEvents.emit(dir, 'change', 'dispatch.json', { allowClosed: true })
  assert.equal(clock.pendingCount(), 0, 'late events after close do not schedule a dangling timer')
  clock.advance(300)
  await flushStamps()
  assert.equal(stampCalls, 2)
  assert.deepEqual(changes, [{ dir, stamp: settledStamp }])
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
