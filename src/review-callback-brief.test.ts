// AG-16 (issue #76): the step the brief gets when a task has a review callback. The command it
// gives is checked against `orca orchestration send` as Orca 1.4.278 ran it (REVIEW_SEND in
// src/fixtures-review-callback.ts): filled in the way the brief says, it is the argv Orca accepted.
import { assert, test } from 'orca/testing'
import { REVIEW_SEND, REVIEW_SEND_FROM } from './fixtures-review-callback.ts'
import { agentBrief, reviewCallbackSection, reviewSendCommand, withReviewCallbacks, type BriefInput } from './run-plan.ts'
import { briefCallbackSection } from './run-task.ts'

const ME = 'term_2f56262d-b95b-4973-b10e-299e564090d8'
const REVIEWER = 'term_a85a89a3-88d0-46bb-9f86-9343e67df4b1'

const input = (o: Partial<BriefInput> = {}): BriefInput => ({
  agent: 'claude',
  task: { id: 'DE-01', title: 'Say hello', description: 'Add hello.txt.', issue: null },
  dispatch: 'dispatch',
  boardDir: '/work/board',
  worktree: { path: '/work/workspaces/repo/claude-DE-01', branch: 'claude-DE-01' },
  next: [],
  reviewGate: null,
  ...o
})

/** Splits a command line the way a POSIX shell does for plain words and "double-quoted" text without `$`, backquotes or backslashes. */
function words(line: string): string[] {
  const out: string[] = []
  for (const m of line.matchAll(/"([^"$`\\]*)"|([^\s"]+)/g)) out.push(m[1] ?? m[2])
  return out
}

test('no callback: no step, and the brief is unchanged (rules-only and skills)', () => {
  assert.equal(reviewCallbackSection({ terminal: ME, branch: 'claude-DE-01', callbacks: [] }), '')
  assert.equal(briefCallbackSection({ terminal: ME, branch: 'claude-DE-01', tasks: ['DE-01'], callbacks: { 'DE-02': { to: REVIEWER, label: 'x' } } }), '', "another task's callback is not this run's")
  for (const skills of [false, true]) {
    const brief = agentBrief(input({ skills }))
    assert.equal(withReviewCallbacks(brief, ''), brief)
  }
})

test('a callback adds the exact send, with the agent\'s own terminal as --from, then waiting for the reply', () => {
  const section = reviewCallbackSection({ terminal: ME, branch: 'claude-DE-01', callbacks: [{ taskId: 'DE-01', to: REVIEWER, label: 'claude in claude-MV-10' }] })
  assert.equal(
    section,
    [
      '',
      'Review callback (instead of waiting for the user):',
      '- After dispatch finish DE-01 (whether it goes to review or done), tell claude in claude-MV-10 by running exactly:',
      `  orca orchestration send --to ${REVIEWER} --from ${ME} --subject "DE-01 ready for review" --task-id DE-01 --body "<summary>; branch claude-DE-01; commit <sha>; checks: <checks run>"`,
      '  In the body, on one line, replace each <…>: <summary> with what you changed, <sha> with the commit (git rev-parse HEAD), <checks run> with the checks you ran and their results.',
      `  Then stop and wait for claude in claude-MV-10's reply: orca orchestration check --terminal ${ME} --wait`,
      '- If the send fails (for example terminal_not_found or terminal_handle_stale: the recipient is closed or gone), say so in this terminal with the error, do not send it anywhere else, and wait for the user.',
      '- Sending or waiting never changes the task: change workflow state only with dispatch commands, as above.'
    ].join('\n')
  )
  // The same step closes the rules-only and the skills brief.
  for (const skills of [false, true]) {
    const brief = agentBrief(input({ skills }))
    assert.equal(withReviewCallbacks(brief, section), `${brief}\n${section}`)
  }
})

test('the command, filled in as the brief says, is the send Orca 1.4.278 delivered; a gone recipient is the error the brief names', () => {
  const recorded = REVIEW_SEND.ok_text
  assert.equal(recorded.code, 0)
  assert.match(recorded.stdout, /^messageId=msg_/)
  const command = reviewSendCommand({ to: REVIEW_SEND_FROM, from: REVIEW_SEND_FROM, taskId: 'AG-16', branch: 'claude-AG-16' })
  const argv = words(command)
  assert.deepEqual(argv.slice(0, 1), ['orca'])
  const filled = argv.slice(1).map((w) => (w.startsWith('<summary>') ? 'fixture probe: summary, branch, commit sha, checks run' : w))
  assert.deepEqual(filled, recorded.argv, 'same flags, same order, same values')
  // A recipient that is gone: Orca exits 1 and says why on stderr; the brief names that code.
  const stale = REVIEW_SEND.stale_to
  assert.equal(stale.code, 1)
  assert.match(stale.stderr, /^error: terminal_not_found: /)
  const section = reviewCallbackSection({ terminal: ME, branch: 'b', callbacks: [{ taskId: 'DE-01', to: REVIEWER, label: 'R' }] })
  assert.ok(section.includes('If the send fails (for example terminal_not_found'))
  // A wrong --from is not refused (the reply would go nowhere): the brief writes the real one in.
  assert.equal(REVIEW_SEND.stale_from.code, 0)
  assert.ok(section.includes(`--from ${ME} `))
})

test('a sequence gets one send per task with a callback, in the run\'s order; a branch unsafe in quotes is left for the agent', () => {
  const section = briefCallbackSection({
    terminal: ME,
    branch: 'claude-DE-03',
    tasks: ['DE-03', 'DE-04', 'DE-05'],
    callbacks: { 'DE-05': { to: 'run:run_42', label: 'Orchestrator' }, 'DE-03': { to: REVIEWER, label: 'Reviewer' } }
  })
  const sends = section.split('\n').filter((l) => l.includes('orca orchestration send'))
  assert.deepEqual(
    sends.map((l) => words(l.trim()).slice(3, 9)),
    [
      ['--to', REVIEWER, '--from', ME, '--subject', 'DE-03 ready for review'],
      ['--to', 'run:run_42', '--from', ME, '--subject', 'DE-05 ready for review']
    ]
  )
  assert.ok(!section.includes('DE-04'), 'a task without a callback gets no step')
  assert.ok(section.includes("wait for Reviewer's reply") && section.includes("wait for Orchestrator's reply"))
  assert.equal(section.split('\n').filter((l) => l === '  Act on what the reply asks before you go on to the next task in the sequence.').length, 2, 'a sequence acts on each reply before going on')
  assert.ok(
    !briefCallbackSection({ terminal: ME, branch: 'b', tasks: ['DE-01'], callbacks: { 'DE-01': { to: REVIEWER, label: 'R' } } }).includes('next task'),
    'a single task has no next one'
  )
  assert.ok(reviewSendCommand({ to: REVIEWER, from: ME, taskId: 'DE-01', branch: 'me/$(x)' }).includes('branch <branch>;'))
  assert.ok(reviewSendCommand({ to: REVIEWER, from: ME, taskId: 'DE-01', branch: 'PabloMoralesEscandon/claude-DE-01' }).includes('branch PabloMoralesEscandon/claude-DE-01;'))
})
