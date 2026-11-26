// DO-06 in the panel: the issue badge, opening the issue (shell.openExternal), and linking and
// unlinking from the inspector and the New task form. The worker is stubbed (`requests`); boards,
// tasks and `board.act` answers come from recorded dispatch output (src/fixtures-issues.ts).
import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import * as panel from './panel'
import { parseActionResult } from './actions.ts'
import { parseTaskDetail } from './board.ts'
import { recordedBoard } from './fixtures.ts'
import { LIST_ISSUE, RECORDED_ISSUES, SHOW_ISSUE, STATUS_ISSUE } from './fixtures-issues.ts'
import { setNoticeTimeout } from './inspector.tsx'
import type { ActionAnswer, ActionError, BoardData, BoardView, TaskAction, TaskDetail } from './protocol.ts'

let view: TestPanel | undefined
afterEach(async () => {
  await view?.unmount()
  setNoticeTimeout()
})

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function until(check: () => boolean, ms = 1500): Promise<boolean> {
  const end = Date.now() + ms
  while (Date.now() < end && !check()) {
    await wait(20)
    await view?.settled()
  }
  return check()
}

const DIR = '/Users/me/boards/dispatch'
const REPO = { id: 'd-id', name: 'dispatch-orca', path: '/Users/me/orca/dispatch-orca', slug: 'PabloMoralesEscandon/dispatch-orca' }
const BOARD = recordedBoard(LIST_ISSUE, STATUS_ISSUE, DIR, 'stamp-1')
const bound = (board: BoardData): BoardView => ({ state: 'bound', repo: REPO, board, source: 'setting', mismatch: null, problems: [] })
/** DE-02 as `dispatch show` printed it: linked to #6 of the board's own repo. */
const LINKED = parseTaskDetail(SHOW_ISSUE.tasks[0]) as TaskDetail
/** DE-01 with its link cleared, as `--clear-issue` leaves it. */
const UNLINKED = { ...(parseTaskDetail(LIST_ISSUE.tasks[0]) as TaskDetail), issue: null }
const URL6 = 'https://github.com/PabloMoralesEscandon/dispatch-orca/issues/6'

const showsPart = (part: string) => JSON.stringify(view?.tree()).includes(part)

function success(name: string): ActionAnswer {
  const run = RECORDED_ISSUES[name]
  const doc = JSON.parse(run.stdout) as { result: unknown; tasks: unknown[] }
  return { ok: true, result: parseActionResult(doc.result, `dispatch ${run.argv.join(' ')}`, doc.tasks)!, board: { ...BOARD, stamp: 'stamp-2' } }
}

function refusal(name: string): ActionAnswer {
  const run = RECORDED_ISSUES[name]
  const e = (JSON.parse(run.stderr) as { error: { code: string; message: string; task_id: string | null } }).error
  return { ok: false, error: { code: e.code, message: e.message, command: `dispatch ${run.argv.join(' ')}`, taskId: e.task_id } }
}

async function open(task: TaskDetail | null, act: (a: TaskAction) => ActionAnswer = () => success('task_edit_link')) {
  const acts: TaskAction[] = []
  const host = mockHost({
    requests: {
      'board.current': () => bound(BOARD),
      // With no task open at first, a task opened later (say, a new one) shows as DE-02 does.
      'task.show': () => ({ ok: true, task: task ?? LINKED, stamp: 'stamp-1' }),
      'board.act': ({ action }) => {
        acts.push(action)
        return act(action)
      }
    }
  })
  view = await mount(panel, { host, ...(task ? { persisted: { plugin: { screens: { [DIR]: { kind: 'task', id: task.id } } } } } : {}) })
  await view.emit('workspace.changed', { context: { displayName: 'main', branch: 'main', terminals: [] } })
  return { acts, host }
}

test('a linked task shows its issue badge, and Open issue opens the URL with shell.openExternal', async () => {
  const { host } = await open(LINKED)
  host.respond('shell.openExternal', { opened: true })
  assert.ok(view?.find({ type: 'Badge', text: '#6' }), 'short for the board\'s own repo')
  assert.ok(showsPart('PabloMoralesEscandon/dispatch-orca#6'), 'with the full reference next to it')
  await view?.press({ text: 'Open issue' })
  assert.deepEqual(host.callsOf('shell.openExternal'), [{ url: URL6 }])
  assert.deepEqual(view?.refusals, [], 'opened from a press, as Orca requires')
  assert.equal(view?.find({ label: 'Replace the linked issue' })?.props.placeholder, 'Replace with #12, 12, owner/repo#12 or an issue URL')
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
})

test('when Orca cannot ask before opening, the inspector says so; a cancel says nothing', async () => {
  const { host } = await open(LINKED)
  host.respond('shell.openExternal', { opened: false, reason: 'cancelled' })
  await view?.press({ text: 'Open issue' })
  assert.equal(showsPart('Could not open the issue'), false)
  host.respond('shell.openExternal', { opened: false, reason: 'consent-unavailable' })
  await view?.press({ text: 'Open issue' })
  assert.ok(showsPart('Could not open the issue'))
  assert.ok(showsPart('its window was hidden'))
})

/** The row's Open button for issue `label` (its tooltip names the issue). */
function rowOpen(label: string) {
  return view?.findAll({ type: 'Button', text: 'Open' }).find((b) => String(b.props.tooltip).startsWith(`Open issue ${label}:`))
}

test('an issue that cannot be opened from a board row shows at the top of the board until Dismiss (#24)', async () => {
  const { host } = await open(null)
  host.respond('shell.openExternal', { opened: false, reason: 'consent-unavailable' })
  await view?.press(rowOpen('#6')!)
  assert.deepEqual(host.callsOf('shell.openExternal'), [{ url: URL6 }])
  assert.ok(showsPart('Could not open the issue'))
  assert.ok(showsPart('its window was hidden'))
  await view?.press({ text: 'Dismiss' })
  assert.equal(showsPart('Could not open the issue'), false)
  assert.equal(showsPart('its window was hidden'), false)
})

test('Unlink runs --clear-issue quietly', async () => {
  const { acts } = await open(LINKED, () => success('task_edit_unlink'))
  assert.equal(view?.find({ type: 'Button', text: 'Unlink' })?.props.tooltip, 'dispatch task edit DE-02 --clear-issue --actor user --json')
  await view?.press({ text: 'Unlink' })
  assert.deepEqual(acts, [{ kind: 'unlink-issue', id: 'DE-02' }])
  assert.equal(view?.find({ type: 'Callout' }), null)
  assert.equal(showsPart('Unlinked the issue'), false)
})

test('a task without an issue links one as typed and leaves no success message', async () => {
  const { acts } = await open(UNLINKED)
  assert.ok(showsPart('No linked issue.'))
  assert.equal(view?.find({ type: 'Button', text: 'Link' })?.props.disabled, true, 'nothing typed yet')
  await view?.type({ label: 'Link a GitHub issue' }, '12')
  assert.equal(view?.find({ type: 'Button', text: 'Link' })?.props.tooltip, 'dispatch task edit DE-01 --issue 12 --actor user --json')
  await view?.press({ text: 'Link' })
  assert.deepEqual(acts, [{ kind: 'link-issue', id: 'DE-01', issue: '12' }])
  assert.equal(view?.find({ type: 'Callout' }), null)
  assert.equal(showsPart('Linked DE-01'), false)
  assert.deepEqual(view?.persisted.plugin.formDrafts, {}, 'the typed reference is cleared once linked')
})

test('linking an issue that is already linked briefly reports Nothing changed', async () => {
  setNoticeTimeout(150)
  await open(LINKED, () => success('task_edit_link_same'))
  await view?.type({ label: 'Replace the linked issue' }, 'PabloMoralesEscandon/dispatch-orca#12')
  await view?.press({ text: 'Replace' })
  assert.ok(showsPart('DE-01 already links PabloMoralesEscandon/dispatch-orca#12. Nothing changed.'))
  assert.equal(view?.find({ type: 'Callout' }), null)
  assert.ok(await until(() => !showsPart('Nothing changed.')))
})

test('Enter in the issue field links too', async () => {
  const { acts } = await open(UNLINKED)
  await view?.type({ label: 'Link a GitHub issue' }, 'https://github.com/acme/widgets/issues/7', { submit: true })
  assert.deepEqual(acts, [{ kind: 'link-issue', id: 'DE-01', issue: 'https://github.com/acme/widgets/issues/7' }])
})

test('Dispatch\'s invalid_issue shows under the field, which is marked, and stays with the draft until edited', async () => {
  await open(UNLINKED, () => refusal('task_edit_bad_issue'))
  await view?.type({ label: 'Link a GitHub issue' }, 'https://github.com/acme/widgets/pull/7')
  await view?.press({ text: 'Link' })
  assert.ok(showsPart('Not a GitHub issue'))
  assert.ok(showsPart("Invalid issue reference 'https://github.com/acme/widgets/pull/7'"))
  assert.equal(view?.find({ label: 'Link a GitHub issue' })?.props.invalid, true)
  const drafts = view?.persisted.plugin.formDrafts as Record<string, { values: Record<string, string>; error?: ActionError }>
  assert.equal(drafts[`${DIR}\nissue:DE-01`].error?.code, 'invalid_issue')
  await view?.type({ label: 'Link a GitHub issue' }, 'https://github.com/acme/widgets/issues/7', { replace: true })
  assert.equal(showsPart('Not a GitHub issue'), false, 'editing clears the error')
  assert.equal(view?.find({ label: 'Link a GitHub issue' })?.props.invalid, false)
})

test('issue_unresolvable is shown inline too', async () => {
  await open(UNLINKED, () => refusal('task_edit_unresolvable'))
  await view?.type({ label: 'Link a GitHub issue' }, '#5')
  await view?.press({ text: 'Link' })
  assert.ok(showsPart('Which repo is that issue in?'))
  assert.ok(showsPart('use owner/repo#5'))
  assert.equal(view?.find({ label: 'Link a GitHub issue' })?.props.invalid, true)
})

test('New task sends the issue typed, and its refusal marks the issue field', async () => {
  const { acts } = await open(null, (a) => (a.kind === 'create' && a.issue === 'issue six' ? refusal('task_add_bad_issue') : success('task_add_issue')))
  await view?.press({ text: 'New task' })
  await view?.type({ label: 'Title' }, 'Nowhere to link')
  await view?.type({ label: 'GitHub issue (optional)' }, 'issue six')
  await view?.press({ text: 'Create task' })
  assert.equal(view?.find({ label: 'GitHub issue (optional)' })?.props.invalid, true)
  assert.equal(view?.find({ label: 'Title' })?.props.invalid, false)
  assert.ok(showsPart('Not a GitHub issue'))
  await view?.type({ label: 'Title' }, 'Link issues from the panel', { replace: true })
  await view?.type({ label: 'GitHub issue (optional)' }, '#6', { replace: true })
  await view?.press({ text: 'Create task' })
  assert.deepEqual(acts[1], { kind: 'create', group: 'DE', title: 'Link issues from the panel', description: '', issue: '#6', noReview: false })
  assert.deepEqual(view?.persisted.plugin.screens, { [DIR]: { kind: 'task', id: 'DE-02' } })
  assert.equal(view?.find({ type: 'Callout' }), null)
  assert.equal(showsPart('Created DE-02'), false)
})

test('New task from an issue is not offered: it needs Dispatch#5', async () => {
  await open(null)
  await view?.press({ text: 'New task' })
  assert.equal(showsPart('from issue'), false)
  assert.equal(showsPart('from-issue'), false)
})

test('each board row with an issue has its badge and a button that opens it', async () => {
  const { host } = await open(null)
  host.respond('shell.openExternal', { opened: true })
  assert.ok(view?.find({ type: 'Badge', text: '#4' }))
  assert.ok(view?.find({ type: 'Badge', text: '#6' }))
  const open6 = rowOpen('#6')
  assert.ok(open6, 'a Button, which Orca grants as a gesture (#24)')
  assert.deepEqual(
    view?.findAll({ type: 'IconButton' }).filter((b) => /^Open issue/.test(String(b.props.label))),
    [],
    'no row opens its issue from an IconButton'
  )
  await view?.press(open6!)
  assert.deepEqual(host.callsOf('shell.openExternal'), [{ url: URL6 }])
  assert.deepEqual(view?.refusals, [])
})
