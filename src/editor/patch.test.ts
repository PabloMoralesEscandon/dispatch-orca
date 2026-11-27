// The board editor's DOM patch (src/editor/runtime.ts `patchChildren`), over a minimal stand-in
// DOM: a re-draw reuses the elements it can, so a focused field keeps its text and caret, keyed
// rows move instead of being rebuilt, and handlers follow the latest draw.
import { assert, test } from 'orca/testing'
import { Button, Collapsible, dom, h, Input, patchChildren, render, Stack, svg, SVG_NS, Text } from './runtime.ts'

class FakeNode {
  parentNode: FakeElement | null = null
  constructor(
    readonly nodeType: number,
    readonly ownerDocument: FakeDocument
  ) {}
  remove(): void {
    const p = this.parentNode
    if (!p) return
    p.childNodes.splice(p.childNodes.indexOf(this), 1)
    this.parentNode = null
  }
}
class FakeText extends FakeNode {
  constructor(
    public data: string,
    doc: FakeDocument
  ) {
    super(3, doc)
  }
}
class FakeElement extends FakeNode {
  // DOM properties the patch sets (value, open, disabled, …).
  [prop: string]: unknown
  childNodes: FakeNode[] = []
  attributes: Record<string, string> = {}
  listeners: Record<string, ((e: unknown) => void)[]> = {}
  constructor(
    readonly tagName: string,
    doc: FakeDocument,
    readonly namespaceURI: string | null = null
  ) {
    super(1, doc)
  }
  get lastChild(): FakeNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null
  }
  insertBefore(node: FakeNode, ref: FakeNode | null): void {
    node.remove()
    const at = ref ? this.childNodes.indexOf(ref) : -1
    if (at < 0) this.childNodes.push(node)
    else this.childNodes.splice(at, 0, node)
    node.parentNode = this
  }
  setAttribute(k: string, v: string): void {
    this.attributes[k] = v
  }
  removeAttribute(k: string): void {
    delete this.attributes[k]
  }
  addEventListener(type: string, fn: (e: unknown) => void): void {
    ;(this.listeners[type] ??= []).push(fn)
  }
  dispatch(type: string): void {
    for (const fn of this.listeners[type] ?? []) fn({ currentTarget: this, preventDefault() {} })
  }
  get text(): string {
    return this.childNodes.map((n) => (n instanceof FakeText ? n.data : n instanceof FakeElement ? n.text : '')).join('')
  }
}
class FakeDocument {
  createElement(tag: string): FakeElement {
    return new FakeElement(tag.toUpperCase(), this, null)
  }
  createElementNS(ns: string, tag: string): FakeElement {
    return new FakeElement(tag, this, ns)
  }
  createTextNode(data: string): FakeText {
    return new FakeText(data, this)
  }
}

function mountRoot() {
  const doc = new FakeDocument()
  const root = doc.createElement('main')
  return {
    root,
    draw: (view: () => unknown) => patchChildren(root as unknown as Element, render(view))
  }
}
const el = (n: FakeNode | undefined) => n as FakeElement

test('a re-draw keeps the elements it can and changes only what changed', () => {
  const { root, draw } = mountRoot()
  draw(() => h(Stack, null, h(Text, { muted: true }, 'one'), h(Button, { disabled: false }, 'Go')))
  const stack = el(root.childNodes[0])
  const text = el(stack.childNodes[0])
  const button = el(stack.childNodes[1])
  assert.equal(stack.attributes.class, 'o-stack gap-sm')
  assert.equal(text.text, 'one')
  draw(() => h(Stack, null, h(Text, null, 'two'), h(Button, { disabled: true }, 'Go')))
  assert.equal(root.childNodes[0], stack, 'same stack')
  assert.equal(stack.childNodes[0], text, 'same text element, new text')
  assert.equal(text.text, 'two')
  assert.equal(text.attributes.class, 'o-text size-md')
  assert.equal(stack.childNodes[1], button)
  assert.equal(button.disabled, true)
  draw(() => h(Stack, null, h(Button, null, 'Go')))
  assert.equal(stack.childNodes.length, 1)
  assert.notEqual(stack.childNodes[0], text, 'a different kind of element is replaced')
})

test('keyed rows move with their key instead of being rebuilt in place', () => {
  const { root, draw } = mountRoot()
  const Row = ({ id }: { id: string }) => h(Text, null, id)
  const rows = (ids: string[]) => () => h(Stack, null, ids.map((id) => h(Row, { key: id, id })))
  draw(rows(['DE-01', 'DE-02', 'DE-03']))
  const stack = el(root.childNodes[0])
  const [a, b, c] = stack.childNodes
  draw(rows(['DE-03', 'DE-01']))
  assert.deepEqual(stack.childNodes, [c, a])
  assert.equal(b.parentNode, null)
  assert.equal(el(stack.childNodes[0]).text, 'DE-03')
})

test("a focused field keeps what the person typed; a changed value replaces it", () => {
  const { root, draw } = mountRoot()
  let typed = ''
  const view = (value: string) => () => h(Input, { label: 'Search', value, onChange: (v: string) => (typed = v) })
  draw(view(''))
  const input = el(el(root.childNodes[0]).childNodes[1])
  assert.equal(input.tagName, 'INPUT')
  assert.equal(input.value, '')
  // The person types "de": the DOM holds it before the panel hears it.
  input.value = 'de'
  input.dispatch('input')
  assert.equal(typed, 'de')
  let writes = 0
  let held = 'de'
  Object.defineProperty(input, 'value', {
    get: () => held,
    set: (v: string) => {
      writes++
      held = v
    },
    configurable: true
  })
  draw(view('de'))
  assert.equal(writes, 0, 'the echo of what was typed is not written back (the caret stays)')
  draw(view(''))
  assert.equal(held, '', 'Clear filters empties the field')
  assert.equal(writes, 1)
})

test('handlers follow the latest draw; each event type is bound once', () => {
  const { root, draw } = mountRoot()
  const pressed: string[] = []
  draw(() => h(Button, { onPress: () => pressed.push('first') }, 'Go'))
  draw(() => h(Button, { onPress: () => pressed.push('second') }, 'Go'))
  const button = el(root.childNodes[0])
  assert.equal(button.listeners.click.length, 1)
  button.dispatch('click')
  assert.deepEqual(pressed, ['second'])
})

test('a controlled Collapsible follows its prop; an uncontrolled one keeps what the person chose', () => {
  const { root, draw } = mountRoot()
  draw(() => h(Stack, null, h(Collapsible, { title: 'A', open: true }), h(Collapsible, { title: 'B', defaultOpen: true })))
  const stack = el(root.childNodes[0])
  const [a, b] = stack.childNodes.map(el)
  assert.equal(a.open, true)
  assert.equal(b.open, true)
  b.open = false // the person closes B
  draw(() => h(Stack, null, h(Collapsible, { title: 'A', open: false }), h(Collapsible, { title: 'B', defaultOpen: true })))
  assert.equal(a.open, false)
  assert.equal(b.open, false, 'defaultOpen only seeds a new element')
})

test('SVG elements use createElementNS, reuse keyed paths across reorders, and never collide with HTML tags', () => {
  const { root, draw } = mountRoot()
  draw(() =>
    svg('svg', { viewBox: '0 0 200 100' }, [
      svg('path', { d: 'M 0 0 L 10 10', class: 'edge' }, null, { key: 'A->B' }),
      svg('path', { d: 'M 0 20 L 10 30', class: 'edge' }, null, { key: 'A->C' })
    ])
  )
  const svgEl = el(root.childNodes[0])
  assert.equal(svgEl.namespaceURI, SVG_NS)
  assert.equal(svgEl.tagName, 'svg')
  assert.equal(svgEl.attributes.viewBox, '0 0 200 100')
  const [p1, p2] = svgEl.childNodes.map(el)
  assert.equal(p1.namespaceURI, SVG_NS)
  assert.equal(p2.namespaceURI, SVG_NS)

  // Reorder keyed SVG paths (as hover highlighting moves highlighted lines to the top) and update classes.
  draw(() =>
    svg('svg', { viewBox: '0 0 200 100' }, [
      svg('path', { d: 'M 0 20 L 10 30', class: 'edge is-muted' }, null, { key: 'A->C' }),
      svg('path', { d: 'M 0 0 L 10 10', class: 'edge is-highlighted' }, null, { key: 'A->B' })
    ])
  )
  assert.equal(root.childNodes[0], svgEl, 'same <svg> element')
  assert.deepEqual(svgEl.childNodes, [p2, p1], 'keyed <path> nodes move in place')
  assert.equal(p1.attributes.class, 'edge is-highlighted')
  assert.equal(p2.attributes.class, 'edge is-muted')

  // An SVG <a> is never reused as an HTML <a>.
  draw(() => svg('a', { href: '#svg' }, null, { key: 'same' }))
  const svgAnchor = el(root.childNodes[0])
  assert.equal(svgAnchor.namespaceURI, SVG_NS)
  draw(() => dom('a', { href: '#html' }, null, { key: 'same' }))
  const htmlAnchor = el(root.childNodes[0])
  assert.notEqual(htmlAnchor, svgAnchor)
  assert.equal(htmlAnchor.namespaceURI, null)
})
