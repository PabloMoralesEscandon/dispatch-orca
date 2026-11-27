// The board file format (src/launcher.ts): what names a board directory, and what the editor writes.
import { assert, test } from 'orca/testing'
import { readFile } from 'node:fs/promises'
import { formatLauncher, isBoardPath, LAUNCHER_EXTENSION, LAUNCHER_MAX_BYTES, parseLauncher } from './launcher.ts'

test('a board file names its directory under "board", absolute or from ~', () => {
  assert.deepEqual(parseLauncher('{"board": "~/orca/dispatch-board"}'), { ok: true, dir: '~/orca/dispatch-board', rest: {} })
  assert.deepEqual(parseLauncher('{\n  "board": "  /Users/me/board  "\n}\n'), { ok: true, dir: '/Users/me/board', rest: {} })
  assert.deepEqual(parseLauncher('{"board": "C:\\\\work\\\\board"}'), { ok: true, dir: 'C:\\work\\board', rest: {} })
  const withMore = parseLauncher('{"note": "ours", "board": "~"}')
  assert.deepEqual(withMore, { ok: true, dir: '~', rest: { note: 'ours' } })
})

test('a board file that names no usable directory says why, and keeps its other keys', () => {
  const reason = (text: string) => {
    const l = parseLauncher(text)
    return l.ok ? 'ok' : l.reason
  }
  assert.equal(reason(''), 'empty')
  assert.equal(reason('  \n'), 'empty')
  assert.equal(reason('board = ~/x'), 'not_json')
  assert.equal(reason('["~/x"]'), 'not_object')
  assert.equal(reason('"~/x"'), 'not_object')
  assert.equal(reason('null'), 'not_object')
  assert.equal(reason('{}'), 'no_board')
  assert.equal(reason('{"board": ""}'), 'no_board')
  assert.equal(reason('{"board": 3}'), 'no_board')
  assert.equal(reason('{"board": "boards/dispatch"}'), 'not_absolute')
  assert.equal(reason('{"board": "./x"}'), 'not_absolute')
  assert.equal(reason('{"board": "~me/x"}'), 'not_absolute', '~user is not expanded by the worker')
  assert.equal(reason(`{"board": "/x", "pad": "${'x'.repeat(LAUNCHER_MAX_BYTES)}"}`), 'too_large')
  const relative = parseLauncher('{"board": "x", "note": 1}')
  assert.equal(relative.ok, false)
  assert.deepEqual(relative.rest, { note: 1 })
  assert.ok(!relative.ok && relative.message.includes('"x"'))
})

test('the editor writes the directory first and keeps the rest of the file', () => {
  assert.equal(formatLauncher(' ~/b '), '{\n  "board": "~/b"\n}\n')
  assert.equal(formatLauncher('/new', { note: 'ours', board: '/old' }), '{\n  "board": "/new",\n  "note": "ours"\n}\n')
  const l = parseLauncher('{"note": "ours", "board": "/old"}')
  const again = parseLauncher(formatLauncher('/new', l.rest))
  assert.deepEqual(again, { ok: true, dir: '/new', rest: { note: 'ours' } })
})

test('board paths', () => {
  for (const ok of ['/a', '~', '~/a', 'C:\\a', 'c:/a', '\\\\server\\share']) assert.ok(isBoardPath(ok), ok)
  for (const bad of ['a', './a', '../a', '~a', 'C:a', '']) assert.ok(!isBoardPath(bad), bad)
})

test('the board editor opens the extension the board file format names', async () => {
  const manifest = JSON.parse(await readFile(new URL('../orca-plugin.json', import.meta.url).pathname, 'utf8'))
  const editor = manifest.contributes.customEditors.find((e: { id: string }) => e.id === 'board')
  assert.deepEqual(editor.extensions, [LAUNCHER_EXTENSION])
  assert.equal(editor.priority, 'default')
})
