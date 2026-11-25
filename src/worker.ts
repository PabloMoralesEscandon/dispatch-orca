// The plugin's worker. The panel sends the focused workspace (from `workspace.changed`); the worker
// finds its Orca repo with the orca CLI, looks up the repo's board in the Boards setting, and reads
// it with `dispatch list all --json` and `dispatch status --json`. It watches the board's
// dispatch.json and tells the panel when it changes (ADR 0006). The panel's actions run one
// `dispatch … --json` mutation each, as actor `user` (ADR 0008). "Run with agent" gives a ready task
// an Orca worktree and a launched agent (src/run-task.ts, ADR 0010). Orca transpiles this file on load.
import type { OrcaWorkerApi } from 'orca/worker'
import { mkdir, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { findBinding, parseBindings, slugFromCanonicalKey, withBinding, type RepoKeys } from './bindings.ts'
import { actionArgs } from './actions.ts'
import { boardData, parseTaskDetail } from './board.ts'
import {
  dispatchInit,
  dispatchListAll,
  dispatchShow,
  dispatchStatus,
  runMutation,
  type DispatchError,
  type DispatchResult
} from './dispatch.ts'
import { resolveOrcaBin, runOrca, type OrcaError } from './orca-cli.ts'
import type {
  ActionAnswer,
  ActionError,
  AgentRun,
  BoardData,
  BoardView,
  RepoSummary,
  RunAnswer,
  RunRequest,
  TaskAction,
  TaskDetailAnswer,
  TerminalSwitchAnswer,
  ViewError,
  WorkspaceContext
} from './protocol.ts'
import { matchWorkspace, type RepoRow, type TerminalRow, type WorktreeRow } from './resolve.ts'
import { expandHome } from './run.ts'
import { runTask } from './run-task.ts'
import { BoardWatchers, boardStamp } from './watch.ts'

type Config = { boards: string; dispatchPath: string; orcaPath: string }
type Repo = RepoSummary & { canonicalKey: string | null }

const REPO_CACHE_MS = 30_000
/** Plugin storage key of the runs this plugin started, by `<dir>\n<task id>` (for DO-08). */
export const RUNS_KEY = 'runs'
/** How many runs storage keeps; the oldest go first. */
const RUNS_LIMIT = 100
/** An Orca terminal handle, as `orca agent launch` gives it; never read as an option. */
const TERMINAL_HANDLE = /^term_[A-Za-z0-9-]{1,100}$/
/** How many focused contexts the worker remembers the repo of, for `board.current` with `reuse`. */
const RESOLVED_LIMIT = 32

let active: BoardWatchers | null = null

export default function activate(orca: OrcaWorkerApi): void {
  let repoCache: { at: number; bin: string; repos: Repo[] } | null = null
  /** Context key -> repo id, from the last time that context was resolved. */
  const resolved = new Map<string, string>()
  const watchers = new BoardWatchers({
    onChange: (dir, stamp) => {
      orca.log(`dispatch.json changed in ${dir}`)
      orca.panels.post('board.changed', { reason: 'disk', dir, stamp })
    },
    log: (m) => orca.log(m)
  })
  active = watchers

  async function config(): Promise<Config> {
    const s = await orca.settings.get()
    const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback)
    return { boards: str(s.boards, ''), dispatchPath: str(s.dispatchPath, 'dispatch'), orcaPath: str(s.orcaPath, '') }
  }

  async function repos(bin: string, signal?: AbortSignal): Promise<{ ok: true; repos: Repo[] } | { ok: false; error: ViewError }> {
    if (repoCache && repoCache.bin === bin && Date.now() - repoCache.at < REPO_CACHE_MS)
      return { ok: true, repos: repoCache.repos }
    const out = await runOrca<{ repos?: RepoRow[] }>(['repo', 'list'], { bin, signal })
    if (!out.ok) return { ok: false, error: fromOrca(out.error) }
    const list = (out.value?.repos ?? []).map(toRepo)
    repoCache = { at: Date.now(), bin, repos: list }
    return { ok: true, repos: list }
  }

  async function current(context: WorkspaceContext | null, reuse: boolean, signal?: AbortSignal): Promise<BoardView> {
    if (!context) return { state: 'no-workspace' }
    const cfg = await config()
    const bin = resolveOrcaBin(cfg.orcaPath)
    const key = contextKey(context)
    const remembered = reuse ? resolved.get(key) : undefined
    if (remembered) {
      const known = await repos(bin, signal)
      const repo = known.ok ? known.repos.find((r) => r.id === remembered) : undefined
      if (repo) return viewForRepo(repo, cfg, signal)
    }
    const worktrees = await runOrca<{ worktrees?: WorktreeRow[] }>(['worktree', 'list'], { bin, signal })
    if (!worktrees.ok) return { state: 'error', repo: null, dir: null, error: fromOrca(worktrees.error) }
    const match = await matchWorkspace(context, worktrees.value?.worktrees ?? [], async () => {
      const out = await runOrca<{ terminals?: TerminalRow[] }>(['terminal', 'list'], { bin, signal })
      return out.ok ? (out.value?.terminals ?? []) : null
    })
    if (match.kind !== 'found')
      return {
        state: 'no-repo',
        workspace: context.displayName,
        reason: match.kind === 'ambiguous' ? 'ambiguous' : 'unknown',
        candidates: match.kind === 'ambiguous' ? match.candidates.map((c) => c.path) : []
      }
    const known = await repos(bin, signal)
    if (!known.ok) return { state: 'error', repo: null, dir: null, error: known.error }
    const repo = known.repos.find((r) => r.id === match.repoId)
    if (!repo)
      return {
        state: 'error',
        repo: null,
        dir: null,
        error: { code: 'unknown_repo', message: `Orca does not list the repo of ${match.worktreePath}.` }
      }
    resolved.delete(key)
    resolved.set(key, repo.id)
    if (resolved.size > RESOLVED_LIMIT) resolved.delete(resolved.keys().next().value as string)
    return viewForRepo(repo, cfg, signal)
  }

  async function create(repoId: string, rawDir: string, signal?: AbortSignal): Promise<BoardView> {
    const cfg = await config()
    const known = await repos(resolveOrcaBin(cfg.orcaPath), signal)
    if (!known.ok) return { state: 'error', repo: null, dir: null, error: known.error }
    const repo = known.repos.find((r) => r.id === repoId)
    if (!repo)
      return { state: 'error', repo: null, dir: null, error: { code: 'unknown_repo', message: `Orca does not list repo ${repoId}.` } }
    const dir = path.normalize(expandHome(rawDir.trim()))
    const fail = (error: ViewError): BoardView => ({ state: 'error', repo: summary(repo), dir, error })
    if (!path.isAbsolute(dir))
      return fail({ code: 'invalid_dir', message: 'The board directory must be an absolute path or start with ~.' })
    if (await isInside(dir, repo.path))
      return fail({
        code: 'inside_repo',
        message:
          'Choose a directory outside the repository: dispatch init writes dispatch.json, dispatch.log, AGENTS.md and CLAUDE.md there.'
      })
    try {
      await mkdir(dir, { recursive: true })
    } catch (e) {
      return fail({ code: 'invalid_dir', message: `Could not create ${dir}: ${(e as Error).message}` })
    }
    const opts = { bin: cfg.dispatchPath, cwd: dir, signal }
    const init = await dispatchInit(repo.path, opts)
    if (!init.ok) return fail(fromDispatch(init.error))
    const status = await dispatchStatus(opts)
    if (!status.ok) return fail(fromDispatch(status.error))
    const recorded = path.resolve(dir, status.value.board.repo_path)
    if (!(await samePath(recorded, repo.path)))
      return fail({ code: 'board_mismatch', message: `${dir} already holds a board for ${recorded}. Choose another directory.` })
    const boards = withBinding(cfg.boards, keys(repo), repo.slug ?? repo.id, dir)
    await orca.settings.set('boards', boards)
    orca.log(`bound ${repo.slug ?? repo.id} to ${dir}`)
    return viewForRepo(repo, { ...cfg, boards }, signal)
  }

  async function viewForRepo(repo: Repo, cfg: Config, signal?: AbortSignal): Promise<BoardView> {
    const parsed = parseBindings(cfg.boards)
    const problems = parsed.problems.map((p) => `Boards line ${p.line}: ${p.reason}`)
    const binding = findBinding(parsed.bindings, keys(repo))
    const r = summary(repo)

    if (binding) {
      if (!(await exists(binding.dir))) return { state: 'unbound', repo: r, dir: binding.dir, fromSetting: true, problems }
      const read = await readBoard(binding.dir, cfg, signal)
      if (!read.ok) {
        if (read.error.code === 'no_board')
          return { state: 'unbound', repo: r, dir: binding.dir, fromSetting: true, problems }
        return { state: 'error', repo: r, dir: binding.dir, error: fromDispatch(read.error) }
      }
      const board = read.value
      const mismatch = (await samePath(board.repoPath, repo.path))
        ? null
        : `This board records ${board.repoPath}, not ${repo.path}.`
      return { state: 'bound', repo: r, board, source: 'setting', mismatch, problems }
    }

    // Dispatch's recommended layout: the workflow directory is the repo's parent.
    const parent = path.dirname(repo.path)
    if (await exists(path.join(parent, 'dispatch.json'))) {
      const status = await dispatchStatus({ bin: cfg.dispatchPath, cwd: parent, signal })
      if (!status.ok && status.error.code !== 'no_board')
        return { state: 'error', repo: r, dir: parent, error: fromDispatch(status.error) }
      // Only a board that records this repo is taken as its board; then read it whole.
      if (status.ok && (await samePath(path.resolve(parent, status.value.board.repo_path), repo.path))) {
        const read = await readBoard(parent, cfg, signal)
        if (!read.ok) return { state: 'error', repo: r, dir: parent, error: fromDispatch(read.error) }
        return { state: 'bound', repo: r, board: read.value, source: 'detected', mismatch: null, problems }
      }
    }
    return { state: 'unbound', repo: r, dir: suggestDir(repo.path), fromSetting: false, problems }
  }

  /**
   * The whole board in `dir`: `list all` for tasks and groups, then `status` for its warnings. The
   * stamp is taken first, so a change landing during the reads still counts as a change, and the
   * directory is watched from here on (ADR 0006).
   */
  async function readBoard(dir: string, cfg: Config, signal?: AbortSignal): Promise<DispatchResult<BoardData>> {
    const stamp = await boardStamp(dir)
    const opts = { bin: cfg.dispatchPath, cwd: dir, signal }
    const list = await dispatchListAll(opts)
    if (!list.ok) return list
    const status = await dispatchStatus(opts)
    if (!status.ok) return status
    watchers.arm(dir, stamp)
    const repoPath = path.resolve(dir, list.value.board.repo_path)
    return { ok: true, value: boardData({ dir, repoPath, list: list.value, status: status.value, stamp }) }
  }

  /**
   * Runs one panel action in the board directory `dir`, then reads the board again so the panel
   * that asked can draw the change at once. Other panels hear it through `board.changed`, posted
   * with the new stamp (the fresh read leaves the watcher nothing to report).
   */
  async function act(rawDir: string, action: TaskAction, signal?: AbortSignal): Promise<ActionAnswer> {
    const dir = boardDir(rawDir)
    if (!dir) return { ok: false, error: { code: 'invalid_action', message: `Not a board directory: ${rawDir}` } }
    const built = actionArgs(action)
    if (!built.ok) return { ok: false, error: { code: 'invalid_action', message: built.message } }
    const cfg = await config()
    const done = await runMutation(built.args, { bin: cfg.dispatchPath, cwd: dir, signal })
    if (!done.ok) {
      orca.log(`${done.error.command}: ${done.error.reason ?? done.error.code}`)
      return { ok: false, error: fromAction(done.error) }
    }
    orca.log(`${done.value.command}: ${done.value.action}${done.value.changed ? '' : ' (no change)'}`)
    const read = await readBoard(dir, cfg, signal)
    const board = read.ok ? read.value : null
    if (board) orca.panels.post('board.changed', { reason: 'disk', dir, stamp: board.stamp })
    return { ok: true, result: done.value, board }
  }

  async function show(rawDir: string, id: string, signal?: AbortSignal): Promise<TaskDetailAnswer> {
    const dir = boardDir(rawDir)
    if (!dir) return { ok: false, error: { code: 'invalid_action', message: `Not a board directory: ${rawDir}` } }
    const cfg = await config()
    const stamp = await boardStamp(dir)
    const read = await dispatchShow(id, { bin: cfg.dispatchPath, cwd: dir, signal })
    if (!read.ok) return { ok: false, error: fromAction(read.error) }
    const task = parseTaskDetail(read.value.tasks[0])
    if (!task) return { ok: false, error: { code: 'bad_output', message: `dispatch show ${id} --json printed no task.` } }
    return { ok: true, task, stamp }
  }

  /**
   * Runs a ready task with an agent (ADR 0010). The board is read again either way, since a run
   * that failed late has rolled back changes of its own; other panels hear it through `board.changed`.
   */
  async function runWithAgent(input: RunRequest): Promise<RunAnswer> {
    const dir = boardDir(input?.dir)
    if (!dir)
      return { ok: false, error: { step: 'check', code: 'invalid_action', message: `Not a board directory: ${String(input?.dir)}` }, rollback: [], board: null }
    const cfg = await config()
    const id = String(input.id)
    const out = await runTask(
      { dir, repoId: String(input.repoId), id, agent: String(input.agent), sequence: input.sequence === true },
      {
        dispatchBin: cfg.dispatchPath,
        orcaBin: resolveOrcaBin(cfg.orcaPath),
        log: (m) => orca.log(m),
        progress: (step) => orca.panels.post('run.progress', { dir, id, step })
      }
    )
    if (out.ok) await remember(out.run)
    const changed = out.ok || out.rollback.length > 0
    const read = changed ? await readBoard(dir, cfg) : null
    const board = read?.ok ? read.value : null
    if (board) orca.panels.post('board.changed', { reason: 'disk', dir, stamp: board.stamp })
    return out.ok ? { ok: true, run: out.run, board } : { ok: false, error: out.error, rollback: out.rollback, board }
  }

  /** Keeps the run with its task in plugin storage: DO-08 follows its terminal from there. */
  async function remember(run: AgentRun): Promise<void> {
    try {
      const stored = await orca.storage.get(RUNS_KEY)
      const runs = stored && typeof stored === 'object' && !Array.isArray(stored) ? { ...(stored as Record<string, unknown>) } : {}
      const key = `${run.dir}\n${run.taskId}`
      delete runs[key]
      runs[key] = json(run)
      const keys = Object.keys(runs)
      for (const old of keys.slice(0, Math.max(0, keys.length - RUNS_LIMIT))) delete runs[old]
      await orca.storage.set(RUNS_KEY, runs as never)
    } catch (e) {
      orca.log(`could not store the run of ${run.taskId}: ${(e as Error).message}`)
    }
  }

  /**
   * Brings a run's agent terminal to the front (`orca terminal switch`): the link a run whose brief
   * is not confirmed shows, so the person can check the agent (AG-10).
   */
  async function switchTerminal(input: unknown, signal?: AbortSignal): Promise<TerminalSwitchAnswer> {
    const raw = typeof input === 'object' && input !== null ? (input as { handle?: unknown }).handle : undefined
    const handle = typeof raw === 'string' ? raw : ''
    if (!TERMINAL_HANDLE.test(handle)) return { ok: false, error: { code: 'invalid_action', message: `Not a terminal handle: ${handle || String(raw)}` } }
    const cfg = await config()
    const out = await runOrca(['terminal', 'switch', '--terminal', handle], { bin: resolveOrcaBin(cfg.orcaPath), timeoutMs: 15_000, signal })
    if (out.ok) return { ok: true }
    orca.log(`${out.error.command}: ${out.error.orcaCode ?? out.error.code}`)
    const gone = out.error.orcaCode === 'terminal_handle_stale' || out.error.orcaCode === 'terminal_not_found'
    return {
      ok: false,
      error: gone ? { ...fromOrca(out.error), message: `Orca no longer has the terminal ${handle}: the agent's tab was closed.` } : fromOrca(out.error)
    }
  }

  async function watchBoard(rawDir: string): Promise<{ stamp: string | null }> {
    const dir = path.normalize(rawDir)
    if (!path.isAbsolute(dir)) return { stamp: null }
    const stamp = await boardStamp(dir)
    // A new watch (say, after the worker restarted) starts from what is on disk now; the panel
    // compares the answer with its own stamp to catch anything that happened in between.
    watchers.arm(dir, watchers.dirs().includes(dir) ? undefined : stamp)
    return { stamp }
  }

  orca.panels.handle('board.current', async ({ context, reuse }, { signal }) =>
    json(await current(context, reuse === true, signal))
  )
  orca.panels.handle('board.create', async ({ repoId, dir }, { signal }) => json(await create(repoId, dir, signal)))
  orca.panels.handle('board.watch', async ({ dir }) => json(await watchBoard(dir)))
  orca.panels.handle('board.act', async ({ dir, action }, { signal }) => json(await act(dir, action, signal)))
  orca.panels.handle('task.show', async ({ dir, id }, { signal }) => json(await show(dir, id, signal)))
  // No signal: a run that has begun finishes or rolls back, even if the panel stops waiting.
  orca.panels.handle('task.run', async (input) => json(await runWithAgent(input)))
  orca.panels.handle('terminal.switch', async (input, { signal }) => json(await switchTerminal(input, signal)))
  orca.settings.onDidChange(() => {
    repoCache = null
    resolved.clear()
    orca.panels.post('board.changed', { reason: 'settings' })
  })
}

export function deactivate(): void {
  active?.closeAll()
  active = null
}

/** Same workspace and terminals as an earlier `board.current`. */
function contextKey(context: WorkspaceContext): string {
  return JSON.stringify([context.displayName, context.branch, context.terminals.map((t) => t.id).sort()])
}

/** Where Create board points by default: the parent in Dispatch's layout (`work/repo` -> `work`), else a sibling. */
export function suggestDir(repoPath: string): string {
  const parent = path.dirname(repoPath)
  const name = path.basename(repoPath)
  return path.basename(parent).toLowerCase() === name.toLowerCase() ? parent : path.join(parent, `${name}-board`)
}

function toRepo(row: RepoRow): Repo {
  const canonicalKey = row.gitRemoteIdentity?.canonicalKey ?? null
  return { id: row.id, name: row.displayName, path: row.path, slug: slugFromCanonicalKey(canonicalKey), canonicalKey }
}

function summary(repo: Repo): RepoSummary {
  return { id: repo.id, name: repo.name, path: repo.path, slug: repo.slug }
}

function keys(repo: Repo): RepoKeys {
  return { id: repo.id, slug: repo.slug, canonicalKey: repo.canonicalKey }
}

function fromDispatch(e: DispatchError): ViewError {
  return { code: e.code, message: e.message, command: e.command, detail: e.stderr }
}

/** Dispatch's own code when it refused (`invalid_state`, …), else the plugin's (`busy`, `json_unsupported`, …). */
function fromAction(e: DispatchError): ActionError {
  return { code: e.reason ?? e.code, message: e.message, command: e.command, detail: e.reason ? undefined : e.stderr, taskId: e.taskId ?? null }
}

/** An absolute, normalized board directory, or null. runDispatch checks it exists. */
function boardDir(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null
  const dir = path.normalize(raw)
  return path.isAbsolute(dir) ? dir : null
}

function fromOrca(e: OrcaError): ViewError {
  return { code: e.code, message: e.message, command: e.command, detail: e.orcaCode }
}

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p)
    return true
  } catch {
    return false
  }
}

async function canonical(p: string): Promise<string> {
  try {
    return await realpath(p)
  } catch {
    return path.resolve(p)
  }
}

async function samePath(a: string, b: string): Promise<boolean> {
  return (await canonical(a)) === (await canonical(b))
}

/** True when `p` is `root` or below it (after resolving symlinks that exist). */
async function isInside(p: string, root: string): Promise<boolean> {
  const rel = path.relative(await canonical(root), await canonicalPrefix(p))
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/** realpath of the longest existing prefix of `p`, with the rest appended (`p` may not exist yet). */
async function canonicalPrefix(p: string): Promise<string> {
  let head = path.resolve(p)
  const tail: string[] = []
  for (;;) {
    try {
      return path.join(await realpath(head), ...tail)
    } catch {
      const up = path.dirname(head)
      if (up === head) return path.resolve(p)
      tail.unshift(path.basename(head))
      head = up
    }
  }
}

/** Answers must be strict JSON: an undefined field fails the request (docs/spike-worker.md). */
function json<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
