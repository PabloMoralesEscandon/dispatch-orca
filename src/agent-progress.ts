// Pure display and matching helpers for agent progress hints and health-check flags on the board
// and inspector (AG-02, AG-03, DO-08, ADR 0003). No `orca` or Node imports, so tests run directly
// against the same rules the panel renders.
import { normalizeWorktreePath, parseStoredProgress, runStorageKey } from './agent-events.ts'
import type { AgentFlag, AgentHint, AgentProgress, BoardData, TaskView } from './protocol.ts'

export type HintTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

export type AgentHintDisplay = {
  hint: AgentHint
  /** Short badge label shown on board rows and the inspector header. */
  label: string
  tone: HintTone
  /** One-sentence explanation shown in the inspector. */
  summary: string
}

export type AgentFlagDisplay = {
  flag: AgentFlag
  /** Short badge label shown on board rows and the inspector header. */
  label: string
  tone: HintTone
  /** One-sentence explanation shown in the inspector. */
  summary: string
}

export type AgentProgressBadgeDisplay = {
  label: string
  tone: HintTone
  summary: string
  flag: AgentFlag | null
  hint: AgentHint | null
}

/**
 * Turns a matched `AgentProgress` record into the badge label, tone and inspector summary.
 * Returns null when no `agent.status.changed` hint has been recorded yet.
 * Progress hints are read-only observations — bare `done` is `idle` (never "finished").
 */
export function hintDisplay(
  progress: Pick<AgentProgress, 'hint' | 'state' | 'outcome' | 'agent'>
): AgentHintDisplay | null {
  if (!progress.hint) return null
  const who = progress.agent.trim() || 'The agent'
  switch (progress.hint) {
    case 'working':
      return {
        hint: 'working',
        label: 'agent working',
        tone: 'accent',
        summary: `${who} is working.`
      }
    case 'needs-attention': {
      if (progress.state === 'blocked')
        return {
          hint: 'needs-attention',
          label: 'agent needs attention',
          tone: 'warning',
          summary: `${who} is blocked and needs attention.`
        }
      if (progress.state === 'waiting')
        return {
          hint: 'needs-attention',
          label: 'agent needs attention',
          tone: 'warning',
          summary: `${who} is waiting for input.`
        }
      if (progress.outcome === 'failure')
        return {
          hint: 'needs-attention',
          label: 'agent needs attention',
          tone: 'danger',
          summary: `${who} reported a failure and needs attention.`
        }
      return {
        hint: 'needs-attention',
        label: 'agent needs attention',
        tone: 'warning',
        summary: `${who} needs attention.`
      }
    }
    case 'idle':
      return {
        hint: 'idle',
        label: 'agent idle',
        tone: 'neutral',
        summary: `${who} is idle (not finished). Task stays doing until Dispatch finishes it.`
      }
    case 'stopped': {
      if (progress.outcome === 'cancellation')
        return {
          hint: 'stopped',
          label: 'agent stopped',
          tone: 'warning',
          summary: `${who} was stopped (cancelled) while this task is still doing.`
        }
      if (progress.outcome === 'interruption')
        return {
          hint: 'stopped',
          label: 'agent stopped',
          tone: 'warning',
          summary: `${who} was stopped (interrupted) while this task is still doing.`
        }
      return {
        hint: 'stopped',
        label: 'agent stopped',
        tone: 'warning',
        summary: `${who} stopped while this task is still doing.`
      }
    }
  }
}

/**
 * Turns a periodic health-check flag (`dead`, `stalled`, `did-not-finish`) into the badge label,
 * tone and inspector summary (AG-03, DO-08, ADR 0003). Returns null when no flag is active.
 */
export function flagDisplay(
  progress: Pick<AgentProgress, 'agent' | 'check'>
): AgentFlagDisplay | null {
  const flag = progress.check?.flag ?? null
  if (!flag) return null
  const who = progress.agent.trim() || 'The agent'
  const reason = progress.check?.reason?.trim() || ''
  switch (flag) {
    case 'dead':
      return {
        flag: 'dead',
        label: 'agent dead',
        tone: 'danger',
        summary: reason || `${who}'s terminal or worktree is gone while this task is still doing.`
      }
    case 'stalled':
      return {
        flag: 'stalled',
        label: 'agent stalled',
        tone: 'warning',
        summary: reason || `${who} is still working with no new output.`
      }
    case 'did-not-finish':
      return {
        flag: 'did-not-finish',
        label: 'did not finish',
        tone: 'warning',
        summary: reason || `${who} is idle while this task is still doing.`
      }
  }
}

/**
 * Unified badge display for board rows and the inspector header: an active health-check flag
 * (`agent dead`, `agent stalled`, `did not finish`) takes priority over the raw event hint.
 */
export function progressBadge(
  progress: Pick<AgentProgress, 'hint' | 'state' | 'outcome' | 'agent' | 'check'>
): AgentProgressBadgeDisplay | null {
  const flag = flagDisplay(progress)
  if (flag) {
    return { label: flag.label, tone: flag.tone, summary: flag.summary, flag: flag.flag, hint: progress.hint }
  }
  const hint = hintDisplay(progress)
  if (hint) {
    return { label: hint.label, tone: hint.tone, summary: hint.summary, flag: null, hint: hint.hint }
  }
  return null
}

/**
 * Finds the active `AgentProgress` for a single task on board `dir`, or null.
 * Only tasks currently in `doing` show a progress hint (tasks already moved to `review`, `done`,
 * `ready`, etc. through Dispatch ignore stale progress). For `--sequence` runs, whichever task in
 * `progress.tasks` is currently `doing` gets the hint. If a different actor is now assigned to the
 * task, the earlier agent's progress is ignored.
 */
export function progressForTask(
  dir: string,
  task: Pick<TaskView, 'id' | 'state' | 'assignedTo'>,
  entries: Readonly<Record<string, AgentProgress>>
): AgentProgress | null {
  if (task.state !== 'doing') return null
  const wantDir = normalizeWorktreePath(dir)
  let best: AgentProgress | null = null
  for (const entry of Object.values(entries)) {
    if (normalizeWorktreePath(entry.dir) !== wantDir) continue
    if (entry.taskId !== task.id && !entry.tasks.includes(task.id)) continue
    if (entry.agent && task.assignedTo && entry.agent !== task.assignedTo) continue
    if (!best || isPreferredProgress(entry, best, task.id)) best = entry
  }
  return best
}

/** Maps each `doing` task on `board` that has matched agent progress to its active record. */
export function progressByTask(
  board: Pick<BoardData, 'dir' | 'tasks'>,
  entries: Readonly<Record<string, AgentProgress>>
): Map<string, AgentProgress> {
  const out = new Map<string, AgentProgress>()
  for (const task of board.tasks) {
    const p = progressForTask(board.dir, task, entries)
    if (p) out.set(task.id, p)
  }
  return out
}

/**
 * Task ids on the board whose active agent progress needs attention — either from an event hint
 * (`blocked`, `waiting`, `outcome: failure`) or a periodic health-check flag (`dead`, `stalled`,
 * `did-not-finish`) — so the Attention filter includes them (DO-08, ADR 0003, ADR 0007).
 */
export function attentionTaskIds(progressMap: ReadonlyMap<string, AgentProgress>): Set<string> {
  const ids = new Set<string>()
  for (const [taskId, progress] of progressMap) {
    if (progress.hint === 'needs-attention' || (progress.check?.flag ?? null) !== null) ids.add(taskId)
  }
  return ids
}

/**
 * Combines `agentProgress` from plugin storage with live `agent.progress` events received in this
 * panel session. When both hold an entry for the same run key, the newer `updatedAt` wins (ties
 * favour `live` so direct panel event updates always take effect).
 */
export function mergeAgentProgress(
  storedRaw: unknown,
  live: Readonly<Record<string, AgentProgress>>
): Record<string, AgentProgress> {
  const merged: Record<string, AgentProgress> = {}
  for (const entry of Object.values(parseStoredProgress(storedRaw))) {
    const key = runStorageKey(normalizeWorktreePath(entry.dir), entry.taskId)
    const existing = merged[key]
    if (!existing || entry.updatedAt >= existing.updatedAt) merged[key] = entry
  }
  for (const entry of Object.values(live)) {
    const key = runStorageKey(normalizeWorktreePath(entry.dir), entry.taskId)
    const existing = merged[key]
    if (!existing || entry.updatedAt >= existing.updatedAt) merged[key] = entry
  }
  return merged
}

/** Tooltip for a terminal link button: identifies the task, agent and exact CLI command. */
export function terminalLinkTooltip(
  taskId: string,
  progress: Pick<AgentProgress, 'agent' | 'terminal'>
): string {
  const who = progress.agent.trim() || 'agent'
  return `Open ${who} terminal for ${taskId}: orca terminal switch --terminal ${progress.terminal}`
}

function isPreferredProgress(candidate: AgentProgress, current: AgentProgress, taskId: string): boolean {
  if (candidate.updatedAt !== current.updatedAt) return candidate.updatedAt > current.updatedAt
  return candidate.taskId === taskId && current.taskId !== taskId
}
