// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
// Types only, so the panel can import it without pulling in the worker's Node modules.

/** What the focused workspace is, as `workspace.changed` reports it. */
export type WorkspaceContext = {
  branch: string
  displayName: string
  terminals: { id: string; title?: string }[]
}

export type RepoSummary = {
  /** Orca repo id. */
  id: string
  name: string
  /** The repo's main worktree: the path `dispatch init` records. */
  path: string
  /** `owner/repo` of its remote, when Orca knows one. */
  slug: string | null
}

export type StateCounts = {
  proposed: number
  ready: number
  blocked: number
  doing: number
  review: number
  done: number
  paused: number
}

/** A Dispatch group, in board order. */
export type GroupView = { id: string; name: string; prefix: string; description: string }

/** The GitHub issue a task links (Dispatch#1). Older Dispatch builds have no such field: null. */
export type IssueLink = { repo: string; number: number; url: string }

/** One task as the board shows it: the fields of Dispatch's task object the panel reads. */
export type TaskView = {
  id: string
  title: string
  /** Shortened to `DESCRIPTION_LIMIT` characters: it is only searched here; DO-05 shows it in full. */
  description: string
  /** Group id (equal to its prefix in Dispatch today). */
  group: string
  /** Presentation state (`TaskState`), kept as text so a state added by a newer Dispatch still shows. */
  state: string
  requiresReview: boolean
  commits: number
  assignedTo: string | null
  startedBy: string | null
  completedBy: string | null
  blockedBy: string[]
  issue: IssueLink | null
  /** The active workspace covering the task, when there is one. */
  workspace: { actor: string; branch: string } | null
}

export type WarningView = { code: string; message: string; taskId: string | null }

export type BoardSummary = {
  /** The workflow directory that holds dispatch.json. */
  dir: string
  name: string
  /** The repo path the board records, resolved against `dir`. */
  repoPath: string
  total: number
  counts: StateCounts
  /** What `dispatch status --json` warns about. */
  warnings: WarningView[]
}

/** The whole board: `dispatch list all --json` plus the warnings of `dispatch status --json`. */
export type BoardData = BoardSummary & {
  groups: GroupView[]
  tasks: TaskView[]
  /** dispatch.json's identity when it was read (see `board.watch`); null if it could not be stat'ed. */
  stamp: string | null
}

export type ViewError = {
  /** A `DispatchErrorCode`, an `OrcaErrorCode`, or `inside_repo` / `board_mismatch` / `invalid_dir` / `unknown_repo`. */
  code: string
  message: string
  /** The command that failed, when one did. */
  command?: string
  /** Dispatch's or orca's own error text. */
  detail?: string
}

export type BoardView =
  /** No workspace is focused. */
  | { state: 'no-workspace' }
  /** The focused workspace could not be tied to one Orca repo. */
  | { state: 'no-repo'; workspace: string; reason: 'ambiguous' | 'unknown'; candidates: string[] }
  | {
      state: 'bound'
      repo: RepoSummary
      board: BoardData
      /** `setting`: a line in Boards; `detected`: dispatch.json found next to the repo. */
      source: 'setting' | 'detected'
      /** Set when the board records a different repo than this one. */
      mismatch: string | null
      problems: string[]
    }
  | {
      state: 'unbound'
      repo: RepoSummary
      /** The directory Create board will use: the bound one, or a suggestion. */
      dir: string
      /** True when a Boards line names `dir` but it holds no dispatch.json yet. */
      fromSetting: boolean
      problems: string[]
    }
  | { state: 'error'; repo: RepoSummary | null; dir: string | null; error: ViewError }

declare module 'orca' {
  interface PluginRequests {
    /**
     * Which board the focused workspace's repo is bound to, with all its tasks. `reuse` lets the
     * worker skip finding the repo again when it already did for this same context (a re-read
     * after the board changed on disk); the panel leaves it out when focus moves or on Refresh.
     */
    'board.current': { input: { context: WorkspaceContext | null; reuse?: boolean }; output: BoardView }
    /**
     * Keeps the worker watching `dir`'s dispatch.json (ADR 0006) and answers its current stamp.
     * The panel calls it on a slow timer while visible: a restarted worker re-arms its watcher,
     * and a stamp unlike the one in the last `BoardData` means a change was missed.
     */
    'board.watch': { input: { dir: string }; output: { stamp: string | null } }
    /** Runs `dispatch init <repo path>` in `dir`, binds it in Boards and answers the new view. */
    'board.create': { input: { repoId: string; dir: string }; output: BoardView }
  }
  interface PluginPanelEvents {
    /**
     * Ask `board.current` again. `settings`: a setting changed, so find the repo again. `disk`:
     * dispatch.json in `dir` changed, whoever ran the Dispatch command (an agent, a terminal, this
     * plugin), so re-read that board.
     */
    'board.changed': { reason: 'settings' } | { reason: 'disk'; dir: string }
  }
}
