// AG-15: the review callback's rules (src/review-callback.ts), against the recipients recorded from
// Orca 1.4.278 (src/fixtures-review-callback.ts).
import { assert, test } from 'orca/testing'
import { parseTerminalListOutput } from './agent-health.ts'
import { REVIEW_ORCA, REVIEW_TERMINAL_HANDLE } from './fixtures-review-callback.ts'
import {
  callbackLiveness,
  checkReviewCallback,
  parseStoredCallbacks,
  pruneCallbacks,
  REVIEW_CALLBACKS_LIMIT,
  REVIEW_LABEL_LIMIT,
  reviewAddressKind,
  reviewCallbackKey,
  reviewRecipients,
  withCallback
} from './review-callback.ts'

const toOf = (name: string) => {
  const argv = REVIEW_ORCA[name].argv
  return argv[argv.indexOf('--to') + 1]
}

test('a handle from orca terminal list is a terminal address', () => {
  const out = JSON.parse(REVIEW_ORCA.terminal_list.stdout) as { result: { terminals: { handle: string }[] } }
  const handles = out.result.terminals.map((t) => t.handle)
  assert.deepEqual(handles, [REVIEW_TERMINAL_HANDLE])
  assert.equal(reviewAddressKind(handles[0]), 'terminal')
})

test('the run:, dispatch: and bot: forms orchestration send takes are recipients too', () => {
  assert.equal(reviewAddressKind(toOf('send_stale_handle')), 'terminal')
  assert.equal(reviewAddressKind(toOf('send_missing_run')), 'run')
  assert.equal(reviewAddressKind(toOf('send_missing_dispatch')), 'dispatch')
  assert.equal(reviewAddressKind(toOf('send_missing_bot')), 'bot')
})

test('free text is refused, though Orca itself takes it as --to', () => {
  const free = toOf('send_free_text')
  assert.equal(free, 'not a handle')
  assert.match(REVIEW_ORCA.send_free_text.stdout, /terminal_not_found/, 'Orca only failed because nothing has that name')
  for (const bad of [
    free,
    '',
    'term_',
    'term_abc; rm -rf ~',
    'term_abc def',
    '$(whoami)',
    '--to=term_abc',
    '-term_abc',
    '@all',
    '@worktree:abc',
    'run:',
    'run: x',
    'dispatch:-x',
    'bot:a b',
    'orca_session_id:abc',
    'term_abc\n',
    `term_${'a'.repeat(101)}`,
    'TERM_abc',
    42,
    null,
    undefined
  ])
    assert.equal(reviewAddressKind(bad), null, JSON.stringify(bad))
})

test('a callback needs a recipient and a one-line label, trimmed', () => {
  assert.deepEqual(checkReviewCallback({ to: REVIEW_TERMINAL_HANDLE, label: '  claude in claude-MV-10 ' }), {
    ok: true,
    value: { to: REVIEW_TERMINAL_HANDLE, label: 'claude in claude-MV-10' }
  })
  assert.deepEqual(checkReviewCallback({ to: 'run:run_123', label: 'Orchestrator', extra: 1 }), {
    ok: true,
    value: { to: 'run:run_123', label: 'Orchestrator' }
  })
  const refused = (raw: unknown) => {
    const r = checkReviewCallback(raw)
    assert.equal(r.ok, false, JSON.stringify(raw))
    return r.ok ? '' : r.message
  }
  assert.match(refused({ to: 'not a handle', label: 'x' }), /Not an Orca recipient: "not a handle"/)
  assert.match(refused({ to: REVIEW_TERMINAL_HANDLE }), /needs a label/)
  assert.match(refused({ to: REVIEW_TERMINAL_HANDLE, label: '   ' }), /needs a label/)
  assert.match(refused({ to: REVIEW_TERMINAL_HANDLE, label: 'a\nb' }), /one line/)
  assert.match(refused({ to: REVIEW_TERMINAL_HANDLE, label: 'x'.repeat(REVIEW_LABEL_LIMIT + 1) }), /at most/)
  assert.equal(checkReviewCallback({ to: REVIEW_TERMINAL_HANDLE, label: 'é'.repeat(REVIEW_LABEL_LIMIT) }).ok, true, 'counted in characters')
  refused(null)
  refused([REVIEW_TERMINAL_HANDLE, 'x'])
  refused('term_abc')
})

test('stored callbacks are read defensively', () => {
  const key = reviewCallbackKey('/b', 'DE-01')
  assert.equal(key, '/b\nDE-01')
  assert.deepEqual(
    parseStoredCallbacks({
      [key]: { to: 'term_a', label: 'claude' },
      '/b\nDE-02': { to: 'echo hi', label: 'bad' },
      '/b\nDE-03': { to: 'term_b' },
      'no-newline': { to: 'term_c', label: 'x' }
    }),
    { [key]: { to: 'term_a', label: 'claude' } }
  )
  assert.deepEqual(parseStoredCallbacks(undefined), {})
  assert.deepEqual(parseStoredCallbacks([]), {})
})

test('setting moves a callback to the newest place and keeps at most the limit', () => {
  const a = { to: 'term_a', label: 'A' }
  const b = { to: 'term_b', label: 'B' }
  const once = withCallback({ '/b\nDE-01': a, '/b\nDE-02': b }, '/b\nDE-01', b)
  assert.deepEqual(Object.keys(once), ['/b\nDE-02', '/b\nDE-01'])
  assert.deepEqual(once['/b\nDE-01'], b)

  let many: Record<string, { to: string; label: string }> = {}
  for (let i = 0; i <= REVIEW_CALLBACKS_LIMIT; i++) many = withCallback(many, `/b\nT-${i}`, a)
  assert.equal(Object.keys(many).length, REVIEW_CALLBACKS_LIMIT)
  assert.equal('/b\nT-0' in many, false, 'the oldest goes first')
})

test("pruning drops only deleted tasks' callbacks on that board", () => {
  const cb = { to: 'term_a', label: 'A' }
  const stored = { '/b\nDE-01': cb, '/b\nDE-09': cb, '/b2\nDE-09': cb, '/b/sub\nDE-09': cb }
  assert.deepEqual(pruneCallbacks(stored, '/b', ['DE-01', 'DE-02']), { '/b\nDE-01': cb, '/b2\nDE-09': cb, '/b/sub\nDE-09': cb })
  assert.equal(pruneCallbacks(stored, '/b2', ['DE-09']), null, 'nothing to drop')
  assert.deepEqual(stored['/b\nDE-09'], cb, 'the input is left as it was')
})

/** The recorded `orca terminal list` terminals, with `extra` records added after them. */
function listed(...extra: Record<string, unknown>[]) {
  const doc = JSON.parse(REVIEW_ORCA.terminal_list.stdout) as { result: { terminals: Record<string, unknown>[] } }
  const base = doc.result.terminals[0]
  doc.result.terminals.push(...extra.map((e) => ({ ...base, ...e })))
  const probe = parseTerminalListOutput(JSON.stringify(doc))
  assert.equal(probe.kind, 'ok')
  return probe.kind === 'ok' ? probe.terminals : []
}

test('BP-06: the recorded agent terminal is offered as a recipient with its agent, worktree and title', () => {
  assert.deepEqual(reviewRecipients(listed()), [
    { to: REVIEW_TERMINAL_HANDLE, agent: 'claude', worktree: 'claude-DE-01', title: 'Review callback storage for AG-15', label: 'claude in claude-DE-01' }
  ])
})

test('BP-06: shells, closed, orphaned and repeated terminals are not offered; the rest sort by agent', () => {
  const recipients = reviewRecipients(
    listed(
      { handle: 'term_shell', agentIdentity: null, title: 'Terminal 1' },
      { handle: 'term_closed', connected: false },
      { handle: 'term_orphan', orphaned: true },
      { handle: REVIEW_TERMINAL_HANDLE },
      { handle: 'term_codex', agentIdentity: 'codex', worktreePath: null, worktreeId: 'repo::/work/x/codex-BP-01/', title: 'Line\nbreak' },
      { handle: 'term_aider', agentIdentity: 'aider', worktreePath: '/work/repo/' + 'w'.repeat(90) }
    )
  )
  assert.deepEqual(recipients.map((r) => r.to), ['term_aider', REVIEW_TERMINAL_HANDLE, 'term_codex'])
  const codex = recipients[2]
  assert.equal(codex.worktree, 'codex-BP-01', 'from the worktree id when Orca gives no path')
  assert.equal(codex.title, 'Line break', 'one line')
  const aider = recipients[0]
  assert.equal([...aider.label].length, REVIEW_LABEL_LIMIT, 'the label fits the stored limit')
  assert.ok(aider.label.endsWith('…'))
  assert.equal(checkReviewCallback({ to: aider.to, label: aider.label }).ok, true, 'every recipient can be stored as offered')
})

test('BP-06: a terminal callback the complete live list lacks is stale; others cannot be judged', () => {
  const recipients = reviewRecipients(listed())
  const live = { to: REVIEW_TERMINAL_HANDLE, label: 'claude in claude-DE-01' }
  const gone = { to: toOf('send_stale_handle'), label: 'claude in claude-OLD' }
  assert.equal(callbackLiveness(null, { recipients, complete: true }), 'user')
  assert.equal(callbackLiveness(live, { recipients, complete: true }), 'live')
  assert.equal(callbackLiveness(gone, { recipients, complete: true }), 'stale')
  assert.equal(callbackLiveness(gone, { recipients, complete: false }), 'unknown', 'a cut list may hold it')
  assert.equal(callbackLiveness(gone, null), 'unknown', 'not listed yet')
  assert.equal(callbackLiveness({ to: toOf('send_missing_run'), label: 'Orchestrator' }, { recipients, complete: true }), 'unknown', 'not a terminal')
})
