// Notices when dispatch.json changes on disk, for example because an agent ran `dispatch finish`
// in a terminal (ADR 0006). The worker watches each board directory a panel shows, and a panel
// re-arms the watch on a slow timer, so a directory nobody re-arms is let go.
//
// Dispatch saves by writing dispatch.json.tmp.<pid> and renaming it over dispatch.json, and every
// command, reads included, creates and removes dispatch.json.lock. So the directory is watched,
// not the file (a rename replaces the file's inode), and an event only leads to a stat: the board
// counts as changed when dispatch.json's inode, size or mtime differ from the last ones seen.
import { watch, type FSWatcher } from 'node:fs'
import { stat } from 'node:fs/promises'
import path from 'node:path'

export const BOARD_FILE = 'dispatch.json'

/** dispatch.json's identity: `<inode>:<size>:<mtimeMs>`, or null when it cannot be stat'ed. */
export async function boardStamp(dir: string): Promise<string | null> {
  try {
    const s = await stat(path.join(dir, BOARD_FILE))
    return `${s.ino}:${s.size}:${s.mtimeMs}`
  } catch {
    return null
  }
}

export type WatchListener = (event: 'rename' | 'change', filename: string | null) => void

export type WatchFn = (dir: string, options: { persistent?: boolean }, listener: WatchListener) => FSWatcher

export type WatchTimers = {
  setTimeout: (fn: () => void, ms: number) => unknown
  clearTimeout: (timer: unknown) => void
}

const defaultTimers: WatchTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>)
}

export type BoardWatchersOptions = {
  /** Called once per settled change, with the directory and dispatch.json's new stamp. */
  onChange: (dir: string, stamp: string | null) => void
  /** How long a burst of events is collected before the stat (one dispatch command makes several). */
  debounceMs?: number
  /** A directory not re-armed for this long is unwatched. */
  idleMs?: number
  now?: () => number
  log?: (message: string) => void
  /** Overrides `node:fs` `watch` (for deterministic tests). */
  watch?: WatchFn
  /** Overrides `boardStamp` (for deterministic tests). */
  stamp?: (dir: string) => Promise<string | null>
  /** Overrides `setTimeout` / `clearTimeout` for debouncing (for deterministic tests). */
  timers?: WatchTimers
}

type Entry = {
  watcher: FSWatcher | null
  /** The stamp last seen: from a board read or an earlier change. */
  known: string | null
  armedAt: number
  timer: unknown
  closed: boolean
}

export class BoardWatchers {
  private readonly entries = new Map<string, Entry>()
  private readonly debounceMs: number
  private readonly idleMs: number
  private readonly now: () => number
  private readonly watchDir: WatchFn
  private readonly readStamp: (dir: string) => Promise<string | null>
  private readonly timers: WatchTimers

  constructor(private readonly options: BoardWatchersOptions) {
    this.debounceMs = options.debounceMs ?? 150
    this.idleMs = options.idleMs ?? 120_000
    this.now = options.now ?? Date.now
    this.watchDir = options.watch ?? watch
    this.readStamp = options.stamp ?? boardStamp
    this.timers = options.timers ?? defaultTimers
  }

  /**
   * Watches `dir` (or keeps watching it) and marks it as wanted now. `known`, when given, is the
   * stamp of a read that just happened, so the read itself never counts as a change.
   */
  arm(dir: string, known?: string | null): void {
    this.sweep()
    let entry = this.entries.get(dir)
    if (!entry || entry.closed) {
      entry = { watcher: null, known: known ?? null, armedAt: this.now(), timer: null, closed: false }
      this.entries.set(dir, entry)
      this.open(dir, entry)
    }
    entry.armedAt = this.now()
    if (known !== undefined) entry.known = known
  }

  /** The directories being watched, for tests and logs. */
  dirs(): string[] {
    return [...this.entries.keys()]
  }

  /** Stops watching directories no panel re-armed within `idleMs`. */
  sweep(): void {
    const cutoff = this.now() - this.idleMs
    for (const [dir, entry] of this.entries) if (entry.armedAt < cutoff) this.close(dir)
  }

  closeAll(): void {
    for (const dir of [...this.entries.keys()]) this.close(dir)
  }

  private open(dir: string, entry: Entry): void {
    try {
      // persistent: false, so a watch never keeps the worker (or a test run) alive on its own.
      entry.watcher = this.watchDir(dir, { persistent: false }, (_event, filename) => {
        if (entry.closed) return
        if (filename && !String(filename).startsWith(BOARD_FILE)) return
        this.schedule(dir, entry)
      })
      entry.watcher.on('error', (e) => {
        this.options.log?.(`stopped watching ${dir}: ${(e as Error).message}`)
        this.close(dir)
      })
    } catch (e) {
      // A missing directory: the next arm tries again.
      this.options.log?.(`cannot watch ${dir}: ${(e as Error).message}`)
      entry.closed = true
      this.entries.delete(dir)
    }
  }

  private schedule(dir: string, entry: Entry): void {
    if (entry.timer !== null) this.timers.clearTimeout(entry.timer)
    entry.timer = this.timers.setTimeout(() => {
      entry.timer = null
      void this.check(dir, entry)
    }, this.debounceMs)
  }

  private async check(dir: string, entry: Entry): Promise<void> {
    const stamp = await this.readStamp(dir)
    if (entry.closed || stamp === entry.known) return
    entry.known = stamp
    this.options.onChange(dir, stamp)
  }

  private close(dir: string): void {
    const entry = this.entries.get(dir)
    if (!entry) return
    entry.closed = true
    if (entry.timer !== null) {
      this.timers.clearTimeout(entry.timer)
      entry.timer = null
    }
    entry.watcher?.close()
    this.entries.delete(dir)
  }
}
