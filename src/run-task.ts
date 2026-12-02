// "Run with agent" (DO-07, ADR 0010): one ready task, one agent, one Orca worktree. Every step is a
// CLI call with --json: `orca worktree create --agent <agent> --surface terminal` (with the task's
// issue), so the agent is the worktree's first and only tab (AG-12); `orca reference add`;
// `dispatch workspace adopt --external orca:<id>`; `dispatch start --actor <agent>`; and only then
// `orca terminal send --enter --wait-submit` with the brief, so the agent acts on a started task
// (ADR 0002: never the host's agent.launch, which drops the prompt). The brief waits until the agent
// is ready for input, and one lost to an agent still signing in is sent once more (AG-13,
// src/brief-delivery.ts). The agent is any harness id in
// the worker's current `orca agent installed` list (AG-09); anything else is refused before Orca or
// Dispatch is changed. Once the brief is typed into a live agent the run is kept, even when Orca
// does not confirm a turn started (AG-10). When a step
// fails before that, or the agent's terminal is gone, what the run did is undone in reverse and the
// answer says what was undone: the agent's terminal is closed, the task unassigned, the workspace
// record removed, and the worktree removed only if this run created it and it is clean.
import path from 'node:path'
import { realpath, stat } from 'node:fs/promises'
import { ACTOR } from './actions.ts'
import { parseTask } from './board.ts'
import { slugFromCanonicalKey } from './bindings.ts'
import {
  dispatchKnowsAdopt,
  dispatchListAll,
  dispatchShow,
  runMutation,
  runMutationDocument,
  type DispatchError,
  type DispatchOptions
} from './dispatch.ts'
import { runOrca, type OrcaError } from './orca-cli.ts'
import { harnessRefusal, isHarnessId } from './harnesses.ts'
import type { AgentRun, HarnessList, ReviewCallback, RollbackStep, RunError, RunRequest, RunStep } from './protocol.ts'
import { BRIEF_WAIT_S, deliverBrief, LIVE_CHECK_TIMEOUT_MS, realClock, type Clock, type OrcaRunner } from './brief-delivery.ts'
import type { RepoRow } from './resolve.ts'
import { expandHome, runProcess } from './run.ts'
import {
  agentBrief,
  BOARD_NOTE_FILES,
  externalIdFor,
  parseCreatedAgent,
  parseCreatedWorktree,
  reviewCallbackSection,
  runWorktreeName,
  withReviewCallbacks,
  shellQuote,
  type CreatedWorktree
} from './run-plan.ts'
import { referenceAddArgs, worktreeCreateArgs } from './worktree.ts'

export type RunDeps = {
  /** The `dispatchPath` setting, as given. */
  dispatchBin: string
  orcaBin: string
  log: (message: string) => void
  /** Called as each step begins, for the panel's progress line. */
  progress: (step: RunStep) => void
  /**
   * The harnesses Orca can launch for `repo` (the worker's `agents.installed` list, cached as the
   * panel saw it). `agent` must be one of them (AG-09).
   */
  harnesses: (repo: RepoRow) => Promise<HarnessList>
  now?: () => number
  /** Waits between readiness checks of the agent (tests pass a fake). */
  clock?: Clock
  /**
   * The review callbacks of `ids` on this board, as plugin storage has them now (AG-16); a task
   * without one is left out. Omitted: none, and the brief is the one before AG-16.
   */
  reviewCallbacks?: (ids: readonly string[]) => Promise<Record<string, ReviewCallback>>
}

/**
 * `brief`: the brief without its review callback step, kept with the run for "Send brief again",
 * which adds the step for the callbacks set then (AG-16). With no callback it is what the agent was sent.
 */
export type RunOutcome = { ok: true; run: AgentRun; brief: string } | { ok: false; error: RunError; rollback: RollbackStep[] }

/** Task ids as `actionArgs` accepts them: never read as an option. */
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
/**
 * The panel waits at most 120 s for `task.run` (Orca's cap on `plugin.request`), and an idle worker
 * can be stopped, so a run is not left running in the background: it finishes or rolls back inside
 * that time. Creating the worktree with its agent (which can run the repo's setup) gets up to
 * CREATE_TIMEOUT_MS, usually 1–2 s; the brief then gets what is left of RUN_DEADLINE_MS: waiting
 * for the agent to be ready, `--wait-submit`, and a recheck and resend when it was lost, each cut
 * to the time left (src/brief-delivery.ts). The other calls take well under a second.
 */
export const CREATE_TIMEOUT_MS = 75_000
export const RUN_DEADLINE_MS = 110_000

/** Which of the board's optional notes for agents (AGENTS.md, CLAUDE.md) are files in `dir` (AG-14). Read-only. */
export async function boardNoteFiles(dir: string): Promise<string[]> {
  const found = await Promise.all(
    BOARD_NOTE_FILES.map(async (f) => {
      try {
        return (await stat(path.join(dir, f))).isFile() ? f : null
      } catch {
        return null
      }
    })
  )
  return found.filter((f) => f !== null)
}

export async function runTask(req: RunRequest, deps: RunDeps): Promise<RunOutcome> {
  const { dir, id, agent, repoId } = req
  const clock = deps.clock ?? realClock
  const deadline = clock.now() + RUN_DEADLINE_MS
  const sequence = req.sequence === true
  const opts: DispatchOptions = { bin: deps.dispatchBin, cwd: dir }
  const orca: OrcaRunner = (args, timeoutMs = 30_000) => runOrca<unknown>(args, { bin: deps.orcaBin, timeoutMs })
  const fail = (step: RunStep, error: Omit<RunError, 'step'>, rollback: RollbackStep[] = []): RunOutcome => {
    deps.log(`run ${id} with ${agent}: ${step} failed: ${error.code}${rollback.length ? `; rolled back ${rollback.map((r) => `${r.step}=${r.ok ? 'ok' : 'no'}`).join(', ')}` : ''}`)
    return { ok: false, error: { ...error, step }, rollback }
  }

  // --- Check: nothing is created until the request, the task, Dispatch and the repo all hold. ---
  deps.progress('check')
  if (!ID.test(id)) return fail('check', { code: 'invalid_action', message: `Not a valid task id: ${id}` })
  // The id is the worktree's name prefix and the task's actor: refuse one that could read as an option first.
  if (!isHarnessId(agent)) return fail('check', { code: 'invalid_action', message: `Not a valid agent id: ${agent}` })
  const shown = await dispatchShow(id, opts)
  if (!shown.ok) return fail('check', fromDispatch(shown.error))
  const raw = shown.value.tasks[0]
  const task = parseTask(raw)
  if (!task) return fail('check', { code: 'bad_output', message: `dispatch show ${id} --json printed no task.`, command: `dispatch show ${id} --json` })
  if (task.state !== 'ready' || task.assignedTo || task.workspace)
    return fail('check', {
      code: 'invalid_state',
      message: `${id} is ${task.state}${task.assignedTo ? `, assigned to ${task.assignedTo}` : ''}${task.workspace ? `, with a workspace for ${task.workspace.actor}` : ''}. Only a ready, unassigned task without a workspace can be run with an agent.`,
      taskId: id
    })
  const adoptable = await dispatchKnowsAdopt(opts)
  if (!adoptable.ok) return fail('check', fromDispatch(adoptable.error))
  if (!adoptable.value)
    return fail('check', {
      code: 'adopt_unsupported',
      message: `This dispatch (${deps.dispatchBin}) cannot record a worktree Orca made: it has no "workspace adopt" (PabloMoralesEscandon/Dispatch#4). Update Dispatch to a build from its master branch. Nothing was changed.`,
      command: 'dispatch workspace --help'
    })
  const listed = await orca(['repo', 'list'])
  if (!listed.ok) return fail('check', fromOrca(listed.error, 'Could not list Orca repos'))
  const rows = (listed.value as { repos?: RepoRow[] } | null)?.repos ?? []
  const repo = rows.find((r) => r.id === repoId)
  if (!repo) return fail('check', { code: 'unknown_repo', message: `Orca does not list repo ${repoId}.`, command: 'orca repo list --json' })
  const boardRepo = path.resolve(dir, shown.value.board.repo_path)
  if (!(await samePath(boardRepo, repo.path)))
    return fail('check', { code: 'board_mismatch', message: `The board records ${boardRepo}, not ${repo.path}: its worktrees could not be adopted.` })
  const offered = await deps.harnesses(repo)
  const refusal = harnessRefusal(offered, agent)
  if (refusal) return fail('check', { code: 'unknown_agent', message: refusal, command: offered.command })
  const plan = worktreeCreateArgs({
    repoId,
    name: runWorktreeName(agent, id),
    issue: task.issue,
    repoSlug: slugFromCanonicalKey(repo.gitRemoteIdentity?.canonicalKey ?? null)
  })
  if (!plan.ok) return fail('check', { code: 'invalid_action', message: plan.message })

  // --- Act, keeping what has to be undone. ---
  const done: Done = { worktree: null, workspace: null, started: false, terminal: null }
  const undo = () => rollback(done, { id, repoPath: repo.path, opts, orca })

  // The agent starts in the worktree's first tab, with no prompt: it waits until the brief comes
  // after `dispatch start`, so it never acts on a task Dispatch has not given it.
  const create = [...plan.create, '--agent', agent, '--surface', 'terminal']
  deps.progress('worktree')
  const created = await orca(create, CREATE_TIMEOUT_MS)
  if (!created.ok && created.error.code === 'timeout')
    return fail('worktree', {
      code: 'timeout',
      message: `Orca did not finish creating the worktree ${runWorktreeName(agent, id)} within ${CREATE_TIMEOUT_MS / 1000} s. It may still appear, with ${agent} idle in it: remove it in Orca if it does. Dispatch was not changed.`,
      command: orcaCommand(create)
    })
  if (!created.ok) return fail('worktree', fromOrca(created.error, `Orca could not create the worktree with ${agent}`))
  const worktree = parseCreatedWorktree(created.value)
  if (!worktree)
    return fail('worktree', {
      code: 'bad_output',
      message: 'orca worktree create answered without a worktree id and path. Look for the new worktree in Orca and remove it if it is there.',
      command: orcaCommand(create)
    })
  done.worktree = worktree
  const started = parseCreatedAgent(created.value)
  done.terminal = started.handle
  deps.log(`run ${id}: created worktree ${worktree.id} with ${agent} in ${started.handle ?? 'no terminal'}`)
  if (!started.handle || (started.kind !== null && started.kind !== 'terminal'))
    return fail(
      'worktree',
      { code: 'bad_output', message: `orca worktree create did not start ${agent} in a terminal (launch outcome ${started.kind ?? 'missing'}).`, command: orcaCommand(create) },
      await undo()
    )
  const terminal = started.handle

  if (plan.attach) {
    deps.progress('reference')
    const attached = await orca(referenceAddArgs(plan.attach, worktree.id))
    if (!attached.ok) return fail('reference', fromOrca(attached.error, 'Orca could not attach the issue to the worktree'), await undo())
  }

  deps.progress('adopt')
  const external = externalIdFor(worktree)
  const adopted = await runMutationDocument(
    ['workspace', 'adopt', id, '--actor', agent, '--path', worktree.path, ...(sequence ? ['--sequence'] : []), ...(external ? ['--external', external] : [])],
    opts
  )
  if (!adopted.ok) return fail('adopt', fromDispatch(adopted.error), await undo())
  const record = workspaceRecord(adopted.value.doc, adopted.value.result.task ?? id)
  done.workspace = record.id

  deps.progress('start')
  const begun = await runMutation(['start', id, '--actor', agent], opts)
  if (!begun.ok) return fail('start', fromDispatch(begun.error), await undo())
  done.started = true

  // The brief names the chain's later tasks with their titles; only a sequence needs the read.
  const later = record.tasks.filter((t) => t !== id)
  const titles = new Map<string, string>()
  if (later.length > 0) {
    const all = await dispatchListAll(opts)
    if (all.ok) for (const t of all.value.tasks.map(parseTask)) if (t) titles.set(t.id, t.title)
  }
  const brief = agentBrief({
    agent,
    task: { id, title: task.title, description: fullDescription(raw), issue: task.issue },
    dispatch: dispatchCommand(deps.dispatchBin),
    boardDir: dir,
    worktree: { path: worktree.path, branch: worktree.branch || worktree.name },
    next: later.map((t) => ({ id: t, title: titles.get(t) ?? '' })),
    reviewGate: record.reviewGate,
    skills: req.skills === true,
    boardFiles: await boardNoteFiles(dir)
  })
  // Who to tell when each task is finished (AG-16): read only here, never changed by a run.
  const callbacks = deps.reviewCallbacks ? await deps.reviewCallbacks(record.tasks) : {}
  const text = withReviewCallbacks(brief, briefCallbackSection({ terminal, branch: worktree.branch || worktree.name, tasks: record.tasks, callbacks }))

  // The brief goes in only now, so the agent's first act is on a task that is already `doing` as it,
  // and only once the agent is ready for it (AG-13).
  deps.progress('brief')
  const delivered = await deliverBrief({ handle: terminal, agent, text, orca, clock, deadline, resend: true, log: (m) => deps.log(`run ${id}: ${m}`) })
  let prompt: AgentRun['prompt']
  if (delivered.ok) {
    prompt = delivered.prompt
  } else {
    // Refused or lost (`agent_prompt_blocked` by a trust or update dialog, a timeout, …). While the
    // agent's terminal is still live the brief may be in its input, and the person can see to it:
    // the run is kept. A terminal that is gone means no agent works on the task: undo the run.
    const live = await terminalLive(terminal, orca)
    if (!live) return fail('brief', fromOrca({ ...delivered.error, command: BRIEF_COMMAND(terminal) }, `Orca could not hand ${agent} its brief`), await undo())
    prompt = { delivery: null, outcome: delivered.error.orcaCode ?? delivered.error.code, confirmed: false, readiness: delivered.readiness, resent: false }
  }
  // Only a started turn confirms the brief reached the agent (AG-10). Anything less is logged and
  // shown as "brief not confirmed" with a link to the terminal and Send brief again; nothing is rolled back.
  if (!prompt.confirmed)
    deps.log(
      `run ${id}: ${agent} is running in ${terminal}, but the brief is not confirmed (prompt outcome: ${prompt.outcome ?? 'none'}, delivery: ${prompt.delivery ?? 'none'}, readiness: ${prompt.readiness ?? 'none'}${prompt.resent ? ', sent twice' : ''})`
    )

  const run: AgentRun = {
    dir,
    taskId: id,
    agent,
    worktree: { id: worktree.id, path: worktree.path, branch: worktree.branch, name: worktree.name },
    workspace: record.id,
    externalId: external,
    terminal,
    tasks: record.tasks,
    reviewGate: record.reviewGate,
    issueUrl: task.issue?.url ?? null,
    prompt,
    startedAt: (deps.now ?? Date.now)()
  }
  deps.log(`run ${id}: ${agent} in ${terminal}, worktree ${worktree.path}${record.tasks.length > 1 ? `, sequence ${record.tasks.join(' ')}` : ''}`)
  return { ok: true, run, brief }
}

/** The review callback step for `tasks`, in their order, from the callbacks by task id. */
export function briefCallbackSection(r: { terminal: string; branch: string; tasks: readonly string[]; callbacks: Record<string, ReviewCallback> }): string {
  const list = r.tasks.flatMap((taskId) => {
    const c = Object.hasOwn(r.callbacks, taskId) ? r.callbacks[taskId] : undefined
    return c ? [{ taskId, to: c.to, label: c.label }] : []
  })
  return reviewCallbackSection({ terminal: r.terminal, branch: r.branch, callbacks: list, sequence: r.tasks.length > 1 })
}

/** `orca terminal send …` without the brief, which is long. */
const BRIEF_COMMAND = (terminal: string) => `orca terminal send --terminal ${terminal} --text <brief> --enter --wait-submit ${BRIEF_WAIT_S} --json`

/**
 * True only when `orca terminal show` says the terminal is still connected. It runs after the brief
 * has used its time, so it gets a short timeout to keep the run inside the 120 s request.
 */
async function terminalLive(handle: string, orca: OrcaRunner): Promise<boolean> {
  const shown = await orca(['terminal', 'show', '--terminal', handle], LIVE_CHECK_TIMEOUT_MS)
  const t = shown.ok ? (shown.value as { terminal?: { connected?: unknown } } | null)?.terminal : undefined
  return t?.connected === true
}

type Done = { worktree: CreatedWorktree | null; workspace: string | null; started: boolean; terminal: string | null }

/**
 * Undoes what `done` says happened, newest first. Each step runs even if an earlier one failed, and
 * reports itself. The worktree goes only when this run created it, it is not the repo itself, and
 * `git status --porcelain` there prints nothing; otherwise it stays and the answer says why.
 */
async function rollback(
  done: Done,
  ctx: { id: string; repoPath: string; opts: DispatchOptions; orca: OrcaRunner }
): Promise<RollbackStep[]> {
  const steps: RollbackStep[] = []
  const { id, opts, orca } = ctx
  if (done.terminal) steps.push(await closeTerminal(done.terminal, orca))
  if (done.started) {
    const args = ['unassign', id, '--actor', ACTOR]
    const r = await runMutation(args, opts)
    steps.push({ step: 'unassign', ok: r.ok, message: r.ok ? `Unassigned ${id}; it is ready again.` : `Could not unassign ${id}: ${r.error.message}`, command: dispatchCommandLine(args) })
  }
  if (done.workspace) {
    const args = ['workspace', 'remove', done.workspace]
    const r = await runMutation(args, opts)
    steps.push({ step: 'unadopt', ok: r.ok, message: r.ok ? `Removed Dispatch's workspace record ${done.workspace}.` : `Could not remove Dispatch's workspace record ${done.workspace}: ${r.error.message}`, command: dispatchCommandLine(args) })
  }
  if (done.worktree) steps.push(await removeWorktree(done.worktree, ctx.repoPath, orca))
  return steps
}

/**
 * `orca terminal close`. On Orca 1.4.256 closing an agent's terminal can answer `tab_not_found`
 * after it has stopped the agent, so an error is checked with `terminal show`: a terminal that is
 * no longer connected counts as closed.
 */
async function closeTerminal(handle: string, orca: OrcaRunner): Promise<RollbackStep> {
  const args = ['terminal', 'close', '--terminal', handle]
  const command = orcaCommand(args)
  const r = await orca(args)
  if (r.ok) return { step: 'close-terminal', ok: true, message: `Closed the agent's terminal ${handle}.`, command }
  const shown = await orca(['terminal', 'show', '--terminal', handle])
  const t = shown.ok ? (shown.value as { terminal?: { connected?: unknown } } | null)?.terminal : undefined
  if (t && t.connected === false) return { step: 'close-terminal', ok: true, message: `Closed the agent's terminal ${handle}.`, command }
  return { step: 'close-terminal', ok: false, message: `Could not close the agent's terminal ${handle}: ${r.error.message}`, command }
}

async function removeWorktree(
  wt: CreatedWorktree,
  repoPath: string,
  orca: OrcaRunner
): Promise<RollbackStep> {
  const args = ['worktree', 'rm', '--worktree', `id:${wt.id}`, '--delete-branch']
  const keep = (why: string): RollbackStep => ({ step: 'remove-worktree', ok: false, message: `Left the worktree ${wt.path} in place: ${why}`, command: null })
  if (!path.isAbsolute(wt.path) || (await samePath(wt.path, repoPath))) return keep('it is not a worktree this run can remove.')
  const status = await runProcess('git', ['status', '--porcelain'], { cwd: wt.path, timeoutMs: 15_000 })
  if (status.kind !== 'exit' || status.code !== 0)
    return keep(`could not check that it is clean (${status.kind === 'exit' ? status.stderr.trim() || `git exited ${status.code}` : status.kind}).`)
  if (status.stdout.trim() !== '') return keep('it has changes (git status is not clean). Remove it in Orca when you no longer need them.')
  const r = await orca(args, 60_000)
  return r.ok
    ? { step: 'remove-worktree', ok: true, message: `Removed the worktree ${wt.name || wt.path}.`, command: orcaCommand(args) }
    : { step: 'remove-worktree', ok: false, message: `Could not remove the worktree ${wt.path}: ${r.error.message}`, command: orcaCommand(args) }
}

/** The adopted record from `workspace adopt --json`: its id and, with `--sequence`, the chain it covers. */
function workspaceRecord(doc: Record<string, unknown>, fallback: string): { id: string; tasks: string[]; reviewGate: string | null } {
  const list = Array.isArray(doc.workspaces) ? doc.workspaces : []
  const ws = list.find((w): w is Record<string, unknown> => typeof w === 'object' && w !== null) ?? {}
  const result = typeof doc.result === 'object' && doc.result !== null ? (doc.result as Record<string, unknown>) : {}
  const id = typeof result.workspace === 'string' ? result.workspace : typeof ws.id === 'string' ? ws.id : fallback
  const seq = Array.isArray(ws.sequence_tasks) ? ws.sequence_tasks.filter((t): t is string => typeof t === 'string') : []
  return { id, tasks: seq.length > 0 ? seq : [fallback], reviewGate: typeof ws.review_gate === 'string' ? ws.review_gate : null }
}

/** The task's description in full (the board's parse shortens it). */
function fullDescription(raw: unknown): string {
  const d = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>).description : null
  return typeof d === 'string' ? d : ''
}

/** How the brief spells the dispatch command: as the setting says, `~` expanded, quoted when needed. */
export function dispatchCommand(setting: string): string {
  const bin = setting.trim() || 'dispatch'
  return shellQuote(bin.includes('/') ? expandHome(bin) : bin)
}

function dispatchCommandLine(args: string[]): string {
  return ['dispatch', ...args, '--json'].join(' ')
}

function orcaCommand(args: string[]): string {
  return ['orca', ...args, '--json'].join(' ')
}

/** Dispatch's own code when it refused, else the plugin's (`not_installed`, `busy`, …), as `board.act` reports them. */
function fromDispatch(e: DispatchError): Omit<RunError, 'step'> {
  return { code: e.reason ?? e.code, message: e.message, command: e.command, ...(e.reason || !e.stderr ? {} : { detail: e.stderr }), taskId: e.taskId ?? null }
}

/** Orca's own code when it gave one (`selector_not_found`, `repo_not_found`, …), else the plugin's (`orca_not_found`, …). */
function fromOrca(e: OrcaError, what: string): Omit<RunError, 'step'> {
  const message = e.code === 'orca_not_found' ? e.message : `${what}: ${e.message}`
  return { code: e.orcaCode ?? e.code, message, command: e.command }
}

async function samePath(a: string, b: string): Promise<boolean> {
  const canonical = async (p: string) => {
    try {
      return await realpath(p)
    } catch {
      return path.resolve(p)
    }
  }
  return (await canonical(a)) === (await canonical(b))
}

