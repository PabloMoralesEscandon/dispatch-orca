// ST-02, ST-07: the Setup check of board health, over `dispatch doctor` output recorded from three
// Dispatch builds (src/fixtures-doctor.ts) and against the stub dispatch from src/test-stubs.ts.
import { assert, test } from 'orca/testing'
import { chmod, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { DOCTOR, type DoctorScenario } from './fixtures-doctor.ts'
import { checkBoardDoctor, parseDoctorJson, parseDoctorText, type DoctorWarning } from './setup-doctor.ts'
import { answerWith, sandbox, writeBoard } from './test-stubs.ts'

const SHELL = ['workflow_entry_missing', 'completion_missing', 'completion_missing', 'completion_missing']

/** The warning kinds each recorded `doctor --json` report parses to, in report order. */
const KINDS: Partial<Record<DoctorScenario, { boardLoaded: boolean; kinds: string[] }>> = {
  fresh: { boardLoaded: true, kinds: SHELL },
  clean: { boardLoaded: true, kinds: [] },
  template_instructions: { boardLoaded: true, kinds: ['workflow_entry_missing'] },
  outside_workspace: { boardLoaded: true, kinds: ['workflow_entry_missing', 'skills_project_only'] },
  no_board: { boardLoaded: false, kinds: ['board_load_failed'] },
  old_no_agents_md: { boardLoaded: true, kinds: ['agents_md_missing', ...SHELL] },
  old_instructions: { boardLoaded: true, kinds: ['instructions_outdated', 'instructions_outdated', ...SHELL] }
}

for (const [scenario, want] of Object.entries(KINDS) as [DoctorScenario, { boardLoaded: boolean; kinds: string[] }][]) {
  test(`the recorded ${scenario} doctor report parses to its warnings`, () => {
    const parsed = parseDoctorJson(DOCTOR[scenario])
    assert.ok(parsed.kind === 'report', scenario)
    if (parsed.kind !== 'report') return
    assert.equal(parsed.boardLoaded, want.boardLoaded)
    assert.deepEqual(parsed.warnings.map((w) => w.kind), want.kinds)
  })
}

test('warnings keep their subject and fix, and only terminal ones are shell-only', () => {
  const parsed = parseDoctorJson(DOCTOR.old_instructions)
  assert.ok(parsed.kind === 'report')
  if (parsed.kind !== 'report') return
  const outdated = parsed.warnings.filter((w) => w.kind === 'instructions_outdated')
  assert.deepEqual(outdated.map((w) => w.subject), ['AGENTS.md', 'CLAUDE.md'])
  assert.match(outdated[0].fix ?? '', /^dispatch skills install/)
  assert.ok(outdated.every((w) => !w.shellOnly))
  const zsh = parsed.warnings.find((w) => w.subject === 'zsh') as DoctorWarning
  assert.equal(zsh.shellOnly, true)
  assert.equal(zsh.fix, 'dispatch completion install zsh')
  // Dispatch words a missing completion as "installed at"; the check says what is wrong.
  assert.equal(zsh.message, 'zsh completion not installed (expected at /work/home/.local/share/zsh/site-functions/_dispatch)')
})

test('a usage error is an error, and a build before doctor --json asks for the text report', () => {
  const usage = parseDoctorJson(DOCTOR.usage)
  assert.ok(usage.kind === 'error' && usage.error.code === 'failed' && /Usage: dispatch doctor/.test(usage.error.message))
  assert.equal(parseDoctorJson(DOCTOR.pre_json).kind, 'no_json')
  const garbage = parseDoctorJson({ code: 0, stdout: 'Dispatch doctor\n', stderr: '' })
  assert.ok(garbage.kind === 'error' && garbage.error.code === 'bad_output')
  const schema2 = parseDoctorJson({ code: 0, stdout: '{"schema_version":2,"checks":[]}', stderr: '' })
  assert.ok(schema2.kind === 'error' && schema2.error.code === 'bad_output')
})

test('the text report of a build before doctor --json parses to its warnings and fixes', () => {
  const parsed = parseDoctorText(DOCTOR.pre_json_text)
  assert.ok(parsed.kind === 'report')
  if (parsed.kind !== 'report') return
  assert.equal(parsed.boardLoaded, true)
  assert.deepEqual(parsed.warnings, [
    {
      kind: 'workflow_entry_missing',
      subject: null,
      message: 'no dispatch executable in workflow directory',
      fix: 'ln -sf Dispatch/dispatch dispatch',
      shellOnly: true
    }
  ])
  const text = [
    'Dispatch doctor',
    '[ok] board loaded',
    '[warn] AGENTS.md missing in workflow directory',
    '       fix: add repository workflow instructions for agents',
    '[warn] done task DE-01 has no recorded commits',
    'Summary: 2 warnings',
    ''
  ].join('\n')
  const more = parseDoctorText({ code: 0, stdout: text, stderr: '' })
  assert.ok(more.kind === 'report')
  if (more.kind !== 'report') return
  assert.deepEqual(more.warnings.map((w) => [w.kind, w.fix, w.shellOnly]), [
    ['agents_md_missing', 'add repository workflow instructions for agents', false],
    [null, null, false]
  ])
  assert.equal(parseDoctorText({ code: 0, stdout: 'hello\n', stderr: '' }).kind, 'error')
})

test('the text report says when the board did not load, and names missing completions', () => {
  const text = [
    'Dispatch doctor',
    '[warn] could not load Dispatch board',
    '       fix: run dispatch normalize after resolving the load error',
    'Summary: 1 warning',
    ''
  ].join('\n')
  const failed = parseDoctorText({ code: 1, stdout: text, stderr: '' })
  assert.ok(failed.kind === 'report' && !failed.boardLoaded)
  if (failed.kind !== 'report') return
  assert.deepEqual(failed.warnings.map((w) => w.kind), ['board_load_failed'])
  const fish = parseDoctorText({
    code: 0,
    stdout: '[warn] fish completion installed at /h/dispatch.fish\n       fix: dispatch completion install fish\nSummary: 1 warning\n',
    stderr: ''
  })
  assert.ok(fish.kind === 'report')
  if (fish.kind !== 'report') return
  assert.deepEqual(fish.warnings, [
    {
      kind: 'completion_missing',
      subject: 'fish',
      message: 'fish completion not installed (expected at /h/dispatch.fish)',
      fix: 'dispatch completion install fish',
      shellOnly: true
    }
  ])
})

test('a doctor that does not answer in time is a timeout naming the command', async () => {
  const { box, dir } = await board({ json: 'clean' })
  const slow = path.join(box.root, 'slow-dispatch')
  await writeFile(slow, '#!/bin/sh\nsleep 5\n')
  await chmod(slow, 0o755)
  const check = await checkBoardDoctor({ bin: slow, cwd: dir, timeoutMs: 200 })
  assert.ok(check.status === 'error')
  if (check.status !== 'error') return
  assert.equal(check.error.code, 'timeout')
  assert.equal(check.error.message, 'dispatch doctor --json did not answer in time.')
})

/** A sandbox with a board in `<root>/board` whose stub dispatch answers doctor as recorded. */
async function board(answers: { json: DoctorScenario; text?: DoctorScenario }, files: string[] = []) {
  const box = await sandbox()
  const dir = await box.dir('board')
  await writeBoard(dir, await box.dir('board', 'repo'))
  for (const f of files) await writeFile(path.join(dir, f), '# rules\n')
  await answerWith(dir, 'doctor_--json', DOCTOR[answers.json])
  if (answers.text) await answerWith(dir, 'doctor', DOCTOR[answers.text])
  return { box, dir }
}

test('a board with only shell warnings is ok; doctor runs once, in the board directory', async () => {
  const { box, dir } = await board({ json: 'fresh' })
  const check = await checkBoardDoctor({ bin: box.dispatch, cwd: dir })
  assert.ok(check.status === 'checked')
  if (check.status !== 'checked') return
  assert.equal(check.format, 'json')
  assert.equal(check.ok, true)
  assert.equal(check.warnings.length, 4)
  assert.deepEqual(await box.dispatchCalls(), [`${dir} | doctor --json`])
})

test('a skills-only board with no AGENTS.md or CLAUDE.md gets no warning about them', async () => {
  const { box, dir } = await board({ json: 'clean' })
  const check = await checkBoardDoctor({ bin: box.dispatch, cwd: dir })
  assert.ok(check.status === 'checked')
  if (check.status !== 'checked') return
  assert.equal(check.ok, true)
  assert.deepEqual(check.warnings, [])
})

test('doctor’s info notes on template AGENTS.md / CLAUDE.md are not warnings', async () => {
  const { box, dir } = await board({ json: 'template_instructions' }, ['AGENTS.md', 'CLAUDE.md'])
  const check = await checkBoardDoctor({ bin: box.dispatch, cwd: dir })
  assert.ok(check.status === 'checked' && check.ok)
  if (check.status !== 'checked') return
  assert.deepEqual(check.warnings.map((w) => w.kind), ['workflow_entry_missing'])
})

test('an older board whose doctor reports a missing AGENTS.md still warns about it', async () => {
  const { box, dir } = await board({ json: 'old_no_agents_md' })
  const check = await checkBoardDoctor({ bin: box.dispatch, cwd: dir })
  assert.ok(check.status === 'checked')
  if (check.status !== 'checked') return
  assert.equal(check.ok, false)
  assert.deepEqual(check.warnings.filter((w) => !w.shellOnly).map((w) => [w.kind, w.message]), [
    ['agents_md_missing', 'AGENTS.md missing in workflow directory']
  ])
})

test('a build before doctor --json is checked through its text report', async () => {
  const { box, dir } = await board({ json: 'pre_json', text: 'pre_json_text' })
  const check = await checkBoardDoctor({ bin: box.dispatch, cwd: dir })
  assert.ok(check.status === 'checked')
  if (check.status !== 'checked') return
  assert.equal(check.format, 'text')
  assert.deepEqual(check.warnings.map((w) => w.kind), ['workflow_entry_missing'])
  assert.deepEqual(await box.dispatchCalls(), [`${dir} | doctor --json`, `${dir} | doctor`])
})

test('a board doctor cannot load is reported', async () => {
  const { box, dir } = await board({ json: 'no_board' })
  const check = await checkBoardDoctor({ bin: box.dispatch, cwd: dir })
  assert.ok(check.status === 'checked')
  if (check.status !== 'checked') return
  assert.equal(check.boardLoaded, false)
  assert.equal(check.ok, false)
  assert.deepEqual(check.warnings.map((w) => w.kind), ['board_load_failed'])
})

test('without dispatch.json, or a usable directory or binary, the check is an error and runs nothing', async () => {
  const box = await sandbox()
  const empty = await box.dir('empty')
  const noBoard = await checkBoardDoctor({ bin: box.dispatch, cwd: empty })
  assert.ok(noBoard.status === 'error' && noBoard.error.code === 'no_board')
  const relative = await checkBoardDoctor({ bin: box.dispatch, cwd: 'board' })
  assert.ok(relative.status === 'error' && relative.error.code === 'invalid_cwd')
  assert.deepEqual(await box.dispatchCalls(), [])
  const { dir } = await board({ json: 'clean' })
  const missing = await checkBoardDoctor({ bin: path.join(box.root, 'nowhere', 'dispatch'), cwd: dir })
  assert.ok(missing.status === 'error' && missing.error.code === 'not_installed')
})

test('a usage error from doctor --json is an error naming the command', async () => {
  const { box, dir } = await board({ json: 'usage' })
  const check = await checkBoardDoctor({ bin: box.dispatch, cwd: dir })
  assert.ok(check.status === 'error')
  if (check.status !== 'error') return
  assert.equal(check.error.code, 'failed')
  assert.equal(check.error.command, 'dispatch doctor --json')
})
