// DO-07: the pure parts of a run: names, the --external id, the brief, and reading the orca
// CLI's recorded output (src/fixtures-run.ts).
import { assert, test } from 'orca/testing'
import { RUN_ORCA } from './fixtures-run.ts'
import {
  agentBrief,
  BOARD_NOTE_FILES,
  boardFilePath,
  BRIEF_DESCRIPTION_LIMIT,
  externalIdFor,
  BRIEF_TURN_STARTED,
  parseBriefSend,
  parseCreatedAgent,
  parseCreatedWorktree,
  preRunSkillsDecision,
  runSkillsHint,
  runWorktreeName,
  shellQuote,
  type BriefInput
} from './run-plan.ts'
import { dispatchCommand } from './run-task.ts'

const REPO = '2095c085-d1ae-479e-b9f7-d66d2d4c40bf'
const result = (name: string) => (JSON.parse(RUN_ORCA[name].stdout) as { result: unknown }).result

test('the worktree is named <harness id>-<task>', () => {
  assert.equal(runWorktreeName('codex', 'DE-12'), 'codex-DE-12')
  assert.equal(runWorktreeName('claude-agent-teams', 'DE-12'), 'claude-agent-teams-DE-12')
})

test('the external id is orca:<worktree id>, or Orca\'s identity key when the id does not fit Dispatch', () => {
  const id = `${REPO}::/Users/me/orca/workspaces/repo/claude-DE-01`
  const key = 'wt2:local:5673bfa4-82b4-4d1c-bab0-3e7f725c23c6'
  assert.equal(externalIdFor({ id, identityKey: key }), `orca:${id}`)
  assert.equal(externalIdFor({ id: `${REPO}::/Users/Jo Smith/orca/claude-DE-01`, identityKey: key }), `orca:${key}`, 'a space')
  assert.equal(externalIdFor({ id: `${REPO}::/${'x'.repeat(170)}`, identityKey: key }), `orca:${key}`, 'over 200 characters')
  assert.equal(externalIdFor({ id: `${REPO}::/a b`, identityKey: null }), null, 'neither fits: adopt without one')
})

test('shell quoting leaves plain words and paths alone', () => {
  assert.equal(shellQuote('/Users/me/orca/board'), '/Users/me/orca/board')
  assert.equal(shellQuote('/Users/Jo Smith/board'), "'/Users/Jo Smith/board'")
  assert.equal(shellQuote("it's"), `'it'\\''s'`)
  assert.equal(dispatchCommand('dispatch'), 'dispatch')
  assert.equal(dispatchCommand(' '), 'dispatch')
  assert.ok(dispatchCommand('~/bin/dispatch').endsWith('/bin/dispatch') && !dispatchCommand('~/bin/dispatch').startsWith('~'), '~ is expanded')
})

const BASE: BriefInput = {
  agent: 'codex',
  task: { id: 'DE-02', title: 'Parse the board', description: 'Read dispatch.json.', issue: null },
  dispatch: 'dispatch',
  boardDir: '/Users/Jo Smith/board',
  worktree: { path: '/w/codex-DE-02', branch: 'codex-DE-02' },
  next: [],
  reviewGate: null
}

test('the brief is self-contained: task, place, and the protocol with the agent as actor', () => {
  const b = agentBrief(BASE)
  for (const part of [
    'You are codex, working on Dispatch task DE-02',
    'Task DE-02: Parse the board',
    'Read dispatch.json.',
    "Run every dispatch command below as: cd '/Users/Jo Smith/board' && dispatch <command>",
    'Worktree: /w/codex-DE-02, branch codex-DE-02',
    'already started and assigned to you (actor "codex")',
    'Commit on branch codex-DE-02. Do not push, and do not open a pull request.',
    'dispatch commit add DE-02 <sha> --actor codex',
    '5. Finish: dispatch finish DE-02 --actor codex',
    'stop and wait for the user',
    'Dispatch rules (always):',
    'Change workflow state only with dispatch commands.',
    'Never read or edit dispatch.json',
    'Pass --actor codex on every dispatch command that changes something.',
    'Leave any task you create proposed, and never ready or review (accept) a task yourself: that is for the user.'
  ])
    assert.ok(b.includes(part), `has: ${part}`)
  assert.ok(!b.includes('AGENTS.md') && !b.includes('CLAUDE.md'), 'a board without notes: neither file is named')
  assert.ok(!b.includes('GitHub issue'), 'no issue, no issue line')
  assert.ok(!b.includes('Sequence'), 'one task, no sequence')
  assert.ok(!b.includes('Dispatch skills:'), 'without skills, no skills section')
  assert.ok(!b.includes('dispatch-work'), 'without skills, does not point to dispatch-work')
  assert.ok(!b.includes('dispatch-plan'), 'without skills, does not point to dispatch-plan')
  assert.equal(agentBrief({ ...BASE, skills: false }), b, 'skills: false matches omitted skills')
})

test('the brief links the issue, cuts a long description, and says when there is none', () => {
  const issue = { repo: 'acme/widgets', number: 7, url: 'https://github.com/acme/widgets/issues/7' }
  assert.ok(agentBrief({ ...BASE, task: { ...BASE.task, issue } }).includes('GitHub issue: acme/widgets#7 (https://github.com/acme/widgets/issues/7)'))
  const long = agentBrief({ ...BASE, task: { ...BASE.task, description: 'x'.repeat(BRIEF_DESCRIPTION_LIMIT + 50) } })
  assert.ok(long.includes(`${'x'.repeat(BRIEF_DESCRIPTION_LIMIT)}… (cut: dispatch show DE-02 prints all of it)`))
  assert.ok(!long.includes('x'.repeat(BRIEF_DESCRIPTION_LIMIT + 1)))
  assert.ok(agentBrief({ ...BASE, task: { ...BASE.task, description: '  ' } }).includes('Description:\n(none)'))
})

test('the critical rules are in every brief: with or without skills, cut description and sequence too', () => {
  const long = agentBrief({ ...BASE, task: { ...BASE.task, description: 'x'.repeat(BRIEF_DESCRIPTION_LIMIT + 50) } })
  const longSkills = agentBrief({ ...BASE, skills: true, task: { ...BASE.task, description: 'x'.repeat(BRIEF_DESCRIPTION_LIMIT + 50) } })
  const seq = agentBrief({ ...BASE, next: [{ id: 'DE-03', title: 'Seq B' }], reviewGate: null })
  const seqSkills = agentBrief({ ...BASE, skills: true, next: [{ id: 'DE-03', title: 'Seq B' }], reviewGate: null })
  for (const b of [long, longSkills, seq, seqSkills]) {
    assert.ok(b.includes('Change workflow state only with dispatch commands.'), 'CLI-only rule')
    assert.ok(b.includes('Never read or edit dispatch.json'), 'dispatch.json rule')
    assert.ok(b.includes('Pass --actor codex'), 'actor rule')
    assert.ok(!b.includes('AGENTS.md'), 'no AGENTS.md when the board has none')
  }
  for (const b of [long, seq]) assert.ok(b.includes('Leave any task you create proposed'), 'rules-only: the task-creation rule is inline')
  for (const b of [longSkills, seqSkills])
    assert.ok(b.includes("The dispatch-work and dispatch-plan skills hold Dispatch's full rules"), 'skills: the full rules are in the skills')
  assert.ok(longSkills.includes(`${'x'.repeat(BRIEF_DESCRIPTION_LIMIT)}… (cut: dispatch show DE-02 prints all of it)`), 'skills brief still cuts long description first')
  assert.ok(!longSkills.includes('x'.repeat(BRIEF_DESCRIPTION_LIMIT + 1)))
  assert.ok(longSkills.includes('dispatch-work'), 'skills brief keeps dispatch-work after a cut description')
  assert.ok(longSkills.includes('dispatch-plan'), 'skills brief keeps dispatch-plan after a cut description')
})

test("the board's AGENTS.md or CLAUDE.md is named only when the board has it (AG-14)", () => {
  const note = (files: string) => `The board's own notes for agents are in ${files}.`
  for (const skills of [false, true]) {
    const agents = agentBrief({ ...BASE, skills, boardFiles: ['AGENTS.md'] })
    assert.ok(agents.includes(`${note('/Users/Jo Smith/board/AGENTS.md')} Read it before planning or creating tasks or groups.`), `AGENTS.md (skills ${skills})`)
    assert.ok(!agents.includes('CLAUDE.md'))
    const claude = agentBrief({ ...BASE, skills, boardFiles: ['CLAUDE.md'] })
    assert.ok(claude.includes(note('/Users/Jo Smith/board/CLAUDE.md')), `CLAUDE.md (skills ${skills})`)
    assert.ok(!claude.includes('AGENTS.md'))
    const both = agentBrief({ ...BASE, skills, boardFiles: ['CLAUDE.md', 'AGENTS.md'] })
    assert.ok(both.includes(`${note('/Users/Jo Smith/board/AGENTS.md and /Users/Jo Smith/board/CLAUDE.md')} Read them before`), `both, in order (skills ${skills})`)
    assert.equal(agentBrief({ ...BASE, skills, boardFiles: [] }), agentBrief({ ...BASE, skills }), 'no files matches omitted boardFiles')
    assert.equal(agentBrief({ ...BASE, skills, boardFiles: ['README.md'] }), agentBrief({ ...BASE, skills }), 'other files are not named')
  }
  assert.ok(agentBrief({ ...BASE, boardDir: '/b/', boardFiles: ['AGENTS.md'] }).includes('notes for agents are in /b/AGENTS.md.'), 'no doubled slash')
  assert.equal(boardFilePath('/Users/Jo Smith/board', 'CLAUDE.md'), '/Users/Jo Smith/board/CLAUDE.md')
  assert.deepEqual([...BOARD_NOTE_FILES], ['AGENTS.md', 'CLAUDE.md'])
})

test('with skills installed, the brief points to dispatch-work and dispatch-plan and drops the protocol they cover', () => {
  const without = agentBrief(BASE)
  const b = agentBrief({ ...BASE, skills: true })
  for (const part of [
    'You are codex, working on Dispatch task DE-02',
    'Task DE-02: Parse the board',
    'Read dispatch.json.',
    'Worktree: /w/codex-DE-02, branch codex-DE-02. Make every change here. Do not push, and do not open a pull request.',
    "Run every dispatch command as: cd '/Users/Jo Smith/board' && dispatch <command>",
    'This worktree is already adopted, and DE-02 is already started and assigned to you (actor "codex").',
    'Do not run dispatch start for DE-02, and do not create or adopt another workspace.',
    'Dispatch skills:',
    'Use the dispatch-work skill for this task.',
    'Use the dispatch-plan skill before planning or creating tasks.',
    'Dispatch rules (always):',
    'Change workflow state only with dispatch commands.',
    'Never read or edit dispatch.json',
    'Pass --actor codex on every dispatch command that changes something.',
    "The dispatch-work and dispatch-plan skills hold Dispatch's full rules: follow them."
  ])
    assert.ok(b.includes(part), `has: ${part}`)
  for (const dropped of [
    'Protocol:',
    '1. Read the task:',
    'Leave any task you create proposed',
    'dispatch commit add',
    'dispatch finish',
    'If finish says the task needs review'
  ])
    assert.ok(!b.includes(dropped), `drops what dispatch-work covers: ${dropped}`)
  assert.ok(b.length < without.length, 'skills brief is shorter than the rules-only brief')
  assert.ok(!b.includes('GitHub issue'), 'no issue, no issue line')
  assert.ok(!b.includes('Sequence'), 'one task, no sequence')
})

test('a sequence brief with skills keeps the chain and review gate, points to dispatch-work, and drops the sequence protocol', () => {
  const seqInput = { ...BASE, next: [{ id: 'DE-03', title: 'Seq B' }, { id: 'DE-04', title: 'Seq C' }], reviewGate: 'DE-04' }
  const without = agentBrief(seqInput)
  const b = agentBrief({ ...seqInput, skills: true })
  for (const part of [
    'Sequence: this worktree covers DE-02 → DE-03 → DE-04; DE-04 needs review.',
    '- DE-03: Seq B',
    '- DE-04: Seq C',
    'Use the dispatch-work skill to work through this sequence.',
    'Use the dispatch-plan skill before planning or creating tasks.',
    'Do not push, and do not open a pull request.',
    "The dispatch-work and dispatch-plan skills hold Dispatch's full rules"
  ])
    assert.ok(b.includes(part), `has: ${part}`)
  for (const dropped of [
    'Do them in order, on this branch, one commit each.',
    'After finishing a task, start the next one:',
    'dispatch start <id>',
    'Stop when finish says a task needs review',
    'Protocol'
  ])
    assert.ok(!b.includes(dropped), `drops what dispatch-work covers: ${dropped}`)
  assert.ok(b.length < without.length, 'skills sequence brief is shorter than rules-only sequence brief')
  const noGate = agentBrief({ ...seqInput, reviewGate: null, skills: true })
  assert.ok(noGate.includes('Sequence: this worktree covers DE-02 → DE-03 → DE-04.\n- DE-03: Seq B'))
  assert.ok(!noGate.includes('needs review'))
})

test('a sequence brief names the chain, the review stop and how to start each next task', () => {
  const b = agentBrief({ ...BASE, next: [{ id: 'DE-03', title: 'Seq B' }, { id: 'DE-04', title: 'Seq C' }], reviewGate: 'DE-04' })
  for (const part of [
    'this worktree covers DE-02 → DE-03 → DE-04; DE-04 needs review',
    '- DE-03: Seq B',
    'dispatch start <id> --actor codex',
    'Protocol (for DE-02, then for each next task with its own id):'
  ])
    assert.ok(b.includes(part), `has: ${part}`)
})

test('recorded orca worktree create output gives the id, path, branch, name and identity key', () => {
  assert.deepEqual(parseCreatedWorktree(result('worktree_create_reference')), {
    id: `${REPO}::/work/workspaces/repo/claude-DE-01`,
    path: '/work/workspaces/repo/claude-DE-01',
    branch: 'claude-DE-01',
    name: 'claude-DE-01',
    identityKey: 'wt2:local:5673bfa4-82b4-4d1c-bab0-3e7f725c23c6'
  })
  for (const bad of [null, {}, { worktree: { id: '', path: '/x' } }, { worktree: { id: 'x' } }]) assert.equal(parseCreatedWorktree(bad), null)
})

test('recorded orca worktree create --agent output gives the worktree and the agent\'s first-tab terminal', () => {
  const created = result('worktree_create_agent')
  assert.deepEqual(parseCreatedWorktree(created), {
    id: `${REPO}::/work/workspaces/repo/claude-DE-01`,
    path: '/work/workspaces/repo/claude-DE-01',
    branch: 'claude-DE-01',
    name: 'claude-DE-01',
    identityKey: 'wt2:local:4a6e9ade-5624-4840-bd26-433ac9eae17c'
  })
  assert.deepEqual(parseCreatedAgent(created), { kind: 'terminal', handle: 'term_2f56262d-b95b-4973-b10e-299e564090d8' })
  // An older host answers only the handle; a create without --agent answers neither.
  assert.deepEqual(parseCreatedAgent({ agentTerminalHandle: 'term_x' }), { kind: 'terminal', handle: 'term_x' })
  assert.deepEqual(parseCreatedAgent(result('worktree_create_reference')), { kind: null, handle: null })
  assert.deepEqual(parseCreatedAgent({ launch: { outcome: { kind: 'chat' } } }), { kind: 'chat', handle: null })
  assert.deepEqual(parseCreatedAgent(null), { kind: null, handle: null })
})

test('recorded orca terminal send output: only a started turn confirms the brief', () => {
  assert.deepEqual(parseBriefSend(result('terminal_send_brief')), { stage: BRIEF_TURN_STARTED, observation: 'supported', confirmed: true })
  assert.deepEqual(parseBriefSend(result('terminal_send_no_turn')), { stage: 'input_accepted', observation: 'supported', confirmed: false })
  assert.equal(parseBriefSend({ send: { accepted: false, prompt: { stages: ["turn_started"] } } }).confirmed, false, 'never confirmed unless accepted')
  assert.deepEqual(parseBriefSend(null), { stage: null, observation: null, confirmed: false })
})

test('recorded Orca 1.4.278 antigravity launch and brief send confirm turn_started and preserve prefixed branch (AG-11)', () => {
  const created = result('worktree_create_antigravity')
  assert.deepEqual(parseCreatedWorktree(created), {
    id: `${REPO}::/work/workspaces/repo/antigravity-DE-01`,
    path: '/work/workspaces/repo/antigravity-DE-01',
    branch: 'PabloMoralesEscandon/antigravity-DE-01',
    name: 'antigravity-DE-01',
    identityKey: 'wt2:local:99332c43-af37-4e94-b38a-2ced621f4623'
  })
  assert.deepEqual(parseCreatedAgent(created), { kind: 'terminal', handle: 'term_7523f9ad-13e0-4cf7-9966-080b9a63e86a' })
  assert.deepEqual(parseBriefSend(result('terminal_send_antigravity')), {
    stage: BRIEF_TURN_STARTED,
    observation: 'supported',
    confirmed: true
  })
})

test('preRunSkillsDecision: present launches with skills; missing and outdated prompt; unsupported and error fall back to rules-only with warning', () => {
  assert.deepEqual(preRunSkillsDecision({ status: 'present', runner: 'claude', dispatchVersion: '0.1.0' }, 'DE-01'), {
    kind: 'launch',
    skills: true,
    warning: null
  })

  const missingAll = preRunSkillsDecision(
    {
      status: 'missing',
      runner: 'claude',
      missing: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
      projectOnly: [],
      allSkills: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
      dispatchVersion: '0.1.0'
    },
    'DE-01'
  )
  assert.equal(missingAll.kind, 'prompt')
  if (missingAll.kind === 'prompt') {
    assert.equal(missingAll.action, 'install')
    assert.equal(missingAll.canInstall, true)
    assert.equal(missingAll.command, 'dispatch skills install --global --runner claude')
    assert.equal(missingAll.title, 'Dispatch skills are missing for claude')
    assert.equal(missingAll.message, 'The Dispatch skills are not installed globally for claude.')
    assert.match(missingAll.consequence, /rules-only brief/)
    assert.ok(missingAll.consequence.includes("Dispatch's critical rules") && !missingAll.consequence.includes('AGENTS.md'), 'the rules-only brief is not described as AGENTS.md (AG-14)')
    assert.equal(missingAll.fixLabel, 'Install skills and run')
    assert.equal(missingAll.anywayLabel, 'Run without skills')
    assert.equal(missingAll.anywaySkills, false)
    assert.match(missingAll.anywayWarning, /rules-only brief.*not installed globally for claude/)
  }

  const boardOnly = preRunSkillsDecision(
    {
      status: 'missing',
      runner: 'codex',
      missing: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
      projectOnly: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
      allSkills: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
      dispatchVersion: '0.1.0'
    },
    'DE-01'
  )
  assert.equal(boardOnly.kind, 'prompt')
  if (boardOnly.kind === 'prompt') {
    assert.equal(boardOnly.title, 'Dispatch skills for codex are in the board only')
    assert.match(boardOnly.message, /installed in the board only; agents started in Orca worktrees outside it won’t see them/)
    assert.equal(boardOnly.anywaySkills, false)
    assert.match(boardOnly.anywayWarning, /in the board only, not installed globally/)
  }

  const partial = preRunSkillsDecision(
    {
      status: 'missing',
      runner: 'claude',
      missing: ['dispatch-plan', 'dispatch-work'],
      projectOnly: ['dispatch-plan'],
      allSkills: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
      dispatchVersion: '0.1.0'
    },
    'DE-01'
  )
  assert.equal(partial.kind, 'prompt')
  if (partial.kind === 'prompt') {
    assert.match(partial.message, /^The dispatch-plan and dispatch-work skills are not installed globally for claude \(dispatch-plan is in the board only/)
  }

  const outdated = preRunSkillsDecision(
    {
      status: 'outdated',
      runner: 'codex',
      outdated: [
        { skill: 'dispatch-plan', installedVersion: '0.0.9' },
        { skill: 'dispatch-work', installedVersion: '0.0.9' }
      ],
      dispatchVersion: '0.1.0'
    },
    'DE-01'
  )
  assert.equal(outdated.kind, 'prompt')
  if (outdated.kind === 'prompt') {
    assert.equal(outdated.action, 'update')
    assert.equal(outdated.title, 'Dispatch skills for codex are outdated')
    assert.equal(outdated.message, 'The global dispatch-plan and dispatch-work for codex are older than dispatch 0.1.0 (installed by 0.0.9).')
    assert.equal(outdated.fixLabel, 'Update skills and run')
    assert.equal(outdated.anywayLabel, 'Run anyway')
    assert.equal(outdated.anywaySkills, true, 'outdated global skills still load in the runner')
    assert.equal(outdated.anywayWarning, 'Launched with outdated Dispatch skills for codex (installed by 0.0.9; dispatch is 0.1.0).')
  }

  const opencodeMissing = preRunSkillsDecision(
    {
      status: 'missing',
      runner: 'opencode',
      missing: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
      projectOnly: [],
      allSkills: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
      dispatchVersion: '0.1.0',
      canInstall: false
    },
    'DE-01'
  )
  assert.equal(opencodeMissing.kind, 'prompt')
  if (opencodeMissing.kind === 'prompt') {
    assert.equal(opencodeMissing.canInstall, false)
    assert.equal(opencodeMissing.command, 'dispatch skills install --global --runner opencode')
  }

  const unsupported = preRunSkillsDecision({ status: 'unsupported', runner: 'claude', detail: 'This dispatch build has no skills command.' }, 'DE-01')
  assert.deepEqual(unsupported, {
    kind: 'launch',
    skills: false,
    warning: 'Launched with the rules-only brief: This dispatch build has no skills command.'
  })

  const failed = preRunSkillsDecision({ status: 'error', runner: 'claude', message: 'timed out' }, 'DE-01')
  assert.deepEqual(failed, {
    kind: 'launch',
    skills: false,
    warning: 'Launched with the rules-only brief: could not check Dispatch skills (timed out).'
  })
})

test('runSkillsHint: silent when present, null or error; warns when missing, outdated or unsupported', () => {
  assert.equal(runSkillsHint(null), null)
  assert.equal(runSkillsHint({ status: 'present', runner: 'claude', dispatchVersion: '0.1.0' }), null)
  assert.equal(runSkillsHint({ status: 'error', runner: 'claude', message: 'boom' }), null)
  assert.match(
    runSkillsHint({
      status: 'missing',
      runner: 'codex',
      missing: ['dispatch-work'],
      projectOnly: ['dispatch-work'],
      allSkills: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
      dispatchVersion: '0.1.0'
    }) ?? '',
    /^The dispatch-work skill for codex is in the board only; worktrees won’t see it\./
  )
  assert.match(
    runSkillsHint({
      status: 'missing',
      runner: 'codex',
      missing: ['dispatch-work'],
      projectOnly: [],
      allSkills: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
      dispatchVersion: '0.1.0'
    }) ?? '',
    /^The dispatch-work skill is not installed globally for codex\./
  )
  assert.match(
    runSkillsHint({
      status: 'outdated',
      runner: 'claude',
      outdated: [{ skill: 'dispatch-work', installedVersion: '0.0.9' }],
      dispatchVersion: '0.1.0'
    }) ?? '',
    /older than dispatch 0\.1\.0 \(installed by 0\.0\.9\)/
  )
  assert.match(
    runSkillsHint({
      status: 'missing',
      runner: 'opencode',
      missing: ['dispatch-work'],
      projectOnly: [],
      allSkills: ['dispatch-board', 'dispatch-plan', 'dispatch-work'],
      dispatchVersion: '0.1.0',
      canInstall: false
    }) ?? '',
    /show the install command/
  )
  assert.match(
    runSkillsHint({ status: 'unsupported', runner: 'claude', detail: 'This dispatch build has no skills command.' }) ?? '',
    /rules-only brief/
  )
})
