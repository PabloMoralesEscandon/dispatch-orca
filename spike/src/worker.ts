// DO-02 spike worker. Branch-only experiment, not part of the shipped plugin.
// Every handler is reachable with `orca plugin dev request spike <name> --data '<json>'`.
//
//   spike.env            Q1: PATH, cwd, node version, and whether dispatch/orca/gh/git run
//   spike.run            Q1/Q2: run one allow-listed binary with args (and optional cwd)
//   spike.worktree       Q2: orca worktree create --issue, orca reference add, list, (rm)
//   spike.launch         Q3: host agent.launch with a prompt
//   spike.agents         Q3/Q4: host agents.list + workspace.list (filtered)
//   spike.read           Q3: host terminal.read
//   spike.events         Q4: every agent.status.changed / workspace.* event seen so far
//   spike.clear          Q4: forget the recorded events
import type { OrcaWorkerApi } from 'orca/worker'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync } from 'node:fs'
import path from 'node:path'

const run = promisify(execFile)

/** Only these binaries may be run through spike.run. */
const ALLOWED = new Set(['dispatch', 'orca', 'gh', 'git', 'which', '/bin/zsh'])
const EVENTS_KEY = 'events'
const MAX_EVENTS = 500

type RunResult = {
  cmd: string
  args: string[]
  cwd: string
  ok: boolean
  code: number | string | null
  ms: number
  stdout: string
  stderr: string
}

function clip(text: unknown, max = 4000): string {
  const s = String(text ?? '')
  return s.length > max ? `${s.slice(0, max)}…[${s.length - max} more]` : s
}

async function exec(
  cmd: string,
  args: string[],
  options: { cwd?: string; timeoutMs?: number; env?: Record<string, string> } = {}
): Promise<RunResult> {
  const started = Date.now()
  const cwd = options.cwd ?? process.cwd()
  try {
    const { stdout, stderr } = await run(cmd, args, {
      cwd,
      timeout: options.timeoutMs ?? 30_000,
      maxBuffer: 8 * 1024 * 1024,
      env: options.env ? { ...process.env, ...options.env } : process.env
    })
    return { cmd, args, cwd, ok: true, code: 0, ms: Date.now() - started, stdout: clip(stdout), stderr: clip(stderr) }
  } catch (error) {
    const e = error as { code?: number | string; stdout?: string; stderr?: string; message?: string }
    return {
      cmd,
      args,
      cwd,
      ok: false,
      code: e.code ?? null,
      ms: Date.now() - started,
      stdout: clip(e.stdout),
      stderr: clip(e.stderr || e.message)
    }
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function str(value: unknown, name: string): string {
  if (typeof value !== 'string' || value === '') throw Object.assign(new Error(`${name} is required`), { code: 'invalid_params' })
  return value
}

/** Host answers must be strict JSON: drop `undefined` fields. */
function json<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? null)) as T
}

export default function activate(orca: OrcaWorkerApi): void {
  // Every handler answer goes through json(); a field left undefined is refused as "non-JSON".
  const handle = (name: string, fn: (input: unknown) => unknown) =>
    orca.panels.handle(name as never, (async (input: unknown) => json(await fn(input))) as never)
  const activatedAt = Date.now()
  orca.log(`spike worker activated pid=${process.pid} cwd=${process.cwd()}`)

  // ---- Q4: record every event the worker hears, in storage so a worker restart keeps them.
  let queue: Promise<void> = Promise.resolve()
  function record(event: string, payload: unknown): void {
    const entry = { event, at: Date.now(), payload }
    orca.log(`event ${event} ${JSON.stringify(payload)}`)
    queue = queue.then(async () => {
      const stored = await orca.storage.get(EVENTS_KEY)
      const list = Array.isArray(stored) ? stored : []
      list.push(entry as never)
      await orca.storage.set(EVENTS_KEY, list.slice(-MAX_EVENTS) as never)
    })
  }
  orca.events.on('agent.status.changed', (p) => record('agent.status.changed', p))
  orca.events.on('workspace.created', (p) => record('workspace.created', p))
  orca.events.on('workspace.removed', (p) => record('workspace.removed', p))

  // ---- Q1
  handle('spike.env', async () => {
    const probes = await Promise.all([
      exec('dispatch', ['--help']),
      exec('orca', ['--version']),
      exec('gh', ['--version']),
      exec('git', ['--version']),
      exec('git', ['rev-parse', '--show-toplevel']),
      exec('/bin/sh', ['-c', 'command -v dispatch orca gh git node; echo "SHELL=$SHELL HOME=$HOME"'])
    ])
    const env = process.env
    return {
      pid: process.pid,
      activatedAt,
      cwd: process.cwd(),
      execPath: process.execPath,
      // The orca CLI inside the same app bundle, without relying on PATH.
      orcaBin: path.resolve(process.execPath, '../../../../../Resources/bin/orca'),
      orcaBinExists: existsSync(path.resolve(process.execPath, '../../../../../Resources/bin/orca')),
      node: process.version,
      platform: process.platform,
      grantedCapabilities: orca.grantedCapabilities,
      api: orca.api,
      PATH: env.PATH?.split(':') ?? null,
      orcaEnv: Object.fromEntries(Object.entries(env).filter(([k]) => /^ORCA|^ELECTRON/.test(k)).map(([k, v]) => [k, k.match(/TOKEN|SECRET|CODE|KEY/) ? '<redacted>' : v])),
      HOME: env.HOME,
      SHELL: env.SHELL,
      probes: probes.map((p) => ({ ...p, stdout: clip(p.stdout, 300) }))
    }
  })

  handle('spike.run', async (input) => {
    const { cmd, args = [], cwd, timeoutMs } = (input ?? {}) as { cmd?: string; args?: string[]; cwd?: string; timeoutMs?: number }
    if (!cmd || !ALLOWED.has(cmd)) throw Object.assign(new Error(`cmd must be one of ${[...ALLOWED].join(', ')}`), { code: 'invalid_params' })
    return exec(cmd, args, { cwd, timeoutMs })
  })

  // ---- Q2: create a worktree linked to an issue, attach another issue, read it back, clean up.
  handle('spike.worktree', async (input) => {
    const o = (input ?? {}) as { repoId?: string; name?: string; issue?: number; reference?: string; remove?: boolean; cwd?: string }
    const repoId = str(o.repoId, 'repoId')
    const name = str(o.name, 'name')
    const steps: Record<string, unknown> = {}

    const create = await exec(
      'orca',
      ['worktree', 'create', '--repo', `id:${repoId}`, '--name', name, ...(o.issue ? ['--issue', String(o.issue)] : []), '--no-parent', '--setup', 'skip', '--json'],
      { cwd: o.cwd, timeoutMs: 120_000 }
    )
    const created = parseJson(create.stdout) as { ok?: boolean; result?: { worktree?: { id?: string; path?: string; linkedIssue?: unknown } } } | null
    steps.create = { ...create, json: created }
    const worktree = created?.result?.worktree
    if (!create.ok || !worktree?.id) return { ok: false, steps }
    const selector = `id:${worktree.id}`

    if (o.reference) {
      const add = await exec('orca', ['reference', 'add', o.reference, '--worktree', selector, '--json'], { cwd: o.cwd })
      steps.referenceAdd = { ...add, json: parseJson(add.stdout) }
    }
    const list = await exec('orca', ['reference', 'list', '--worktree', selector, '--json'], { cwd: o.cwd })
    steps.referenceList = { ...list, json: parseJson(list.stdout) }

    if (o.remove) {
      const rm = await exec('orca', ['worktree', 'rm', '--worktree', selector, '--delete-branch', '--force', '--json'], { cwd: o.cwd, timeoutMs: 120_000 })
      steps.remove = { ...rm, json: parseJson(rm.stdout) }
    }
    return { ok: true, worktreeId: worktree.id, path: worktree.path, steps }
  })

  // ---- Q3
  handle('spike.launch', async (input) => {
    const o = (input ?? {}) as { workspaceId?: string; agent?: string; prompt?: string }
    const started = Date.now()
    try {
      const result = await orca.host.call('agent.launch', {
        workspaceId: str(o.workspaceId, 'workspaceId'),
        agent: str(o.agent, 'agent'),
        ...(o.prompt ? { prompt: o.prompt } : {})
      })
      return { ok: true, ms: Date.now() - started, result }
    } catch (error) {
      const e = error as { code?: string; message?: string }
      return { ok: false, ms: Date.now() - started, code: e.code, message: e.message }
    }
  })

  handle('spike.agents', async (input) => {
    const { pathIncludes } = (input ?? {}) as { pathIncludes?: string }
    const [agents, workspaces] = await Promise.allSettled([orca.host.call('agents.list', {}), orca.host.call('workspace.list', {})])
    return {
      agents: agents.status === 'fulfilled' ? agents.value : String(agents.reason),
      workspaces:
        workspaces.status === 'fulfilled'
          ? workspaces.value.workspaces.filter((w) => !pathIncludes || w.path.includes(pathIncludes))
          : String(workspaces.reason)
    }
  })

  handle('spike.read', async (input) => {
    const { terminalId, maxLines = 60 } = (input ?? {}) as { terminalId?: string; maxLines?: number }
    return orca.host.call('terminal.read', { terminalId: str(terminalId, 'terminalId'), maxLines })
  })

  handle('spike.events', async (input) => {
    const { since = 0 } = (input ?? {}) as { since?: number }
    await queue
    const stored = await orca.storage.get(EVENTS_KEY)
    const list = (Array.isArray(stored) ? stored : []) as { at: number }[]
    return list.filter((e) => e.at >= since)
  })

  handle('spike.clear', async () => {
    await queue
    await orca.storage.set(EVENTS_KEY, [])
    return { ok: true }
  })
}
