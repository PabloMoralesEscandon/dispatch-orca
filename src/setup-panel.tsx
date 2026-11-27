// The panel's Setup section (ST-04, issue #21): the worker's `setup.check` report, open when a
// check fails and collapsed when all pass. Each problem names its cause, what it turns off, and the
// command or button that fixes it. `blockedReason` tells the inspector and the board which actions
// a missing feature turns off, with the reason drawn next to them. Install skills and Update skills
// (ST-05) ask the worker to run `dispatch skills install|update`, then check again.
import { atom, Badge, Box, Button, Code, Collapsible, plugin, read, RelativeTime, Row, set, settings, shell, Stack, Text } from 'orca'
import { requestError } from './actions.ts'
import type { RunnerSkillsCheck, SetupCheckView, SetupFix, SetupGate, SetupProblem, SetupReport, SetupStatus } from './protocol.ts'

type SetupState =
  | { status: 'idle' }
  | { status: 'loading'; dir: string | null; repoId: string | null; report: SetupReport | null }
  | { status: 'ok'; dir: string | null; repoId: string | null; report: SetupReport }
  | { status: 'error'; dir: string | null; repoId: string | null; message: string; report: SetupReport | null }

export const setupState = atom<SetupState>('setupState', { status: 'idle' })
/**
 * The person's open/closed choice, kept only while the failing checks stay the same: a new failure
 * opens the section again.
 */
const setupToggle = atom<{ signature: string; open: boolean } | null>('setupToggle', null)
/** Why the last fix button failed. */
const fixError = atom<string | null>('setupFixError', null)
/** The skills action running, if any, and what the last one did. */
const skillsBusy = atom<'install' | 'update' | null>('setupSkillsBusy', null)
const skillsNotice = atom<{ ok: boolean; message: string; warnings: string[] } | null>('setupSkillsNotice', null)

let seq = 0

/**
 * Asks the worker for the Setup report. The worker caches the checks; `force` runs them again
 * (Refresh, Check again). Without `force`, a check for the same board and repo as last time is
 * skipped unless `always` is set (the panel opened, or a setting changed).
 */
export async function checkSetup(
  dir: string | null,
  { force = false, always = false, repoId = null }: { force?: boolean; always?: boolean; repoId?: string | null } = {}
): Promise<void> {
  const prev = read(setupState)
  if (!force && !always && prev.status !== 'idle' && dir === prev.dir && repoId === prev.repoId) return
  // What Install or Update skills did belongs to the board it ran for.
  if (prev.status !== 'idle' && dir !== prev.dir) set(skillsNotice, null)
  const mine = ++seq
  const before = currentReport()
  set(setupState, { status: 'loading', dir, repoId, report: before })
  try {
    // Probing dispatch, doctor, harnesses and gh auth status can take several seconds on a cold start.
    const report = await plugin.request(
      'setup.check',
      { dir, ...(repoId ? { repoId } : {}), ...(force ? { force: true } : {}) },
      { timeoutMs: 60_000 }
    )
    if (mine === seq) set(setupState, { status: 'ok', dir, repoId, report })
  } catch (e) {
    if (mine === seq) set(setupState, { status: 'error', dir, repoId, message: requestError(e).message, report: before })
  }
}

function currentReport(): SetupReport | null {
  const s = read(setupState)
  return s.status === 'idle' ? null : s.report
}

/** Why `gate` is off, or null when it is not (or Setup has not answered yet). */
export function blockedReason(gate: SetupGate): string | null {
  return currentReport()?.blocked[gate] ?? null
}

/** The last Setup report's skills status for `runner` on `dir`, or null when not yet checked for this board. */
export function runnerSkillsStatus(dir: string, runner: string): RunnerSkillsCheck | null {
  const report = currentReport()
  if (!report || report.dir !== dir || !report.runnerSkills) return null
  if (runner in report.runnerSkills) return report.runnerSkills[runner]
  const sample = Object.values(report.runnerSkills)[0]
  if (!sample || sample.status === 'error') return null
  if (sample.status === 'unsupported') return { status: 'unsupported', runner, detail: sample.detail }
  return { status: 'unsupported', runner, detail: `This dispatch build does not manage skills for ${runner}.` }
}

/** A one-line note of why something is off, for next to the controls it turns off. */
export function BlockedNote({ gate }: { gate: SetupGate }) {
  const why = blockedReason(gate)
  return why ? (
    <Text size="xs" tone="warning">
      {why}
    </Text>
  ) : null
}

const STATUS_TONE: Record<SetupStatus, 'success' | 'warning' | 'danger' | 'neutral'> = {
  ok: 'success',
  warn: 'warning',
  fail: 'danger',
  skip: 'neutral'
}
const STATUS_WORD: Record<SetupStatus, string> = { ok: 'ok', warn: 'check', fail: 'missing', skip: 'skipped' }

function signature(report: SetupReport): string {
  return report.checks
    .filter((c) => c.status === 'warn' || c.status === 'fail')
    .map((c) => `${c.id}:${c.status}:${c.summary}`)
    .join('|')
}

export function SetupSection() {
  const state = read(setupState)
  if (state.status === 'idle') return null
  const report = state.report
  if (!report)
    return state.status === 'error' ? (
      <Collapsible title="Setup" description="Could not run the checks" defaultOpen={false}>
        <Stack gap="xs">
          <Text size="sm" tone="warning">
            {state.message}
          </Text>
          <CheckAgain dir={state.dir} repoId={state.repoId} />
        </Stack>
      </Collapsible>
    ) : (
      <Text muted size="xs">
        Checking setup…
      </Text>
    )
  const sig = signature(report)
  const toggle = read(setupToggle)
  const open = toggle && toggle.signature === sig ? toggle.open : !report.ok
  const failing = report.checks.filter((c) => c.status === 'warn' || c.status === 'fail')
  return (
    <Collapsible
      title="Setup"
      description={report.ok ? 'All checks pass' : `${failing.length} ${failing.length === 1 ? 'check needs' : 'checks need'} attention`}
      open={open}
      onChange={(next) => set(setupToggle, { signature: sig, open: next })}
    >
      <Stack gap="sm">
        {report.checks.map((c) => (
          <CheckBlock key={c.id} check={c} dir={report.dir} />
        ))}
        <SkillsNotice />
        {state.status === 'error' ? (
          <Text size="xs" tone="warning">
            {`Could not check again: ${state.message}`}
          </Text>
        ) : null}
        {read(fixError) ? (
          <Text size="xs" tone="danger">
            {read(fixError) as string}
          </Text>
        ) : null}
        <Row gap="xs" align="center">
          <CheckAgain dir={state.dir} repoId={state.repoId} />
          {state.status === 'loading' ? (
            <Text muted size="xs">
              Checking…
            </Text>
          ) : (
            <Text muted size="xs">
              Checked <RelativeTime at={report.checkedAt} />; kept until a setting changes or you press Refresh.
            </Text>
          )}
        </Row>
      </Stack>
    </Collapsible>
  )
}

function CheckAgain({ dir, repoId }: { dir: string | null; repoId: string | null }) {
  return (
    <Button
      size="xs"
      variant="outline"
      icon="refresh"
      disabled={read(setupState).status === 'loading'}
      onPress={() => checkSetup(dir, { force: true, repoId })}
    >
      Check again
    </Button>
  )
}

function SkillsNotice() {
  const n = read(skillsNotice)
  if (!n) return null
  return (
    <Stack gap="xs">
      <Text size="xs" tone={n.ok ? 'success' : 'danger'}>
        {n.message}
      </Text>
      {n.warnings.map((w) => (
        <Text key={w} size="xs" tone="warning">
          {w}
        </Text>
      ))}
    </Stack>
  )
}

function CheckBlock({ check, dir }: { check: SetupCheckView; dir: string | null }) {
  return (
    <Box border radius="sm" paddingX="sm" paddingY="xs">
      <Stack gap="xs">
        <Row gap="xs" align="center" wrap>
          <Text size="sm" weight="semibold">
            {check.title}
          </Text>
          <Badge tone={STATUS_TONE[check.status]}>{STATUS_WORD[check.status]}</Badge>
        </Row>
        <Text size="xs" muted={check.status === 'ok' || check.status === 'skip'}>
          {check.summary}
        </Text>
        {check.problems.map((p, i) => (
          <ProblemBlock key={`${i}:${p.cause}`} problem={p} dir={dir} />
        ))}
        {check.details.map((d) => (
          <Text key={d} size="xs" muted>
            {d}
          </Text>
        ))}
      </Stack>
    </Box>
  )
}

function ProblemBlock({ problem, dir }: { problem: SetupProblem; dir: string | null }) {
  const commands = problem.fixes.filter((f): f is Extract<SetupFix, { kind: 'command' }> => f.kind === 'command')
  const buttons = problem.fixes.filter((f): f is Exclude<SetupFix, { kind: 'command' }> => f.kind !== 'command')
  return (
    <Stack gap="xs">
      <Text size="sm">{problem.cause}</Text>
      {problem.affects ? (
        <Text size="xs" muted>
          {`Affects: ${problem.affects}.`}
        </Text>
      ) : null}
      {commands.map((c) => (
        <Stack key={c.command} gap="xs">
          <Code block>{c.command}</Code>
          {c.cwd ? (
            <Text size="xs" muted>
              {`Run it in ${c.cwd}`}
            </Text>
          ) : null}
        </Stack>
      ))}
      {problem.note ? <Text size="xs">{problem.note}</Text> : null}
      {buttons.length > 0 ? (
        <Row gap="xs" wrap>
          {buttons.map((b) => (
            <FixButton key={fixKey(b)} fix={b} dir={dir} />
          ))}
        </Row>
      ) : null}
    </Stack>
  )
}

function fixKey(b: Exclude<SetupFix, { kind: 'command' }>): string {
  if (b.kind === 'link') return b.url
  if (b.kind === 'skills') return `skills:${b.action}`
  return `${b.key}=${b.value}`
}

function FixButton({ fix, dir }: { fix: Exclude<SetupFix, { kind: 'command' }>; dir: string | null }) {
  if (fix.kind === 'skills') {
    const busy = read(skillsBusy)
    const where = fix.action === 'install' || fix.global ? 'in your user skills folders' : `in your user skills folders and ${dir ?? 'the board'}`
    return (
      <Button
        size="xs"
        variant="solid"
        icon={fix.action === 'install' ? 'download' : 'refresh'}
        disabled={busy !== null || read(setupState).status === 'loading'}
        tooltip={`Runs dispatch skills ${fix.action} for ${fix.runners.join(' and ')} ${where}. Copies you edited are left alone.`}
        onPress={() => runSkills(fix.action, fix.runners, dir)}
      >
        {busy === fix.action ? `${fix.label}…` : fix.label}
      </Button>
    )
  }
  if (fix.kind === 'link')
    return (
      <Button size="xs" variant="ghost" icon="open-external" tooltip={fix.url} onPress={() => openLink(fix.url)}>
        {fix.label}
      </Button>
    )
  return (
    <Button size="xs" variant="outline" icon="settings" tooltip={`Sets ${fix.key} to ${fix.value === '' ? 'empty' : fix.value}`} onPress={() => applySetting(fix.key, fix.value)}>
      {fix.label}
    </Button>
  )
}

/** Writes the setting; the worker hears the change, drops its cached checks and the panel asks again. */
async function applySetting(key: string, value: string): Promise<void> {
  set(fixError, null)
  try {
    await settings.set(key, value)
  } catch (e) {
    set(fixError, `Could not change ${key}: ${requestError(e).message}`)
  }
}

/** Runs Install or Update skills in the worker, shows what it did, then checks the skills again. */
async function runSkills(action: 'install' | 'update', runners: string[], dir: string | null): Promise<void> {
  if (read(skillsBusy)) return
  set(fixError, null)
  set(skillsNotice, null)
  set(skillsBusy, action)
  try {
    const answer = await plugin.request('setup.skills', { dir, action, runners }, { timeoutMs: 120_000 })
    set(skillsNotice, answer)
  } catch (e) {
    set(skillsNotice, { ok: false, message: `Could not ${action} skills: ${requestError(e).message}`, warnings: [] })
  } finally {
    set(skillsBusy, null)
  }
  const current = read(setupState)
  await checkSetup(dir, { always: true, repoId: current.status === 'idle' ? null : current.repoId })
}

async function openLink(url: string): Promise<void> {
  set(fixError, null)
  try {
    const r = await shell.openExternal(url)
    if (!r.opened && r.reason !== 'cancelled') set(fixError, `Orca could not open ${url}. Try again with Orca in front.`)
  } catch (e) {
    set(fixError, `Could not open ${url}: ${requestError(e).message}`)
  }
}

