// "Run with agent" in the inspector (DO-07, ADR 0010): pick an agent and press Run. The picker
// offers the harnesses the worker's `agents.installed` lists for the repo (AG-09), by display name,
// preselecting this board's last choice, else Orca's default; the id goes to the worker. Before
// launching, the panel checks the chosen runner's global Dispatch skills (`task.skills`, AG-07):
// present skills launch right away with the short skills brief (`skills: true`); missing or
// outdated skills pause to offer installing/updating them (or the CLI command when Setup cannot
// install that runner directly) or launching anyway with a warning; runners Dispatch does not
// manage skills for launch with the rules-only brief and a warning. The worker then does the rest
// (`task.run`): an Orca worktree with the task's issue and the agent as its first tab, `dispatch
// workspace adopt` and `start` as the agent, then the brief sent to the agent. While it runs the
// panel says which step it is on; afterwards it shows where the agent works, or what failed and
// what the run undid. A run whose brief Orca did not confirm is kept and says so, with its
// terminal (AG-10) and "Send brief again" (`run.sendBrief`, AG-13), which types the run's brief
// once more after the agent is ready; it never changes task state. A task with a review callback
// (AG-16) shows it under the form before launch, with the later tasks' callbacks when the whole
// sequence runs: the brief tells the agent to message it when the task is finished.
import { atom, Badge, Button, Callout, Checkbox, Code, plugin, read, Row, Select, set, Stack, Text } from 'orca'
import { actionErrorTitle, requestError } from './actions.ts'
import { acting, applied, isActing, scopeKey } from './acting.ts'
import { forgetLiveAgentProgress } from './agent-progress-panel.tsx'
import { FALLBACK_HARNESSES, pickHarness } from './harnesses.ts'
import type {
  AgentRun,
  BoardData,
  Harness,
  HarnessList,
  RollbackStep,
  RunAnswer,
  RunError,
  RunnerSkillsCheck,
  ReviewCallback,
  ReviewCallbackListAnswer,
  RunStep,
  SendBriefAnswer,
  SkillsAnswer,
  TaskDetail,
  TerminalSwitchAnswer
} from './protocol.ts'
import { preRunSkillsDecision, runSkillsHint, runWorktreeName } from './run-plan.ts'
import { BlockedNote, blockedReason, checkSetup, runnerSkillsStatus } from './setup-panel.tsx'

/** The agent id last picked per board directory; kept across runs. */
export const runAgents = atom<Record<string, string>>('runAgents', {}, { persist: 'plugin' })
/**
 * The harnesses offered per Orca repo id (`agents.installed`). `error`: the worker did not answer,
 * so claude and codex are offered, saying why (the worker still checks its own list on Run).
 */
type HarnessState = { status: 'loading'; list: HarnessList | null } | { status: 'ok'; list: HarnessList } | { status: 'error'; message: string }
const harnessLists = atom<Record<string, HarnessState>>('runHarnesses', {})
const harnessSeq = new Map<string, number>()
/** "Whole sequence" per `<dir>\n<id>`. */
const runSequence = atom<Record<string, boolean>>('runSequence', {})
/** The review callbacks per board directory, by task id (`reviewCallback.list`, AG-16); missing until read. */
const runCallbacks = atom<Record<string, Record<string, ReviewCallback>>>('runCallbacks', {})
const callbackSeq = new Map<string, number>()
/** The step the running `task.run` is on, from the worker's `run.progress`. */
const runProgress = atom<{ dir: string; id: string; step: RunStep; agent?: string } | null>('runProgress', null)
/** Set while the pre-run `task.skills` check is in flight before launching or prompting. */
const preRunChecking = atom<{ dir: string; id: string; agent: string } | null>('preRunChecking', null)
/** Open when the pre-run check found missing or outdated skills for the chosen runner (AG-07). */
type PreRunPrompt = {
  dir: string
  repoId: string
  id: string
  agent: string
  check: Extract<RunnerSkillsCheck, { status: 'missing' | 'outdated' }>
  busy: 'install' | 'update' | null
  error: string | null
  warnings: string[]
}
const preRunPrompt = atom<PreRunPrompt | null>('preRunPrompt', null)
/** `settled: false`: the worker never answered, so what the run did is unknown. */
type RunOutcome =
  | { ok: true; run: AgentRun; warning?: string | null; warnings?: string[] }
  | { ok: false; error: RunError; rollback: RollbackStep[]; settled: boolean }
/** The last run's outcome per `<dir>\n<id>`; this panel run only. */
const runOutcomes = atom<Record<string, RunOutcome>>('runOutcomes', {})
/** Why the last "Open terminal" failed, per `<dir>\n<id>`; cleared with the outcome it belongs to. */
const switchErrors = atom<Record<string, string>>('runSwitchErrors', {})
/** "Send brief again" per `<dir>\n<id>`: in flight, or why it failed. Cleared with the outcome. */
const briefResends = atom<Record<string, { busy: boolean; error: string | null }>>('runBriefResends', {})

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
  if (now && now.dir === p.dir && now.id === p.id) set(runProgress, { ...now, step: p.step })
}

/**
 * Reads the board's review callbacks for the Run form (AG-16). The panel calls it with every board
 * it reads and before each launch; the worker answers from plugin storage, so it is cheap. A failed
 * read keeps what was shown: the worker reads the callbacks again for the brief either way.
 */
export async function loadRunCallbacks(dir: string): Promise<void> {
  const mine = (callbackSeq.get(dir) ?? 0) + 1
  callbackSeq.set(dir, mine)
  try {
    const answer = (await plugin.request('reviewCallback.list', { dir }, { timeoutMs: 20_000 })) as ReviewCallbackListAnswer
    if (callbackSeq.get(dir) !== mine || !answer.ok) return
    set(runCallbacks, { ...read(runCallbacks), [dir]: answer.callbacks })
  } catch {
    // Kept as it was; see above.
  }
}

/**
 * The review callbacks the Run form shows for `task` (AG-16): its own, and with `sequence` those of
 * the tasks a sequence from it may reach (its dependents through no-review tasks, up to and with the
 * first that needs review). Dispatch decides the chain on Run; the brief names the callbacks of the
 * tasks it covers.
 */
export function runFormCallbacks(
  board: Pick<BoardData, 'tasks'>,
  task: Pick<RunTask, 'id' | 'requiresReview' | 'dependents'>,
  callbacks: Record<string, ReviewCallback>,
  sequence: boolean
): { own: ReviewCallback | null; later: { id: string; callback: ReviewCallback }[] } {
  const has = (id: string) => (Object.hasOwn(callbacks, id) ? callbacks[id] : null)
  const later: { id: string; callback: ReviewCallback }[] = []
  if (sequence) {
    const byId = new Map(board.tasks.map((t) => [t.id, t]))
    const seen = new Set([task.id])
    const queue = [...task.dependents]
    while (queue.length > 0) {
      const id = queue.shift() as string
      if (seen.has(id)) continue
      seen.add(id)
      const c = has(id)
      if (c) later.push({ id, callback: c })
      const t = byId.get(id)
      if (t && !t.requiresReview) queue.push(...t.dependents)
    }
  }
  return { own: has(task.id), later }
}

/**
 * Asks the worker which harnesses Orca can launch for `repoId`. The worker caches the list; a
 * re-read of the same board skips asking unless `always` (a new focus, a setting) or `force`
 * (Refresh, which lists them again in Orca).
 */
export async function loadHarnesses(repoId: string, { force = false, always = false }: { force?: boolean; always?: boolean } = {}): Promise<void> {
  const before = read(harnessLists)[repoId]
  if (!force && !always && before && before.status !== 'error') return
  const mine = (harnessSeq.get(repoId) ?? 0) + 1
  harnessSeq.set(repoId, mine)
  const keep = before && before.status !== 'error' ? before.list : null
  set(harnessLists, { ...read(harnessLists), [repoId]: { status: 'loading', list: keep } })
  let next: HarnessState
  try {
    const list = await plugin.request('agents.installed', { repoId, ...(force ? { force: true } : {}) }, { timeoutMs: 30_000 })
    next = { status: 'ok', list }
  } catch (e) {
    next = { status: 'error', message: requestError(e).message }
  }
  if (harnessSeq.get(repoId) === mine) set(harnessLists, { ...read(harnessLists), [repoId]: next })
}

/** What the picker offers for `repoId`, and the note under it; null list while the first answer is on its way. */
function offered(repoId: string): { harnesses: Harness[] | null; note: string | null; tone: 'warning' | null } {
  const s = read(harnessLists)[repoId]
  if (!s || (s.status === 'loading' && !s.list)) return { harnesses: null, note: null, tone: null }
  if (s.status === 'error')
    return {
      harnesses: FALLBACK_HARNESSES.map((h) => ({ ...h })),
      note: `Could not ask for the installed agents: ${s.message.trim().replace(/[.!?]?$/, '.')} Offering ${FALLBACK_HARNESSES.map((h) => h.id).join(' and ')}.`,
      tone: 'warning'
    }
  const list = s.list as HarnessList
  return { harnesses: list.harnesses, note: list.message, tone: list.message ? 'warning' : null }
}

/** The display name of `agent` in the list offered for `repoId`, or the id itself. */
function agentName(repoId: string | null, agent: string): string {
  return (repoId ? offered(repoId).harnesses?.find((h) => h.id === agent)?.name : undefined) ?? agent
}

/**
 * What Run with agent needs of a task: the inspector's `TaskDetail` or a board row (`TaskView`,
 * the graph's quick actions, MV-10). Only whether there is a workspace matters, not its shape.
 */
export type RunTask = Pick<TaskDetail, 'id' | 'state' | 'assignedTo' | 'requiresReview' | 'dependents' | 'issue'> & { workspace: object | null }

/** Only a ready task nobody holds can be run; Dispatch's adopt would refuse anything else. */
export function runnable(task: Pick<RunTask, 'state' | 'assignedTo' | 'workspace'>): boolean {
  return task.state === 'ready' && !task.assignedTo && !task.workspace
}

async function checkSkillsForRun(dir: string, agent: string): Promise<RunnerSkillsCheck> {
  try {
    return await plugin.request('task.skills', { dir, agent }, { timeoutMs: 30_000 })
  } catch (e) {
    return { status: 'error', runner: agent, message: requestError(e).message }
  }
}

type LaunchOpts = {
  dir: string
  repoId: string
  id: string
  agent: string
  sequence: boolean
  skills: boolean
  warning?: string | null
  warnings?: string[]
}

/** Runs `task.run` and records its outcome. Caller must already hold `acting`. */
async function finishLaunch({ dir, repoId, id, agent, sequence, skills, warning = null, warnings = [] }: LaunchOpts): Promise<void> {
  const k = scopeKey(dir, id)
  clearSwitchError(dir, id)
  set(runProgress, { dir, id, step: 'check', agent })
  set(runAgents, { ...read(runAgents), [dir]: agent })
  let answer: RunAnswer
  let settled = true
  try {
    // Orca's longest wait; the worker's own step timeouts end a run (rolled back) before it.
    answer = await plugin.request(
      'task.run',
      { dir, repoId, id, agent, ...(sequence ? { sequence: true } : {}), ...(skills ? { skills: true } : {}) },
      { timeoutMs: 120_000 }
    )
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
  set(runOutcomes, {
    ...read(runOutcomes),
    [k]: answer.ok
      ? { ok: true, run: answer.run, ...(warning ? { warning } : {}), ...(warnings.length > 0 ? { warnings } : {}) }
      : { ok: false, error: answer.error, rollback: answer.rollback, settled }
  })
  applied(answer.board)
}

export async function runWithAgent(dir: string, repoId: string, id: string, agent: string, sequence: boolean): Promise<void> {
  if (isActing()) return
  set(acting, scopeKey(dir, `run:${id}`))
  set(preRunPrompt, null)
  set(preRunChecking, { dir, id, agent })
  let check: RunnerSkillsCheck
  try {
    // The form shows the callbacks as they are now; the worker reads them again for the brief.
    ;[check] = await Promise.all([checkSkillsForRun(dir, agent), loadRunCallbacks(dir)])
  } finally {
    set(preRunChecking, null)
  }
  const setupStatus = runnerSkillsStatus(dir, agent)?.status
  if (setupStatus && check.status !== 'error' && setupStatus !== check.status) void checkSetup(dir, { always: true, repoId })
  const decision = preRunSkillsDecision(check, id)
  if (decision.kind === 'prompt' && (check.status === 'missing' || check.status === 'outdated')) {
    set(acting, null)
    set(preRunPrompt, { dir, repoId, id, agent, check, busy: null, error: null, warnings: [] })
    return
  }
  const skills = decision.kind === 'launch' ? decision.skills : false
  const warning = decision.kind === 'launch' ? decision.warning : null
  await finishLaunch({ dir, repoId, id, agent, sequence, skills, warning })
}

async function fixSkillsAndRun(prompt: PreRunPrompt, sequence: boolean): Promise<void> {
  if (isActing()) return
  const decision = preRunSkillsDecision(prompt.check, prompt.id)
  if (decision.kind !== 'prompt' || !decision.canInstall) return
  const { dir, repoId, id, agent } = prompt
  const action = decision.action
  set(acting, scopeKey(dir, `run:${id}`))
  set(preRunPrompt, { ...prompt, busy: action, error: null, warnings: [] })
  let answer: SkillsAnswer
  try {
    answer = await plugin.request('setup.skills', { dir, action, runners: [agent] }, { timeoutMs: 120_000 })
  } catch (e) {
    set(acting, null)
    set(preRunPrompt, { ...prompt, busy: null, error: `Could not ${action} skills: ${requestError(e).message}`, warnings: [] })
    return
  }
  if (!answer.ok) {
    set(acting, null)
    set(preRunPrompt, { ...prompt, busy: null, error: answer.message, warnings: answer.warnings })
    return
  }
  const recheck = await checkSkillsForRun(dir, agent)
  void checkSetup(dir, { always: true, repoId })
  if (recheck.status === 'present') {
    set(preRunPrompt, null)
    await finishLaunch({ dir, repoId, id, agent, sequence, skills: true, warnings: answer.warnings })
    return
  }
  if (recheck.status === 'missing' || recheck.status === 'outdated') {
    set(acting, null)
    const stillSame = recheck.status === prompt.check.status
    set(preRunPrompt, {
      ...prompt,
      check: recheck,
      busy: null,
      error: stillSame
        ? action === 'install'
          ? `Dispatch skills are still missing globally for ${agent} after installation.`
          : `Global Dispatch skills for ${agent} are still outdated after update.`
        : null,
      warnings: answer.warnings
    })
    return
  }
  set(preRunPrompt, null)
  const next = preRunSkillsDecision(recheck, id)
  await finishLaunch({
    dir,
    repoId,
    id,
    agent,
    sequence,
    skills: next.kind === 'launch' ? next.skills : false,
    warning: next.kind === 'launch' ? next.warning : null,
    warnings: answer.warnings
  })
}

async function launchAnyway(prompt: PreRunPrompt, sequence: boolean): Promise<void> {
  if (isActing()) return
  const decision = preRunSkillsDecision(prompt.check, prompt.id)
  if (decision.kind !== 'prompt') return
  set(acting, scopeKey(prompt.dir, `run:${prompt.id}`))
  set(preRunPrompt, null)
  await finishLaunch({
    dir: prompt.dir,
    repoId: prompt.repoId,
    id: prompt.id,
    agent: prompt.agent,
    sequence,
    skills: decision.anywaySkills,
    warning: decision.anywayWarning
  })
}

function dismiss(dir: string, id: string): void {
  const all = { ...read(runOutcomes) }
  delete all[scopeKey(dir, id)]
  set(runOutcomes, all)
  clearSwitchError(dir, id)
  const resends = { ...read(briefResends) }
  delete resends[scopeKey(dir, id)]
  set(briefResends, resends)
}

function clearSwitchError(dir: string, id: string): void {
  const errors = { ...read(switchErrors) }
  delete errors[scopeKey(dir, id)]
  set(switchErrors, errors)
}

/**
 * The inspector's "Run with an agent" block: the form on a runnable task, pre-run check, then the
 * outcome. `compact` (the graph's action bar, MV-10) leaves out the heading and the explanation.
 */
export function RunSection({ board, task, repoId, compact = false }: { board: BoardData; task: RunTask; repoId: string | null; compact?: boolean }) {
  const dir = board.dir
  const k = scopeKey(dir, task.id)
  const list = repoId ? offered(repoId) : null
  const choice = list?.harnesses ? pickHarness(list.harnesses, read(runAgents)[dir]) : null
  // A sequence is a chain of no-review tasks; offer it where there is a chain to cover.
  const canChain = !task.requiresReview && task.dependents.length > 0
  const sequence = canChain && read(runSequence)[k] === true
  const progress = read(runProgress)
  const mine = progress && progress.dir === dir && progress.id === task.id ? progress : null
  const checking = read(preRunChecking)
  const checkingMine = checking && checking.dir === dir && checking.id === task.id ? checking : null
  const p = read(preRunPrompt)
  const promptMine = choice && p && p.dir === dir && p.id === task.id && p.agent === choice.id ? p : null
  const outcome = read(runOutcomes)[k]
  const offer = runnable(task) && repoId !== null && !mine
  if (!offer && !mine && !checkingMine && !outcome) return null
  return (
    <Stack gap="xs">
      {offer && list ? (
        <RunForm
          board={board}
          dir={dir}
          task={task}
          repoId={repoId as string}
          offeredList={list}
          choice={choice}
          canChain={canChain}
          sequence={sequence}
          showSkillsHint={!promptMine && !checkingMine}
          compact={compact}
        />
      ) : null}
      {checkingMine && !mine ? (
        <Callout tone="accent" title={`Checking skills for ${agentName(repoId, checkingMine.agent)}`}>
          <Text size="sm">{`Checking Dispatch skills for ${agentName(repoId, checkingMine.agent)}…`}</Text>
        </Callout>
      ) : null}
      {offer && promptMine && !checkingMine ? <PreRunSkillsPrompt prompt={promptMine} sequence={sequence} /> : null}
      {mine ? (
        <Callout tone="accent" title={`Running ${task.id} with ${agentName(repoId, mine.agent ?? '')}`}>
          <Text size="sm">{`${STEP_LABELS[mine.step]}…`}</Text>
        </Callout>
      ) : null}
      {outcome && !mine && !checkingMine && !promptMine ? <RunOutcomeNote dir={dir} id={task.id} outcome={outcome} /> : null}
    </Stack>
  )
}

function RunForm({
  board,
  dir,
  task,
  repoId,
  offeredList,
  choice,
  canChain,
  sequence,
  showSkillsHint,
  compact
}: {
  board: BoardData
  dir: string
  task: RunTask
  repoId: string
  offeredList: { harnesses: Harness[] | null; note: string | null; tone: 'warning' | null }
  choice: Harness | null
  canChain: boolean
  sequence: boolean
  showSkillsHint: boolean
  compact: boolean
}) {
  const k = scopeKey(dir, task.id)
  const { harnesses, note, tone } = offeredList
  const heading = compact ? null : (
    <Text size="sm" weight="semibold">
      Run with an agent
    </Text>
  )
  if (!harnesses)
    return (
      <Stack gap="xs">
        {heading}
        <Text muted size="xs">
          Listing the agents Orca can launch…
        </Text>
      </Stack>
    )
  const noteLine = note ? (
    <Text size="xs" tone={tone ?? undefined}>
      {note}
    </Text>
  ) : null
  if (!choice)
    return (
      <Stack gap="xs">
        {heading}
        {noteLine}
      </Stack>
    )
  const agent = choice.id
  const name = runWorktreeName(agent, task.id)
  const runBlocked = blockedReason('run')
  const hint = showSkillsHint && !runBlocked ? runSkillsHint(runnerSkillsStatus(dir, agent)) : null
  const callbacks = runFormCallbacks(board, task, read(runCallbacks)[dir] ?? {}, sequence)
  return (
    <Stack gap="xs">
      {heading}
      <Row gap="xs" align="end" wrap>
        <Select
          label="Agent"
          labelHidden
          value={agent}
          disabled={isActing()}
          options={harnesses.map((h) => ({ value: h.id, label: h.name }))}
          onChange={(value) => {
            set(runAgents, { ...read(runAgents), [dir]: value })
            if (read(preRunPrompt)) set(preRunPrompt, null)
          }}
        />
        <Button
          size="sm"
          icon="play"
          disabled={isActing() || runBlocked !== null}
          tooltip={`orca worktree create … --name ${name} --agent ${agent} --surface terminal; dispatch workspace adopt ${task.id} --actor ${agent}${sequence ? ' --sequence' : ''} --external orca:<worktree>; dispatch start ${task.id} --actor ${agent}; orca terminal send --text <brief> --enter --wait-submit`}
          onPress={() => runWithAgent(dir, repoId, task.id, agent, sequence)}
        >
          {`Run with ${choice.name}`}
        </Button>
      </Row>
      {noteLine}
      {blockedReason('actions') ? null : <BlockedNote gate="run" />}
      {hint ? (
        <Text size="xs" tone="warning">
          {hint}
        </Text>
      ) : null}
      <RunCallbackNote taskId={task.id} agentName={choice.name} own={callbacks.own} later={callbacks.later} />
      {canChain ? (
        <Checkbox
          label="Whole sequence"
          description="One worktree for this task and the no-review tasks after it, up to the first that needs review (--sequence)."
          checked={sequence}
          disabled={isActing()}
          onChange={(checked) => set(runSequence, { ...read(runSequence), [k]: checked })}
        />
      ) : null}
      {compact ? null : (
        <Text muted size="xs">
          {`Creates the worktree ${name}${task.issue ? ` linked to the issue` : ''} with ${choice.name} in its first tab, records it in Dispatch, starts ${task.id} as ${agent} and then hands ${choice.name} a brief: commit on the branch, do not push, finish with dispatch finish.`}
        </Text>
      )}
    </Stack>
  )
}

/** Who the agent tells when it finishes (AG-16); nothing when no task has a callback, as before. */
function RunCallbackNote({
  taskId,
  agentName,
  own,
  later
}: {
  taskId: string
  agentName: string
  own: ReviewCallback | null
  later: { id: string; callback: ReviewCallback }[]
}) {
  if (!own && later.length === 0) return null
  return (
    <Stack gap="xs">
      {own ? (
        <Text size="xs">{`Review callback: when ${taskId} is finished, ${agentName} sends "${taskId} ready for review" to ${own.label} (${own.to}) and waits for its reply.`}</Text>
      ) : null}
      {later.length > 0 ? (
        <Text size="xs">{`Later in the sequence, if it reaches them: ${later.map((l) => `${l.id} → ${l.callback.label} (${l.callback.to})`).join(', ')}.`}</Text>
      ) : null}
    </Stack>
  )
}

function PreRunSkillsPrompt({ prompt, sequence }: { prompt: PreRunPrompt; sequence: boolean }) {
  const decision = preRunSkillsDecision(prompt.check, prompt.id)
  if (decision.kind !== 'prompt') return null
  const busy = prompt.busy !== null || isActing()
  return (
    <Callout tone="warning" title={decision.title}>
      <Stack gap="xs">
        <Text size="sm">{decision.message}</Text>
        <Text size="xs" muted>
          {decision.consequence}
        </Text>
        {!decision.canInstall ? (
          <Stack gap="xs">
            <Text size="xs" muted>
              {decision.action === 'install'
                ? 'Install them in a terminal, then press Run again:'
                : 'Update them in a terminal, then press Run again:'}
            </Text>
            <Code block>{decision.command}</Code>
          </Stack>
        ) : null}
        {prompt.error ? (
          <Text size="xs" tone="danger">
            {prompt.error}
          </Text>
        ) : null}
        {prompt.warnings.map((w) => (
          <Text key={w} size="xs" tone="warning">
            {w}
          </Text>
        ))}
        <Row gap="xs" wrap>
          {decision.canInstall ? (
            <Button
              size="xs"
              variant="solid"
              icon={decision.action === 'install' ? 'download' : 'refresh'}
              disabled={busy}
              tooltip={decision.fixTooltip}
              onPress={() => fixSkillsAndRun(prompt, sequence)}
            >
              {prompt.busy ? `${decision.fixLabel}…` : decision.fixLabel}
            </Button>
          ) : null}
          <Button size="xs" variant="outline" disabled={busy} onPress={() => launchAnyway(prompt, sequence)}>
            {decision.anywayLabel}
          </Button>
          <Button size="xs" variant="ghost" disabled={busy} onPress={() => set(preRunPrompt, null)}>
            Cancel
          </Button>
        </Row>
      </Stack>
    </Callout>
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

/** The worker waits for the agent to be ready and sends once; its own deadline is 100 s. */
const SEND_BRIEF_TIMEOUT_MS = 115_000

/**
 * "Send brief again" (AG-13): the worker types the run's brief into its terminal once more. A
 * confirmed send turns the note into "working"; anything else keeps "brief not confirmed".
 */
export async function sendBriefAgain(dir: string, id: string): Promise<void> {
  const k = scopeKey(dir, id)
  set(briefResends, { ...read(briefResends), [k]: { busy: true, error: null } })
  let error: string | null = null
  try {
    const answer = (await plugin.request('run.sendBrief', { dir, id }, { timeoutMs: SEND_BRIEF_TIMEOUT_MS })) as SendBriefAnswer
    if (answer.ok) {
      const outcome = read(runOutcomes)[k]
      if (outcome?.ok && outcome.run.terminal === answer.terminal) set(runOutcomes, { ...read(runOutcomes), [k]: { ...outcome, run: { ...outcome.run, prompt: answer.prompt } } })
      if (!answer.prompt.confirmed) error = `Sent again, but Orca still did not confirm a turn started (prompt outcome: ${answer.prompt.outcome ?? 'none'}). Open the terminal to check.`
    } else {
      error = answer.error.message
    }
  } catch (e) {
    error = requestError(e).message
  }
  set(briefResends, { ...read(briefResends), [k]: { busy: false, error } })
}

/** Why the brief may be missing, from what the readiness check saw (AG-13). */
function readinessNote(readiness: string | null | undefined, agent: string): string {
  switch (readiness) {
    case 'signing-in':
      return ` ${agent} was still signing in.`
    case 'dialog':
      return ` ${agent} was showing a dialog.`
    case 'busy':
      return ` ${agent} was busy.`
    case 'launching':
      return ` ${agent} had not started yet.`
    default:
      return ''
  }
}

function RunOutcomeNote({ dir, id, outcome }: { dir: string; id: string; outcome: RunOutcome }) {
  if (outcome.ok) {
    const r = outcome.run
    // Any outcome short of a started turn: the agent runs, but may not have the brief (AG-10).
    const confirmed = r.prompt.confirmed
    const warning = outcome.warning ?? null
    const warnings = outcome.warnings ?? []
    const switchError = read(switchErrors)[scopeKey(dir, id)]
    const resend = read(briefResends)[scopeKey(dir, id)]
    return (
      <Callout
        tone={!confirmed || warning ? 'warning' : 'success'}
        title={confirmed ? `${r.agent} is working on ${r.taskId}` : "Brief not confirmed: check the agent's terminal"}
      >
        <Stack gap="xs">
          <Text size="sm">
            {confirmed
              ? `${r.agent} took the brief in terminal ${r.terminal}${r.prompt.resent ? ' when it was sent a second time: the first was lost while it started' : ''}.`
              : `${r.agent} is running on ${r.taskId} in terminal ${r.terminal}, but Orca did not confirm it got the brief (prompt outcome: ${r.prompt.outcome ?? 'none'}${r.prompt.resent ? ', sent twice' : ''}).${readinessNote(r.prompt.readiness, r.agent)} The run is kept: open the terminal to see whether ${r.agent} has the brief, and send it again if it does not.`}
          </Text>
          {warning ? (
            <Text size="xs" tone="warning">
              {warning}
            </Text>
          ) : null}
          {warnings.map((w) => (
            <Text key={w} size="xs" tone="warning">
              {w}
            </Text>
          ))}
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
          {resend?.error ? (
            <Text size="xs" tone="danger">
              {resend.error}
            </Text>
          ) : null}
          <Row justify="end" gap="xs">
            {confirmed ? null : (
              <Button
                variant="outline"
                size="xs"
                disabled={resend?.busy === true}
                tooltip={`Waits until ${r.agent} is ready, then orca terminal send --terminal ${r.terminal} --text <brief> --enter --wait-submit. If the brief is already in ${r.agent}'s input, press Enter there instead.`}
                onPress={() => sendBriefAgain(dir, id)}
              >
                {resend?.busy ? 'Sending brief…' : 'Send brief again'}
              </Button>
            )}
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
