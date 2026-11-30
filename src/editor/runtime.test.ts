// The board editor's stand-in for `orca` (src/editor/runtime.ts), in Node: atoms, and components
// drawn as the VNodes the DOM patch applies. Written with `h()`: JSX in a test file compiles
// against Orca's own runtime, not this one.
import { assert, test } from 'orca/testing'
import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Code,
  Collapsible,
  derived,
  dom,
  Fragment,
  h,
  Input,
  KeyValue,
  read,
  relativeTime,
  render,
  Row,
  Select,
  set,
  Stack,
  svg,
  SVG_NS,
  Tab,
  Tabs,
  Text,
  textOf,
  update,
  type VChild,
  type VNode
} from './runtime.ts'

const one = (nodes: VChild[]): VNode => {
  assert.equal(nodes.length, 1)
  assert.equal(typeof nodes[0], 'object')
  return nodes[0] as VNode
}
const fakeEvent = (target: Record<string, unknown>) => ({ currentTarget: target, preventDefault() {} }) as unknown as Event

test('atoms: read, set, update and derived', () => {
  const a = atom(1)
  const b = derived(() => read(a) * 2)
  assert.equal(read(b), 2)
  set(a, 5)
  update(a, (n) => n + 1)
  assert.equal(read(a), 6)
  assert.equal(read(b), 12)
  assert.throws(() => set(b as never, 1), /derived/)
  assert.throws(() => read({} as never), /atom/)
})

test('plugin-persisted atoms survive a reload of the frame, and a new version migrates', () => {
  const store = new Map<string, string>()
  const fake = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
  const g = globalThis as { localStorage?: unknown }
  const had = Object.getOwnPropertyDescriptor(g, 'localStorage')
  Object.defineProperty(g, 'localStorage', { value: fake, configurable: true })
  try {
    const first = atom('tab', 'tasks', { persist: 'plugin' })
    set(first, 'workspaces')
    assert.equal(read(atom('tab', 'tasks', { persist: 'plugin' })), 'workspaces', 'read back on the next load')
    const memory = atom('mem', 'a')
    set(memory, 'b')
    assert.equal(read(atom('mem', 'a')), 'a', 'a keyed atom without persist is not stored')
    const v2 = atom('tab', { tab: 'tasks' }, { persist: 'plugin', version: 2, migrate: (old, from) => ({ tab: `${String(old)}@${from}` }) })
    assert.deepEqual(read(v2), { tab: 'workspaces@1' })
    store.set('dispatch-orca.editor.atom:broken', '{not json')
    assert.equal(read(atom('broken', 'fallback', { persist: 'plugin' })), 'fallback')
  } finally {
    if (had) Object.defineProperty(g, 'localStorage', had)
    else delete g.localStorage
  }
})

test('layout and text components draw as classed elements; function components and fragments flatten', () => {
  const Item = ({ label }: { label: string }) => h(Badge, { tone: 'success' }, label)
  const tree = render(() =>
    h(Stack, { gap: 'md' }, [
      h(Text, { size: 'xs', muted: true, truncate: true }, 'a', 1, null, false, 'b'),
      h(Fragment, null, h(Item, { label: 'done 3' }), undefined),
      h(Row, { justify: 'between', wrap: true })
    ])
  )
  const stack = one(tree)
  assert.equal(stack.tag, 'div')
  assert.equal(stack.attrs.class, 'o-stack gap-md')
  const [text, badge, row] = stack.children as VNode[]
  assert.equal(text.attrs.class, 'o-text size-xs muted truncate')
  assert.deepEqual(text.children, ['a1b'], 'adjacent text is one node')
  assert.equal(text.attrs.title, 'a1b', 'truncated text keeps its full text as a tooltip')
  assert.equal(badge.tag, 'span')
  assert.equal(badge.attrs.class, 'o-badge tone-success')
  assert.equal(row.attrs.class, 'o-row gap-sm align-center justify-between wrap')
  assert.equal(textOf(tree), 'a1b done 3')
})

test('a diff line run (BP-05): a tone-tinted Box around a Code block keeps its lines in a pre', () => {
  const box = one(render(() => h(Box, { background: 'success' }, h(Code, { block: true }, '+TWO\n+four'))))
  assert.equal(box.attrs.class, 'o-box dir-col gap-none bg-success')
  const pre = box.children[0] as VNode
  assert.equal(pre.tag, 'pre')
  assert.equal(pre.attrs.class, 'o-code block')
  assert.deepEqual((pre.children[0] as VNode).children, ['+TWO\n+four'])
})

test('a Button presses through onPress and is disabled as a DOM property', async () => {
  let pressed = 0
  const b = one(render(() => h(Button, { icon: 'refresh', size: 'sm', variant: 'ghost', tooltip: 'Read again', disabled: true, onPress: () => pressed++ }, 'Refresh')))
  assert.equal(b.tag, 'button')
  assert.equal(b.attrs.type, 'button')
  assert.equal(b.attrs.title, 'Read again')
  assert.equal(b.attrs.class, 'o-btn variant-ghost size-sm')
  assert.deepEqual(b.props, { disabled: true })
  assert.equal(textOf([b]), '↻ Refresh')
  b.on.click(fakeEvent({}))
  assert.equal(pressed, 1)
  const failing = one(render(() => h(Button, { onPress: () => Promise.reject(new Error('worker gone')) }, 'x')))
  const errors: unknown[] = []
  const log = console.error
  console.error = (e: unknown) => void errors.push(e)
  try {
    failing.on.click(fakeEvent({}))
    await new Promise((resolve) => setTimeout(resolve, 0))
  } finally {
    console.error = log
  }
  assert.equal(errors.length, 1, 'a rejected press is logged, never thrown into the page')
})

test('Input and Select are controlled by value; their changes reach onChange and onSubmit', () => {
  const typed: string[] = []
  const submitted: string[] = []
  const field = one(
    render(() => h(Input, { label: 'Search tasks', labelHidden: true, type: 'search', value: 'de', onChange: (v: string) => typed.push(v), onSubmit: (v: string) => submitted.push(v) }))
  )
  assert.equal(field.tag, 'label')
  const [label, input] = field.children as VNode[]
  assert.equal(label.attrs.class, 'o-label visually-hidden')
  assert.equal(input.attrs.type, 'search')
  assert.deepEqual(input.props, { disabled: false, value: 'de' })
  assert.deepEqual(input.init, {}, 'a controlled field is never seeded')
  input.on.input(fakeEvent({ value: 'dep' }))
  input.on.keydown({ ...fakeEvent({ value: 'dep' }), key: 'Enter', isComposing: false } as unknown as Event)
  assert.deepEqual(typed, ['dep'])
  assert.deepEqual(submitted, ['dep'])

  const seeded = one(render(() => h(Input, { label: 'Title', defaultValue: 'x' })))
  assert.deepEqual((seeded.children[1] as VNode).init, { value: 'x' })

  const picked: string[] = []
  const select = one(
    render(() =>
      h(Select, {
        label: 'Show',
        value: 'ready',
        options: [
          { value: 'all', label: 'All' },
          { value: 'ready', label: 'Ready', disabled: true }
        ],
        onChange: (v: string) => picked.push(v)
      })
    )
  )
  const control = select.children[1] as VNode
  assert.equal(control.tag, 'select')
  assert.deepEqual(
    control.children.map((o) => (o as VNode).attrs),
    [{ value: 'all' }, { value: 'ready', disabled: '' }]
  )
  assert.deepEqual(control.props, { disabled: false, value: 'ready' }, 'value is set after the options exist')
  control.on.change(fakeEvent({ value: 'all' }))
  assert.deepEqual(picked, ['all'])
})

test('Tabs draw the selected Tab only, and a tab press reports its value', () => {
  const chosen: string[] = []
  const tree = (value: string) =>
    one(
      render(() =>
        h(Tabs, { label: 'Board views', value, onChange: (v: string) => chosen.push(v) }, [
          h(Tab, { value: 'tasks', label: 'Tasks', icon: 'blocks' }, h(Text, null, 'the list')),
          h(Tab, { value: 'workspaces', label: 'Workspaces' }, h(Text, null, 'the worktrees'))
        ])
      )
    )
  const tasks = tree('tasks')
  const [list, panel] = tasks.children as VNode[]
  assert.equal(list.attrs.role, 'tablist')
  assert.deepEqual(
    list.children.map((t) => (t as VNode).attrs['aria-selected']),
    ['true', 'false']
  )
  assert.equal(textOf([panel]), 'the list')
  assert.equal(panel.key, 'panel:tasks', 'each tab has its own panel, so its fields are not reused across tabs')
  ;(list.children[1] as VNode).on.click(fakeEvent({}))
  assert.deepEqual(chosen, ['workspaces'])
  assert.equal(textOf([tree('workspaces').children[1] as VNode]), 'the worktrees')
  assert.equal(textOf([tree('gone').children[1] as VNode]), 'the list', 'an unknown value falls back to the first tab')
})

test('Collapsible: open is a property when controlled, a starting state otherwise; only the person toggling reports', () => {
  const changes: boolean[] = []
  const controlled = one(render(() => h(Collapsible, { title: 'DE · Design', description: '3 tasks', open: true, onChange: (o: boolean) => changes.push(o) }, 'body')))
  assert.equal(controlled.tag, 'details')
  assert.deepEqual(controlled.props, { open: true })
  assert.equal(textOf(controlled.children.slice(0, 1)), 'DE · Design 3 tasks')
  controlled.on.toggle(fakeEvent({ open: true }))
  assert.deepEqual(changes, [], 'the patch setting open fires toggle: no change reported')
  controlled.on.toggle(fakeEvent({ open: false }))
  assert.deepEqual(changes, [false])
  const loose = one(render(() => h(Collapsible, { title: 'warnings', defaultOpen: false })))
  assert.deepEqual(loose.props, {})
  assert.deepEqual(loose.init, { open: false })
})

test('Callout, KeyValue and an unknown component', () => {
  const callout = one(render(() => h(Callout, { tone: 'danger', title: "Couldn't read the board" }, h(Text, null, 'busy'))))
  assert.equal(callout.attrs.role, 'alert')
  assert.equal(textOf([callout]), "⛔ Couldn't read the board busy")
  const kv = one(render(() => h(KeyValue, { items: [{ label: 'Board', value: '/b', code: true }, { label: 'Tasks', value: 3 }] })))
  assert.equal(kv.tag, 'dl')
  assert.equal(textOf([kv]), 'Board /b Tasks 3')
  assert.equal(textOf(render(() => h('Table', { label: 'x' }))), 'Table is not drawn in the board editor.')
})

test('relative times read as Orca reads them', () => {
  const now = 1_000_000_000
  assert.equal(relativeTime(now - 3_000, 'long', now), 'just now')
  assert.equal(relativeTime(now - 60_000, 'long', now), '1 minute ago')
  assert.equal(relativeTime(now - 5 * 60_000, 'long', now), '5 minutes ago')
  assert.equal(relativeTime(now - 2 * 3_600_000, 'short', now), '2h ago')
  assert.equal(relativeTime(now - 3 * 86_400_000, 'duration', now), '3d')
  assert.equal(relativeTime(now + 60_000, 'long', now), 'just now', 'a time in the future is now')
})

test('dom() and svg() produce keyed HTML and SVG VNodes and compose with Orca components', () => {
  let entered = 0
  const root = one(
    render(() =>
      dom('div', { class: 'wrap', 'data-empty': null, 'data-off': false }, [
        svg('svg', { viewBox: '0 0 100 50' }, [svg('path', { d: 'M 0 0 L 10 10' }, null, { key: 'A->B' })], { key: 'edges' }),
        dom('button', { type: 'button' }, [h(Badge, { tone: 'success' }, 'done')], { key: 'btn', on: { mouseenter: () => entered++ } })
      ])
    )
  )
  assert.equal(root.tag, 'div')
  assert.equal(root.ns, undefined)
  assert.deepEqual(root.attrs, { class: 'wrap' })
  const [svgNode, btnNode] = root.children as VNode[]
  assert.equal(svgNode.tag, 'svg')
  assert.equal(svgNode.ns, SVG_NS)
  assert.equal(svgNode.key, 'edges')
  assert.equal(svgNode.attrs.viewBox, '0 0 100 50')
  const pathNode = svgNode.children[0] as VNode
  assert.equal(pathNode.tag, 'path')
  assert.equal(pathNode.ns, SVG_NS)
  assert.equal(pathNode.key, 'A->B')
  assert.equal(btnNode.key, 'btn')
  assert.equal(textOf([btnNode]), 'done')
  btnNode.on.mouseenter(fakeEvent({}))
  assert.equal(entered, 1)
})
