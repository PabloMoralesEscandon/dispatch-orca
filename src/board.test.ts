// Parsing Dispatch's task envelope into the board, over recorded output and malformed input.
import { assert, test } from 'orca/testing'
import { DESCRIPTION_LIMIT, HISTORY_LIMIT, parseGroup, parseIssue, parseTask, parseTaskDetail } from './board.ts'
import { SHOW_RICH } from './fixtures-actions.ts'
import { LIST_MIXED, LIST_MIXED_OLD, recordedBoard, STATUS_DONE } from './fixtures.ts'

test('recorded output parses into groups, tasks and warnings', () => {
  const board = recordedBoard(LIST_MIXED, STATUS_DONE, '/b')
  assert.deepEqual(board.groups[0], { id: 'DE', name: 'Development', prefix: 'DE', description: 'Core work' })
  assert.equal(board.tasks.length, 6)
  assert.deepEqual(board.tasks[4], {
    id: 'DO-01',
    title: 'Write the ADR',
    description: '',
    group: 'DO',
    state: 'doing',
    requiresReview: true,
    commits: 0,
    assignedTo: 'claude',
    startedBy: 'claude',
    completedBy: null,
    blockedBy: [],
    issue: { repo: 'acme/widgets', number: 12, url: 'https://github.com/acme/widgets/issues/12' },
    workspace: null,
    dependsOn: [],
    dependents: []
  })
  assert.deepEqual([board.tasks[0].dependents, board.tasks[1].dependsOn], [['DE-02'], ['DE-01']])
  assert.equal(board.warnings[0].taskId, 'RE-01')
  assert.equal(board.repoPath, '/work/board/repo')
})

test('issue is null when missing (older Dispatch), null, or malformed', () => {
  assert.deepEqual(recordedBoard(LIST_MIXED_OLD, STATUS_DONE).tasks.map((t) => t.issue), [null, null, null, null, null, null])
  for (const bad of [undefined, null, 'acme/widgets#12', { repo: 'a/b' }, { repo: 'a/b', number: 0 }, { repo: 'a/b', number: 1.5 }, []])
    assert.equal(parseIssue(bad), null, JSON.stringify(bad))
  assert.deepEqual(parseIssue({ repo: 'a/b', number: 3, url: 'javascript:alert(1)' }), {
    repo: 'a/b',
    number: 3,
    url: 'https://github.com/a/b/issues/3'
  }, 'only an https url is kept')
})

test('a task with odd fields still shows; one without an id is dropped', () => {
  assert.equal(parseTask({ title: 'no id' }), null)
  assert.equal(parseTask('DE-01'), null)
  const t = parseTask({ id: 'X-1', state: 42, stored_state: 'ready', commits: 'abc', assigned_to: '', requires_review: 'yes', blocked_by: ['A', 3] })
  assert.deepEqual(
    t && [t.state, t.commits, t.assignedTo, t.requiresReview, t.blockedBy, t.group, t.title],
    ['ready', 0, null, false, ['A'], '', '']
  )
  const long = parseTask({ id: 'X-2', description: 'x'.repeat(DESCRIPTION_LIMIT + 50) })
  assert.equal(long?.description.length, DESCRIPTION_LIMIT + 1)
  assert.deepEqual(parseGroup({ id: 'QA' }), { id: 'QA', name: 'QA', prefix: 'QA', description: '' })
  assert.equal(parseGroup({ name: 'no id' }), null)
})

test('dispatch show output parses into the inspector\'s task, whole', () => {
  const t = parseTaskDetail(SHOW_RICH.tasks[0])
  assert.ok(t)
  if (!t) return
  assert.equal(t.id, 'DE-02')
  assert.match(t.description, /^Show the task's description, dependencies and dependents/)
  assert.deepEqual([t.state, t.storedState, t.assignedTo, t.startedBy, t.requiresReview], ['doing', 'doing', 'claude', 'claude', true])
  assert.deepEqual([t.dependsOn, t.blockedBy, t.dependents], [['DE-01'], [], ['DO-01']])
  assert.deepEqual(t.commitRefs, ['3f2c9a1', '9b07e4d'])
  assert.equal(t.commits, 2)
  assert.deepEqual(t.issue, { repo: 'PabloMoralesEscandon/dispatch-orca', number: 5, url: 'https://github.com/PabloMoralesEscandon/dispatch-orca/issues/5' })
  assert.deepEqual(t.workspace, { id: 'DE-02', actor: 'claude', path: '/work/board/repo-agent-claude-DE-02', branch: 'agent/claude/DE-02', state: 'active' })
  assert.equal(t.startedAt, 1794837196 * 1000, 'seconds become milliseconds')
  assert.equal(t.completedAt, null)
  assert.deepEqual(t.history.map((h) => h.action), ['created', 'issue_link', 'ready', 'commit', 'commit', 'assigned', 'started'])
  assert.deepEqual(t.history[1], { actor: 'user', action: 'issue_link', note: 'PabloMoralesEscandon/dispatch-orca#5', at: 1794837191000 })
  assert.equal(t.historyTotal, 7)
})

test('a long history keeps the latest entries and says how many there were', () => {
  const history = Array.from({ length: HISTORY_LIMIT + 5 }, (_, i) => ({ actor: 'user', action: `a${i}`, note: '', timestamp: i + 1 }))
  const t = parseTaskDetail({ id: 'X-1', history: [...history, { note: 'no action' }], description: 'd'.repeat(DESCRIPTION_LIMIT + 10) })
  assert.equal(t?.history.length, HISTORY_LIMIT)
  assert.equal(t?.history[0].action, 'a5')
  assert.equal(t?.historyTotal, HISTORY_LIMIT + 5, 'an entry without an action is dropped')
  assert.equal(t?.description.length, DESCRIPTION_LIMIT + 10, 'the inspector keeps the description whole')
  assert.equal(parseTaskDetail({ title: 'no id' }), null)
})
