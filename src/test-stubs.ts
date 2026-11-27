// Test helpers: a sandbox per test with copies of the stand-in `dispatch` and `orca` from test/bin,
// so worker tests never touch a real board or the running Orca. Only *.test.ts files import this;
// Orca never loads it.
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export type Sandbox = {
  root: string
  /** A fake `dispatch` that keeps its board in `<cwd>/dispatch.json`, like the real one. */
  dispatch: string
  /**
   * A fake `orca` that answers `worktree list`, `terminal list` and `repo list` from JSON files,
   * and any command with a recorded run given to `orcaAnswerWith`.
   */
  orca: string
  /** `<cwd> | <argv>` per dispatch run, in order. An argument may span lines (a brief does). */
  dispatchCalls(): Promise<string[]>
  orcaCalls(): Promise<string[]>
  /** Sets what the fake `orca <a> <b> --json` prints (the `result` of an ok envelope). */
  orcaAnswers(answers: { worktrees?: unknown[]; terminals?: unknown[]; repos?: unknown[] }): Promise<void>
  /** Makes a directory under the sandbox and returns its real path. */
  dir(...parts: string[]): Promise<string>
}

/** test/bin, where the stub scripts live. Each sandbox gets a copy with its own root filled in. */
const STUB_DIR = fileURLToPath(new URL('../test/bin/', import.meta.url))

export async function sandbox(): Promise<Sandbox> {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'dispatch-orca-test-')))
  const bin = path.join(root, 'bin')
  await mkdir(bin)
  const write = async (name: string) => {
    const file = path.join(bin, name)
    const body = await readFile(path.join(STUB_DIR, name), 'utf8')
    await writeFile(file, body.replaceAll('@STUB_ROOT@', root))
    await chmod(file, 0o755)
    return file
  }
  const dispatch = await write('dispatch')
  const orca = await write('orca')
  const lines = async (file: string) => {
    try {
      return (await readFile(path.join(root, file), 'utf8')).split('\x1e\n').filter(Boolean)
    } catch {
      return []
    }
  }
  const box: Sandbox = {
    root,
    dispatch,
    orca,
    dispatchCalls: () => lines('dispatch-calls.log'),
    orcaCalls: () => lines('orca-calls.log'),
    async orcaAnswers({ worktrees = [], terminals = [], repos = [] }) {
      const env = (result: unknown) => JSON.stringify({ id: 'stub', ok: true, result })
      await writeFile(path.join(root, 'orca-worktrees.json'), env({ worktrees }))
      await writeFile(path.join(root, 'orca-terminals.json'), env({ terminals }))
      await writeFile(path.join(root, 'orca-repos.json'), env({ repos }))
    },
    async dir(...parts) {
      const p = path.join(root, ...parts)
      await mkdir(p, { recursive: true })
      return p
    }
  }
  await box.orcaAnswers({})
  return box
}

/** Turns on a failure mode of the fake dispatch: `busy`, `garbage`, `schema2`, or one command failing. */
export async function dispatchMode(
  box: Sandbox,
  mode: 'busy' | 'garbage' | 'schema2' | 'fail-list' | 'fail-status'
): Promise<void> {
  await writeFile(path.join(box.root, mode), '')
}

/** Removes a failure mode set with `dispatchMode`. */
export async function clearDispatchMode(box: Sandbox, mode: 'busy' | 'garbage' | 'schema2' | 'fail-list' | 'fail-status'): Promise<void> {
  await rm(path.join(box.root, mode), { force: true })
}

/**
 * A board in `dir` for `repo`, as the fake dispatch reads it: dispatch.json names the repo, and
 * `list`/`status` print the recorded envelopes (src/fixtures.ts) with `repo_path` set to `repo`.
 */
export async function writeBoard(
  dir: string,
  repo: string,
  recorded: { list?: unknown; status?: unknown } = {}
): Promise<void> {
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, 'dispatch.json'), repo)
  const withRepo = (doc: unknown) => {
    const copy = JSON.parse(JSON.stringify(doc)) as { board: { repo_path: string } }
    copy.board.repo_path = repo
    return JSON.stringify(copy)
  }
  if (recorded.list) await writeFile(path.join(dir, 'list.json'), withRepo(recorded.list))
  if (recorded.status) await writeFile(path.join(dir, 'status.json'), withRepo(recorded.status))
}

/**
 * Makes the fake dispatch, run in `dir`, answer the command `key` (`start`, `task_add`, …) with a
 * recorded run (src/fixtures-actions.ts): the same stdout, stderr and exit code.
 */
export async function answerWith(dir: string, key: string, run: { code: number; stdout: string; stderr: string }): Promise<void> {
  await writeFile(path.join(dir, `answer-${key}.out`), run.stdout)
  await writeFile(path.join(dir, `answer-${key}.err`), run.stderr)
  await writeFile(path.join(dir, `answer-${key}.code`), String(run.code))
}

/** An `orca repo list` row, in the shape Orca 1.4.256 prints (trimmed to what the plugin reads and a few neighbours). */
export function repoRow(id: string, repoPath: string, slug: string | null) {
  return {
    id,
    path: repoPath,
    displayName: path.basename(repoPath),
    kind: 'git',
    upstream: null,
    gitRemoteIdentity: slug
      ? { canonicalKey: `github.com/${slug}`, remoteName: 'origin', remoteUrl: `https://github.com/${slug}.git` }
      : null
  }
}

/** An `orca worktree list` row, in the shape Orca 1.4.256 prints. */
export function worktreeRow(repoId: string, worktreePath: string, branch: string, displayName: string, isMain = false) {
  return {
    id: `${repoId}::${worktreePath}`,
    repoId,
    hostId: 'local',
    path: worktreePath,
    branch: `refs/heads/${branch}`,
    isMainWorktree: isMain,
    displayName,
    linkedIssue: null
  }
}

/** An `orca terminal list` row, in the shape Orca 1.4.256 prints. */
export function terminalRow(handle: string, repoId: string, worktreePath: string) {
  return {
    handle,
    worktreeId: `${repoId}::${worktreePath}`,
    worktreePath,
    branch: 'refs/heads/main',
    title: 'Terminal 1',
    connected: true
  }
}

/**
 * Makes the fake orca answer `<a> <b>` (key `<a>_<b>`: `worktree_create`, `terminal_send`, …) with a
 * recorded run (src/fixtures-run.ts): the same stdout, stderr and exit code.
 */
export async function orcaAnswerWith(box: Sandbox, key: string, run: { code: number; stdout: string; stderr: string }): Promise<void> {
  await writeFile(path.join(box.root, `orca-answer-${key}.out`), run.stdout)
  await writeFile(path.join(box.root, `orca-answer-${key}.err`), run.stderr)
  await writeFile(path.join(box.root, `orca-answer-${key}.code`), String(run.code))
}

/**
 * Makes the fake orca answer `terminal show --terminal <handle> --json` for one specific handle,
 * so tests with several active runs can return different terminal states in the same check sweep.
 */
export async function orcaTerminalShowAnswer(
  box: Sandbox,
  handle: string,
  run: { code: number; stdout: string; stderr: string }
): Promise<void> {
  await orcaAnswerWith(box, `terminal_show_${handle}`, run)
}

/**
 * Makes the fake dispatch answer the Setup probes (run in a fresh empty directory) with recorded
 * runs, keyed as `answerWith` keys them (`--version`, `status`, `start`, `task_--help`,
 * `workspace_--help`). They apply only in directories with no board and no answer of their own.
 */
export async function probeAnswers(box: Sandbox, runs: Record<string, { code: number; stdout: string; stderr: string }>): Promise<void> {
  const dir = await box.dir('probe-answers')
  for (const [k, run] of Object.entries(runs)) await answerWith(dir, k, run)
}

/** A stand-in `gh` in the sandbox printing `version` for `gh --version` and `auth` for `gh auth status …`. */
export async function ghStub(box: Sandbox, version: { code: number; stdout: string; stderr: string }, auth: { code: number; stdout: string; stderr: string }): Promise<string> {
  const file = path.join(box.root, 'bin', 'gh')
  const out = (name: string, run: { code: number; stdout: string; stderr: string }) =>
    Promise.all([
      writeFile(path.join(box.root, `gh-${name}.out`), run.stdout),
      writeFile(path.join(box.root, `gh-${name}.err`), run.stderr),
      writeFile(path.join(box.root, `gh-${name}.code`), String(run.code))
    ])
  await out('version', version)
  await out('auth', auth)
  await writeFile(
    file,
    `#!/bin/sh\nprintf '%s\\036\\n' "$*" >> '${box.root}/gh-calls.log'\nk=auth; [ "$1" = --version ] && k=version\ncat '${box.root}'/gh-$k.out; cat '${box.root}'/gh-$k.err >&2; exit "$(cat '${box.root}'/gh-$k.code)"\n`
  )
  await chmod(file, 0o755)
  return file
}
