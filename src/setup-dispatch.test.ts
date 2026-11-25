// ST-01: the Setup check of the dispatch binary, over output recorded from five Dispatch builds
// (src/fixtures-setup.ts) and against the stub dispatch from src/test-stubs.ts.
import { assert, test } from 'orca/testing'
import { existsSync } from 'node:fs'
import { chmod, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { SETUP_DISPATCH, type SetupBuild } from './fixtures-setup.ts'
import {
  checkDispatchBinary,
  DISPATCH_FEATURES,
  findOnPath,
  parseAdoptProbe,
  parseIssueProbe,
  parseMutationsProbe,
  parseReadsProbe,
  parseVersion,
  type DispatchFeature,
  type FeatureState
} from './setup-dispatch.ts'
import { answerWith, sandbox } from './test-stubs.ts'

/** What each recorded build has, in DISPATCH_FEATURES order: reads, mutations, adopt, issue links. */
const EXPECTED: Record<SetupBuild, { version: string | null; features: [FeatureState, FeatureState, FeatureState, FeatureState] }> = {
  pre_json: { version: null, features: ['no', 'no', 'no', 'no'] },
  ba42f53: { version: null, features: ['yes', 'no', 'no', 'no'] },
  issue_links: { version: null, features: ['yes', 'no', 'no', 'yes'] },
  no_version: { version: null, features: ['yes', 'yes', 'yes', 'yes'] },
  master: { version: '0.1.0', features: ['yes', 'yes', 'yes', 'yes'] }
}

const PARSE: Record<DispatchFeature, (run: { code: number; stdout: string; stderr: string }) => { state: FeatureState }> = {
  json_reads: parseReadsProbe,
  json_mutations: parseMutationsProbe,
  workspace_adopt: parseAdoptProbe,
  issue_links: parseIssueProbe
}

for (const build of Object.keys(EXPECTED) as SetupBuild[]) {
  test(`recorded probes of the ${build} build parse to its version and features`, () => {
    const runs = SETUP_DISPATCH[build]
    assert.equal(parseVersion(runs.version), EXPECTED[build].version)
    DISPATCH_FEATURES.forEach((f, i) => assert.equal(PARSE[f](runs[f]).state, EXPECTED[build].features[i], `${build} ${f}`))
  })
}

test('answers no probe recognises are unknown, not missing', () => {
  const odd = { code: 2, stdout: '', stderr: 'Segmentation fault' }
  for (const f of DISPATCH_FEATURES) assert.equal(PARSE[f](odd).state, 'unknown', f)
  assert.equal(parseVersion({ code: 0, stdout: 'something else\n', stderr: '' }), null)
})

/** A sandbox whose stub dispatch answers every probe, run in `<root>/probe`, as `build` did. */
async function stubbed(build: SetupBuild) {
  const box = await sandbox()
  const dir = await box.dir('probe')
  const runs = SETUP_DISPATCH[build]
  await answerWith(dir, '--version', runs.version)
  await answerWith(dir, 'status', runs.json_reads)
  await answerWith(dir, 'start', runs.json_mutations)
  await answerWith(dir, 'task_--help', runs.issue_links)
  await answerWith(dir, 'workspace_--help', runs.workspace_adopt)
  return { box, dir }
}

test('a current build is found from the setting, with its version and every feature', async () => {
  const { box, dir } = await stubbed('master')
  const check = await checkDispatchBinary({ bin: box.dispatch, dir })
  assert.equal(check.status, 'found')
  if (check.status !== 'found') return
  assert.equal(check.source, 'setting')
  assert.equal(check.path, box.dispatch)
  assert.equal(check.version, '0.1.0')
  assert.equal(check.ok, true)
  for (const f of DISPATCH_FEATURES) assert.equal(check.features[f].state, 'yes', f)
  // Only probes that stop before a board, all in the probe directory.
  const calls = (await box.dispatchCalls()).sort()
  assert.deepEqual(calls, [
    `${dir} | --version`,
    `${dir} | start --json`,
    `${dir} | status --json`,
    `${dir} | task --help`,
    `${dir} | workspace --help`
  ])
})

test('an old build is found but not ok, and names what it lacks', async () => {
  const { box, dir } = await stubbed('ba42f53')
  const check = await checkDispatchBinary({ bin: box.dispatch, dir })
  assert.ok(check.status === 'found')
  if (check.status !== 'found') return
  assert.equal(check.version, null)
  assert.equal(check.ok, false)
  assert.equal(check.features.json_reads.state, 'yes')
  assert.equal(check.features.json_mutations.state, 'no')
  assert.equal(check.features.workspace_adopt.state, 'no')
  assert.equal(check.features.issue_links.state, 'no')
  assert.match(check.features.workspace_adopt.detail, /predates/)
})

test('a missing binary is not_installed, from the setting or from PATH', async () => {
  const box = await sandbox()
  const dir = await box.dir('probe')
  const byPath = await checkDispatchBinary({ bin: path.join(box.root, 'nowhere', 'dispatch'), dir })
  assert.ok(byPath.status === 'missing' && byPath.error.code === 'not_installed' && byPath.source === 'setting')
  const byName = await checkDispatchBinary({ bin: 'dispatch-orca-no-such-command', dir })
  assert.ok(byName.status === 'missing' && byName.error.code === 'not_installed' && byName.source === 'path')
  assert.deepEqual(await box.dispatchCalls(), [])
})

test('a file that is not executable is not_executable', async () => {
  const box = await sandbox()
  const dir = await box.dir('probe')
  const file = path.join(box.root, 'dispatch-plain')
  await writeFile(file, '#!/bin/sh\necho dispatch 9\n')
  await chmod(file, 0o644)
  const check = await checkDispatchBinary({ bin: file, dir })
  assert.ok(check.status === 'missing' && check.error.code === 'not_executable')
})

test('without a dir the probes run in a fresh temp directory that is removed afterwards', async () => {
  const box = await sandbox()
  const check = await checkDispatchBinary({ bin: box.dispatch })
  assert.equal(check.status, 'found')
  const calls = await box.dispatchCalls()
  assert.equal(calls.length, 5)
  const probeDir = calls[0].split(' | ')[0]
  assert.ok(calls.every((c) => c.startsWith(`${probeDir} | `)), 'one directory for every probe')
  assert.ok(!probeDir.startsWith(box.root), 'not the sandbox')
  assert.equal(existsSync(probeDir), false)
})

test('findOnPath returns the first file of that name on PATH', async () => {
  const box = await sandbox()
  const a = await box.dir('a')
  const b = await box.dir('b')
  await box.dir('c', 'dispatch') // a directory of that name is skipped
  await writeFile(path.join(b, 'dispatch'), '')
  const searchPath = ['relative/bin', a, path.join(box.root, 'c'), b].join(':')
  assert.equal(await findOnPath('dispatch', searchPath), path.join(b, 'dispatch'))
  assert.equal(await findOnPath('dispatch', a), null)
})
