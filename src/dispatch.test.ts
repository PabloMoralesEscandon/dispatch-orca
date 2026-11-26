// The dispatch wrapper against a stub `dispatch` binary (src/test-stubs.ts), never the real one.
import { assert, test } from 'orca/testing'
import { chmod, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { dispatchInit, dispatchListAll, dispatchStatus, dispatchWorkspaceList, runDispatch } from './dispatch.ts'
import { LIST_MIXED } from './fixtures.ts'
import { WORKSPACE_LIST_MIXED, WORKSPACE_LIST_RUNS } from './fixtures-workspaces.ts'
import { answerWith, dispatchMode, sandbox, writeBoard } from './test-stubs.ts'

test('status runs with --json in the board directory and parses the envelope', async () => {
  const box = await sandbox()
  const repo = await box.dir('work', 'repo')
  const work = path.dirname(repo)
  assert.equal((await dispatchInit(repo, { bin: box.dispatch, cwd: work })).ok, true)

  const status = await dispatchStatus({ bin: box.dispatch, cwd: work })
  assert.ok(status.ok)
  assert.equal(status.value.board.repo_path, repo)
  assert.equal(status.value.summary.total, 4)
  assert.deepEqual(status.value.summary.states, { proposed: 0, ready: 1, blocked: 1, doing: 1, review: 0, done: 1, paused: 0 })
  assert.equal(status.value.warnings.length, 1)
  // init takes no --json (Dispatch#3); status does. Both ran in the workflow directory.
  assert.deepEqual(await box.dispatchCalls(), [`${work} | init ${repo}`, `${work} | status --json`])
})

test('a directory without dispatch.json is no_board', async () => {
  const box = await sandbox()
  const empty = await box.dir('empty')
  const status = await dispatchStatus({ bin: box.dispatch, cwd: empty })
  assert.equal(status.ok, false)
  if (status.ok) return
  assert.equal(status.error.code, 'no_board')
  assert.equal(status.error.command, 'dispatch status --json')
  assert.equal(status.error.exitCode, 1)
  assert.match(status.error.stderr ?? '', /No dispatch board/)
})

test('a missing binary is not_installed, a non-executable one not_executable', async () => {
  const box = await sandbox()
  const cwd = await box.dir('w')
  const missing = await dispatchStatus({ bin: path.join(box.root, 'nope', 'dispatch'), cwd })
  assert.equal(!missing.ok && missing.error.code, 'not_installed')
  const onPath = await dispatchStatus({ bin: 'dispatch-orca-no-such-binary', cwd })
  assert.equal(!onPath.ok && onPath.error.code, 'not_installed')

  const plain = path.join(box.root, 'plain')
  await writeFile(plain, '#!/bin/sh\necho hi\n')
  await chmod(plain, 0o644)
  const notExec = await dispatchStatus({ bin: plain, cwd })
  assert.equal(!notExec.ok && notExec.error.code, 'not_executable')
})

test('the cwd must be an existing absolute directory, never the worker default', async () => {
  const box = await sandbox()
  for (const cwd of ['', 'relative/dir', path.join(box.root, 'missing')]) {
    const r = await dispatchStatus({ bin: box.dispatch, cwd })
    assert.equal(!r.ok && r.error.code, 'invalid_cwd', cwd)
  }
  assert.deepEqual(await box.dispatchCalls(), [])
})

test('non-JSON output and an unknown schema_version are bad_output', async () => {
  const box = await sandbox()
  const cwd = await box.dir('w')
  await dispatchMode(box, 'garbage')
  const garbage = await runDispatch(['status'], { bin: box.dispatch, cwd })
  assert.equal(!garbage.ok && garbage.error.code, 'bad_output')

  const box2 = await sandbox()
  await dispatchMode(box2, 'schema2')
  const v2 = await runDispatch(['status'], { bin: box2.dispatch, cwd: await box2.dir('w') })
  assert.equal(!v2.ok && v2.error.code, 'bad_output')
  assert.match(!v2.ok ? v2.error.message : '', /schema_version 2/)
})

test('a locked board is busy; other failures keep their stderr', async () => {
  const box = await sandbox()
  const cwd = await box.dir('w')
  await dispatchMode(box, 'busy')
  const busy = await dispatchStatus({ bin: box.dispatch, cwd })
  assert.equal(!busy.ok && busy.error.code, 'busy')

  const unknown = await runDispatch(['frobnicate'], { bin: box.dispatch, cwd })
  assert.equal(!unknown.ok && unknown.error.code, 'failed')
  assert.equal(!unknown.ok && unknown.error.stderr, 'Unknown Dispatch command: frobnicate')
})

test('init fails with Dispatch text when the repo path is missing, and leaves an existing board alone', async () => {
  const box = await sandbox()
  const work = await box.dir('work')
  const bad = await dispatchInit(path.join(box.root, 'no-repo'), { bin: box.dispatch, cwd: work })
  assert.equal(!bad.ok && bad.error.code, 'failed')
  assert.match(!bad.ok ? bad.error.message : '', /does not exist/)

  const repo = await box.dir('work', 'repo')
  assert.ok((await dispatchInit(repo, { bin: box.dispatch, cwd: work })).ok)
  const again = await dispatchInit(repo, { bin: box.dispatch, cwd: work })
  assert.ok(again.ok)
  assert.equal(again.ok && again.value, 'dispatch.json already exists')
})

test('a cancelled signal never starts dispatch', async () => {
  const box = await sandbox()
  const controller = new AbortController()
  controller.abort()
  const r = await dispatchStatus({ bin: box.dispatch, cwd: await box.dir('w'), signal: controller.signal })
  assert.equal(!r.ok && r.error.code, 'cancelled')
  assert.deepEqual(await box.dispatchCalls(), [])
})

test('list all runs `list all --json` and keeps the task objects as printed', async () => {
  const box = await sandbox()
  const repo = await box.dir('work', 'repo')
  const work = path.dirname(repo)
  await writeBoard(work, repo, { list: LIST_MIXED })
  const list = await dispatchListAll({ bin: box.dispatch, cwd: work })
  assert.ok(list.ok)
  assert.equal(list.value.command, 'list')
  assert.equal(list.value.board.repo_path, repo)
  assert.equal(list.value.board.groups.length, 3)
  assert.equal(list.value.summary.total, 6)
  assert.deepEqual(list.value.tasks, LIST_MIXED.tasks)
  assert.deepEqual(await box.dispatchCalls(), [`${work} | list all --json`])

  await dispatchMode(box, 'garbage')
  const bad = await dispatchListAll({ bin: box.dispatch, cwd: work })
  assert.equal(!bad.ok && bad.error.code, 'bad_output')
})

test('workspace list runs `workspace list --json` and classifies old builds, locks and bad output', async () => {
  const box = await sandbox()
  const repo = await box.dir('work', 'repo')
  const work = path.dirname(repo)
  await writeBoard(work, repo)

  const empty = await dispatchWorkspaceList({ bin: box.dispatch, cwd: work })
  assert.ok(empty.ok)
  assert.deepEqual(empty.value.workspaces, [])

  await answerWith(work, 'workspace_list', WORKSPACE_LIST_RUNS.mixed)
  const mixed = await dispatchWorkspaceList({ bin: box.dispatch, cwd: work })
  assert.ok(mixed.ok)
  assert.equal(mixed.value.command, 'workspace list')
  assert.equal(mixed.value.summary.total, 6)
  assert.equal(mixed.value.workspaces.length, WORKSPACE_LIST_MIXED.workspaces.length)

  await answerWith(work, 'workspace_list', WORKSPACE_LIST_RUNS.old_usage)
  const old = await dispatchWorkspaceList({ bin: box.dispatch, cwd: work })
  assert.equal(!old.ok && old.error.code, 'json_unsupported')

  await answerWith(work, 'workspace_list', WORKSPACE_LIST_RUNS.locked_json)
  const locked = await dispatchWorkspaceList({ bin: box.dispatch, cwd: work })
  assert.equal(!locked.ok && locked.error.code, 'busy')

  const emptyDir = await box.dir('no-board')
  const noBoard = await dispatchWorkspaceList({ bin: box.dispatch, cwd: emptyDir })
  assert.equal(!noBoard.ok && noBoard.error.code, 'no_board')

  await answerWith(work, 'workspace_list', { code: 0, stdout: 'not json\n', stderr: '' })
  const badJson = await dispatchWorkspaceList({ bin: box.dispatch, cwd: work })
  assert.equal(!badJson.ok && badJson.error.code, 'bad_output')

  await answerWith(work, 'workspace_list', {
    code: 0,
    stdout: JSON.stringify({ schema_version: 1, command: 'workspace list', board: { name: 'Dispatch', repo_path: repo } }),
    stderr: ''
  })
  const missingList = await dispatchWorkspaceList({ bin: box.dispatch, cwd: work })
  assert.equal(!missingList.ok && missingList.error.code, 'bad_output')

  assert.deepEqual(await box.dispatchCalls(), [
    `${work} | workspace list --json`,
    `${work} | workspace list --json`,
    `${work} | workspace list --json`,
    `${work} | workspace list --json`,
    `${emptyDir} | workspace list --json`,
    `${work} | workspace list --json`,
    `${work} | workspace list --json`
  ])
})
