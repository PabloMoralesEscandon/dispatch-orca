// The Dispatch panel: which board the focused workspace's repo uses. The board itself (tasks,
// groups, filters) is DO-04; this shows the binding, the task counts, or the Create board prompt.
// No build step: Orca strips the types and compiles the JSX when the panel loads.
import {
  atom,
  Badge,
  Button,
  Callout,
  Code,
  EmptyState,
  Heading,
  Input,
  KeyValue,
  on,
  plugin,
  read,
  Row,
  set,
  Skeleton,
  Stack,
  Text,
  type PanelContext
} from 'orca'
import type { BoardView, StateCounts, WorkspaceContext } from './protocol.ts'

/** The focused workspace; undefined until the first `workspace.changed`. */
const context = atom<WorkspaceContext | null | undefined>(undefined)
/** The worker's last answer; null while the first one is on its way. */
const view = atom<BoardView | null>(null)
const loading = atom(false)
/** The Create board directory as the person edits it, per repo id. */
const drafts = atom<Record<string, string>>('dirDrafts', {}, { persist: 'plugin' })
const creating = atom(false)
/** Why the last Create board failed; shown in the form so the person can fix the directory. */
const createError = atom<{ code: string; message: string; detail?: string } | null>(null)

let seq = 0
let inflight: AbortController | null = null

async function refresh(): Promise<void> {
  const ctx = read(context)
  if (ctx === undefined) return
  const mine = ++seq
  inflight?.abort()
  const controller = new AbortController()
  inflight = controller
  set(loading, true)
  set(createError, null)
  try {
    const answer = await plugin.request('board.current', { context: ctx }, { signal: controller.signal })
    if (mine === seq) set(view, answer)
  } catch (e) {
    if (mine !== seq || controller.signal.aborted) return
    set(view, { state: 'error', repo: null, dir: null, error: errorOf(e) })
  } finally {
    if (mine === seq) set(loading, false)
  }
}

async function createBoard(repoId: string, dir: string): Promise<void> {
  set(creating, true)
  set(createError, null)
  const mine = ++seq
  inflight?.abort()
  try {
    const answer = await plugin.request('board.create', { repoId, dir }, { timeoutMs: 60_000 })
    if (mine !== seq) return
    if (answer.state === 'error') set(createError, answer.error)
    else set(view, answer)
  } catch (e) {
    if (mine === seq) set(createError, errorOf(e))
  } finally {
    set(creating, false)
  }
}

function errorOf(e: unknown): { code: string; message: string } {
  const err = e as { code?: unknown; message?: unknown }
  return {
    code: typeof err?.code === 'string' ? err.code : 'request_failed',
    message: typeof err?.message === 'string' ? err.message : 'The worker did not answer.'
  }
}

/** Same workspace (name and branch) as before: only terminals changed. */
function sameWorkspace(a: WorkspaceContext | null | undefined, b: WorkspaceContext | null): boolean {
  if (!a || !b) return a === b
  return a.displayName === b.displayName && a.branch === b.branch
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    // Fires once with the current context on subscribe, then on every focus or terminal change.
    on('workspace.changed', ({ context: next }) => {
      const previous = read(context)
      const current = read(view)
      set(context, next)
      // Terminal changes only matter while the repo is unknown: a terminal can tell it.
      if (sameWorkspace(previous, next) && current !== null && current.state !== 'no-repo') return
      void refresh()
    }),
    plugin.on('board.changed', () => void refresh())
  )
}

const COUNT_ORDER: (keyof StateCounts)[] = ['proposed', 'ready', 'blocked', 'doing', 'review', 'done', 'paused']
const COUNT_TONE: Partial<Record<keyof StateCounts, 'accent' | 'success' | 'warning' | 'danger'>> = {
  ready: 'accent',
  doing: 'accent',
  blocked: 'warning',
  review: 'warning',
  done: 'success'
}

function Counts({ counts, total }: { counts: StateCounts; total: number }) {
  return (
    <Stack gap="xs">
      <Text size="sm" weight="medium">
        {`${total} ${total === 1 ? 'task' : 'tasks'}`}
      </Text>
      <Row gap="xs" wrap>
        {COUNT_ORDER.filter((s) => counts[s] > 0).map((s) => (
          <Badge key={s} tone={COUNT_TONE[s] ?? 'neutral'}>
            {`${s} ${counts[s]}`}
          </Badge>
        ))}
      </Row>
    </Stack>
  )
}

function Problems({ problems }: { problems: string[] }) {
  if (problems.length === 0) return null
  return (
    <Callout tone="warning" title="Some Boards lines were ignored">
      <Stack gap="xs">
        {problems.map((p) => (
          <Text key={p} size="sm">
            {p}
          </Text>
        ))}
      </Stack>
    </Callout>
  )
}

function RefreshButton() {
  return (
    <Button variant="ghost" size="sm" icon="refresh" disabled={read(loading)} onPress={refresh}>
      Refresh
    </Button>
  )
}

function Body({ v }: { v: BoardView }) {
  switch (v.state) {
    case 'no-workspace':
      return <EmptyState icon="folder" title="No workspace focused" description="Open a workspace to see its Dispatch board." />

    case 'no-repo':
      return (
        <Stack gap="sm">
          <EmptyState
            icon="search"
            title="Can't tell which repo this is"
            description={
              v.reason === 'ambiguous'
                ? `${v.candidates.length} Orca worktrees are named "${v.workspace}" on this branch. Open a terminal in this workspace and Dispatch will find its repo.`
                : `"${v.workspace}" is not a worktree of a repo Orca knows.`
            }
          />
          {v.candidates.length > 0 ? (
            <Stack gap="xs">
              {v.candidates.map((c) => (
                <Code key={c}>{c}</Code>
              ))}
            </Stack>
          ) : null}
          <RefreshButton />
        </Stack>
      )

    case 'bound':
      return (
        <Stack gap="md">
          <Row justify="between" align="center">
            <Heading level={2}>{v.board.name || 'Dispatch board'}</Heading>
            <Badge tone="success">{v.source === 'setting' ? 'Bound' : 'Found'}</Badge>
          </Row>
          <KeyValue
            items={[
              { label: 'Repo', value: v.repo.slug ?? v.repo.name },
              { label: 'Repo path', value: v.repo.path },
              { label: 'Board', value: v.board.dir }
            ]}
          />
          <Counts counts={v.board.counts} total={v.board.total} />
          {v.board.warnings > 0 ? (
            <Text size="sm" tone="warning">
              {`dispatch status reports ${v.board.warnings} ${v.board.warnings === 1 ? 'warning' : 'warnings'}.`}
            </Text>
          ) : null}
          {v.mismatch ? (
            <Callout tone="warning" title="Board is for another repo">
              <Text size="sm">{v.mismatch}</Text>
            </Callout>
          ) : null}
          {v.source === 'detected' ? (
            <Text muted size="xs">
              Found dispatch.json next to the repo. Add a line to Boards in Settings to bind another directory.
            </Text>
          ) : null}
          <Problems problems={v.problems} />
          <RefreshButton />
        </Stack>
      )

    case 'unbound': {
      const repoId = v.repo.id
      const draft = read(drafts)[repoId] ?? v.dir
      const busy = read(creating)
      const failed = read(createError)
      return (
        <Stack gap="md">
          <Heading level={2}>No board yet</Heading>
          <KeyValue
            items={[
              { label: 'Repo', value: v.repo.slug ?? v.repo.name },
              { label: 'Repo path', value: v.repo.path }
            ]}
          />
          <Text size="sm">
            {v.fromSetting
              ? 'Boards binds this repo to the directory below, but it has no dispatch.json yet.'
              : 'Create a Dispatch board for this repo. The directory holds dispatch.json and is bound in Settings → Boards.'}
          </Text>
          <Input
            label="Board directory"
            value={draft}
            disabled={busy}
            onChange={(value) => set(drafts, { ...read(drafts), [repoId]: value })}
          />
          <Row gap="xs">
            <Button icon="add" disabled={busy || draft.trim() === ''} onPress={() => createBoard(repoId, draft)}>
              {busy ? 'Creating…' : 'Create board'}
            </Button>
            <RefreshButton />
          </Row>
          <Text muted size="xs">
            {`Runs dispatch init ${v.repo.path} in that directory.`}
          </Text>
          {failed ? (
            <Callout tone="danger" title={errorTitle(failed.code)}>
              <Stack gap="xs">
                <Text size="sm">{failed.message}</Text>
                {failed.detail ? <Code block>{failed.detail}</Code> : null}
              </Stack>
            </Callout>
          ) : null}
          <Problems problems={v.problems} />
        </Stack>
      )
    }

    case 'error':
      return (
        <Stack gap="md">
          <Callout tone="danger" title={errorTitle(v.error.code)}>
            <Stack gap="xs">
              <Text size="sm">{v.error.message}</Text>
              {v.error.detail ? <Code block>{v.error.detail}</Code> : null}
              {v.error.command ? (
                <Text muted size="xs">
                  {v.error.command}
                </Text>
              ) : null}
            </Stack>
          </Callout>
          {v.repo || v.dir ? (
            <KeyValue
              items={[
                ...(v.repo ? [{ label: 'Repo path', value: v.repo.path }] : []),
                ...(v.dir ? [{ label: 'Board', value: v.dir }] : [])
              ]}
            />
          ) : null}
          <RefreshButton />
        </Stack>
      )
  }
}

function errorTitle(code: string): string {
  switch (code) {
    case 'not_installed':
      return 'dispatch is not installed'
    case 'not_executable':
      return 'dispatch cannot run'
    case 'orca_not_found':
      return 'orca CLI not found'
    case 'busy':
      return 'Board is busy'
    case 'bad_output':
      return 'Unexpected output from dispatch'
    case 'inside_repo':
    case 'invalid_dir':
    case 'board_mismatch':
      return 'Choose another directory'
    default:
      return "Couldn't read the board"
  }
}

export default function Panel() {
  const v = read(view)
  if (v === null)
    return read(context) === null ? (
      <Body v={{ state: 'no-workspace' }} />
    ) : (
      <Skeleton lines={3} label="Loading the board" />
    )
  return <Body v={v} />
}
