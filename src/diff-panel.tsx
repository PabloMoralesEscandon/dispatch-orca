// A task's diff in the inspector (BP-05), in the sidebar panel and the main-area editor alike: the
// `task.diff` answer (BP-04) as a list of changed files with their counts, each file's patch in a
// collapsible monospace block with added and removed lines tinted with the theme's success and
// danger tones, the note when the worker cut the diff, and its errors. Orca's own diff view is not
// used: Orca 1.4.278 gives plugins no host method for it, and its CLI (`orca file diff`) shows only
// a worktree's uncommitted changes, not a commit or a branch against its merge base.
//
// Only open files draw their patch, and one render draws at most `RENDER_BUDGET` of patch text, so
// a large diff stays inside Orca's render limits (5000 nodes and 512 KiB, ADR 0007).
import { atom, Badge, Box, Button, Callout, Code, Collapsible, EmptyState, Heading, plugin, read, Row, set, Skeleton, Stack, Text, type Tone } from 'orca'
import { actionErrorTitle, requestError } from './actions.ts'
import { patchRuns, type PatchRun, type PatchView, type RenderBudget } from './diff.ts'
import type { ActionError, BoardData, DiffFile, DiffPart, TaskDiff, TaskDiffAnswer } from './protocol.ts'

/** Patch characters and line runs one render draws at most, over all open files. */
export const RENDER_BUDGET: RenderBudget = { chars: 96 * 1024, runs: 900 }

type DiffState = {
  dir: string
  id: string
  /** The board stamp the diff was asked for; a board with another stamp asks again. */
  stamp: string | null
  status: 'loading' | 'ok' | 'error'
  data: TaskDiff | null
  error: ActionError | null
}
const taskDiff = atom<DiffState | null>('taskDiff', null)
/** Open files of the task whose diff was last shown, by `<dir>\n<id>\n<part>\n<path>`; kept across runs with the screen. */
const openFiles = atom<Record<string, boolean>>('diffOpenFiles', {}, { persist: 'plugin' })

let diffSeq = 0

/** Whether the task has changes `task.diff` can show: recorded commits or an active workspace. */
export function hasDiff(task: { commitRefs: readonly string[]; workspace: { state: string } | null }): boolean {
  return task.commitRefs.length > 0 || task.workspace?.state === 'active'
}

/** Asks the worker for the task's diff; the newest request wins. */
export async function loadDiff(dir: string, id: string, stamp: string | null): Promise<void> {
  const mine = ++diffSeq
  const before = read(taskDiff)
  const keep = before && before.dir === dir && before.id === id ? before.data : null
  const prefix = `${dir}\n${id}\n`
  const open = read(openFiles)
  if (Object.keys(open).some((k) => !k.startsWith(prefix))) set(openFiles, Object.fromEntries(Object.entries(open).filter(([k]) => k.startsWith(prefix))))
  set(taskDiff, { dir, id, stamp, status: 'loading', data: keep, error: null })
  let answer: TaskDiffAnswer
  try {
    answer = await plugin.request('task.diff', { dir, id }, { timeoutMs: 120_000 })
  } catch (e) {
    answer = { ok: false, error: requestError(e) }
  }
  if (mine !== diffSeq) return
  set(taskDiff, answer.ok ? { dir, id, stamp, status: 'ok', data: answer.data, error: null } : { dir, id, stamp, status: 'error', data: null, error: answer.error })
}

/** Loads the diff shown for `id` when there is none yet or the board changed since (the panel calls it after each board). */
export function syncDiff(board: BoardData, id: string): void {
  const d = read(taskDiff)
  if (d && d.dir === board.dir && d.id === id && (d.stamp === board.stamp || d.status === 'loading')) return
  void loadDiff(board.dir, id, board.stamp)
}

const fileKey = (dir: string, id: string, part: number, path: string) => `${dir}\n${id}\n${part}\n${path}`

function setOpen(k: string, open: boolean): void {
  const all = { ...read(openFiles) }
  if (open) all[k] = true
  else delete all[k]
  set(openFiles, all)
}

const RUN_TONE: Record<PatchRun['kind'], Tone | null> = { meta: null, hunk: 'accent', context: null, added: 'success', removed: 'danger' }

const STATUS_LABEL: Record<DiffFile['status'], string> = {
  added: 'added',
  modified: 'modified',
  deleted: 'deleted',
  renamed: 'renamed',
  copied: 'copied',
  type_changed: 'type changed',
  unmerged: 'unmerged',
  untracked: 'untracked',
  unknown: 'changed'
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** `+3 −1`, or what the file is when git counts no lines. */
function fileCounts(f: DiffFile): string {
  if (f.binary) return 'binary'
  if (f.additions === null || f.deletions === null) return f.status === 'untracked' ? 'not counted' : ''
  return `+${f.additions} −${f.deletions}`
}

function fileTitle(f: DiffFile): string {
  return f.oldPath && f.oldPath !== f.path ? `${f.oldPath} → ${f.path}` : f.path
}

function DiffError({ error, onRetry }: { error: ActionError; onRetry: () => void }) {
  return (
    <Callout tone="danger" title={diffErrorTitle(error.code)}>
      <Stack gap="xs">
        <Text size="sm">{error.message}</Text>
        {error.detail ? <Code block>{error.detail}</Code> : null}
        {error.command ? (
          <Text muted size="xs">
            {`${error.command} · ${error.code}`}
          </Text>
        ) : null}
        <Row gap="xs">
          <Button size="sm" variant="outline" icon="refresh" onPress={onRetry}>
            Try again
          </Button>
        </Row>
      </Stack>
    </Callout>
  )
}

/** Titles for `task.diff`'s own codes; Dispatch's and the plugin's others as everywhere else. */
export function diffErrorTitle(code: string): string {
  switch (code) {
    case 'no_commits':
      return 'No changes to show'
    case 'commit_not_found':
      return 'A recorded commit is not in the repo'
    case 'not_git_repo':
      return 'Not a Git repo'
    case 'git_failed':
      return 'git could not read the diff'
    case 'cancelled':
      return 'Stopped reading the diff'
    case 'request_failed':
    case 'timeout':
      return 'Could not read the diff'
    default:
      return actionErrorTitle(code)
  }
}

function Patch({ view }: { view: PatchView }) {
  const per = Math.round(RENDER_BUDGET.chars / 1024)
  return (
    <Stack gap="xs">
      {view.runs.length > 0 ? (
        <Box gap="none" border radius="sm">
          {view.runs.map((r, i) => {
            const tone = RUN_TONE[r.kind]
            return tone ? (
              <Box key={i} background={tone}>
                <Code block>{r.text}</Code>
              </Box>
            ) : (
              <Code key={i} block>
                {r.text}
              </Code>
            )
          })}
        </Box>
      ) : null}
      {view.shown < view.total ? (
        <Text size="xs" tone="warning">
          {view.shown === 0
            ? `Not drawn: the open files above use the ${per}K characters of patch the panel draws at a time. Close some to see this one.`
            : `Showing ${view.shown} of ${plural(view.total, 'line')}: the panel draws ${per}K characters of patch at a time. Close other files to see more of this one.`}
        </Text>
      ) : null}
    </Stack>
  )
}

function FileBody({ file, view }: { file: DiffFile; view: PatchView | null }) {
  if (file.status === 'untracked')
    return (
      <Text size="xs" muted>
        Not tracked by git yet, so it has no patch. It is new in the workspace.
      </Text>
    )
  if (file.patch === '')
    return (
      <Text size="xs" muted>
        {file.truncated ? 'Left out: the diff reached its size limit before this file.' : file.binary ? 'Binary file: no text patch.' : 'No patch for this file.'}
      </Text>
    )
  return (
    <Stack gap="xs">
      {view ? <Patch view={view} /> : null}
      {file.binary ? (
        <Text size="xs" muted>
          Binary file: git shows no lines.
        </Text>
      ) : null}
      {file.truncated ? (
        <Text size="xs" tone="warning">
          This file's patch was cut at the diff's size limit.
        </Text>
      ) : null}
    </Stack>
  )
}

function PartView({ dir, id, part, index, views }: { dir: string; id: string; part: DiffPart; index: number; views: ReadonlyMap<string, PatchView> }) {
  const open = read(openFiles)
  const fileCount = part.files.length + part.omittedFiles
  return (
    <Stack gap="sm">
      <Stack gap="xs">
        <Row gap="xs" align="center" wrap>
          <Badge tone={part.kind === 'uncommitted' ? 'warning' : 'neutral'}>{part.kind}</Badge>
          {part.commit ? <Code>{part.commit.sha.slice(0, 7)}</Code> : null}
          <Text size="sm" weight="semibold">
            {part.title}
          </Text>
        </Row>
        <Text size="xs" muted>
          {[
            plural(fileCount, 'file'),
            `+${part.additions} −${part.deletions}`,
            ...(part.commit ? [part.commit.author, ...(part.commit.date ? [part.commit.date] : [])] : [])
          ].join(' · ')}
        </Text>
      </Stack>
      {part.warning ? (
        <Text size="xs" tone="warning">
          {part.warning}
        </Text>
      ) : null}
      {part.files.length === 0 && part.omittedFiles === 0 ? (
        <Text size="xs" muted>
          {part.kind === 'commit' ? 'This commit changes no files.' : part.kind === 'uncommitted' ? 'No uncommitted changes.' : 'The branch changes no files against the main branch.'}
        </Text>
      ) : null}
      {part.files.map((f) => {
        const k = fileKey(dir, id, index, f.path)
        const isOpen = open[k] === true
        const view = views.get(k) ?? null
        return (
          <Collapsible key={k} title={fileTitle(f)} description={[STATUS_LABEL[f.status], fileCounts(f)].filter(Boolean).join(' · ')} open={isOpen} onChange={(o) => setOpen(k, o)}>
            {isOpen ? <FileBody file={f} view={view} /> : null}
          </Collapsible>
        )
      })}
      {part.omittedFiles > 0 ? (
        <Text size="xs" tone="warning">
          {`${plural(part.omittedFiles, 'more file')} not listed: the diff reached its file limit.`}
        </Text>
      ) : null}
    </Stack>
  )
}

/** The patches of the open files, in the order they are drawn, sharing one `RENDER_BUDGET`. */
export function openPatchViews(data: TaskDiff, open: Readonly<Record<string, boolean>>): Map<string, PatchView> {
  const budget = { ...RENDER_BUDGET }
  const views = new Map<string, PatchView>()
  data.parts.forEach((part, i) => {
    for (const f of part.files) {
      const k = fileKey(data.dir, data.id, i, f.path)
      if (open[k] === true && f.patch !== '' && f.status !== 'untracked') views.set(k, patchRuns(f.patch, budget))
    }
  })
  return views
}

function DiffBody({ data }: { data: TaskDiff }) {
  const views = openPatchViews(data, read(openFiles))
  const files = data.parts.reduce((n, p) => n + p.files.length + p.omittedFiles, 0)
  return (
    <Stack gap="md">
      <Text size="xs" muted>
        {data.source === 'commits'
          ? `${plural(data.parts.length, 'recorded commit')}, read with git show in ${data.gitDir}`
          : `The workspace's changes, read with git diff in ${data.gitDir}`}
      </Text>
      {data.truncated ? (
        <Callout tone="warning" title="The diff was cut">
          <Text size="sm">{data.note ?? 'The diff was cut to the size limit.'}</Text>
        </Callout>
      ) : null}
      {files === 0 ? (
        <EmptyState icon="check" title="No changes" description={data.source === 'commits' ? 'The recorded commits change no files.' : 'The workspace has no changes against the main branch yet.'} />
      ) : (
        data.parts.map((part, i) => <PartView key={`${i}:${part.kind}:${part.commit?.sha ?? ''}`} dir={data.dir} id={data.id} part={part} index={i} views={views} />)
      )}
    </Stack>
  )
}

/** The diff screen: Back to the task, then the diff, its loading state or its error. */
export function DiffView({ board, id, onBack }: { board: BoardData; id: string; onBack: () => void }) {
  const d = read(taskDiff)
  const mine = d && d.dir === board.dir && d.id === id ? d : null
  const title = board.tasks.find((t) => t.id === id)?.title ?? ''
  const retry = () => loadDiff(board.dir, id, board.stamp)
  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Button variant="ghost" size="sm" icon="close" onPress={onBack}>
          Back to task
        </Button>
        <Row gap="xs" align="center">
          {mine?.status === 'loading' && mine.data ? (
            <Text muted size="xs">
              Updating…
            </Text>
          ) : null}
          <Button variant="ghost" size="sm" icon="refresh" disabled={mine?.status === 'loading'} tooltip="Read the diff again" onPress={retry}>
            Refresh
          </Button>
        </Row>
      </Row>
      <Heading level={3}>
        Diff of <Code>{id}</Code> {title}
      </Heading>
      {mine?.data ? (
        <DiffBody data={mine.data} />
      ) : mine?.status === 'error' && mine.error ? (
        <DiffError error={mine.error} onRetry={retry} />
      ) : (
        <Skeleton lines={4} label={`Loading the diff of ${id}`} />
      )}
    </Stack>
  )
}
