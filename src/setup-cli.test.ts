// ST-03: the Setup check of the orca and gh CLIs, over output recorded from the orca CLI of Orca
// 1.4.256 and gh 2.96.0 (src/fixtures-setup-cli.ts), and against stubs written into a sandbox.
import { assert, test } from 'orca/testing'
import { chmod, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import type { RecordedRun } from './fixtures-actions.ts'
import { SETUP_GH, SETUP_ORCA } from './fixtures-setup-cli.ts'
import {
  checkGhCli,
  checkOrcaCli,
  GH_AFFECTS,
  GH_UNAFFECTED,
  locateOrca,
  parseGhAuthJson,
  parseGhAuthText,
  parseGhVersion,
  parseOrcaVersion
} from './setup-cli.ts'
import { orcaAnswerWith, sandbox } from './test-stubs.ts'

// ------------------------------------------------------------------------------- recorded output

test('recorded versions parse', () => {
  assert.equal(parseOrcaVersion(SETUP_ORCA.version), '1.4.256')
  assert.equal(parseGhVersion(SETUP_GH.version), '2.96.0')
  assert.equal(parseOrcaVersion({ code: 0, stdout: 'Usage: orca <command>\n', stderr: '' }), null)
  assert.equal(parseGhVersion({ code: 1, stdout: '', stderr: 'boom' }), null)
})

test('gh auth status --json: logged in', () => {
  const auth = parseGhAuthJson(SETUP_GH.json_logged_in)
  assert.equal(auth?.state, 'logged_in')
  assert.deepEqual(auth?.accounts, [{ host: 'github.com', login: 'octocat', active: true, state: 'success' }])
  assert.match(auth?.detail ?? '', /octocat on github\.com/)
})

test('gh auth status --json: logged out', () => {
  const auth = parseGhAuthJson(SETUP_GH.json_logged_out)
  assert.equal(auth?.state, 'logged_out')
  assert.match(auth?.detail ?? '', /gh auth login/)
})

test('gh auth status --json: a refused token is auth_failed with gh’s reason', () => {
  const auth = parseGhAuthJson(SETUP_GH.json_bad_token)
  assert.equal(auth?.state, 'auth_failed')
  assert.equal(auth?.accounts.length, 1)
  assert.match(auth?.accounts[0].error ?? '', /401 Unauthorized/)
  assert.match(auth?.detail ?? '', /token did not work/)
})

test('gh auth status --json: a build that refuses --json is not JSON', () => {
  assert.equal(parseGhAuthJson(SETUP_GH.json_refused), null)
})

test('gh auth status as text: logged in (both wordings), logged out, refused token', () => {
  const now = parseGhAuthText(SETUP_GH.text_logged_in)
  assert.equal(now.state, 'logged_in')
  assert.deepEqual(now.accounts, [{ host: 'github.com', login: 'octocat', active: true, state: 'success' }])
  const before = parseGhAuthText(SETUP_GH.text_logged_in_as)
  assert.equal(before.state, 'logged_in')
  assert.equal(before.accounts[0].login, 'octocat')
  assert.equal(parseGhAuthText(SETUP_GH.text_logged_out).state, 'logged_out')
  const bad = parseGhAuthText(SETUP_GH.text_bad_token)
  assert.equal(bad.state, 'auth_failed')
  assert.equal(bad.accounts[0].error, 'The token in GH_TOKEN is invalid.')
})

test('an inactive working account does not count as logged in', () => {
  const auth = parseGhAuthJson({
    code: 0,
    stderr: '',
    stdout: JSON.stringify({
      hosts: {
        'github.com': [
          { state: 'error', error: 'bad', active: true, host: 'github.com', login: 'a' },
          { state: 'success', active: false, host: 'github.com', login: 'b' }
        ]
      }
    })
  })
  assert.equal(auth?.state, 'auth_failed')
})

test('unrecognised gh auth text is unknown, not logged out', () => {
  const auth = parseGhAuthText({ code: 2, stdout: '', stderr: 'Segmentation fault' })
  assert.equal(auth.state, 'unknown')
  assert.match(auth.detail, /Segmentation fault/)
})

test('the gh check names the issue features it affects and those it does not', () => {
  assert.ok(GH_AFFECTS.some((f) => /Run with agent/.test(f) && /issue/.test(f)))
  assert.match(GH_UNAFFECTED, /Link issue/)
  assert.match(GH_UNAFFECTED, /Open issue/)
})

// --------------------------------------------------------------------------------------------- orca

test('orca from the setting is run for its version', async () => {
  const box = await sandbox()
  await orcaAnswerWith(box, '--version_', SETUP_ORCA.version)
  const check = await checkOrcaCli({ setting: box.orca })
  assert.equal(check.status, 'found')
  if (check.status !== 'found') return
  assert.equal(check.source, 'setting')
  assert.equal(check.path, box.orca)
  assert.equal(check.version, '1.4.256')
  assert.deepEqual(await box.orcaCalls(), ['--version'])
})

test('with no setting, the CLI bundled with the app wins over PATH', async () => {
  const box = await sandbox()
  await orcaAnswerWith(box, '--version_', SETUP_ORCA.version)
  // resolveOrcaBin finds <App>.app/Contents/Resources/bin/orca from the helper's execPath.
  const execPath = '/X/Orca.app/Contents/Frameworks/Orca Helper.app/Contents/MacOS/Orca Helper'
  const bundled = '/X/Orca.app/Contents/Resources/bin/orca'
  const seen: string[] = []
  const check = await checkOrcaCli({
    setting: '',
    execPath,
    exists: (p) => (seen.push(p), true)
  })
  assert.deepEqual(seen, [bundled])
  // /X does not exist, so the run fails, but it was the bundled path that was tried.
  assert.ok(check.status === 'missing' && check.source === 'bundled' && check.bin === bundled)
  assert.equal(check.status === 'missing' && check.error.code, 'not_installed')
})

test('locateOrca: the setting, else the bundled CLI, else orca on PATH', () => {
  const execPath = '/X/Orca.app/Contents/Frameworks/Orca Helper.app/Contents/MacOS/Orca Helper'
  assert.deepEqual(locateOrca(' ~/bin/orca ', execPath, () => true), { bin: path.join(homedir(), 'bin/orca'), source: 'setting' })
  assert.deepEqual(locateOrca('', execPath, () => true), { bin: '/X/Orca.app/Contents/Resources/bin/orca', source: 'bundled' })
  assert.deepEqual(locateOrca('', execPath, () => false), { bin: 'orca', source: 'path' })
})

test('an orca that prints no version it recognises is found with version null', async () => {
  const box = await sandbox()
  await orcaAnswerWith(box, '--version_', { code: 0, stdout: 'Usage: orca <command> [options]\n', stderr: '' })
  const check = await checkOrcaCli({ setting: box.orca })
  assert.ok(check.status === 'found' && check.version === null)
})

test('a missing orca names the setting that fixes it', async () => {
  const box = await sandbox()
  const check = await checkOrcaCli({ setting: path.join(box.root, 'nowhere', 'orca') })
  assert.ok(check.status === 'missing' && check.error.code === 'not_installed')
  assert.match(check.status === 'missing' ? check.error.message : '', /Settings/)
})

test('an orca that fails --version is missing with its output', async () => {
  const box = await sandbox()
  await orcaAnswerWith(box, '--version_', { code: 1, stdout: '', stderr: 'Unable to determine Orca.app path\n' })
  const check = await checkOrcaCli({ setting: box.orca })
  assert.ok(check.status === 'missing' && check.error.code === 'failed')
  assert.match(check.status === 'missing' ? check.error.message : '', /Unable to determine/)
})

// ----------------------------------------------------------------------------------------------- gh

/**
 * A stub gh in the sandbox: answers each recorded argv with its run, anything else with exit 64,
 * and logs each call (one line per call) to gh-calls.log.
 */
async function stubGh(root: string, runs: RecordedRun[]): Promise<{ bin: string; calls: () => Promise<string[]> }> {
  const bin = path.join(root, 'bin', 'gh')
  const log = path.join(root, 'gh-calls.log')
  const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`
  const cases = runs
    .map(
      (r) =>
        `  ${q(r.argv.join(' '))}) printf %s ${q(r.stdout)}; printf %s ${q(r.stderr)} >&2; exit ${r.code} ;;`
    )
    .join('\n')
  await writeFile(
    bin,
    `#!/bin/sh\nprintf '%s\\n' "$*" >> ${q(log)}\ncase "$*" in\n${cases}\n  *) echo "stub gh: $*" >&2; exit 64 ;;\nesac\n`
  )
  await chmod(bin, 0o755)
  return {
    bin,
    calls: async () => {
      try {
        return (await readFile(log, 'utf8')).split('\n').filter(Boolean)
      } catch {
        return []
      }
    }
  }
}

test('gh logged in: found, ok, one auth call with --json', async () => {
  const box = await sandbox()
  const gh = await stubGh(box.root, [SETUP_GH.version, SETUP_GH.json_logged_in])
  const check = await checkGhCli({ bin: gh.bin })
  assert.ok(check.status === 'found')
  if (check.status !== 'found') return
  assert.equal(check.version, '2.96.0')
  assert.equal(check.ok, true)
  assert.equal(check.auth.state, 'logged_in')
  assert.deepEqual(await gh.calls(), ['--version', 'auth status --json hosts'])
})

test('gh logged out: found, not ok', async () => {
  const box = await sandbox()
  const gh = await stubGh(box.root, [SETUP_GH.version, SETUP_GH.json_logged_out])
  const check = await checkGhCli({ bin: gh.bin })
  assert.ok(check.status === 'found' && !check.ok && check.auth.state === 'logged_out')
})

test('a gh without auth status --json is read as text', async () => {
  const box = await sandbox()
  const gh = await stubGh(box.root, [SETUP_GH.version, SETUP_GH.json_refused, SETUP_GH.text_logged_out])
  const check = await checkGhCli({ bin: gh.bin })
  assert.ok(check.status === 'found' && check.auth.state === 'logged_out')
  assert.deepEqual(await gh.calls(), ['--version', 'auth status --json hosts', 'auth status'])
})

test('an odd answer to auth status is unknown and does not fall back to text', async () => {
  const box = await sandbox()
  const gh = await stubGh(box.root, [SETUP_GH.version])
  const check = await checkGhCli({ bin: gh.bin })
  assert.ok(check.status === 'found' && check.auth.state === 'unknown' && !check.ok)
  assert.deepEqual(await gh.calls(), ['--version', 'auth status --json hosts'])
})

test('gh not installed is missing and says how to install it', async () => {
  const box = await sandbox()
  const check = await checkGhCli({ bin: path.join(box.root, 'nowhere', 'gh') })
  assert.ok(check.status === 'missing' && check.error.code === 'not_installed')
  assert.match(check.status === 'missing' ? check.error.message : '', /gh auth login/)
  const byName = await checkGhCli({ bin: 'dispatch-orca-no-such-gh' })
  assert.ok(byName.status === 'missing' && byName.error.code === 'not_installed')
})
