// Pure parsing, matching, orphan detection, safe-prune planning, ordering and summary rules for
// the Workspaces view (WS-01, WS-02, WS-03, WS-04, DO-09). No Node imports, so the worker, the
// panel, check scenarios and tests share the same rules. Parsing is defensive (ADR 0002):
// malformed fields fall back instead of failing the view, and extra fields added by newer Dispatch
// or Orca releases are ignored.
import {
  normalizeWorktreePath,
  worktreePathFromWorkspaceId,
  type PathNormalizer,
  type TrackedRun
} from './agent-events.ts'
import type {
  BoardData,
  DispatchWorkspace,
  OrcaWorktree,
  PruneItemOutcome,
  TrackedWorktreeRun,
  UnmatchedWorktree,
  ViewError,
  WorkspaceEntry,
  WorkspacesData
} from './protocol.ts'
import { shortBranch } from './resolve.ts'

/** One Dispatch workspace paired with its Orca worktree, before local filesystem/git probes. */
export type WorkspacePair = Omit<WorkspaceEntry, 'status'>

/** Board task ids, states and group prefixes used for orphan detection (WS-03) and safe prune checks (WS-04). */
export type BoardTaskIndex = {
  taskIds: ReadonlySet<string>
  groupPrefixes: readonly string[]
  /** Presentation state per task id on the board, when known (WS-04). */
  taskStates?: ReadonlyMap<string, string>
}

/**
 * Why a Dispatch workspace record is flagged as orphaned (WS-03, DO-09):
 * - `missing-worktree`: its worktree directory does not exist on disk (whether or not Orca still lists it);
 * - `no-orca-worktree`: it has no matching Orca worktree (while Orca's list was not truncated), though
 *   the path still exists on disk or cannot be checked locally;
 * - `task-gone`: its Dispatch task is no longer on the board (`taskState` is null and absent from `board`).
 */
export type WorkspaceOrphanReason = 'missing-worktree' | 'no-orca-worktree' | 'task-gone'

export type WorkspaceOrphan = {
  reasons: WorkspaceOrphanReason[]
  tone: 'danger' | 'warning'
  badge: string
  message: string
}

/** Why an unmatched Orca worktree (no Dispatch workspace record) is flagged as orphaned (WS-03). */
export type WorktreeOrphan = {
  taskId: string
  tasks: string[]
  /** `run`: matched a plugin-launched run in storage; `name`: inferred from worktree name/branch/path. */
  source: 'run' | 'name'
  agent: string | null
  tone: 'danger' | 'warning'
  badge: string
  message: string
}

export type WorkspacesSummary = {
  total: number
  /** Dispatch workspaces matched to an Orca worktree. */
  inOrca: number
  /** Dispatch workspaces whose path does not exist on disk. */
  missing: number
  /** Dispatch workspaces that exist on disk (or unknown) without a matching Orca worktree. */
  notInOrca: number
  /** Dispatch workspaces whose local worktree has uncommitted or untracked changes. */
  dirty: number
  /** Dispatch workspaces whose local worktree is clean. */
  clean: number
  /** Non-main Orca worktrees in this repo with no matching Dispatch workspace record. */
  otherWorktrees: number
  /** Total distinct flagged orphans (orphaned Dispatch records + unmatched worktrees whose task is gone). */
  orphans: number
  /** Dispatch workspace records with no matching worktree (missing on disk, or not in Orca when not truncated). */
  noWorktree: number
  /** Workspaces or unmatched Orca worktrees whose Dispatch task is gone from the board. */
  taskGone: number
  /** Flagged orphans with `danger` severity (missing on disk or confirmed task gone). */
  dangerOrphans: number
}

/**
 * Parses one entry of `dispatch workspace list --json`'s `workspaces` array.
 * Relative paths (if Dispatch ever records one) resolve against `boardDir`.
 */
export function parseDispatchWorkspace(raw: unknown, boardDir?: string): DispatchWorkspace | null {
  if (!isObject(raw)) return null
  const id = nonEmpty(raw.id) ?? nonEmpty(raw.task_id)
  if (!id) return null
  const rawPath = str(raw.path) ?? ''
  const resolvedPath = resolveRelativePath(rawPath, boardDir)
  return {
    id,
    taskId: nonEmpty(raw.task_id) ?? id,
    taskState: nonEmpty(raw.task_state),
    actor: str(raw.actor) ?? '',
    path: resolvedPath,
    branch: str(raw.branch) ?? '',
    state: nonEmpty(raw.state) ?? 'active',
    sequenceTasks: ids(raw.sequence_tasks),
    reviewGate: nonEmpty(raw.review_gate),
    adopted: raw.adopted === true,
    externalId: nonEmpty(raw.external_id),
    createdAt: millis(raw.created_at),
    updatedAt: millis(raw.updated_at)
  }
}

/** Parses one entry of `orca worktree list --json`'s `result.worktrees` array. */
export function parseOrcaWorktree(raw: unknown): OrcaWorktree | null {
  if (!isObject(raw)) return null
  const id = nonEmpty(raw.id)
  const repoId = nonEmpty(raw.repoId)
  const wtPath = nonEmpty(raw.path)
  if (!id || !repoId || !wtPath) return null
  const identity = isObject(raw.identity) ? raw.identity : null
  const git = isObject(raw.git) ? raw.git : null
  const rawBranch = nonEmpty(raw.branch) ?? (git ? nonEmpty(git.branch) : null)
  const branch = rawBranch ? shortBranch(rawBranch) || null : null
  const isMain = raw.isMainWorktree === true || (git !== null && git.isMainWorktree === true)
  const linkedIssue =
    typeof raw.linkedIssue === 'number' && Number.isInteger(raw.linkedIssue) && raw.linkedIssue > 0
      ? raw.linkedIssue
      : null
  return {
    id,
    identityKey: identity ? nonEmpty(identity.key) : null,
    repoId,
    hostId: nonEmpty(raw.hostId) ?? 'local',
    path: wtPath,
    branch,
    displayName: str(raw.displayName) ?? '',
    isMainWorktree: isMain,
    isArchived: raw.isArchived === true,
    linkedIssue
  }
}

/** Strips the `orca:` prefix from a Dispatch workspace's `--external` id, or null for others. */
export function externalWorktreeSelector(externalId: string | null | undefined): string | null {
  if (typeof externalId !== 'string' || !externalId.startsWith('orca:')) return null
  const sel = externalId.slice('orca:'.length).trim()
  return sel.length > 0 ? sel : null
}

/**
 * Pairs Dispatch workspace records with Orca worktrees of the same repo.
 * Matching order:
 * 1. `externalId` (`orca:<worktree id>` or `orca:<identity key>`, or `<repoId>::<path>` normalized);
 * 2. normalized path (`ws.path` == `worktree.path`).
 *
 * Non-main Orca worktrees not matched by any Dispatch record are returned in `otherWorktrees`.
 */
export function pairWorkspaces(
  workspaces: readonly DispatchWorkspace[],
  worktrees: readonly OrcaWorktree[],
  normalize: PathNormalizer = normalizeWorktreePath
): { pairs: WorkspacePair[]; otherWorktrees: OrcaWorktree[] } {
  const byId = new Map<string, OrcaWorktree>()
  const byIdentity = new Map<string, OrcaWorktree>()
  const byPath = new Map<string, OrcaWorktree>()
  for (const wt of worktrees) {
    if (!byId.has(wt.id)) byId.set(wt.id, wt)
    if (wt.identityKey && !byIdentity.has(wt.identityKey)) byIdentity.set(wt.identityKey, wt)
    const norm = normalize(wt.path)
    if (norm && !byPath.has(norm)) byPath.set(norm, wt)
  }

  const matchedIds = new Set<string>()
  const pairs: WorkspacePair[] = workspaces.map((ws) => {
    let worktree: OrcaWorktree | null = null
    let matchedBy: 'external-id' | 'path' | null = null

    const sel = externalWorktreeSelector(ws.externalId)
    if (sel) {
      const identitySel = sel.startsWith('identity:') ? sel.slice('identity:'.length) : sel
      const hit = byId.get(sel) ?? byIdentity.get(sel) ?? byIdentity.get(identitySel) ?? null
      if (hit) {
        worktree = hit
        matchedBy = 'external-id'
      } else {
        const extPath = worktreePathFromWorkspaceId(sel)
        if (extPath) {
          const byExtPath = byPath.get(normalize(extPath)) ?? null
          if (byExtPath) {
            worktree = byExtPath
            matchedBy = 'external-id'
          }
        }
      }
    }

    if (!worktree && ws.path) {
      const hit = byPath.get(normalize(ws.path)) ?? null
      if (hit) {
        worktree = hit
        matchedBy = 'path'
      }
    }

    if (worktree) matchedIds.add(worktree.id)

    return {
      workspace: ws,
      worktree,
      matchedBy,
      branch: worktree ? worktree.branch : ws.branch || null,
      path: worktree?.path || ws.path
    }
  })

  const otherWorktrees = worktrees.filter((wt) => !wt.isMainWorktree && !matchedIds.has(wt.id))
  return { pairs, otherWorktrees }
}

/**
 * Orders workspace entries so active work sits above completed workspaces, keeping Dispatch's own
 * order within each tier: `doing` → `review` → other non-done (or missing task) → `done`.
 */
export function sortWorkspaceEntries(entries: readonly WorkspaceEntry[]): WorkspaceEntry[] {
  return entries
    .map((entry, index) => ({ entry, index, rank: stateRank(entry.workspace.taskState) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((x) => x.entry)
}

function stateRank(state: string | null): number {
  switch (state) {
    case 'doing':
      return 0
    case 'review':
      return 1
    case 'done':
      return 3
    default:
      return 2
  }
}

/** Parses `git status --porcelain` stdout into dirty boolean and changed/untracked entry count. */
export function parsePorcelainStatus(stdout: string): { dirty: boolean; dirtyFiles: number } {
  const dirtyFiles = stdout.split(/\r?\n/).filter((line) => line.length > 0).length
  return { dirty: dirtyFiles > 0, dirtyFiles }
}

/** Builds a lookup index of board task ids, states and group prefixes for orphan detection (WS-03) and safe prune checks (WS-04). */
export function boardTaskIndex(board: Pick<BoardData, 'tasks' | 'groups'>): BoardTaskIndex {
  const taskIds = new Set<string>()
  const taskStates = new Map<string, string>()
  for (const t of board.tasks) {
    if (t.id) {
      taskIds.add(t.id)
      taskStates.set(t.id, t.state)
    }
  }
  const seen = new Set<string>()
  const groupPrefixes: string[] = []
  for (const g of board.groups) {
    const p = g.prefix.trim() || g.id.trim()
    if (p && !seen.has(p)) {
      seen.add(p)
      groupPrefixes.push(p)
    }
  }
  return { taskIds, groupPrefixes, taskStates }
}

/**
 * Classifies whether a Dispatch workspace entry is orphaned (WS-03, DO-09):
 * - missing worktree directory on disk (always checked, even when `orcaTruncated` is true);
 * - no matching Orca worktree (only when `orcaTruncated` is false);
 * - Dispatch task is gone (`taskState` is null and absent from `board`).
 *
 * Workspace records already marked `removed` in Dispatch are not flagged as missing a worktree;
 * if one still matches a live Orca worktree whose task is gone, only `task-gone` is reported.
 */
export function workspaceOrphan(
  entry: WorkspaceEntry,
  options: { orcaTruncated?: boolean; board?: BoardTaskIndex } = {}
): WorkspaceOrphan | null {
  const removed = entry.workspace.state === 'removed'
  const taskGone =
    entry.workspace.taskState === null && !(options.board?.taskIds.has(entry.workspace.taskId) ?? false)
  const reasons: WorkspaceOrphanReason[] = []
  if (!removed) {
    if (entry.status.exists === false) reasons.push('missing-worktree')
    else if (!entry.worktree && !options.orcaTruncated) reasons.push('no-orca-worktree')
  }
  if (taskGone && (!removed || entry.worktree !== null)) {
    reasons.push('task-gone')
  }
  if (reasons.length === 0) return null

  const hasMissing = reasons.includes('missing-worktree')
  const hasNoOrca = reasons.includes('no-orca-worktree')
  const hasTaskGone = reasons.includes('task-gone')
  const tone: 'danger' | 'warning' = hasMissing || hasTaskGone ? 'danger' : 'warning'

  let badge: string
  let message: string
  if (hasTaskGone && hasMissing) {
    badge = 'orphan · task gone · no worktree'
    message = `Orphaned Dispatch record: task ${entry.workspace.taskId} is no longer on the board and its worktree is missing on disk.`
  } else if (hasTaskGone && hasNoOrca) {
    badge = 'orphan · task gone · not in Orca'
    message = `Orphaned Dispatch record: task ${entry.workspace.taskId} is no longer on the board and there is no matching Orca worktree.`
  } else if (hasTaskGone) {
    badge = 'orphan · task gone'
    message = entry.worktree
      ? `Orphaned worktree: task ${entry.workspace.taskId} is no longer on the board.`
      : `Orphaned workspace: task ${entry.workspace.taskId} is no longer on the board.`
  } else if (hasMissing) {
    badge = 'orphan · no worktree'
    message = entry.worktree
      ? 'Orphaned workspace: worktree directory is missing on disk.'
      : 'Orphaned Dispatch record: worktree is missing on disk and not in Orca.'
  } else {
    badge = 'orphan · no matching worktree'
    message =
      entry.status.exists === true
        ? 'Orphaned Dispatch record: no matching Orca worktree (directory still exists on disk).'
        : 'Orphaned Dispatch record: no matching Orca worktree.'
  }

  return { reasons, tone, badge, message }
}

/**
 * Finds the newest plugin-launched run (from `runs` storage) that created `worktreePath` on
 * `boardDir`, or null if none matches. Used by the worker to attach provenance to unmatched
 * Orca worktrees so deleted tasks can be detected even after `dispatch workspace remove`.
 */
export function matchTrackedRunForWorktree(
  worktreePath: string,
  boardDir: string,
  runs: readonly TrackedRun[],
  normalize: PathNormalizer = normalizeWorktreePath
): TrackedWorktreeRun | null {
  const wantDir = normalize(boardDir)
  const wantPath = normalize(worktreePath)
  if (!wantDir || !wantPath) return null
  let best: TrackedRun | null = null
  for (const r of runs) {
    if (normalize(r.dir) !== wantDir) continue
    if (normalize(r.worktree.path) !== wantPath) continue
    if (!best || r.startedAt >= best.startedAt) best = r
  }
  if (!best) return null
  return {
    taskId: best.taskId,
    tasks: best.tasks.length > 0 ? [...best.tasks] : [best.taskId],
    agent: best.agent
  }
}

/**
 * Extracts distinct Dispatch task ids (`<PREFIX>-<digits>`) matching this board's known group
 * prefixes from an Orca worktree's display name, branch or directory basename. Case-sensitive
 * with separator boundaries so normal branches (e.g. `manual-spike`, `do-1`, `PR-42`) do not match.
 */
export function inferWorktreeTaskIds(
  worktree: Pick<OrcaWorktree, 'displayName' | 'branch' | 'path'>,
  groupPrefixes: readonly string[]
): string[] {
  const prefixes = [...new Set(groupPrefixes.map((p) => p.trim()).filter(Boolean))].sort((a, b) => b.length - a.length)
  if (prefixes.length === 0) return []
  const escaped = prefixes.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const pattern = new RegExp(`(?<=^|[/\\\\\\-_.\\s])((?:${escaped.join('|')})-\\d+)(?=$|[/\\\\\\-_.\\s])`, 'g')
  const sources = [worktree.displayName, worktree.branch ?? '', pathBasename(worktree.path)]
  const seen = new Set<string>()
  const found: string[] = []
  for (const text of sources) {
    if (!text) continue
    pattern.lastIndex = 0
    for (const match of text.matchAll(pattern)) {
      const id = match[1]
      if (id && !seen.has(id)) {
        seen.add(id)
        found.push(id)
      }
    }
  }
  return found
}

/**
 * Classifies whether an unmatched Orca worktree (no Dispatch workspace record) belongs to a
 * Dispatch task that is no longer on the board (WS-03, DO-09).
 *
 * Checks plugin-stored `trackedRun` first (exact provenance), then falls back to inferring
 * task ids matching `board.groupPrefixes` from the worktree's name, branch or folder basename.
 * Never flags a worktree if any associated task still exists on `board`.
 */
export function unmatchedWorktreeOrphan(item: UnmatchedWorktree, board?: BoardTaskIndex): WorktreeOrphan | null {
  if (!board) return null
  const run = item.trackedRun
  if (run && run.taskId) {
    const runTasks = run.tasks.length > 0 ? run.tasks : [run.taskId]
    if (runTasks.some((id) => board.taskIds.has(id))) return null
    const agentPart = run.agent ? ` with ${run.agent}` : ''
    return {
      taskId: run.taskId,
      tasks: runTasks,
      source: 'run',
      agent: run.agent || null,
      tone: 'danger',
      badge: 'orphan · task gone',
      message:
        runTasks.length > 1
          ? `Orphaned worktree: launched${agentPart} for ${runTasks.join(' → ')}, none of which are on the board.`
          : `Orphaned worktree: launched${agentPart} for task ${run.taskId}, which is no longer on the board.`
    }
  }

  const candidates = inferWorktreeTaskIds(item.worktree, board.groupPrefixes)
  if (candidates.length === 0 || candidates.some((id) => board.taskIds.has(id))) return null
  return {
    taskId: candidates[0],
    tasks: candidates,
    source: 'name',
    agent: null,
    tone: 'warning',
    badge: 'orphan · task gone',
    message:
      candidates.length > 1
        ? `Orphaned worktree: names ${candidates.join(', ')}, none of which are on the board.`
        : `Orphaned worktree: names task ${candidates[0]}, which is no longer on the board.`
  }
}

/** One-line breakdown sentence for the Workspaces orphan callout banner. */
export function orphanSummarySentence(summary: Pick<WorkspacesSummary, 'orphans' | 'noWorktree' | 'taskGone'>): string {
  if (summary.orphans <= 0) return ''
  const both = Math.max(0, summary.noWorktree + summary.taskGone - summary.orphans)
  const nw = summary.noWorktree
  const tg = summary.taskGone
  if (both === 0) {
    if (nw > 0 && tg > 0) {
      return `${nw} Dispatch ${nw === 1 ? 'record has' : 'records have'} no matching worktree; ${tg} ${tg === 1 ? 'worktree belongs to a task' : 'worktrees belong to tasks'} no longer on the board.`
    }
    if (nw > 0) {
      return `${nw} Dispatch ${nw === 1 ? 'record has' : 'records have'} no matching worktree.`
    }
    return `${tg} ${tg === 1 ? 'worktree belongs to a task' : 'worktrees belong to tasks'} no longer on the board.`
  }
  if (nw === both && tg === both) {
    return `${both} Dispatch ${both === 1 ? 'record has' : 'records have'} no matching worktree and a task no longer on the board.`
  }
  return `${nw} Dispatch ${nw === 1 ? 'record has' : 'records have'} no matching worktree and ${tg} ${tg === 1 ? 'item has a task' : 'items have tasks'} no longer on the board (${both} ${both === 1 ? 'has' : 'have'} both).`
}

/** Counts shown at the top of the Workspaces view. */
export function workspaceSummary(
  data: Pick<WorkspacesData, 'entries' | 'otherWorktrees'> & { orcaTruncated?: boolean },
  board?: BoardTaskIndex
): WorkspacesSummary {
  let inOrca = 0
  let missing = 0
  let notInOrca = 0
  let dirty = 0
  let clean = 0
  let orphans = 0
  let noWorktree = 0
  let taskGone = 0
  let dangerOrphans = 0
  const orcaTruncated = data.orcaTruncated === true
  for (const e of data.entries) {
    if (e.worktree) inOrca++
    if (e.status.exists === false) missing++
    else if (!e.worktree) notInOrca++
    if (e.status.dirty === true) dirty++
    else if (e.status.dirty === false) clean++
    const orphan = workspaceOrphan(e, { orcaTruncated, board })
    if (orphan) {
      orphans++
      if (orphan.tone === 'danger') dangerOrphans++
      if (orphan.reasons.includes('missing-worktree') || orphan.reasons.includes('no-orca-worktree')) noWorktree++
      if (orphan.reasons.includes('task-gone')) taskGone++
    }
  }
  for (const item of data.otherWorktrees) {
    const orphan = unmatchedWorktreeOrphan(item, board)
    if (orphan) {
      orphans++
      taskGone++
      if (orphan.tone === 'danger') dangerOrphans++
    }
  }
  return {
    total: data.entries.length,
    inOrca,
    missing,
    notInOrca,
    dirty,
    clean,
    otherWorktrees: data.otherWorktrees.length,
    orphans,
    noWorktree,
    taskGone,
    dangerOrphans
  }
}

/** Tooltip for an Orca worktree's Open button (WS-02, DO-09). */
export function openWorkspaceTooltip(worktree: Pick<OrcaWorktree, 'displayName' | 'branch' | 'path' | 'hostId'>): string {
  const label = worktree.displayName || worktree.branch || worktree.path
  const remote = worktree.hostId && worktree.hostId !== 'local' ? ` on ${worktree.hostId}` : ''
  return `Open ${label}${remote} in Orca (workspace.open)`
}

/** Maps a host `workspace.open` rejection into a user-facing `ViewError` (WS-02, DO-09). */
export function workspaceOpenError(code: string, message: string, workspaceId: string): ViewError {
  const cleanCode = code.trim() || 'action_failed'
  const cleanMessage = message.trim()
  if (cleanCode === 'cancelled') {
    return { code: 'cancelled', message: 'Cancelled.', command: 'workspace.open' }
  }
  if (cleanCode === 'capability_denied' || cleanCode === 'consent_required') {
    return {
      code: cleanCode,
      message: "Orca did not allow workspace.open. Approve Dispatch Orca's workspace:write access in Orca to open workspaces.",
      command: 'workspace.open',
      ...(cleanMessage ? { detail: cleanMessage } : {})
    }
  }
  if (cleanCode === 'unknown_method' || cleanCode === 'not_permitted') {
    return {
      code: 'workspace_open_unsupported',
      message: 'This Orca host does not support opening workspaces from the plugin (workspace.open).',
      command: 'workspace.open',
      ...(cleanMessage ? { detail: cleanMessage } : {})
    }
  }
  if (
    cleanCode === 'action_failed' &&
    /selector_not_found|work(?:space|tree)[_\s]+not[_\s]+found|unknown[_\s]+work(?:space|tree)/i.test(cleanMessage)
  ) {
    return {
      code: 'workspace_not_found',
      message: 'Orca no longer has this workspace. Refresh Workspaces to update the list.',
      command: 'workspace.open',
      detail: cleanMessage
    }
  }
  if (cleanCode === 'unavailable') {
    return {
      code: 'unavailable',
      message: cleanMessage || 'Orca cannot open workspaces right now (the desktop window may be unavailable).',
      command: 'workspace.open'
    }
  }
  return {
    code: cleanCode,
    message: cleanMessage || `Could not open workspace ${workspaceId}.`,
    command: 'workspace.open'
  }
}

/**
 * Why a Dispatch workspace entry is NOT eligible for safe "Prune done" (WS-04, DO-09):
 * - `removed`: workspace record is already marked `removed` in Dispatch;
 * - `task-not-done`: primary task or any task in `sequenceTasks` is not `done` (or is gone from the board);
 * - `main-worktree`: points at the repository's main worktree;
 * - `remote-worktree`: on a remote host where local cleanliness cannot be verified;
 * - `missing-worktree`: directory does not exist on disk;
 * - `dirty-worktree`: `git status --porcelain` found uncommitted or untracked changes;
 * - `status-unknown`: existence or git cleanliness could not be verified locally;
 * - `not-in-orca`: adopted workspace has no matching Orca worktree, or Orca returned a truncated list;
 * - `shared-worktree`: another active Dispatch workspace shares the same worktree path or Orca worktree id.
 */
export type PruneSkipReason =
  | 'removed'
  | 'task-not-done'
  | 'main-worktree'
  | 'remote-worktree'
  | 'missing-worktree'
  | 'dirty-worktree'
  | 'status-unknown'
  | 'not-in-orca'
  | 'shared-worktree'

export type PruneCandidate = {
  entry: WorkspaceEntry
  /** `orca`: paired with a local Orca worktree; `dispatch`: Dispatch-created clean local worktree not in Orca. */
  mode: 'orca' | 'dispatch'
  /** Human-readable display label (worktree name, branch, path or workspace id). */
  label: string
}

export type PruneSkippedEntry = {
  entry: WorkspaceEntry
  reason: PruneSkipReason
  message: string
}

export type PruneDecision =
  | { eligible: true; candidate: PruneCandidate }
  | { eligible: false; reason: PruneSkipReason; message: string; primaryDone: boolean }

export type PrunePlan = {
  /** Clean, local, non-main workspaces whose task(s) are all done: safe to prune after confirmation. */
  candidates: PruneCandidate[]
  /** Workspaces whose primary task is done, but skipped for safety (dirty, missing, incomplete sequence, etc.). */
  skippedDone: PruneSkippedEntry[]
}

export type PrunePlanOptions = {
  orcaTruncated?: boolean
  normalize?: PathNormalizer
  /**
   * When true (used by the worker with a fresh `dispatch list all`), every task id in the
   * workspace must exist in `board.taskStates` and be `done`. When false (panel preview),
   * `ws.taskId` trusts `ws.taskState === 'done'` unless `board.taskStates` contradicts it, while
   * extra `sequenceTasks` still require `board.taskStates` to confirm `done`.
   */
  requireAllTasksOnBoard?: boolean
}

/** Distinct task ids covered by a Dispatch workspace (`taskId` plus any `sequenceTasks`). */
export function workspaceTaskIds(ws: Pick<DispatchWorkspace, 'taskId' | 'sequenceTasks'>): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const id of [ws.taskId, ...ws.sequenceTasks]) {
    if (id && !seen.has(id)) {
      seen.add(id)
      out.push(id)
    }
  }
  return out
}

/** Human-readable label for a workspace entry in prune previews and outcomes. */
export function workspaceLabel(entry: Pick<WorkspaceEntry, 'workspace' | 'worktree' | 'branch' | 'path'>): string {
  return entry.worktree?.displayName || entry.branch || entry.path || entry.workspace.id
}

/**
 * Evaluates a single Dispatch workspace entry against all safe-prune rules (WS-04, DO-09),
 * before cross-entry shared-worktree checks. Never approves dirty, missing, unknown-status,
 * remote, main, removed, orphan, or incomplete-sequence workspaces.
 */
export function classifyPruneEntry(
  entry: WorkspaceEntry,
  board?: BoardTaskIndex,
  options: Pick<PrunePlanOptions, 'orcaTruncated' | 'requireAllTasksOnBoard'> = {}
): PruneDecision {
  const ws = entry.workspace
  const taskStates = board?.taskStates
  const boardPrimaryState = taskStates?.get(ws.taskId) ?? null
  const primaryDone = ws.taskState === 'done' && (boardPrimaryState === null || boardPrimaryState === 'done')

  if (ws.state === 'removed') {
    return { eligible: false, reason: 'removed', message: 'Workspace record is already marked removed.', primaryDone: false }
  }

  const tasks = workspaceTaskIds(ws)
  if (tasks.length === 0) {
    return { eligible: false, reason: 'task-not-done', message: 'Workspace has no associated task.', primaryDone: false }
  }

  if (ws.taskState !== 'done') {
    const label = ws.taskState ? `Task ${ws.taskId} is ${ws.taskState} (not done).` : `Task ${ws.taskId} is no longer on the board.`
    return { eligible: false, reason: 'task-not-done', message: label, primaryDone: false }
  }
  if (options.requireAllTasksOnBoard && (!taskStates || !taskStates.has(ws.taskId))) {
    return { eligible: false, reason: 'task-not-done', message: `Task ${ws.taskId} is no longer on the board.`, primaryDone: false }
  }
  if (boardPrimaryState !== null && boardPrimaryState !== 'done') {
    return { eligible: false, reason: 'task-not-done', message: `Task ${ws.taskId} is ${boardPrimaryState} (not done).`, primaryDone: false }
  }

  for (const id of tasks) {
    if (id === ws.taskId) continue
    const state = taskStates?.get(id)
    if (state !== 'done') {
      const msg =
        state !== undefined
          ? `Sequence task ${id} is ${state} (not done).`
          : `Sequence task ${id} could not be confirmed done.`
      return { eligible: false, reason: 'task-not-done', message: msg, primaryDone }
    }
  }

  if (entry.worktree?.isMainWorktree) {
    return { eligible: false, reason: 'main-worktree', message: 'Cannot remove the main repository worktree.', primaryDone }
  }
  if (entry.worktree && entry.worktree.hostId !== 'local') {
    return {
      eligible: false,
      reason: 'remote-worktree',
      message: `Remote worktree on ${entry.worktree.hostId} cannot be verified clean locally.`,
      primaryDone
    }
  }
  if (entry.status.exists === false) {
    return { eligible: false, reason: 'missing-worktree', message: 'Worktree directory is missing on disk.', primaryDone }
  }
  if (entry.status.exists !== true) {
    return { eligible: false, reason: 'status-unknown', message: 'Could not verify that the worktree directory exists.', primaryDone }
  }
  if (entry.status.dirty === true) {
    const count = entry.status.dirtyFiles
    const detail = count ? ` (${count} ${count === 1 ? 'change' : 'changes'})` : ''
    return {
      eligible: false,
      reason: 'dirty-worktree',
      message: `Worktree has uncommitted changes${detail}.`,
      primaryDone
    }
  }
  if (entry.status.dirty !== false) {
    return {
      eligible: false,
      reason: 'status-unknown',
      message: 'Could not verify that the worktree is clean (git status unknown).',
      primaryDone
    }
  }

  if (!entry.worktree) {
    if (options.orcaTruncated) {
      return {
        eligible: false,
        reason: 'not-in-orca',
        message: 'Orca returned a partial worktree list, so Orca ownership could not be verified.',
        primaryDone
      }
    }
    if (ws.adopted) {
      return {
        eligible: false,
        reason: 'not-in-orca',
        message: 'Adopted workspace has no matching Orca worktree.',
        primaryDone
      }
    }
    return { eligible: true, candidate: { entry, mode: 'dispatch', label: workspaceLabel(entry) } }
  }

  return { eligible: true, candidate: { entry, mode: 'orca', label: workspaceLabel(entry) } }
}

/**
 * Computes which Dispatch workspaces can be safely pruned under "Prune done" (WS-04, DO-09),
 * plus which done workspaces are kept untouched for safety. Never considers unmatched
 * `otherWorktrees` (worktrees without a Dispatch workspace record) or shared worktrees.
 */
export function planPruneDone(
  data: Pick<WorkspacesData, 'entries' | 'orcaTruncated'>,
  board?: BoardTaskIndex,
  options: PrunePlanOptions = {}
): PrunePlan {
  const normalize = options.normalize ?? normalizeWorktreePath
  const activeByPath = new Map<string, WorkspaceEntry[]>()
  const activeByWorktreeId = new Map<string, WorkspaceEntry[]>()
  for (const e of data.entries) {
    if (e.workspace.state === 'removed') continue
    const norm = e.path ? normalize(e.path) : ''
    if (norm) {
      const list = activeByPath.get(norm)
      if (list) list.push(e)
      else activeByPath.set(norm, [e])
    }
    if (e.worktree) {
      const list = activeByWorktreeId.get(e.worktree.id)
      if (list) list.push(e)
      else activeByWorktreeId.set(e.worktree.id, [e])
    }
  }

  const candidates: PruneCandidate[] = []
  const skippedDone: PruneSkippedEntry[] = []
  for (const entry of data.entries) {
    const decision = classifyPruneEntry(entry, board, {
      orcaTruncated: data.orcaTruncated || options.orcaTruncated,
      requireAllTasksOnBoard: options.requireAllTasksOnBoard
    })
    if (!decision.eligible) {
      if (decision.primaryDone) {
        skippedDone.push({ entry, reason: decision.reason, message: decision.message })
      }
      continue
    }

    const norm = entry.path ? normalize(entry.path) : ''
    const pathSharers = norm ? (activeByPath.get(norm) ?? []) : []
    const idSharers = entry.worktree ? (activeByWorktreeId.get(entry.worktree.id) ?? []) : []
    const others = [...new Set([...pathSharers, ...idSharers])].filter((o) => o.workspace.id !== entry.workspace.id)
    if (others.length > 0) {
      skippedDone.push({
        entry,
        reason: 'shared-worktree',
        message: `Worktree is shared with active workspace ${others.map((o) => o.workspace.id).join(', ')}.`
      })
      continue
    }

    candidates.push(decision.candidate)
  }

  return { candidates, skippedDone }
}

const SKIP_SHORT_LABEL: Record<PruneSkipReason, string> = {
  removed: 'already removed',
  'task-not-done': 'sequence not done',
  'main-worktree': 'main worktree',
  'remote-worktree': 'remote',
  'missing-worktree': 'missing on disk',
  'dirty-worktree': 'dirty',
  'status-unknown': 'git status unknown',
  'not-in-orca': 'not in Orca',
  'shared-worktree': 'shared worktree'
}

/** Tooltip for the Workspaces tab's "Prune done" button (WS-04, DO-09). */
export function pruneButtonTooltip(plan: PrunePlan, blockedReason?: string | null): string {
  if (blockedReason) return blockedReason
  const n = plan.candidates.length
  if (n > 0) {
    return n === 1
      ? 'Remove 1 clean worktree whose task is done (asks for confirmation)'
      : `Remove ${n} clean worktrees whose tasks are done (asks for confirmation)`
  }
  if (plan.skippedDone.length > 0) {
    const counts = new Map<PruneSkipReason, number>()
    for (const s of plan.skippedDone) counts.set(s.reason, (counts.get(s.reason) ?? 0) + 1)
    const parts = [...counts.entries()].map(([reason, count]) => `${count} ${SKIP_SHORT_LABEL[reason]}`)
    return `No clean done worktrees to prune (${parts.join(', ')})`
  }
  return 'No clean worktrees whose tasks are done'
}

/** Concise sentence naming done workspaces left untouched for safety (shown inside confirmation). */
export function skippedDoneSummary(
  skipped: readonly { taskId: string; reason: PruneSkipReason }[],
  limit = 4
): string {
  if (skipped.length === 0) return ''
  const shown = skipped.slice(0, limit).map((s) => `${s.taskId} (${SKIP_SHORT_LABEL[s.reason]})`)
  const rest = skipped.length - shown.length
  const head = skipped.length === 1 ? 'Leaving 1 done workspace untouched' : `Leaving ${skipped.length} done workspaces untouched`
  return `${head}: ${shown.join(', ')}${rest > 0 ? `, +${rest} more` : ''}.`
}

/** Summarizes a `workspaces.prune` result into tone, title and message for the Workspaces callout. */
export function pruneOutcomeSummary(items: readonly PruneItemOutcome[]): {
  tone: 'success' | 'warning' | 'danger'
  title: string
  message: string
} {
  const pruned = items.filter((i) => i.status === 'pruned')
  const skipped = items.filter((i) => i.status === 'skipped')
  const failed = items.filter((i) => i.status === 'failed')
  const warned = pruned.filter((i) => Boolean(i.warning))
  const noun = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

  if (failed.length > 0) {
    const title =
      pruned.length > 0
        ? `Pruned ${noun(pruned.length, 'workspace')}, ${noun(failed.length, 'failure')}`
        : `Could not prune ${noun(failed.length, 'workspace')}`
    const parts: string[] = []
    if (pruned.length > 0) parts.push(`Removed ${pruned.map((i) => i.taskId).join(', ')}.`)
    if (skipped.length > 0) parts.push(`Skipped ${noun(skipped.length, 'workspace')} for safety.`)
    parts.push(`${noun(failed.length, 'workspace')} failed to prune.`)
    return { tone: 'danger', title, message: parts.join(' ') }
  }

  if (skipped.length > 0 || warned.length > 0) {
    if (pruned.length === 0) {
      return {
        tone: 'warning',
        title: `Skipped ${noun(skipped.length, 'workspace')}`,
        message: 'No worktrees were removed; each selected workspace was skipped for safety.'
      }
    }
    const title =
      skipped.length > 0
        ? `Pruned ${noun(pruned.length, 'workspace')}, skipped ${skipped.length}`
        : `Pruned ${noun(pruned.length, 'workspace')} with ${noun(warned.length, 'warning')}`
    const parts = [`Removed ${pruned.map((i) => i.taskId).join(', ')}. Local git branches were kept.`]
    if (skipped.length > 0) parts.push(`Skipped ${noun(skipped.length, 'workspace')} whose state changed since confirmation.`)
    return { tone: 'warning', title, message: parts.join(' ') }
  }

  if (pruned.length === 0) {
    return { tone: 'warning', title: 'Nothing pruned', message: 'No workspaces were pruned.' }
  }

  return {
    tone: 'success',
    title: `Pruned ${noun(pruned.length, 'done workspace')}`,
    message: `Removed ${pruned.map((i) => i.taskId).join(', ')}. Local git branches were kept.`
  }
}

/** Title for a whole-request `workspaces.prune` failure callout. */
export function pruneErrorTitle(code: string): string {
  switch (code) {
    case 'json_unsupported':
      return 'This dispatch cannot prune workspaces from the panel'
    case 'not_installed':
      return 'dispatch is not installed'
    case 'not_executable':
      return 'dispatch cannot run'
    case 'orca_not_found':
      return 'orca CLI not found'
    case 'busy':
      return 'Board is busy'
    case 'board_mismatch':
      return 'Board is for another repo'
    default:
      return 'Could not prune workspaces'
  }
}

function pathBasename(p: string): string {
  const trimmed = p.replace(/[\\/]+$/, '')
  if (!trimmed) return ''
  const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed
}

function resolveRelativePath(rawPath: string, boardDir?: string): string {
  if (!rawPath) return ''
  if (rawPath.startsWith('/') || /^[A-Za-z]:[\\/]/.test(rawPath) || !boardDir) return rawPath
  const base = boardDir.replace(/[\\/]+$/, '')
  return normalizeWorktreePath(`${base}/${rawPath}`)
}

function ids(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((d): d is string => typeof d === 'string' && d.length > 0) : []
}

function millis(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v * 1000 : null
}

function nonEmpty(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v : null
}

function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
