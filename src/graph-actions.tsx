// Quick actions for the task selected in the Graph view (MV-10), drawn in the tier graph's
// selection bar. They are the inspector's own requests and Dispatch commands, by state:
// - proposed or paused: Ready and, where the inspector offers it, Ready without review
//   (`board.act` with `dispatch ready <id> [--no-review]`);
// - ready: Run with agent (src/run-panel.tsx: the AG-09 picker with the board's last choice, the
//   AG-07 pre-run skills check, `task.run`), compact;
// - review: Open diff (BP-05, `task.diff` in place of the board) and Mark reviewed
//   (`dispatch review <id>`, the inspector's Accept review).
// Outcomes and errors show in the bar; the action's answer redraws the board (src/acting.ts) and
// the selection stays on the task, so the bar then offers what its new state allows. While Setup
// blocks actions or runs, the buttons stay disabled with the reason under them.
import { Button, read, Row, Stack, Text } from 'orca'
import { describeResult, offeredActions, type OfferedAction } from './actions.ts'
import { acting } from './acting.ts'
import { act, noteOutcome, openDiff, OutcomeNote } from './inspector.tsx'
import type { ActionAnswer, BoardData, TaskAction, TaskView } from './protocol.ts'
import { runnable, RunSection } from './run-panel.tsx'
import { BlockedNote, blockedReason } from './setup-panel.tsx'

/** Where the bar's outcomes show: its own scope, so the inspector's note for the task is not shared. */
export const graphScope = (id: string) => `graph:${id}`

/** Whether `task.diff` has something to show for a board row: recorded commits or an active workspace (src/diff-panel.tsx `hasDiff`). */
export function rowHasDiff(task: Pick<TaskView, 'commits' | 'workspace'>): boolean {
  return task.commits > 0 || task.workspace !== null
}

/** The buttons the bar offers for `task` besides Run with agent and Open diff, by state. */
export function quickActions(task: TaskView): OfferedAction[] {
  const offered = offeredActions(task)
  if (task.state === 'proposed' || task.state === 'paused') return offered.filter((o) => o.action.kind === 'ready')
  if (task.state === 'review') return offered.filter((o) => o.action.kind === 'review').map((o) => ({ ...o, label: 'Mark reviewed' }))
  return []
}

/** The bar's note for a successful action: the task's new state and what else Dispatch says changed; null when there is nothing to say. */
function successText(task: TaskView, action: TaskAction, answer: Extract<ActionAnswer, { ok: true }>): string | null {
  const r = answer.result
  const extra = describeResult(r, action)
  const state = r.newState ?? answer.board?.tasks.find((t) => t.id === task.id)?.state ?? null
  const moved = r.changed && state ? `${task.id} is now ${state}.` : null
  return [moved, extra].filter((p): p is string => p !== null).join(' ') || null
}

export function GraphTaskActions({
  board,
  task,
  repoId,
  onFollow,
  onLeaveGraph
}: {
  board: BoardData
  task: TaskView
  repoId: string | null
  /** Keeps the graph's selection on the task after an action (the task id is unchanged; its state is not). */
  onFollow: (id: string) => void
  /** Called before the diff replaces the board, as when the inspector opens from the graph. */
  onLeaveGraph?: () => void
}) {
  const dir = board.dir
  const scope = graphScope(task.id)
  const off = read(acting) !== null || blockedReason('actions') !== null
  const buttons = quickActions(task)
  const diff = task.state === 'review' && rowHasDiff(task)
  const run = runnable(task) && repoId !== null
  const press = (o: OfferedAction) =>
    act(dir, scope, o.action, (answer) => {
      if (!answer.ok) return
      const text = successText(task, o.action, answer)
      if (text) noteOutcome(dir, scope, text)
      onFollow(task.id)
    })
  return (
    <Stack gap="xs">
      {buttons.length > 0 || diff ? (
        <Row gap="xs" align="center" wrap>
          {buttons.map((o) => (
            <Button key={o.label} size="xs" variant={o.primary ? 'solid' : 'outline'} tooltip={o.tooltip} disabled={off} onPress={() => press(o)}>
              {o.label}
            </Button>
          ))}
          {diff ? (
            <Button
              size="xs"
              variant="outline"
              icon="code"
              tooltip={`Show ${task.id}'s changes in place of the board (git show or git diff, read-only); Back returns to the task`}
              onPress={() => {
                onLeaveGraph?.()
                openDiff(board, task.id)
              }}
            >
              Open diff
            </Button>
          ) : null}
        </Row>
      ) : null}
      {buttons.length > 0 || run ? <BlockedNote gate="actions" /> : null}
      <RunSection board={board} task={task} repoId={repoId} compact />
      {buttons.length === 0 && !diff && !run ? (
        <Text size="xs" muted>
          {`No quick actions for a ${task.state} task.`}
        </Text>
      ) : null}
      <OutcomeNote dir={dir} scope={scope} />
    </Stack>
  )
}
