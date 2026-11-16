// The panel with the worker stubbed (`requests`): what it shows per answer, and that it follows
// the focused workspace.
import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import * as panel from './panel'
import type { BoardView, WorkspaceContext } from './protocol.ts'

let view: TestPanel | undefined
afterEach(() => view?.unmount())

/** Whether the drawn tree shows `text` anywhere: as text, or in a prop such as a title or a KeyValue value. */
const shows = (text: string) => JSON.stringify(view?.tree()).includes(JSON.stringify(text))

const DISPATCH = { id: 'd-id', name: 'Dispatch', path: '/Users/me/orca/Dispatch', slug: 'PabloMoralesEscandon/Dispatch' }
const HERALD = { id: 'h-id', name: 'herald', path: '/Users/me/orca/herald/herald', slug: null }
const counts = { proposed: 0, ready: 2, blocked: 1, doing: 1, review: 0, done: 3, paused: 0 }

const bound = (repo: typeof DISPATCH | typeof HERALD, dir: string, name: string): BoardView => ({
  state: 'bound',
  repo,
  board: { dir, name, repoPath: repo.path, total: 7, counts, warnings: 0 },
  source: 'setting',
  mismatch: null,
  problems: []
})

const ctx = (displayName: string, terminals: string[] = []): { context: WorkspaceContext } => ({
  context: { displayName, branch: displayName, terminals: terminals.map((id) => ({ id })) }
})

test('switching between workspaces in two repos switches the board', async () => {
  const asked: (string | undefined)[] = []
  const host = mockHost({
    requests: {
      'board.current': ({ context }) => {
        asked.push(context?.displayName)
        return context?.displayName === 'issue-1'
          ? bound(DISPATCH, '/Users/me/boards/dispatch', 'Dispatch')
          : bound(HERALD, '/Users/me/orca/herald', 'Herald')
      }
    }
  })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx('issue-1'))
  assert.ok(view.find({ text: 'Dispatch', type: 'Heading' }))
  assert.ok(shows('/Users/me/boards/dispatch'))
  assert.ok(shows('7 tasks'))
  assert.ok(shows('ready 2'))
  assert.equal(shows('review 0'), false, 'empty states are not shown')

  await view.emit('workspace.changed', ctx('main'))
  assert.ok(view.find({ text: 'Herald', type: 'Heading' }))
  assert.ok(shows('/Users/me/orca/herald/herald'))
  assert.equal(shows('/Users/me/boards/dispatch'), false)

  // A terminal opening in the same workspace does not re-read a known board.
  await view.emit('workspace.changed', ctx('main', ['term_1']))
  assert.deepEqual(asked, ['issue-1', 'main'])
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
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

  answer = bound(HERALD, '/Users/me/orca/herald', 'Herald')
  await view.emit('workspace.changed', ctx('main', ['term_1']))
  assert.ok(view.find({ text: 'Herald', type: 'Heading' }))
})

test('Create board sends the edited directory and shows the bound board', async () => {
  const created: { repoId: string; dir: string }[] = []
  const host = mockHost({
    requests: {
      'board.current': () => ({ state: 'unbound', repo: DISPATCH, dir: '/Users/me/orca/Dispatch-board', fromSetting: false, problems: [] }),
      'board.create': (input) => {
        created.push(input)
        return bound(DISPATCH, input.dir, 'Dispatch')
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
  assert.ok(shows('/Users/me/work/dispatch'))
  assert.ok(shows('Bound'))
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
        error: { code: 'not_installed', message: 'Could not find the dispatch binary (dispatch).', command: 'dispatch status --json' }
      })
    }
  })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx('issue-1'))
  assert.ok(shows('dispatch is not installed'))
  assert.ok(shows('dispatch status --json'))
})

test('the worker posting board.changed re-reads the board', async () => {
  let name = 'Before'
  const host = mockHost({ requests: { 'board.current': () => bound(DISPATCH, '/b', name) } })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', ctx('issue-1'))
  name = 'After'
  await view.post('board.changed', { reason: 'settings' })
  assert.ok(view.find({ text: 'After', type: 'Heading' }))
})
