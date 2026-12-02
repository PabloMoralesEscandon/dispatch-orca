// A task's review callback (AG-15, issue #76): who to tell when the task reaches review, kept by
// the plugin because Dispatch has no such field. Stored in plugin storage under
// `REVIEW_CALLBACKS_KEY`, keyed by `<board dir>\n<task id>` like `runs`. No callback means the
// user, as before. Pure: no Node imports, so the worker, panel and tests share the same rules.
// Nothing here reads or writes Dispatch state.
import type { TerminalShowInfo } from './agent-health.ts'
import type { ReviewCallback, ReviewRecipient } from './protocol.ts'
import { runStorageKey } from './agent-events.ts'

/** Plugin storage key of the review callbacks, by `<dir>\n<task id>`. */
export const REVIEW_CALLBACKS_KEY = 'reviewCallbacks'

/** How many callbacks storage keeps; the oldest go first. */
export const REVIEW_CALLBACKS_LIMIT = 500

/** The longest label kept, in characters. */
export const REVIEW_LABEL_LIMIT = 80

/**
 * The recipients `orca orchestration send --to` takes that a callback may hold: a terminal handle
 * (what Run with agent records today), or a Run, Dispatch or bot address. Orca itself takes any
 * text as --to (src/fixtures-review-callback.ts, `send_free_text`), so this is the only check
 * that an address is not free shell text: no spaces, quotes, leading dash or group (`@all`).
 */
const ADDRESS: { kind: ReviewAddressKind; pattern: RegExp }[] = [
  { kind: 'terminal', pattern: /^term_[A-Za-z0-9-]{1,100}$/ },
  { kind: 'run', pattern: /^run:[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/ },
  { kind: 'dispatch', pattern: /^dispatch:[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/ },
  { kind: 'bot', pattern: /^bot:[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/ }
]

export type ReviewAddressKind = 'terminal' | 'run' | 'dispatch' | 'bot'

/** Which kind of Orca recipient `to` is, or null when it is not one a callback may hold. */
export function reviewAddressKind(to: unknown): ReviewAddressKind | null {
  if (typeof to !== 'string') return null
  return ADDRESS.find((a) => a.pattern.test(to))?.kind ?? null
}

/** The storage key of `id`'s callback on the board in `dir`. */
export function reviewCallbackKey(dir: string, id: string): string {
  return runStorageKey(dir, id)
}

/**
 * A callback as the panel or storage gives it, checked: `to` must be an Orca recipient
 * (`reviewAddressKind`), `label` one line of 1 to `REVIEW_LABEL_LIMIT` characters (trimmed).
 */
export function checkReviewCallback(raw: unknown): { ok: true; value: ReviewCallback } | { ok: false; message: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, message: 'A review callback needs to and label.' }
  const { to, label } = raw as { to?: unknown; label?: unknown }
  if (!reviewAddressKind(to))
    return { ok: false, message: `Not an Orca recipient: ${typeof to === 'string' ? JSON.stringify(to) : String(to)}. Expected term_…, run:…, dispatch:… or bot:….` }
  if (typeof label !== 'string') return { ok: false, message: 'A review callback needs a label.' }
  const text = label.trim()
  if (text === '') return { ok: false, message: 'A review callback needs a label.' }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(text)) return { ok: false, message: 'A review callback label is one line of text.' }
  if ([...text].length > REVIEW_LABEL_LIMIT) return { ok: false, message: `A review callback label is at most ${REVIEW_LABEL_LIMIT} characters.` }
  return { ok: true, value: { to: to as string, label: text } }
}

/** Defensively parses the stored callbacks, skipping malformed entries. */
export function parseStoredCallbacks(raw: unknown): Record<string, ReviewCallback> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
  const out: Record<string, ReviewCallback> = {}
  for (const [key, entry] of Object.entries(raw)) {
    if (!key.includes('\n')) continue
    const checked = checkReviewCallback(entry)
    if (checked.ok) out[key] = checked.value
  }
  return out
}

/** `stored` with `key` set to `callback` (moved to the newest place) and the oldest beyond the limit dropped. */
export function withCallback(stored: Record<string, ReviewCallback>, key: string, callback: ReviewCallback): Record<string, ReviewCallback> {
  const next = { ...stored }
  delete next[key]
  next[key] = { to: callback.to, label: callback.label }
  const keys = Object.keys(next)
  for (const old of keys.slice(0, Math.max(0, keys.length - REVIEW_CALLBACKS_LIMIT))) delete next[old]
  return next
}

/**
 * `stored` without the callbacks of tasks on the board in `dir` that are not in `liveIds` (the
 * board's full task list): tasks deleted, with the panel or the CLI. Null when nothing is dropped.
 */
export function pruneCallbacks(
  stored: Record<string, ReviewCallback>,
  dir: string,
  liveIds: Iterable<string>
): Record<string, ReviewCallback> | null {
  const live = new Set(liveIds)
  const prefix = reviewCallbackKey(dir, '')
  let next: Record<string, ReviewCallback> | null = null
  for (const key of Object.keys(stored)) {
    if (!key.startsWith(prefix) || live.has(key.slice(prefix.length))) continue
    next ??= { ...stored }
    delete next[key]
  }
  return next
}

/**
 * The live agent terminals a callback may name (BP-06), from `orca terminal list --json` records
 * (`parseTerminalRecord`): connected, not orphaned, with an agent identity and a terminal handle.
 * Shells and closed or orphaned panes are left out. Sorted by agent, worktree and title.
 */
export function reviewRecipients(terminals: readonly TerminalShowInfo[]): ReviewRecipient[] {
  const out: ReviewRecipient[] = []
  const seen = new Set<string>()
  for (const t of terminals) {
    if (!t.connected || t.orphaned || !t.agentIdentity || reviewAddressKind(t.handle) !== 'terminal' || seen.has(t.handle)) continue
    seen.add(t.handle)
    const agent = oneLine(t.agentIdentity)
    const worktree = worktreeName(t.worktreePath, t.worktreeId)
    const title = oneLine(t.title ?? '')
    out.push({ to: t.handle, agent, worktree, title, label: recipientLabel(agent, worktree) })
  }
  return out.sort((a, b) => a.agent.localeCompare(b.agent) || a.worktree.localeCompare(b.worktree) || a.title.localeCompare(b.title) || a.to.localeCompare(b.to))
}

/** `claude in claude-MV-10`, cut to `REVIEW_LABEL_LIMIT` characters: the label a picked terminal is stored with. */
export function recipientLabel(agent: string, worktree: string): string {
  const text = worktree ? `${agent} in ${worktree}` : agent
  const chars = [...text]
  return chars.length > REVIEW_LABEL_LIMIT ? `${chars.slice(0, REVIEW_LABEL_LIMIT - 1).join('')}…` : text
}

/**
 * Whether `callback` still reaches someone, judged by `list` (the live recipients, or null while
 * unknown): `stale` when it names a terminal handle the complete list does not hold (the pane was
 * closed, or its handle went stale). Run, Dispatch and bot addresses are not terminals, so the
 * list cannot judge them: `unknown`, like an incomplete or missing list.
 */
export function callbackLiveness(
  callback: ReviewCallback | null,
  list: { recipients: readonly ReviewRecipient[]; complete: boolean } | null
): 'user' | 'live' | 'stale' | 'unknown' {
  if (!callback) return 'user'
  if (reviewAddressKind(callback.to) !== 'terminal' || !list) return 'unknown'
  if (list.recipients.some((r) => r.to === callback.to)) return 'live'
  return list.complete ? 'stale' : 'unknown'
}

function oneLine(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()
}

/** The worktree's folder name, from its path or the `<repo id>::<path>` id. */
function worktreeName(worktreePath: string | null, worktreeId: string | null): string {
  const p = worktreePath ?? (worktreeId && worktreeId.includes('::') ? worktreeId.slice(worktreeId.indexOf('::') + 2) : '')
  return oneLine(p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '')
}
