// The panel with the worker stubbed (`requests`): what it shows per answer, that it follows the
// focused workspace, the board's groups and filters, and when it reads the board again. Boards are
// built from recorded dispatch output (src/fixtures.ts) by the worker's own parser.
import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import * as panel from './panel'
import { LIST_DONE, LIST_EMPTY, LIST_MIXED, LIST_MIXED_OLD, recordedBoard, STATUS_DONE, STATUS_EMPTY, STATUS_MIXED } from './fixtures.ts'
import type { BoardData, BoardView, WorkspaceContext } from './protocol.ts'
import { stateTone } from './state-tone.ts'

let view: TestPanel | undefined
afterEach(() => view?.unmount())

/** Whether the drawn tree shows `text` anywhere: as text, or in a prop such as a title or a KeyValue value. */
const shows = (text: string) => JSON.stringify(view?.tree()).includes(JSON.stringify(text))
/** Task ids on screen, in the order drawn. */
const ids = () => (view?.findAll({ type: 'Code' }) ?? []).map((n) => n.text).filter((t) => /^[A-Z]+-\d+$/.test(t))
/** All text drawn in the row of task `id`. */
const rowText = (id: string) => view?.findAll({ type: 'Box' }).find((b) => b.text.startsWith(`${id} `))?.text ?? ''

const DISPATCH = { id: 'd-id', name: 'Dispatch', path: '/Users/me/orca/Dispatch', slug: 'PabloMoralesEscandon/dispatch-orca' }
const HERALD = { id: 'h-id', name: 'herald', path: '/Users/me/orca/herald/herald', slug: null }

const MIXED = recordedBoard(LIST_MIXED, STATUS_MIXED, '/Users/me/boards/dispatch')

const bound = (repo: typeof DISPATCH | typeof HERALD, board: BoardData, name?: string): BoardView => ({
  state: 'bound',
  repo,
  board: name ? { ...board, name } : board,
  source: 'setting',
  mismatch: null,
  problems: []
})

const ctx = (displayName: string, terminals: string[] = []): { context: WorkspaceContext } => ({
  context: { displayName, branch: displayName, terminals: terminals.map((id) => ({ id })) }
})

/** Mounts the panel on one bound board and focuses a workspace. */
async function showBoard(board: BoardData, repo: typeof DISPATCH | typeof HERALD = DISPATCH) {
  const asked: { reuse?: boolean }[] = []
  const host = mockHost({
    requests: {
      'board.current': (input) => {
        asked.push({ reuse: input.reuse })
        return bound(repo, board)
      }
    }
  })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx('issue-1'))
  return asked
}

test('switching between workspaces in two repos switches the board', async () => {
  const asked: (string | undefined)[] = []
  const host = mockHost({
    requests: {
      'board.current': ({ context }) => {
        asked.push(context?.displayName)
        return context?.displayName === 'issue-1'
          ? bound(DISPATCH, MIXED, 'Dispatch')
          : bound(HERALD, recordedBoard(LIST_DONE, STATUS_DONE, '/Users/me/orca/herald'), 'Herald')
      }
    }
  })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx('issue-1'))
  assert.ok(view.find({ text: 'Dispatch', type: 'Heading' }), 'the repo name is the title')
  assert.ok(shows('PabloMoralesEscandon/dispatch-orca · /Users/me/boards/dispatch'))
  assert.ok(shows('6 tasks'))
  assert.ok(shows('proposed 2'))
  assert.equal(shows('ready 0'), false, 'empty states are not counted')

  await view.emit('workspace.changed', ctx('main'))
  assert.ok(view.find({ text: 'herald', type: 'Heading' }), 'the repo name, not the board name (Herald)')
  assert.equal(view.find({ text: 'Herald', type: 'Heading' }), null)
  assert.ok(shows('herald · /Users/me/orca/herald'))
  assert.equal(shows('PabloMoralesEscandon/dispatch-orca · /Users/me/boards/dispatch'), false)

  // A terminal opening in the same workspace does not re-read a known board.
  await view.emit('workspace.changed', ctx('main', ['term_1']))
  assert.deepEqual(asked, ['issue-1', 'main'])
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
})

test('tasks are grouped by Dispatch group in board order; not-done is the default', async () => {
  await showBoard(MIXED)
  assert.equal(view?.valueOf({ label: 'Show' }), 'not-done')
  assert.deepEqual(ids(), ['DE-01', 'DE-02', 'DE-04', 'DO-01', 'DO-02'], 'DE-03 is done; RE has no tasks')
  assert.ok(shows('DE · Development'))
  assert.ok(shows('3 tasks'))
  assert.ok(shows('DO · Docs'))
  assert.equal(shows('RE · Release'), false, 'a group with nothing to show is left out')
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
})

test('a row shows state, review flag, commits, actor, blockers and the linked issue', async () => {
  await showBoard(MIXED)
  assert.equal(rowText('DE-01'), 'DE-01 Parse the board JSON review requires review #4 Open 2 commits by codex')
  assert.equal(rowText('DE-02'), 'DE-02 Group tasks by group blocked requires review waits on DE-01')
  assert.equal(rowText('DE-04'), 'DE-04 Watch dispatch.json proposed requires review', 'no commits, actor or issue: none shown')
  assert.equal(rowText('DO-01'), 'DO-01 Write the ADR doing requires review acme/widgets#12 Open @claude')
  const de01 = view?.find({ text: '#4', type: 'Badge' })
  assert.equal(de01?.props.tone, 'accent', 'the issue is a badge')
})

test('rows take the graph\'s state colours: a toned state badge and a toned border (#84)', async () => {
  await showBoard(MIXED)
  await view?.select({ label: 'Show' }, 'all')
  const row = (id: string) => view?.findAll({ type: 'Box' }).find((b) => b.text.startsWith(`${id} `))
  const badgeTone = (id: string, state: string) =>
    view?.findAll({ type: 'Badge', text: state }).find((b) => b.path.startsWith(row(id)?.path ?? '\u0000'))?.props.tone
  const seen = new Set<string>()
  for (const t of MIXED.tasks) {
    const tone = stateTone(t.state)
    seen.add(t.state)
    assert.equal(row(t.id)?.props.border, tone === 'neutral' ? true : tone, `${t.id} (${t.state}) border`)
    assert.equal(badgeTone(t.id, t.state), tone, `${t.id} (${t.state}) badge`)
  }
  for (const state of ['proposed', 'doing', 'review', 'done', 'blocked']) assert.ok(seen.has(state), `the fixture has a ${state} task`)
  assert.equal(row('DO-01')?.props.border, 'accent', 'doing')
  assert.equal(row('DE-01')?.props.border, 'warning', 'review')
  assert.equal(row('DE-04')?.props.border, true, 'proposed keeps the plain border')
  assert.deepEqual(view?.refusals, [])
})

test('a board from a Dispatch without issue links shows no issue badge', async () => {
  await showBoard(recordedBoard(LIST_MIXED_OLD, STATUS_MIXED))
  assert.deepEqual(ids(), ['DE-01', 'DE-02', 'DE-04', 'DO-01', 'DO-02'])
  assert.equal(shows('#4'), false)
  assert.equal(shows('acme/widgets#12'), false)
  assert.deepEqual(view?.errors, [])
})

test('the state filters match the TUI', async () => {
  await showBoard(MIXED)
  assert.ok(shows('Not done (5)'))
  assert.ok(shows('Attention (3)'))
  const expect: Record<string, string[]> = {
    all: ['DE-01', 'DE-02', 'DE-03', 'DE-04', 'DO-01', 'DO-02'],
    ready: [],
    blocked: ['DE-02'],
    review: ['DE-01'],
    doing: ['DO-01'],
    done: ['DE-03'],
    attention: ['DE-01', 'DE-04', 'DO-02']
  }
  for (const [filter, want] of Object.entries(expect)) {
    await view?.select({ label: 'Show' }, filter)
    assert.deepEqual(ids(), want, filter)
  }
  await view?.select({ label: 'Show' }, 'ready')
  assert.ok(shows('No task is ready.'), 'an empty filter says so')
})

test('group and actor filters and search narrow the board', async () => {
  await showBoard(MIXED)
  await view?.select({ label: 'Group' }, 'DO')
  assert.deepEqual(ids(), ['DO-01', 'DO-02'])
  await view?.select({ label: 'Group' }, '*')

  await view?.select({ label: 'Actor' }, 'claude')
  assert.deepEqual(ids(), ['DO-01'], 'DE-03 (by claude) is done')
  await view?.select({ label: 'Show' }, 'all')
  assert.deepEqual(ids(), ['DE-03', 'DO-01'])
  await view?.select({ label: 'Actor' }, 'codex')
  assert.deepEqual(ids(), ['DE-01'])
  await view?.select({ label: 'Actor' }, '*')

  await view?.type({ label: 'Search tasks' }, 'JSON')
  assert.deepEqual(ids(), ['DE-01', 'DE-04'], 'titles, case-insensitive')
  await view?.type({ label: 'Search tasks' }, 'list all', { replace: true })
  assert.deepEqual(ids(), ['DE-01'], 'the description')
  await view?.type({ label: 'Search tasks' }, '#12', { replace: true })
  assert.deepEqual(ids(), ['DO-01'], 'the linked issue')
  await view?.type({ label: 'Search tasks' }, 'zzz', { replace: true })
  assert.ok(shows('No tasks match'))
  await view?.press({ text: 'Clear filters' })
  assert.deepEqual(ids(), ['DE-01', 'DE-02', 'DE-04', 'DO-01', 'DO-02'])
  assert.equal(view?.valueOf({ label: 'Search tasks' }), '')
  assert.deepEqual(view?.persisted.plugin.boardFilters, { '/Users/me/boards/dispatch': { group: '*', actor: '*' } })
})

test('an empty board says how to add tasks and shows no filters', async () => {
  await showBoard(recordedBoard(LIST_EMPTY, STATUS_EMPTY))
  assert.ok(shows('No tasks yet'))
  assert.ok(shows('0 tasks'))
  assert.equal(view?.find({ label: 'Show' }), null)
  assert.deepEqual(ids(), [])
})

test('an all-done board says so and offers to show every task', async () => {
  await showBoard(recordedBoard(LIST_DONE, STATUS_DONE))
  assert.ok(shows('All tasks are done'))
  assert.ok(shows('dispatch status: 1 warning'))
  await view?.press({ text: 'Show all tasks' })
  assert.deepEqual(ids(), ['DE-01', 'DE-02', 'RE-01'])
  assert.equal(view?.valueOf({ label: 'Show' }), 'all')
})

test('collapsing a group hides its tasks and is remembered per board', async () => {
  await showBoard(MIXED)
  await view?.toggle({ type: 'Collapsible', label: 'DE · Development' })
  assert.deepEqual(view?.persisted.plugin.collapsedGroups, { '/Users/me/boards/dispatch\nDE': true })
})

test('dispatch.json changing on disk re-reads the shown board, reusing the repo', async () => {
  const asked = await showBoard(MIXED)
  await view?.post('board.changed', { reason: 'disk', dir: '/somewhere/else' })
  assert.equal(asked.length, 1, 'another board changing is ignored')
  await view?.post('board.changed', { reason: 'disk', dir: '/Users/me/boards/dispatch' })
  assert.deepEqual(asked, [{ reuse: undefined }, { reuse: true }])
  await view?.post('board.changed', { reason: 'settings' })
  assert.deepEqual(asked[2], { reuse: undefined }, 'a settings change finds the repo again')
})

test('a re-read that finds the board busy keeps the board on screen', async () => {
  let answer: BoardView = bound(DISPATCH, MIXED)
  const host = mockHost({ requests: { 'board.current': () => answer } })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx('issue-1'))
  answer = { state: 'error', repo: DISPATCH, dir: MIXED.dir, error: { code: 'busy', message: 'The board is being updated; retry shortly.' } }
  await view.post('board.changed', { reason: 'disk', dir: MIXED.dir })
  assert.equal(shows('Board is busy'), false)
  assert.deepEqual(ids(), ['DE-01', 'DE-02', 'DE-04', 'DO-01', 'DO-02'])
})

test('the watch timer re-reads when the stamp on disk is not the one shown', async () => {
  let stamp: string | null = MIXED.stamp
  const watched: string[] = []
  let reads = 0
  const host = mockHost({
    requests: {
      'board.current': () => {
        reads++
        return bound(DISPATCH, MIXED)
      },
      'board.watch': ({ dir }) => {
        watched.push(dir)
        return { stamp }
      }
    }
  })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx('issue-1'))
  await panel.checkStamp()
  await view.settled()
  assert.deepEqual([watched, reads], [[MIXED.dir], 1], 'same stamp: nothing to read')
  stamp = 'stamp-2'
  await panel.checkStamp()
  await view.settled()
  assert.equal(reads, 2)
})

test('no workspace focused', async () => {
  view = await mount(panel, { host: mockHost({ requests: { 'board.current': () => ({ state: 'no-workspace' }) } }) })
  await view.emit('workspace.changed', { context: null })
  assert.ok(shows('No workspace focused'))
})

test('an ambiguous workspace re-asks when a terminal opens', async () => {
  let answer: BoardView = { state: 'no-repo', workspace: 'main', reason: 'ambiguous', candidates: ['/a/main', '/b/main'] }
  const host = mockHost({ requests: { 'board.current': () => answer } })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx('main'))
  assert.ok(shows("Can't tell which repo this is"))
  assert.ok(shows('/b/main'))

  answer = bound(HERALD, MIXED, 'Herald')
  await view.emit('workspace.changed', ctx('main', ['term_1']))
  assert.ok(view.find({ text: 'herald', type: 'Heading' }))
})

test('Create board sends the edited directory and shows the bound board', async () => {
  const created: { repoId: string; dir: string }[] = []
  const host = mockHost({
    requests: {
      'board.current': () => ({ state: 'unbound', repo: DISPATCH, dir: '/Users/me/orca/Dispatch-board', fromSetting: false, problems: [] }),
      'board.create': (input) => {
        created.push(input)
        return bound(DISPATCH, recordedBoard(LIST_EMPTY, STATUS_EMPTY, input.dir))
      }
    }
  })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx('issue-1'))
  assert.ok(shows('No board yet'))
  assert.equal(view.valueOf({ label: 'Board directory' }), '/Users/me/orca/Dispatch-board')
  assert.ok(shows('Runs dispatch init /Users/me/orca/Dispatch in that directory.'))

  await view.type({ label: 'Board directory' }, '/Users/me/work/dispatch', { replace: true })
  await view.press({ text: 'Create board' })
  assert.deepEqual(created, [{ repoId: 'd-id', dir: '/Users/me/work/dispatch' }])
  assert.ok(shows('PabloMoralesEscandon/dispatch-orca · /Users/me/work/dispatch'))
  assert.ok(shows('Bound'))
  assert.ok(shows('No tasks yet'))
})

test('a refused Create board keeps the form and says why', async () => {
  const host = mockHost({
    requests: {
      'board.current': () => ({ state: 'unbound', repo: DISPATCH, dir: '/Users/me/orca/Dispatch', fromSetting: true, problems: [] }),
      'board.create': () => ({
        state: 'error',
        repo: DISPATCH,
        dir: '/Users/me/orca/Dispatch',
        error: { code: 'inside_repo', message: 'Choose a directory outside the repository.' }
      })
    }
  })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx('issue-1'))
  await view.press({ text: 'Create board' })
  assert.ok(shows('Choose another directory'))
  assert.ok(view.find({ label: 'Board directory' }), 'the form stays')
})

test('a dispatch error is explained, with the command that failed', async () => {
  const host = mockHost({
    requests: {
      'board.current': () => ({
        state: 'error',
        repo: DISPATCH,
        dir: '/Users/me/boards/dispatch',
        error: { code: 'not_installed', message: 'Could not find the dispatch binary (dispatch).', command: 'dispatch list all --json' }
      })
    }
  })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx('issue-1'))
  assert.ok(shows('dispatch is not installed'))
  assert.ok(shows('dispatch list all --json'))
  assert.equal(view.find({ type: 'Button', text: 'Open board' }), null, 'no Open board button on an error view')
})

test('Open board button sends board.openEditor, disables while in flight, and shows dismissible errors', async () => {
  const opened: string[] = []
  const focused: (string | undefined)[] = []
  let finishOpen: (() => void) | null = null
  let markStarted: (() => void) | null = null
  const reqStarted = new Promise<void>((resolve) => {
    markStarted = resolve
  })
  let mode: 'pending' | 'fail' | 'reject' = 'pending'
  const host = mockHost({
    requests: {
      'board.current': ({ context }) =>
        context?.displayName === 'issue-1'
          ? bound(DISPATCH, MIXED, 'Dispatch')
          : bound(HERALD, recordedBoard(LIST_DONE, STATUS_DONE, '/Users/me/orca/herald'), 'Herald'),
      'board.openEditor': ({ dir, context }) => {
        opened.push(dir)
        focused.push(context?.displayName)
        if (mode === 'pending') {
          return new Promise((resolve) => {
            finishOpen = () => resolve({ ok: true, file: `${dir}/board.dispatch`, created: true })
            markStarted?.()
          })
        }
        if (mode === 'fail') {
          return {
            ok: false,
            error: {
              code: 'orca_failed',
              message: 'Desktop window is not available.',
              command: `orca plugin open local.dispatch-orca --editor ${dir}/board.dispatch --json`,
              detail: 'renderer_unavailable'
            }
          }
        }
        throw new Error('worker crashed')
      }
    }
  })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx('issue-1'))

  const openBtn = view.find({ type: 'Button', text: 'Open board' })
  assert.ok(openBtn, 'bound board in the sidebar offers Open board')
  assert.equal(openBtn.disabled, false)

  // In-flight request shows Opening board… and disables the button.
  const pressing = view.press(openBtn)
  await reqStarted
  for (let i = 0; i < 100 && !view.find({ type: 'Button', text: 'Opening board…' }); i++)
    await new Promise((r) => setTimeout(r, 10))
  const busyBtn = view.find({ type: 'Button', text: 'Opening board…' })
  assert.ok(busyBtn && busyBtn.disabled, 'button shows Opening board… and is disabled while in flight')
  finishOpen!()
  await pressing
  assert.deepEqual(opened, ['/Users/me/boards/dispatch'])
  assert.deepEqual(focused, ['issue-1'], 'sends the focused workspace, where the worker writes board.dispatch')
  assert.equal(view.find({ type: 'Button', text: 'Open board' })?.disabled, false)

  // Worker error shows an inline danger callout that dismisses cleanly.
  mode = 'fail'
  await view.press({ type: 'Button', text: 'Open board' })
  assert.ok(shows('Could not open the board'))
  assert.ok(shows('Desktop window is not available.'))
  assert.ok(shows('renderer_unavailable'))
  await view.press({ type: 'Button', text: 'Dismiss' })
  assert.equal(shows('Desktop window is not available.'), false)

  // Rejected request shows an error callout, and switching to another workspace clears it.
  mode = 'reject'
  await view.press({ type: 'Button', text: 'Open board' })
  assert.ok(shows('worker crashed'))
  await view.emit('workspace.changed', ctx('main'))
  assert.equal(shows('worker crashed'), false, 'switching boards clears the earlier Open board error')
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  assert.deepEqual(view.refusals, [])
})

test('sidebar panel stays a list with no List/Graph switch even when tasksView is persisted as graph', async () => {
  const host = mockHost({
    requests: { 'board.current': () => bound(DISPATCH, MIXED) }
  })
  view = await mount(panel, { host, persisted: { plugin: { tasksView: 'graph' } } })
  await view.emit('workspace.changed', ctx('issue-1'))
  assert.equal(view.find({ type: 'Button', text: 'List' }), null, 'sidebar has no List switch button')
  assert.equal(view.find({ type: 'Button', text: 'Graph' }), null, 'sidebar has no Graph switch button')
  assert.deepEqual(ids(), ['DE-01', 'DE-02', 'DE-04', 'DO-01', 'DO-02'], 'sidebar still draws the grouped list')
})

test('sidebar panel draws the list when no tasksView is persisted, though the main view defaults to Graph', async () => {
  const host = mockHost({
    requests: { 'board.current': () => bound(DISPATCH, MIXED) }
  })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx('issue-1'))
  assert.equal(view.find({ type: 'Button', text: 'Graph' }), null, 'sidebar has no Graph switch button')
  assert.deepEqual(ids(), ['DE-01', 'DE-02', 'DE-04', 'DO-01', 'DO-02'], 'sidebar draws the grouped list')
  assert.equal(view.persisted.plugin.tasksView, undefined)
})
