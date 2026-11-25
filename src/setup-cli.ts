// Setup check for the orca and gh CLIs (ST-03, issue #21).
//
// orca: found the way the worker runs it (resolveOrcaBin: the orcaPath setting, else the CLI bundled
// with the Orca app the worker runs in, else `orca` on PATH), and its version from `orca --version`,
// which answers without a running Orca.
//
// gh: installed and logged in. The plugin itself never runs gh. Dispatch stores issue links without
// calling GitHub (ADR 0009), and Open issue goes through the browser. What needs gh is the agent a
// task is run with: the brief names the task's issue, and the agent reads it with `gh`. So a missing
// or logged-out gh turns nothing off in the panel. Setup says which issue features it affects and
// which it does not (GH_AFFECTS, GH_UNAFFECTED).
//
// `gh auth status` asks GitHub whether the token works. With `--json hosts` it always exits 0 and
// reports each account's state; builds without `--json` there refuse the flag, and then the text
// output is read instead. What each answer looks like is recorded in src/fixtures-setup-cli.ts.
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolveOrcaBin } from './orca-cli.ts'
import { runProcess, type RunOutcome } from './run.ts'
import { findOnPath } from './setup-dispatch.ts'

const PROBE_TIMEOUT_MS = 10_000
/** `gh auth status` makes a request to each host it has a token for. */
const GH_AUTH_TIMEOUT_MS = 20_000

/** One finished run: exit code and both streams. */
export type CliRun = { code: number; stdout: string; stderr: string }

/** Why a CLI could not be run at all. */
export type CliMissing = {
  code: 'not_installed' | 'not_executable' | 'failed' | 'timeout' | 'cancelled'
  message: string
}

// ---------------------------------------------------------------------------------------------- orca

/** `setting`: the orcaPath setting. `bundled`: the CLI inside the Orca app. `path`: `orca` on PATH. */
export type OrcaSource = 'setting' | 'bundled' | 'path'

/** What in the panel runs the orca CLI, so Setup can say what a missing one turns off. */
export const ORCA_NEEDS = 'finding the focused workspace’s repo and board, Create board, and Run with agent'

export type OrcaCliCheck =
  | { status: 'missing'; bin: string; source: OrcaSource; error: CliMissing }
  | {
      status: 'found'
      bin: string
      source: OrcaSource
      /** The file run: `bin` itself for a path, else the first match on PATH (null if not seen there). */
      path: string | null
      /** From `orca --version`; null when it printed something else. */
      version: string | null
    }

export type OrcaCheckOptions = {
  /** The orcaPath setting. */
  setting: string
  /** The worker's process.execPath, from which the bundled CLI is found. */
  execPath?: string
  exists?: (p: string) => boolean
  envPath?: string
  timeoutMs?: number
  signal?: AbortSignal
}

export async function checkOrcaCli(options: OrcaCheckOptions): Promise<OrcaCliCheck> {
  const { bin, source } = locateOrca(options.setting, options.execPath, options.exists)
  const outcome = await runProcess(bin, ['--version'], {
    cwd: homedir(),
    timeoutMs: options.timeoutMs ?? PROBE_TIMEOUT_MS,
    signal: options.signal
  })
  if (outcome.kind !== 'exit') return { status: 'missing', bin, source, error: notRun(outcome, 'orca', bin) }
  if (outcome.code !== 0)
    return {
      status: 'missing',
      bin,
      source,
      error: { code: 'failed', message: `${bin} --version failed (exit ${outcome.code})${firstLine(outcome)}.` }
    }
  return {
    status: 'found',
    bin,
    source,
    path: bin.includes('/') ? bin : await findOnPath(bin, options.envPath ?? process.env.PATH ?? ''),
    version: parseOrcaVersion(outcome)
  }
}

/** The orca CLI the worker runs (resolveOrcaBin) and where it came from. */
export function locateOrca(
  setting: string,
  execPath?: string,
  exists: (p: string) => boolean = existsSync
): { bin: string; source: OrcaSource } {
  const bin = resolveOrcaBin(setting, execPath, exists)
  return { bin, source: setting.trim() ? 'setting' : bin === 'orca' ? 'path' : 'bundled' }
}

/** `1.4.256` (the whole of stdout) → `1.4.256`. */
export function parseOrcaVersion(run: CliRun): string | null {
  if (run.code !== 0) return null
  const m = /^\s*v?(\d+\.\d+\.\d+\S*)\s*$/.exec(run.stdout)
  return m ? m[1] : null
}

// ------------------------------------------------------------------------------------------------ gh

/** What needs gh: only issue features, and only through the agent. */
export const GH_AFFECTS = [
  'Run with agent on a task with a linked issue: the agent reads the issue with gh'
] as const
/** Issue features that work without gh, so Setup does not suggest they are off. */
export const GH_UNAFFECTED = 'Link issue, Unlink issue, Open issue and the issue badges'

export type GhAccount = {
  host: string
  /** Empty when the token was refused before GitHub named its account. */
  login: string
  active: boolean
  state: 'success' | 'error' | 'timeout' | 'unknown'
  /** gh's reason when state is not success. */
  error?: string
}

/**
 * `logged_in`: an active account on some host works. `logged_out`: gh has no account.
 * `auth_failed`: it has accounts, but no active one works (a revoked token, or no network).
 * `unknown`: the answer was not one this recognises.
 */
export type GhAuthState = 'logged_in' | 'logged_out' | 'auth_failed' | 'unknown'

export type GhAuth = { state: GhAuthState; accounts: GhAccount[]; detail: string }

export type GhCliCheck =
  | { status: 'missing'; bin: string; error: CliMissing }
  | {
      status: 'found'
      bin: string
      path: string | null
      /** From `gh --version`. */
      version: string | null
      auth: GhAuth
      /** Logged in. */
      ok: boolean
    }

export type GhCheckOptions = {
  /** Default `gh`, looked up on PATH; the plugin has no setting for it. */
  bin?: string
  envPath?: string
  timeoutMs?: number
  signal?: AbortSignal
}

export async function checkGhCli(options: GhCheckOptions = {}): Promise<GhCliCheck> {
  const bin = options.bin ?? 'gh'
  const run = (argv: string[], timeoutMs: number) =>
    runProcess(bin, argv, { cwd: homedir(), timeoutMs: options.timeoutMs ?? timeoutMs, signal: options.signal })
  const versionRun = await run(['--version'], PROBE_TIMEOUT_MS)
  if (versionRun.kind !== 'exit') return { status: 'missing', bin, error: notRun(versionRun, 'gh', bin) }
  let authRun = await run(['auth', 'status', '--json', 'hosts'], GH_AUTH_TIMEOUT_MS)
  let auth: GhAuth | null = null
  if (authRun.kind === 'exit') {
    auth = parseGhAuthJson(authRun)
    if (!auth && refusesJson(authRun)) {
      authRun = await run(['auth', 'status'], GH_AUTH_TIMEOUT_MS)
      if (authRun.kind === 'exit') auth = parseGhAuthText(authRun)
    } else if (!auth) auth = { state: 'unknown', accounts: [], detail: unrecognised(authRun) }
  }
  if (!auth)
    auth = { state: 'unknown', accounts: [], detail: `gh auth status did not finish (${authRun.kind}).` }
  return {
    status: 'found',
    bin,
    path: bin.includes('/') ? bin : await findOnPath(bin, options.envPath ?? process.env.PATH ?? ''),
    version: parseGhVersion(versionRun),
    auth,
    ok: auth.state === 'logged_in'
  }
}

/** `gh version 2.96.0 (2026-07-02)` → `2.96.0`. */
export function parseGhVersion(run: CliRun): string | null {
  if (run.code !== 0) return null
  const m = /^gh version (\S+)/m.exec(run.stdout)
  return m ? m[1] : null
}

/** `gh auth status --json hosts`: `{hosts: {<host>: [account, …]}}`. Null when stdout is not that. */
export function parseGhAuthJson(run: CliRun): GhAuth | null {
  let doc: unknown
  try {
    doc = JSON.parse(run.stdout.trim())
  } catch {
    return null
  }
  const hosts = isObject(doc) ? doc.hosts : undefined
  if (!isObject(hosts)) return null
  const accounts: GhAccount[] = []
  for (const [host, list] of Object.entries(hosts)) {
    if (!Array.isArray(list)) continue
    for (const a of list) {
      if (!isObject(a)) continue
      const state = a.state === 'success' || a.state === 'error' || a.state === 'timeout' ? a.state : 'unknown'
      accounts.push({
        host: typeof a.host === 'string' ? a.host : host,
        login: typeof a.login === 'string' ? a.login : '',
        active: a.active === true,
        state,
        ...(typeof a.error === 'string' && a.error ? { error: a.error } : {})
      })
    }
  }
  return summarise(accounts)
}

/**
 * `gh auth status` as text, from builds without `--json` there. Logged out: "You are not logged
 * into any GitHub hosts". Per account: "✓ Logged in to <host> account <login>" (or "as <login>"
 * before gh 2.40), or "X Failed to log in to <host> …".
 */
export function parseGhAuthText(run: CliRun): GhAuth {
  const text = `${run.stdout}\n${run.stderr}`
  if (/not logged in(to)? (to )?any (GitHub )?hosts/i.test(text)) return summarise([])
  const accounts: GhAccount[] = []
  let current: GhAccount | null = null
  for (const line of text.split('\n')) {
    const ok = /Logged in to (\S+) (?:account|as) (\S+)/.exec(line)
    const bad = /Failed to log in to (\S+)(?: account (\S+))?/.exec(line)
    if (ok || bad) {
      current = ok
        ? { host: ok[1], login: ok[2], active: true, state: 'success' }
        : { host: bad![1], login: bad![2] ?? '', active: true, state: 'error', error: line.replace(/^\s*X\s*/, '').trim() }
      accounts.push(current)
      continue
    }
    const active = /- Active account: (true|false)/.exec(line)
    if (active && current) current.active = active[1] === 'true'
    else if (current?.state === 'error' && /^\s+- /.test(line) && !/Active account/.test(line))
      current.error = line.replace(/^\s+- /, '').trim()
  }
  if (!accounts.length) return { state: 'unknown', accounts, detail: unrecognised(run) }
  return summarise(accounts)
}

function summarise(accounts: GhAccount[]): GhAuth {
  if (!accounts.length) return { state: 'logged_out', accounts, detail: 'gh is not logged in to any GitHub host. Run gh auth login.' }
  const working = accounts.filter((a) => a.active && a.state === 'success')
  if (working.length)
    return {
      state: 'logged_in',
      accounts,
      detail: `Logged in as ${working.map((a) => `${a.login} on ${a.host}`).join(', ')}.`
    }
  const failed = accounts.filter((a) => a.active)[0] ?? accounts[0]
  const why = failed.state === 'timeout' ? 'GitHub did not answer in time' : 'its token did not work'
  return {
    state: 'auth_failed',
    accounts,
    detail: `gh has an account on ${failed.host}, but ${why}. Run gh auth login${failed.host === 'github.com' ? '' : ` --hostname ${failed.host}`}.`
  }
}

function refusesJson(run: CliRun): boolean {
  return run.code !== 0 && /unknown flag: --json/.test(`${run.stdout}\n${run.stderr}`)
}

// ------------------------------------------------------------------------------------------- shared

function notRun(outcome: Exclude<RunOutcome, { kind: 'exit' }>, name: 'orca' | 'gh', bin: string): CliMissing {
  switch (outcome.kind) {
    case 'spawn_error':
      if (outcome.errno === 'ENOENT')
        return {
          code: 'not_installed',
          message:
            name === 'orca'
              ? `Could not find the orca CLI (${bin}). Set its path in Settings, or leave the setting empty to use the one inside the Orca app.`
              : `Could not find gh (${bin}) on your PATH. Install the GitHub CLI and run gh auth login.`
        }
      if (outcome.errno === 'EACCES') return { code: 'not_executable', message: `${bin} is not executable.` }
      return { code: 'failed', message: `Could not run ${name}: ${outcome.message}` }
    case 'timeout':
      return { code: 'timeout', message: `${bin} --version did not answer in time.` }
    case 'cancelled':
      return { code: 'cancelled', message: 'Cancelled.' }
  }
}

function firstLine(run: CliRun): string {
  const text = (run.stderr.trim() || run.stdout.trim()).split('\n')[0] ?? ''
  return text ? `: ${text.slice(0, 200)}` : ''
}

function unrecognised(run: CliRun): string {
  return `Unrecognised answer from gh auth status (exit ${run.code})${firstLine(run)}.`
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
