// BP-05 in the panel: Open diff in the inspector, the diff screen drawn from `task.diff` (files with
// counts, collapsible patches, tinted added and removed lines, the cut note, the errors) and Back to
// the task. The worker is stubbed (`requests`); the answers are built from recorded git output by
// the worker's own parsers (src/fixtures-diff.ts).
import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import * as panel from './panel'
import { parseTaskDetail } from './board.ts'
import { patchRuns } from './diff.ts'
import { RENDER_BUDGET } from './diff-panel.tsx'
import { LIST_RICH, SHOW_RICH, STATUS_RICH } from './fixtures-actions.ts'
import { DIFF_ERRORS, recordedTaskDiff } from './fixtures-diff.ts'
import { recordedBoard } from './fixtures.ts'
import type { BoardView, TaskDetail, TaskDiffAnswer } from './protocol.ts'

let view: TestPanel | undefined
afterEach(async () => {
  await view?.unmount()
  view = undefined
})

const DIR = '/Users/me/orca/dispatch-board'
const REPO = { id: 'd-id', name: 'dispatch-orca', path: '/Users/me/orca/dispatch-orca', slug: 'PabloMoralesEscandon/dispatch-orca' }
const BOARD = recordedBoard(LIST_RICH, STATUS_RICH, DIR, 'stamp-1')
const bound = (): BoardView => ({ state: 'bound', repo: REPO, board: BOARD, source: 'setting', mismatch: null, problems: [] })
/** DE-02 as `dispatch show` printed it: doing in a workspace, with two recorded commits. */
const DE02 = parseTaskDetail(SHOW_RICH.tasks[0]) as TaskDetail

const text = () => JSON.stringify(view?.tree())

async function open(task: TaskDetail, diff: () => TaskDiffAnswer | Promise<TaskDiffAnswer>, screen: { kind: string; id: string } = { kind: 'task', id: task.id }) {
  const asked: unknown[] = []
  const host = mockHost({
    requests: {
      'board.current': () => bound(),
      'task.show': () => ({ ok: true, task, stamp: 'stamp-1' }),
      'task.diff': (input) => {
        asked.push(input)
        return diff()
      }
    }
  })
  view = await mount(panel, { host, persisted: { plugin: { screens: { [DIR]: screen } } } })
  await view.emit('workspace.changed', { context: { displayName: 'main', branch: 'main', terminals: [] } })
  await view.settled()
  return { asked, host }
}

const ok = (name: Parameters<typeof recordedTaskDiff>[0]): TaskDiffAnswer => ({ ok: true, data: recordedTaskDiff(name, DIR) })

test('Open diff shows the task\'s files with counts; a file opens to its patch, tinted by line kind; Back returns to the task', async () => {
  const { asked } = await open(DE02, () => ok('small'))
  assert.ok(view?.find({ type: 'Button', text: 'Open diff' }), 'DE-02 records commits')
  await view?.press({ text: 'Open diff' })
  assert.deepEqual(asked, [{ dir: DIR, id: 'DE-02' }])
  assert.deepEqual(view?.persisted.plugin.screens, { [DIR]: { kind: 'diff', id: 'DE-02' } })
  assert.ok(view?.find({ type: 'Heading', text: /Diff of DE-02/ }))
  assert.ok(text().includes('Change things'), 'the commit subject')
  assert.ok(text().includes('6 files · +5 −3 · Tester'), 'the part\'s counts and author')
  const keep = view?.find({ type: 'Collapsible', label: 'keep.txt' })
  assert.equal(keep?.props.description, 'modified · +2 −1')
  assert.equal(view?.find({ type: 'Collapsible', label: 'move-me.txt → moved.txt' })?.props.description, 'renamed · +1 −0')
  assert.equal(view?.find({ type: 'Collapsible', label: 'blob.bin' })?.props.description, 'added · binary')
  assert.equal(view?.find({ type: 'Code', text: /^\+TWO/ }), null, 'patches stay closed until opened')

  await view?.toggle({ type: 'Collapsible', label: 'keep.txt' })
  const added = view?.findAll({ type: 'Box' }).filter((b) => b.props.background === 'success') ?? []
  const removed = view?.findAll({ type: 'Box' }).filter((b) => b.props.background === 'danger') ?? []
  assert.deepEqual(added.map((b) => b.text), ['+TWO', '+four'])
  assert.deepEqual(removed.map((b) => b.text), ['-two'])
  assert.ok(view?.findAll({ type: 'Box' }).some((b) => b.props.background === 'accent' && b.text === '@@ -1,3 +1,4 @@'), 'the hunk header')
  const header = 'diff --git a/keep.txt b/keep.txt\nindex 4cb29ea..6addb9b 100644\n--- a/keep.txt\n+++ b/keep.txt'
  assert.ok(text().includes(JSON.stringify(header)), 'the header lines are one plain block, line breaks kept')

  await view?.toggle({ type: 'Collapsible', label: 'blob.bin' })
  assert.ok(text().includes('Binary file: git shows no lines.'))

  assert.equal(view?.find({ type: 'Button', text: '← Back to task' })?.props.variant, 'outline')
  await view?.press({ text: '← Back to task' })
  assert.deepEqual(view?.persisted.plugin.screens, { [DIR]: { kind: 'task', id: 'DE-02' } })
  assert.ok(view?.find({ type: 'Button', text: 'Open diff' }))
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
})

test('a workspace diff lists the branch and the uncommitted changes apart, untracked files without a patch', async () => {
  const task = { ...DE02, commitRefs: [] as string[] }
  await open(task, () => ok('workspace'))
  const button = view?.find({ type: 'Button', text: 'Open diff' })
  assert.match(String(button?.props.tooltip), /workspace's changes/)
  await view?.press({ text: 'Open diff' })
  assert.ok(text().includes('task against origin/main (merge base 75e50e7)'))
  assert.ok(text().includes('Uncommitted changes'))
  assert.ok(text().includes('3 files · +2 −0'), 'two edited files and notes.md')
  assert.equal(view?.find({ type: 'Collapsible', label: 'notes.md' })?.props.description, 'untracked · not counted')
  await view?.toggle({ type: 'Collapsible', label: 'notes.md' })
  assert.ok(text().includes('Not tracked by git yet, so it has no patch.'))
  assert.deepEqual(view?.errors, [])
})

test('Open diff is offered only with recorded commits or an active workspace', async () => {
  await open({ ...DE02, commitRefs: [], workspace: null }, () => ok('small'))
  assert.equal(view?.find({ type: 'Button', text: 'Open diff' }), null)
  await view?.unmount()
  await open({ ...DE02, commitRefs: [], workspace: { ...DE02.workspace!, state: 'done' } }, () => ok('small'))
  assert.equal(view?.find({ type: 'Button', text: 'Open diff' }), null, 'a finished workspace has nothing to diff')
})

test('a large diff shows the worker\'s cut note and the files left out, and draws only what fits one render', async () => {
  await open(DE02, () => ok('large'), { kind: 'diff', id: 'DE-02' })
  assert.ok(view?.find({ type: 'Callout', text: /The diff was cut: patches cut at 262,144 characters/ }))
  assert.ok(text().includes('20 more files not listed: the diff reached its file limit.'))
  const first = 'src/generated/file-000.ts'
  assert.ok(view?.find({ type: 'Collapsible', label: 'src/generated/file-499.ts' }))
  assert.equal(view?.find({ type: 'Collapsible', label: 'src/generated/file-500.ts' }), null)
  await view?.toggle({ type: 'Collapsible', label: first })
  assert.equal(view?.findAll({ type: 'Box' }).filter((b) => b.props.background === 'danger').length, 1, '150 removed lines in one block')
  const cut = recordedTaskDiff('large', DIR).parts[0].files.find((f) => f.truncated && f.patch !== '')!
  await view?.toggle({ type: 'Collapsible', label: cut.path })
  assert.ok(text().includes("This file's patch was cut at the diff's size limit."), 'past the worker\'s limit')
  await view?.toggle({ type: 'Collapsible', label: 'src/generated/file-499.ts' })
  assert.ok(text().includes('Left out: the diff reached its size limit before this file.'))
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
})

test('open files share one render budget: past it, a file says how much it shows', async () => {
  const data = recordedTaskDiff('large', DIR)
  const files = data.parts[0].files.filter((f) => f.patch !== '')
  const per = files[0].patch.length
  const fits = Math.floor(RENDER_BUDGET.chars / per)
  await open(DE02, () => ({ ok: true, data }), { kind: 'diff', id: 'DE-02' })
  for (const f of files.slice(0, fits + 1)) await view?.toggle({ type: 'Collapsible', label: f.path })
  assert.ok(view?.find({ type: 'Text', text: /^Showing \d+ of 305 lines: the panel draws 96K characters of patch at a time\./ }))
  await view?.toggle({ type: 'Collapsible', label: files[fits + 1].path })
  assert.ok(view?.find({ type: 'Text', text: /^Not drawn: the open files above use the 96K characters/ }))
  assert.deepEqual(view?.errors, [])
})

test('the diff screen persisted from an earlier run loads on its own; Refresh reads it again', async () => {
  let answer = ok('empty')
  const { asked } = await open({ ...DE02, commitRefs: [] }, () => answer, { kind: 'diff', id: 'DE-02' })
  assert.equal(asked.length, 1)
  answer = ok('workspace')
  await view?.press({ text: 'Refresh' })
  assert.equal(asked.length, 2)
  assert.ok(view?.find({ type: 'Collapsible', label: 'notes.md' }), 'the workspace changed without a new board stamp')
  assert.deepEqual(view?.errors, [])
})

test('an empty workspace diff says there are no changes', async () => {
  await open({ ...DE02, commitRefs: [] }, () => ok('empty'), { kind: 'diff', id: 'DE-02' })
  assert.ok(view?.find({ type: 'EmptyState', label: 'No changes' }))
  assert.deepEqual(view?.errors, [])
})

test('task.diff errors show with their message, command and git\'s output, and Try again asks again', async () => {
  let answer: TaskDiffAnswer = { ok: false, error: DIFF_ERRORS.git_failed }
  const { asked } = await open(DE02, () => answer, { kind: 'diff', id: 'DE-02' })
  assert.ok(view?.find({ type: 'Callout', text: /git could not read the diff/ }))
  assert.ok(text().includes('fatal: unable to read 6772730: object file is empty'))
  assert.ok(text().includes('git_failed'))
  answer = { ok: false, error: DIFF_ERRORS.commit_not_found }
  await view?.press({ text: 'Try again' })
  assert.ok(view?.find({ type: 'Callout', text: /A recorded commit is not in the repo/ }))
  answer = ok('small')
  await view?.press({ text: 'Try again' })
  assert.ok(view?.find({ type: 'Collapsible', label: 'keep.txt' }))
  assert.equal(asked.length, 3)
  assert.deepEqual(view?.errors, [])
})

test('no_commits, and a worker that does not answer, have their own titles', async () => {
  let fail: () => TaskDiffAnswer = () => ({ ok: false, error: DIFF_ERRORS.no_commits })
  await open(DE02, () => fail(), { kind: 'diff', id: 'DE-02' })
  assert.ok(view?.find({ type: 'Callout', text: /No changes to show/ }))
  fail = () => {
    throw Object.assign(new Error('The worker did not answer in time.'), { code: 'timeout' })
  }
  await view?.press({ text: 'Try again' })
  assert.ok(view?.find({ type: 'Callout', text: /Could not read the diff/ }))
  assert.deepEqual(view?.errors, [])
})

test('patch lines: headers to the first @@ are meta, then hunks, added, removed and context, merged in runs', () => {
  const patch = recordedTaskDiff('small').parts[0].files.find((f) => f.path === 'link-target')!.patch
  const budget = { chars: 10_000, runs: 100 }
  const v = patchRuns(patch, budget)
  // The deleted file's section, its `\\ No newline` note running into the added file's header, then that file.
  assert.deepEqual(
    v.runs.map((r) => [r.kind, r.lines]),
    [['meta', 5], ['hunk', 1], ['removed', 1], ['meta', 6], ['hunk', 1], ['added', 1], ['meta', 1]]
  )
  assert.equal(v.shown, v.total)
  assert.equal(budget.chars, 10_000 - patch.length)
  const tight = patchRuns(patch, { chars: 60, runs: 100 })
  assert.ok(tight.shown < tight.total && tight.runs.map((r) => r.text).join('\n').length < 60, 'stops at a whole line')
  assert.equal(patchRuns(patch, { chars: 10_000, runs: 2 }).runs.length, 2)
  assert.deepEqual(patchRuns('', { chars: 10, runs: 1 }), { runs: [], shown: 0, total: 0 })
})
