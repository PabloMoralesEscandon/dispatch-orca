// DO-06: issue links as Dispatch commands and results (pure), against output recorded from the
// issue-link build (src/fixtures-issues.ts).
import { assert, test } from 'orca/testing'
import { actionArgs, actionErrorTitle, describeResult, issueRef, parseActionResult } from './actions.ts'
import { parseTask } from './board.ts'
import { issueLabel } from './filters.ts'
import { LIST_ISSUE, RECORDED_ISSUES } from './fixtures-issues.ts'
import type { ActionResult, TaskAction } from './protocol.ts'

/** The recorded run `name` as the worker parses it: its result, with the task's issue from the envelope. */
function recorded(name: string): ActionResult {
  const run = RECORDED_ISSUES[name]
  const doc = JSON.parse(run.stdout) as { result: unknown; tasks: unknown[] }
  const r = parseActionResult(doc.result, `dispatch ${run.argv.join(' ')}`, doc.tasks)
  assert.ok(r, name)
  return r as ActionResult
}

const argv = (action: TaskAction) => {
  const built = actionArgs(action)
  assert.ok(built.ok, JSON.stringify(built))
  return built.ok ? built.args : []
}

test('link passes the reference through as typed (trimmed), in every form Dispatch accepts', () => {
  for (const ref of ['#12', '12', 'acme/widgets#7', 'https://github.com/acme/widgets/issues/7'])
    assert.deepEqual(argv({ kind: 'link-issue', id: 'DE-01', issue: ` ${ref} ` }), ['task', 'edit', 'DE-01', '--issue', ref, '--actor', 'user'])
  // What Dispatch refuses is still sent: its invalid_issue is the answer the panel shows.
  assert.deepEqual(argv({ kind: 'link-issue', id: 'DE-01', issue: 'issue six' }), ['task', 'edit', 'DE-01', '--issue', 'issue six', '--actor', 'user'])
})

test('unlink is task edit --clear-issue; link needs a reference and a valid id', () => {
  assert.deepEqual(argv({ kind: 'unlink-issue', id: 'DE-01' }), ['task', 'edit', 'DE-01', '--clear-issue', '--actor', 'user'])
  assert.equal(actionArgs({ kind: 'link-issue', id: 'DE-01', issue: '   ' }).ok, false)
  assert.equal(actionArgs({ kind: 'link-issue', id: '--title', issue: '#1' }).ok, false)
  assert.equal(actionArgs({ kind: 'unlink-issue', id: '-x' }).ok, false)
  assert.equal(actionArgs({ kind: 'link-issue', id: 'DE-01', issue: '--json' }).ok, false, 'Dispatch would drop it as its own flag')
})

test('create adds --issue only when one was typed', () => {
  assert.deepEqual(argv({ kind: 'create', group: 'DE', title: 'Link issues from the panel', issue: '#6' }), [
    'task', 'add', 'DE', 'Link issues from the panel', '--issue', '#6', '--actor', 'user'
  ])
  assert.deepEqual(argv({ kind: 'create', group: 'DE', title: 'Parse', issue: '  ' }), ['task', 'add', 'DE', 'Parse', '--actor', 'user'])
  // The recorded run was this exact argv (plus --json).
  assert.deepEqual([...argv({ kind: 'create', group: 'DE', title: 'Link issues from the panel', issue: '#6' }), '--json'], RECORDED_ISSUES.task_add_issue.argv)
})

test('the argv built for each recorded link and unlink is the one that was recorded', () => {
  const cases: [string, TaskAction][] = [
    ['task_edit_link', { kind: 'link-issue', id: 'DE-01', issue: '12' }],
    ['task_edit_link_same', { kind: 'link-issue', id: 'DE-01', issue: 'PabloMoralesEscandon/dispatch-orca#12' }],
    ['task_edit_relink', { kind: 'link-issue', id: 'DE-01', issue: 'https://github.com/acme/widgets/issues/7' }],
    ['task_edit_bad_issue', { kind: 'link-issue', id: 'DE-01', issue: 'https://github.com/acme/widgets/pull/7' }],
    ['task_edit_unlink', { kind: 'unlink-issue', id: 'DE-01' }],
    ['task_edit_unresolvable', { kind: 'link-issue', id: 'DE-01', issue: '#5' }]
  ]
  for (const [name, action] of cases) assert.deepEqual([...argv(action), '--json'], RECORDED_ISSUES[name].argv, name)
})

test('a result carries the issue its task links after the change', () => {
  assert.deepEqual(recorded('task_edit_link').issue, {
    repo: 'PabloMoralesEscandon/dispatch-orca',
    number: 12,
    url: 'https://github.com/PabloMoralesEscandon/dispatch-orca/issues/12'
  })
  assert.equal(recorded('task_edit_relink').issue?.repo, 'acme/widgets')
  assert.equal(recorded('task_edit_unlink').issue, null)
  assert.equal(recorded('task_add_issue').issue?.number, 6)
  assert.equal(parseActionResult({ action: 'task_edit', task: 'DE-01' }, 'x')?.issue, null, 'no tasks printed: no issue')
})

test('link and unlink results read as what happened, no-ops included', () => {
  const link = (issue: string): TaskAction => ({ kind: 'link-issue', id: 'DE-01', issue })
  assert.equal(describeResult(recorded('task_edit_link'), link('12')), 'Linked DE-01 to PabloMoralesEscandon/dispatch-orca#12.')
  assert.equal(describeResult(recorded('task_edit_relink'), link('https://github.com/acme/widgets/issues/7')), 'Linked DE-01 to acme/widgets#7.')
  assert.equal(
    describeResult(recorded('task_edit_link_same'), link('PabloMoralesEscandon/dispatch-orca#12')),
    'DE-01 already links PabloMoralesEscandon/dispatch-orca#12. Nothing changed.'
  )
  assert.equal(describeResult(recorded('task_edit_unlink'), { kind: 'unlink-issue', id: 'DE-01' }), 'Unlinked the issue from DE-01.')
  assert.equal(describeResult(recorded('task_edit_unlink_none'), { kind: 'unlink-issue', id: 'DE-01' }), 'DE-01 has no linked issue. Nothing changed.')
  assert.equal(describeResult(recorded('task_add_issue')), 'Created DE-02 (proposed), linked to PabloMoralesEscandon/dispatch-orca#6.')
  assert.equal(describeResult(recorded('task_edit_link')), 'Saved DE-01.', 'without the request, a task edit is a save')
})

test('Dispatch\'s issue errors get their own titles', () => {
  for (const name of ['task_add_bad_issue', 'task_edit_bad_issue', 'task_edit_unresolvable']) {
    const code = (JSON.parse(RECORDED_ISSUES[name].stderr) as { error: { code: string } }).error.code
    assert.notEqual(actionErrorTitle(code), 'Dispatch refused', `${name}: ${code}`)
  }
  assert.equal(actionErrorTitle('invalid_issue'), 'Not a GitHub issue')
  assert.equal(actionErrorTitle('issue_unresolvable'), 'Which repo is that issue in?')
  assert.equal(actionErrorTitle('issue_unsupported'), 'This dispatch cannot link issues')
})

test('the badge is #N for the board\'s own repo (any case) and owner/repo#N for another', () => {
  const [de01, de02] = LIST_ISSUE.tasks.map((t) => parseTask(t)!)
  assert.equal(issueLabel(de01, 'pablomoralesescandon/dispatch-orca'), '#4')
  assert.equal(issueLabel(de02, 'acme/widgets'), 'PabloMoralesEscandon/dispatch-orca#6')
  assert.equal(issueLabel(de02, null), 'PabloMoralesEscandon/dispatch-orca#6')
  assert.equal(issueRef(de02.issue!), 'PabloMoralesEscandon/dispatch-orca#6')
})
