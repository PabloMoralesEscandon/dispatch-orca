// Pure helpers for the Dispatch status bar item (`contributes.statusBarItems`) and locating this
// plugin when clicking it opens the Dispatch panel. No Node imports, so it stays easy to unit test.
import type { StateCounts, ViewError } from './protocol.ts'

/** Manifest ids shared between `orca-plugin.json` and `src/worker.ts`. */
export const PLUGIN_ID = 'dispatch-orca'
export const PANEL_ID = 'dispatch-orca'
export const STATUS_BAR_ITEM_ID = 'counts'
export const OPEN_PANEL_COMMAND_ID = 'open-panel'
export const STATUS_BAR_ICON = 'blocks' as const

/** Orca's manifest and `statusBar.update` display limits (plugin-status-bar-item-contribution.ts). */
export const STATUS_BAR_TEXT_MAX = 64
export const STATUS_BAR_TOOLTIP_MAX = 256

export type StatusBarTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

/** Patch sent to `orca.host.call('statusBar.update', patch)`. */
export type StatusBarPatch = {
  id: string
  text?: string
  icon?: typeof STATUS_BAR_ICON
  tone?: StatusBarTone
  tooltip?: string
  visible: boolean
}

export type StatusBarBoard = {
  repoName: string
  boardName: string
  dir: string
  total: number
  counts: StateCounts
}

/** The fields read from `orca plugin list --json` rows to resolve our own `<publisher>.<id>`. */
export type PluginListRow = {
  pluginKey?: unknown
  status?: unknown
  isDev?: unknown
  panels?: readonly { id?: unknown }[]
  customEditors?: readonly { id?: unknown }[]
}

/** Single-line printable text within `maxLength`, so Orca's display-text check never rejects a patch. */
export function safeDisplayText(raw: string, maxLength: number): string {
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (cleaned.length <= maxLength) return cleaned
  if (maxLength <= 1) return cleaned.slice(0, Math.max(0, maxLength))
  return `${cleaned.slice(0, maxLength - 1).trimEnd()}…`
}

/** Status bar label: always shows both ready and review counts. */
export function statusBarText(counts: Pick<StateCounts, 'ready' | 'review'>): string {
  return safeDisplayText(`${counts.ready} ready · ${counts.review} review`, STATUS_BAR_TEXT_MAX)
}

/** Matches `src/panel.tsx`'s state tones: reviews need attention first, then ready tasks. */
export function statusBarTone(counts: Pick<StateCounts, 'ready' | 'review'>): StatusBarTone {
  if (counts.review > 0) return 'warning'
  if (counts.ready > 0) return 'accent'
  return 'neutral'
}

export function statusBarTooltip(board: StatusBarBoard): string {
  const name = safeDisplayText(board.repoName || board.boardName || 'Dispatch', 80) || 'Dispatch'
  let summary: string
  if (board.total === 0) {
    summary = 'no tasks'
  } else {
    const parts = [`${board.counts.ready} ready`, `${board.counts.review} review`]
    if (board.counts.doing > 0) parts.push(`${board.counts.doing} doing`)
    if (board.counts.blocked > 0) parts.push(`${board.counts.blocked} blocked`)
    const totalLabel = `${board.total} ${board.total === 1 ? 'task' : 'tasks'}`
    summary = `${parts.join(', ')} (${totalLabel})`
  }
  return safeDisplayText(`${name}: ${summary} · Click to open Dispatch`, STATUS_BAR_TOOLTIP_MAX)
}

/** Status bar state for a bound board whose counts were read. */
export function statusBarForBoard(board: StatusBarBoard): StatusBarPatch {
  return {
    id: STATUS_BAR_ITEM_ID,
    icon: STATUS_BAR_ICON,
    text: statusBarText(board.counts),
    tone: statusBarTone(board.counts),
    tooltip: statusBarTooltip(board),
    visible: true
  }
}

/** Status bar state when a bound board failed to read (non-busy error). */
export function statusBarForError(input: { repoName?: string | null; error: Pick<ViewError, 'message'> }): StatusBarPatch {
  const name = safeDisplayText(input.repoName || 'Dispatch', 60) || 'Dispatch'
  const prefix = `${name}: `
  const suffix = ' · Click to open Dispatch'
  const budget = Math.max(16, STATUS_BAR_TOOLTIP_MAX - prefix.length - suffix.length)
  const detail = safeDisplayText(input.error.message || "Couldn't read the board.", budget)
  return {
    id: STATUS_BAR_ITEM_ID,
    icon: STATUS_BAR_ICON,
    text: 'Dispatch',
    tone: 'danger',
    tooltip: safeDisplayText(`${prefix}${detail}${suffix}`, STATUS_BAR_TOOLTIP_MAX),
    visible: true
  }
}

/** Hidden when no workspace is focused, its repo cannot be identified, or the repo has no board. */
export function statusBarHidden(): StatusBarPatch {
  return { id: STATUS_BAR_ITEM_ID, visible: false }
}

/** True when two patches carry the exact same status bar state, to skip redundant IPC updates. */
export function statusBarPatchEqual(a: StatusBarPatch | null, b: StatusBarPatch): boolean {
  if (!a) return false
  return (
    a.id === b.id &&
    a.visible === b.visible &&
    a.text === b.text &&
    a.icon === b.icon &&
    a.tone === b.tone &&
    a.tooltip === b.tooltip
  )
}

/**
 * Picks this plugin's live `pluginKey` (`local.dispatch-orca`, `PabloMoralesEscandon.dispatch-orca`, …)
 * from `orca plugin list --json`. Prefers `running` over `idle` since this worker is running now.
 * When `editorId` is given, excludes plugins that explicitly list `customEditors` without it and
 * prefers rows that advertise `editorId`.
 */
export function findPluginKey(
  plugins: readonly PluginListRow[],
  { pluginId = PLUGIN_ID, panelId = PANEL_ID, editorId }: { pluginId?: string; panelId?: string; editorId?: string } = {}
): string | null {
  const hasEditor = (row: PluginListRow) =>
    Boolean(editorId) &&
    Array.isArray(row.customEditors) &&
    row.customEditors.some((e) => typeof e === 'object' && e !== null && e.id === editorId)
  const matches = plugins.filter((row): row is PluginListRow & { pluginKey: string; status: string } => {
    if (typeof row.pluginKey !== 'string' || typeof row.status !== 'string') return false
    if (row.status !== 'running' && row.status !== 'idle') return false
    if (row.pluginKey !== pluginId && !row.pluginKey.endsWith(`.${pluginId}`)) return false
    if (!Array.isArray(row.panels)) return false
    if (!row.panels.some((p) => typeof p === 'object' && p !== null && p.id === panelId)) return false
    if (editorId && Array.isArray(row.customEditors) && !hasEditor(row)) return false
    return true
  })
  if (editorId) {
    const withEditor = matches.filter(hasEditor)
    if (withEditor.length > 0) return (withEditor.find((m) => m.status === 'running') ?? withEditor[0])?.pluginKey ?? null
  }
  return (matches.find((m) => m.status === 'running') ?? matches[0])?.pluginKey ?? null
}
