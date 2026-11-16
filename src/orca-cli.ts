// Runs the `orca` CLI with --json (ADR 0002). The binary comes from the Orca app bundle the
// worker runs in, then PATH; the `orcaPath` setting overrides both.
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { expandHome, runProcess } from './run.ts'

export type OrcaErrorCode = 'orca_not_found' | 'orca_failed' | 'bad_output' | 'timeout' | 'cancelled'
export type OrcaError = { code: OrcaErrorCode; message: string; command: string; orcaCode?: string }
export type OrcaResult<T> = { ok: true; value: T } | { ok: false; error: OrcaError }

/**
 * `<App>.app/Contents/Frameworks/Orca Helper.app/Contents/MacOS/Orca Helper` ->
 * `<App>.app/Contents/Resources/bin/orca` when that file exists, else `orca` (PATH).
 */
export function resolveOrcaBin(
  setting: string,
  execPath: string = process.execPath,
  exists: (p: string) => boolean = existsSync
): string {
  const configured = setting.trim()
  if (configured) return expandHome(configured)
  const bundled = path.resolve(execPath, '../../../../../Resources/bin/orca')
  return exists(bundled) ? bundled : 'orca'
}

export async function runOrca<T>(
  args: readonly string[],
  { bin, timeoutMs = 30_000, signal }: { bin: string; timeoutMs?: number; signal?: AbortSignal }
): Promise<OrcaResult<T>> {
  const argv = [...args, '--json']
  const command = ['orca', ...argv].join(' ')
  // The orca CLI does not need a particular cwd, but `/` is read-only: use the home directory.
  const outcome = await runProcess(bin, argv, { cwd: homedir(), timeoutMs, signal })
  const fail = (code: OrcaErrorCode, message: string, orcaCode?: string): OrcaResult<T> => ({
    ok: false,
    error: { code, message, command, ...(orcaCode ? { orcaCode } : {}) }
  })
  switch (outcome.kind) {
    case 'cancelled':
      return fail('cancelled', 'Cancelled.')
    case 'timeout':
      return fail('timeout', 'The orca CLI did not answer in time.')
    case 'spawn_error':
      return outcome.errno === 'ENOENT' || outcome.errno === 'EACCES'
        ? fail('orca_not_found', `Could not run the orca CLI (${bin}). Set its path in Settings.`)
        : fail('orca_failed', `Could not run the orca CLI: ${outcome.message}`)
    case 'exit': {
      let doc: unknown
      try {
        doc = JSON.parse(outcome.stdout)
      } catch {
        const text = (outcome.stderr || outcome.stdout).trim()
        return fail(outcome.code === 0 ? 'bad_output' : 'orca_failed', text || 'The orca CLI did not print JSON.')
      }
      const envelope = doc as { ok?: unknown; result?: unknown; error?: { code?: unknown; message?: unknown } }
      if (envelope.ok === true) return { ok: true, value: envelope.result as T }
      const message = typeof envelope.error?.message === 'string' ? envelope.error.message : 'The orca CLI failed.'
      const code = typeof envelope.error?.code === 'string' ? envelope.error.code : undefined
      return fail('orca_failed', message, code)
    }
  }
}
