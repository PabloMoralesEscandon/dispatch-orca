// The board file format (src/launcher.ts): what names a board directory, and what the editor writes.
import { assert, test } from 'orca/testing'
import { readFile } from 'node:fs/promises'
import {
  BOARD_EDITOR_ID,
  formatLauncher,
  isBoardPath,
  LAUNCHER_EXTENSION,
  LAUNCHER_FILENAME,
  LAUNCHER_MAX_BYTES,
  OPEN_BOARD_COMMAND_ID,
  openBoardErrorTitle,
  parseLauncher
} from './launcher.ts'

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

test('the board editor and Open board command match the manifest', async () => {
  const manifest = JSON.parse(await readFile(new URL('../orca-plugin.json', import.meta.url).pathname, 'utf8'))
  const editor = manifest.contributes.customEditors.find((e: { id: string }) => e.id === BOARD_EDITOR_ID)
  assert.ok(editor)
  assert.deepEqual(editor.extensions, [LAUNCHER_EXTENSION])
  assert.equal(editor.priority, 'default')
  assert.equal(LAUNCHER_FILENAME, `board${LAUNCHER_EXTENSION}`)
  const command = manifest.contributes.commands.find((c: { id: string }) => c.id === OPEN_BOARD_COMMAND_ID)
  assert.ok(command, 'manifest contributes the open-board palette command')
  assert.equal(command.when, 'workspace')
})

test('the plugin shows as Dispatch but keeps the dispatch-orca id (issue #84)', async () => {
  const manifest = JSON.parse(await readFile(new URL('../orca-plugin.json', import.meta.url).pathname, 'utf8'))
  assert.equal(manifest.name, 'Dispatch')
  // Settings, storage and approvals are keyed by the id: renaming it would lose them.
  assert.equal(manifest.id, 'dispatch-orca')
  assert.equal(manifest.contributes.panels[0].title, 'Dispatch')
  assert.equal(manifest.contributes.customEditors.find((e: { id: string }) => e.id === BOARD_EDITOR_ID).title, 'Dispatch')
})

test('the manifest uses the card-stack mark for the panel, plugin and board tab icons', async () => {
  const manifest = JSON.parse(await readFile(new URL('../orca-plugin.json', import.meta.url).pathname, 'utf8'))
  const panel = manifest.contributes.panels[0]
  assert.equal(panel.icon.viewBox, '0 0 24 24')
  assert.equal(panel.icon.mode, 'stroke')
  // The mark from issue #81: card stack with a dispatch arrow.
  assert.equal(
    panel.icon.path,
    'M8 6V5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-2 M5 8h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z M7 14h6 M11 12l2 2-2 2',
  )
  // A path icon needs Orca 1.4.274.
  assert.equal(manifest.engines.orca, '>=1.4.274')
  assert.equal(manifest.icon, 'images/icon.png')
  // The board tab has its own small-size icon: the bare mark, no tile.
  assert.equal(manifest.contributes.customEditors[0].icon, 'images/editor-icon.png')
  // The status bar takes only built-in names.
  assert.equal(manifest.contributes.statusBarItems[0].icon, 'blocks')
  // One char per byte: each PNG's size, signature and IHDR width and height.
  for (const name of ['icon.png', 'editor-icon.png']) {
    const png = await readFile(new URL(`../images/${name}`, import.meta.url).pathname, 'latin1')
    const u32 = (at: number) => [0, 1, 2, 3].reduce((n, i) => n * 256 + png.charCodeAt(at + i), 0)
    assert.ok(png.length <= 256 * 1024, `${name} is ${png.length} bytes`)
    assert.equal(png.slice(1, 4), 'PNG', name)
    assert.equal(png.slice(12, 16), 'IHDR', name)
    assert.deepEqual([u32(16), u32(20)], [256, 256], name)
  }
  const svg = await readFile(new URL('../images/icon.svg', import.meta.url).pathname, 'utf8')
  assert.ok(svg.includes(`d="${panel.icon.path}"`), 'images/icon.svg draws the panel icon path')
  const editorSvg = await readFile(new URL('../images/editor-icon.svg', import.meta.url).pathname, 'utf8')
  assert.ok(editorSvg.includes(`d="${panel.icon.path}"`), 'images/editor-icon.svg draws the panel icon path')
  // Cropped to the path's bounds (4..20) plus half the 2.5 stroke, in one solid blue.
  assert.ok(editorSvg.includes('viewBox="2.75 2.75 18.5 18.5"'), 'images/editor-icon.svg is cropped to the mark')
  assert.ok(editorSvg.includes('stroke="#4f7cff" stroke-width="2.5"'), 'images/editor-icon.svg uses the solid heavy stroke')
})

test('openBoardErrorTitle gives clear titles for Open board failures', () => {
  assert.equal(openBoardErrorTitle('missing_dir'), 'Board directory not found')
  assert.equal(openBoardErrorTitle('no_board'), 'No board in this directory')
  assert.equal(openBoardErrorTitle('invalid_dir'), 'Invalid board directory')
  assert.equal(openBoardErrorTitle('no_workspace'), 'No workspace to open the board in')
  assert.equal(openBoardErrorTitle('not_local'), 'Not a local workspace')
  assert.equal(openBoardErrorTitle('launcher_failed'), 'Could not create board.dispatch')
  assert.equal(openBoardErrorTitle('orca_not_found'), 'The orca CLI was not found')
  assert.equal(openBoardErrorTitle('plugin_not_found'), 'Could not find the Dispatch plugin')
  assert.equal(openBoardErrorTitle('orca_failed'), 'Could not open the board')
})
