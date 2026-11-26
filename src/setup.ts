// The Setup section's report (ST-04, issue #21): the four checks of src/setup-dispatch.ts,
// src/setup-doctor.ts and src/setup-cli.ts turned into what the panel draws. Each failing check
// names its cause and the command or button that fixes it, and the report says which panel actions
// a missing feature turns off (`blocked`), with the reason the panel shows next to them.
//
// `buildSetupReport` is pure. `SetupChecker` runs the checks and caches each result: the binaries
// per setting, doctor per board directory. A settings change (`clear`) or Refresh (`force`) runs
// them again; concurrent asks share one run.
import type { SetupCheckView, SetupFix, SetupGate, SetupProblem, SetupReport, SetupStatus } from './protocol.ts'
import { checkGhCli, checkOrcaCli, GH_AFFECTS, GH_UNAFFECTED, ORCA_NEEDS, type GhCliCheck, type OrcaCliCheck } from './setup-cli.ts'
import { checkDispatchBinary, DISPATCH_FEATURES, FEATURE_INFO, type DispatchBinaryCheck, type DispatchFeature } from './setup-dispatch.ts'
import { checkBoardDoctor, type BoardDoctorCheck, type DoctorWarning } from './setup-doctor.ts'

export const DISPATCH_REPO_URL = 'https://github.com/PabloMoralesEscandon/Dispatch'
export const GH_INSTALL_URL = 'https://cli.github.com'

export type SetupInputs = {
  dispatch: DispatchBinaryCheck
  /** Null when no board is bound. */
  doctor: BoardDoctorCheck | null
  orca: OrcaCliCheck
  gh: GhCliCheck
  /** The board directory doctor ran in. */
  dir: string | null
  checkedAt: number
}

export function buildSetupReport(input: SetupInputs): SetupReport {
  const checks = [dispatchView(input.dispatch), boardView(input.doctor, input.dispatch, input.dir), orcaView(input.orca), ghView(input.gh)]
  return {
    checkedAt: input.checkedAt,
    dir: input.dir,
    ok: checks.every((c) => c.status === 'ok' || c.status === 'skip'),
    checks,
    blocked: gates(input.dispatch, input.orca)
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

function boardView(c: BoardDoctorCheck | null, dispatch: DispatchBinaryCheck, dir: string | null): SetupCheckView {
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
  const shown = c.warnings.filter((w) => !w.shellOnly)
  const shellOnly = c.warnings.length - shown.length
  const details = [dir, ...(c.format === 'text' ? ['Read from the text report: this dispatch has no doctor --json.'] : [])]
  if (shellOnly > 0) details.push(`${shellOnly} terminal-only ${shellOnly === 1 ? 'warning' : 'warnings'} (shell completions, the workflow dispatch entry) not counted.`)
  return {
    id: 'board',
    title,
    status: c.ok ? 'ok' : 'warn',
    summary: c.ok ? 'dispatch doctor: no warnings' : `dispatch doctor: ${shown.length} ${shown.length === 1 ? 'warning' : 'warnings'}`,
    problems: shown.map((w) => doctorProblem(w, dir)),
    details
  }
}

/** Command words a doctor fix hint can start with, to show it as a command to run. */
const COMMAND_START = /^(dispatch|ln|git|gh|chmod|mkdir)\s/

function doctorProblem(w: DoctorWarning, dir: string): SetupProblem {
  const problem: SetupProblem = { cause: w.message, fixes: [] }
  if (w.kind === 'agents_md_missing' || w.kind === 'claude_md_missing')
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
  orca: (setting: string) => Promise<OrcaCliCheck>
  gh: () => Promise<GhCliCheck>
  now: () => number
}

/** The real checks. `ghBin` is for tests: the plugin has no setting for gh and finds it on PATH. */
export function defaultRunners(ghBin = 'gh', execPath: string = process.execPath): SetupRunners {
  return {
    dispatch: (bin) => checkDispatchBinary({ bin }),
    doctor: (bin, cwd) => checkBoardDoctor({ bin, cwd }),
    orca: (setting) => checkOrcaCli({ setting, execPath }),
    gh: () => checkGhCli({ bin: ghBin }),
    now: () => Date.now()
  }
}

type Cached<T> = { key: string; at: number; value: Promise<T> }

/**
 * Runs the Setup checks and keeps each result until `clear` (a setting changed) or a forced run.
 * The keys hold what a result depends on, so a different binary or board runs its check anew.
 */
export class SetupChecker {
  private dispatch: Cached<DispatchBinaryCheck> | null = null
  private orca: Cached<OrcaCliCheck> | null = null
  private gh: Cached<GhCliCheck> | null = null
  private doctors = new Map<string, Cached<BoardDoctorCheck>>()

  constructor(private readonly runners: SetupRunners) {}

  clear(): void {
    this.dispatch = null
    this.orca = null
    this.gh = null
    this.doctors.clear()
  }

  async report(cfg: SetupConfig, dir: string | null, force = false): Promise<SetupReport> {
    if (force) this.clear()
    const dispatchKey = cfg.dispatchPath
    this.dispatch = this.reuse(this.dispatch, dispatchKey, () => this.runners.dispatch(cfg.dispatchPath))
    this.orca = this.reuse(this.orca, cfg.orcaPath, () => this.runners.orca(cfg.orcaPath))
    this.gh = this.reuse(this.gh, '', () => this.runners.gh())
    const dispatch = this.dispatch
    const orca = this.orca
    const gh = this.gh
    let doctor: Cached<BoardDoctorCheck> | null = null
    const binary = await dispatch.value
    if (dir && binary.status === 'found') {
      const doctorKey = `${dispatchKey}\n${dir}`
      doctor = this.reuse(this.doctors.get(dir) ?? null, doctorKey, () => this.runners.doctor(cfg.dispatchPath, dir))
      this.doctors.set(dir, doctor)
    }
    const [o, g, d] = await Promise.all([orca.value, gh.value, doctor?.value ?? null])
    return buildSetupReport({
      dispatch: binary,
      doctor: d,
      orca: o,
      gh: g,
      dir,
      checkedAt: Math.min(dispatch.at, orca.at, gh.at, doctor?.at ?? Infinity)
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
    })
    return entry
  }
}

// ------------------------------------------------------------------------------------------- words

function list(items: string[]): string {
  const unique = [...new Set(items)]
  if (unique.length <= 1) return unique[0] ?? ''
  return `${unique.slice(0, -1).join(', ')} and ${unique[unique.length - 1]}`
}

function capitalise(s: string): string {
  const t = s.trim()
  return t ? `${t[0].toUpperCase()}${t.slice(1)}${/[.!?]$/.test(t) ? '' : '.'}` : t
}

/** Quotes a path for a shell command shown to copy, when it needs quoting. */
function shellQuote(s: string): string {
  return /^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`
}
