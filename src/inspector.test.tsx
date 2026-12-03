// The inspector and the panel's actions, with the worker stubbed (`requests`). The board and the
// task come from recorded dispatch output (src/fixtures-actions.ts); `board.act` answers are built
// from recorded results, so what the panel shows is what Dispatch actually says.
import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import * as panel from './panel'
import { parseActionResult } from './actions.ts'
import { parseTaskDetail } from './board.ts'
import { LIST_RICH, RECORDED, SHOW_RICH, STATUS_RICH } from './fixtures-actions.ts'
import { recordedBoard } from './fixtures.ts'
import { setNoticeTimeout } from './inspector.tsx'
import type { ActionAnswer, ActionError, BoardData, BoardView, TaskAction, TaskDetailAnswer } from './protocol.ts'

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
const RICH = recordedBoard(LIST_RICH, STATUS_RICH, DIR, 'stamp-1')
const bound = (board: BoardData): BoardView => ({ state: 'bound', repo: REPO, board, source: 'setting', mismatch: null, problems: [] })
const DETAIL = parseTaskDetail(SHOW_RICH.tasks[0])!

const shows = (text: string) => JSON.stringify(view?.tree()).includes(JSON.stringify(text))
const showsPart = (part: string) => JSON.stringify(view?.tree()).includes(part)

/** A `board.act` success from a recorded run, with a board stamped `stamp`. */
const success = (name: string, stamp = 'stamp-2'): ActionAnswer => ({
  ok: true,
  result: parseActionResult((JSON.parse(RECORDED[name].stdout) as { result: unknown }).result, `dispatch ${RECORDED[name].argv.join(' ')}`)!,
  board: { ...RICH, stamp }
})

/** A `board.act` refusal from a recorded error document. */
const refusal = (name: string): ActionAnswer => {
  const doc = JSON.parse(RECORDED[name].stderr) as { error: { code: string; message: string; task_id: string | null } }
  return { ok: false, error: { code: doc.error.code, message: doc.error.message, command: `dispatch ${RECORDED[name].argv.join(' ')}`, taskId: doc.error.task_id } }
}

type Calls = { acts: TaskAction[]; shows: string[]; reads: number }

async function open(answers: { act?: (a: TaskAction) => ActionAnswer; show?: (id: string) => TaskDetailAnswer } = {}, persisted?: Record<string, unknown>) {
  const calls: Calls = { acts: [], shows: [], reads: 0 }
  const host = mockHost({
    requests: {
      'board.current': () => {
        calls.reads++
        return bound(RICH)
      },
      'task.show': ({ id }) => {
        calls.shows.push(id)
        if (answers.show) return answers.show(id)
        // DE-02 as `dispatch show` printed it; the others as `list all` did (the same task object).
        const task = id === 'DE-02' ? DETAIL : parseTaskDetail(LIST_RICH.tasks.find((t) => t.id === id))
        return task ? { ok: true, task, stamp: 'stamp-1' } : { ok: false, error: { code: 'task_not_found', message: `No task with id ${id}` } }
      },
      'board.act': ({ action }) => {
        calls.acts.push(action)
        return answers.act ? answers.act(action) : success('start')
      }
    }
  })
  view = await mount(panel, { host, ...(persisted ? { persisted: { plugin: persisted } } : {}) })
  await view.emit('workspace.changed', { context: { displayName: 'main', branch: 'main', terminals: [] } })
  return calls
}

async function inspect(answers?: Parameters<typeof open>[0]) {
  const calls = await open(answers)
  await view?.press({ text: 'Task inspector' })
  return calls
}

test('a task title opens the inspector with everything Dispatch knows about it', async () => {
  const calls = await inspect()
  assert.deepEqual(calls.shows, ['DE-02'])
  assert.ok(view?.find({ type: 'Heading', text: 'DE-02 Task inspector' }))
  assert.ok(showsPart("Show the task's description, dependencies and dependents"), 'the whole description')
  assert.ok(shows('Depends on (1)'))
  assert.ok(shows('Dependents (1)'))
  assert.ok(view?.find({ type: 'Link', text: 'DE-01' }), 'the dependency, linked')
  assert.ok(view?.find({ type: 'Link', text: 'DO-01' }), 'the dependent, linked')
  assert.ok(shows('Commits (2)'))
  assert.ok(shows('3f2c9a1') && shows('9b07e4d'))
  assert.ok(shows('agent/claude/DE-02'), 'the workspace branch')
  assert.ok(shows('/work/board/repo-agent-claude-DE-02'), 'the workspace path')
  assert.ok(shows('History (7)'))
  assert.ok(shows('claude started'))
  assert.ok(shows('user issue link: PabloMoralesEscandon/dispatch-orca#5'))
  assert.ok(view?.find({ type: 'Badge', text: '#5' }), 'the linked issue, short for the board\'s own repo')
  assert.equal(view?.find({ type: 'Button', text: 'Open issue' })?.props.tooltip, 'https://github.com/PabloMoralesEscandon/dispatch-orca/issues/5')
  assert.deepEqual(view?.persisted.plugin.screens, { [DIR]: { kind: 'task', id: 'DE-02' } })
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])

  await view?.press({ text: '← Back to board' })
  assert.ok(view?.find({ type: 'Link', text: 'Task inspector' }), 'the board again')
  assert.deepEqual(view?.persisted.plugin.screens, {})
})

test('the inspector reopens on the task last looked at', async () => {
  const calls = await open({}, { screens: { [DIR]: { kind: 'task', id: 'DE-02' } } })
  assert.deepEqual(calls.shows, ['DE-02'])
  assert.ok(shows('Commits (2)'))
})

test('a doing task offers Finish and Unassign; routine Finish runs as user and leaves no message', async () => {
  const calls = await inspect({ act: () => success('finish') })
  assert.ok(view?.find({ type: 'Button', text: 'Finish' }))
  assert.ok(view?.find({ type: 'Button', text: 'Unassign' }))
  assert.equal(view?.find({ type: 'Button', text: 'Start' }), null)
  assert.equal(view?.find({ type: 'Button', text: 'Finish' })?.props.tooltip, 'dispatch finish DE-02 --actor user --json')
  await view?.press({ text: 'Finish' })
  assert.deepEqual(calls.acts, [{ kind: 'finish', id: 'DE-02' }])
  assert.equal(view?.find({ type: 'Callout' }), null, 'no success callout for a routine action')
  assert.equal(showsPart('Finished DE-01'), false)
  assert.equal(view?.find({ type: 'Button', text: 'Dismiss' }), null)
  assert.deepEqual(calls.shows, ['DE-02', 'DE-02'], 'the newer board re-reads the task')
  assert.equal(calls.reads, 1, 'the answer carries the board: no extra read')
})

test('a Now ready result shows a short message (not a Callout) that clears after its timeout', async () => {
  setNoticeTimeout(150)
  const inReview = { ...DETAIL, state: 'review', storedState: 'review', assignedTo: null }
  const calls = await open(
    { act: () => success('review'), show: () => ({ ok: true, task: inReview, stamp: 'stamp-1' }) },
    { screens: { [DIR]: { kind: 'task', id: 'DE-02' } } }
  )
  await view?.press({ text: 'Accept review' })
  assert.deepEqual(calls.acts, [{ kind: 'review', id: 'DE-02' }])
  assert.ok(shows('Now ready: DE-02.'))
  assert.equal(view?.find({ type: 'Callout' }), null, 'not drawn as a Callout')
  assert.equal(view?.find({ type: 'Button', text: 'Dismiss' }), null)
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
  assert.ok(await until(() => !shows('Now ready: DE-02.')), 'clears itself after its timeout')
})

test('a newer notice at the same scope replaces the first and resets its timeout', async () => {
  setNoticeTimeout(160)
  let step = 0
  await inspect({
    act: () => (++step === 1 ? success('review') : success('dep_add_again'))
  })
  await view?.press({ text: 'Finish' })
  assert.ok(shows('Now ready: DE-02.'))
  await wait(80)
  await view?.press({ text: 'Unassign' })
  assert.equal(shows('Now ready: DE-02.'), false)
  assert.ok(shows('Nothing changed.'))
  // Past the first notice's original 160ms deadline, the replacement notice must still be visible.
  await wait(100)
  await view?.settled()
  assert.ok(shows('Nothing changed.'), 'first timer was cancelled and did not clear the newer notice')
  assert.ok(await until(() => !shows('Nothing changed.')), 'replacement notice clears after its own timeout')
})

test('a Nothing changed result clears after its timeout, and a routine success clears an earlier error', async () => {
  setNoticeTimeout(150)
  let step = 0
  await inspect({
    act: () => {
      step++
      if (step === 1) return refusal('start_blocked')
      if (step === 2) return success('finish')
      return success('dep_add_again')
    }
  })
  await view?.press({ text: 'Unassign' })
  assert.ok(shows('Cannot start DE-02: task is blocked, not ready'))
  await view?.press({ text: 'Finish' })
  assert.equal(shows('Cannot start DE-02: task is blocked, not ready'), false, 'routine success clears the prior error')
  assert.equal(view?.find({ type: 'Callout' }), null)

  await view?.select({ label: 'Add a dependency' }, 'DO-01')
  await view?.press({ text: 'Add' })
  assert.ok(shows('Nothing changed.'))
  assert.equal(view?.find({ type: 'Callout' }), null)
  assert.ok(await until(() => !shows('Nothing changed.')))
})

test('a refusal from Dispatch is shown inline, with its code and command, and the board stays', async () => {
  await inspect({ act: () => refusal('start_blocked') })
  await view?.press({ text: 'Unassign' })
  assert.ok(shows('Not possible in this state'))
  assert.ok(shows('Cannot start DE-02: task is blocked, not ready'))
  assert.ok(shows('dispatch start DE-02 --actor user --json · invalid_state'))
  assert.ok(view?.find({ type: 'Heading', text: 'DE-02 Task inspector' }), 'still on the task')
})

test('an error stays past the notice timeout until Dismiss, and nothing is run again', async () => {
  setNoticeTimeout(120)
  let step = 0
  const calls = await inspect({
    act: () => (++step === 1 ? success('review') : refusal('start_blocked'))
  })
  // Trigger a self-clearing notice, then immediately replace it with an error on the same scope.
  await view?.press({ text: 'Finish' })
  assert.ok(shows('Now ready: DE-02.'))
  await view?.press({ text: 'Unassign' })
  assert.ok(shows('Cannot start DE-02: task is blocked, not ready'))
  await wait(200)
  await view?.settled()
  assert.ok(shows('Cannot start DE-02: task is blocked, not ready'), 'the error stays past the timeout')
  await view?.press({ text: 'Dismiss' })
  assert.equal(shows('Cannot start DE-02: task is blocked, not ready'), false)
  assert.equal(shows('Not possible in this state'), false)
  assert.equal(calls.acts.length, 2)
  assert.ok(view?.find({ type: 'Heading', text: 'DE-02 Task inspector' }), 'still on the task')
})

test('an old dispatch says to update it', async () => {
  await inspect({
    act: () => ({
      ok: false,
      error: {
        code: 'json_unsupported',
        message: 'This dispatch (dispatch) does not report results as JSON for "finish", so the panel cannot run it. Update Dispatch to a build with JSON mutation results (PabloMoralesEscandon/Dispatch#10), or run the command in a terminal. Nothing was changed.',
        command: 'dispatch finish DE-02 --actor user --json'
      }
    })
  })
  await view?.press({ text: 'Finish' })
  assert.ok(shows('This dispatch is too old for panel actions'))
  assert.ok(showsPart('Nothing was changed.'))
})

test('delete asks first and uses --force when other tasks depend on it', async () => {
  const calls = await inspect({ act: () => success('task_delete_force') })
  await view?.press({ text: 'Delete' })
  assert.ok(shows('Delete DE-02?'))
  assert.ok(showsPart('DO-01 depends on it. Deleting it with --force also removes it from their dependencies'))
  assert.deepEqual(calls.acts, [], 'nothing runs before the confirmation')
  await view?.press({ text: 'Delete DE-02 with --force' })
  assert.deepEqual(calls.acts, [{ kind: 'delete', id: 'DE-02', force: true }])
  assert.equal(view?.find({ type: 'Callout' }), null)
  assert.equal(showsPart('Deleted DE-01'), false, 'routine delete leaves no message')
  assert.ok(view?.find({ type: 'Button', text: 'New task' }))
})

test('a forced delete that unblocks tasks shows Now ready on the board and clears after its timeout', async () => {
  setNoticeTimeout(150)
  const base = success('task_delete_force') as Extract<ActionAnswer, { ok: true }>
  await inspect({ act: () => ({ ...base, result: { ...base.result, newlyReady: ['DO-01'] } }) })
  await view?.press({ text: 'Delete' })
  await view?.press({ text: 'Delete DE-02 with --force' })
  assert.ok(view?.find({ type: 'Button', text: 'New task' }), 'back on the board')
  assert.ok(shows('Now ready: DO-01.'))
  assert.equal(view?.find({ type: 'Callout' }), null)
  assert.ok(await until(() => !shows('Now ready: DO-01.')))
})

test('a delete Dispatch refuses for dependents offers the forced one', async () => {
  const calls = await open({ act: (a) => (a.kind === 'delete' && !a.force ? refusal('task_delete_dependents') : success('task_delete_force')) })
  await view?.press({ text: 'Document the inspector' }) // DO-01 has no dependents on this board
  await view?.press({ text: 'Delete' })
  await view?.press({ text: 'Delete DO-01' })
  assert.ok(shows('Other tasks depend on it'))
  await view?.press({ text: 'Delete anyway…' })
  await view?.press({ text: 'Delete DO-01 with --force' })
  assert.deepEqual(calls.acts, [
    { kind: 'delete', id: 'DO-01', force: false },
    { kind: 'delete', id: 'DO-01', force: true }
  ])
})

test('dependencies are added from a picker and removed per row', async () => {
  const calls = await inspect({ act: (a) => success(a.kind === 'dep-add' ? 'dep_add' : 'dep_remove') })
  assert.equal(view?.find({ type: 'Button', text: 'Add' })?.props.disabled, true, 'nothing picked yet')
  await view?.select({ label: 'Add a dependency' }, 'DO-01')
  await view?.press({ text: 'Add' })
  await view?.press({ text: 'Remove' })
  assert.deepEqual(calls.acts, [
    { kind: 'dep-add', dependency: 'DO-01', dependent: 'DE-02' },
    { kind: 'dep-remove', dependency: 'DE-01', dependent: 'DE-02' }
  ])
  assert.equal(view?.find({ type: 'Callout' }), null)
  assert.equal(showsPart('no longer depends on'), false)
})

test('edit sends only what changed; move sends the group picked', async () => {
  const calls = await inspect({ act: (a) => success(a.kind === 'edit' ? 'task_edit' : 'task_move') })
  await view?.press({ text: 'Edit' })
  assert.equal(view?.valueOf({ label: 'Title' }), 'Task inspector')
  await view?.type({ label: 'Title' }, 'Task inspector and actions', { replace: true })
  await view?.press({ text: 'Save' })
  assert.deepEqual(calls.acts, [{ kind: 'edit', id: 'DE-02', title: 'Task inspector and actions' }])
  assert.ok(view?.find({ type: 'Heading', text: 'DE-02 Task inspector' }), 'form closed back to the inspector')
  assert.equal(view?.find({ type: 'Callout' }), null)
  assert.equal(showsPart('Saved DO-01'), false)
  await view?.select({ label: 'Move to group' }, 'DO')
  await view?.press({ text: 'Move' })
  assert.deepEqual(calls.acts[1], { kind: 'move', id: 'DE-02', group: 'DO' })
  assert.equal(view?.find({ type: 'Callout' }), null)
})

test('New task creates in the chosen group and opens the new task', async () => {
  const calls = await open({ act: () => success('task_add'), show: () => ({ ok: true, task: { ...DETAIL, id: 'DE-01' }, stamp: 'stamp-2' }) })
  await view?.press({ text: 'New task' })
  await view?.select({ label: 'Group' }, 'DO')
  await view?.type({ label: 'Title' }, 'Write the ADR')
  await view?.toggle({ label: 'Requires review' })
  await view?.press({ text: 'Create task' })
  assert.deepEqual(calls.acts, [{ kind: 'create', group: 'DO', title: 'Write the ADR', description: '', noReview: true }])
  assert.deepEqual(view?.persisted.plugin.screens, { [DIR]: { kind: 'task', id: 'DE-01' } })
  assert.equal(view?.find({ type: 'Callout' }), null)
  assert.equal(showsPart('Created DE-01'), false)
  assert.deepEqual(view?.persisted.plugin.formDrafts, {}, 'the draft is gone once created')
})

test('a refused New task keeps the draft and Dispatch\'s reason until the title is edited', async () => {
  await open({ act: () => refusal('task_add_bad_title') })
  await view?.press({ text: 'New task' })
  await view?.type({ label: 'Title' }, 'DE-09 Fix it')
  await view?.press({ text: 'Create task' })
  assert.ok(shows('Check the fields'))
  assert.ok(showsPart('Task titles should not include Dispatch IDs'))
  assert.equal(view?.find({ label: 'Title' })?.props.invalid, true)
  const drafts = view?.persisted.plugin.formDrafts as Record<string, { values: Record<string, string>; error?: ActionError }>
  assert.equal(drafts[`${DIR}\nnew-task`].error?.code, 'invalid_title', 'kept with the draft')
  await view?.type({ label: 'Title' }, 'Fix it', { replace: true })
  assert.equal(showsPart('Task titles should not include Dispatch IDs'), false)
})

test('Dismiss clears a refused form\'s reason and keeps what was typed', async () => {
  const calls = await open({ act: () => refusal('task_add_bad_title') })
  await view?.press({ text: 'New task' })
  await view?.type({ label: 'Title' }, 'DE-09 Fix it')
  await view?.press({ text: 'Create task' })
  assert.ok(showsPart('Task titles should not include Dispatch IDs'))
  await view?.press({ text: 'Dismiss' })
  assert.equal(showsPart('Task titles should not include Dispatch IDs'), false)
  assert.equal(view?.find({ label: 'Title' })?.props.value, 'DE-09 Fix it')
  const drafts = view?.persisted.plugin.formDrafts as Record<string, { values: Record<string, string>; error?: ActionError | null }>
  assert.equal(drafts[`${DIR}\nnew-task`].values.title, 'DE-09 Fix it')
  assert.equal(drafts[`${DIR}\nnew-task`].error ?? null, null)
  assert.equal(calls.acts.length, 1)
})

test('New group adds a group and briefly says so on the board (empty groups are not listed)', async () => {
  setNoticeTimeout(150)
  const calls = await open({ act: () => success('group_add') })
  await view?.press({ text: 'New group' })
  await view?.type({ label: 'Name' }, 'Release')
  await view?.type({ label: 'Prefix' }, 'RE')
  await view?.press({ text: 'Add group' })
  assert.deepEqual(calls.acts, [{ kind: 'group-add', name: 'Release', prefix: 'RE', description: '' }])
  assert.ok(shows('Added group DE.'))
  assert.equal(view?.find({ type: 'Callout' }), null)
  assert.ok(await until(() => !shows('Added group DE.')))
})

test('a group section readies its proposed tasks quietly, and briefly reports a no-op', async () => {
  setNoticeTimeout(150)
  const proposed = recordedBoard(
    { ...LIST_RICH, tasks: LIST_RICH.tasks.map((t) => (t.id === 'DO-01' ? { ...t, state: 'proposed' } : t)) },
    STATUS_RICH,
    DIR
  )
  const acts: TaskAction[] = []
  let reply = 'group_ready'
  const host = mockHost({
    requests: {
      'board.current': () => bound(proposed),
      'board.act': ({ action }) => {
        acts.push(action)
        return { ...(success(reply) as Extract<ActionAnswer, { ok: true }>), board: proposed }
      }
    }
  })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', { context: { displayName: 'main', branch: 'main', terminals: [] } })
  await view.press({ text: 'Ready 1 proposed' })
  await view.press({ text: 'Ready without review' })
  assert.deepEqual(acts, [
    { kind: 'group-ready', group: 'DO' },
    { kind: 'group-ready', group: 'DO', noReview: true }
  ])
  assert.equal(view.find({ type: 'Callout' }), null)
  assert.equal(showsPart('Readied 1 task in DO'), false)

  reply = 'group_ready_noop'
  await view.press({ text: 'Ready 1 proposed' })
  assert.ok(shows('Nothing to ready in DO.'))
  assert.equal(view.find({ type: 'Callout' }), null)
  assert.ok(await until(() => !shows('Nothing to ready in DO.')))
})

test('a board change the panel already shows is not read again; another one is', async () => {
  const calls = await open()
  await view?.post('board.changed', { reason: 'disk', dir: DIR, stamp: 'stamp-1' })
  assert.equal(calls.reads, 1, 'same stamp as drawn')
  await view?.post('board.changed', { reason: 'disk', dir: DIR, stamp: 'stamp-9' })
  assert.equal(calls.reads, 2)
})

test('the inspector shows a task that is gone as an inline error', async () => {
  await open(
    { show: () => ({ ok: false, error: { code: 'task_not_found', message: 'No task with id DE-07', command: 'dispatch show DE-07 --json' } }) },
    { screens: { [DIR]: { kind: 'task', id: 'DE-07' } } }
  )
  assert.ok(shows('Task not found'))
  assert.ok(shows('No task with id DE-07'))
  // Issue #84: an outlined back control, not a ghost close X.
  const back = view?.find({ type: 'Button', text: '← Back to board' })
  assert.equal(back?.props.variant, 'outline')
  assert.equal(back?.props.icon, undefined)
})
