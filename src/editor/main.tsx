// The board editor (ADR 0012): a `.dispatch` board file opened in the main area shows the board it
// names, drawn by the sidebar's own modules (src/board-view.tsx, src/inspector.tsx, …) and kept
// current by src/board-session.tsx, with its data from the worker (`board.open`). Every change to
// the board is a Dispatch command run by the worker, as in the sidebar; the only file the editor
// writes is the board file, and only its board directory.
// `orca` here is src/editor/runtime.ts (see index.html), which draws the components as DOM.
import { atom, Button, Callout, Code, Input, plugin, read, Row, set, Skeleton, Stack, Text } from 'orca'
import { connectBoard, refresh, setBoardSource, view } from '../board-session.tsx'
import { Board, BoardError } from '../board-view.tsx'
import { isBoardPath, type Launcher } from '../launcher.ts'
import type { BoardView } from '../protocol.ts'
import { SetupSection } from '../setup-panel.tsx'
import { openLauncher, type LauncherDoc } from './launcher-doc.ts'
import { boot, type ONode } from './runtime.ts'
import { resetGraphInteraction, TierGraph } from './tier-graph.ts'

/** The board file as last read; null until Orca sends it. */
const launcher = atom<Launcher | null>(null)
const readOnly = atom(false)
/** The directory as the person edits it in the form below, before Save. */
const draft = atom<string | null>(null)
const saving = atom(false)
const saveError = atom<string | null>(null)
let doc: LauncherDoc | null = null

/** The editor's board is the one its file names; a file that names none asks for nothing. */
function namedBoard({ signal }: { reuse: boolean; signal: AbortSignal }): Promise<BoardView> | undefined {
  const l = read(launcher)
  if (!l?.ok) return undefined
  return plugin.request('board.open', { dir: l.dir }, { signal })
}

function took(next: Launcher): void {
  const before = read(launcher)
  set(launcher, next)
  set(draft, null)
  set(saveError, null)
  // Another directory is another board: drop the one on screen before asking for it.
  if (!before || !before.ok || !next.ok || before.dir !== next.dir) {
    resetGraphInteraction()
    set(view, null)
    if (next.ok) void refresh()
  }
}

async function save(dir: string): Promise<void> {
  if (!doc) return
  set(saving, true)
  set(saveError, null)
  try {
    await doc.setDir(dir)
    took(doc.launcher)
  } catch (e) {
    const code = (e as { code?: string }).code
    set(saveError, code === 'not_permitted' ? 'This board file is read-only.' : `Could not save the board file: ${(e as Error).message ?? code}`)
  } finally {
    set(saving, false)
  }
}

/** The board directory the file names, and a field to name another. */
function DirForm({ current }: { current: string }) {
  const value = read(draft) ?? current
  const trimmed = value.trim()
  const busy = read(saving)
  const locked = read(readOnly)
  const bad = trimmed !== '' && !isBoardPath(trimmed)
  const failed = read(saveError)
  return (
    <Stack gap="xs">
      <Input
        label="Board directory"
        value={value}
        placeholder="~/path/to/board"
        invalid={bad}
        disabled={busy || locked}
        onChange={(next) => set(draft, next)}
        onSubmit={() => {
          if (!bad && trimmed !== '' && trimmed !== current) void save(trimmed)
        }}
      />
      <Row gap="xs">
        <Button size="sm" icon="check" disabled={busy || locked || bad || trimmed === '' || trimmed === current} onPress={() => save(trimmed)}>
          {busy ? 'Saving…' : 'Save'}
        </Button>
      </Row>
      <Text muted size="xs">
        {locked
          ? 'This board file is read-only.'
          : 'The folder that holds dispatch.json: absolute, or starting with ~. Saving changes only this board file.'}
      </Text>
      {bad ? (
        <Text size="xs" tone="danger">
          Use an absolute path, or one starting with ~.
        </Text>
      ) : null}
      {failed ? (
        <Text size="xs" tone="danger">
          {failed}
        </Text>
      ) : null}
    </Stack>
  )
}

/** A board file that names no usable directory. */
function LauncherProblem({ l }: { l: Extract<Launcher, { ok: false }> }) {
  return (
    <Stack gap="md">
      <Callout tone="warning" title="This board file names no board">
        <Stack gap="xs">
          <Text size="sm">{l.message}</Text>
          <Code block>{'{\n  "board": "~/path/to/board"\n}'}</Code>
        </Stack>
      </Callout>
      <DirForm current="" />
    </Stack>
  )
}

/** A board the worker could not read: what failed, and the board file's directory to fix it. */
function OpenError({ v, dir }: { v: Extract<BoardView, { state: 'error' }>; dir: string }) {
  const fixable = v.error.code === 'missing_dir' || v.error.code === 'no_board' || v.error.code === 'invalid_dir' || v.error.code === 'unknown_repo'
  return (
    <Stack gap="md">
      <BoardError v={v} />
      {fixable ? <DirForm current={dir} /> : null}
    </Stack>
  )
}

function Body() {
  const l = read(launcher)
  if (!l) return <Skeleton lines={3} label="Reading the board file" />
  if (!l.ok) return <LauncherProblem l={l} />
  const v = read(view)
  if (!v) return <Skeleton lines={3} label="Loading the board" />
  if (v.state === 'bound') {
    return (
      <Board
        v={v}
        renderGraph={({ board, matchedIds, hideUnmatched, selectedId, onSelectTask, onOpenTask, selectionActions }) => (
          <TierGraph
            board={board}
            matchedIds={matchedIds}
            hideUnmatched={hideUnmatched}
            selectedId={selectedId}
            onSelectTask={onSelectTask}
            onOpenTask={onOpenTask}
            // In this frame `orca` is src/editor/runtime.ts, so the JSX it draws is already the runtime's nodes.
            renderSelectionActions={(task) => selectionActions(task) as unknown as ONode}
          />
        )}
        onLeaveGraph={resetGraphInteraction}
      />
    )
  }
  if (v.state === 'error') return <OpenError v={v} dir={l.dir} />
  return <Text>{`Unexpected answer from the worker: ${v.state}.`}</Text>
}

function Editor() {
  return (
    <Stack gap="md">
      <SetupSection />
      <Body />
    </Stack>
  )
}

async function start(): Promise<void> {
  const root = document.getElementById('root') ?? document.body
  try {
    doc = await openLauncher()
  } catch (e) {
    root.textContent = (e as Error).message
    return
  }
  const opened = doc
  setBoardSource(namedBoard)
  await boot({
    root,
    view: Editor,
    setup(ctx) {
      set(readOnly, opened.readOnly)
      ctx.subscriptions.push(opened.onChange(took), { dispose: () => opened.dispose() })
      connectBoard(ctx)
      took(opened.launcher)
    }
  })
}

void start()
