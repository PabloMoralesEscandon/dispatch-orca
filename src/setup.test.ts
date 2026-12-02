// ST-04: the Setup report over recorded output (src/fixtures-setup-report.ts): found, missing, old
// builds, doctor warnings and gh logged out; what each turns off; and the checker's cache.
import { assert, test } from 'orca/testing'
import {
  DISPATCH_MISSING,
  GH_MISSING,
  ORCA_FOUND,
  recordedDispatch,
  recordedDoctor,
  recordedGh,
  recordedHarnesses,
  recordedReport,
  recordedSkills,
  SETUP_DIR
} from './fixtures-setup-report.ts'
import { harnessListFrom } from './harnesses.ts'
import type { SetupCheckView, SetupReport } from './protocol.ts'
import { SetupChecker, type SetupRunners } from './setup.ts'
import type { OrcaCliCheck } from './setup-cli.ts'

const check = (r: SetupReport, id: SetupCheckView['id']) => r.checks.find((c) => c.id === id) as SetupCheckView
const commands = (c: SetupCheckView) => c.problems.flatMap((p) => p.fixes.filter((f) => f.kind === 'command').map((f) => (f as { command: string }).command))

test('all passing: ok, nothing turned off, every check ok', () => {
  const r = recordedReport()
  assert.equal(r.ok, true)
  assert.deepEqual(r.blocked, {})
  assert.deepEqual(
    r.checks.map((c) => [c.id, c.status]),
    [['dispatch', 'ok'], ['board', 'ok'], ['skills', 'ok'], ['orca', 'ok'], ['harnesses', 'ok'], ['gh', 'ok']]
  )
  assert.equal(check(r, 'dispatch').summary, 'dispatch 0.1.0, every feature the panel uses')
  assert.equal(check(r, 'harnesses').summary, 'Claude (default), Claude Agent Teams, Codex, Antigravity, Cursor')
  assert.equal(r.dir, SETUP_DIR)
})

test('dispatch missing on PATH: fails, turns every action off, and says how to install it', () => {
  const r = recordedReport({ dispatch: DISPATCH_MISSING })
  const d = check(r, 'dispatch')
  assert.equal(d.status, 'fail')
  assert.equal(r.ok, false)
  assert.match(d.problems[0].cause, /Could not find the dispatch binary/)
  assert.ok(d.problems[0].fixes.some((f) => f.kind === 'link' && f.label === 'Install Dispatch'))
  assert.match(d.problems[0].note ?? '', /login PATH/)
  assert.deepEqual(Object.keys(r.blocked).sort(), ['actions', 'issues', 'run'])
  assert.equal(check(r, 'board').status, 'skip', 'doctor needs dispatch')
})

test('dispatch missing at a set path: a button puts the setting back to dispatch on PATH', () => {
  const r = recordedReport({ dispatch: { ...DISPATCH_MISSING, bin: '/nowhere/dispatch', source: 'setting' } })
  const fixes = check(r, 'dispatch').problems[0].fixes
  assert.deepEqual(fixes[0], { kind: 'setting', key: 'dispatchPath', value: 'dispatch', label: 'Use dispatch from PATH' })
})

test('a dispatch that is not executable gets chmod +x', () => {
  const r = recordedReport({
    dispatch: { status: 'missing', bin: '/Users/me/my bin/dispatch', source: 'setting', error: { code: 'not_executable', command: 'dispatch --version', message: 'not executable' } }
  })
  assert.deepEqual(commands(check(r, 'dispatch')), [`chmod +x '/Users/me/my bin/dispatch'`])
})

test('the pre-JSON build: every feature missing, each Dispatch change linked', () => {
  const r = recordedReport({ dispatch: recordedDispatch('pre_json') })
  const d = check(r, 'dispatch')
  assert.equal(d.status, 'fail')
  const links = d.problems[0].fixes.filter((f) => f.kind === 'link').map((f) => (f as { url: string }).url)
  assert.deepEqual(links, [
    'https://github.com/PabloMoralesEscandon/Dispatch/issues/2',
    'https://github.com/PabloMoralesEscandon/Dispatch/issues/3',
    'https://github.com/PabloMoralesEscandon/Dispatch/issues/4',
    'https://github.com/PabloMoralesEscandon/Dispatch/issues/1',
    'https://github.com/PabloMoralesEscandon/Dispatch'
  ])
  assert.match(r.blocked.actions ?? '', /JSON mutation results.*Dispatch#3/)
})

test('an old build with issue links but no mutations or adopt: actions, Run and issue links off', () => {
  const r = recordedReport({ dispatch: recordedDispatch('issue_links') })
  const d = check(r, 'dispatch')
  assert.equal(d.status, 'fail')
  assert.equal(d.summary, 'dispatch (a build without --version): no JSON mutation results and workspace adopt')
  assert.match(d.problems[0].affects ?? '', /task actions.*; Run with agent$/)
  assert.ok(r.blocked.actions && r.blocked.run && r.blocked.issues, 'issue links are mutations too')
  assert.ok(d.details.includes('issue links: yes'))
})

test('a build without workspace adopt only: Run with agent is off, the other actions are on', () => {
  const base = recordedDispatch('master')
  if (base.status !== 'found') throw new Error('master is found')
  const noAdopt = { ...base, ok: false, features: { ...base.features, workspace_adopt: { state: 'no' as const, detail: 'old' } } }
  const r = recordedReport({ dispatch: noAdopt })
  assert.deepEqual(Object.keys(r.blocked), ['run'])
  assert.match(r.blocked.run ?? '', /workspace adopt \(PabloMoralesEscandon\/Dispatch#4\)/)
})

test('a probe answer not understood warns and turns nothing off', () => {
  const base = recordedDispatch('master')
  if (base.status !== 'found') throw new Error('master is found')
  const odd = { ...base, ok: false, features: { ...base.features, issue_links: { state: 'unknown' as const, detail: 'Unrecognised answer (exit 2).' } } }
  const r = recordedReport({ dispatch: odd })
  assert.equal(check(r, 'dispatch').status, 'warn')
  assert.deepEqual(r.blocked, {})
  assert.deepEqual(commands(check(r, 'dispatch')), ['dispatch task --help'])
})

test('doctor: an older board’s missing AGENTS.md warns, with what it affects; shell-only ones are only counted', () => {
  const r = recordedReport({ doctor: recordedDoctor('old_no_agents_md') })
  const b = check(r, 'board')
  assert.equal(b.status, 'warn')
  assert.equal(r.ok, false)
  assert.deepEqual(b.problems.map((p) => p.cause), ['AGENTS.md missing in workflow directory'])
  assert.ok(b.problems.every((p) => /Run with agent/.test(p.affects ?? '')))
  assert.ok(b.details.some((d) => /4 terminal-only warnings/.test(d)))
  assert.deepEqual(r.blocked, {}, 'board warnings turn nothing off')
})

test('doctor: a fresh skills-only board, with no AGENTS.md or CLAUDE.md, has only shell-only warnings and passes', () => {
  const r = recordedReport({ doctor: recordedDoctor('fresh') })
  assert.equal(check(r, 'board').status, 'ok')
  assert.deepEqual(check(r, 'board').problems, [])
  assert.equal(r.ok, true)
  const templates = recordedReport({ doctor: recordedDoctor('template_instructions') })
  assert.equal(check(templates, 'board').status, 'ok', 'doctor’s info notes are not warnings')
})

test('doctor: outdated instructions get dispatch skills install in the board, then the rest of the hint', () => {
  const b = check(recordedReport({ doctor: recordedDoctor('old_instructions') }), 'board')
  assert.equal(b.problems.length, 2)
  assert.deepEqual(b.problems[0].fixes, [{ kind: 'command', command: 'dispatch skills install', cwd: SETUP_DIR }])
  assert.match(b.problems[0].note ?? '', /^Then shorten AGENTS\.md/)
})

test('doctor: no board bound or no dispatch.json yet is skipped; a doctor failure warns', () => {
  assert.equal(check(recordedReport({ dir: null }), 'board').status, 'skip')
  const none = recordedReport({ doctor: { status: 'error', error: { code: 'no_board', command: 'dispatch doctor --json', message: 'none' } } })
  assert.equal(check(none, 'board').status, 'skip')
  assert.equal(none.ok, true)
  const bad = recordedReport({ doctor: { status: 'error', error: { code: 'bad_output', command: 'dispatch doctor --json', message: 'Dispatch doctor did not print its JSON report.' } } })
  assert.equal(check(bad, 'board').status, 'warn')
  assert.deepEqual(check(bad, 'board').problems[0].fixes, [{ kind: 'command', command: 'dispatch doctor', cwd: SETUP_DIR }])
})

test('gh logged out: a warning with gh auth login and the issue features it affects; nothing off', () => {
  const r = recordedReport({ gh: recordedGh('json_logged_out') })
  const g = check(r, 'gh')
  assert.equal(g.status, 'warn')
  assert.equal(g.summary, 'gh is not logged in')
  assert.deepEqual(commands(g), ['gh auth login'])
  assert.match(g.problems[0].affects ?? '', /Run with agent on a task with a linked issue/)
  assert.match(g.problems[0].affects ?? '', /Link issue, Unlink issue, Open issue/)
  assert.deepEqual(r.blocked, {})
})

test('gh with a refused token, and gh not installed', () => {
  assert.equal(check(recordedReport({ gh: recordedGh('json_bad_token') }), 'gh').summary, 'gh’s login does not work')
  const missing = check(recordedReport({ gh: GH_MISSING }), 'gh')
  assert.equal(missing.status, 'warn')
  assert.ok(missing.problems[0].fixes.some((f) => f.kind === 'link' && f.url === 'https://cli.github.com'))
})

test('orca missing turns Run with agent off; from a setting, a button clears it, and harnesses are skipped', () => {
  const orca: OrcaCliCheck = { status: 'missing', bin: '/nowhere/orca', source: 'setting', error: { code: 'not_installed', message: 'Could not find the orca CLI (/nowhere/orca).' } }
  const r = recordedReport({ orca })
  assert.equal(check(r, 'orca').status, 'fail')
  assert.equal(check(r, 'harnesses').status, 'skip')
  assert.equal(check(r, 'harnesses').summary, 'Needs the orca CLI to list available harnesses')
  assert.deepEqual(Object.keys(r.blocked), ['run'])
  assert.deepEqual(check(r, 'orca').problems[0].fixes, [{ kind: 'setting', key: 'orcaPath', value: '', label: 'Use the orca inside Orca' }])
})

test('harnesses: lists what Orca reports, with ids and default marked, and leaves out disabled ones', () => {
  const full = check(recordedReport({ harnesses: recordedHarnesses('installed') }), 'harnesses')
  assert.equal(full.status, 'ok')
  assert.equal(full.summary, 'Claude (default), Claude Agent Teams, Codex, Antigravity, Cursor')
  assert.deepEqual(full.details, [
    'Claude (claude, default)',
    'Claude Agent Teams (claude-agent-teams)',
    'Codex (codex)',
    'Antigravity (antigravity)',
    'Cursor (cursor)'
  ])

  const trimmed = check(recordedReport({ harnesses: recordedHarnesses('installed_some_off') }), 'harnesses')
  assert.equal(trimmed.status, 'ok')
  assert.equal(trimmed.summary, 'Claude (default), Claude Agent Teams, Codex')

  const hostOnly = check(
    recordedReport({
      harnesses: harnessListFrom(
        { ok: true, value: { agents: [{ id: 'pi', name: 'pi', default: true }, { id: 'opencode', name: 'OpenCode', default: false }] } },
        'orca agent installed --json',
        1
      )
    }),
    'harnesses'
  )
  assert.equal(hostOnly.summary, 'pi (default), OpenCode')
  assert.deepEqual(hostOnly.details, ['pi (default)', 'OpenCode (opencode)', 'Listed for this host.'])
})

test('harnesses: none installed warns and says why; turns nothing off', () => {
  const r = recordedReport({ harnesses: recordedHarnesses('empty') })
  const h = check(r, 'harnesses')
  assert.equal(h.status, 'warn')
  assert.equal(r.ok, false)
  assert.equal(h.summary, 'No installed harnesses reported by Orca')
  assert.match(h.problems[0].cause, /no installed agents/)
  assert.equal(h.problems[0].affects, 'Run with agent')
  assert.deepEqual(r.blocked, {})
})

test('harnesses: old Orca without orca agent installed warns, names 1.4.263, and notes the fallback', () => {
  const r = recordedReport({ harnesses: recordedHarnesses('missing_command') })
  const h = check(r, 'harnesses')
  assert.equal(h.status, 'warn')
  assert.equal(r.ok, false)
  assert.equal(h.summary, 'This Orca cannot list harnesses (needs Orca 1.4.263 or newer)')
  assert.match(h.problems[0].cause, /1\.4\.263/)
  assert.match(h.problems[0].cause, /Offering claude and codex\./)
  assert.match(h.problems[0].affects ?? '', /claude and codex/)
  assert.match(h.problems[0].note ?? '', /Update Orca to 1\.4\.263/)
  assert.deepEqual(h.details, ['Fallback: Claude (default), Codex'])
  assert.deepEqual(r.blocked, {}, 'fallback keeps Run with agent working')
})

test('harnesses: failed command warns with the error, shell-quoted command fix, and fallback', () => {
  const r = recordedReport({ harnesses: recordedHarnesses('selector_not_found') })
  const h = check(r, 'harnesses')
  assert.equal(h.status, 'warn')
  assert.equal(r.ok, false)
  assert.equal(h.summary, 'Could not list harnesses from Orca')
  assert.match(h.problems[0].cause, /selector_not_found/)
  assert.deepEqual(commands(h), ['orca agent installed --worktree id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/nonexistent --json'])
  assert.deepEqual(h.details, ['Fallback: Claude (default), Codex'])
  assert.deepEqual(r.blocked, {})

  const spaced = harnessListFrom(
    { ok: false, error: { code: 'timeout', message: 'The orca CLI did not answer in time.', command: 'orca agent installed --worktree id:r::/Users/me/My Repo --json' } },
    'orca agent installed --worktree id:r::/Users/me/My Repo --json',
    1
  )
  assert.deepEqual(commands(check(recordedReport({ harnesses: spaced }), 'harnesses')), [
    "orca agent installed --worktree 'id:r::/Users/me/My Repo' --json"
  ])

  const hostFallback = harnessListFrom(
    { ok: false, error: { code: 'orca_failed', orcaCode: 'invalid_argument', message: 'Unknown command: agent installed', command: 'orca agent installed --json' } },
    'orca agent installed --json',
    1
  )
  assert.deepEqual(check(recordedReport({ harnesses: hostFallback }), 'harnesses').details, ['Fallback: Claude (default), Codex'])
})

// ------------------------------------------------------------------------------------ the cache

function counting(orcaCheck: OrcaCliCheck = ORCA_FOUND) {
  const calls: string[] = []
  let now = 1000
  const runners: SetupRunners = {
    dispatch: async (bin) => (calls.push(`dispatch ${bin}`), recordedDispatch('master')),
    doctor: async (bin, dir) => (calls.push(`doctor ${dir}`), recordedDoctor('clean')),
    skills: async (bin, dir) => (calls.push(`skills ${dir}`), recordedSkills(dir ? 'list_global' : 'list_no_board')),
    orca: async (setting) => (calls.push(`orca ${setting}`), orcaCheck),
    harnesses: async (setting, repoId) => (calls.push(`harnesses ${setting} ${repoId}`), recordedHarnesses('installed')),
    gh: async () => (calls.push('gh'), recordedGh('json_logged_in')),
    now: () => now++
  }
  return { calls, checker: new SetupChecker(runners) }
}

const cfg = { dispatchPath: 'dispatch', orcaPath: '' }

test('results are cached: a second report runs nothing; another board runs only doctor and skills; another repo runs only harnesses', async () => {
  const { calls, checker } = counting()
  const first = await checker.report(cfg, '/b1', false, 'r1')
  assert.deepEqual(calls.splice(0), ['dispatch dispatch', 'orca ', 'gh', 'doctor /b1', 'skills /b1', 'harnesses  r1'])
  const again = await checker.report(cfg, '/b1', false, 'r1')
  assert.deepEqual(calls, [])
  assert.equal(again.checkedAt, first.checkedAt, 'the cached results keep their time')
  await checker.report(cfg, '/b2', false, 'r1')
  assert.deepEqual(calls.splice(0), ['doctor /b2', 'skills /b2'])
  await checker.report(cfg, '/b2', false, 'r2')
  assert.deepEqual(calls.splice(0), ['harnesses  r2'])
  await checker.report(cfg, null)
  assert.deepEqual(calls.splice(0), ['skills null', 'harnesses  null'], 'global skills and host harnesses, once')
  await checker.report(cfg, null)
  assert.deepEqual(calls, [])
})

test('clearSkills runs only skills again; clearHarnesses runs only harnesses again', async () => {
  const { calls, checker } = counting()
  await checker.report(cfg, '/b1', false, 'r1')
  calls.length = 0
  checker.clearSkills()
  await checker.report(cfg, '/b1', false, 'r1')
  assert.deepEqual(calls.splice(0), ['skills /b1'])
  checker.clearHarnesses()
  await checker.report(cfg, '/b1', false, 'r1')
  assert.deepEqual(calls, ['harnesses  r1'])
})

test('missing orca skips harnesses without running the harness runner', async () => {
  const missingOrca: OrcaCliCheck = { status: 'missing', bin: 'orca', source: 'path', error: { code: 'not_installed', message: 'missing' } }
  const { calls, checker } = counting(missingOrca)
  const r = await checker.report(cfg, null, false, 'r1')
  assert.equal(check(r, 'harnesses').status, 'skip')
  assert.equal(calls.some((c) => c.startsWith('harnesses')), false)
})

test('cacheSkills seeds the skills check so the next report reuses it without listing again', async () => {
  const { calls, checker } = counting()
  await checker.report(cfg, '/b1')
  calls.length = 0
  checker.cacheSkills(cfg.dispatchPath, '/b1', recordedSkills('list_outdated_global'))
  const r = await checker.report(cfg, '/b1')
  assert.deepEqual(calls, [], 'cached skills reused')
  assert.equal(r.runnerSkills?.claude.status, 'outdated')
})

test('force and clear run every check again; a changed setting runs its own check', async () => {
  const { calls, checker } = counting()
  await checker.report(cfg, '/b1', false, 'r1')
  calls.length = 0
  await checker.report(cfg, '/b1', true, 'r1')
  assert.deepEqual(calls.splice(0), ['dispatch dispatch', 'orca ', 'gh', 'doctor /b1', 'skills /b1', 'harnesses  r1'])
  checker.clear()
  await checker.report(cfg, null)
  assert.deepEqual(calls.splice(0), ['dispatch dispatch', 'orca ', 'gh', 'skills null', 'harnesses  null'])
  await checker.report({ dispatchPath: '/opt/dispatch', orcaPath: '' }, '/b1', false, 'r1')
  assert.deepEqual(calls.splice(0), ['dispatch /opt/dispatch', 'doctor /b1', 'skills /b1', 'harnesses  r1'])
  await checker.report({ dispatchPath: '/opt/dispatch', orcaPath: '/opt/orca' }, '/b1', false, 'r1')
  assert.deepEqual(calls.splice(0), ['orca /opt/orca', 'harnesses /opt/orca r1'])
})

test('concurrent reports share one run of each check', async () => {
  const { calls, checker } = counting()
  await Promise.all([checker.report(cfg, '/b1', false, 'r1'), checker.report(cfg, '/b1', false, 'r1'), checker.report(cfg, '/b1', false, 'r1')])
  assert.deepEqual(calls.sort(), ['dispatch dispatch', 'doctor /b1', 'gh', 'harnesses  r1', 'orca ', 'skills /b1'])
})

test('a check that throws is not cached', async () => {
  let failDispatch = true
  let failHarnesses = false
  const runners: SetupRunners = {
    dispatch: async () => {
      if (failDispatch) throw new Error('boom')
      return recordedDispatch('master')
    },
    doctor: async () => recordedDoctor('clean'),
    skills: async () => recordedSkills('list_no_board'),
    orca: async () => ORCA_FOUND,
    harnesses: async () => {
      if (failHarnesses) throw new Error('harness boom')
      return recordedHarnesses('installed')
    },
    gh: async () => recordedGh('json_logged_in'),
    now: () => 1
  }
  const checker = new SetupChecker(runners)
  await assert.rejects(checker.report(cfg, null), /boom/)
  failDispatch = false
  failHarnesses = true
  checker.clearHarnesses()
  await assert.rejects(checker.report(cfg, null), /harness boom/)
  failHarnesses = false
  const r = await checker.report(cfg, null)
  assert.equal(check(r, 'dispatch').status, 'ok')
  assert.equal(check(r, 'harnesses').status, 'ok')
})
