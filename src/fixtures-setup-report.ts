// Setup reports (ST-04) built from recorded output: the five Dispatch builds' probes
// (src/fixtures-setup.ts), `dispatch doctor` (src/fixtures-doctor.ts), `dispatch skills list`
// (src/fixtures-skills.ts), `orca agent installed` (src/fixtures-harnesses.ts) and orca and gh
// (src/fixtures-setup-cli.ts), parsed by the checks' own parsers. Tests and check scenarios use
// these; Orca never loads this file.
import { DOCTOR, type DoctorScenario } from './fixtures-doctor.ts'
import { HARNESS_ORCA, recordedHarnessList, type HarnessScenario } from './fixtures-harnesses.ts'
import { SETUP_DISPATCH, type SetupBuild } from './fixtures-setup.ts'
import { SETUP_GH, SETUP_ORCA, type GhRun } from './fixtures-setup-cli.ts'
import { harnessListFrom } from './harnesses.ts'
import type { HarnessList, SetupReport } from './protocol.ts'
import { buildSetupReport } from './setup.ts'
import { parseGhAuthJson, parseGhVersion, parseOrcaVersion, type GhCliCheck, type OrcaCliCheck } from './setup-cli.ts'
import {
  DISPATCH_FEATURES,
  parseAdoptProbe,
  parseIssueProbe,
  parseMutationsProbe,
  parseReadsProbe,
  parseVersion,
  type DispatchBinaryCheck,
  type DispatchFeature,
  type FeatureResult
} from './setup-dispatch.ts'
import { CLAUDE_MD_MISSING, parseDoctorJson, type BoardDoctorCheck } from './setup-doctor.ts'
import { SKILLS, type SkillsScenario } from './fixtures-skills.ts'
import { parseSkillsList, type SkillsCheck } from './setup-skills.ts'

export const SETUP_BIN = '/Users/me/bin/dispatch'
export const SETUP_DIR = '/Users/me/orca/dispatch-board'

const PARSERS: Record<DispatchFeature, (run: { code: number; stdout: string; stderr: string }) => FeatureResult> = {
  json_reads: parseReadsProbe,
  json_mutations: parseMutationsProbe,
  workspace_adopt: parseAdoptProbe,
  issue_links: parseIssueProbe
}

/** What checkDispatchBinary finds for a recorded build, run from the dispatchPath setting. */
export function recordedDispatch(build: SetupBuild): DispatchBinaryCheck {
  const runs = SETUP_DISPATCH[build]
  const features = {} as Record<DispatchFeature, FeatureResult>
  for (const f of DISPATCH_FEATURES) features[f] = PARSERS[f](runs[f])
  return {
    status: 'found',
    bin: SETUP_BIN,
    source: 'setting',
    path: SETUP_BIN,
    version: parseVersion(runs.version),
    features,
    ok: DISPATCH_FEATURES.every((f) => features[f].state === 'yes')
  }
}

export const DISPATCH_MISSING: DispatchBinaryCheck = {
  status: 'missing',
  bin: 'dispatch',
  source: 'path',
  error: {
    code: 'not_installed',
    command: 'dispatch --version',
    message: 'Could not find the dispatch binary (dispatch). Install Dispatch or set its path in Settings.'
  }
}

/** What checkBoardDoctor finds for a recorded `doctor --json` report; `claudeMd: false` adds the plugin's own warning. */
export function recordedDoctor(scenario: DoctorScenario, { claudeMd = scenario !== 'no_instructions' && scenario !== 'no_claude_md' } = {}): BoardDoctorCheck {
  const parsed = parseDoctorJson(DOCTOR[scenario])
  if (parsed.kind !== 'report') throw new Error(`${scenario} is not a doctor report`)
  const warnings = [...parsed.warnings]
  if (parsed.boardLoaded && !claudeMd) warnings.push(CLAUDE_MD_MISSING)
  return { status: 'checked', format: 'json', boardLoaded: parsed.boardLoaded, warnings, ok: warnings.every((w) => w.shellOnly) }
}

/** What checkSkills finds for a recorded `skills list --json` (or the pre-skills build's answer). */
export function recordedSkills(scenario: SkillsScenario): SkillsCheck {
  return parseSkillsList(SKILLS[scenario])
}

export const ORCA_FOUND: OrcaCliCheck = {
  status: 'found',
  bin: '/Applications/Orca.app/Contents/Resources/bin/orca',
  source: 'bundled',
  path: '/Applications/Orca.app/Contents/Resources/bin/orca',
  version: parseOrcaVersion(SETUP_ORCA.version)
}

export function recordedGh(auth: Extract<GhRun, `json_${string}`>): GhCliCheck {
  const parsed = parseGhAuthJson(SETUP_GH[auth])
  if (!parsed) throw new Error(`${auth} is not gh auth status --json`)
  return { status: 'found', bin: 'gh', path: '/opt/homebrew/bin/gh', version: parseGhVersion(SETUP_GH.version), auth: parsed, ok: parsed.state === 'logged_in' }
}

export const GH_MISSING: GhCliCheck = {
  status: 'missing',
  bin: 'gh',
  error: { code: 'not_installed', message: 'Could not find gh (gh) on your PATH. Install the GitHub CLI and run gh auth login.' }
}

/** What `orca agent installed` reports for a recorded run (src/fixtures-harnesses.ts), or `'empty'` for none. */
export function recordedHarnesses(scenario: HarnessScenario | 'empty' = 'installed'): HarnessList {
  if (scenario === 'empty') {
    const command = `orca ${HARNESS_ORCA.installed.argv.join(' ')}`
    return harnessListFrom({ ok: true, value: { agents: [] } }, command, 1_764_000_000_000)
  }
  return recordedHarnessList(scenario)
}

export type ReportParts = {
  dispatch?: DispatchBinaryCheck
  doctor?: BoardDoctorCheck | null
  skills?: SkillsCheck | null
  orca?: OrcaCliCheck
  harnesses?: HarnessList | null
  gh?: GhCliCheck
  dir?: string | null
}

/**
 * A report from recorded parts; by default every check passes (master build, a clean board, the
 * skills installed globally, Orca's installed harnesses, gh logged in).
 */
export function recordedReport(parts: ReportParts = {}): SetupReport {
  const dir = parts.dir === undefined ? SETUP_DIR : parts.dir
  const orca = parts.orca ?? ORCA_FOUND
  return buildSetupReport({
    dispatch: parts.dispatch ?? recordedDispatch('master'),
    doctor: parts.doctor === undefined ? (dir ? recordedDoctor('clean') : null) : parts.doctor,
    skills: parts.skills === undefined ? recordedSkills(dir ? 'list_global' : 'list_no_board') : parts.skills,
    orca,
    harnesses: parts.harnesses === undefined ? (orca.status === 'found' ? recordedHarnesses('installed') : null) : parts.harnesses,
    gh: parts.gh ?? recordedGh('json_logged_in'),
    dir,
    checkedAt: 1_764_000_000_000
  })
}
