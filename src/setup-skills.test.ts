// ST-05: the Dispatch skills check over recorded `dispatch skills list|install|update --json`
// (src/fixtures-skills.ts): installed, missing, outdated, edited and a build without skills; what
// the Setup report says about each, and the Install skills / Update skills fixes it offers.
import { assert, test } from 'orca/testing'
import { SKILLS } from './fixtures-skills.ts'
import { DISPATCH_MISSING, recordedReport, recordedSkills, SETUP_DIR } from './fixtures-setup-report.ts'
import type { SetupCheckView, SetupFix, SetupReport } from './protocol.ts'
import type { BoardDoctorCheck } from './setup-doctor.ts'
import { parseSkillsAction, parseSkillsList, runnerSkills, skillsActionArgv, type SkillsCheck } from './setup-skills.ts'

const skills = (r: SetupReport) => r.checks.find((c) => c.id === 'skills') as SetupCheckView
const fixes = (c: SetupCheckView) => c.problems.flatMap((p) => p.fixes)
const buttons = (c: SetupCheckView) => fixes(c).filter((f): f is Extract<SetupFix, { kind: 'skills' }> => f.kind === 'skills')
const checked = (s: SkillsCheck) => {
  if (s.status !== 'checked') throw new Error(`not checked: ${s.status}`)
  return s
}

// ------------------------------------------------------------------------------------- parsing

test('skills list: the three bundled skills, every runner and scope, in the board', () => {
  const c = checked(recordedSkills('list_current'))
  assert.deepEqual(c.skills, ['dispatch-board', 'dispatch-plan', 'dispatch-work'])
  assert.equal(c.dispatchVersion, '0.1.0')
  assert.equal(c.project, true)
  assert.equal(c.locations.length, 18, '3 skills × 3 runners × 2 scopes')
  assert.deepEqual(
    c.locations.find((l) => l.runner === 'claude' && l.scope === 'project' && l.skill === 'dispatch-board'),
    { skill: 'dispatch-board', runner: 'claude', scope: 'project', path: '.claude/skills/dispatch-board', status: 'current', installedVersion: '0.1.0' }
  )
})

test('skills list outside a board has global locations only', () => {
  const c = checked(recordedSkills('list_no_board'))
  assert.equal(c.project, false)
  assert.ok(c.locations.every((l) => l.scope === 'global' && l.path.startsWith('/work/home/')))
})

test('per runner: missing, outdated and edited copies, for claude and codex only', () => {
  const none = runnerSkills(checked(recordedSkills('list_none')))
  assert.deepEqual(none.map((r) => r.runner), ['claude', 'codex'], 'opencode is not a Run with agent runner')
  assert.deepEqual(none[0].missing, ['dispatch-board', 'dispatch-plan', 'dispatch-work'])
  assert.deepEqual(none[0].scopes, [])

  const old = runnerSkills(checked(recordedSkills('list_outdated')))
  assert.deepEqual(old.map((r) => r.outdated.length), [3, 3])
  assert.ok(old.every((r) => r.outdated.every((l) => l.installedVersion === '0.0.9')))

  const edited = runnerSkills(checked(recordedSkills('list_modified')))
  assert.deepEqual(edited[0].kept.map((l) => [l.skill, l.status]), [['dispatch-work', 'modified']])
  assert.deepEqual(edited[0].missing, [], 'an edited copy is installed')

  const global = runnerSkills(checked(recordedSkills('list_global')))
  assert.deepEqual(global.map((r) => r.scopes), [['global'], ['global']])
})

test('the build before dispatch skills is unsupported; an error document is an error', () => {
  assert.equal(recordedSkills('old').status, 'unsupported')
  const err = parseSkillsList(SKILLS.install_no_board)
  assert.equal(err.status, 'error')
  assert.match(err.status === 'error' ? err.error.message : '', /^No dispatch board in this directory/)
  const garbage = parseSkillsList({ code: 0, stdout: 'skills: 3', stderr: '' })
  assert.equal(garbage.status === 'error' && garbage.error.code, 'bad_output')
  const schema = parseSkillsList({ code: 0, stdout: '{"schema_version":2,"skills":[]}', stderr: '' })
  assert.match(schema.status === 'error' ? schema.error.message : '', /schema_version 2/)
})

test('install and update results: counts, changed, and the warning for a kept copy', () => {
  const p = parseSkillsAction(SKILLS.install_project)
  assert.deepEqual(p.ok && p.counts, { installed: 9 })
  assert.equal(p.ok && p.changed, true)
  const again = parseSkillsAction(SKILLS.install_again)
  assert.deepEqual(again.ok && again.counts, { unchanged: 9 })
  const kept = parseSkillsAction(SKILLS.install_modified)
  assert.deepEqual(kept.ok && kept.counts, { unchanged: 8, skipped: 1 })
  assert.match(kept.ok ? kept.warnings[0] : '', /rerun dispatch skills install --force/)
  const update = parseSkillsAction(SKILLS.update)
  assert.deepEqual(update.ok && update.counts, { updated: 6, unchanged: 3 })
  const refused = parseSkillsAction(SKILLS.install_no_board)
  assert.match(refused.ok ? '' : refused.message, /^No dispatch board in this directory/)
})

test('the argv: one runner, --json, never --force; --global only for an install with no board', () => {
  assert.deepEqual(skillsActionArgv('install', 'claude', false), ['skills', 'install', '--json', '--runner', 'claude'])
  assert.deepEqual(skillsActionArgv('install', 'codex', true), ['skills', 'install', '--json', '--runner', 'codex', '--global'])
  assert.deepEqual(skillsActionArgv('update', 'claude', true), ['skills', 'update', '--json', '--runner', 'claude'])
})

// -------------------------------------------------------------------------------------- report

test('installed in the board: ok, with where each runner has them', () => {
  const s = skills(recordedReport())
  assert.equal(s.status, 'ok')
  assert.equal(s.summary, 'Installed for claude and codex (dispatch 0.1.0)')
  assert.deepEqual(s.details, ['claude: in the board', 'codex: in the board'])
  assert.deepEqual(s.problems, [])
})

test('missing skills: a warning, nothing turned off, Install skills for both runners in the board', () => {
  const r = recordedReport({ skills: recordedSkills('list_none') })
  const s = skills(r)
  assert.equal(s.status, 'warn')
  assert.equal(r.ok, false)
  assert.deepEqual(r.blocked, {}, 'agents still have AGENTS.md and the brief')
  assert.equal(s.summary, 'Not installed for claude and codex')
  assert.equal(s.problems[0].cause, 'The Dispatch skills are not installed for claude and codex in the board or globally.')
  assert.match(s.problems[0].affects ?? '', /Run with agent/)
  assert.deepEqual(fixes(s), [
    { kind: 'skills', action: 'install', runners: ['claude', 'codex'], global: false, label: 'Install skills' },
    { kind: 'command', command: 'dispatch skills install', cwd: SETUP_DIR }
  ])
})

test('one runner missing: Install skills for that runner only', () => {
  const s = skills(recordedReport({ skills: recordedSkills('list_no_codex') }))
  assert.equal(s.summary, 'Not installed for codex')
  assert.deepEqual(buttons(s).map((b) => b.runners), [['codex']])
  assert.deepEqual(s.details, ['claude: in the board', 'codex: none'])
})

test('outdated copies: Update skills, with the version they came from', () => {
  const s = skills(recordedReport({ skills: recordedSkills('list_outdated') }))
  assert.equal(s.status, 'warn')
  assert.equal(s.summary, 'Older than this dispatch for claude and codex')
  assert.equal(s.problems[0].cause, 'dispatch-board, dispatch-plan and dispatch-work for claude and codex are older than dispatch 0.1.0 (installed by 0.0.9).')
  assert.deepEqual(fixes(s), [
    { kind: 'skills', action: 'update', runners: ['claude', 'codex'], global: false, label: 'Update skills' },
    { kind: 'command', command: 'dispatch skills update', cwd: SETUP_DIR }
  ])
})

test('an edited copy is installed: ok, and says Install and Update leave it alone', () => {
  const s = skills(recordedReport({ skills: recordedSkills('list_modified') }))
  assert.equal(s.status, 'ok')
  assert.ok(s.details.includes('dispatch-work for claude (.claude/skills/dispatch-work): edited since it was installed; Install and Update leave it as it is.'))
})

test('no board: global skills only, and Install skills installs them globally', () => {
  const ok = skills(recordedReport({ dir: null }))
  assert.equal(ok.status, 'ok')
  assert.deepEqual(ok.details, ['claude: globally', 'codex: globally', 'No board bound: only global skills were checked.'])
  const bare = checked(recordedSkills('list_no_board'))
  const none: SkillsCheck = { ...bare, locations: bare.locations.map((l) => ({ ...l, status: 'missing' as const, installedVersion: null })) }
  const s = skills(recordedReport({ dir: null, skills: none }))
  assert.equal(s.problems[0].cause, 'The Dispatch skills are not installed for claude and codex globally.')
  assert.deepEqual(fixes(s), [
    { kind: 'skills', action: 'install', runners: ['claude', 'codex'], global: true, label: 'Install skills globally' },
    { kind: 'command', command: 'dispatch skills install --global' }
  ])
  assert.match(s.problems[0].note ?? '', /Bind a board/)
})

test('a dispatch without skills: update Dispatch, linked to Dispatch#22', () => {
  const s = skills(recordedReport({ skills: recordedSkills('old') }))
  assert.equal(s.status, 'warn')
  assert.equal(s.summary, 'This dispatch has no skills command')
  assert.deepEqual(fixes(s)[0], { kind: 'link', url: 'https://github.com/PabloMoralesEscandon/Dispatch/issues/22', label: 'PabloMoralesEscandon/Dispatch#22' })
  assert.deepEqual(buttons(s), [], 'no Install skills to press')
})

test('no dispatch: the skills check is skipped', () => {
  const s = skills(recordedReport({ dispatch: DISPATCH_MISSING, skills: null }))
  assert.equal(s.status, 'skip')
})

test('doctor’s skill warnings move to the skills check; they stay when it could not list them', () => {
  const doctor: BoardDoctorCheck = {
    status: 'checked',
    format: 'json',
    boardLoaded: true,
    warnings: [{ kind: 'skills_missing', subject: 'dispatch-plan', message: 'skill dispatch-plan is not installed for any runner', fix: 'dispatch skills install', shellOnly: false }],
    ok: false
  }
  const r = recordedReport({ doctor, skills: recordedSkills('list_none') })
  const board = r.checks.find((c) => c.id === 'board') as SetupCheckView
  assert.equal(board.status, 'ok')
  assert.ok(board.details.includes('Doctor’s skill warnings are under Dispatch skills.'))
  const unlisted = recordedReport({ doctor, skills: { status: 'error', error: { code: 'failed', command: 'dispatch skills list --json', message: 'boom' } } })
  assert.equal((unlisted.checks.find((c) => c.id === 'board') as SetupCheckView).status, 'warn')
})

test('a bound directory with no dispatch.json yet: global install, and the note says to create the board', () => {
  const s = skills(recordedReport({ skills: (() => {
    const bare = checked(recordedSkills('list_no_board'))
    return { ...bare, locations: bare.locations.map((l) => ({ ...l, status: 'missing' as const, installedVersion: null })) }
  })() }))
  assert.equal(buttons(s)[0].global, true)
  assert.match(s.problems[0].note ?? '', /^This board has no dispatch\.json yet/)
  assert.ok(s.details.includes('The board has no dispatch.json yet: only global skills were checked.'))
})
