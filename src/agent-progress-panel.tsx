// Agent progress hints in the board and inspector (AG-02, DO-08, ADR 0003). Reads the worker's
// `agentProgress` plugin storage (shared via `persist: 'storage'`, never written from the panel)
// and merges live `agent.progress` posts. Hints are read-only observations linked to the agent's
// terminal (`orca terminal switch`) and never call `dispatch` or write `dispatch.json`.
import { atom, Badge, Box, Button, KeyValue, plugin, read, RelativeTime, Row, set, Stack, Text } from 'orca'
import { requestError } from './actions.ts'
import { normalizeWorktreePath, parseStoredProgress, PROGRESS_KEY, runStorageKey } from './agent-events.ts'
import { flagDisplay, hintDisplay, mergeAgentProgress, progressBadge, terminalLinkTooltip } from './agent-progress.ts'
import type { ActionError, AgentProgress, AgentProgressEvent } from './protocol.ts'

/**
 * Worker-written `agentProgress` from plugin storage (`storage:own`). Read-only in the panel:
 * never call `set` on this atom so the worker remains the sole writer.
 */
const storedProgress = atom<Record<string, unknown>>(PROGRESS_KEY, {}, { persist: 'storage' })
/** Live `agent.progress` events pushed by the worker in this panel run. */
const liveProgress = atom<Record<string, AgentProgress>>('liveAgentProgress', {})
/** Terminal handle currently switching, to avoid duplicate `orca terminal switch` calls. */
const switchingTerminal = atom<string | null>('switchingTerminal', null)

/** The panel's setup hands `agent.progress` worker posts here. */
export function onAgentProgress(event: AgentProgressEvent): void {
  const parsed = parseStoredProgress({ one: event?.progress }).one
  if (!parsed) return
  const k = runStorageKey(normalizeWorktreePath(parsed.dir), parsed.taskId)
  set(liveProgress, { ...read(liveProgress), [k]: parsed })
}

/**
 * Clears the live overlay when the worker updates `agentProgress` in plugin storage, so deletions
 * (such as starting a fresh run) take effect immediately while storage stays authoritative.
 */
export function onAgentProgressStorageChange(change: { key: string }): void {
  if (change.key !== PROGRESS_KEY) return
  if (Object.keys(read(liveProgress)).length > 0) set(liveProgress, {})
}

/** Drops any live overlay for a task when a fresh `task.run` succeeds from this panel. */
export function forgetLiveAgentProgress(dir: string, taskId: string): void {
  const current = read(liveProgress)
  const k = runStorageKey(normalizeWorktreePath(dir), taskId)
  if (!(k in current)) return
  const next = { ...current }
  delete next[k]
  set(liveProgress, next)
}

/** Current merged `AgentProgress` map (plugin storage + live worker posts). */
export function readAgentProgress(): Record<string, AgentProgress> {
  return mergeAgentProgress(read(storedProgress), read(liveProgress))
}

/**
 * Brings the agent's terminal to the front via the worker's `terminal.switch` handler
 * (`orca terminal switch --terminal <handle>`). Never touches Dispatch.
 */
export async function openAgentTerminal(handle: string, onResult: (error: ActionError | null) => void): Promise<void> {
  if (read(switchingTerminal) !== null) return
  set(switchingTerminal, handle)
  try {
    const answer = await plugin.request('terminal.switch', { handle }, { timeoutMs: 20_000 })
    if (answer.ok) {
      onResult(null)
    } else {
      const code = answer.error.code === 'orca_not_found' ? 'orca_not_found' : 'terminal_switch_failed'
      onResult({
        code,
        message: answer.error.message,
        command: answer.error.command ?? `orca terminal switch --terminal ${handle}`,
        detail: answer.error.detail
      })
    }
  } catch (e) {
    const err = requestError(e)
    onResult({
      code: 'terminal_switch_failed',
      message: err.message,
      command: `orca terminal switch --terminal ${handle}`
    })
  } finally {
    if (read(switchingTerminal) === handle) set(switchingTerminal, null)
  }
}

/** Board-row progress hint or health-check flag badge paired with a terminal link button. */
export function AgentHintBadge({
  taskId,
  progress,
  onTerminalResult
}: {
  taskId: string
  progress: AgentProgress
  onTerminalResult: (error: ActionError | null) => void
}) {
  const display = progressBadge(progress)
  if (!display) return null
  const busy = read(switchingTerminal) !== null
  const terminalAlive = progress.check?.terminalConnected !== false
  return (
    <Row gap="xs" align="center">
      <Badge tone={display.tone}>{display.label}</Badge>
      {terminalAlive ? (
        <Button
          icon="terminal"
          size="xs"
          variant="ghost"
          disabled={busy}
          tooltip={terminalLinkTooltip(taskId, progress)}
          onPress={() => openAgentTerminal(progress.terminal, onTerminalResult)}
        >
          Terminal
        </Button>
      ) : null}
    </Row>
  )
}

/** Inspector section for an active task's agent progress hint, health-check flag and terminal link. */
export function AgentProgressSection({
  taskId,
  progress,
  onTerminalResult
}: {
  taskId: string
  progress: AgentProgress
  onTerminalResult: (error: ActionError | null) => void
}) {
  const flag = flagDisplay(progress)
  const hint = hintDisplay(progress)
  const display = flag ?? hint
  if (!display && !progress.workspaceRemoved) return null
  const busy = read(switchingTerminal) !== null
  const terminalAlive = progress.check?.terminalConnected !== false
  const since = progress.stateStartedAt ?? progress.receivedAt
  const flaggedAt = typeof progress.check?.flaggedAt === 'number' && progress.check.flaggedAt > 0 ? progress.check.flaggedAt : null
  const lastOutputAt = typeof progress.check?.lastOutputAt === 'number' && progress.check.lastOutputAt > 0 ? progress.check.lastOutputAt : null
  const removedAt = typeof progress.workspaceRemovedAt === 'number' && progress.workspaceRemovedAt > 0 ? progress.workspaceRemovedAt : null
  const borderTone =
    display?.tone === 'warning' || display?.tone === 'danger'
      ? display.tone
      : progress.workspaceRemoved
        ? 'warning'
        : true
  return (
    <Stack gap="xs">
      <Text size="sm" weight="semibold">
        Agent progress
      </Text>
      <Box border={borderTone} radius="sm" padding="sm">
        <Stack gap="xs">
          <Row gap="xs" align="center" wrap>
            {display ? <Badge tone={display.tone}>{display.label}</Badge> : <Badge tone="warning">worktree removed</Badge>}
            {terminalAlive ? (
              <Button
                size="xs"
                variant="outline"
                icon="terminal"
                disabled={busy}
                tooltip={terminalLinkTooltip(taskId, progress)}
                onPress={() => openAgentTerminal(progress.terminal, onTerminalResult)}
              >
                Open terminal
              </Button>
            ) : null}
          </Row>
          <Text size="sm">
            {display ? display.summary : 'No agent status was reported before the worktree was removed.'}
          </Text>
          <KeyValue
            items={[
              { label: 'Agent', value: progress.agent || 'unknown' },
              { label: 'Terminal', value: progress.terminal, code: true },
              ...(flag && hint ? [{ label: 'Last state', value: hint.label }] : []),
              ...(progress.title ? [{ label: 'Pane', value: progress.title }] : []),
              ...(progress.tasks.length > 1 ? [{ label: 'Sequence', value: progress.tasks.join(' → ') }] : [])
            ]}
          />
          {flag && flaggedAt !== null ? (
            <Text size="xs" muted>
              Flagged <RelativeTime at={flaggedAt} />
            </Text>
          ) : typeof since === 'number' && since > 0 ? (
            <Text size="xs" muted>
              Since <RelativeTime at={since} />
            </Text>
          ) : null}
          {lastOutputAt !== null ? (
            <Text size="xs" muted>
              Last output <RelativeTime at={lastOutputAt} />
            </Text>
          ) : null}
          {progress.workspaceRemoved && (removedAt !== null || (display !== null && flag?.flag !== 'dead')) ? (
            <Text size="xs" tone="warning">
              {removedAt !== null ? (
                <>
                  Worktree removed <RelativeTime at={removedAt} />.
                </>
              ) : (
                'Worktree removed.'
              )}
            </Text>
          ) : null}
        </Stack>
      </Box>
    </Stack>
  )
}
