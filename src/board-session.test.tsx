// The shared board session and view driven by a surface other than the sidebar: one that names
// its board itself (as the main-area editor will) instead of asking `board.current` for the
// focused workspace. Boards are recorded dispatch output (src/fixtures.ts).
import { read, Text, type PanelContext } from 'orca'
import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import { connectBoard, refresh, setBoardSource, view as shown, type BoardSource } from './board-session.tsx'
import { Board, BoardError } from './board-view.tsx'
import { LIST_MIXED, recordedBoard, STATUS_MIXED } from './fixtures.ts'
import type { BoardView } from './protocol.ts'

let view: TestPanel | undefined
afterEach(() => view?.unmount())

const ids = () => (view?.findAll({ type: 'Code' }) ?? []).map((n) => n.text).filter((t) => /^[A-Z]+-\d+$/.test(t))

const MIXED = recordedBoard(LIST_MIXED, STATUS_MIXED, '/Users/me/boards/dispatch')
const REPO = { id: 'd-id', name: 'Dispatch', path: '/Users/me/orca/Dispatch', slug: 'PabloMoralesEscandon/dispatch-orca' }
const BOUND: BoardView = { state: 'bound', repo: REPO, board: MIXED, source: 'setting', mismatch: null, problems: [] }

/** A surface that shows one board through `source`, with the shared view. */
function surface(source: BoardSource) {
  return {
    setup(ctx: PanelContext) {
      setBoardSource(source)
      connectBoard(ctx)
      void refresh()
    },
    default() {
      const v = read(shown)
      if (v?.state === 'bound') return <Board v={v} />
      if (v?.state === 'error') return <BoardError v={v} />
      return <Text>Loading</Text>
    }
  }
}

test('a surface with its own source draws the shared board and re-reads it on a change on disk', async () => {
  const asked: boolean[] = []
  view = await mount(
    surface(({ reuse }) => {
      asked.push(reuse)
      return Promise.resolve(BOUND)
    }),
    { host: mockHost({}) }
  )
  await view.settled()
  assert.ok(view.find({ text: 'Dispatch', type: 'Heading' }))
  assert.equal(view.find({ type: 'Button', text: 'Open board' }), null, 'non-sidebar surfaces do not show Open board')
  assert.deepEqual(ids(), ['DE-01', 'DE-02', 'DE-04', 'DO-01', 'DO-02'])
  await view.post('board.changed', { reason: 'disk', dir: '/somewhere/else' })
  assert.deepEqual(asked, [false], 'another board changing is ignored')
  await view.post('board.changed', { reason: 'disk', dir: MIXED.dir })
  assert.deepEqual(asked, [false, true], 'its own board is re-read, as a reuse')
})

test('a source with nothing to ask yet draws nothing and asks nothing', async () => {
  view = await mount(
    surface(() => undefined),
    { host: mockHost({}) }
  )
  await view.settled()
  assert.ok(view.find({ text: 'Loading' }))
})

test('a source that throws before asking shows the error view', async () => {
  view = await mount(
    surface(() => {
      throw new Error('no worker')
    }),
    { host: mockHost({}) }
  )
  await view.settled()
  assert.ok(view.find({ type: 'Callout' }), 'the error callout is drawn')
  assert.ok(JSON.stringify(view.tree()).includes('no worker'))
})
