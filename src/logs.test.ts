// The Logs tab's rules (LG-01): filter values, the `dispatch log` arguments they become, reading
// recorded records (src/fixtures-log.ts), and the choices each filter offers.
import { assert, test } from 'orca/testing'
import { LIST_RICH, STATUS_RICH } from './fixtures-actions.ts'
import { LOG_RUNS } from './fixtures-log.ts'
import { recordedBoard } from './fixtures.ts'
import { emptyChoices, logArgs, logChoices, logSummary, mergeChoices, NO_LOG_FILTERS, normalizeLogFilters, parseLogRecord, targetsText, validLogValue } from './logs.ts'
import type { LogRecord } from './protocol.ts'

const records = (name: string) =>
  ((JSON.parse(LOG_RUNS[name].stdout) as { records: unknown[] }).records.map(parseLogRecord).filter((r) => r !== null) as LogRecord[])

test('logArgs sends only the filters set, in a fixed order, with the limit', () => {
  assert.deepEqual(logArgs(NO_LOG_FILTERS), ['log', '--limit', '200'])
  assert.deepEqual(logArgs({ task: 'DE-01', actor: '', agent: 'codex', workspace: 'DE-01' }, 50), [
    'log', '--task', 'DE-01', '--agent', 'codex', '--workspace', 'DE-01', '--limit', '50'
  ])
})

test('normalizeLogFilters drops values Dispatch would refuse or read as an option', () => {
  assert.equal(validLogValue('DE-01'), true)
  for (const bad of ['', '*', ' DE-01', 'DE-01 ', '--json', 'a\nb', 'x'.repeat(201), 12, null]) assert.equal(validLogValue(bad), false, JSON.stringify(bad))
  assert.deepEqual(normalizeLogFilters({ task: 'DE-01', actor: '--force', agent: 3, extra: 'x' }), { ...NO_LOG_FILTERS, task: 'DE-01' })
  assert.deepEqual(normalizeLogFilters(undefined), NO_LOG_FILTERS)
  assert.deepEqual(normalizeLogFilters('task'), NO_LOG_FILTERS)
})

test('parseLogRecord reads recorded records and refuses ones without the drawn fields', () => {
  const all = records('all')
  assert.equal(all.length, 7)
  const ws = all.find((r) => r.action === 'workspace_create')
  assert.deepEqual(ws, {
    line: 6,
    timestamp: ws?.timestamp,
    at: Date.parse(ws?.timestamp ?? ''),
    actor: 'codex',
    command: 'workspace',
    action: 'workspace_create',
    targets: { task: 'DE-01', workspace: 'DE-01' },
    outcome: 'success',
    message: 'Created workspace DE-01'
  })
  assert.equal(targetsText(ws!), 'task:DE-01 workspace:DE-01')
  assert.equal(targetsText(all[0]), '', 'repo_path is left out')
  assert.equal(parseLogRecord({ line: 1, timestamp: 'x', actor: 'a', command: 'c' }), null)
  assert.equal(parseLogRecord({ line: '1', timestamp: 'x', actor: 'a', command: 'c', action: 'd' }), null)
  assert.equal(parseLogRecord([]), null)
  const odd = parseLogRecord({ line: 2, timestamp: 'not a time', actor: 'a', command: 'c', action: 'd', targets: { task: 'T', n: 3 }, outcome: 5 })
  assert.deepEqual(odd && { at: odd.at, targets: odd.targets, outcome: odd.outcome, message: odd.message }, { at: null, targets: { task: 'T' }, outcome: null, message: null })
})

test('choices merge what the log showed with the board, and keep the chosen value', () => {
  const seen = mergeChoices(emptyChoices(), records('all'))
  assert.deepEqual(seen.task, ['DE-01', 'DE-02'])
  assert.deepEqual(seen.actor, ['claude', 'codex', 'user'])
  assert.deepEqual(seen.agent, ['claude', 'codex', 'user'])
  assert.deepEqual(seen.workspace, ['DE-01'])
  const board = recordedBoard(LIST_RICH, STATUS_RICH, '/work/board', 's')
  const choices = logChoices(board, seen, { ...NO_LOG_FILTERS, workspace: 'GONE-09' })
  for (const t of board.tasks) assert.ok(choices.task.includes(t.id), t.id)
  assert.ok(choices.workspace.includes('GONE-09'))
  assert.ok(choices.workspace.includes('DE-01'))
  assert.equal(new Set(choices.task).size, choices.task.length, 'no repeats')
})

test('logSummary says what was cut and what matched', () => {
  assert.equal(logSummary(0, 0, 0, false), 'The log is empty.')
  assert.equal(logSummary(0, 0, 7, true), 'No records match (7 in the log).')
  assert.equal(logSummary(7, 7, 7, false), '7 records.')
  assert.equal(logSummary(4, 4, 7, true), '4 of 7 records match.')
  assert.equal(logSummary(200, 512, 600, true), 'Showing the newest 200 of 512 matching records.')
  assert.equal(logSummary(200, 512, 512, false), 'Showing the newest 200 of 512 records.')
})
