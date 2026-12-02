// BP-06 in the panel: the inspector's Review callback row. It shows User when the task has none,
// otherwise the label and the address; Edit offers the live agent terminals and User (none), and
// a callback whose terminal Orca no longer lists is flagged with a way to pick another. The worker
// is stubbed (`requests`): `reviewCallback.*` keep the callback in a map like plugin storage, and
// the live terminals come from the recorded `orca terminal list` (src/fixtures-review-callback.ts).
import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import * as panel from './panel'
import { parseTerminalListOutput } from './agent-health.ts'
import { parseTaskDetail } from './board.ts'
import { recordedBoard } from './fixtures.ts'
import { LIST_ISSUE, SHOW_ISSUE, STATUS_ISSUE } from './fixtures-issues.ts'
import { REVIEW_ORCA, REVIEW_TERMINAL_HANDLE } from './fixtures-review-callback.ts'
import type { BoardData, BoardView, ReviewCallback, ReviewCallbackAnswer, ReviewRecipientsAnswer, TaskDetail } from './protocol.ts'
import { reviewRecipients } from './review-callback.ts'

let view: TestPanel | undefined
afterEach(async () => {
  await view?.unmount()
  view = undefined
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
/** DE-02 as `dispatch show` printed it. */
const TASK = parseTaskDetail(SHOW_ISSUE.tasks[0]) as TaskDetail

/** The recorded claude terminal, and a codex one in another worktree. */
const CODEX_HANDLE = 'term_0c0dex00-0000-4000-8000-000000000002'
const LIVE = (() => {
  const doc = JSON.parse(REVIEW_ORCA.terminal_list.stdout) as { result: { terminals: Record<string, unknown>[] } }
  const [claude] = doc.result.terminals
  doc.result.terminals.push({ ...claude, handle: CODEX_HANDLE, agentIdentity: 'codex', worktreePath: '/work/workspaces/repo/codex-BP-02', title: 'Graph tiers' })
  const probe = parseTerminalListOutput(JSON.stringify(doc))
  return probe.kind === 'ok' ? reviewRecipients(probe.terminals) : []
})()
const CLAUDE = { to: REVIEW_TERMINAL_HANDLE, label: 'claude in claude-DE-01' }
const CODEX = { to: CODEX_HANDLE, label: 'codex in codex-BP-02' }
/** A callback set earlier to a terminal whose tab has since closed. */
const GONE = { to: 'term_00000000-0000-0000-0000-000000000000', label: 'claude in claude-OLD-01' }

const showsPart = (part: string) => JSON.stringify(view?.tree()).includes(part)
const picker = () => view?.find({ type: 'Select', label: 'Review callback' }) ?? null

type Calls = { set: { dir: string; id: string; callback: ReviewCallback }[]; clear: { dir: string; id: string }[]; recipients: number }

async function open(initial: ReviewCallback | null, opts: { setAnswer?: (cb: ReviewCallback) => ReviewCallbackAnswer; recipients?: ReviewRecipientsAnswer } = {}) {
  let current: ReviewCallback | null = initial
  const calls: Calls = { set: [], clear: [], recipients: 0 }
  const host = mockHost({
    requests: {
      'board.current': () => bound(BOARD),
      'task.show': () => ({ ok: true, task: TASK, stamp: 'stamp-1' }),
      'reviewCallback.get': () => ({ ok: true, callback: current }),
      'reviewCallback.set': (input) => {
        calls.set.push(input)
        const answer = opts.setAnswer?.(input.callback) ?? { ok: true, callback: input.callback }
        if (answer.ok) current = answer.callback
        return answer
      },
      'reviewCallback.clear': (input) => {
        calls.clear.push(input)
        current = null
        return { ok: true, callback: null }
      },
      'reviewCallback.recipients': () => {
        calls.recipients++
        return opts.recipients ?? { ok: true, recipients: LIVE, complete: true }
      }
    }
  })
  view = await mount(panel, { host, persisted: { plugin: { screens: { [DIR]: { kind: 'task', id: TASK.id } } } } })
  await view.emit('workspace.changed', { context: { displayName: 'main', branch: 'main', terminals: [] } })
  assert.ok(await until(() => showsPart('Review callback') && !showsPart('Reading…')), 'the row read the callback')
  return { calls, now: () => current }
}

async function edit(choice: string) {
  await view?.press({ type: 'Button', text: 'Edit' })
  assert.ok(await until(() => (picker()?.props.options as unknown[] | undefined)?.length === 1 + LIVE.length), 'the live terminals are offered')
  await view?.select(picker()!, choice)
}

test('no callback shows User; Edit offers User (none) and the live agent terminals, and saving one sets it', async () => {
  const { calls, now } = await open(null)
  assert.ok(showsPart('"User"'), 'User when none is set')
  assert.ok(showsPart('The agent stops and waits for you when it finishes.'))
  assert.equal(calls.recipients, 0, 'User needs no terminal list')

  await view?.press({ type: 'Button', text: 'Edit' })
  assert.ok(await until(() => (picker()?.props.options as unknown[] | undefined)?.length === 3))
  assert.deepEqual(picker()?.props.options, [
    { value: 'user', label: 'User (none)' },
    { value: REVIEW_TERMINAL_HANDLE, label: 'claude · claude-DE-01 · Review callback storage for AG-15' },
    { value: CODEX_HANDLE, label: 'codex · codex-BP-02 · Graph tiers' }
  ])
  assert.equal(picker()?.props.value, 'user')
  assert.equal(view?.find({ type: 'Button', text: 'Save' })?.props.disabled, true, 'nothing changed yet')

  await view?.select(picker()!, REVIEW_TERMINAL_HANDLE)
  await view?.press({ type: 'Button', text: 'Save' })
  assert.deepEqual(calls.set, [{ dir: DIR, id: 'DE-02', callback: CLAUDE }])
  assert.deepEqual(now(), CLAUDE)
  assert.equal(picker(), null, 'the editor closes')
  assert.ok(showsPart('claude in claude-DE-01'), 'the label')
  assert.ok(view?.find({ type: 'Code', text: REVIEW_TERMINAL_HANDLE }), 'and the address')
  assert.equal(showsPart('not live'), false)
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
})

test('a set callback shows its label and address, and Edit changes it to another terminal', async () => {
  const { calls, now } = await open(CLAUDE)
  assert.ok(showsPart('claude in claude-DE-01'))
  assert.ok(view?.find({ type: 'Code', text: REVIEW_TERMINAL_HANDLE }))
  assert.ok(await until(() => calls.recipients === 1), 'a terminal callback is checked against the live list')
  assert.equal(showsPart('not live'), false, 'it is live')

  await edit(CODEX_HANDLE)
  assert.equal(view?.find({ type: 'Button', text: 'Save' })?.props.disabled, false)
  await view?.press({ type: 'Button', text: 'Save' })
  assert.deepEqual(calls.set.map((c) => c.callback), [CODEX])
  assert.deepEqual(now(), CODEX)
  assert.ok(showsPart('codex in codex-BP-02'))
  assert.equal(showsPart('claude in claude-DE-01'), false)
})

test('picking User (none) clears the callback', async () => {
  const { calls, now } = await open(CLAUDE)
  await view?.press({ type: 'Button', text: 'Edit' })
  assert.ok(await until(() => picker()?.props.value === REVIEW_TERMINAL_HANDLE), 'the editor starts on the current terminal')
  assert.equal(view?.find({ type: 'Button', text: 'Save' })?.props.disabled, true)
  await view?.select(picker()!, 'user')
  await view?.press({ type: 'Button', text: 'Save' })
  assert.deepEqual(calls.clear, [{ dir: DIR, id: 'DE-02' }])
  assert.deepEqual(calls.set, [])
  assert.equal(now(), null)
  assert.ok(showsPart('"User"'))
  assert.equal(showsPart('claude in claude-DE-01'), false)
})

test('Cancel leaves the callback as it was', async () => {
  const { calls } = await open(CLAUDE)
  await edit(CODEX_HANDLE)
  await view?.press({ type: 'Button', text: 'Cancel' })
  assert.equal(picker(), null)
  assert.deepEqual(calls.set, [])
  assert.deepEqual(calls.clear, [])
  assert.ok(showsPart('claude in claude-DE-01'))
})

test('a callback whose terminal Orca no longer lists is flagged, and Pick another replaces it', async () => {
  const { calls, now } = await open(GONE)
  assert.ok(await until(() => showsPart('not live')), 'flagged once the live list is in')
  assert.ok(view?.find({ type: 'Callout', text: /The review callback is not live/ }))
  assert.ok(showsPart('its tab was closed or its handle is stale'))
  assert.ok(view?.find({ type: 'Code', text: GONE.to }), 'the stale address is still shown')

  await view?.press({ type: 'Button', text: 'Pick another' })
  assert.ok(await until(() => (picker()?.props.options as unknown[] | undefined)?.length === 3))
  assert.equal(picker()?.props.value, 'user', 'the gone terminal is not offered')
  assert.equal(view?.find({ type: 'Callout', text: /not live/ }), null, 'the editor replaces the warning')
  await view?.select(picker()!, CODEX_HANDLE)
  await view?.press({ type: 'Button', text: 'Save' })
  assert.deepEqual(calls.set.map((c) => c.callback), [CODEX])
  assert.deepEqual(now(), CODEX)
  assert.equal(showsPart('not live'), false)
})

test('a stale callback can be cleared to User from Pick another', async () => {
  const { calls } = await open(GONE)
  assert.ok(await until(() => showsPart('not live')))
  await view?.press({ type: 'Button', text: 'Pick another' })
  assert.equal(view?.find({ type: 'Button', text: 'Save' })?.props.disabled, false, 'User is a change from the stale terminal')
  await view?.press({ type: 'Button', text: 'Save' })
  assert.deepEqual(calls.clear, [{ dir: DIR, id: 'DE-02' }])
  assert.ok(showsPart('"User"'))
})

test('a cut terminal list does not flag a callback it may have left out', async () => {
  await open(GONE, { recipients: { ok: true, recipients: LIVE, complete: false } })
  await wait(60)
  await view?.settled()
  assert.equal(showsPart('not live'), false)
})

test('when Orca cannot list the terminals, Edit says so and offers the current callback and User', async () => {
  const { calls } = await open(CLAUDE, { recipients: { ok: false, error: { code: 'orca_not_found', message: 'Could not run the orca CLI (orca). Set its path in Settings.' } } })
  await view?.press({ type: 'Button', text: 'Edit' })
  assert.ok(await until(() => showsPart('Could not list the agent terminals')))
  assert.ok(showsPart('Only the current callback and User are offered.'))
  assert.deepEqual(picker()?.props.options, [
    { value: 'user', label: 'User (none)' },
    { value: REVIEW_TERMINAL_HANDLE, label: 'claude in claude-DE-01 (current)' }
  ])
  assert.equal(picker()?.props.value, REVIEW_TERMINAL_HANDLE, 'not User: one Save must not clear it')
  assert.equal(view?.find({ type: 'Button', text: 'Save' })?.props.disabled, true)
  assert.equal(showsPart('not live'), false, 'an error is not a stale callback')
  await view?.select(picker()!, 'user')
  await view?.press({ type: 'Button', text: 'Save' })
  assert.deepEqual(calls.clear, [{ dir: DIR, id: 'DE-02' }], 'User can still be picked on purpose')
})

test('a run: callback is shown as set, never flagged, and stays picked in the editor', async () => {
  const orchestrator = { to: 'run:run_42', label: 'Orchestrator' }
  const { calls } = await open(orchestrator)
  assert.ok(showsPart('Orchestrator'))
  assert.ok(view?.find({ type: 'Code', text: 'run:run_42' }))
  assert.equal(calls.recipients, 0, 'a terminal list cannot judge it')
  await view?.press({ type: 'Button', text: 'Edit' })
  assert.ok(await until(() => (picker()?.props.options as unknown[] | undefined)?.length === 2 + LIVE.length))
  assert.deepEqual((picker()?.props.options as { value: string }[])[1], { value: 'run:run_42', label: 'Orchestrator (current)' })
  assert.equal(picker()?.props.value, 'run:run_42')
  assert.equal(view?.find({ type: 'Button', text: 'Save' })?.props.disabled, true)
  assert.equal(showsPart('not live'), false)
})

test('a cut list keeps a callback it left out as current in the editor', async () => {
  await open(GONE, { recipients: { ok: true, recipients: LIVE, complete: false } })
  await view?.press({ type: 'Button', text: 'Edit' })
  assert.ok(await until(() => (picker()?.props.options as unknown[] | undefined)?.length === 2 + LIVE.length))
  assert.equal(picker()?.props.value, GONE.to)
  assert.equal(view?.find({ type: 'Button', text: 'Save' })?.props.disabled, true)
})

test('a refused save stays in the editor with the reason, until Dismiss', async () => {
  const { now } = await open(null, {
    setAnswer: () => ({ ok: false, error: { code: 'no_board', message: 'There is no dispatch.json in /Users/me/boards/dispatch.' } })
  })
  await edit(REVIEW_TERMINAL_HANDLE)
  await view?.press({ type: 'Button', text: 'Save' })
  assert.ok(view?.find({ type: 'Callout', text: /Could not change the review callback/ }))
  assert.ok(showsPart('There is no dispatch.json'))
  assert.equal(picker()?.props.value, REVIEW_TERMINAL_HANDLE, 'the pick is kept')
  assert.equal(now(), null)
  await view?.press({ type: 'Button', text: 'Dismiss' })
  assert.equal(showsPart('There is no dispatch.json'), false)
})
