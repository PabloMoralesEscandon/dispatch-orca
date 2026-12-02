// Handing a launched agent its brief once it is ready for input (AG-13, issue #61). Orca starts the
// agent in the worktree's first tab and answers before the agent CLI has finished starting: an
// Antigravity that is still signing in shows its input box, takes the pasted brief and loses it on
// Enter ("failed to construct executor: plan model not specified"), so `orca terminal send` stops
// at `input_accepted` and no turn starts (src/fixtures-brief.ts). So:
// 1. wait, within a bound, until the agent is ready: `orca terminal wait --for tui-idle`, then
//    `orca terminal show` (connected, `lastOutputAt`) and `orca terminal read --screen` until the
//    rendered screen shows no sign-in, dialog or working agent and the output has been quiet for
//    QUIET_MS. The accumulated stream (and `show`'s preview) keeps "Signing in..." long after
//    sign-in ends, so only the rendered screen is read;
// 2. send the brief with `--enter --wait-submit`;
// 3. when Orca saw only `input_accepted`: observe the same request again with `--retry-request`
//    (Orca never types it twice), and if no turn started, wait until the agent is ready again and
//    send it once more only when the screen does not show it, or shows Antigravity refusing it.
//    Never more than one resend; anything still unconfirmed stays "brief not confirmed" (AG-10).
// Only `orca terminal` calls: no task state is read or changed here (ADR 0003).
import type { OrcaError, OrcaResult } from './orca-cli.ts'
import { BRIEF_TURN_STARTED, parseBriefSend } from './run-plan.ts'

export type OrcaRunner = (args: string[], timeoutMs?: number) => Promise<OrcaResult<unknown>>
export type Clock = { now: () => number; sleep: (ms: number) => Promise<void> }
export const realClock: Clock = { now: () => Date.now(), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }

/** How long `--wait-submit` waits for the first send to start a turn, and the CLI's margin past it. */
export const BRIEF_WAIT_S = 25
export const CALL_MARGIN_MS = 10_000
/** The longest wait for the agent to be ready before the first send. */
export const READY_TIMEOUT_MS = 30_000
/** The longest wait for it to be ready again before a resend. */
export const RECHECK_READY_MS = 20_000
/** `--retry-request … --wait-submit` on the first send: watching it, never typing it again. */
export const OBSERVE_WAIT_S = 5
export const RESEND_WAIT_S = 20
/** A resend needs at least this long to wait for its turn; with less time left there is none. */
export const MIN_RESEND_WAIT_S = 5
/** Output must have stopped this long: a spinner ("Signing in...", "Generating...") keeps writing. */
export const QUIET_MS = 1_500
export const POLL_MS = 500
/** Each `terminal show` / `terminal read` while polling. */
export const PROBE_TIMEOUT_MS = 5_000
/** Kept for the caller's live check after a refused send. */
export const LIVE_CHECK_TIMEOUT_MS = 5_000

/**
 * What the rendered screen says about the agent. `launching`: only the shell line, the agent has
 * not drawn yet; `signing-in`: a sign-in message, or an Antigravity without its model yet;
 * `dialog`: a trust or choice dialog waits for a person; `busy`: the agent is working.
 */
export type ScreenState = 'ready' | 'launching' | 'signing-in' | 'dialog' | 'busy'
/** `gone`: the terminal closed or the agent exited; `unknown`: Orca could not show the screen. */
export type Readiness = ScreenState | 'gone' | 'unknown'

const SIGN_IN = /signing in|not signed in|please (sign|log) in|sign in to continue|log in to continue|authenticating/i
const DIALOG = /do you trust|trust this folder|↑\/↓ navigate|enter to confirm|· enter confirm/i
const BUSY = /generating\.\.\.|esc to cancel|esc to interrupt/i
/**
 * Antigravity draws its input box before it has signed in, then adds the model to the header and
 * to the "? for shortcuts" footer (`Gemini 4 Neon · xhigh`) once it has. Without it, a prompt is lost.
 */
const ANTIGRAVITY_SIGNED_IN = /for shortcuts\s.*\S\s·\s\S/
/**
 * How an agent says it refused a prompt it was given too early, matched on squashed text. Only
 * known refusals: an agent that took the brief may well say "error" in its answer.
 */
const REFUSED = /failedtoconstructexecutor|planmodelnotspecified|notsignedin|please(sign|log)in/i

export function classifyScreen(lines: readonly string[], agent: string): ScreenState {
  const text = lines.join('\n')
  if (SIGN_IN.test(text)) return 'signing-in'
  if (DIALOG.test(text)) return 'dialog'
  if (BUSY.test(text)) return 'busy'
  if (lines.filter((l) => l.trim() !== '').length <= 1) return 'launching'
  if (agent === 'antigravity' && !ANTIGRAVITY_SIGNED_IN.test(text)) return 'signing-in'
  return 'ready'
}

/** Whitespace and box drawing removed, so a line the screen wrapped still matches. */
function squash(s: string): string {
  return s.replace(/[\s─-╿]+/g, '')
}

/** The brief's first line, squashed (`You are <agent>, working on Dispatch task <id> …`). */
function opening(text: string): string {
  return squash(text.split('\n').find((l) => l.trim() !== '') ?? '').slice(0, 80)
}

/**
 * Where the brief shows on screen, as the squashed screen and the offset just past its first
 * line; null when it does not. A paste the agent folded (`[Pasted text …]`) counts as shown.
 */
function briefOnScreen(lines: readonly string[], text: string): { screen: string; end: number } | null {
  const screen = squash(lines.join('\n'))
  const first = opening(text)
  const at = first ? screen.lastIndexOf(first) : -1
  if (at >= 0) return { screen, end: at + first.length }
  const pasted = screen.search(/\[Pastedtext/i)
  return pasted >= 0 ? { screen, end: pasted } : null
}

/**
 * True when sending `text` again could not type it twice: the screen does not show it, or shows it
 * followed by the agent's refusal (a lost prompt, `screen_brief_lost`).
 */
export function safeToResend(lines: readonly string[], text: string): boolean {
  const shown = briefOnScreen(lines, text)
  return shown === null || REFUSED.test(shown.screen.slice(shown.end))
}

export type ReadyCheck = {
  ready: boolean
  /** What the last look saw; `ready` only together with quiet output. */
  state: Readiness
  /** The last rendered screen, or null when Orca gave none. */
  lines: string[] | null
  waitedMs: number
}

const GONE = new Set(['terminal_handle_stale', 'terminal_not_found', 'terminal_not_writable'])
const isGone = (e: OrcaError) => e.orcaCode !== undefined && GONE.has(e.orcaCode)

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** One look at the terminal: `terminal show` for whether it lives and when it last wrote, `read --screen` for what it shows. */
async function probe(handle: string, orca: OrcaRunner): Promise<{ gone: boolean; lastOutputAt: number | null; lines: string[] | null }> {
  const shown = await orca(['terminal', 'show', '--terminal', handle], PROBE_TIMEOUT_MS)
  if (!shown.ok && isGone(shown.error)) return { gone: true, lastOutputAt: null, lines: null }
  const t = shown.ok && isObject(shown.value) && isObject(shown.value.terminal) ? shown.value.terminal : null
  if (t && t.connected === false) return { gone: true, lastOutputAt: null, lines: null }
  const lastOutputAt = t && typeof t.lastOutputAt === 'number' && Number.isFinite(t.lastOutputAt) ? t.lastOutputAt : null
  const read = await orca(['terminal', 'read', '--terminal', handle, '--screen'], PROBE_TIMEOUT_MS)
  if (!read.ok) return { gone: isGone(read.error), lastOutputAt, lines: null }
  const r = isObject(read.value) && isObject(read.value.terminal) ? read.value.terminal : {}
  if (r.status === 'exited') return { gone: true, lastOutputAt, lines: null }
  // Only a rendered screen: the accumulated stream keeps old "Signing in..." lines.
  const tail = Array.isArray(r.tail) ? r.tail.filter((l): l is string => typeof l === 'string') : []
  return { gone: false, lastOutputAt, lines: r.source === 'screen' ? tail : null }
}

/**
 * Waits at most `budgetMs` for the agent in `handle` to be ready for input: Orca's tui-idle first,
 * then the screen and output as above. A host that cannot render the screen is judged by quiet
 * output alone. With no budget left it answers at once, not ready.
 */
export async function waitForAgentReady(
  handle: string,
  agent: string,
  { orca, clock, budgetMs }: { orca: OrcaRunner; clock: Clock; budgetMs: number }
): Promise<ReadyCheck> {
  const start = clock.now()
  const deadline = start + Math.max(0, budgetMs)
  const answer = (ready: boolean, state: Readiness, lines: string[] | null): ReadyCheck => ({ ready, state, lines, waitedMs: clock.now() - start })
  if (budgetMs <= 0) return answer(false, 'unknown', null)
  // Orca's own signal returns as soon as the TUI settles; a stalled sign-in settles too, so it is only the first step.
  const idleMs = Math.floor(budgetMs - POLL_MS)
  if (idleMs >= POLL_MS) {
    const idle = await orca(['terminal', 'wait', '--terminal', handle, '--for', 'tui-idle', '--timeout-ms', String(idleMs)], idleMs + CALL_MARGIN_MS)
    if (!idle.ok && isGone(idle.error)) return answer(false, 'gone', null)
  }
  let key: string | null = null
  let since = clock.now()
  for (;;) {
    const look = await probe(handle, orca)
    if (look.gone) return answer(false, 'gone', look.lines)
    const now = clock.now()
    const state: Readiness = look.lines ? classifyScreen(look.lines, agent) : 'unknown'
    const k = look.lastOutputAt !== null ? String(look.lastOutputAt) : look.lines ? look.lines.join('\n') : null
    if (k === null || k !== key) {
      key = k
      since = now
    }
    const quiet = (k !== null && now - since >= QUIET_MS) || (look.lastOutputAt !== null && now >= look.lastOutputAt + QUIET_MS)
    if (quiet && (state === 'ready' || (state === 'unknown' && look.lastOutputAt !== null))) return answer(true, state, look.lines)
    if (deadline - clock.now() < POLL_MS) return answer(false, state, look.lines)
    await clock.sleep(POLL_MS)
  }
}

/** How the brief went, as `AgentRun.prompt` keeps it. */
export type BriefPrompt = {
  delivery: string | null
  outcome: string | null
  confirmed: boolean
  /** What the readiness check saw before the (last) send: `ready`, or why it stopped waiting. */
  readiness: Readiness
  /** True when the brief was sent a second time after the first was lost. */
  resent: boolean
}

export type BriefDelivery = { ok: true; prompt: BriefPrompt } | { ok: false; error: OrcaError; readiness: Readiness }

export type DeliverOptions = {
  handle: string
  agent: string
  text: string
  orca: OrcaRunner
  clock: Clock
  /** Unix ms by which every call has finished (the panel's request has a hard cap). */
  deadline: number
  /** False for "Send brief again": the person chose to send it, so there is no automatic second send. */
  resend: boolean
  log: (message: string) => void
}

export function briefSendArgs(handle: string, text: string, waitS: number, retry?: string): string[] {
  return ['terminal', 'send', '--terminal', handle, '--text', text, '--enter', '--wait-submit', String(waitS), ...(retry ? ['--retry-request', retry] : [])]
}

/** `result.send.prompt.requestId` of a send, the id `--retry-request` observes it by. */
export function briefRequestId(result: unknown): string | null {
  const send = isObject(result) && isObject(result.send) ? result.send : {}
  const prompt = isObject(send.prompt) ? send.prompt : {}
  return typeof prompt.requestId === 'string' && prompt.requestId !== '' ? prompt.requestId : null
}

/** `capS` seconds, or fewer so the call and its margin end within `msLeft`. */
function waitWithin(capS: number, msLeft: number): number {
  return Math.min(capS, Math.floor((msLeft - CALL_MARGIN_MS) / 1000))
}

export async function deliverBrief(o: DeliverOptions): Promise<BriefDelivery> {
  const { handle, agent, text, orca, clock, log } = o
  const left = () => o.deadline - clock.now()
  const send = (waitS: number, retry?: string) => orca(briefSendArgs(handle, text, waitS, retry), waitS * 1000 + CALL_MARGIN_MS)

  const first = await waitForAgentReady(handle, agent, {
    orca,
    clock,
    budgetMs: Math.min(READY_TIMEOUT_MS, left() - (BRIEF_WAIT_S * 1000 + CALL_MARGIN_MS + LIVE_CHECK_TIMEOUT_MS))
  })
  log(first.ready ? `${agent} in ${handle} is ready after ${first.waitedMs} ms` : `${agent} in ${handle} is not ready after ${first.waitedMs} ms (${first.state}); sending the brief anyway`)
  const sent = await send(Math.max(1, waitWithin(BRIEF_WAIT_S, left() - LIVE_CHECK_TIMEOUT_MS)))
  if (!sent.ok) return { ok: false, error: sent.error, readiness: first.state }
  const b = parseBriefSend(sent.value)
  const prompt: BriefPrompt = { delivery: b.observation, outcome: b.stage, confirmed: b.confirmed, readiness: first.state, resent: false }
  const id = briefRequestId(sent.value)
  if (b.confirmed || b.stage !== 'input_accepted' || !id) return { ok: true, prompt }

  // Typed, but no turn seen. Watch the same request a little longer: this never types it again.
  const observeS = waitWithin(OBSERVE_WAIT_S, left())
  if (observeS >= 1) {
    const seen = await send(observeS, id)
    if (seen.ok && parseBriefSend(seen.value).confirmed) {
      log(`${agent} in ${handle} started a turn on the brief after ${BRIEF_TURN_STARTED} was rechecked`)
      return { ok: true, prompt: { ...prompt, outcome: BRIEF_TURN_STARTED, confirmed: true } }
    }
    if (!seen.ok) log(`rechecking the brief in ${handle} failed: ${seen.error.orcaCode ?? seen.error.code}`)
  }
  if (!o.resend) return { ok: true, prompt }

  // Lost (an agent still signing in drops it) or just slow: send again only to a ready agent whose screen does not hold it.
  const again = await waitForAgentReady(handle, agent, { orca, clock, budgetMs: Math.min(RECHECK_READY_MS, left() - (MIN_RESEND_WAIT_S * 1000 + CALL_MARGIN_MS)) })
  if (!again.ready || !again.lines) {
    log(`the brief in ${handle} stays unconfirmed: ${agent} is not ready to take it again (${again.state})`)
    return { ok: true, prompt: { ...prompt, readiness: again.state } }
  }
  if (!safeToResend(again.lines, text)) {
    log(`the brief in ${handle} stays unconfirmed: it shows on ${agent}'s screen, so it is not sent twice`)
    return { ok: true, prompt: { ...prompt, readiness: again.state } }
  }
  const resendS = waitWithin(RESEND_WAIT_S, left())
  if (resendS < MIN_RESEND_WAIT_S) return { ok: true, prompt: { ...prompt, readiness: again.state } }
  log(`sending the brief to ${agent} in ${handle} again: the first one was lost`)
  const second = await send(resendS)
  if (!second.ok) return { ok: true, prompt: { ...prompt, outcome: second.error.orcaCode ?? second.error.code, readiness: again.state, resent: true } }
  const b2 = parseBriefSend(second.value)
  return { ok: true, prompt: { delivery: b2.observation, outcome: b2.stage, confirmed: b2.confirmed, readiness: again.state, resent: true } }
}

/** Why "Send brief again" did not reach the agent, in words the run's note shows. */
export function sendBriefError(error: { code: string; message: string; orcaCode?: string; command?: string }, agent: string): { code: string; message: string; command?: string; detail?: string } {
  const name = agent.trim() || 'The agent'
  const code = error.orcaCode ?? error.code
  const base = { code, command: error.command, detail: error.message }
  switch (code) {
    case 'terminal_not_writable':
    case 'terminal_handle_stale':
    case 'terminal_not_found':
      return { ...base, message: `${name}'s terminal is closed, so the brief was not sent.` }
    case 'agent_prompt_blocked':
      return { ...base, message: `${name} is showing a permission or trust prompt. Open its terminal and answer it, then send the brief again.` }
    default:
      return { ...base, message: `Could not send ${name} its brief: ${error.message}` }
  }
}
