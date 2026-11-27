// What the board shows: the TUI's filters (Dispatch src/dispatch_tui.c, task_matches_filter and
// friends) applied in the panel to the tasks `board.current` answered. Pure functions, no imports
// from `orca`, so they are tested on their own (src/filters.test.ts).
import type { BoardData, GroupView, TaskView } from './protocol.ts'

export const STATE_FILTERS = ['not-done', 'all', 'ready', 'blocked', 'review', 'doing', 'done', 'attention'] as const
export type StateFilter = (typeof STATE_FILTERS)[number]

export const FILTER_LABELS: Record<StateFilter, string> = {
  'not-done': 'Not done',
  all: 'All',
  ready: 'Ready',
  blocked: 'Blocked',
  review: 'Review',
  doing: 'Doing',
  done: 'Done',
  attention: 'Attention'
}

/** `ALL` in the group and actor filters: no filter. Not a valid group id or actor name in Dispatch. */
export const ALL = '*'

export type Filters = {
  state: StateFilter
  /** A group id, or `ALL`. */
  group: string
  /** An actor name, or `ALL`. */
  actor: string
  search: string
}

export const DEFAULT_FILTERS: Filters = { state: 'not-done', group: ALL, actor: ALL, search: '' }

export function isStateFilter(v: unknown): v is StateFilter {
  return typeof v === 'string' && (STATE_FILTERS as readonly string[]).includes(v)
}

/**
 * As the TUI: `attention` is what waits on a person (ready to start, review to accept, proposed to
 * approve), joined by ADR 0003's agent-derived attention (`attentionIds`, plugin-side state only).
 */
export function matchesState(task: TaskView, filter: StateFilter, attentionIds?: ReadonlySet<string>): boolean {
  switch (filter) {
    case 'all':
      return true
    case 'not-done':
      return task.state !== 'done'
    case 'attention':
      return task.state === 'ready' || task.state === 'review' || task.state === 'proposed' || (attentionIds?.has(task.id) ?? false)
    default:
      return task.state === filter
  }
}

/** The actor filter matches whoever is assigned, started or completed the task (TUI parity). */
export function matchesActor(task: TaskView, actor: string): boolean {
  return actor === ALL || task.assignedTo === actor || task.startedBy === actor || task.completedBy === actor
}

/**
 * Case-insensitive substring of the id, title, description, assignee or completer (the TUI's
 * fields), and of the linked issue as `#12` or `owner/repo#12`.
 */
export function matchesSearch(task: TaskView, search: string): boolean {
  const needle = search.trim().toLowerCase()
  if (!needle) return true
  const issue = task.issue ? `${task.issue.repo}#${task.issue.number}` : ''
  return [task.id, task.title, task.description, task.assignedTo, task.completedBy, issue].some(
    (field) => field !== null && field.toLowerCase().includes(needle)
  )
}

/** Every actor named on the board, sorted. Dispatch has no `agent list --json` yet (Dispatch#2). */
export function actorsOf(tasks: readonly TaskView[]): string[] {
  const names = new Set<string>()
  for (const t of tasks) for (const a of [t.assignedTo, t.startedBy, t.completedBy]) if (a) names.add(a)
  return [...names].sort((a, b) => a.localeCompare(b))
}

/** A group filter or actor filter naming something this board no longer has counts as `ALL`. */
export function effectiveFilters(board: BoardData, filters: Filters): Filters {
  const group = board.groups.some((g) => g.id === filters.group) ? filters.group : ALL
  const actor = actorsOf(board.tasks).includes(filters.actor) ? filters.actor : ALL
  return { ...filters, group, actor }
}

/** Tasks the group, actor and search filters keep, before the state filter. */
function secondary(board: BoardData, f: Filters): TaskView[] {
  return board.tasks.filter((t) => (f.group === ALL || t.group === f.group) && matchesActor(t, f.actor) && matchesSearch(t, f.search))
}

/** How many tasks each state filter would show with the other filters as they are. */
export function filterCounts(board: BoardData, filters: Filters, attentionIds?: ReadonlySet<string>): Record<StateFilter, number> {
  const kept = secondary(board, effectiveFilters(board, filters))
  const counts = {} as Record<StateFilter, number>
  for (const s of STATE_FILTERS) counts[s] = kept.filter((t) => matchesState(t, s, attentionIds)).length
  return counts
}

export type GroupSection = { group: GroupView; tasks: TaskView[] }

/** The tasks that match all active filters (state, group, actor, search), in board order. */
export function matchingTasks(board: BoardData, filters: Filters, attentionIds?: ReadonlySet<string>): TaskView[] {
  const f = effectiveFilters(board, filters)
  return secondary(board, f).filter((t) => matchesState(t, f.state, attentionIds))
}

/** The ids of tasks that match all active filters (state, group, actor, search). */
export function matchingTaskIds(board: BoardData, filters: Filters, attentionIds?: ReadonlySet<string>): Set<string> {
  return new Set(matchingTasks(board, filters, attentionIds).map((t) => t.id))
}

/**
 * The visible tasks grouped in board group order, tasks in board order inside each group (the
 * TUI's render order). Groups with nothing visible are left out. A task whose group the board
 * does not list goes in a trailing "Ungrouped" section.
 */
export function visibleSections(board: BoardData, filters: Filters, attentionIds?: ReadonlySet<string>): GroupSection[] {
  const visible = matchingTasks(board, filters, attentionIds)
  const known = new Set(board.groups.map((g) => g.id))
  const sections: GroupSection[] = board.groups
    .map((group) => ({ group, tasks: visible.filter((t) => t.group === group.id) }))
    .filter((s) => s.tasks.length > 0)
  const orphans = visible.filter((t) => !known.has(t.group))
  if (orphans.length > 0)
    sections.push({ group: { id: '', name: 'Ungrouped', prefix: '', description: '' }, tasks: orphans })
  return sections
}

/** The TUI's actor tag: `@assignee` while assigned, else `by completer`. */
export function actorLabel(task: TaskView): string | null {
  if (task.assignedTo) return `@${task.assignedTo}`
  if (task.completedBy) return `by ${task.completedBy}`
  return null
}

/** `#12` for an issue in the board's own repo, else `owner/repo#12`. */
export function issueLabel(task: Pick<TaskView, 'issue'>, boardSlug: string | null): string | null {
  if (!task.issue) return null
  const same = boardSlug !== null && task.issue.repo.toLowerCase() === boardSlug.toLowerCase()
  return same ? `#${task.issue.number}` : `${task.issue.repo}#${task.issue.number}`
}
