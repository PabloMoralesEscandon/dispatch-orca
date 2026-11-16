// Runs one child process and reports how it ended, without throwing. Shared by the dispatch and
// orca CLI wrappers, which turn these outcomes into their own typed errors.
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'

export type RunOutcome =
  /** The process ran and exited (any exit code). */
  | { kind: 'exit'; code: number; stdout: string; stderr: string }
  /** The process could not start: `errno` is ENOENT (not found), EACCES (not executable), ... */
  | { kind: 'spawn_error'; errno: string; message: string }
  | { kind: 'timeout'; stdout: string; stderr: string }
  | { kind: 'cancelled' }

export type RunOptions = {
  /** Always set: the worker's own cwd is `/`, which is read-only on macOS (ADR 0001). */
  cwd: string
  timeoutMs: number
  signal?: AbortSignal
}

const MAX_BUFFER = 16 * 1024 * 1024

export function runProcess(file: string, args: readonly string[], options: RunOptions): Promise<RunOutcome> {
  if (options.signal?.aborted) return Promise.resolve({ kind: 'cancelled' })
  return new Promise((resolve) => {
    execFile(
      file,
      [...args],
      {
        cwd: options.cwd,
        timeout: options.timeoutMs,
        maxBuffer: MAX_BUFFER,
        signal: options.signal,
        encoding: 'utf8',
        windowsHide: true
      },
      (error, stdout, stderr) => {
        const out = String(stdout ?? '')
        const err = String(stderr ?? '')
        if (!error) return resolve({ kind: 'exit', code: 0, stdout: out, stderr: err })
        const e = error as NodeLikeError
        if (e.name === 'AbortError' || options.signal?.aborted) return resolve({ kind: 'cancelled' })
        if (typeof e.code === 'number') return resolve({ kind: 'exit', code: e.code, stdout: out, stderr: err })
        if (e.killed || e.signal) return resolve({ kind: 'timeout', stdout: out, stderr: err })
        resolve({ kind: 'spawn_error', errno: String(e.code ?? 'UNKNOWN'), message: e.message })
      }
    )
  })
}

type NodeLikeError = Error & { code?: number | string; killed?: boolean; signal?: string | null }

/** `~` and `~/x` expand to the home directory; anything else is returned unchanged. */
export function expandHome(p: string, home: string = homedir()): string {
  if (p === '~') return home
  if (p.startsWith('~/')) return home + p.slice(1)
  return p
}
