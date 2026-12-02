// AG-13: the brief waits until the agent is ready, and one lost at `input_accepted` is rechecked
// and sent once more, never twice. Replays Orca 1.4.278 / Antigravity output recorded for it
// (src/fixtures-brief.ts) through a scripted `orca` and a fake clock, so no test waits in real time.
import { assert, test } from 'orca/testing'
import {
  BRIEF_WAIT_S,
  classifyScreen,
  deliverBrief,
  OBSERVE_WAIT_S,
  READY_TIMEOUT_MS,
  safeToResend,
  waitForAgentReady,
  type Clock,
  type OrcaRunner
} from './brief-delivery.ts'
import type { RecordedRun } from './fixtures-actions.ts'
import { BRIEF_ORCA } from './fixtures-brief.ts'
import { RUN_ORCA } from './fixtures-run.ts'
import type { OrcaResult } from './orca-cli.ts'

const HANDLE = 'term_55b787f4-0329-4e0b-861c-66a1bd8d3acf'
/** The text typed in the recordings; tests put the brief's first line in its place. */
const TYPED = 'Reply with the single word ok. Do not run any tools.'
const BRIEF = [
  'You are antigravity, working on Dispatch task DE-01 in this Orca worktree.',
  '',
  'Task DE-01: Say hello',
  'Protocol:',
  '1. Read the task: dispatch show DE-01'
].join('\n')

/** A recorded run as `runOrca` answers it. */
function asResult(run: RecordedRun, swap: [string, string][] = []): OrcaResult<unknown> {
  const stdout = swap.reduce((s, [a, b]) => s.split(a).join(b), run.stdout)
  const doc = JSON.parse(stdout) as { ok: boolean; result?: unknown; error?: { code?: string; message?: string } }
  const command = ['orca', ...run.argv].join(' ')
  if (doc.ok) return { ok: true, value: doc.result }
  return { ok: false, error: { code: 'orca_failed', message: doc.error?.message ?? '', command, orcaCode: doc.error?.code } }
}

const screenOf = (run: RecordedRun, swap: [string, string][] = []) => {
  const r = asResult(run, swap)
  return r.ok ? ((r.value as { terminal: { tail: string[] } }).terminal.tail) : []
}

/**
 * Antigravity after a lost brief once sign-in has finished: `screen_brief_lost` (the refused
 * prompt and its error) with the signed-in footer of `screen_ready`. Composed from the two
 * recordings: the stalled sign-in never finished, so no single recording has both.
 */
function lostThenSignedIn(): RecordedRun {
  const footer = screenOf(BRIEF_ORCA.screen_ready).find((l) => l.includes('for shortcuts')) as string
  const doc = JSON.parse(BRIEF_ORCA.screen_brief_lost.stdout.split(TYPED).join(BRIEF.split('\n')[0]))
  doc.result.terminal.tail = (doc.result.terminal.tail as string[]).map((l) => (l.trim() === '? for shortcuts' ? footer : l))
  return { ...BRIEF_ORCA.screen_brief_lost, stdout: JSON.stringify(doc) }
}

type Kind = 'wait' | 'show' | 'screen' | 'send' | 'observe'
type Script = Partial<Record<Kind, (RecordedRun | OrcaResult<unknown>)[]>>

/**
 * A fake `orca` answering each kind of call from its own queue (the last answer repeats), and a
 * clock that moves only when the code sleeps or a call takes time: sends take 2 s, other calls 100 ms.
 */
function scripted(script: Script, start = 1796204660000) {
  let now = start
  const calls: string[][] = []
  const queues = Object.fromEntries(Object.entries(script).map(([k, v]) => [k, [...(v ?? [])]])) as Script
  const clock: Clock = {
    now: () => now,
    sleep: async (ms) => {
      now += ms
    }
  }
  const kindOf = (args: string[]): Kind | null => {
    if (args[0] !== 'terminal') return null
    if (args[1] === 'wait') return 'wait'
    if (args[1] === 'show') return 'show'
    if (args[1] === 'read' && args.includes('--screen')) return 'screen'
    if (args[1] === 'send') return args.includes('--retry-request') ? 'observe' : 'send'
    return null
  }
  const orca: OrcaRunner = async (args) => {
    calls.push(args)
    const kind = kindOf(args)
    now += kind === 'send' || kind === 'observe' ? 2_000 : 100
    const q = kind ? queues[kind] : undefined
    if (!q || q.length === 0) return { ok: false, error: { code: 'orca_failed', message: 'unscripted', command: args.join(' '), orcaCode: 'unknown_command' } }
    const next = q.length > 1 ? q.shift() : q[0]
    return next && 'argv' in next ? asResult(next) : (next as OrcaResult<unknown>)
  }
  return { orca, clock, calls, now: () => now, sends: () => calls.filter((c) => c[1] === 'send') }
}

test('the rendered screen tells starting, signing-in, dialogs and work apart from an agent ready for input', () => {
  const cases: [keyof typeof BRIEF_ORCA, string, string][] = [
    ['screen_launching', 'antigravity', 'launching'],
    ['screen_starting', 'antigravity', 'signing-in'],
    ['screen_ready', 'antigravity', 'ready'],
    ['screen_ready_notice', 'antigravity', 'ready'],
    ['screen_working', 'antigravity', 'busy'],
    ['screen_answered', 'antigravity', 'ready'],
    ['screen_trust_prompt', 'antigravity', 'dialog'],
    ['screen_sign_in_stalled', 'antigravity', 'signing-in'],
    ['screen_brief_lost', 'antigravity', 'signing-in'],
    // Without a sign of its own, any other agent's drawn screen counts once output is quiet.
    ['screen_starting', 'claude', 'ready'],
    ['screen_trust_prompt', 'claude', 'dialog']
  ]
  for (const [key, agent, want] of cases) assert.equal(classifyScreen(screenOf(BRIEF_ORCA[key]), agent), want, `${key} for ${agent}`)
})

test('only the screen counts: the stream and show\'s preview keep "Signing in..." after sign-in', async () => {
  assert.match(BRIEF_ORCA.read_stream_signed_in.stdout, /Signing in\.\.\./)
  assert.match(BRIEF_ORCA.show_signed_in.stdout, /Signing in\.\.\./)
  const s = scripted({ wait: [BRIEF_ORCA.wait_tui_idle], show: [BRIEF_ORCA.show_signed_in], screen: [BRIEF_ORCA.screen_ready] })
  const ready = await waitForAgentReady(HANDLE, 'antigravity', { orca: s.orca, clock: s.clock, budgetMs: READY_TIMEOUT_MS })
  assert.deepEqual([ready.ready, ready.state], [true, 'ready'])
  assert.deepEqual(s.calls[0], ['terminal', 'wait', '--terminal', HANDLE, '--for', 'tui-idle', '--timeout-ms', String(READY_TIMEOUT_MS - 500)])
  assert.deepEqual(s.calls.slice(1), [
    ['terminal', 'show', '--terminal', HANDLE],
    ['terminal', 'read', '--terminal', HANDLE, '--screen']
  ])
})

test('a starting Antigravity is waited for until it shows its model and its output is quiet', async () => {
  // The first look finds the input box drawn but no model yet; the next, the model, last drawn at …9209.
  const s = scripted(
    { wait: [BRIEF_ORCA.wait_tui_idle], show: [BRIEF_ORCA.show_starting, BRIEF_ORCA.show_signed_in], screen: [BRIEF_ORCA.screen_starting, BRIEF_ORCA.screen_ready] },
    1796204649250
  )
  const ready = await waitForAgentReady(HANDLE, 'antigravity', { orca: s.orca, clock: s.clock, budgetMs: READY_TIMEOUT_MS })
  assert.deepEqual([ready.ready, ready.state], [true, 'ready'])
  // Not before the last output (…9209) has been quiet for 1.5 s.
  assert.ok(s.now() >= 1796204649209 + 1_500, `ready at ${s.now()}`)
  assert.ok(ready.waitedMs < 10_000, `${ready.waitedMs} ms`)
})

test('a stalled sign-in is not ready although tui-idle is satisfied and its output is quiet; the wait is bounded', async () => {
  const s = scripted({ wait: [BRIEF_ORCA.wait_tui_idle_sign_in_stalled], show: [BRIEF_ORCA.show_sign_in_stalled], screen: [BRIEF_ORCA.screen_sign_in_stalled] }, 1796204990000)
  const ready = await waitForAgentReady(HANDLE, 'antigravity', { orca: s.orca, clock: s.clock, budgetMs: 8_000 })
  assert.deepEqual([ready.ready, ready.state], [false, 'signing-in'])
  assert.ok(ready.waitedMs >= 7_500 && ready.waitedMs <= 8_500, `${ready.waitedMs} ms`)
})

test('a trust dialog is not ready; a closed terminal is gone at once; a tui-idle timeout is not fatal', async () => {
  const dialog = scripted({ wait: [BRIEF_ORCA.wait_tui_idle], show: [BRIEF_ORCA.show_sign_in_stalled], screen: [BRIEF_ORCA.screen_trust_prompt] }, 1796204990000)
  assert.equal((await waitForAgentReady(HANDLE, 'antigravity', { orca: dialog.orca, clock: dialog.clock, budgetMs: 3_000 })).state, 'dialog')

  const gone = scripted({ wait: [BRIEF_ORCA.wait_tui_idle], show: [RUN_ORCA.terminal_show_closed] })
  const g = await waitForAgentReady(HANDLE, 'antigravity', { orca: gone.orca, clock: gone.clock, budgetMs: READY_TIMEOUT_MS })
  assert.deepEqual([g.ready, g.state], [false, 'gone'])
  assert.equal(gone.calls.length, 2, 'tui-idle and one show')

  const busyFirst = scripted({ wait: [BRIEF_ORCA.wait_tui_idle_timeout], show: [BRIEF_ORCA.show_signed_in], screen: [BRIEF_ORCA.screen_ready] })
  assert.equal((await waitForAgentReady(HANDLE, 'antigravity', { orca: busyFirst.orca, clock: busyFirst.clock, budgetMs: READY_TIMEOUT_MS })).ready, true)

  const noBudget = scripted({})
  const n = await waitForAgentReady(HANDLE, 'antigravity', { orca: noBudget.orca, clock: noBudget.clock, budgetMs: 0 })
  assert.deepEqual([n.ready, n.state, noBudget.calls.length], [false, 'unknown', 0])
})

test('a host without a rendered screen is judged by quiet output alone', async () => {
  const s = scripted({ wait: [BRIEF_ORCA.wait_tui_idle], show: [BRIEF_ORCA.show_signed_in], screen: [BRIEF_ORCA.read_stream_signed_in] })
  const ready = await waitForAgentReady(HANDLE, 'antigravity', { orca: s.orca, clock: s.clock, budgetMs: READY_TIMEOUT_MS })
  assert.deepEqual([ready.ready, ready.state, ready.lines], [true, 'unknown', null])
})

test('the brief is resent only when the screen does not hold it, or shows the agent refusing it', () => {
  const first: [string, string] = [TYPED, BRIEF.split('\n')[0]]
  assert.equal(safeToResend(screenOf(BRIEF_ORCA.screen_ready), BRIEF), true, 'not on screen')
  assert.equal(safeToResend(screenOf(BRIEF_ORCA.screen_typed_not_submitted, [first]), BRIEF), false, 'typed, waiting in the input')
  assert.equal(safeToResend(screenOf(BRIEF_ORCA.screen_answered, [first]), BRIEF), false, 'taken and answered')
  assert.equal(safeToResend(screenOf(BRIEF_ORCA.screen_brief_lost, [first]), BRIEF), true, 'refused: plan model not specified')
  assert.equal(safeToResend(['> [Pasted text #1 +12 lines]', '? for shortcuts'], BRIEF), false, 'a folded paste')
})

const ready = { wait: [BRIEF_ORCA.wait_tui_idle], show: [BRIEF_ORCA.show_signed_in], screen: [BRIEF_ORCA.screen_ready] }
const opts = (s: ReturnType<typeof scripted>, o: { agent?: string; resend?: boolean; left?: number } = {}) => ({
  handle: HANDLE,
  agent: o.agent ?? 'antigravity',
  text: BRIEF,
  orca: s.orca,
  clock: s.clock,
  deadline: s.now() + (o.left ?? 105_000),
  resend: o.resend ?? true,
  log: () => {}
})
const sendArgs = (waitS: number, retry?: string) => ['terminal', 'send', '--terminal', HANDLE, '--text', BRIEF, '--enter', '--wait-submit', String(waitS), ...(retry ? ['--retry-request', retry] : [])]

test('a ready agent gets the brief once, after the readiness check', async () => {
  const s = scripted({ ...ready, send: [BRIEF_ORCA.send_right_after_create] })
  const out = await deliverBrief(opts(s))
  assert.deepEqual(out, { ok: true, prompt: { delivery: 'supported', outcome: 'turn_started', confirmed: true, readiness: 'ready', resent: false } })
  assert.deepEqual(s.sends(), [sendArgs(BRIEF_WAIT_S)])
  assert.ok(s.calls.findIndex((c) => c[1] === 'send') > s.calls.findIndex((c) => c[1] === 'read'), 'the screen is read before the send')
})

test('input_accepted is rechecked with --retry-request, which confirms it without typing it again', async () => {
  const s = scripted({ ...ready, send: [BRIEF_ORCA.send_no_wait], observe: [BRIEF_ORCA.send_retry_observed] })
  const out = await deliverBrief(opts(s))
  assert.equal(out.ok && out.prompt.confirmed, true)
  assert.equal(out.ok && out.prompt.resent, false)
  assert.deepEqual(s.sends(), [sendArgs(BRIEF_WAIT_S), sendArgs(OBSERVE_WAIT_S, 'c19ae0c5-7232-4ace-8cd6-c1d4e560e062')])
})

test('a brief lost while Antigravity signed in is sent once more when it is ready, and the second is confirmed', async () => {
  const s = scripted({
    wait: [BRIEF_ORCA.wait_tui_idle],
    show: [BRIEF_ORCA.show_signed_in],
    // Ready before the first send; after it, the refused brief on screen with the agent signed in.
    screen: [BRIEF_ORCA.screen_ready, lostThenSignedIn()],
    send: [BRIEF_ORCA.send_no_wait, BRIEF_ORCA.send_right_after_create],
    observe: [RUN_ORCA.terminal_send_no_turn]
  })
  const out = await deliverBrief(opts(s))
  assert.deepEqual(out, { ok: true, prompt: { delivery: 'supported', outcome: 'turn_started', confirmed: true, readiness: 'ready', resent: true } })
  assert.deepEqual(s.sends(), [sendArgs(BRIEF_WAIT_S), sendArgs(OBSERVE_WAIT_S, 'c19ae0c5-7232-4ace-8cd6-c1d4e560e062'), sendArgs(20)])
})

test('a brief still in the agent\'s input or on its screen is never sent twice', async () => {
  const typed = { ...BRIEF_ORCA.screen_typed_not_submitted, stdout: BRIEF_ORCA.screen_typed_not_submitted.stdout.split(TYPED).join(BRIEF.split('\n')[0]) }
  const s = scripted({ ...ready, screen: [BRIEF_ORCA.screen_ready, typed], send: [BRIEF_ORCA.send_no_wait], observe: [RUN_ORCA.terminal_send_no_turn] })
  const out = await deliverBrief(opts(s, { agent: 'claude' }))
  assert.deepEqual(out, { ok: true, prompt: { delivery: 'supported', outcome: 'input_accepted', confirmed: false, readiness: 'ready', resent: false } })
  assert.equal(s.sends().filter((c) => !c.includes('--retry-request')).length, 1)
})

test('an agent that does not become ready again keeps the brief unconfirmed, sent once', async () => {
  const s = scripted({
    wait: [BRIEF_ORCA.wait_tui_idle],
    show: [BRIEF_ORCA.show_signed_in, BRIEF_ORCA.show_signed_in, BRIEF_ORCA.show_brief_lost],
    screen: [BRIEF_ORCA.screen_ready, BRIEF_ORCA.screen_brief_lost],
    send: [BRIEF_ORCA.send_no_wait],
    observe: [RUN_ORCA.terminal_send_no_turn]
  })
  const out = await deliverBrief(opts(s))
  assert.deepEqual(out.ok && [out.prompt.confirmed, out.prompt.readiness, out.prompt.resent], [false, 'signing-in', false])
  assert.equal(s.sends().filter((c) => !c.includes('--retry-request')).length, 1)
})

test('Send brief again (resend: false) never sends a second time on its own', async () => {
  const s = scripted({ ...ready, screen: [BRIEF_ORCA.screen_ready, lostThenSignedIn()], send: [BRIEF_ORCA.send_no_wait], observe: [RUN_ORCA.terminal_send_no_turn] })
  const out = await deliverBrief(opts(s, { resend: false }))
  assert.equal(out.ok && out.prompt.confirmed, false)
  assert.deepEqual(s.sends().map((c) => c.includes('--retry-request')), [false, true])
})

test('a refused first send is answered as an error for the caller to check the terminal', async () => {
  const s = scripted({ ...ready, send: [BRIEF_ORCA.send_sign_in_stalled] })
  const out = await deliverBrief(opts(s))
  assert.equal(out.ok, false)
  if (out.ok) return
  assert.deepEqual([out.error.orcaCode, out.readiness], ['agent_prompt_blocked', 'ready'])
  assert.equal(s.sends().length, 1)
})

test('with little time left the readiness wait is skipped and every wait is cut to fit the deadline', async () => {
  const s = scripted({ ...ready, send: [BRIEF_ORCA.send_no_wait], observe: [RUN_ORCA.terminal_send_no_turn] })
  const deadline = s.now() + 18_000
  const out = await deliverBrief({ ...opts(s), deadline })
  assert.equal(out.ok && out.prompt.readiness, 'unknown')
  assert.ok(!s.calls.some((c) => c[1] !== 'send'), 'no readiness check: no time for one')
  const [first, observe, ...rest] = s.sends()
  assert.equal(first.at(-1), '3', 'the first send waits 3 s, not 25, leaving time for the live check')
  assert.deepEqual(observe?.slice(-3), ['5', '--retry-request', 'c19ae0c5-7232-4ace-8cd6-c1d4e560e062'])
  assert.deepEqual(rest, [], 'no time for a resend')
  assert.ok(s.now() <= deadline, `${s.now() - deadline} ms past the deadline`)
})
