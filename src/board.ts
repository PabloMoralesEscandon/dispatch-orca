// Turns Dispatch's JSON (`list all --json` and `status --json`, schema_version 1) into the board
// the panel draws. Parsing is defensive (ADR 0002): a field of the wrong type falls back instead of
// failing the whole board, and fields a newer Dispatch adds are ignored. No Node imports, so the
// check scenarios can build boards from recorded output with the same code.
import type { DispatchEnvelope } from './dispatch.ts'
import type { BoardData, GroupView, IssueLink, TaskView, WarningView } from './protocol.ts'

/** Descriptions are only searched in the board; the inspector (DO-05) reads the task in full. */
export const DESCRIPTION_LIMIT = 300

export function boardData(input: {
  dir: string
  /** `board.repo_path` resolved against `dir` by the caller. */
  repoPath: string
  list: DispatchEnvelope
  status: DispatchEnvelope
  stamp: string | null
}): BoardData {
  const { dir, repoPath, list, status, stamp } = input
  return {
    dir,
    name: list.board.name,
    repoPath,
    total: list.summary.total,
    counts: list.summary.states,
    warnings: status.warnings.map(parseWarning).filter((w): w is WarningView => w !== null),
    groups: list.board.groups.map(parseGroup).filter((g): g is GroupView => g !== null),
    tasks: list.tasks.map(parseTask).filter((t): t is TaskView => t !== null),
    stamp
  }
}

export function parseGroup(raw: unknown): GroupView | null {
  if (!isObject(raw) || typeof raw.id !== 'string') return null
  return {
    id: raw.id,
    name: str(raw.name) ?? raw.id,
    prefix: str(raw.prefix) ?? raw.id,
    description: str(raw.description) ?? ''
  }
}

export function parseTask(raw: unknown): TaskView | null {
  if (!isObject(raw) || typeof raw.id !== 'string') return null
  const description = str(raw.description) ?? ''
  return {
    id: raw.id,
    title: str(raw.title) ?? '',
    description: description.length > DESCRIPTION_LIMIT ? `${description.slice(0, DESCRIPTION_LIMIT)}…` : description,
    group: str(raw.group) ?? '',
    state: str(raw.state) ?? str(raw.stored_state) ?? 'unknown',
    requiresReview: raw.requires_review === true,
    commits: Array.isArray(raw.commits) ? raw.commits.length : 0,
    assignedTo: actor(raw.assigned_to),
    startedBy: actor(raw.started_by),
    completedBy: actor(raw.completed_by),
    blockedBy: Array.isArray(raw.blocked_by) ? raw.blocked_by.filter((d): d is string => typeof d === 'string') : [],
    issue: parseIssue(raw.issue),
    workspace: parseWorkspace(raw.workspace)
  }
}

/** `{ repo, number, url }`, or null: absent (Dispatch before #1), null (no link) or malformed. */
export function parseIssue(raw: unknown): IssueLink | null {
  if (!isObject(raw)) return null
  const { repo, number, url } = raw
  if (typeof repo !== 'string' || typeof number !== 'number' || !Number.isInteger(number) || number <= 0) return null
  return {
    repo,
    number,
    url: typeof url === 'string' && url.startsWith('https://') ? url : `https://github.com/${repo}/issues/${number}`
  }
}

function parseWorkspace(raw: unknown): TaskView['workspace'] {
  if (!isObject(raw)) return null
  return { actor: str(raw.actor) ?? '', branch: str(raw.branch) ?? '' }
}

function parseWarning(raw: unknown): WarningView | null {
  if (!isObject(raw) || typeof raw.message !== 'string') return null
  return { code: str(raw.code) ?? '', message: raw.message, taskId: str(raw.task_id) }
}

/** Dispatch prints unset actors as null; treat an empty string the same. */
function actor(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v : null
}

function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
