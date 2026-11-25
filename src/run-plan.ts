// The pure parts of "Run with agent" (DO-07, ADR 0010): which agents are offered, the worktree's
// name, the `--external` id Dispatch stores, the brief the agent gets, and reading what the orca
// CLI printed. No Node imports, so the panel and the tests use the same rules as the worker.
import { issueRef } from './actions.ts'
import type { IssueLink } from './protocol.ts'

/**
 * The agents offered. Orca 1.4.256 has no command that lists the agent kinds it can launch
 * (`agents.list` is the running agents of the focused workspace; `account list` is accounts), so
 * the list is the two the ticket names. Orca refuses an unknown one with `invalid_argument`.
 */
export const RUN_AGENTS = ['claude', 'codex'] as const
export type RunAgent = (typeof RUN_AGENTS)[number]

export function isRunAgent(v: unknown): v is RunAgent {
  return typeof v === 'string' && (RUN_AGENTS as readonly string[]).includes(v)
}

/** `claude-DE-01`: the Orca worktree (and, by Orca's default, branch) name for a task's run. */
export function runWorktreeName(agent: string, taskId: string): string {
  return `${agent}-${taskId}`
}

/** Dispatch's `--external <tool>:<id>` id part: 1–200 printable ASCII characters, no spaces. */
const EXTERNAL_ID = /^[\x21-\x7e]{1,200}$/

/**
 * `orca:<worktree id>` (`<repo id>::<path>`), the id the orca CLI and events use. A path with a
 * space, or one long enough to push the id past 200 characters, does not fit Dispatch's rule; then
 * Orca's identity key (`wt2:local:<instance>`, also a worktree selector) is used. Null when neither
 * fits: the workspace is adopted without one, and found by its path (ADR 0003).
 */
export function externalIdFor(worktree: { id: string; identityKey: string | null }): string | null {
  if (EXTERNAL_ID.test(worktree.id)) return `orca:${worktree.id}`
  if (worktree.identityKey && EXTERNAL_ID.test(worktree.identityKey)) return `orca:${worktree.identityKey}`
  return null
}

/** Quotes for a POSIX shell only when needed, so the usual `dispatch` and plain paths read as typed. */
export function shellQuote(s: string): string {
  return /^[A-Za-z0-9_@%+=:,./~-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`
}

/**
 * The board's AGENTS.md: Dispatch's full rules for agents. The worktree lives in Orca's workspaces
 * folder, outside the board directory, so the agent's own CLAUDE.md / AGENTS.md loading never finds
 * it; the brief names it by absolute path.
 */
export function boardAgentsPath(boardDir: string): string {
  return `${boardDir.replace(/\/+$/, '')}/AGENTS.md`
}

/** A brief longer than this is cut in its description; the agent reads the rest with `dispatch show`. */
export const BRIEF_DESCRIPTION_LIMIT = 4000

export type BriefInput = {
  agent: string
  task: { id: string; title: string; description: string; issue: IssueLink | null }
  /** The command the agent runs Dispatch with: the plugin's own `dispatch` setting, so both use the same build. */
  dispatch: string
  /** The board's directory: Dispatch takes its lock there, so every command runs from it. */
  boardDir: string
  worktree: { path: string; branch: string }
  /** `--sequence`: the chain after this task, in order, with titles; empty for a single task. */
  next: { id: string; title: string }[]
  reviewGate: string | null
}

/**
 * The prompt `orca agent launch --prompt` hands the agent. Self-contained: what to do, where,
 * Dispatch's critical rules with the path of the board's AGENTS.md, and the protocol (ADR 0003: the
 * agent finishes the task itself; commit, never push).
 */
export function agentBrief(b: BriefInput): string {
  const { id } = b.task
  // Spelled out once; the steps below say `dispatch` for it.
  const at = `cd ${shellQuote(b.boardDir)} && ${b.dispatch}`
  const description = b.task.description.trim()
  const cut = description.length > BRIEF_DESCRIPTION_LIMIT
  const lines = [
    `You are ${b.agent}, working on Dispatch task ${id} in this Orca worktree.`,
    '',
    `Task ${id}: ${b.task.title}`,
    ...(b.task.issue ? [`GitHub issue: ${issueRef(b.task.issue)} (${b.task.issue.url})`] : []),
    '',
    'Description:',
    description === '' ? '(none)' : cut ? `${description.slice(0, BRIEF_DESCRIPTION_LIMIT)}… (cut: dispatch show ${id} prints all of it)` : description,
    '',
    'Where:',
    `- Worktree: ${b.worktree.path}, branch ${b.worktree.branch}. Make every change here.`,
    `- Board: Dispatch keeps the task board in ${b.boardDir} and takes its lock there. Run every dispatch command below as: ${at} <command>`,
    `- ${id} is already started and assigned to you (actor "${b.agent}"). Do not run dispatch start for it.`
  ]
  if (b.next.length > 0) {
    const chain = [id, ...b.next.map((t) => t.id)].join(' → ')
    lines.push(
      '',
      `Sequence: this worktree covers ${chain}${b.reviewGate ? `; ${b.reviewGate} needs review` : ''}. Do them in order, on this branch, one commit each.`,
      ...b.next.map((t) => `- ${t.id}: ${t.title}`),
      `After finishing a task, start the next one: dispatch show <id>, then dispatch start <id> --actor ${b.agent}.`,
      'Stop when finish says a task needs review, or after the last one.'
    )
  }
  lines.push(
    '',
    b.next.length > 0 ? `Protocol (for ${id}, then for each next task with its own id):` : 'Protocol:',
    `1. Read the task: dispatch show ${id}`,
    '2. Do the work in the worktree and run the checks that apply.',
    `3. Commit on branch ${b.worktree.branch}. Do not push, and do not open a pull request.`,
    `4. Record the commit: dispatch commit add ${id} <sha> --actor ${b.agent}   (<sha> from git rev-parse HEAD)`,
    `5. Finish: dispatch finish ${id} --actor ${b.agent}`,
    `6. If finish says the task needs review, stop and wait for the user.`,
    '',
    'Dispatch rules (always):',
    '- Change workflow state only with dispatch commands.',
    '- Never read or edit dispatch.json, and never infer task state from it.',
    `- Pass --actor ${b.agent} on every dispatch command that changes something.`,
    `- The board's full rules are in ${boardAgentsPath(b.boardDir)}. Read it before planning or creating tasks or groups.`
  )
  return lines.join('\n')
}

/** The parts of `orca worktree create --json`'s `result.worktree` a run uses. */
export type CreatedWorktree = { id: string; path: string; branch: string; name: string; identityKey: string | null }

export function parseCreatedWorktree(result: unknown): CreatedWorktree | null {
  const wt = isObject(result) ? result.worktree : null
  if (!isObject(wt) || typeof wt.id !== 'string' || typeof wt.path !== 'string' || wt.id === '' || wt.path === '') return null
  const branch = typeof wt.branch === 'string' ? wt.branch.replace(/^refs\/heads\//, '') : ''
  const identity = isObject(wt.identity) && typeof wt.identity.key === 'string' ? wt.identity.key : null
  return { id: wt.id, path: wt.path, branch, name: typeof wt.displayName === 'string' ? wt.displayName : '', identityKey: identity }
}

/** The prompt outcome that means the brief reached the agent (seen on Orca 1.4.256 for claude and codex). */
export const PROMPT_DELIVERED = 'handed-to-terminal'

/** What `orca agent launch --json` started (`result.outcome`) and what became of the prompt (`result.prompt`). */
export type Launched = { kind: string | null; handle: string | null; delivery: string | null; outcome: string | null }

export function parseLaunch(result: unknown): Launched {
  const r = isObject(result) ? result : {}
  const out = isObject(r.outcome) ? r.outcome : {}
  const prompt = isObject(r.prompt) ? r.prompt : {}
  return { kind: str(out.kind), handle: str(out.handle), delivery: str(prompt.delivery), outcome: str(prompt.outcome) }
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v !== '' ? v : null
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
