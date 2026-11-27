// What happens when an agent needs attention (AG-04, DO-08, ADR 0003): which progress changes
// raise a desktop notification and what it says, and the "send back" nudge typed into a
// did-not-finish agent's terminal with `orca terminal send`. Pure: no `orca` or Node imports, so
// tests run these rules directly. Nothing here changes task state: Finish stays a Dispatch command
// the person runs from the panel, and sending back only types text to the agent.
import { normalizeWorktreePath, type TrackedRun } from './agent-events.ts'
import { flagDisplay, hintDisplay } from './agent-progress.ts'
import type { AgentFlag, AgentProgress, ViewError } from './protocol.ts'

/** What `notifications.show` gets. */
export type AttentionNotice = { title: string; body: string }

/**
 * The notification for a matched `agent.status.changed`, or null. Only entering `needs-attention`
 * (`blocked`, `waiting`, `outcome: failure`) notifies: a `blocked` that turns `waiting` is still the
 * same call for attention, and repeats were dropped before this. `prev` is the run's progress
 * before the event; a record from another terminal (an earlier run of the task) does not count.
 */
export function statusNotice(prev: AgentProgress | null | undefined, next: AgentProgress): AttentionNotice | null {
  if (next.hint !== 'needs-attention') return null
  const before = prev && prev.terminal === next.terminal ? prev.hint : null
  if (before === 'needs-attention') return null
  const shown = hintDisplay(next)
  return { title: `${next.taskId}: agent needs attention`, body: shown?.summary ?? `${who(next)} needs attention.` }
}

/**
 * The notification for a health-check flag (AG-03), or null: once when `dead`, `stalled` or
 * `did-not-finish` is raised or changes to another flag, never when it clears or stays.
 */
export function flagNotice(previousFlag: AgentFlag | null, next: AgentProgress): AttentionNotice | null {
  const flag = next.check?.flag ?? null
  if (!flag || flag === previousFlag) return null
  const shown = flagDisplay(next)
  if (!shown) return null
  const body = flag === 'did-not-finish' ? `${shown.summary} Finish it or send the agent back from the Dispatch panel.` : shown.summary
  return { title: `${next.taskId}: ${shown.label}`, body }
}

/** How long `orca terminal send --wait-submit` waits for the agent to start a turn on the nudge. */
export const SEND_BACK_WAIT_S = 15
/** The whole `orca terminal send` call, a little past the wait. */
export const SEND_BACK_TIMEOUT_MS = 25_000

/**
 * The nudge typed into an agent that went idle with its task still `doing`: one line, so no
 * newline submits half of it. It names the board directory and the agent's own actor, as the
 * brief does, so the agent finishes the task the Dispatch way rather than the panel doing it.
 */
export function sendBackText({ id, agent, dir }: { id: string; agent: string; dir: string }): string {
  const actor = agent.trim() || 'agent'
  return (
    `Dispatch task ${id} is still doing, but you stopped. Carry on with it. ` +
    `When the work is done and committed, run from ${dir}: dispatch commit add ${id} <sha> --actor ${actor}, ` +
    `then dispatch finish ${id} --actor ${actor}. If you cannot go on, say what is blocking you.`
  )
}

/**
 * The stored run a send-back for task `id` on board `dir` types into: the newest run that covers
 * the task (its own, or a `--sequence` it is part of). With `assignedTo` (the task's assignee from
 * `dispatch show`), runs by another agent are skipped, as the board's hints skip them.
 */
export function sendBackRun(dir: string, id: string, runs: readonly TrackedRun[], assignedTo?: string | null): TrackedRun | null {
  const want = normalizeWorktreePath(dir)
  let best: TrackedRun | null = null
  for (const run of runs) {
    if (normalizeWorktreePath(run.dir) !== want) continue
    if (run.taskId !== id && !run.tasks.includes(id)) continue
    if (assignedTo && run.agent && run.agent !== assignedTo) continue
    if (!best || run.startedAt > best.startedAt || (run.startedAt === best.startedAt && run.taskId === id)) best = run
  }
  return best
}

/** Why a send-back did not reach the agent, in words the inspector shows. */
export function sendBackError(error: { code: string; message: string; orcaCode?: string; command?: string; detail?: string }, agent: string): ViewError {
  const name = agent.trim() || 'The agent'
  const code = error.orcaCode ?? error.code
  const base = { code, command: error.command, detail: error.detail ?? error.message }
  switch (code) {
    case 'terminal_not_writable':
    case 'terminal_handle_stale':
    case 'terminal_not_found':
      return { ...base, message: `${name}'s terminal is closed, so nothing was sent. Start the task again or finish it.` }
    case 'agent_prompt_blocked':
      return { ...base, message: `${name} is showing a permission or trust prompt. Open its terminal and answer it, then send it back again.` }
    default:
      return { ...base, message: `Could not send ${name} back: ${error.message}` }
  }
}

function who(p: Pick<AgentProgress, 'agent'>): string {
  return p.agent.trim() || 'The agent'
}
