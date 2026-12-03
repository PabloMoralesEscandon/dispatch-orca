// The Dispatch panel: the focused workspace's board, tasks grouped by Dispatch group with the TUI's
// filters, or the Create board prompt when the repo has none. A task's title opens the inspector,
// where its lifecycle and task actions run (src/inspector.tsx, ADR 0008). The board re-reads
// itself when dispatch.json changes on disk (ADR 0006). The Setup section above it shows the
// worker's Setup checks (src/setup-panel.tsx, ST-04), open when one fails.
// The board itself (src/board-view.tsx) and how it stays current (src/board-session.tsx) are shared
// with the main-area editor; this file is what only the sidebar has: following the focused
// workspace, and the no-repo and Create board states.
// No build step: Orca strips the types and compiles the JSX when the panel loads.
import { atom, Button, Callout, Code, EmptyState, Heading, Input, KeyValue, on, plugin, read, Row, set, Skeleton, Stack, Text, type PanelContext } from 'orca'
import { requestError } from './actions.ts'
import { claimView, connectBoard, setBoardSource, setupDir, setupRepoId, view, refresh } from './board-session.tsx'
import { Board, BoardError, errorTitle, Problems, RefreshButton } from './board-view.tsx'
import { LAUNCHER_FILENAME, openBoardErrorTitle } from './launcher.ts'
import { PanelGraph } from './panel-graph.tsx'
import type { BoardView, ViewError, WorkspaceContext } from './protocol.ts'
import { checkSetup, SetupSection } from './setup-panel.tsx'

export { checkStamp, WATCH_INTERVAL_MS } from './board-session.tsx'
export { MAX_ROWS } from './board-view.tsx'

/** The focused workspace; undefined until the first `workspace.changed`. */
const context = atom<WorkspaceContext | null | undefined>(undefined)
/** The Create board directory as the person edits it, per repo id. */
const drafts = atom<Record<string, string>>('dirDrafts', {}, { persist: 'plugin' })
const creating = atom(false)
/** Why the last Create board failed; shown in the form so the person can fix the directory. */
const createError = atom<{ code: string; message: string; detail?: string } | null>(null)
/** Board directory currently running `board.openEditor`, or null; unkeyed so a reload starts idle. */
const openingBoard = atom<string | null>(null)
/** Why the last Open board press failed, scoped to its board directory; this run only. */
const openBoardError = atom<{ dir: string; error: ViewError } | null>(null)

let openBoardSeq = 0
let openBoardInflight: AbortController | null = null

/**
 * The sidebar's board is the focused workspace's: `board.current` finds its repo and the board
 * bound to it. A re-read (`reuse`) of the same workspace skips finding the repo.
 */
function currentBoard({ reuse, signal }: { reuse: boolean; signal: AbortSignal }): Promise<BoardView> | undefined {
  const ctx = read(context)
  if (ctx === undefined) return undefined
  if (!reuse) {
    set(createError, null)
    set(openBoardError, null)
  }
  return plugin.request('board.current', { context: ctx, ...(reuse ? { reuse: true } : {}) }, { signal })
}

/** Writes `board.dispatch` for `dir` into the focused workspace when missing and opens it in Orca's main-area board editor (MV-03, MV-07). */
async function openBoardInMain(dir: string): Promise<void> {
  if (read(openingBoard) !== null) return
  const mine = ++openBoardSeq
  openBoardInflight?.abort()
  const controller = new AbortController()
  openBoardInflight = controller
  set(openingBoard, dir)
  set(openBoardError, null)
  try {
    const answer = await plugin.request('board.openEditor', { dir, context: read(context) ?? null }, { signal: controller.signal, timeoutMs: 30_000 })
    if (mine !== openBoardSeq) return
    if (!answer.ok && answer.error.code !== 'cancelled') set(openBoardError, { dir, error: answer.error })
  } catch (e) {
    if (mine !== openBoardSeq || controller.signal.aborted) return
    set(openBoardError, { dir, error: requestError(e) })
  } finally {
    if (mine === openBoardSeq) {
      openBoardInflight = null
      set(openingBoard, null)
    }
  }
}

async function createBoard(repoId: string, dir: string): Promise<void> {
  set(creating, true)
  set(createError, null)
  const current = claimView()
  try {
    const answer = await plugin.request('board.create', { repoId, dir }, { timeoutMs: 60_000 })
    if (!current()) return
    if (answer.state === 'error') set(createError, answer.error)
    else set(view, answer)
  } catch (e) {
    if (current()) set(createError, requestError(e))
  } finally {
    set(creating, false)
  }
  const v = read(view)
  if (v) void checkSetup(setupDir(v), { repoId: setupRepoId(v) })
}

/** Same workspace (name and branch) as before: only terminals changed. */
function sameWorkspace(a: WorkspaceContext | null | undefined, b: WorkspaceContext | null): boolean {
  if (!a || !b) return a === b
  return a.displayName === b.displayName && a.branch === b.branch
}

export function setup(ctx: PanelContext): void {
  setBoardSource(currentBoard)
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
    {
      dispose: () => {
        openBoardSeq++
        openBoardInflight?.abort()
        openBoardInflight = null
      }
    }
  )
  connectBoard(ctx)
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

    case 'bound': {
      const dir = v.board.dir
      const opening = read(openingBoard)
      const failed = read(openBoardError)
      const shownError = failed && failed.dir === dir ? failed.error : null
      return (
        <Board
          v={v}
          renderGraph={(props) => <PanelGraph {...props} />}
          headerAction={
            <Button
              size="xs"
              variant="outline"
              icon="open-external"
              tooltip={`Open the board in the main area (creates ${LAUNCHER_FILENAME} if missing)`}
              disabled={opening !== null}
              onPress={() => openBoardInMain(dir)}
            >
              {opening === dir ? 'Opening board…' : 'Open board'}
            </Button>
          }
          banner={
            shownError ? (
              <Callout tone="danger" title={openBoardErrorTitle(shownError.code)}>
                <Stack gap="xs">
                  <Text size="sm">{shownError.message}</Text>
                  {shownError.detail ? <Code block>{shownError.detail}</Code> : null}
                  {shownError.command ? (
                    <Text muted size="xs">
                      {`${shownError.command} · ${shownError.code}`}
                    </Text>
                  ) : null}
                  <Row justify="end">
                    <Button variant="ghost" size="xs" onPress={() => set(openBoardError, null)}>
                      Dismiss
                    </Button>
                  </Row>
                </Stack>
              </Callout>
            ) : null
          }
        />
      )
    }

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
      return <BoardError v={v} />
  }
}

export default function Panel() {
  const v = read(view)
  return (
    <Stack gap="md">
      <SetupSection />
      {v === null ? (
        read(context) === null ? (
          <Body v={{ state: 'no-workspace' }} />
        ) : (
          <Skeleton lines={3} label="Loading the board" />
        )
      ) : (
        <Body v={v} />
      )}
    </Stack>
  )
}
