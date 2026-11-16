// Parsing Dispatch's task envelope into the board, over recorded output and malformed input.
import { assert, test } from 'orca/testing'
import { DESCRIPTION_LIMIT, parseGroup, parseIssue, parseTask } from './board.ts'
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
    workspace: null
  })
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
