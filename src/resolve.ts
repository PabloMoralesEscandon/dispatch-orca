// Which Orca repo the focused workspace belongs to. `workspace.changed` only carries the branch,
// display name and terminal ids (verified on Orca 1.4.256, see ADR 0005), so this matches them
// against `orca worktree list` and, when that is ambiguous, `orca terminal list`.

export type FocusedContext = {
  branch: string
  displayName: string
  terminals: readonly { id: string; title?: string }[]
}

/** The fields read from `orca worktree list --json` rows. */
export type WorktreeRow = {
  id: string
  repoId: string
  path: string
  branch: string | null
  displayName: string
  /** `local`, or the SSH host of a remote worktree. */
  hostId?: string | null
}
/** The fields read from `orca terminal list --json` rows. */
export type TerminalRow = { handle: string; worktreeId: string | null; worktreePath: string | null }
/** The fields read from `orca repo list --json` rows. */
export type RepoRow = {
  id: string
  path: string
  displayName: string
  gitRemoteIdentity?: { canonicalKey?: string | null } | null
}

export type WorkspaceMatch =
  | { kind: 'found'; repoId: string; worktreePath: string; via: 'name' | 'terminal' }
  | { kind: 'ambiguous'; candidates: { repoId: string; path: string }[] }
  | { kind: 'none' }

export function shortBranch(branch: string | null | undefined): string {
  return (branch ?? '').replace(/^refs\/heads\//, '')
}

/** Worktrees whose display name and branch equal the focused workspace's. */
export function matchByName(context: FocusedContext, worktrees: readonly WorktreeRow[]): WorktreeRow[] {
  const branch = shortBranch(context.branch)
  return worktrees.filter((w) => w.displayName === context.displayName && shortBranch(w.branch) === branch)
}

/** The worktree that owns one of the focused workspace's terminals, if Orca lists it. */
export function matchByTerminal(
  context: FocusedContext,
  terminals: readonly TerminalRow[]
): { repoId: string; worktreePath: string } | null {
  const ids = new Set(context.terminals.map((t) => t.id))
  for (const t of terminals) {
    if (!ids.has(t.handle) || !t.worktreeId) continue
    const sep = t.worktreeId.indexOf('::')
    if (sep <= 0) continue
    return { repoId: t.worktreeId.slice(0, sep), worktreePath: t.worktreePath ?? t.worktreeId.slice(sep + 2) }
  }
  return null
}

/**
 * Name and branch first (one CLI call). A main worktree named `main` or `master` exists in many
 * repos, so when that is not unique, `listTerminals` is asked and a terminal decides.
 */
export async function matchWorkspace(
  context: FocusedContext,
  worktrees: readonly WorktreeRow[],
  listTerminals: () => Promise<readonly TerminalRow[] | null>
): Promise<WorkspaceMatch> {
  const byName = matchByName(context, worktrees)
  if (byName.length === 1)
    return { kind: 'found', repoId: byName[0].repoId, worktreePath: byName[0].path, via: 'name' }
  if (context.terminals.length > 0) {
    const terminals = await listTerminals()
    const hit = terminals ? matchByTerminal(context, terminals) : null
    if (hit) return { kind: 'found', ...hit, via: 'terminal' }
  }
  if (byName.length > 1) return { kind: 'ambiguous', candidates: byName.map((w) => ({ repoId: w.repoId, path: w.path })) }
  return { kind: 'none' }
}
