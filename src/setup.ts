// The Setup section's report (ST-04, issue #21): the checks of src/setup-dispatch.ts,
// src/setup-doctor.ts, src/setup-skills.ts (ST-05), src/setup-cli.ts and src/harnesses.ts (ST-06)
// turned into what the panel draws. Each failing check
// names its cause and the command or button that fixes it, and the report says which panel actions
// a missing feature turns off (`blocked`), with the reason the panel shows next to them.
//
// `buildSetupReport` is pure. `SetupChecker` runs the checks and caches each result: the binaries
// per setting, doctor and the skills per board directory, and harnesses per repo. A settings change
// (`clear`) or Refresh (`force`) runs them again; concurrent asks share one run.
import { AGENT_INSTALLED_SINCE, FALLBACK_HARNESSES, harnessListFrom } from './harnesses.ts'
import { resolveOrcaBin, runOrca } from './orca-cli.ts'
import type {
  Harness,
  HarnessList,
  RunnerSkillsCheck,
  SetupCheckView,
  SetupFix,
  SetupGate,
  SetupProblem,
  SetupReport,
  SetupStatus
} from './protocol.ts'
import { checkGhCli, checkOrcaCli, GH_AFFECTS, GH_UNAFFECTED, ORCA_NEEDS, type GhCliCheck, type OrcaCliCheck } from './setup-cli.ts'
import { checkDispatchBinary, DISPATCH_FEATURES, FEATURE_INFO, type DispatchBinaryCheck, type DispatchFeature } from './setup-dispatch.ts'
import { checkBoardDoctor, type BoardDoctorCheck, type DoctorWarning } from './setup-doctor.ts'
import {
  checkSkills,
  list,
  runnerSkills,
  runnerSkillsCheck,
  SKILL_RUNNERS,
  SKILLS_DISPATCH_ISSUE,
  type RunnerSkills,
  type SkillLocation,
  type SkillsCheck
} from './setup-skills.ts'

export const DISPATCH_REPO_URL = 'https://github.com/PabloMoralesEscandon/Dispatch'
export const GH_INSTALL_URL = 'https://cli.github.com'

export type SetupInputs = {
  dispatch: DispatchBinaryCheck
  /** Null when no board is bound. */
  doctor: BoardDoctorCheck | null
  /** Null when dispatch was not found. */
  skills: SkillsCheck | null
  orca: OrcaCliCheck
  /** Null when the orca CLI was not found. */
  harnesses: HarnessList | null
  gh: GhCliCheck
  /** The board directory doctor ran in. */
  dir: string | null
  checkedAt: number
}

export function buildSetupReport(input: SetupInputs): SetupReport {
  const skillsChecked = input.skills?.status === 'checked'
  const checks = [
    dispatchView(input.dispatch),
    boardView(input.doctor, input.dispatch, input.dir, skillsChecked),
    skillsView(input.skills, input.dispatch, input.dir),
    orcaView(input.orca),
    harnessesView(input.harnesses, input.orca),
    ghView(input.gh)
  ]
  const rawSkills = input.dispatch.status === 'found' ? input.skills : null
  const perRunner: Record<string, RunnerSkillsCheck> | undefined = rawSkills
    ? Object.fromEntries(
        (rawSkills.status === 'checked'
          ? [...new Set([...SKILL_RUNNERS, ...rawSkills.locations.map((l) => l.runner)])]
          : [...SKILL_RUNNERS]
        ).map((r) => [r, runnerSkillsCheck(rawSkills, r)])
      )
    : undefined
  return {
    checkedAt: input.checkedAt,
    dir: input.dir,
    ok: checks.every((c) => c.status === 'ok' || c.status === 'skip'),
    checks,
    blocked: gates(input.dispatch, input.orca),
    ...(perRunner ? { runnerSkills: perRunner } : {})
  }
}

// ---------------------------------------------------------------------------------------- dispatch

function dispatchView(c: DispatchBinaryCheck): SetupCheckView {
  const title = 'Dispatch'
  if (c.status === 'missing') {
    const problem: SetupProblem = { cause: c.error.message, affects: 'the board and every action', fixes: [] }
    if (c.error.code === 'not_executable') problem.fixes.push({ kind: 'command', command: `chmod +x ${shellQuote(c.bin)}` })
    else if (c.source === 'setting') {
      problem.fixes.push({ kind: 'setting', key: 'dispatchPath', value: 'dispatch', label: 'Use dispatch from PATH' })
      problem.note = 'Or set the full path of your dispatch build in Settings → Dispatch Orca → dispatch binary.'
    } else {
      problem.note =
        'Build Dispatch as its README says and put it on your login PATH, or set its full path in Settings → Dispatch Orca → dispatch binary. `command -v dispatch` in a terminal prints the path.'
    }
    problem.fixes.push({ kind: 'link', url: DISPATCH_REPO_URL, label: 'Install Dispatch' })
    return { id: 'dispatch', title, status: 'fail', summary: `dispatch not found (${c.bin})`, problems: [problem], details: [] }
  }

  const missing = DISPATCH_FEATURES.filter((f) => c.features[f].state === 'no')
  const unknown = DISPATCH_FEATURES.filter((f) => c.features[f].state === 'unknown')
  const problems: SetupProblem[] = []
  if (missing.length > 0)
    problems.push({
      cause: `This dispatch build has no ${list(missing.map((f) => FEATURE_INFO[f].label))}.`,
      affects: [...new Set(missing.map((f) => FEATURE_INFO[f].needs))].join('; '),
      fixes: [
        ...missing.map((f): SetupFix => ({ kind: 'link', url: issueUrl(FEATURE_INFO[f].dispatchIssue), label: FEATURE_INFO[f].dispatchIssue })),
        { kind: 'link', url: DISPATCH_REPO_URL, label: 'Dispatch README' }
      ],
      note: 'Update Dispatch to a build from its master branch, then press Check again.'
    })
  for (const f of unknown)
    problems.push({
      cause: `Could not tell whether dispatch has ${FEATURE_INFO[f].label}: ${c.features[f].detail}`,
      affects: `${FEATURE_INFO[f].needs} may fail; the command itself will say why`,
      fixes: [{ kind: 'command', command: FEATURE_INFO[f].probe }]
    })
  const status: SetupStatus = missing.length > 0 ? 'fail' : unknown.length > 0 ? 'warn' : 'ok'
  const where = c.path ?? c.bin
  const version = c.version ? `dispatch ${c.version}` : 'dispatch (a build without --version)'
  return {
    id: 'dispatch',
    title,
    status,
    summary:
      status === 'ok'
        ? `${version}, every feature the panel uses`
        : missing.length > 0
          ? `${version}: no ${list(missing.map((f) => FEATURE_INFO[f].label))}`
          : `${version}: ${unknown.length} feature${unknown.length === 1 ? '' : 's'} unknown`,
    problems,
    details: [
      `${where}${c.source === 'setting' ? ' (from Settings)' : ' (from PATH)'}`,
      ...DISPATCH_FEATURES.map((f) => `${FEATURE_INFO[f].label}: ${STATE_WORD[c.features[f].state]}`)
    ]
  }
}

const STATE_WORD = { yes: 'yes', no: 'missing', unknown: 'unknown' } as const

function issueUrl(ref: string): string {
  const m = /^([\w.-]+)\/([\w.-]+)#(\d+)$/.exec(ref)
  return m ? `https://github.com/${m[1]}/${m[2]}/issues/${m[3]}` : DISPATCH_REPO_URL
}

// ------------------------------------------------------------------------------------------- board

/**
 * Doctor's skill warnings, which the skills check reports itself (for the runners the panel
 * launches): it already wants global copies, so `skills_project_only` is covered there too.
 */
const SKILL_KINDS = new Set(['skills_missing', 'skills_outdated', 'skills_project_only'])

function boardView(c: BoardDoctorCheck | null, dispatch: DispatchBinaryCheck, dir: string | null, skillsChecked: boolean): SetupCheckView {
  const title = 'Board health'
  if (!dir || !c) return { id: 'board', title, status: 'skip', summary: 'No board bound: nothing to check', problems: [], details: [] }
  if (dispatch.status === 'missing')
    return { id: 'board', title, status: 'skip', summary: 'Needs dispatch to run dispatch doctor', problems: [], details: [dir] }
  if (c.status === 'error') {
    if (c.error.code === 'no_board')
      return { id: 'board', title, status: 'skip', summary: 'No dispatch.json yet: nothing to check', problems: [], details: [dir] }
    return {
      id: 'board',
      title,
      status: 'warn',
      summary: 'dispatch doctor did not answer',
      problems: [{ cause: c.error.message, fixes: [{ kind: 'command', command: 'dispatch doctor', cwd: dir }] }],
      details: [dir]
    }
  }
  const counted = c.warnings.filter((w) => !w.shellOnly)
  const shown = counted.filter((w) => !(skillsChecked && w.kind !== null && SKILL_KINDS.has(w.kind)))
  const shellOnly = c.warnings.length - counted.length
  const details = [dir, ...(c.format === 'text' ? ['Read from the text report: this dispatch has no doctor --json.'] : [])]
  if (shellOnly > 0) details.push(`${shellOnly} terminal-only ${shellOnly === 1 ? 'warning' : 'warnings'} (shell completions, the workflow dispatch entry) not counted.`)
  if (counted.length > shown.length) details.push('Doctor’s skill warnings are under Dispatch skills.')
  const ok = shown.length === 0
  return {
    id: 'board',
    title,
    status: ok ? 'ok' : 'warn',
    summary: ok ? 'dispatch doctor: no warnings' : `dispatch doctor: ${shown.length} ${shown.length === 1 ? 'warning' : 'warnings'}`,
    problems: shown.map((w) => doctorProblem(w, dir)),
    details
  }
}

/** Command words a doctor fix hint can start with, to show it as a command to run. */
const COMMAND_START = /^(dispatch|ln|git|gh|chmod|mkdir)\s/

function doctorProblem(w: DoctorWarning, dir: string): SetupProblem {
  const problem: SetupProblem = { cause: w.message, fixes: [] }
  // Only Dispatch builds from before its ADR 0014 (skills-only) report a missing AGENTS.md.
  if (w.kind === 'agents_md_missing')
    problem.affects = 'agents started with Run with agent: their brief points at the board’s instructions'
  if (!w.fix) return problem
  // "dispatch skills install, then shorten AGENTS.md …": the command, then the rest as a note.
  const [head, ...rest] = w.fix.split(/,\s*(?=then\b)/)
  if (COMMAND_START.test(head)) {
    problem.fixes.push({ kind: 'command', command: head.trim(), cwd: dir })
    if (rest.length > 0) problem.note = capitalise(rest.join(', '))
  } else problem.note = capitalise(w.fix)
  return problem
}

// ------------------------------------------------------------------------------------------ skills

/**
 * The Dispatch skills for each runner Run with agent launches. Missing or outdated skills are a
 * warning, not a failure: an agent without them still has the brief, with Dispatch's critical
 * rules, so nothing is turned off.
 */
function skillsView(c: SkillsCheck | null, dispatch: DispatchBinaryCheck, dir: string | null): SetupCheckView {
  const title = 'Dispatch skills'
  if (dispatch.status === 'missing' || !c)
    return { id: 'skills', title, status: 'skip', summary: 'Needs dispatch to list its skills', problems: [], details: [] }
  const affects = 'agents started with Run with agent do not load the Dispatch skills and have only the critical rules in their brief'
  if (c.status === 'unsupported')
    return {
      id: 'skills',
      title,
      status: 'warn',
      summary: 'This dispatch has no skills command',
      problems: [
        {
          cause: `${c.detail} The Dispatch skills came with ${SKILLS_DISPATCH_ISSUE}.`,
          affects,
          fixes: [
            { kind: 'link', url: issueUrl(SKILLS_DISPATCH_ISSUE), label: SKILLS_DISPATCH_ISSUE },
            { kind: 'link', url: DISPATCH_REPO_URL, label: 'Dispatch README' }
          ],
          note: 'Update Dispatch to a build from its master branch, then press Check again.'
        }
      ],
      details: []
    }
  const listCommand = (cwd: string | null): SetupFix =>
    cwd ? { kind: 'command', command: 'dispatch skills list', cwd } : { kind: 'command', command: 'dispatch skills list --global' }
  if (c.status === 'error')
    return {
      id: 'skills',
      title,
      status: 'warn',
      summary: 'dispatch skills list did not answer',
      problems: [{ cause: c.error.message, fixes: [listCommand(dir)] }],
      details: dir ? [dir] : []
    }

  const runners = runnerSkills(c)
  const boardChecked = c.project
  const problems: SetupProblem[] = []
  const missing = runners.filter((r) => r.missing.length > 0)
  if (missing.length > 0) {
    // In the board only: every missing skill has a project copy, which agents in worktrees skip.
    const boardOnly = missing.filter((r) => r.projectOnly.length === r.missing.length)
    const absent = missing.filter((r) => r.projectOnly.length < r.missing.length)
    const sentences: string[] = []
    if (boardOnly.length > 0)
      sentences.push(
        `${upperFirst(skillWords(boardOnly, c.skills, (r) => r.missing))} for ${list(boardOnly.map((r) => r.runner))} ${boardOnly.some((r) => r.missing.length > 1) ? 'are' : 'is'} installed in the board only; agents started in worktrees outside it won’t see them.`
      )
    if (absent.length > 0)
      sentences.push(`${upperFirst(skillWords(absent, c.skills, (r) => r.missing))} ${absent.some((r) => r.missing.length > 1) ? 'are' : 'is'} not installed globally for ${list(absent.map((r) => r.runner))}.`)
    problems.push({
      cause: sentences.join(' '),
      affects,
      fixes: [
        { kind: 'skills', action: 'install', runners: missing.map((r) => r.runner), global: true, label: 'Install skills globally' },
        { kind: 'command', command: 'dispatch skills install --global' }
      ],
      note: 'Run with agent starts agents in Orca worktrees outside the workflow directory, where only your user skills folders (~/.claude/skills, ~/.agents/skills) are loaded.'
    })
  }
  const outdated = runners.filter((r) => r.outdated.length > 0)
  if (outdated.length > 0) {
    const copies = outdated.flatMap((r) => r.outdated)
    const versions = [...new Set(copies.map((l) => l.installedVersion ?? 'an unknown build'))]
    problems.push({
      cause: `The global ${list([...new Set(copies.map((l) => l.skill))])} for ${list(outdated.map((r) => r.runner))} ${copies.length === 1 ? 'is' : 'are'} older than dispatch${c.dispatchVersion ? ` ${c.dispatchVersion}` : ''} (installed by ${list(versions)}).`,
      affects: 'agents load skills that may describe commands this dispatch has changed',
      fixes: [
        { kind: 'skills', action: 'update', runners: outdated.map((r) => r.runner), global: !boardChecked, label: 'Update skills' },
        boardChecked && dir
          ? { kind: 'command', command: 'dispatch skills update', cwd: dir }
          : { kind: 'command', command: 'dispatch skills update --global' }
      ]
    })
  }

  const details = runners.map((r) => `${r.runner}: ${scopeWords(r)}`)
  for (const l of runners.flatMap((r) => r.kept)) details.push(keptLine(l))
  if (!boardChecked) details.push(dir ? 'The board has no dispatch.json yet: only global skills were checked.' : 'No board bound: only global skills were checked.')
  const version = c.dispatchVersion ? ` (dispatch ${c.dispatchVersion})` : ''
  return {
    id: 'skills',
    title,
    status: problems.length > 0 ? 'warn' : 'ok',
    summary:
      problems.length === 0
        ? `Installed globally for ${list(runners.map((r) => r.runner))}${version}`
        : missing.length > 0
          ? missing.every((r) => r.projectOnly.length === r.missing.length)
            ? `In the board only for ${list(missing.map((r) => r.runner))}: not seen from worktrees`
            : `Not installed globally for ${list(missing.map((r) => r.runner))}`
          : `Older than this dispatch for ${list(outdated.map((r) => r.runner))}`,
    problems,
    details
  }
}

/** "The Dispatch skills" when every runner lacks all of them, else the skill names (per runner if they differ). */
function skillWords(runners: RunnerSkills[], all: string[], pick: (r: RunnerSkills) => string[]): string {
  const sets = runners.map(pick)
  if (sets.every((x) => x.length === all.length)) return 'the Dispatch skills'
  if (sets.every((x) => x.join() === sets[0].join())) return list(sets[0])
  return runners.map((r) => `${list(pick(r))} (${r.runner})`).join(', ')
}

function upperFirst(t: string): string {
  return t ? `${t[0].toUpperCase()}${t.slice(1)}` : t
}

function scopeWords(r: RunnerSkills): string {
  const global = r.scopes.includes('global')
  const board = r.scopes.includes('project')
  const where = global && board ? 'globally and in the board' : global ? 'globally' : board ? 'in the board only' : 'none'
  return global && r.missing.length > 0 ? `${where} (no global ${list(r.missing)})` : where
}

function keptLine(l: SkillLocation): string {
  const why =
    l.status === 'modified'
      ? 'edited since it was installed; Install and Update leave it as it is'
      : l.status === 'newer'
        ? `installed by a newer dispatch (${l.installedVersion ?? 'unknown'}); update Dispatch to match`
        : 'not installed by Dispatch; Install and Update leave it as it is'
  return `${l.skill} for ${l.runner} (${l.path}): ${why}.`
}

// -------------------------------------------------------------------------------------------- orca

function orcaView(c: OrcaCliCheck): SetupCheckView {
  const title = 'orca CLI'
  if (c.status === 'missing') {
    const fixes: SetupFix[] = c.source === 'setting' ? [{ kind: 'setting', key: 'orcaPath', value: '', label: 'Use the orca inside Orca' }] : []
    return {
      id: 'orca',
      title,
      status: 'fail',
      summary: `orca CLI not found (${c.bin})`,
      problems: [{ cause: c.error.message, affects: ORCA_NEEDS, fixes }],
      details: []
    }
  }
  const from = { setting: 'from Settings', bundled: 'inside Orca', path: 'from PATH' }[c.source]
  return {
    id: 'orca',
    title,
    status: 'ok',
    summary: c.version ? `orca ${c.version}` : 'orca (version not reported)',
    problems: [],
    details: [`${c.path ?? c.bin} (${from})`]
  }
}

// --------------------------------------------------------------------------------------- harnesses

/**
 * The agent harnesses Orca reports (`orca agent installed`, ST-06, issue #23). When the command is
 * missing (Orca older than 1.4.263) or fails, Run with agent falls back to claude and codex, so
 * this warns and turns nothing off.
 */
function harnessesView(h: HarnessList | null, orca: OrcaCliCheck): SetupCheckView {
  const title = 'Agent harnesses'
  if (orca.status === 'missing' || !h)
    return { id: 'harnesses', title, status: 'skip', summary: 'Needs the orca CLI to list available harnesses', problems: [], details: [] }
  const hostNote = h.command && !h.command.includes(' --worktree ') ? ['Listed for this host.'] : []

  if (h.source === 'orca') {
    if (h.harnesses.length === 0)
      return {
        id: 'harnesses',
        title,
        status: 'warn',
        summary: 'No installed harnesses reported by Orca',
        problems: [
          {
            cause: h.message ?? 'Orca reports no installed agents that can start. Install one, or turn one on in Settings → Agents.',
            affects: 'Run with agent',
            fixes: [],
            note: 'After installing or enabling an agent, press Check again.'
          }
        ],
        details: hostNote
      }
    return {
      id: 'harnesses',
      title,
      status: 'ok',
      summary: h.harnesses.map(harnessSummaryLabel).join(', '),
      problems: [],
      details: [...h.harnesses.map(harnessDetailLine), ...hostNote]
    }
  }

  const fallbackHarnesses = h.harnesses.length > 0 ? h.harnesses : FALLBACK_HARNESSES
  const fallbackIds = list(fallbackHarnesses.map((item) => item.id))
  const affects = `Run with agent offers only ${fallbackIds} instead of every harness installed in Orca`
  const details = [`Fallback: ${fallbackHarnesses.map(harnessSummaryLabel).join(', ')}`]

  if (h.reason === 'unsupported')
    return {
      id: 'harnesses',
      title,
      status: 'warn',
      summary: `This Orca cannot list harnesses (needs Orca ${AGENT_INSTALLED_SINCE} or newer)`,
      problems: [
        {
          cause:
            h.message ??
            `This Orca cannot list installed agents: \`orca agent installed\` needs Orca ${AGENT_INSTALLED_SINCE} or newer. Offering ${fallbackIds}.`,
          affects,
          fixes: [],
          note: `Update Orca to ${AGENT_INSTALLED_SINCE} or newer, then press Check again.`
        }
      ],
      details
    }

  return {
    id: 'harnesses',
    title,
    status: 'warn',
    summary: 'Could not list harnesses from Orca',
    problems: [
      {
        cause: h.message ?? `Orca could not list installed agents. Offering ${fallbackIds}.`,
        affects,
        fixes: h.command ? [{ kind: 'command', command: quoteHarnessCommand(h.command) }] : []
      }
    ],
    details
  }
}

function harnessSummaryLabel(h: Harness): string {
  return h.default ? `${h.name} (default)` : h.name
}

function harnessDetailLine(h: Harness): string {
  if (h.name === h.id) return h.default ? `${h.id} (default)` : h.id
  return h.default ? `${h.name} (${h.id}, default)` : `${h.name} (${h.id})`
}

function quoteHarnessCommand(command: string): string {
  const m = /^(orca agent installed --worktree )(.+)( --json)$/.exec(command)
  return m ? `${m[1]}${shellQuote(m[2])}${m[3]}` : command
}

// ---------------------------------------------------------------------------------------------- gh

function ghView(c: GhCliCheck): SetupCheckView {
  const title = 'GitHub CLI (gh)'
  const affects = `${GH_AFFECTS.join('; ')}. ${GH_UNAFFECTED} work without it`
  if (c.status === 'missing')
    return {
      id: 'gh',
      title,
      status: 'warn',
      summary: 'gh not found',
      problems: [
        {
          cause: c.error.message,
          affects,
          fixes: [
            { kind: 'link', url: GH_INSTALL_URL, label: 'Install gh' },
            { kind: 'command', command: 'gh auth login' }
          ]
        }
      ],
      details: []
    }
  const details = [`${c.path ?? c.bin}${c.version ? ` (gh ${c.version})` : ''}`]
  if (c.ok) return { id: 'gh', title, status: 'ok', summary: c.auth.detail.replace(/\.$/, ''), problems: [], details }
  const host = c.auth.state === 'auth_failed' ? c.auth.accounts.find((a) => a.active)?.host ?? c.auth.accounts[0]?.host : undefined
  const login = host && host !== 'github.com' ? `gh auth login --hostname ${host}` : 'gh auth login'
  return {
    id: 'gh',
    title,
    status: 'warn',
    summary: c.auth.state === 'logged_out' ? 'gh is not logged in' : c.auth.state === 'auth_failed' ? 'gh’s login does not work' : 'gh login unknown',
    problems: [{ cause: c.auth.detail, affects, fixes: [{ kind: 'command', command: c.auth.state === 'unknown' ? 'gh auth status' : login }] }],
    details
  }
}

// ------------------------------------------------------------------------------------------- gates

/**
 * What a missing feature turns off. A feature whose probe was not understood (`unknown`) turns
 * nothing off: the real command runs and says why if it fails.
 */
export function gates(dispatch: DispatchBinaryCheck, orca: OrcaCliCheck): Partial<Record<SetupGate, string>> {
  const out: Partial<Record<SetupGate, string>> = {}
  const no = (f: DispatchFeature) => dispatch.status === 'found' && dispatch.features[f].state === 'no'
  const update = (f: DispatchFeature) => `This dispatch has no ${FEATURE_INFO[f].label} (${FEATURE_INFO[f].dispatchIssue}): update Dispatch. See Setup.`
  if (dispatch.status === 'missing') {
    const why = `${dispatch.error.message} See Setup.`
    out.actions = why
    out.run = why
    out.issues = why
    return out
  }
  if (no('json_mutations')) {
    out.actions = update('json_mutations')
    out.run = out.actions
    out.issues = out.actions
  }
  if (!out.run && no('workspace_adopt')) out.run = update('workspace_adopt')
  if (!out.run && orca.status === 'missing') out.run = `${orca.error.message} See Setup.`
  if (!out.issues && no('issue_links')) out.issues = update('issue_links')
  return out
}

// ------------------------------------------------------------------------------------------ runner

export type SetupConfig = { dispatchPath: string; orcaPath: string }

export type SetupRunners = {
  dispatch: (bin: string) => Promise<DispatchBinaryCheck>
  doctor: (bin: string, dir: string) => Promise<BoardDoctorCheck>
  skills: (bin: string, dir: string | null) => Promise<SkillsCheck>
  orca: (setting: string) => Promise<OrcaCliCheck>
  harnesses: (setting: string, repoId: string | null) => Promise<HarnessList>
  gh: () => Promise<GhCliCheck>
  now: () => number
}

/** The real checks. `ghBin` is for tests: the plugin has no setting for gh and finds it on PATH. */
export function defaultRunners(
  ghBin = 'gh',
  execPath: string = process.execPath,
  harnesses?: (setting: string, repoId: string | null) => Promise<HarnessList>
): SetupRunners {
  return {
    dispatch: (bin) => checkDispatchBinary({ bin }),
    doctor: (bin, cwd) => checkBoardDoctor({ bin, cwd }),
    skills: (bin, dir) => checkSkills({ bin, dir }),
    orca: (setting) => checkOrcaCli({ setting, execPath }),
    harnesses:
      harnesses ??
      (async (setting) => {
        const bin = resolveOrcaBin(setting, execPath)
        const args = ['agent', 'installed']
        const out = await runOrca(args, { bin, timeoutMs: 15_000 })
        return harnessListFrom(out, ['orca', ...args, '--json'].join(' '), Date.now())
      }),
    gh: () => checkGhCli({ bin: ghBin }),
    now: () => Date.now()
  }
}

type Cached<T> = { key: string; at: number; value: Promise<T> }

/**
 * Runs the Setup checks and keeps each result until `clear` (a setting changed) or a forced run.
 * The keys hold what a result depends on, so a different binary, board or repo runs its check anew.
 */
export class SetupChecker {
  private dispatch: Cached<DispatchBinaryCheck> | null = null
  private orca: Cached<OrcaCliCheck> | null = null
  private gh: Cached<GhCliCheck> | null = null
  private doctors = new Map<string, Cached<BoardDoctorCheck>>()
  /** Keyed by board directory, '' for none. */
  private skills = new Map<string, Cached<SkillsCheck>>()
  /** Keyed by Orca repo id, '' for this host (no repo focused). */
  private harnesses = new Map<string, Cached<HarnessList>>()

  constructor(private readonly runners: SetupRunners) {}

  clear(): void {
    this.dispatch = null
    this.orca = null
    this.gh = null
    this.doctors.clear()
    this.skills.clear()
    this.harnesses.clear()
  }

  /** Drops the skills results (Install or Update skills ran), so the next report lists them again. */
  clearSkills(): void {
    this.skills.clear()
  }

  /** Drops the harness results (`agents.installed` was forced), so the next report reads them again. */
  clearHarnesses(): void {
    this.harnesses.clear()
  }

  /** Stores a fresh skills check (from the pre-run check), keeping Setup in sync without listing twice. */
  cacheSkills(dispatchPath: string, dir: string | null, check: SkillsCheck): void {
    this.skills.set(dir ?? '', { key: `${dispatchPath}\n${dir ?? ''}`, at: this.runners.now(), value: Promise.resolve(check) })
  }

  async report(cfg: SetupConfig, dir: string | null, force = false, repoId: string | null = null): Promise<SetupReport> {
    if (force) this.clear()
    const dispatchKey = cfg.dispatchPath
    const orcaKey = cfg.orcaPath
    this.dispatch = this.reuse(this.dispatch, dispatchKey, () => this.runners.dispatch(cfg.dispatchPath))
    this.orca = this.reuse(this.orca, orcaKey, () => this.runners.orca(cfg.orcaPath))
    this.gh = this.reuse(this.gh, '', () => this.runners.gh())
    const dispatch = this.dispatch
    const orca = this.orca
    const gh = this.gh
    const dispatchReady = dispatch.value.then((binary) => {
      let doctor: Cached<BoardDoctorCheck> | null = null
      let skills: Cached<SkillsCheck> | null = null
      if (dir && binary.status === 'found') {
        const doctorKey = `${dispatchKey}\n${dir}`
        doctor = this.reuse(this.doctors.get(dir) ?? null, doctorKey, () => this.runners.doctor(cfg.dispatchPath, dir))
        if (this.dispatch === dispatch) this.doctors.set(dir, doctor)
      }
      if (binary.status === 'found') {
        const skillsKey = `${dispatchKey}\n${dir ?? ''}`
        skills = this.reuse(this.skills.get(dir ?? '') ?? null, skillsKey, () => this.runners.skills(cfg.dispatchPath, dir))
        if (this.dispatch === dispatch) this.skills.set(dir ?? '', skills)
      }
      return { binary, doctor, skills }
    })
    const orcaReady = orca.value.then((o) => {
      let harnesses: Cached<HarnessList> | null = null
      if (o.status === 'found') {
        const harnessKey = `${orcaKey}\n${repoId ?? ''}`
        harnesses = this.reuse(this.harnesses.get(repoId ?? '') ?? null, harnessKey, () => this.runners.harnesses(cfg.orcaPath, repoId))
        if (this.orca === orca) this.harnesses.set(repoId ?? '', harnesses)
      }
      return { orca: o, harnesses }
    })
    const [{ binary, doctor, skills }, { orca: o, harnesses: hCached }, g] = await Promise.all([dispatchReady, orcaReady, gh.value])
    const [d, k, h] = await Promise.all([doctor?.value ?? null, skills?.value ?? null, hCached?.value ?? null])
    return buildSetupReport({
      dispatch: binary,
      doctor: d,
      skills: k,
      orca: o,
      harnesses: h,
      gh: g,
      dir,
      checkedAt: Math.min(dispatch.at, orca.at, gh.at, doctor?.at ?? Infinity, skills?.at ?? Infinity, hCached?.at ?? Infinity)
    })
  }

  private reuse<T>(cached: Cached<T> | null, key: string, run: () => Promise<T>): Cached<T> {
    if (cached && cached.key === key) return cached
    const entry: Cached<T> = { key, at: this.runners.now(), value: run() }
    // A check that threw is not kept: the next ask runs it again.
    entry.value.catch(() => {
      if (this.dispatch === (entry as unknown)) this.dispatch = null
      if (this.orca === (entry as unknown)) this.orca = null
      if (this.gh === (entry as unknown)) this.gh = null
      for (const [k, v] of this.doctors) if (v === (entry as unknown)) this.doctors.delete(k)
      for (const [k, v] of this.skills) if (v === (entry as unknown)) this.skills.delete(k)
      for (const [k, v] of this.harnesses) if (v === (entry as unknown)) this.harnesses.delete(k)
    })
    return entry
  }
}

// ------------------------------------------------------------------------------------------- words

function capitalise(s: string): string {
  const t = s.trim()
  return t ? `${t[0].toUpperCase()}${t.slice(1)}${/[.!?]$/.test(t) ? '' : '.'}` : t
}

/** Quotes a path for a shell command shown to copy, when it needs quoting. */
function shellQuote(s: string): string {
  return /^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`
}
