// ST-05: the Dispatch skills check over recorded `dispatch skills list|install|update --json`
// (src/fixtures-skills.ts): installed, missing, outdated, edited and a build without skills; what
// the Setup report says about each, and the Install skills / Update skills fixes it offers.
import { assert, test } from 'orca/testing'
import { SKILLS } from './fixtures-skills.ts'
import { DISPATCH_MISSING, recordedDoctor, recordedReport, recordedSkills, SETUP_DIR } from './fixtures-setup-report.ts'
import type { SetupCheckView, SetupFix, SetupReport } from './protocol.ts'
import type { BoardDoctorCheck } from './setup-doctor.ts'
import { parseSkillsAction, parseSkillsList, runnerSkills, runnerSkillsCheck, skillsActionArgv, type SkillsCheck } from './setup-skills.ts'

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

test('per runner: only global copies count; board-only, outdated and edited copies', () => {
  const none = runnerSkills(checked(recordedSkills('list_none')))
  assert.deepEqual(none.map((r) => r.runner), ['claude', 'codex'], 'opencode is not a Run with agent runner')
  assert.deepEqual(none[0].missing, ['dispatch-board', 'dispatch-plan', 'dispatch-work'])
  assert.deepEqual(none[0].projectOnly, [])
  assert.deepEqual(none[0].scopes, [])

  const boardOnly = runnerSkills(checked(recordedSkills('list_current')))
  assert.deepEqual(boardOnly.map((r) => [r.missing.length, r.projectOnly.length, r.scopes]), [[3, 3, ['project']], [3, 3, ['project']]])

  const mixed = runnerSkills(checked(recordedSkills('list_claude_global')))
  assert.deepEqual(mixed.map((r) => [r.runner, r.missing.length, r.scopes]), [['claude', 0, ['project', 'global']], ['codex', 3, ['project']]])

  const old = runnerSkills(checked(recordedSkills('list_outdated_global')))
  assert.deepEqual(old.map((r) => [r.missing.length, r.outdated.length]), [[0, 3], [0, 3]], 'an outdated global copy still loads')
  assert.ok(old.every((r) => r.outdated.every((l) => l.scope === 'global' && l.installedVersion === '0.0.9')))
  const oldBoard = runnerSkills(checked(recordedSkills('list_outdated')))
  assert.deepEqual(oldBoard.map((r) => r.outdated.length), [0, 0], 'outdated board copies do not reach agents')

  const global = runnerSkills(checked(recordedSkills('list_global')))
  assert.deepEqual(global.map((r) => [r.missing.length, r.scopes]), [[0, ['global']], [0, ['global']]])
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

test('the argv: one runner, --json, never --force; install is always --global', () => {
  assert.deepEqual(skillsActionArgv('install', 'claude'), ['skills', 'install', '--json', '--runner', 'claude', '--global'])
  assert.deepEqual(skillsActionArgv('install', 'codex'), ['skills', 'install', '--json', '--runner', 'codex', '--global'])
  assert.deepEqual(skillsActionArgv('update', 'claude'), ['skills', 'update', '--json', '--runner', 'claude'], 'in the board, update covers both scopes')
  assert.equal(SKILLS.install_global_board.argv.join(' '), 'skills install --json --runner claude --global', 'the recorded run is this argv')
  const p = parseSkillsAction(SKILLS.install_global_board)
  assert.deepEqual(p.ok && p.counts, { installed: 3 })
  const u = parseSkillsAction(SKILLS.update_global)
  assert.deepEqual(u.ok && u.counts, { updated: 3, unchanged: 3 })
})

// -------------------------------------------------------------------------------------- report

const INSTALL_GLOBAL = (runners: string[]): SetupFix[] => [
  { kind: 'skills', action: 'install', runners, global: true, label: 'Install skills globally' },
  { kind: 'command', command: 'dispatch skills install --global' }
]

test('global only: ok, and says where each runner has them', () => {
  const s = skills(recordedReport({ skills: recordedSkills('list_global') }))
  assert.equal(s.status, 'ok')
  assert.equal(s.summary, 'Installed globally for claude and codex (dispatch 0.1.0)')
  assert.deepEqual(s.details, ['claude: globally', 'codex: globally'])
  assert.deepEqual(s.problems, [])
})

test('in the board only: a warning that worktrees won’t see them, and Install skills globally', () => {
  const r = recordedReport({ skills: recordedSkills('list_current') })
  const s = skills(r)
  assert.equal(s.status, 'warn')
  assert.equal(r.ok, false)
  assert.deepEqual(r.blocked, {}, 'agents still have the brief')
  assert.equal(s.summary, 'In the board only for claude and codex: not seen from worktrees')
  assert.equal(s.problems[0].cause, 'The Dispatch skills for claude and codex are installed in the board only; agents started in worktrees outside it won’t see them.')
  assert.deepEqual(fixes(s), INSTALL_GLOBAL(['claude', 'codex']))
  assert.match(s.problems[0].note ?? '', /Orca worktrees outside the workflow directory/)
  assert.deepEqual(s.details, ['claude: in the board only', 'codex: in the board only'])
})

test('missing everywhere: not installed globally, Install skills globally for both runners', () => {
  const s = skills(recordedReport({ skills: recordedSkills('list_none') }))
  assert.equal(s.summary, 'Not installed globally for claude and codex')
  assert.equal(s.problems[0].cause, 'The Dispatch skills are not installed globally for claude and codex.')
  assert.match(s.problems[0].affects ?? '', /Run with agent/)
  assert.deepEqual(fixes(s), INSTALL_GLOBAL(['claude', 'codex']))
})

test('claude global, codex in the board only: Install skills globally for codex only', () => {
  const s = skills(recordedReport({ skills: recordedSkills('list_claude_global') }))
  assert.equal(s.summary, 'In the board only for codex: not seen from worktrees')
  assert.equal(s.problems[0].cause, 'The Dispatch skills for codex are installed in the board only; agents started in worktrees outside it won’t see them.')
  assert.deepEqual(buttons(s).map((b) => [b.action, b.runners, b.global]), [['install', ['codex'], true]])
  assert.deepEqual(s.details, ['claude: globally and in the board', 'codex: in the board only'])
})

test('one runner with nothing anywhere, the other in the board only: both sentences', () => {
  const s = skills(recordedReport({ skills: recordedSkills('list_no_codex') }))
  assert.equal(
    s.problems[0].cause,
    'The Dispatch skills for claude are installed in the board only; agents started in worktrees outside it won’t see them. The Dispatch skills are not installed globally for codex.'
  )
  assert.deepEqual(buttons(s).map((b) => b.runners), [['claude', 'codex']])
  assert.deepEqual(s.details, ['claude: in the board only', 'codex: none'])
})

test('outdated global copies: Update skills in the board, with the version they came from', () => {
  const s = skills(recordedReport({ skills: recordedSkills('list_outdated_global') }))
  assert.equal(s.status, 'warn')
  assert.equal(s.summary, 'Older than this dispatch for claude and codex')
  assert.equal(s.problems[0].cause, 'The global dispatch-board, dispatch-plan and dispatch-work for claude and codex are older than dispatch 0.1.0 (installed by 0.0.9).')
  assert.deepEqual(fixes(s), [
    { kind: 'skills', action: 'update', runners: ['claude', 'codex'], global: false, label: 'Update skills' },
    { kind: 'command', command: 'dispatch skills update', cwd: SETUP_DIR }
  ])
})

test('outdated board copies alone do not warn as outdated: agents never load them', () => {
  const s = skills(recordedReport({ skills: recordedSkills('list_outdated') }))
  assert.equal(s.problems.length, 1)
  assert.deepEqual(buttons(s).map((b) => b.action), ['install'])
})

test('an edited global copy is installed: ok, and says Install and Update leave it alone', () => {
  const bare = checked(recordedSkills('list_global'))
  const edited: SkillsCheck = {
    ...bare,
    locations: bare.locations.map((l) => (l.runner === 'claude' && l.scope === 'global' && l.skill === 'dispatch-work' ? { ...l, status: 'modified' as const } : l))
  }
  const s = skills(recordedReport({ skills: edited }))
  assert.equal(s.status, 'ok')
  assert.ok(s.details.includes('dispatch-work for claude (/work/home/.claude/skills/dispatch-work): edited since it was installed; Install and Update leave it as it is.'))
})

test('no board: global skills only; Install and Update skills both go global', () => {
  const ok = skills(recordedReport({ dir: null }))
  assert.equal(ok.status, 'ok')
  assert.deepEqual(ok.details, ['claude: globally', 'codex: globally', 'No board bound: only global skills were checked.'])
  const bare = checked(recordedSkills('list_no_board'))
  const none: SkillsCheck = { ...bare, locations: bare.locations.map((l) => ({ ...l, status: 'missing' as const, installedVersion: null })) }
  const s = skills(recordedReport({ dir: null, skills: none }))
  assert.equal(s.problems[0].cause, 'The Dispatch skills are not installed globally for claude and codex.')
  assert.deepEqual(fixes(s), INSTALL_GLOBAL(['claude', 'codex']))
  const stale: SkillsCheck = { ...bare, locations: bare.locations.map((l) => ({ ...l, status: 'outdated' as const, installedVersion: '0.0.9' })) }
  const u = skills(recordedReport({ dir: null, skills: stale }))
  assert.deepEqual(fixes(u), [
    { kind: 'skills', action: 'update', runners: ['claude', 'codex'], global: true, label: 'Update skills' },
    { kind: 'command', command: 'dispatch skills update --global' }
  ])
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

test('doctor’s skills_project_only (a workspace outside the board) is under Dispatch skills too', () => {
  const r = recordedReport({ doctor: recordedDoctor('outside_workspace'), skills: recordedSkills('list_current') })
  const board = r.checks.find((c) => c.id === 'board') as SetupCheckView
  assert.equal(board.status, 'ok')
  assert.ok(board.details.includes('Doctor’s skill warnings are under Dispatch skills.'))
  assert.equal(skills(r).status, 'warn')
})

test('a bound directory with no dispatch.json yet: only global copies were listed, and it says so', () => {
  const s = skills(recordedReport({ skills: recordedSkills('list_no_board') }))
  assert.equal(s.status, 'ok')
  assert.ok(s.details.includes('The board has no dispatch.json yet: only global skills were checked.'))
})

// ------------------------------------------------------------------------------- AG-07 pre-run

test('runnerSkillsCheck: present, missing, board-only, outdated, edited, partial, unsupported and error', () => {
  assert.deepEqual(runnerSkillsCheck(recordedSkills('list_global'), 'claude'), {
    status: 'present',
    runner: 'claude',
    dispatchVersion: '0.1.0'
  })
  assert.deepEqual(runnerSkillsCheck(recordedSkills('list_no_board'), 'codex'), {
    status: 'present',
    runner: 'codex',
    dispatchVersion: '0.1.0'
  })
  assert.deepEqual(runnerSkillsCheck(recordedSkills('list_none'), 'claude'), {
    status: 'missing',
    runner: 'claude',
    missing: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
    projectOnly: [],
    allSkills: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
    dispatchVersion: '0.1.0'
  })
  assert.deepEqual(runnerSkillsCheck(recordedSkills('list_current'), 'claude'), {
    status: 'missing',
    runner: 'claude',
    missing: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
    projectOnly: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
    allSkills: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
    dispatchVersion: '0.1.0'
  })
  assert.equal(runnerSkillsCheck(recordedSkills('list_claude_global'), 'claude').status, 'present')
  const codexBoardOnly = runnerSkillsCheck(recordedSkills('list_claude_global'), 'codex')
  assert.equal(codexBoardOnly.status, 'missing')
  if (codexBoardOnly.status === 'missing') assert.deepEqual(codexBoardOnly.projectOnly, ['dispatch-board', 'dispatch-plan', 'dispatch-work'])

  assert.deepEqual(runnerSkillsCheck(recordedSkills('list_outdated_global'), 'codex'), {
    status: 'outdated',
    runner: 'codex',
    outdated: [
      { skill: 'dispatch-board', installedVersion: '0.0.9' },
      { skill: 'dispatch-plan', installedVersion: '0.0.9' },
      { skill: 'dispatch-work', installedVersion: '0.0.9' }
    ],
    dispatchVersion: '0.1.0'
  })
  // Board-only outdated copies do not reach worktrees: reported as missing (board-only), not outdated.
  assert.equal(runnerSkillsCheck(recordedSkills('list_outdated'), 'claude').status, 'missing')

  // Edited, unmanaged and newer global copies still load and are not outdated: present.
  const bare = checked(recordedSkills('list_global'))
  const edited: SkillsCheck = {
    ...bare,
    locations: bare.locations.map((l) =>
      l.runner === 'claude' && l.scope === 'global'
        ? {
            ...l,
            status:
              l.skill === 'dispatch-work'
                ? ('modified' as const)
                : l.skill === 'dispatch-plan'
                  ? ('unmanaged' as const)
                  : ('newer' as const)
          }
        : l
    )
  }
  assert.equal(runnerSkillsCheck(edited, 'claude').status, 'present')

  // Missing takes precedence over outdated: a missing skill won't load at all.
  const mixed: SkillsCheck = {
    ...bare,
    locations: bare.locations.map((l) => {
      if (l.runner !== 'claude' || l.scope !== 'global') return l
      if (l.skill === 'dispatch-plan') return { ...l, status: 'missing' as const, installedVersion: null }
      return { ...l, status: 'outdated' as const, installedVersion: '0.0.9' }
    })
  }
  const mixedRes = runnerSkillsCheck(mixed, 'claude')
  assert.equal(mixedRes.status, 'missing')
  if (mixedRes.status === 'missing') assert.deepEqual(mixedRes.missing, ['dispatch-plan'])

  assert.equal(runnerSkillsCheck(recordedSkills('old'), 'claude').status, 'unsupported')
  const unknownRunner = runnerSkillsCheck(recordedSkills('list_global'), 'antigravity')
  assert.equal(unknownRunner.status, 'unsupported')
  if (unknownRunner.status === 'unsupported') assert.match(unknownRunner.detail, /does not manage skills for antigravity/)
  assert.deepEqual(runnerSkillsCheck(recordedSkills('list_global'), 'opencode'), {
    status: 'present',
    runner: 'opencode',
    dispatchVersion: '0.1.0'
  })
  const opencodeMissing = runnerSkillsCheck(recordedSkills('list_none'), 'opencode')
  assert.equal(opencodeMissing.status, 'missing')
  if (opencodeMissing.status === 'missing') assert.equal(opencodeMissing.canInstall, false)

  const emptySkills = runnerSkillsCheck({ status: 'checked', dispatchVersion: '0.1.0', project: false, skills: [], locations: [] }, 'claude')
  assert.equal(emptySkills.status, 'error')
  const errCheck = runnerSkillsCheck({ status: 'error', error: { code: 'failed', command: 'dispatch skills list --json', message: 'boom' } }, 'claude')
  assert.deepEqual(errCheck, { status: 'error', runner: 'claude', message: 'boom' })
})

test('SetupReport carries per-runner skills status when dispatch is found, and omits it when missing', () => {
  const mixed = recordedReport({ skills: recordedSkills('list_claude_global') })
  assert.equal(mixed.runnerSkills?.claude.status, 'present')
  assert.equal(mixed.runnerSkills?.codex.status, 'missing')
  assert.equal(mixed.runnerSkills?.opencode.status, 'missing')
  const old = recordedReport({ skills: recordedSkills('list_outdated_global') })
  assert.equal(old.runnerSkills?.claude.status, 'outdated')
  const noDispatch = recordedReport({ dispatch: DISPATCH_MISSING, skills: null })
  assert.equal(noDispatch.runnerSkills, undefined)
})
