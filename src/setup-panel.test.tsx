// ST-04: the panel's Setup section with the worker stubbed: open when a check fails, collapsed when
// all pass, asked again (forced) on Refresh, and the actions a missing feature needs turned off with
// the reason; Install skills and Update skills (ST-05) ask the worker and check again. Reports are
// built from recorded output (src/fixtures-setup-report.ts).
import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import * as panel from './panel'
import { LIST_MIXED, recordedBoard, STATUS_MIXED } from './fixtures.ts'
import { RUN_DISPATCH } from './fixtures-run.ts'
import { DISPATCH_MISSING, recordedDispatch, recordedDoctor, recordedGh, recordedHarnesses, recordedReport, recordedSkills } from './fixtures-setup-report.ts'
import { parseTaskDetail } from './board.ts'
import type { BoardView, SetupReport, TaskDetail } from './protocol.ts'

let view: TestPanel | undefined
afterEach(() => view?.unmount())

const DIR = '/Users/me/orca/dispatch-board'
const repo = { id: 'repo-id', name: 'dispatch-orca', path: '/Users/me/orca/dispatch-orca', slug: 'PabloMoralesEscandon/dispatch-orca' }
const bound = (board = recordedBoard(LIST_MIXED, STATUS_MIXED, DIR)): BoardView => ({ state: 'bound', repo, board, source: 'setting', mismatch: null, problems: [] })
const shows = (text: string) => JSON.stringify(view?.tree()).includes(JSON.stringify(text))
const setupSection = () => view?.find({ type: 'Collapsible', label: 'Setup' }) ?? null
const button = (text: string | RegExp) => view?.find({ type: 'Button', text }) ?? null
const focus = { context: { displayName: 'issue-1', branch: 'issue-1', terminals: [] } }

async function show(report: SetupReport, v: BoardView = bound(), extra: Record<string, unknown> = {}) {
  const asked: { dir: string | null; repoId?: string | null; force?: boolean }[] = []
  const host = mockHost({
    requests: {
      'board.current': () => v,
      'setup.check': (input) => {
        asked.push(input)
        return report
      },
      ...extra
    }
  })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', focus)
  return { asked, host }
}

test('all checks passing: Setup is collapsed and says so', async () => {
  const { asked } = await show(recordedReport())
  const s = setupSection()
  assert.ok(s, 'the section is drawn')
  assert.equal(s?.props.open, false)
  assert.equal(s?.props.description, 'All checks pass')
  assert.deepEqual(asked, [{ dir: DIR, repoId: 'repo-id' }], 'asked once for the bound board and repo, not forced')
})

test('a failing check opens Setup with the cause and its fix', async () => {
  await show(recordedReport({ gh: recordedGh('json_logged_out'), doctor: recordedDoctor('old_no_agents_md') }))
  const s = setupSection()
  assert.equal(s?.props.open, true)
  assert.equal(s?.props.description, '2 checks need attention')
  assert.ok(shows('gh is not logged in to any GitHub host. Run gh auth login.'))
  assert.ok(view?.find({ type: 'Code', text: 'gh auth login' }))
  assert.ok(shows('AGENTS.md missing in workflow directory'))
  // Warnings turn nothing off.
  assert.equal(button('New task')?.disabled, false)
})

test('the person can close it; it stays closed while the same checks fail', async () => {
  await show(recordedReport({ gh: recordedGh('json_logged_out') }))
  await view?.toggle({ type: 'Collapsible', label: 'Setup' })
  assert.equal(setupSection()?.props.open, false)
  await view?.rerender()
  assert.equal(setupSection()?.props.open, false, 'still closed')
})

test('Refresh reads the board and forces every Setup check again', async () => {
  const { asked } = await show(recordedReport())
  await view?.press({ type: 'IconButton', label: 'Refresh' })
  assert.deepEqual(asked.at(-1), { dir: DIR, repoId: 'repo-id', force: true })
})

test('Check again forces the checks', async () => {
  const { asked } = await show(recordedReport({ gh: recordedGh('json_logged_out') }))
  await view?.press({ type: 'Button', text: 'Check again' })
  assert.deepEqual(asked.at(-1), { dir: DIR, repoId: 'repo-id', force: true })
})

test('an old Dispatch turns the board actions off, with the reason', async () => {
  await show(recordedReport({ dispatch: recordedDispatch('issue_links') }))
  assert.equal(setupSection()?.props.open, true)
  assert.equal(button('New task')?.disabled, true)
  assert.equal(button('New group')?.disabled, true)
  assert.ok(shows('This dispatch has no JSON mutation results (PabloMoralesEscandon/Dispatch#3): update Dispatch. See Setup.'))
})

const runDoc = (name: string) => JSON.parse(RUN_DISPATCH[name].stdout) as { tasks: { id: string }[] }
const RUN_BOARD = recordedBoard(runDoc('list_all'), runDoc('status'), DIR)
const RUN_READY = parseTaskDetail(runDoc('show_ready').tasks[0]) as TaskDetail

async function inspect(report: SetupReport) {
  const host = mockHost({
    requests: {
      'board.current': () => bound(RUN_BOARD),
      'task.show': () => ({ ok: true, task: RUN_READY, stamp: 'stamp-1' }),
      'setup.check': () => report
    }
  })
  view = await mount(panel, { host, persisted: { plugin: { screens: { [DIR]: { kind: 'task', id: 'DE-01' } } } } })
  await view.emit('workspace.changed', focus)
}

test('in the inspector, a build without JSON mutations turns lifecycle, issue and Run off', async () => {
  await inspect(recordedReport({ dispatch: recordedDispatch('issue_links') }))
  const run = button(/^Run with/)
  assert.equal(run?.disabled, true)
  assert.equal(button('Unlink')?.disabled, true)
  assert.equal(button('Edit')?.disabled, true)
  assert.equal(button('Open issue')?.disabled, false, 'opening the issue needs no dispatch')
})

test('in the inspector, a build without workspace adopt turns only Run off', async () => {
  const base = recordedDispatch('master')
  if (base.status !== 'found') throw new Error('found')
  await inspect(recordedReport({ dispatch: { ...base, ok: false, features: { ...base.features, workspace_adopt: { state: 'no', detail: 'old' } } } }))
  const run = button(/^Run with/)
  assert.equal(run?.disabled, true)
  assert.ok(shows('This dispatch has no workspace adopt (PabloMoralesEscandon/Dispatch#4): update Dispatch. See Setup.'))
  assert.equal(button('Edit')?.disabled, false)
  assert.equal(button('Unlink')?.disabled, false)
})

test('in the inspector, a build without issue links turns only issue linking off', async () => {
  const base = recordedDispatch('master')
  if (base.status !== 'found') throw new Error('found')
  await inspect(recordedReport({ dispatch: { ...base, ok: false, features: { ...base.features, issue_links: { state: 'no', detail: 'old' } } } }))
  assert.equal(button('Unlink')?.disabled, true)
  assert.equal(view?.find({ type: 'Input', label: 'Replace the linked issue' })?.disabled, true)
  assert.ok(shows('This dispatch has no issue links (PabloMoralesEscandon/Dispatch#1): update Dispatch. See Setup.'))
  assert.equal(button('Edit')?.disabled, false)
  assert.equal(button(/^Run with/)?.disabled, false)
})

test('a dispatch path that is not found offers a button that resets the setting', async () => {
  const { host } = await show(recordedReport({ dispatch: { ...DISPATCH_MISSING, bin: '/nowhere/dispatch', source: 'setting' } }), {
    state: 'error',
    repo,
    dir: DIR,
    error: { code: 'not_installed', message: 'Could not find the dispatch binary (/nowhere/dispatch).', command: 'dispatch status --json' }
  })
  await view?.press({ type: 'Button', text: 'Use dispatch from PATH' })
  assert.equal(host.data().settings.dispatchPath, 'dispatch')
})

test('when the worker cannot answer, Setup says so, collapsed, and the panel still works', async () => {
  const host = mockHost({ requests: { 'board.current': () => bound() } })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', focus)
  const s = setupSection()
  assert.equal(s?.props.defaultOpen, false)
  assert.equal(s?.props.description, 'Could not run the checks')
  assert.equal(button('New task')?.disabled, false, 'nothing is turned off without a report')
})

test('board-only skills: Install skills globally asks the worker for the runners missing them, shows what it did, and checks again', async () => {
  let report = recordedReport({ skills: recordedSkills('list_current') })
  const installs: unknown[] = []
  const asked: unknown[] = []
  const host = mockHost({
    requests: {
      'board.current': () => bound(),
      'setup.check': (input) => (asked.push(input), report),
      'setup.skills': (input) => {
        installs.push(input)
        report = recordedReport()
        return { ok: true, message: 'Installed skills for claude and codex globally: 6 installed.', warnings: ['kept /work/home/.claude/skills/dispatch-work: it was edited after it was installed'] }
      }
    }
  })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', focus)
  assert.equal(setupSection()?.props.open, true)
  assert.ok(shows('The Dispatch skills for claude and codex are installed in the board only; agents started in worktrees outside it won’t see them.'))
  assert.ok(view.find({ type: 'Code', text: 'dispatch skills install --global' }))
  await view.press({ type: 'Button', text: 'Install skills globally' })
  assert.deepEqual(installs, [{ dir: DIR, action: 'install', runners: ['claude', 'codex'] }])
  assert.ok(shows('Installed skills for claude and codex globally: 6 installed.'))
  assert.ok(shows('kept /work/home/.claude/skills/dispatch-work: it was edited after it was installed'))
  assert.deepEqual(asked, [{ dir: DIR, repoId: 'repo-id' }, { dir: DIR, repoId: 'repo-id' }], 'checked again, not forced')
  assert.equal(button('Install skills globally'), null, 'installed now')
  assert.equal(setupSection()?.props.description, 'All checks pass')
})

test('Update skills on outdated copies; a failed request is shown', async () => {
  await show(recordedReport({ skills: recordedSkills('list_outdated_global') }), bound(), {
    'setup.skills': () => {
      throw new Error('worker gone')
    }
  })
  await view?.press({ type: 'Button', text: 'Update skills' })
  assert.ok(JSON.stringify(view?.tree()).includes('Could not update skills'))
})

test('Setup shows the harnesses Orca reports when opened', async () => {
  await show(recordedReport())
  await view?.toggle({ type: 'Collapsible', label: 'Setup' })
  assert.ok(shows('Agent harnesses'))
  assert.ok(shows('Claude (default), Claude Agent Teams, Codex, Antigravity, Cursor'))
  assert.ok(shows('Antigravity (antigravity)'))
})

test('old Orca without orca agent installed opens Setup with the reason and fallback; nothing is turned off', async () => {
  await show(recordedReport({ harnesses: recordedHarnesses('missing_command') }))
  assert.equal(setupSection()?.props.open, true)
  assert.equal(setupSection()?.props.description, '1 check needs attention')
  assert.ok(shows('This Orca cannot list harnesses (needs Orca 1.4.263 or newer)'))
  assert.ok(shows('Fallback: Claude (default), Codex'))
  assert.equal(button('New task')?.disabled, false)
})

test('a failed harness listing opens Setup with the error and command to run; nothing is turned off', async () => {
  await show(recordedReport({ harnesses: recordedHarnesses('selector_not_found') }))
  assert.equal(setupSection()?.props.open, true)
  assert.ok(shows('Could not list harnesses from Orca'))
  assert.ok(shows('Orca could not list installed agents: selector_not_found. Offering claude and codex.'))
  assert.ok(view?.find({ type: 'Code', text: 'orca agent installed --worktree id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/nonexistent --json' }))
  assert.equal(button('New task')?.disabled, false)
})

test('no installed harnesses opens Setup and says why', async () => {
  await show(recordedReport({ harnesses: recordedHarnesses('empty') }))
  assert.equal(setupSection()?.props.open, true)
  assert.ok(shows('No installed harnesses reported by Orca'))
  assert.ok(shows('Orca reports no installed agents that can start. Install one, or turn one on in Settings → Agents.'))
})

test('switching between unbound repos passes each repoId to setup.check', async () => {
  const asked: { dir: string | null; repoId?: string | null }[] = []
  let currentRepo = { ...repo, id: 'repo-a' }
  const host = mockHost({
    requests: {
      'board.current': () => ({ state: 'unbound', repo: currentRepo, dir: '/Users/me/orca/a-board', fromSetting: false, problems: [] }),
      'setup.check': (input) => (asked.push(input), recordedReport({ dir: null }))
    }
  })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', { context: { displayName: 'main', branch: 'main', terminals: [] } })
  currentRepo = { ...repo, id: 'repo-b' }
  await view.emit('workspace.changed', { context: { displayName: 'other', branch: 'other', terminals: [] } })
  assert.deepEqual(asked, [{ dir: null, repoId: 'repo-a' }, { dir: null, repoId: 'repo-b' }])
})

test('Check again after a failed check on a switched repo retries the new target', async () => {
  const asked: { dir: string | null; repoId?: string | null; force?: boolean }[] = []
  let current: BoardView = bound()
  let fail = false
  const host = mockHost({
    requests: {
      'board.current': () => current,
      'setup.check': (input) => {
        asked.push(input)
        if (fail) throw new Error('worker busy')
        return recordedReport({ dir: input.dir, harnesses: recordedHarnesses('missing_command') })
      }
    }
  })
  view = await mount(panel, { host })
  await view.emit('workspace.changed', focus)
  current = { state: 'unbound', repo: { ...repo, id: 'repo-b' }, dir: '/Users/me/orca/b-board', fromSetting: false, problems: [] }
  fail = true
  await view.emit('workspace.changed', { context: { displayName: 'other', branch: 'other', terminals: [] } })
  assert.ok(shows('Could not check again: worker busy'))
  fail = false
  await view.press({ type: 'Button', text: 'Check again' })
  assert.deepEqual(asked.at(-1), { dir: null, repoId: 'repo-b', force: true })
})
