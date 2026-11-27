// Pure unit tests for status bar formatting, tones, tooltips, limits and plugin key selection.
import { assert, test } from 'orca/testing'
import type { StateCounts } from './protocol.ts'
import {
  findPluginKey,
  safeDisplayText,
  STATUS_BAR_ICON,
  STATUS_BAR_ITEM_ID,
  STATUS_BAR_TEXT_MAX,
  STATUS_BAR_TOOLTIP_MAX,
  statusBarForBoard,
  statusBarForError,
  statusBarHidden,
  statusBarPatchEqual,
  statusBarText,
  statusBarTone,
  statusBarTooltip
} from './status-bar.ts'

const counts = (over: Partial<StateCounts> = {}): StateCounts => ({
  proposed: 0,
  ready: 0,
  blocked: 0,
  doing: 0,
  review: 0,
  done: 0,
  paused: 0,
  ...over
})

test('statusBarText always shows both ready and review counts', () => {
  assert.equal(statusBarText({ ready: 0, review: 0 }), '0 ready · 0 review')
  assert.equal(statusBarText({ ready: 3, review: 0 }), '3 ready · 0 review')
  assert.equal(statusBarText({ ready: 0, review: 2 }), '0 ready · 2 review')
  assert.equal(statusBarText({ ready: 4, review: 1 }), '4 ready · 1 review')
})

test('statusBarTone prioritizes review (warning), then ready (accent), else neutral', () => {
  assert.equal(statusBarTone({ ready: 0, review: 0 }), 'neutral')
  assert.equal(statusBarTone({ ready: 2, review: 0 }), 'accent')
  assert.equal(statusBarTone({ ready: 0, review: 1 }), 'warning')
  assert.equal(statusBarTone({ ready: 5, review: 1 }), 'warning')
})

test('statusBarForBoard builds a visible patch with counts, icon, tone and tooltip', () => {
  const patch = statusBarForBoard({
    repoName: 'dispatch-orca',
    boardName: 'Dispatch',
    dir: '/work/dispatch-orca',
    total: 6,
    counts: counts({ ready: 2, review: 1, doing: 1, blocked: 1, done: 1 })
  })
  assert.deepEqual(patch, {
    id: STATUS_BAR_ITEM_ID,
    icon: STATUS_BAR_ICON,
    text: '2 ready · 1 review',
    tone: 'warning',
    tooltip: 'dispatch-orca: 2 ready, 1 review, 1 doing, 1 blocked (6 tasks) · Click to open Dispatch',
    visible: true
  })
})

test('statusBarTooltip handles empty boards, singular task count, fallback names and long names', () => {
  assert.equal(
    statusBarTooltip({ repoName: '', boardName: 'Herald', dir: '/w', total: 0, counts: counts() }),
    'Herald: no tasks · Click to open Dispatch'
  )
  assert.equal(
    statusBarTooltip({ repoName: '', boardName: '', dir: '/w', total: 1, counts: counts({ ready: 1 }) }),
    'Dispatch: 1 ready, 0 review (1 task) · Click to open Dispatch'
  )
  const longTooltip = statusBarTooltip({
    repoName: 'x'.repeat(200),
    boardName: 'Board',
    dir: '/w',
    total: 2,
    counts: counts({ ready: 1, review: 1 })
  })
  assert.ok(longTooltip.length <= STATUS_BAR_TOOLTIP_MAX)
  assert.ok(longTooltip.endsWith('1 ready, 1 review (2 tasks) · Click to open Dispatch'))
})

test('statusBarForError stays within display limits and keeps the click hint', () => {
  const patch = statusBarForError({
    repoName: 'dispatch-orca',
    error: { message: `Could not find dispatch\n${'a'.repeat(400)}` }
  })
  assert.equal(patch.id, STATUS_BAR_ITEM_ID)
  assert.equal(patch.icon, STATUS_BAR_ICON)
  assert.equal(patch.text, 'Dispatch')
  assert.equal(patch.tone, 'danger')
  assert.equal(patch.visible, true)
  assert.ok((patch.tooltip?.length ?? 0) <= STATUS_BAR_TOOLTIP_MAX)
  assert.ok(patch.tooltip?.endsWith(' · Click to open Dispatch'))
  assert.equal(patch.tooltip?.includes('\n'), false)
})

test('safeDisplayText strips control characters and caps length', () => {
  assert.equal(safeDisplayText('  hello\r\n\tworld\x00!  ', STATUS_BAR_TEXT_MAX), 'hello world !')
  assert.equal(safeDisplayText('abcdefghij', 6), 'abcde…')
  assert.equal(safeDisplayText('a   b', 5), 'a b')
})

test('statusBarHidden and statusBarPatchEqual', () => {
  const hidden = statusBarHidden()
  assert.deepEqual(hidden, { id: STATUS_BAR_ITEM_ID, visible: false })
  assert.equal(statusBarPatchEqual(null, hidden), false)
  assert.equal(statusBarPatchEqual(hidden, { id: STATUS_BAR_ITEM_ID, visible: false }), true)
  const boardA = statusBarForBoard({ repoName: 'r', boardName: 'b', dir: '/d', total: 1, counts: counts({ ready: 1 }) })
  const boardB = statusBarForBoard({ repoName: 'r', boardName: 'b', dir: '/d', total: 1, counts: counts({ ready: 1 }) })
  const boardC = statusBarForBoard({ repoName: 'r', boardName: 'b', dir: '/d', total: 2, counts: counts({ ready: 2 }) })
  assert.equal(statusBarPatchEqual(boardA, boardB), true)
  assert.equal(statusBarPatchEqual(boardA, boardC), false)
  assert.equal(statusBarPatchEqual(boardA, hidden), false)
})

test('findPluginKey picks the live Dispatch Orca plugin, preferring running over idle', () => {
  assert.equal(
    findPluginKey([
      { pluginKey: 'stablyai.orca-github-vscode-theme', status: 'idle', panels: [] },
      { pluginKey: 'PabloMoralesEscandon.dispatch-orca', status: 'disabled', panels: [{ id: 'dispatch-orca' }] },
      { pluginKey: 'PabloMoralesEscandon.dispatch-orca', status: 'idle', panels: [{ id: 'dispatch-orca' }] },
      { pluginKey: 'local.dispatch-orca', status: 'running', panels: [{ id: 'dispatch-orca' }] }
    ]),
    'local.dispatch-orca'
  )
  assert.equal(
    findPluginKey([
      { pluginKey: 'PabloMoralesEscandon.dispatch-orca', status: 'idle', panels: [{ id: 'dispatch-orca' }] }
    ]),
    'PabloMoralesEscandon.dispatch-orca'
  )
  assert.equal(
    findPluginKey([
      { pluginKey: 'local.dispatch-orca', status: 'pending', panels: [{ id: 'dispatch-orca' }] },
      { pluginKey: 'local.dispatch-orca', status: 'running', panels: [{ id: 'other-panel' }] },
      { pluginKey: 'local.other-plugin', status: 'running', panels: [{ id: 'dispatch-orca' }] }
    ]),
    null
  )
})

test('findPluginKey with editorId requires a live plugin that contributes that custom editor', () => {
  assert.equal(
    findPluginKey(
      [
        { pluginKey: 'PabloMoralesEscandon.dispatch-orca', status: 'running', panels: [{ id: 'dispatch-orca' }], customEditors: [] },
        {
          pluginKey: 'local.dispatch-orca',
          status: 'idle',
          panels: [{ id: 'dispatch-orca' }],
          customEditors: [{ id: 'board' }]
        }
      ],
      { editorId: 'board' }
    ),
    'local.dispatch-orca',
    'skips a plugin whose customEditors list omits the board editor'
  )
  assert.equal(
    findPluginKey(
      [
        { pluginKey: 'PabloMoralesEscandon.dispatch-orca', status: 'idle', panels: [{ id: 'dispatch-orca' }], customEditors: [{ id: 'board' }] },
        { pluginKey: 'local.dispatch-orca', status: 'running', panels: [{ id: 'dispatch-orca' }], customEditors: [{ id: 'board' }] }
      ],
      { editorId: 'board' }
    ),
    'local.dispatch-orca',
    'prefers running over idle among plugins with the board editor'
  )
  assert.equal(
    findPluginKey(
      [{ pluginKey: 'local.dispatch-orca', status: 'running', panels: [{ id: 'dispatch-orca' }], customEditors: [] }],
      { editorId: 'board' }
    ),
    null
  )
  assert.equal(
    findPluginKey(
      [{ pluginKey: 'local.dispatch-orca', status: 'running', panels: [{ id: 'dispatch-orca' }] }],
      { editorId: 'board' }
    ),
    'local.dispatch-orca',
    'falls back when customEditors is omitted by an older host'
  )
})
