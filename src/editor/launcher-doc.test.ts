// The board file as the editor syncs it with Orca (src/editor/launcher-doc.ts), over Orca's mock
// editor host: reading it, hearing outside writes, and the one edit it makes.
import { assert, mockEditorHost, test } from 'orca/testing'
import type { Launcher } from '../launcher.ts'
import { openLauncher } from './launcher-doc.ts'

test('reads the board file Orca opens, and hears it change outside the editor', async () => {
  const host = mockEditorHost({ text: '{"board": "~/boards/dispatch"}\n' })
  const doc = await openLauncher()
  assert.deepEqual(doc.launcher, { ok: true, dir: '~/boards/dispatch', rest: {} })
  assert.equal(doc.readOnly, false)
  const heard: Launcher[] = []
  doc.onChange((l) => heard.push(l))
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
  host.replace('{"board": "/elsewhere"}')
  await settle()
  host.replace('not json')
  await settle()
  assert.deepEqual(
    heard.map((l) => (l.ok ? l.dir : l.reason)),
    ['/elsewhere', 'not_json']
  )
  assert.equal(doc.launcher.ok, false)
  assert.deepEqual(host.edits, [], 'reading never writes the file')
  doc.dispose()
  host.dispose()
})

test('naming another directory writes only the board key and saves at once', async () => {
  const host = mockEditorHost({ text: '{"note": "kept", "board": "/missing"}' })
  const doc = await openLauncher()
  await doc.setDir('  ~/boards/dispatch ')
  assert.equal(host.text, '{\n  "board": "~/boards/dispatch",\n  "note": "kept"\n}\n')
  assert.deepEqual(doc.launcher, { ok: true, dir: '~/boards/dispatch', rest: { note: 'kept' } })
  assert.equal(host.edits.length, 1)
  doc.dispose()
  host.dispose()
})

test('a file that names nothing can be given a directory', async () => {
  const host = mockEditorHost({ text: '' })
  const doc = await openLauncher()
  assert.equal(doc.launcher.ok === false && doc.launcher.reason, 'empty')
  await doc.setDir('/Users/me/board')
  assert.equal(host.text, '{\n  "board": "/Users/me/board"\n}\n')
  doc.dispose()
  host.dispose()
})

test('a read-only board file is never written', async () => {
  const host = mockEditorHost({ text: '{"board": "/b"}' }, { readOnly: true })
  const doc = await openLauncher()
  assert.equal(doc.readOnly, true)
  await assert.rejects(doc.setDir('/c'), (e: unknown) => (e as { code?: string }).code === 'not_permitted')
  assert.equal(host.text, '{"board": "/b"}')
  assert.deepEqual(host.edits, [])
  doc.dispose()
  host.dispose()
})

test('outside an Orca editor frame there is nothing to open', async () => {
  const g = globalThis as { orca?: unknown }
  const had = g.orca
  delete g.orca
  try {
    await assert.rejects(openLauncher(), /inside Orca/)
  } finally {
    if (had !== undefined) g.orca = had
  }
})
