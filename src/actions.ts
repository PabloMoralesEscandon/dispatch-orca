// The panel's actions as Dispatch commands (ADR 0008). Pure: no Node imports, so the panel uses the
// same labels and wording the worker's tests pin. The worker runs what `actionArgs` builds with
// `--json` appended (src/dispatch.ts, `runMutation`), in the board's directory.
import { parseIssue } from './board.ts'
import type { ActionKind, ActionResult, IssueLink, TaskAction } from './protocol.ts'

/** Who the panel's actions are recorded as: a person, not an agent (Dispatch's own default). */
export const ACTOR = 'user'

/** Dispatch task ids (`DE-01`) and group refs: no leading `-`, so none can be read as an option. */
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

export type ArgsResult = { ok: true; args: string[] } | { ok: false; message: string }

/**
 * The dispatch argv for `action`, without `--json`. Refuses what would be ambiguous on a command
 * line (an id that looks like an option, an empty title); everything else is Dispatch's to judge,
 * so its own error comes back to the panel.
 */
export function actionArgs(action: TaskAction): ArgsResult {
  const built = buildArgs(action)
  // Dispatch removes every `--json` argument before parsing (Dispatch#10), so a value that is
  // exactly `--json` would vanish and shift the rest.
  if (built.ok && built.args.includes('--json')) return { ok: false, message: 'A field cannot be exactly "--json": Dispatch reads it as its own flag.' }
  return built
}

function buildArgs(action: TaskAction): ArgsResult {
  const bad = (message: string): ArgsResult => ({ ok: false, message })
  const id = (v: unknown, what = 'task id') => (typeof v === 'string' && ID.test(v) ? null : `Not a valid ${what}: ${String(v)}`)
  const text = (v: unknown) => typeof v === 'string'
  const actor = ['--actor', ACTOR]
  const flag = (on: unknown, name: string) => (on === true ? [name] : [])
  const opt = (v: unknown, name: string) => (typeof v === 'string' && v !== '' ? [name, v] : [])

  if (!action || typeof action !== 'object') return bad('No action given.')
  switch (action.kind) {
    case 'ready': {
      const p = id(action.id)
      return p ? bad(p) : { ok: true, args: ['ready', action.id, ...actor, ...flag(action.noReview, '--no-review')] }
    }
    case 'start':
    case 'finish':
    case 'unassign':
    case 'review': {
      const p = id(action.id)
      return p ? bad(p) : { ok: true, args: [action.kind, action.id, ...actor] }
    }
    case 'create': {
      const p = id(action.group, 'group')
      if (p) return bad(p)
      if (!text(action.title) || action.title.trim() === '') return bad('A task needs a title.')
      return {
        ok: true,
        args: [
          'task',
          'add',
          action.group,
          action.title.trim(),
          ...opt(action.description, '--description'),
          ...opt(text(action.issue) ? (action.issue as string).trim() : '', '--issue'),
          ...actor,
          ...flag(action.noReview, '--no-review')
        ]
      }
    }
    case 'link-issue': {
      // Any form Dispatch accepts (#12, 12, owner/repo#12, an issue URL) goes through as typed, trimmed:
      // Dispatch parses and resolves it, and its invalid_issue or issue_unresolvable comes back inline.
      const p = id(action.id)
      if (p) return bad(p)
      const ref = text(action.issue) ? action.issue.trim() : ''
      if (ref === '') return bad('Type an issue: #12, 12, owner/repo#12 or its URL.')
      return { ok: true, args: ['task', 'edit', action.id, '--issue', ref, ...actor] }
    }
    case 'unlink-issue': {
      const p = id(action.id)
      return p ? bad(p) : { ok: true, args: ['task', 'edit', action.id, '--clear-issue', ...actor] }
    }
    case 'edit': {
      const p = id(action.id)
      if (p) return bad(p)
      const title = text(action.title) ? ['--title', (action.title as string).trim()] : []
      const description = text(action.description) ? ['--description', action.description as string] : []
      if (title.length === 0 && description.length === 0) return bad('Nothing to change.')
      if (title.length > 0 && title[1] === '') return bad('A task needs a title.')
      return { ok: true, args: ['task', 'edit', action.id, ...title, ...description, ...actor] }
    }
    case 'move': {
      const p = id(action.id) ?? id(action.group, 'group')
      return p ? bad(p) : { ok: true, args: ['task', 'move', action.id, action.group, ...actor] }
    }
    case 'delete': {
      // Dispatch's task delete takes no --actor; it logs the deletion as `user`.
      const p = id(action.id)
      return p ? bad(p) : { ok: true, args: ['task', 'delete', action.id, ...flag(action.force, '--force')] }
    }
    case 'dep-add':
    case 'dep-remove': {
      const p = id(action.dependency) ?? id(action.dependent)
      if (p) return bad(p)
      if (action.dependency === action.dependent) return bad('A task cannot depend on itself.')
      return { ok: true, args: ['dep', action.kind === 'dep-add' ? 'add' : 'remove', action.dependency, action.dependent] }
    }
    case 'group-add': {
      if (!text(action.name) || action.name.trim() === '') return bad('A group needs a name.')
      if (action.name.trim().startsWith('-')) return bad(`Not a valid group name: ${action.name}`)
      const prefix = text(action.prefix) ? (action.prefix as string).trim() : ''
      if (prefix !== '' && !ID.test(prefix)) return bad(`Not a valid prefix: ${prefix}`)
      return {
        ok: true,
        args: ['group', 'add', action.name.trim(), ...opt(prefix, '--prefix'), ...opt(action.description, '--description')]
      }
    }
    case 'group-ready': {
      const p = id(action.group, 'group')
      return p ? bad(p) : { ok: true, args: ['group', 'ready', action.group, ...actor, ...flag(action.noReview, '--no-review')] }
    }
    default:
      return bad(`Unknown action: ${String((action as { kind?: unknown }).kind)}`)
  }
}

/**
 * Dispatch's mutation `result` object (Dispatch#10). Null when it is missing or has no `action`,
 * which means the binary did not run the JSON form. `tasks` is the envelope's task list, printed
 * as the change left it: the result's own task there gives its linked issue.
 */
export function parseActionResult(raw: unknown, command: string, tasks: unknown = []): ActionResult | null {
  if (!isObject(raw) || typeof raw.action !== 'string') return null
  const id = str(raw.task)
  const own = id && Array.isArray(tasks) ? tasks.find((t) => isObject(t) && t.id === id) : undefined
  const targets = Array.isArray(raw.targets)
    ? raw.targets.filter(isObject).map((t) => ({ task: str(t.task) ?? '', previousState: str(t.previous_state), newState: str(t.new_state) }))
    : []
  return {
    action: raw.action,
    changed: raw.changed !== false,
    task: str(raw.task),
    previousState: str(raw.previous_state),
    newState: str(raw.new_state),
    targets,
    newlyReady: Array.isArray(raw.newly_ready) ? raw.newly_ready.filter((t): t is string => typeof t === 'string') : [],
    group: str(raw.group),
    dependency: str(raw.dependency),
    fromGroup: str(raw.from_group),
    toGroup: str(raw.to_group),
    reviewRequired: typeof raw.review_required === 'boolean' ? raw.review_required : null,
    previousAssignee: str(raw.previous_assignee),
    force: typeof raw.force === 'boolean' ? raw.force : null,
    issue: isObject(own) ? parseIssue(own.issue) : null,
    command
  }
}

/** Button labels, also used in confirmations and results. */
export const ACTION_LABELS: Record<ActionKind, string> = {
  ready: 'Ready',
  start: 'Start',
  finish: 'Finish',
  review: 'Accept review',
  unassign: 'Unassign',
  create: 'Create task',
  edit: 'Save',
  move: 'Move',
  delete: 'Delete',
  'dep-add': 'Add dependency',
  'dep-remove': 'Remove dependency',
  'group-add': 'Add group',
  'group-ready': 'Ready group',
  'link-issue': 'Link issue',
  'unlink-issue': 'Unlink issue'
}

/** `owner/repo#12`, the canonical form Dispatch stores. */
export function issueRef(issue: IssueLink): string {
  return `${issue.repo}#${issue.number}`
}

/**
 * One sentence saying what an action did, from Dispatch's result: `Started DE-01 (ready → doing).`
 * `sent` is the action the panel asked for: Dispatch names every `task edit` `task_edit`, so only
 * the request tells a link from a title change.
 */
export function describeResult(r: ActionResult, sent?: TaskAction): string {
  if (sent?.kind === 'link-issue') {
    const ref = r.issue ? issueRef(r.issue) : 'the issue'
    return r.changed ? `Linked ${r.task ?? sent.id} to ${ref}.` : `${r.task ?? sent.id} already links ${ref}. Nothing changed.`
  }
  if (sent?.kind === 'unlink-issue')
    return r.changed ? `Unlinked the issue from ${r.task ?? sent.id}.` : `${r.task ?? sent.id} has no linked issue. Nothing changed.`
  const move = r.previousState && r.newState && r.previousState !== r.newState ? ` (${r.previousState} → ${r.newState})` : ''
  const task = r.task ?? ''
  let text: string
  switch (r.action) {
    case 'ready':
      text = `Readied ${task || plural(r.targets.length, 'task')}${move}.`
      break
    case 'start':
      text = `Started ${task}${move}.`
      break
    case 'finish':
      text = `Finished ${task}${move}.${r.reviewRequired ? ' It waits for review.' : ''}`
      break
    case 'review':
      text = `Accepted ${task}${move}.`
      break
    case 'unassign':
      text = `Unassigned ${task}${r.previousAssignee ? ` from ${r.previousAssignee}` : ''}${move}.`
      break
    case 'task_add':
      text = `Created ${task}${r.newState ? ` (${r.newState})` : ''}${r.issue ? `, linked to ${issueRef(r.issue)}` : ''}.`
      break
    case 'task_edit':
      text = `Saved ${task}.`
      break
    case 'task_move':
      text = `Moved ${task}${r.fromGroup && r.toGroup ? ` from ${r.fromGroup} to ${r.toGroup}` : ''}.`
      break
    case 'task_delete':
      text = `Deleted ${task}${r.force ? ' and removed it from its dependents' : ''}.`
      break
    case 'dependency_add':
      text = `${task} now depends on ${dependencyOf(r)}${move}.`
      break
    case 'dependency_remove':
      text = `${task} no longer depends on ${dependencyOf(r)}${move}.`
      break
    case 'group_add':
      text = `Added group ${r.group ?? ''}.`
      break
    case 'group_ready':
      text = r.targets.length > 0 ? `Readied ${plural(r.targets.length, 'task')} in ${r.group ?? 'the group'}.` : `Nothing to ready in ${r.group ?? 'the group'}.`
      break
    default:
      text = `Done: ${r.action}${task ? ` ${task}` : ''}.`
  }
  if (!r.changed && r.action !== 'group_ready') text += ' Nothing changed.'
  // A target that became ready is already said (`→ ready`); name only the others it unblocked.
  const ready = r.newlyReady.filter((t) => !(t === r.task && r.newState === 'ready'))
  if (ready.length > 0) text += ` Now ready: ${ready.join(', ')}.`
  return text.replace(/\s+/g, ' ').trim()
}

/** A short title for an action error, by code. */
export function actionErrorTitle(code: string): string {
  switch (code) {
    case 'json_unsupported':
      return 'This dispatch is too old for panel actions'
    case 'issue_unsupported':
      return 'This dispatch cannot link issues'
    case 'invalid_issue':
      return 'Not a GitHub issue'
    case 'issue_unresolvable':
      return 'Which repo is that issue in?'
    case 'open_failed':
      return 'Could not open the issue'
    case 'busy':
      return 'Board is busy'
    case 'not_installed':
      return 'dispatch is not installed'
    case 'orca_not_found':
      return 'The orca CLI was not found'
    case 'adopt_unsupported':
      return 'This dispatch cannot adopt worktrees'
    case 'prompt_not_delivered':
      return 'The agent did not get its brief'
    case 'not_a_worktree':
    case 'workspace_conflict':
    case 'workspace_exists':
    case 'invalid_external_id':
      return 'Dispatch refused the worktree'
    case 'selector_not_found':
    case 'repo_not_found':
    case 'unknown_repo':
      return 'Orca does not know that worktree or repo'
    case 'board_mismatch':
      return 'The board is for another repo'
    case 'invalid_state':
      return 'Not possible in this state'
    case 'has_dependents':
      return 'Other tasks depend on it'
    case 'dependency_cycle':
      return 'That would make a cycle'
    case 'task_not_found':
      return 'Task not found'
    case 'group_not_found':
      return 'Group not found'
    case 'group_exists':
      return 'That group exists'
    case 'invalid_title':
    case 'invalid_group':
    case 'invalid_prefix':
    case 'invalid_action':
    case 'usage':
      return 'Check the fields'
    default:
      return 'Dispatch refused'
  }
}

function dependencyOf(r: ActionResult): string {
  return r.dependency ?? 'it'
}

function plural(n: number, one: string): string {
  return `${n} ${n === 1 ? one : `${one}s`}`
}

function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

export type OfferedAction = { action: TaskAction; label: string; primary: boolean; tooltip: string }

/**
 * The lifecycle actions a task offers, by the rules Dispatch applies (src/dispatch.c,
 * dispatch_task_*): start needs ready and unassigned, finish needs doing, review needs review,
 * unassign needs an assignee and not review or done. Ready is offered where it moves a task on
 * (proposed, paused); "without review" also where it only drops the review step from a task
 * nobody has started. Dispatch still decides: a stale board gets its error, shown inline.
 */
export function offeredActions(task: {
  id: string
  state: string
  requiresReview: boolean
  assignedTo: string | null
  startedBy: string | null
}): OfferedAction[] {
  const out: OfferedAction[] = []
  const add = (action: TaskAction, label: string, primary = false) => {
    const built = actionArgs(action)
    if (built.ok) out.push({ action, label, primary, tooltip: `dispatch ${built.args.join(' ')} --json` })
  }
  const { id, state } = task
  if (state === 'proposed' || state === 'paused') add({ kind: 'ready', id }, 'Ready', true)
  if (state === 'ready' && !task.assignedTo) add({ kind: 'start', id }, 'Start', true)
  if (state === 'doing') add({ kind: 'finish', id }, 'Finish', true)
  if (state === 'review') add({ kind: 'review', id }, 'Accept review', true)
  if (task.requiresReview && !task.startedBy && ['proposed', 'ready', 'blocked'].includes(state))
    add({ kind: 'ready', id, noReview: true }, state === 'proposed' ? 'Ready without review' : 'Drop review')
  if (task.assignedTo && state !== 'review' && state !== 'done') add({ kind: 'unassign', id }, 'Unassign')
  return out
}

/** A rejected `plugin.request` (the worker crashed, timed out, …) as an error the panel can show. */
export function requestError(e: unknown): { code: string; message: string } {
  const err = e as { code?: unknown; message?: unknown }
  return {
    code: typeof err?.code === 'string' ? err.code : 'request_failed',
    message: typeof err?.message === 'string' ? err.message : 'The worker did not answer.'
  }
}
