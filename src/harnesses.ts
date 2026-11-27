// The agent harnesses "Run with agent" can launch (AG-08, issue #23). Since Orca 1.4.263,
// `orca agent installed --worktree <selector> --json` lists the agent CLIs Orca detects where that
// worktree runs agents, without the ones turned off in Settings → Agents, with the `--agent` id,
// a display name and which one is the default. An older Orca has no such command, and any failure
// (timeout, no orca CLI, a refused selector) leaves the two agents the plugin offered before:
// claude and codex, with the reason, so the panel can say why the list is short.
//
// `parseInstalledAgents` and `harnessListFrom` are pure. `HarnessCache` keeps one list per orca
// binary and repo until a setting changes (`clear`) or Refresh asks again (`force`); concurrent
// asks share one run.
import type { Harness, HarnessList } from './protocol.ts'

/** What an Orca without `orca agent installed` (older than 1.4.263) could launch, as the plugin offered it. */
export const FALLBACK_HARNESSES: readonly Harness[] = [
  { id: 'claude', name: 'Claude', default: true },
  { id: 'codex', name: 'Codex', default: false }
]

/** The first Orca with `orca agent installed`. */
export const AGENT_INSTALLED_SINCE = '1.4.263'

/**
 * An `--agent` id the plugin passes on: it is also the worktree's name prefix (`<id>-<task>`) and
 * the task's Dispatch actor, so letters, digits, `.`, `_` and `-`, not starting with `-`.
 */
const HARNESS_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

export function isHarnessId(v: unknown): v is string {
  return typeof v === 'string' && HARNESS_ID.test(v)
}

/**
 * `result.agents` of `orca agent installed --json`, in Orca's order. Rows without a usable id are
 * dropped, as are repeats; a missing name is the id; only the first `default: true` counts. Null
 * when the result has no `agents` list at all.
 */
export function parseInstalledAgents(result: unknown): Harness[] | null {
  const agents = isObject(result) ? result.agents : undefined
  if (!Array.isArray(agents)) return null
  const out: Harness[] = []
  let sawDefault = false
  for (const row of agents) {
    if (!isObject(row) || !isHarnessId(row.id) || out.some((h) => h.id === row.id)) continue
    const name = typeof row.name === 'string' && row.name.trim() !== '' ? row.name.trim() : row.id
    const isDefault = row.default === true && !sawDefault
    if (isDefault) sawDefault = true
    out.push({ id: row.id, name, default: isDefault })
  }
  return out
}

/** How `orca agent installed` ended, as `runOrca` reports it. */
export type InstalledRun =
  | { ok: true; value: unknown }
  | { ok: false; error: { code: string; message: string; command: string; orcaCode?: string } }

/**
 * True when the orca CLI does not know the command: Orca older than 1.4.263 answers
 * `invalid_argument` "Unknown command: agent installed".
 */
export function isMissingCommand(error: { code: string; message: string; orcaCode?: string }): boolean {
  return error.code === 'orca_failed' && error.orcaCode === 'invalid_argument' && /^unknown command\b/i.test(error.message.trim())
}

/** The list the panel offers, from one run of `orca agent installed` (or the fallback, saying why). */
export function harnessListFrom(run: InstalledRun, command: string, listedAt: number): HarnessList {
  const fallback = (reason: HarnessList['reason'], message: string, code: string | null): HarnessList => ({
    source: 'fallback',
    harnesses: FALLBACK_HARNESSES.map((h) => ({ ...h })),
    reason,
    message: `${sentence(message)} Offering ${FALLBACK_HARNESSES.map((h) => h.id).join(' and ')}.`,
    command,
    code,
    listedAt
  })
  if (!run.ok) {
    const { error } = run
    if (isMissingCommand(error))
      return fallback(
        'unsupported',
        `This Orca cannot list installed agents: \`orca agent installed\` needs Orca ${AGENT_INSTALLED_SINCE} or newer.`,
        error.orcaCode ?? error.code
      )
    return fallback('failed', `Orca could not list installed agents: ${error.message}`, error.orcaCode ?? error.code)
  }
  const harnesses = parseInstalledAgents(run.value)
  if (!harnesses) return fallback('failed', 'Orca could not list installed agents: its answer had no agents list.', 'bad_output')
  return {
    source: 'orca',
    harnesses,
    reason: null,
    message:
      harnesses.length === 0
        ? 'Orca reports no installed agents that can start. Install one, or turn one on in Settings → Agents.'
        : null,
    command,
    code: null,
    listedAt
  }
}

/** `--worktree` for the repo's own checkout: Orca's worktree id form, `id:<repo id>::<path>`. */
export function repoWorktreeSelector(repo: { id: string; path: string }): string {
  return `id:${repo.id}::${repo.path}`
}

export class HarnessCache {
  private entries = new Map<string, Promise<HarnessList>>()

  /**
   * The list for `key` (the orca binary and repo), running `run` when none is kept or `force` is
   * set. A run that throws is not kept. `run` takes no abort signal: a panel that stops waiting
   * does not cancel what another panel waits for.
   */
  async get(key: string, run: () => Promise<HarnessList>, force = false): Promise<HarnessList> {
    const known = force ? undefined : this.entries.get(key)
    if (known) return known
    const value = run()
    this.entries.set(key, value)
    try {
      return await value
    } catch (e) {
      if (this.entries.get(key) === value) this.entries.delete(key)
      throw e
    }
  }

  clear(): void {
    this.entries.clear()
  }
}

/** Ends `s` with a full stop unless it already ends a sentence: Orca's messages may be a bare code. */
function sentence(s: string): string {
  const t = s.trim()
  return /[.!?]$/.test(t) ? t : `${t}.`
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/**
 * The harness "Run with agent" preselects from `list`: the board's last choice while the list still
 * has it, else Orca's default, else the first. Null when the list is empty.
 */
export function pickHarness(list: readonly Harness[], last: string | null | undefined): Harness | null {
  return list.find((h) => h.id === last) ?? list.find((h) => h.default) ?? list[0] ?? null
}

/**
 * Why `agent` cannot be run from `list`, or null when the list has it: the worker refuses anything
 * the current list does not offer, before it creates a worktree (AG-09).
 */
export function harnessRefusal(list: HarnessList, agent: string): string | null {
  if (list.harnesses.some((h) => h.id === agent)) return null
  if (list.harnesses.length === 0) return `Orca reports no installed agents that can start, so ${agent} cannot be run. Install one, or turn one on in Settings → Agents.`
  return `${agent} is not an agent Orca can launch here. Pick one of ${list.harnesses.map((h) => h.id).join(', ')}.`
}
