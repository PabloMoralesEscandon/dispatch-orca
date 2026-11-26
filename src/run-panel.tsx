// "Run with agent" in the inspector (DO-07, ADR 0010): pick claude or codex and press Run. The
// worker does the rest (`task.run`): an Orca worktree with the task's issue and the agent as its
// first tab, `dispatch workspace adopt` and `start` as the agent, then the brief sent to the agent. While it runs the panel
// says which step it is on; afterwards it shows where the agent works, or what failed and what the
// run undid. A run whose brief Orca did not confirm is kept and says so, with its terminal (AG-10).
import { atom, Badge, Button, Callout, Checkbox, Code, plugin, read, Row, Select, set, Stack, Text } from 'orca'
import { actionErrorTitle, requestError } from './actions.ts'
import { acting, applied, isActing, scopeKey } from './acting.ts'
import { forgetLiveAgentProgress } from './agent-progress-panel.tsx'
import type { AgentRun, BoardData, RollbackStep, RunAnswer, RunError, RunStep, TaskDetail, TerminalSwitchAnswer } from './protocol.ts'
import { RUN_AGENTS, runWorktreeName } from './run-plan.ts'
import { BlockedNote, blockedReason } from './setup-panel.tsx'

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
/** Why the last "Open terminal" failed, per `<dir>\n<id>`; cleared with the outcome it belongs to. */
const switchErrors = atom<Record<string, string>>('runSwitchErrors', {})

export const STEP_LABELS: Record<RunStep, string> = {
  check: 'Checking the task, Dispatch and the repo',
  worktree: 'Creating the Orca worktree with the agent',
  reference: 'Attaching the issue to the worktree',
  adopt: 'Recording the worktree in Dispatch',
  start: 'Starting the task as the agent',
  brief: 'Handing the agent its brief'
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
  clearSwitchError(dir, id)
  set(runProgress, { dir, id, step: 'check' })
  let answer: RunAnswer
  let settled = true
  try {
    // Orca's longest wait; the worker's own step timeouts end a run (rolled back) before it.
    answer = await plugin.request('task.run', { dir, repoId, id, agent, ...(sequence ? { sequence: true } : {}) }, { timeoutMs: 120_000 })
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
  if (answer.ok) forgetLiveAgentProgress(dir, id)
  set(runOutcomes, { ...read(runOutcomes), [k]: answer.ok ? { ok: true, run: answer.run } : { ok: false, error: answer.error, rollback: answer.rollback, settled } })
  applied(answer.board)
}

function dismiss(dir: string, id: string): void {
  const all = { ...read(runOutcomes) }
  delete all[scopeKey(dir, id)]
  set(runOutcomes, all)
  clearSwitchError(dir, id)
}

function clearSwitchError(dir: string, id: string): void {
  const errors = { ...read(switchErrors) }
  delete errors[scopeKey(dir, id)]
  set(switchErrors, errors)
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
          disabled={isActing() || blockedReason('run') !== null}
          tooltip={`orca worktree create … --name ${name} --agent ${agent} --surface terminal; dispatch workspace adopt ${task.id} --actor ${agent}${sequence ? ' --sequence' : ''} --external orca:<worktree>; dispatch start ${task.id} --actor ${agent}; orca terminal send --text <brief> --enter --wait-submit`}
          onPress={() => runWithAgent(dir, repoId, task.id, agent, sequence)}
        >
          {`Run with ${agent}`}
        </Button>
      </Row>
      {blockedReason('actions') ? null : <BlockedNote gate="run" />}
      {canChain ? (
        <Checkbox
          label="Whole sequence"
          description="One worktree for this task and the no-review tasks after it, up to the first that needs review (--sequence)."
          checked={sequence}
          onChange={(checked) => set(runSequence, { ...read(runSequence), [k]: checked })}
        />
      ) : null}
      <Text muted size="xs">
        {`Creates the worktree ${name}${task.issue ? ` linked to the issue` : ''} with ${agent} in its first tab, records it in Dispatch, starts ${task.id} as ${agent} and then hands ${agent} a brief: commit on the branch, do not push, finish with dispatch finish.`}
      </Text>
    </Stack>
  )
}

/** Brings the agent's terminal to the front (`orca terminal switch`, through the worker). */
export async function openTerminal(dir: string, id: string, handle: string): Promise<void> {
  const k = scopeKey(dir, id)
  let problem: string | null
  try {
    const answer = (await plugin.request('terminal.switch', { handle }, { timeoutMs: 20_000 })) as TerminalSwitchAnswer
    problem = answer.ok ? null : answer.error.message
  } catch (e) {
    problem = requestError(e).message
  }
  const all = { ...read(switchErrors) }
  if (problem) all[k] = problem
  else delete all[k]
  set(switchErrors, all)
}

function RunOutcomeNote({ dir, id, outcome }: { dir: string; id: string; outcome: RunOutcome }) {
  if (outcome.ok) {
    const r = outcome.run
    // Any outcome short of a started turn: the agent runs, but may not have the brief (AG-10).
    const confirmed = r.prompt.confirmed
    const switchError = read(switchErrors)[scopeKey(dir, id)]
    return (
      <Callout
        tone={confirmed ? 'success' : 'warning'}
        title={confirmed ? `${r.agent} is working on ${r.taskId}` : "Brief not confirmed: check the agent's terminal"}
      >
        <Stack gap="xs">
          <Text size="sm">
            {confirmed
              ? `${r.agent} took the brief in terminal ${r.terminal}.`
              : `${r.agent} is running on ${r.taskId} in terminal ${r.terminal}, but Orca did not confirm it got the brief (prompt outcome: ${r.prompt.outcome ?? 'none'}). The run is kept: open the terminal to see whether ${r.agent} has the brief.`}
          </Text>
          <Text size="xs">
            Worktree <Code>{r.worktree.name || r.worktree.path}</Code> on branch <Code>{r.worktree.branch}</Code>
          </Text>
          {r.tasks.length > 1 ? (
            <Text size="xs">{`Sequence: ${r.tasks.join(' → ')}${r.reviewGate ? ` (stops for review at ${r.reviewGate})` : ''}.`}</Text>
          ) : null}
          {switchError ? (
            <Text size="xs" tone="danger">
              {switchError}
            </Text>
          ) : null}
          <Row justify="end" gap="xs">
            <Button
              variant={confirmed ? 'ghost' : 'outline'}
              size="xs"
              icon="terminal"
              tooltip={`orca terminal switch --terminal ${r.terminal}`}
              onPress={() => openTerminal(dir, id, r.terminal)}
            >
              Open terminal
            </Button>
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
