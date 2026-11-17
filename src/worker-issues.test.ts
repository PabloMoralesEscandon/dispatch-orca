// DO-06: linking and unlinking issues through the worker (`board.act`), with the stub dispatch
// replaying output recorded from the issue-link build (src/fixtures-issues.ts) and from the
// installed build that predates it. Each test checks the exact command line run in the board
// directory and what the panel gets back.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import path from 'node:path'
import * as main from './worker.ts'
import { LIST_ISSUE, OLD_ISSUE_STDERR, RECORDED_ISSUES, STATUS_ISSUE } from './fixtures-issues.ts'
import type { ActionAnswer, TaskAction } from './protocol.ts'
import { answerWith, sandbox, writeBoard } from './test-stubs.ts'

/** Runs `action` with the stub answering `key` as `run`; returns the answer and the command lines run. */
async function run(action: TaskAction, key: string, recorded: { code: number; stdout: string; stderr: string }) {
  const box = await sandbox()
  const repo = await box.dir('work', 'repo')
  const dir = path.join(box.root, 'boards', 'dispatch')
  await writeBoard(dir, repo, { list: LIST_ISSUE, status: STATUS_ISSUE })
  await answerWith(dir, key, recorded)
  const worker = await mountWorker(main, { host: mockHost({ settings: { boards: '', dispatchPath: box.dispatch, orcaPath: box.orca } }) })
  const answer = (await worker.request('board.act', { dir, action })) as ActionAnswer
  const calls = (await box.dispatchCalls()).map((c) => {
    assert.ok(c.startsWith(`${dir} | `), `runs in the board directory: ${c}`)
    return c.slice(dir.length + 3)
  })
  const posts = worker.posts.filter((p) => p.event === 'board.changed')
  await worker.deactivate()
  return { answer, calls, posts }
}

test('link runs task edit --issue with the reference as typed, and answers the linked issue and the fresh board', async () => {
  const { answer, calls, posts } = await run({ kind: 'link-issue', id: 'DE-01', issue: '12' }, 'task_edit', RECORDED_ISSUES.task_edit_link)
  assert.deepEqual(calls, ['task edit DE-01 --issue 12 --actor user --json', 'list all --json', 'status --json'])
  assert.ok(answer.ok, JSON.stringify(answer))
  if (!answer.ok) return
  assert.equal(answer.result.action, 'task_edit')
  assert.equal(answer.result.changed, true)
  assert.deepEqual(answer.result.issue, { repo: 'PabloMoralesEscandon/dispatch-orca', number: 12, url: 'https://github.com/PabloMoralesEscandon/dispatch-orca/issues/12' })
  assert.equal(answer.result.command, 'dispatch task edit DE-01 --issue 12 --actor user --json')
  assert.deepEqual(answer.board?.tasks.map((t) => t.issue?.number ?? null), [4, 6], 'the board as list all printed it')
  assert.equal(posts.length, 1, 'other panels hear the change')
})

test('a URL, an owner/repo#N and a #N reach Dispatch unchanged', async () => {
  const url = await run({ kind: 'link-issue', id: 'DE-01', issue: 'https://github.com/acme/widgets/issues/7' }, 'task_edit', RECORDED_ISSUES.task_edit_relink)
  assert.equal(url.calls[0], 'task edit DE-01 --issue https://github.com/acme/widgets/issues/7 --actor user --json')
  assert.ok(url.answer.ok && url.answer.result.issue?.repo === 'acme/widgets')
  const same = await run({ kind: 'link-issue', id: 'DE-01', issue: 'PabloMoralesEscandon/dispatch-orca#12' }, 'task_edit', RECORDED_ISSUES.task_edit_link_same)
  assert.equal(same.calls[0], 'task edit DE-01 --issue PabloMoralesEscandon/dispatch-orca#12 --actor user --json')
  assert.ok(same.answer.ok && same.answer.result.changed === false, 'linking the same issue again changes nothing')
})

test('unlink runs task edit --clear-issue; clearing an absent link is a no-op', async () => {
  const done = await run({ kind: 'unlink-issue', id: 'DE-01' }, 'task_edit', RECORDED_ISSUES.task_edit_unlink)
  assert.equal(done.calls[0], 'task edit DE-01 --clear-issue --actor user --json')
  assert.ok(done.answer.ok && done.answer.result.changed && done.answer.result.issue === null)
  const none = await run({ kind: 'unlink-issue', id: 'DE-01' }, 'task_edit', RECORDED_ISSUES.task_edit_unlink_none)
  assert.ok(none.answer.ok && none.answer.result.changed === false)
})

test('create with an issue runs task add --issue', async () => {
  const { answer, calls } = await run({ kind: 'create', group: 'DE', title: 'Link issues from the panel', issue: '#6' }, 'task_add', RECORDED_ISSUES.task_add_issue)
  assert.equal(calls[0], 'task add DE Link issues from the panel --issue #6 --actor user --json')
  assert.ok(answer.ok && answer.result.task === 'DE-02' && answer.result.issue?.number === 6)
})

test('an invalid reference comes back as Dispatch\'s invalid_issue, and nothing is read', async () => {
  const bad = await run({ kind: 'link-issue', id: 'DE-01', issue: 'https://github.com/acme/widgets/pull/7' }, 'task_edit', RECORDED_ISSUES.task_edit_bad_issue)
  assert.equal(bad.answer.ok, false)
  if (bad.answer.ok) return
  assert.equal(bad.answer.error.code, 'invalid_issue')
  assert.match(bad.answer.error.message, /^Invalid issue reference 'https:\/\/github.com\/acme\/widgets\/pull\/7'; use #123/)
  assert.equal(bad.calls.length, 1)
  assert.deepEqual(bad.posts, [])
  const add = await run({ kind: 'create', group: 'DE', title: 'Nowhere to link', issue: 'issue six' }, 'task_add', RECORDED_ISSUES.task_add_bad_issue)
  assert.ok(!add.answer.ok && add.answer.error.code === 'invalid_issue')
})

test('a bare number on a board whose repo has no GitHub origin is issue_unresolvable', async () => {
  const { answer } = await run({ kind: 'link-issue', id: 'DE-01', issue: '#5' }, 'task_edit', RECORDED_ISSUES.task_edit_unresolvable)
  assert.ok(!answer.ok)
  if (answer.ok) return
  assert.equal(answer.error.code, 'issue_unresolvable')
  assert.equal(answer.error.message, 'Cannot resolve issue #5: the board repo has no origin remote; use owner/repo#5')
})

test('a dispatch from before issue links is issue_unsupported, for link, unlink and create', async () => {
  const cases: [TaskAction, string, string][] = [
    [{ kind: 'link-issue', id: 'DE-01', issue: '12' }, 'task_edit', OLD_ISSUE_STDERR.task_edit_issue],
    [{ kind: 'unlink-issue', id: 'DE-01' }, 'task_edit', OLD_ISSUE_STDERR.task_edit_clear],
    [{ kind: 'create', group: 'DE', title: 'Another', issue: '12' }, 'task_add', OLD_ISSUE_STDERR.task_add_issue]
  ]
  for (const [action, key, stderr] of cases) {
    const { answer } = await run(action, key, { code: 1, stdout: '', stderr })
    assert.ok(!answer.ok, key)
    if (answer.ok) continue
    assert.equal(answer.error.code, 'issue_unsupported', stderr)
    assert.match(answer.error.message, /\(PabloMoralesEscandon\/Dispatch#1\).*Nothing was changed\.$/)
  }
})

test('a JSON-results build without issue links (a usage error document) is issue_unsupported too', async () => {
  // Constructed, not recorded: no released build has #10 without #1. The shape is #10's error document.
  const stderr = JSON.stringify({ schema_version: 1, command: 'task edit', error: { code: 'usage', message: 'Unknown task edit option: --issue', task_id: null } })
  const { answer } = await run({ kind: 'link-issue', id: 'DE-01', issue: '12' }, 'task_edit', { code: 1, stdout: '', stderr })
  assert.ok(!answer.ok && answer.error.code === 'issue_unsupported')
})
