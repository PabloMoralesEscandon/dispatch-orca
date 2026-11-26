// DO-07: the pure parts of a run: agents, names, the --external id, the brief, and reading the orca
// CLI's recorded output (src/fixtures-run.ts).
import { assert, test } from 'orca/testing'
import { RUN_ORCA } from './fixtures-run.ts'
import {
  agentBrief,
  boardAgentsPath,
  BRIEF_DESCRIPTION_LIMIT,
  externalIdFor,
  isRunAgent,
  BRIEF_TURN_STARTED,
  parseBriefSend,
  parseCreatedAgent,
  parseCreatedWorktree,
  RUN_AGENTS,
  runWorktreeName,
  shellQuote,
  type BriefInput
} from './run-plan.ts'
import { dispatchCommand } from './run-task.ts'

const REPO = '2095c085-d1ae-479e-b9f7-d66d2d4c40bf'
const result = (name: string) => (JSON.parse(RUN_ORCA[name].stdout) as { result: unknown }).result

test('claude and codex are offered; anything else is not an agent', () => {
  assert.deepEqual([...RUN_AGENTS], ['claude', 'codex'])
  assert.ok(isRunAgent('codex'))
  for (const v of ['gemini', '', 'Claude', null, 1]) assert.equal(isRunAgent(v), false, String(v))
  assert.equal(runWorktreeName('codex', 'DE-12'), 'codex-DE-12')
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
    "The board's full rules are in /Users/Jo Smith/board/AGENTS.md. Read it before planning or creating tasks"
  ])
    assert.ok(b.includes(part), `has: ${part}`)
  assert.ok(!b.includes('GitHub issue'), 'no issue, no issue line')
  assert.ok(!b.includes('Sequence'), 'one task, no sequence')
})

test('the brief links the issue, cuts a long description, and says when there is none', () => {
  const issue = { repo: 'acme/widgets', number: 7, url: 'https://github.com/acme/widgets/issues/7' }
  assert.ok(agentBrief({ ...BASE, task: { ...BASE.task, issue } }).includes('GitHub issue: acme/widgets#7 (https://github.com/acme/widgets/issues/7)'))
  const long = agentBrief({ ...BASE, task: { ...BASE.task, description: 'x'.repeat(BRIEF_DESCRIPTION_LIMIT + 50) } })
  assert.ok(long.includes(`${'x'.repeat(BRIEF_DESCRIPTION_LIMIT)}… (cut: dispatch show DE-02 prints all of it)`))
  assert.ok(!long.includes('x'.repeat(BRIEF_DESCRIPTION_LIMIT + 1)))
  assert.ok(agentBrief({ ...BASE, task: { ...BASE.task, description: '  ' } }).includes('Description:\n(none)'))
})

test('the rules and the AGENTS.md path are in every brief: a cut description and a sequence too', () => {
  const rules = "The board's full rules are in /Users/Jo Smith/board/AGENTS.md."
  const long = agentBrief({ ...BASE, task: { ...BASE.task, description: 'x'.repeat(BRIEF_DESCRIPTION_LIMIT + 50) } })
  const seq = agentBrief({ ...BASE, next: [{ id: 'DE-03', title: 'Seq B' }], reviewGate: null })
  for (const b of [long, seq]) {
    assert.ok(b.includes(rules), 'AGENTS.md path')
    assert.ok(b.includes('Never read or edit dispatch.json'), 'dispatch.json rule')
    assert.ok(b.includes('Pass --actor codex'), 'actor rule')
  }
  assert.ok(agentBrief({ ...BASE, boardDir: '/b/' }).includes('rules are in /b/AGENTS.md.'), 'no doubled slash')
  assert.equal(boardAgentsPath('/Users/Jo Smith/board'), '/Users/Jo Smith/board/AGENTS.md')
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
