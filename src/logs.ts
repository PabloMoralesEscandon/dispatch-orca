// The Logs tab's rules (LG-01), shared by the worker and the panel: the filters it sends to
// `dispatch log --json`, the arguments they become, how a record of that log is read, and the
// choices each filter offers. Dispatch does the filtering (exact matches, combined with AND; its
// ADR 0004): the panel never reads dispatch.log itself.
import type { BoardData, LogFilters, LogRecord } from './protocol.ts'

/** The newest records one read asks for (`--limit`); `summary.matched` says how many more there are. */
export const LOG_LIMIT = 200

export const LOG_FILTER_KEYS = ['task', 'actor', 'agent', 'workspace'] as const
export type LogFilterKey = (typeof LOG_FILTER_KEYS)[number]

/** No filter: every record. An empty value means "any". */
export const NO_LOG_FILTERS: LogFilters = { task: '', actor: '', agent: '', workspace: '' }

export const LOG_FILTER_LABELS: Record<LogFilterKey, { label: string; all: string }> = {
  task: { label: 'Task', all: 'All tasks' },
  actor: { label: 'Actor', all: 'All actors' },
  agent: { label: 'Agent', all: 'All agents' },
  workspace: { label: 'Workspace', all: 'All workspaces' }
}

/** Longest filter value sent to Dispatch; its ids and names are far shorter. */
const MAX_VALUE = 200

/**
 * A filter value Dispatch can take: non-empty, one line, no surrounding spaces, not starting with
 * `-` (it would read as an option) and not `*` (the panel's "any"). Anything else is dropped rather
 * than sent.
 */
export function validLogValue(v: unknown): v is string {
  return typeof v === 'string' && v !== '' && v !== '*' && v.length <= MAX_VALUE && v.trim() === v && !v.startsWith('-') && !/[\0-\x1f]/.test(v)
}

/** The filters as a request may carry them, with anything unusable read as "any". */
export function normalizeLogFilters(raw: unknown): LogFilters {
  const src = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  const out = { ...NO_LOG_FILTERS }
  for (const k of LOG_FILTER_KEYS) if (validLogValue(src[k])) out[k] = src[k]
  return out
}

/** `log --task … --actor … --agent … --workspace … --limit N` (the caller adds `--json`). */
export function logArgs(filters: LogFilters, limit = LOG_LIMIT): string[] {
  const args = ['log']
  for (const k of LOG_FILTER_KEYS) if (filters[k]) args.push(`--${k}`, filters[k])
  args.push('--limit', String(limit))
  return args
}

export function activeLogFilters(filters: LogFilters): number {
  return LOG_FILTER_KEYS.filter((k) => filters[k] !== '').length
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** One record of `dispatch log --json` (schema_version 1), or null when it lacks what is drawn. */
export function parseLogRecord(raw: unknown): LogRecord | null {
  if (!isObject(raw)) return null
  const { line, timestamp, actor, command, action } = raw
  if (typeof line !== 'number' || !Number.isInteger(line)) return null
  if (typeof timestamp !== 'string' || typeof actor !== 'string' || typeof command !== 'string' || typeof action !== 'string') return null
  const targets: Record<string, string> = {}
  if (isObject(raw.targets)) for (const [k, v] of Object.entries(raw.targets)) if (typeof v === 'string') targets[k] = v
  const at = Date.parse(timestamp)
  return {
    line,
    timestamp,
    at: Number.isFinite(at) ? at : null,
    actor,
    command,
    action,
    targets,
    outcome: typeof raw.outcome === 'string' ? raw.outcome : null,
    message: typeof raw.message === 'string' ? raw.message : null
  }
}

/** The values of `key` a record can be filtered by, as Dispatch matches them (its ADR 0004). */
function recordValues(r: LogRecord, key: LogFilterKey): string[] {
  switch (key) {
    case 'task':
      return r.targets.task ? [r.targets.task] : []
    case 'actor':
      return [r.actor]
    case 'agent':
      return r.targets.agent ? [r.targets.agent, r.actor] : [r.actor]
    case 'workspace':
      return r.targets.workspace ? [r.targets.workspace] : []
  }
}

export type LogChoices = Record<LogFilterKey, string[]>

export function emptyChoices(): LogChoices {
  return { task: [], actor: [], agent: [], workspace: [] }
}

/** `known` plus every value the records carry, each list sorted and without repeats. */
export function mergeChoices(known: LogChoices, records: readonly LogRecord[]): LogChoices {
  const out = emptyChoices()
  for (const k of LOG_FILTER_KEYS) {
    const set = new Set(known[k])
    for (const r of records) for (const v of recordValues(r, k)) if (validLogValue(v)) set.add(v)
    out[k] = [...set].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  }
  return out
}

/**
 * What each filter offers: the values seen in this board's log so far, the board's tasks and the
 * actors and workspaces they name, and the value chosen now (even if nothing shows it any more).
 */
export function logChoices(board: BoardData, seen: LogChoices, filters: LogFilters): LogChoices {
  const out = emptyChoices()
  const people = new Set<string>()
  for (const t of board.tasks) for (const a of [t.assignedTo, t.startedBy, t.completedBy, t.workspace?.actor]) if (a) people.add(a)
  const extra: LogChoices = {
    task: board.tasks.map((t) => t.id),
    actor: [...people],
    agent: [...people],
    workspace: []
  }
  for (const k of LOG_FILTER_KEYS) {
    const set = new Set([...seen[k], ...extra[k]].filter(validLogValue))
    if (filters[k]) set.add(filters[k])
    out[k] = [...set].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  }
  return out
}

/** `task:DE-01 workspace:DE-01`: a record's targets as Dispatch's text log prints them. */
export function targetsText(r: LogRecord): string {
  return Object.entries(r.targets)
    .filter(([k]) => k !== 'repo_path')
    .map(([k, v]) => `${k}:${v}`)
    .join(' ')
}

/** "Showing the newest 200 of 512 matching records" and the like. */
export function logSummary(returned: number, matched: number, total: number, filtered: boolean): string {
  const noun = (n: number) => (n === 1 ? 'record' : 'records')
  if (matched === 0) return filtered ? `No records match (${total} in the log).` : 'The log is empty.'
  if (returned < matched) return `Showing the newest ${returned} of ${matched} ${filtered ? 'matching ' : ''}${noun(matched)}.`
  return filtered ? `${matched} of ${total} ${noun(total)} match.` : `${matched} ${noun(matched)}.`
}
