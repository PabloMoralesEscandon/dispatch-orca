// Pure parsing, matching, ordering and summary rules for the Workspaces view (WS-01, DO-09).
// No Node imports, so the worker, the panel, check scenarios and tests share the same rules.
// Parsing is defensive (ADR 0002): malformed fields fall back instead of failing the view, and
// extra fields added by newer Dispatch or Orca releases are ignored.
import { normalizeWorktreePath, worktreePathFromWorkspaceId, type PathNormalizer } from './agent-events.ts'
import type { DispatchWorkspace, OrcaWorktree, ViewError, WorkspaceEntry, WorkspacesData } from './protocol.ts'
import { shortBranch } from './resolve.ts'

/** One Dispatch workspace paired with its Orca worktree, before local filesystem/git probes. */
export type WorkspacePair = Omit<WorkspaceEntry, 'status'>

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

/** Counts shown at the top of the Workspaces view. */
export function workspaceSummary(data: Pick<WorkspacesData, 'entries' | 'otherWorktrees'>): WorkspacesSummary {
  let inOrca = 0
  let missing = 0
  let notInOrca = 0
  let dirty = 0
  let clean = 0
  for (const e of data.entries) {
    if (e.worktree) inOrca++
    if (e.status.exists === false) missing++
    else if (!e.worktree) notInOrca++
    if (e.status.dirty === true) dirty++
    else if (e.status.dirty === false) clean++
  }
  return {
    total: data.entries.length,
    inOrca,
    missing,
    notInOrca,
    dirty,
    clean,
    otherWorktrees: data.otherWorktrees.length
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
