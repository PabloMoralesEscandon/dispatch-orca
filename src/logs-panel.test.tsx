// Panel tests for the Logs tab (LG-01): lazy loading, newest-first records from recorded
// `dispatch log --json` output (src/fixtures-log.ts), the four filters sent as `board.log` input and
// kept per board, Clear filters, errors with Try again, re-reading when the board changes, and the
// inspector's Show log and Show workspace log opening the tab filtered to that task or workspace.
import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import * as panel from './panel'
import { parseTaskDetail } from './board.ts'
import { LIST_RICH, SHOW_RICH, STATUS_RICH } from './fixtures-actions.ts'
import { LOG_RUNS } from './fixtures-log.ts'
import { recordedBoard } from './fixtures.ts'
import { LOG_FILTER_KEYS, parseLogRecord } from './logs.ts'
import type { BoardData, BoardView, LogAnswer, LogFilters, LogRecord, TaskDetail } from './protocol.ts'

let view: TestPanel | undefined
afterEach(() => view?.unmount())

const DIR = '/work/board'
const REPO = { id: 'r-id', name: 'dispatch-orca', path: '/work/board/repo', slug: 'PabloMoralesEscandon/dispatch-orca' }
const BOARD = recordedBoard(LIST_RICH, STATUS_RICH, DIR, 'stamp-1')
const bound = (board: BoardData): BoardView => ({ state: 'bound', repo: REPO, board, source: 'setting', mismatch: null, problems: [] })
const ALL_RECORDS = (JSON.parse(LOG_RUNS.all.stdout) as { records: unknown[] }).records.map(parseLogRecord) as LogRecord[]

const shows = (text: string) => JSON.stringify(view?.tree()).includes(JSON.stringify(text))

/** What Dispatch answers: exact matches on the record fields its ADR 0004 names, newest first. */
function dispatchLog(filters: LogFilters): LogAnswer {
  const keep = ALL_RECORDS.filter(
    (r) =>
      (!filters.task || r.targets.task === filters.task) &&
      (!filters.actor || r.actor === filters.actor) &&
      (!filters.agent || r.targets.agent === filters.agent || r.actor === filters.agent) &&
      (!filters.workspace || r.targets.workspace === filters.workspace)
  )
  const records = [...keep].reverse()
  return { ok: true, data: { dir: DIR, filters, records, total: ALL_RECORDS.length, matched: records.length, skipped: 0, warnings: [], stamp: 'stamp-1' } }
}

async function mountBoard({ persisted, answer = dispatchLog }: { persisted?: Record<string, unknown>; answer?: (f: LogFilters) => LogAnswer } = {}) {
  const asked: LogFilters[] = []
  let stamp = 'stamp-1'
  const host = mockHost({
    requests: {
      'board.current': () => bound({ ...BOARD, stamp }),
      'board.log': ({ filters }) => {
        asked.push(filters)
        return answer(filters)
      },
      'task.show': () => ({ ok: true, task: parseTaskDetail(SHOW_RICH.tasks[0]) as TaskDetail, stamp: 'stamp-1' })
    }
  })
  view = await mount(panel, { host, ...(persisted ? { persisted: { plugin: persisted } } : {}) })
  await view.emit('workspace.changed', { context: { displayName: 'main', branch: 'main', terminals: [] } })
  return { asked, setStamp: (s: string) => (stamp = s) }
}

const NONE: LogFilters = { task: '', actor: '', agent: '', workspace: '' }

test('the Logs tab reads the log only once selected, newest record first', async () => {
  const { asked } = await mountBoard()
  assert.equal(asked.length, 0, 'lazy: no board.log on the Tasks tab')
  await view?.select({ type: 'Tabs', label: 'Board views' }, 'logs')
  assert.deepEqual(asked, [NONE])
  assert.equal(view?.persisted.plugin.boardTab, 'logs')
  assert.ok(shows('7 records.'))
  const codes = view?.findAll({ type: 'Code' }).map((c) => c.text) ?? []
  assert.deepEqual(codes.slice(0, 3), ['start', 'workspace workspace create', 'ready'])
  assert.ok(shows('Created workspace DE-01'))
  assert.ok(shows('task:DE-01 workspace:DE-01'))
  for (const k of LOG_FILTER_KEYS) assert.ok(view?.find({ type: 'Select', label: k[0].toUpperCase() + k.slice(1) }), k)
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
  assert.deepEqual(view?.refusals, [])
})

test('each filter is sent to dispatch log, kept per board, and Clear filters drops them all', async () => {
  const { asked } = await mountBoard({ persisted: { boardTab: 'logs' } })
  await view?.select({ label: 'Actor' }, 'codex')
  assert.deepEqual(asked.at(-1), { ...NONE, actor: 'codex' })
  assert.ok(shows('2 of 7 records match.'))
  await view?.select({ label: 'Task' }, 'DE-01')
  assert.deepEqual(asked.at(-1), { ...NONE, actor: 'codex', task: 'DE-01' })
  await view?.select({ label: 'Workspace' }, 'DE-01')
  await view?.select({ label: 'Agent' }, 'codex')
  assert.deepEqual(asked.at(-1), { task: 'DE-01', actor: 'codex', agent: 'codex', workspace: 'DE-01' })
  assert.ok(shows('1 of 7 records match.'))
  assert.deepEqual(view?.persisted.plugin.logFilters, { [DIR]: { task: 'DE-01', actor: 'codex', agent: 'codex', workspace: 'DE-01' } })

  await view?.select({ label: 'Agent' }, '*')
  assert.deepEqual(asked.at(-1), { task: 'DE-01', actor: 'codex', agent: '', workspace: 'DE-01' })
  await view?.press({ text: 'Clear filters' })
  assert.deepEqual(asked.at(-1), NONE)
  assert.ok(shows('7 records.'))
  assert.ok(!view?.find({ text: 'Clear filters' }))
})

test('no match, an error and Try again', async () => {
  let fail = true
  const { asked } = await mountBoard({
    persisted: { boardTab: 'logs' },
    answer: (f) =>
      fail
        ? { ok: false, error: { code: 'json_unsupported', message: 'This dispatch cannot print its log as JSON ("log --json").', command: 'dispatch log --limit 200 --json' } }
        : dispatchLog(f)
  })
  assert.ok(shows('This dispatch cannot print its log as JSON'))
  assert.ok(shows('dispatch log --limit 200 --json'))
  fail = false
  await view?.press({ text: 'Try again' })
  assert.equal(asked.length, 2)
  assert.ok(shows('7 records.'))
  await view?.select({ label: 'Actor' }, 'claude')
  await view?.select({ label: 'Task' }, 'DE-02')
  await view?.select({ label: 'Workspace' }, 'DE-01')
  assert.ok(shows('No records match'))
  assert.ok(shows('No records match (7 in the log).'))
})

test('the log is read again when the board changes on disk, not when it does not', async () => {
  const { asked, setStamp } = await mountBoard({ persisted: { boardTab: 'logs' } })
  assert.equal(asked.length, 1)
  await view?.post('board.changed', { reason: 'disk', dir: DIR, stamp: 'stamp-1' })
  assert.equal(asked.length, 1, 'same stamp: nothing new')
  setStamp('stamp-2')
  await view?.post('board.changed', { reason: 'disk', dir: DIR, stamp: 'stamp-2' })
  assert.equal(asked.length, 2)
  await view?.press({ label: 'Refresh' })
  assert.equal(asked.length, 3, 'Refresh reads it too')
})

test('a busy board keeps the shown records and retries once', async () => {
  let busy = false
  const { asked, setStamp } = await mountBoard({
    persisted: { boardTab: 'logs' },
    answer: (f) => (busy ? { ok: false, error: { code: 'busy', message: 'The board is being updated; retry shortly.' } } : dispatchLog(f))
  })
  assert.ok(shows('7 records.'))
  busy = true
  setStamp('stamp-2')
  await view?.post('board.changed', { reason: 'disk', dir: DIR, stamp: 'stamp-2' })
  assert.equal(asked.length, 2)
  assert.ok(shows('7 records.'), 'the records stay')
  assert.ok(!shows('Board is busy'))
  busy = false
  const end = Date.now() + 3000
  while (asked.length < 3 && Date.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 50))
    await view?.settled()
  }
  assert.equal(asked.length, 3, 'one retry after the busy answer')
  assert.ok(shows('7 records.'))
})

test('Show log in the inspector opens the Logs tab filtered to that task; Show workspace log to its workspace', async () => {
  const { asked } = await mountBoard({ persisted: { logFilters: { [DIR]: { ...NONE, actor: 'user' } } } })
  await view?.press({ type: 'Link', text: 'Task inspector' })
  await view?.press({ text: 'Show log' })
  assert.equal(view?.valueOf({ type: 'Tabs', label: 'Board views' }), 'logs')
  assert.deepEqual(view?.persisted.plugin.screens, {}, 'back on the board')
  assert.deepEqual(asked.at(-1), { ...NONE, task: 'DE-02' }, 'only the task filter')
  assert.equal(view?.valueOf({ label: 'Task' }), 'DE-02')
  assert.ok(shows('1 of 7 records match.'))
  assert.ok(shows('Added task DE-02'))

  await view?.select({ type: 'Tabs', label: 'Board views' }, 'tasks')
  await view?.press({ type: 'Link', text: 'Task inspector' })
  await view?.press({ text: 'Show workspace log' })
  assert.deepEqual(asked.at(-1), { ...NONE, workspace: 'DE-02' })
  assert.equal(view?.valueOf({ type: 'Tabs', label: 'Board views' }), 'logs')
  assert.equal(view?.valueOf({ label: 'Workspace' }), 'DE-02', 'offered although no record names it yet')
  assert.ok(shows('No records match (7 in the log).'))
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
})

test('a task id in a record opens its inspector when the board has it', async () => {
  await mountBoard({ persisted: { boardTab: 'logs' } })
  assert.ok(view?.find({ type: 'Link', text: 'DE-01' }))
  assert.ok(!view?.find({ type: 'Link', text: 'DE-99' }))
})
