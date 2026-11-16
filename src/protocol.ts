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

export type BoardSummary = {
  /** The workflow directory that holds dispatch.json. */
  dir: string
  name: string
  /** The repo path the board records, resolved against `dir`. */
  repoPath: string
  total: number
  counts: StateCounts
  /** How many warnings `dispatch status` reported. */
  warnings: number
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
      board: BoardSummary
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
    /** Which board the focused workspace's repo is bound to, with its counts. */
    'board.current': { input: { context: WorkspaceContext | null }; output: BoardView }
    /** Runs `dispatch init <repo path>` in `dir`, binds it in Boards and answers the new view. */
    'board.create': { input: { repoId: string; dir: string }; output: BoardView }
  }
  interface PluginPanelEvents {
    /** A setting changed: ask `board.current` again. */
    'board.changed': { reason: 'settings' }
  }
}
