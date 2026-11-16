// The plugin's worker. The panel sends the focused workspace (from `workspace.changed`); the worker
// finds its Orca repo with the orca CLI, looks up the repo's board in the Boards setting, and reads
// it with `dispatch status --json`. Orca transpiles this file on load: no build step.
import type { OrcaWorkerApi } from 'orca/worker'
import { mkdir, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { findBinding, parseBindings, slugFromCanonicalKey, withBinding, type RepoKeys } from './bindings.ts'
import { dispatchInit, dispatchStatus, type DispatchError, type DispatchEnvelope } from './dispatch.ts'
import { resolveOrcaBin, runOrca, type OrcaError } from './orca-cli.ts'
import type { BoardView, RepoSummary, ViewError, WorkspaceContext } from './protocol.ts'
import { matchWorkspace, type RepoRow, type TerminalRow, type WorktreeRow } from './resolve.ts'
import { expandHome } from './run.ts'

type Config = { boards: string; dispatchPath: string; orcaPath: string }
type Repo = RepoSummary & { canonicalKey: string | null }

const REPO_CACHE_MS = 30_000

export default function activate(orca: OrcaWorkerApi): void {
  let repoCache: { at: number; bin: string; repos: Repo[] } | null = null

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

  async function current(context: WorkspaceContext | null, signal?: AbortSignal): Promise<BoardView> {
    if (!context) return { state: 'no-workspace' }
    const cfg = await config()
    const bin = resolveOrcaBin(cfg.orcaPath)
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
      const status = await dispatchStatus({ bin: cfg.dispatchPath, cwd: binding.dir, signal })
      if (!status.ok) {
        if (status.error.code === 'no_board')
          return { state: 'unbound', repo: r, dir: binding.dir, fromSetting: true, problems }
        return { state: 'error', repo: r, dir: binding.dir, error: fromDispatch(status.error) }
      }
      const board = boardSummary(binding.dir, status.value)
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
      if (status.ok) {
        const board = boardSummary(parent, status.value)
        if (await samePath(board.repoPath, repo.path))
          return { state: 'bound', repo: r, board, source: 'detected', mismatch: null, problems }
      }
    }
    return { state: 'unbound', repo: r, dir: suggestDir(repo.path), fromSetting: false, problems }
  }

  orca.panels.handle('board.current', async ({ context }, { signal }) => json(await current(context, signal)))
  orca.panels.handle('board.create', async ({ repoId, dir }, { signal }) => json(await create(repoId, dir, signal)))
  orca.settings.onDidChange(() => {
    repoCache = null
    orca.panels.post('board.changed', { reason: 'settings' })
  })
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

function boardSummary(dir: string, status: DispatchEnvelope) {
  return {
    dir,
    name: status.board.name,
    repoPath: path.resolve(dir, status.board.repo_path),
    total: status.summary.total,
    counts: status.summary.states,
    warnings: status.warnings.length
  }
}

function fromDispatch(e: DispatchError): ViewError {
  return { code: e.code, message: e.message, command: e.command, detail: e.stderr }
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
