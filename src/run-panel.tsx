// "Run with agent" in the inspector (DO-07, ADR 0010): pick claude or codex and press Run. The
// worker does the rest (`task.run`): an Orca worktree with the task's issue, `dispatch workspace
// adopt` and `start` as the agent, and `orca agent launch` with the brief. While it runs the panel
// says which step it is on; afterwards it shows where the agent works, or what failed and what the
// run undid.
import { atom, Badge, Button, Callout, Checkbox, Code, plugin, read, Row, Select, set, Stack, Text } from 'orca'
import { actionErrorTitle, requestError } from './actions.ts'
import { acting, applied, isActing, scopeKey } from './acting.ts'
import type { AgentRun, BoardData, RollbackStep, RunAnswer, RunError, RunStep, TaskDetail } from './protocol.ts'
import { RUN_AGENTS, runWorktreeName } from './run-plan.ts'

/** The agent last picked; kept across runs. */
export const runAgent = atom<string>('runAgent', 'claude', { persist: 'plugin' })
/** "Whole sequence" per `<dir>\n<id>`. */
const runSequence = atom<Record<string, boolean>>('runSequence', {})
/** The step the running `task.run` is on, from the worker's `run.progress`. */
const runProgress = atom<{ dir: string; id: string; step: RunStep } | null>('runProgress', null)
/** `settled: false`: the worker never answered, so what the run did is unknown. */
type RunOutcome = { ok: true; run: AgentRun } | { ok: false; error: RunError; rollback: RollbackStep[]; settled: boolean }
/** The last run's outcome per `<dir>\n<id>`; this panel run only. */
const runOutcomes = atom<Record<string, RunOutcome>>('runOutcomes', {})

export const STEP_LABELS: Record<RunStep, string> = {
  check: 'Checking the task, Dispatch and the repo',
  worktree: 'Creating the Orca worktree',
  reference: 'Attaching the issue to the worktree',
  adopt: 'Recording the worktree in Dispatch',
  start: 'Starting the task as the agent',
  launch: 'Launching the agent with its brief'
}

/** The panel's setup hands `run.progress` here. */
export function onRunProgress(p: { dir: string; id: string; step: RunStep }): void {
  const now = read(runProgress)
  if (now && now.dir === p.dir && now.id === p.id) set(runProgress, p)
}

/** Only a ready task nobody holds can be run; Dispatch's adopt would refuse anything else. */
export function runnable(task: Pick<TaskDetail, 'state' | 'assignedTo' | 'workspace'>): boolean {
  return task.state === 'ready' && !task.assignedTo && !task.workspace
}

export async function runWithAgent(dir: string, repoId: string, id: string, agent: string, sequence: boolean): Promise<void> {
  if (isActing()) return
  const k = scopeKey(dir, id)
  set(acting, scopeKey(dir, `run:${id}`))
  set(runProgress, { dir, id, step: 'check' })
  let answer: RunAnswer
  let settled = true
  try {
    // A worktree with setup hooks and an agent's start-up can take minutes; the worker gives up first.
    answer = await plugin.request('task.run', { dir, repoId, id, agent, ...(sequence ? { sequence: true } : {}) }, { timeoutMs: 420_000 })
  } catch (e) {
    const step = read(runProgress)?.step ?? 'check'
    const err = requestError(e)
    settled = false
    answer = {
      ok: false,
      error: { ...err, step, message: `${err.message} The run may still be going in the worker: check the board before running again.` },
      rollback: [],
      board: null
    }
  }
  set(acting, null)
  set(runProgress, null)
  set(runOutcomes, { ...read(runOutcomes), [k]: answer.ok ? { ok: true, run: answer.run } : { ok: false, error: answer.error, rollback: answer.rollback, settled } })
  applied(answer.board)
}

function dismiss(dir: string, id: string): void {
  const all = { ...read(runOutcomes) }
  delete all[scopeKey(dir, id)]
  set(runOutcomes, all)
}

/** The inspector's "Run with an agent" block: the form on a runnable task, then the outcome. */
export function RunSection({ board, task, repoId }: { board: BoardData; task: TaskDetail; repoId: string | null }) {
  const dir = board.dir
  const k = scopeKey(dir, task.id)
  const progress = read(runProgress)
  const mine = progress && progress.dir === dir && progress.id === task.id ? progress : null
  const outcome = read(runOutcomes)[k]
  const offer = runnable(task) && repoId !== null && !mine
  if (!offer && !mine && !outcome) return null
  return (
    <Stack gap="xs">
      {offer ? <RunForm dir={dir} task={task} repoId={repoId as string} /> : null}
      {mine ? (
        <Callout tone="accent" title={`Running ${task.id} with ${read(runAgent)}`}>
          <Text size="sm">{`${STEP_LABELS[mine.step]}…`}</Text>
        </Callout>
      ) : null}
      {outcome && !mine ? <RunOutcomeNote dir={dir} id={task.id} outcome={outcome} /> : null}
    </Stack>
  )
}

function RunForm({ dir, task, repoId }: { dir: string; task: TaskDetail; repoId: string }) {
  const k = scopeKey(dir, task.id)
  const picked = read(runAgent)
  const agent = (RUN_AGENTS as readonly string[]).includes(picked) ? picked : RUN_AGENTS[0]
  // A sequence is a chain of no-review tasks; offer it where there is a chain to cover.
  const canChain = !task.requiresReview && task.dependents.length > 0
  const sequence = canChain && read(runSequence)[k] === true
  const name = runWorktreeName(agent, task.id)
  return (
    <Stack gap="xs">
      <Text size="sm" weight="semibold">
        Run with an agent
      </Text>
      <Row gap="xs" align="end" wrap>
        <Select
          label="Agent"
          labelHidden
          value={agent}
          options={RUN_AGENTS.map((a) => ({ value: a, label: a }))}
          onChange={(value) => set(runAgent, value)}
        />
        <Button
          size="sm"
          icon="play"
          disabled={isActing()}
          tooltip={`orca worktree create … --name ${name}; dispatch workspace adopt ${task.id} --actor ${agent}${sequence ? ' --sequence' : ''} --external orca:<worktree>; dispatch start ${task.id} --actor ${agent}; orca agent launch --agent ${agent} --prompt <brief>`}
          onPress={() => runWithAgent(dir, repoId, task.id, agent, sequence)}
        >
          {`Run with ${agent}`}
        </Button>
      </Row>
      {canChain ? (
        <Checkbox
          label="Whole sequence"
          description="One worktree for this task and the no-review tasks after it, up to the first that needs review (--sequence)."
          checked={sequence}
          onChange={(checked) => set(runSequence, { ...read(runSequence), [k]: checked })}
        />
      ) : null}
      <Text muted size="xs">
        {`Creates the worktree ${name}${task.issue ? ` linked to the issue` : ''}, records it in Dispatch, starts ${task.id} as ${agent} and hands ${agent} a brief: commit on the branch, do not push, finish with dispatch finish.`}
      </Text>
    </Stack>
  )
}

function RunOutcomeNote({ dir, id, outcome }: { dir: string; id: string; outcome: RunOutcome }) {
  if (outcome.ok) {
    const r = outcome.run
    return (
      <Callout tone="success" title={`${r.agent} is working on ${r.taskId}`}>
        <Stack gap="xs">
          <Text size="sm">{`The brief was handed to ${r.agent} in terminal ${r.terminal}.`}</Text>
          <Text size="xs">
            Worktree <Code>{r.worktree.name || r.worktree.path}</Code> on branch <Code>{r.worktree.branch}</Code>
          </Text>
          {r.tasks.length > 1 ? (
            <Text size="xs">{`Sequence: ${r.tasks.join(' → ')}${r.reviewGate ? ` (stops for review at ${r.reviewGate})` : ''}.`}</Text>
          ) : null}
          <Row justify="end">
            <Button variant="ghost" size="xs" onPress={() => dismiss(dir, id)}>
              Dismiss
            </Button>
          </Row>
        </Stack>
      </Callout>
    )
  }
  const { error, rollback } = outcome
  // Before the worktree exists nothing has changed; a worktree create that answered oddly may have made one.
  const nothingDone = outcome.settled && rollback.length === 0 && (error.step === 'check' || (error.step === 'worktree' && error.code !== 'bad_output'))
  return (
    <Callout tone="danger" title={actionErrorTitle(error.code)}>
      <Stack gap="xs">
        <Text size="sm">{error.message}</Text>
        {error.detail ? <Code block>{error.detail}</Code> : null}
        <Text muted size="xs">
          {`Failed while: ${STEP_LABELS[error.step] ?? error.step}${error.command ? ` · ${error.command}` : ''} · ${error.code}`}
        </Text>
        {rollback.length > 0 ? (
          <Stack gap="xs">
            <Text size="xs" weight="semibold">
              Rolled back
            </Text>
            {rollback.map((s) => (
              <Row key={s.step} gap="xs" align="center">
                <Badge tone={s.ok ? 'success' : 'warning'}>{s.ok ? 'undone' : 'left'}</Badge>
                <Text size="xs">{s.message}</Text>
              </Row>
            ))}
          </Stack>
        ) : nothingDone ? (
          <Text muted size="xs">
            Nothing had been changed.
          </Text>
        ) : null}
        <Row justify="end">
          <Button variant="ghost" size="xs" onPress={() => dismiss(dir, id)}>
            Dismiss
          </Button>
        </Row>
      </Stack>
    </Callout>
  )
}
