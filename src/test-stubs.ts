// Test helpers: stand-in `dispatch` and `orca` binaries written as shell scripts into a temporary
// directory, so worker tests never touch a real board or the running Orca. Only *.test.ts files
// import this; Orca never loads it.
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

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

// Messages copied from Dispatch (ba42f53) so error classification is tested against real text.
// Calls are logged one per record, ended by RS and a newline, so an argument with newlines stays one.
const DISPATCH_STUB = `#!/bin/sh
printf '%s | %s\\036\\n' "$PWD" "$*" >> "$STUB_ROOT/dispatch-calls.log"
cmd="$1"
json=no
for a in "$@"; do [ "$a" = "--json" ] && json=yes; done
# Recorded answers written by answerWith(): answer-<command>.{out,err,code} next to the board, keyed
# by the command words (start, task_add, dep_remove, …). They win over everything below.
case "$cmd" in task|group|dep|workspace) key="$1_$2" ;; *) key="$1" ;; esac
if [ -f "answer-$key.code" ]; then
  [ -f "answer-$key.out" ] && cat "answer-$key.out"
  [ -f "answer-$key.err" ] && cat "answer-$key.err" >&2
  exit "$(cat "answer-$key.code")"
fi
case "$cmd" in
  init)
    [ "$json" = yes ] && { echo "Usage: dispatch init [repo-path]" >&2; exit 1; }
    if [ -f dispatch.json ]; then echo "dispatch.json already exists"; exit 0; fi
    [ -d "$2" ] || { echo "Repo path $2 does not exist" >&2; exit 1; }
    printf '%s' "$2" > dispatch.json
    echo "Created dispatch.json for repo $2"
    ;;
  status|list)
    [ -f "$STUB_ROOT/busy" ] && { echo "Could not load dispatch.json: Dispatch board is being updated; retry shortly." >&2; exit 1; }
    [ -f "$STUB_ROOT/garbage" ] && { echo "Dispatch board overview"; exit 0; }
    [ -f "$STUB_ROOT/schema2" ] && { echo '{"schema_version":2}'; exit 0; }
    [ -f dispatch.json ] || { echo "No dispatch board in this directory; run dispatch init <repo-path> or cd to the workflow directory" >&2; exit 1; }
    repo=$(cat dispatch.json)
    # Recorded output written next to the board by writeBoard() wins over the built-in answers.
    [ -f "$STUB_ROOT/fail-$cmd" ] && { echo "stub: $cmd failed" >&2; exit 1; }
    [ -f "$cmd.json" ] && { cat "$cmd.json"; exit 0; }
    if [ "$cmd" = list ]; then
      printf '{"schema_version":1,"command":"list","board":{"name":"Dispatch","repo_path":"%s","groups":[]},"query":{"task_id":null,"group":null,"include_done":true,"states":[]},"summary":{"total":0,"returned":0,"states":{"proposed":0,"ready":0,"blocked":0,"doing":0,"review":0,"done":0,"paused":0},"agents":{"enabled":0,"archived":0,"with_current_task":0},"workspaces":{"active":0,"removed":0}},"tasks":[],"warnings":[]}\n' "$repo"
      exit 0
    fi
    printf '{"schema_version":1,"command":"status","board":{"name":"Dispatch","repo_path":"%s","groups":[]},"query":{"task_id":null,"group":null,"include_done":null,"states":["ready","review"]},"summary":{"total":4,"returned":1,"states":{"proposed":0,"ready":1,"blocked":1,"doing":1,"review":0,"done":1,"paused":0},"agents":{"enabled":0,"archived":0,"with_current_task":0},"workspaces":{"active":0,"removed":0}},"tasks":[],"warnings":[{"code":"missing_commit","message":"x","task_id":"DE-01","agent":null}]}\\n' "$repo"
    ;;
  *)
    echo "Unknown Dispatch command: $cmd" >&2; exit 1
    ;;
esac
`

const ORCA_STUB = `#!/bin/sh
printf '%s\\036\\n' "$*" >> "$STUB_ROOT/orca-calls.log"
# Recorded answers written by orcaAnswerWith(): orca-answer-<a>_<b>.{out,err,code}. They win.
key="$1_$2"
if [ -f "$STUB_ROOT/orca-answer-$key.code" ]; then
  [ -f "$STUB_ROOT/orca-answer-$key.out" ] && cat "$STUB_ROOT/orca-answer-$key.out"
  [ -f "$STUB_ROOT/orca-answer-$key.err" ] && cat "$STUB_ROOT/orca-answer-$key.err" >&2
  exit "$(cat "$STUB_ROOT/orca-answer-$key.code")"
fi
case "$1 $2" in
  "worktree list") f=worktrees ;;
  "terminal list") f=terminals ;;
  "repo list") f=repos ;;
  *) echo '{"ok":false,"error":{"code":"unknown_command","message":"stub"}}'; exit 1 ;;
esac
cat "$STUB_ROOT/orca-$f.json"
`

export async function sandbox(): Promise<Sandbox> {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'dispatch-orca-test-')))
  const bin = path.join(root, 'bin')
  await mkdir(bin)
  const write = async (name: string, body: string) => {
    const file = path.join(bin, name)
    await writeFile(file, body.replaceAll('$STUB_ROOT', root))
    await chmod(file, 0o755)
    return file
  }
  const dispatch = await write('dispatch', DISPATCH_STUB)
  const orca = await write('orca', ORCA_STUB)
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
 * Makes the fake orca answer `<a> <b>` (key `<a>_<b>`: `worktree_create`, `agent_launch`, …) with a
 * recorded run (src/fixtures-run.ts): the same stdout, stderr and exit code.
 */
export async function orcaAnswerWith(box: Sandbox, key: string, run: { code: number; stdout: string; stderr: string }): Promise<void> {
  await writeFile(path.join(box.root, `orca-answer-${key}.out`), run.stdout)
  await writeFile(path.join(box.root, `orca-answer-${key}.err`), run.stderr)
  await writeFile(path.join(box.root, `orca-answer-${key}.code`), String(run.code))
}
