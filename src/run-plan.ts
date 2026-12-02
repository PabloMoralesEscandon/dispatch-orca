// The pure parts of "Run with agent" (DO-07, ADR 0010): the worktree's name, the `--external` id
// Dispatch stores, the brief the agent gets, and reading what the orca CLI printed. No Node imports, so the panel and the tests use the same rules as the worker.
import { issueRef } from './actions.ts'
import type { IssueLink, RunnerSkillsCheck } from './protocol.ts'

/**
 * `claude-DE-01`: the Orca worktree (and, by Orca's default, branch) name for a task's run. `agent`
 * is the harness id (`orca agent installed`, src/harnesses.ts), which is also the task's actor.
 */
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
 * Files a board may keep with its own notes for agents. Dispatch is skills-only (its ADR 0014), so
 * a board need not have either; the brief names the ones that exist. The worktree lives in Orca's
 * workspaces folder, outside the board directory, so the agent's own CLAUDE.md / AGENTS.md loading
 * never finds them: the brief names them by absolute path.
 */
export const BOARD_NOTE_FILES = ['AGENTS.md', 'CLAUDE.md'] as const

export function boardFilePath(boardDir: string, name: string): string {
  return `${boardDir.replace(/\/+$/, '')}/${name}`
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
  /**
   * True when the Dispatch skills (`dispatch-work`, `dispatch-plan`) are installed for `agent`:
   * point the agent to them and omit the workflow steps they already cover (AG-06). Default false
   * (self-contained rules-only brief).
   */
  skills?: boolean
  /** Which of BOARD_NOTE_FILES the board directory has (AG-14); default none. */
  boardFiles?: readonly string[]
}

/**
 * The brief `orca terminal send` types into the agent's first tab once the task is started.
 * Always carries what to do, where (worktree, board directory, exact dispatch command, and that
 * the task is already started) and Dispatch's critical rules. When `skills` is true (AG-06), points
 * to `dispatch-work` and `dispatch-plan`, which hold Dispatch's full rules, and drops the protocol
 * steps they already cover; otherwise stays self-contained with the full protocol and the critical
 * rules inline (ADR 0003: the agent finishes the task itself; commit, never push). The board's
 * AGENTS.md or CLAUDE.md is named only when the board has it (AG-14).
 */
export function agentBrief(b: BriefInput): string {
  const { id } = b.task
  const skills = b.skills === true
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
    skills
      ? `- Worktree: ${b.worktree.path}, branch ${b.worktree.branch}. Make every change here. Do not push, and do not open a pull request.`
      : `- Worktree: ${b.worktree.path}, branch ${b.worktree.branch}. Make every change here.`,
    `- Board: Dispatch keeps the task board in ${b.boardDir} and takes its lock there. Run every dispatch command${skills ? '' : ' below'} as: ${at} <command>`,
    skills
      ? `- This worktree is already adopted, and ${id} is already started and assigned to you (actor "${b.agent}"). Do not run dispatch start for ${id}, and do not create or adopt another workspace.`
      : `- ${id} is already started and assigned to you (actor "${b.agent}"). Do not run dispatch start for it.`
  ]
  if (b.next.length > 0) {
    const chain = [id, ...b.next.map((t) => t.id)].join(' → ')
    if (skills) {
      lines.push(
        '',
        `Sequence: this worktree covers ${chain}${b.reviewGate ? `; ${b.reviewGate} needs review` : ''}.`,
        ...b.next.map((t) => `- ${t.id}: ${t.title}`)
      )
    } else {
      lines.push(
        '',
        `Sequence: this worktree covers ${chain}${b.reviewGate ? `; ${b.reviewGate} needs review` : ''}. Do them in order, on this branch, one commit each.`,
        ...b.next.map((t) => `- ${t.id}: ${t.title}`),
        `After finishing a task, start the next one: dispatch show <id>, then dispatch start <id> --actor ${b.agent}.`,
        'Stop when finish says a task needs review, or after the last one.'
      )
    }
  }
  if (skills) {
    lines.push(
      '',
      'Dispatch skills:',
      b.next.length > 0
        ? '- Use the dispatch-work skill to work through this sequence.'
        : '- Use the dispatch-work skill for this task.',
      '- Use the dispatch-plan skill before planning or creating tasks.'
    )
  } else {
    lines.push(
      '',
      b.next.length > 0 ? `Protocol (for ${id}, then for each next task with its own id):` : 'Protocol:',
      `1. Read the task: dispatch show ${id}`,
      '2. Do the work in the worktree and run the checks that apply.',
      `3. Commit on branch ${b.worktree.branch}. Do not push, and do not open a pull request.`,
      `4. Record the commit: dispatch commit add ${id} <sha> --actor ${b.agent}   (<sha> from git rev-parse HEAD)`,
      `5. Finish: dispatch finish ${id} --actor ${b.agent}`,
      `6. If finish says the task needs review, stop and wait for the user.`
    )
  }
  const notes = BOARD_NOTE_FILES.filter((f) => b.boardFiles?.includes(f)).map((f) => boardFilePath(b.boardDir, f))
  lines.push(
    '',
    'Dispatch rules (always):',
    '- Change workflow state only with dispatch commands.',
    '- Never read or edit dispatch.json, and never infer task state from it.',
    `- Pass --actor ${b.agent} on every dispatch command that changes something.`,
    skills
      ? "- The dispatch-work and dispatch-plan skills hold Dispatch's full rules: follow them."
      : '- Leave any task you create proposed, and never ready or review (accept) a task yourself: that is for the user.',
    ...(notes.length > 0
      ? [`- The board's own notes for agents are in ${notes.join(' and ')}. Read ${notes.length > 1 ? 'them' : 'it'} before planning or creating tasks or groups.`]
      : [])
  )
  return lines.join('\n')
}

// ------------------------------------------------------------------------------ review callback

/** A task of the run with the review callback it had when the brief was written (AG-16). */
export type BriefCallback = { taskId: string; to: string; label: string }

/**
 * The step the brief gets for the run's tasks that have a review callback (AG-16, issue #76): after
 * `dispatch finish`, send the callback exactly this `orca orchestration send`, with the agent's own
 * terminal as `--from`, then stop and wait for the reply; a refused send is said in the terminal
 * and left to the user. The same text goes after the rules-only and the skills brief, and replaces
 * their "wait for the user" for those tasks. Empty when no task has a callback: the brief is then
 * unchanged. `callbacks` is in the run's task order. Addresses and task ids need no quoting: a
 * callback is stored only for a valid task id and an Orca recipient (src/review-callback.ts, the
 * worker's `reviewCallback.set`). `sequence`: the run covers more than one task, so the agent is told
 * to act on the reply before going on to the next one.
 */
export function reviewCallbackSection(b: { terminal: string; branch: string; callbacks: readonly BriefCallback[]; sequence?: boolean }): string {
  if (b.callbacks.length === 0) return ''
  const lines = ['', 'Review callback (instead of waiting for the user):']
  for (const c of b.callbacks) {
    lines.push(
      `- After dispatch finish ${c.taskId} (whether it goes to review or done), tell ${c.label} by running exactly:`,
      `  ${reviewSendCommand({ to: c.to, from: b.terminal, taskId: c.taskId, branch: b.branch })}`,
      '  In the body, on one line, replace each <…>: <summary> with what you changed, <sha> with the commit (git rev-parse HEAD), <checks run> with the checks you ran and their results.',
      `  Then stop and wait for ${c.label}'s reply: orca orchestration check --terminal ${b.terminal} --wait`,
      ...(b.sequence ? [`  Act on what the reply asks before you go on to the next task in the sequence.`] : [])
    )
  }
  lines.push(
    '- If the send fails (for example terminal_not_found or terminal_handle_stale: the recipient is closed or gone), say so in this terminal with the error, do not send it anywhere else, and wait for the user.',
    '- Sending or waiting never changes the task: change workflow state only with dispatch commands, as above.'
  )
  return lines.join('\n')
}

/**
 * The `orca orchestration send` the brief gives for one task; the body is the agent's to fill. The
 * branch is written into the body only when it is safe inside double quotes (no `$`, backquote,
 * quote or backslash, which a branch name may hold); otherwise the agent fills it in too.
 */
export function reviewSendCommand(c: { to: string; from: string; taskId: string; branch: string }): string {
  const branch = /^[A-Za-z0-9._/+@-]+$/.test(c.branch) ? c.branch : '<branch>'
  return `orca orchestration send --to ${c.to} --from ${c.from} --subject "${c.taskId} ready for review" --task-id ${c.taskId} --body "<summary>; branch ${branch}; commit <sha>; checks: <checks run>"`
}

/** The brief with its review callback step, if any: what the agent is sent. */
export function withReviewCallbacks(brief: string, section: string): string {
  return section === '' ? brief : `${brief}\n${section}`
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

/**
 * What `orca worktree create --agent <a> --json` started in the worktree's first tab
 * (`result.launch.outcome`). An Orca older than 1.4.256's `launch` answers only
 * `result.agentTerminalHandle`, which is a terminal.
 */
export type CreatedAgent = { kind: string | null; handle: string | null }

export function parseCreatedAgent(result: unknown): CreatedAgent {
  const r = isObject(result) ? result : {}
  const launch = isObject(r.launch) ? r.launch : {}
  const out = isObject(launch.outcome) ? launch.outcome : {}
  const handle = str(out.handle)
  if (handle) return { kind: str(out.kind), handle }
  const legacy = str(r.agentTerminalHandle)
  return legacy ? { kind: 'terminal', handle: legacy } : { kind: str(out.kind), handle: null }
}

/**
 * The stage of `orca terminal send --enter --wait-submit` that means the agent took the brief and
 * began a turn on it (seen on Orca 1.4.256 for claude). `input_accepted` alone means the text was
 * typed but no turn start was seen in the wait.
 */
export const BRIEF_TURN_STARTED = 'turn_started'

/** What `orca terminal send --json` said about the brief: the furthest stage seen and how Orca observed it. */
export type BriefSent = { stage: string | null; observation: string | null; confirmed: boolean }

export function parseBriefSend(result: unknown): BriefSent {
  const r = isObject(result) ? result : {}
  const send = isObject(r.send) ? r.send : {}
  const prompt = isObject(send.prompt) ? send.prompt : {}
  const stages = Array.isArray(prompt.stages) ? prompt.stages.filter((s): s is string => typeof s === 'string' && s !== '') : []
  const confirmed = send.accepted === true && stages.includes(BRIEF_TURN_STARTED)
  return { stage: confirmed ? BRIEF_TURN_STARTED : (stages.at(-1) ?? null), observation: str(prompt.observation), confirmed }
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v !== '' ? v : null
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

// ------------------------------------------------------------------------------- pre-run skills

/**
 * What the panel does after checking the chosen runner's Dispatch skills before `task.run`
 * (AG-07, issue #22): either launch right away (with `skills: true` when present, or rules-only
 * with a warning when Dispatch has no `skills` command or the check failed), or pause to offer
 * installing/updating skills vs launching anyway with a warning.
 */
export type PreRunSkillsDecision =
  | { kind: 'launch'; skills: boolean; warning: string | null }
  | {
      kind: 'prompt'
      action: 'install' | 'update'
      /** False when `setup.skills` cannot install/update this runner directly: show `command` instead. */
      canInstall: boolean
      command: string
      title: string
      message: string
      consequence: string
      fixLabel: string
      fixTooltip: string
      anywayLabel: string
      anywaySkills: boolean
      anywayWarning: string
    }

export function preRunSkillsDecision(check: RunnerSkillsCheck, taskId: string): PreRunSkillsDecision {
  if (check.status === 'present') return { kind: 'launch', skills: true, warning: null }
  if (check.status === 'unsupported')
    return { kind: 'launch', skills: false, warning: `Launched with the rules-only brief: ${check.detail}` }
  if (check.status === 'error')
    return {
      kind: 'launch',
      skills: false,
      warning: `Launched with the rules-only brief: could not check Dispatch skills (${check.message}).`
    }
  if (check.status === 'missing') {
    const { phrase, plural, boardOnly, someBoardOnly } = missingPhrase(check)
    const command = `dispatch skills install --global --runner ${check.runner}`
    const message = boardOnly
      ? `${upperFirst(phrase)} for ${check.runner} ${plural ? 'are' : 'is'} installed in the board only; agents started in Orca worktrees outside it won’t see ${plural ? 'them' : 'it'}.`
      : someBoardOnly
        ? `${upperFirst(phrase)} ${plural ? 'are' : 'is'} not installed globally for ${check.runner} (${formatList(check.projectOnly)} ${check.projectOnly.length > 1 ? 'are' : 'is'} in the board only, which worktrees won’t see).`
        : `${upperFirst(phrase)} ${plural ? 'are' : 'is'} not installed globally for ${check.runner}.`
    return {
      kind: 'prompt',
      action: 'install',
      canInstall: check.canInstall !== false,
      command,
      title: boardOnly
        ? `Dispatch skills for ${check.runner} are in the board only`
        : `Dispatch skills are missing for ${check.runner}`,
      message,
      consequence:
        "Launching without them uses the rules-only brief (Dispatch's critical rules and the basic protocol) instead of the dispatch-work and dispatch-plan skills.",
      fixLabel: 'Install skills and run',
      fixTooltip: `Runs ${command}, then runs ${taskId} with ${check.runner}. Copies you edited are left alone.`,
      anywayLabel: 'Run without skills',
      anywaySkills: false,
      anywayWarning: boardOnly
        ? `Launched with the rules-only brief: ${phrase} for ${check.runner} ${plural ? 'were' : 'was'} in the board only, not installed globally.`
        : `Launched with the rules-only brief: ${phrase} ${plural ? 'were' : 'was'} not installed globally for ${check.runner}.`
    }
  }
  const skillNames = formatList(check.outdated.map((o) => o.skill))
  const versions = [...new Set(check.outdated.map((o) => o.installedVersion ?? 'an unknown build'))]
  const plural = check.outdated.length > 1
  const currentVer = check.dispatchVersion ? ` ${check.dispatchVersion}` : ''
  const command = `dispatch skills update --runner ${check.runner}`
  return {
    kind: 'prompt',
    action: 'update',
    canInstall: check.canInstall !== false,
    command,
    title: `Dispatch skills for ${check.runner} are outdated`,
    message: `The global ${skillNames} for ${check.runner} ${plural ? 'are' : 'is'} older than dispatch${currentVer} (installed by ${formatList(versions)}).`,
    consequence: 'Agents still load the older skills, which may describe commands this dispatch build has changed.',
    fixLabel: 'Update skills and run',
    fixTooltip: `Runs ${command}, then runs ${taskId} with ${check.runner}. Copies you edited are left alone.`,
    anywayLabel: 'Run anyway',
    anywaySkills: true,
    anywayWarning: `Launched with outdated Dispatch skills for ${check.runner} (installed by ${formatList(versions)}; dispatch${currentVer ? ` is${currentVer}` : ' is newer'}).`
  }
}

/** A one-line note under the Run button when Setup already knows the chosen runner's skills need attention. */
export function runSkillsHint(check: RunnerSkillsCheck | null): string | null {
  if (!check || check.status === 'present' || check.status === 'error') return null
  if (check.status === 'unsupported') return `${check.detail} ${check.runner} will launch with the rules-only brief.`
  if (check.status === 'missing') {
    const { phrase, plural, boardOnly } = missingPhrase(check)
    const next =
      check.canInstall === false
        ? 'Run will show the install command or let you launch with the rules-only brief.'
        : boardOnly
          ? `Run will offer to install ${plural ? 'them' : 'it'} globally or launch with the rules-only brief.`
          : `Run will offer to install ${plural ? 'them' : 'it'} or launch with the rules-only brief.`
    return boardOnly
      ? `${upperFirst(phrase)} for ${check.runner} ${plural ? 'are' : 'is'} in the board only; worktrees won’t see ${plural ? 'them' : 'it'}. ${next}`
      : `${upperFirst(phrase)} ${plural ? 'are' : 'is'} not installed globally for ${check.runner}. ${next}`
  }
  const versions = [...new Set(check.outdated.map((o) => o.installedVersion ?? 'an unknown build'))]
  const currentVer = check.dispatchVersion ? ` ${check.dispatchVersion}` : ''
  const next =
    check.canInstall === false
      ? 'Run will show the update command or let you launch anyway.'
      : 'Run will offer to update them or launch anyway.'
  return `Global Dispatch skills for ${check.runner} are older than dispatch${currentVer} (installed by ${formatList(versions)}). ${next}`
}

function missingPhrase(check: Extract<RunnerSkillsCheck, { status: 'missing' }>): {
  phrase: string
  plural: boolean
  boardOnly: boolean
  someBoardOnly: boolean
} {
  const allMissing = check.allSkills.length > 0 && check.missing.length === check.allSkills.length
  const plural = allMissing || check.missing.length > 1
  const phrase = allMissing ? 'the Dispatch skills' : `the ${formatList(check.missing)} ${plural ? 'skills' : 'skill'}`
  const boardOnly = check.missing.length > 0 && check.projectOnly.length === check.missing.length
  return { phrase, plural, boardOnly, someBoardOnly: check.projectOnly.length > 0 && !boardOnly }
}

function formatList(items: readonly string[]): string {
  const unique = [...new Set(items)]
  if (unique.length <= 1) return unique[0] ?? ''
  return `${unique.slice(0, -1).join(', ')} and ${unique[unique.length - 1]}`
}

function upperFirst(t: string): string {
  return t ? `${t[0].toUpperCase()}${t.slice(1)}` : t
}
