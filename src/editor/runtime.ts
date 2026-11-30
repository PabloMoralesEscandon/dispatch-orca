// The `orca` module inside the board editor's frame (ADR 0012). Orca draws components only in
// `ui: "components"` panels; a custom editor is a plain web page with `window.orca`. So that the
// editor draws the board with the sidebar's own modules (src/board-view.tsx, src/inspector.tsx, …)
// instead of a copy, src/editor/index.html maps `orca` and `orca/jsx-runtime` to this file, which
// gives them what they import from Orca: atoms, the worker bridge, storage, settings, shell, events
// and the component catalog, drawn here as DOM. Only what those modules use behaves like Orca;
// the rest of the catalog draws a placeholder.
//
// The pure half (elements, atoms, components to `VNode`s) runs in Node for the tests; only
// `boot` and `patch` touch the DOM.
import type { OrcaFrameApi } from 'orca/frame'

// ---------------------------------------------------------------------------------------------
// Elements

const ELEMENT = Symbol.for('dispatch-orca.editor.element')
const RAW = Symbol.for('dispatch-orca.editor.raw')
export const Fragment = Symbol.for('dispatch-orca.editor.fragment')
export const SVG_NS = 'http://www.w3.org/2000/svg'

export type ONode = OElement | string | number | boolean | null | undefined | readonly ONode[]
export type OElement = { readonly $$typeof: symbol; readonly type: unknown; readonly props: Props; readonly key: string | number | null }
type Props = Record<string, unknown> & { children?: ONode }
export type DomAttrs = Record<string, string | false | null | undefined>
export type DomExtra = {
  key?: string | number
  props?: Record<string, unknown>
  init?: Record<string, unknown>
  on?: Record<string, (event: Event) => void>
}

export function jsx(type: unknown, props: object | null, key?: string | number): OElement {
  return { $$typeof: ELEMENT, type, props: (props ?? {}) as Props, key: key ?? null }
}
export const jsxs = jsx
export const jsxDEV = jsx

export function h(type: unknown, props: object | null, ...children: ONode[]): OElement {
  const own = (props ?? {}) as Props & { key?: string | number }
  const { key, ...rest } = own
  return jsx(type, children.length === 0 ? rest : { ...rest, children: children.length === 1 ? children[0] : children }, key)
}

/** Creates an HTML element node for editor-only views (such as the tier graph). */
export function dom(tag: string, attrs: DomAttrs = {}, children: ONode = null, extra: DomExtra = {}): OElement {
  return jsx(RAW, { tag, attrs, children, extra }, extra.key)
}

/** Creates an SVG element node (in SVG_NS) for editor-only views (such as the tier graph). */
export function svg(tag: string, attrs: DomAttrs = {}, children: ONode = null, extra: DomExtra = {}): OElement {
  return jsx(RAW, { tag, ns: SVG_NS, attrs, children, extra }, extra.key)
}

function isElement(n: unknown): n is OElement {
  return typeof n === 'object' && n !== null && (n as OElement).$$typeof === ELEMENT
}

// ---------------------------------------------------------------------------------------------
// Atoms. Every write re-draws the whole editor on the next microtask: a board is a few hundred
// rows, and the patch below keeps the DOM (and the focused field) where it was.

type Persist = 'memory' | 'plugin' | 'workspace' | 'storage'
type AtomOptions = { persist?: Persist; version?: number; migrate?: (stored: unknown, fromVersion: number) => unknown }
type AtomBox = { value: unknown; key: string | null; persist: Persist; version: number; compute?: () => unknown }
export type Atom<T> = { readonly __orcaAtom: T; readonly __orcaWritable: true }

const boxes = new WeakMap<object, AtomBox>()
const storageAtoms = new Map<string, object>()
/** localStorage keys of persisted atoms: the frame's storage is the plugin's own partition. */
const LOCAL_PREFIX = 'dispatch-orca.editor.atom:'

function local(): Storage | null {
  try {
    return (globalThis as { localStorage?: Storage }).localStorage ?? null
  } catch {
    return null
  }
}

export function atom<T>(keyOrInitial: string | T, initial?: T, options?: AtomOptions): Atom<T> {
  const ref = {} as Atom<T>
  if (arguments.length < 2) {
    boxes.set(ref, { value: keyOrInitial, key: null, persist: 'memory', version: 1 })
    return ref
  }
  const key = String(keyOrInitial)
  const persist = options?.persist ?? 'memory'
  const version = options?.version ?? 1
  const box: AtomBox = { value: initial, key, persist, version }
  if (persist === 'plugin' || persist === 'workspace') {
    const raw = local()?.getItem(LOCAL_PREFIX + key)
    if (raw) {
      try {
        const stored = JSON.parse(raw) as { v: number; value: unknown }
        if (stored.v === version) box.value = stored.value
        else if (options?.migrate) box.value = options.migrate(stored.value, stored.v)
      } catch {
        // A value this editor cannot read starts over from `initial`.
      }
    }
  }
  if (persist === 'storage') storageAtoms.set(key, ref)
  boxes.set(ref, box)
  return ref
}

export function derived<T>(compute: () => T): { readonly __orcaAtom: T } {
  const ref = {} as Atom<T>
  boxes.set(ref, { value: undefined, key: null, persist: 'memory', version: 1, compute })
  return ref
}

function boxOf(a: object): AtomBox {
  const box = boxes.get(a)
  if (!box) throw new Error('read() and set() take an atom made by atom() or derived()')
  return box
}

export function read<T>(a: { readonly __orcaAtom: T }): T {
  const box = boxOf(a)
  return (box.compute ? box.compute() : box.value) as T
}

export function set<T>(a: Atom<T>, value: T): void {
  const box = boxOf(a)
  if (box.compute) throw new Error('set() takes an atom, not a derived()')
  if (Object.is(box.value, value)) return
  box.value = value
  if (box.key !== null && (box.persist === 'plugin' || box.persist === 'workspace')) {
    try {
      local()?.setItem(LOCAL_PREFIX + box.key, JSON.stringify({ v: box.version, value }))
    } catch {
      // Out of space or not JSON: the value lives until the editor closes.
    }
  }
  if (box.key !== null && box.persist === 'storage') void bridge()?.storage.set(box.key, value as never).catch(() => undefined)
  schedule()
}

export function update<T>(a: Atom<T>, updater: (previous: T) => T): void {
  set(a, updater(read(a)))
}

/** Loads every `persist: 'storage'` atom, as Orca does before a panel's first render. */
async function loadStorage(keys: Iterable<string>): Promise<void> {
  const frame = bridge()
  if (!frame) return
  await Promise.all(
    [...keys].map(async (key) => {
      const ref = storageAtoms.get(key)
      if (!ref) return
      try {
        const value = await frame.storage.get(key)
        const box = boxOf(ref)
        if (value !== null && !Object.is(box.value, value)) {
          box.value = value
          schedule()
        }
      } catch {
        // The worker's storage is unavailable; the atom keeps its value.
      }
    })
  )
}

// ---------------------------------------------------------------------------------------------
// What the shared modules reach outside the editor: `window.orca`, Orca's frame API.

function bridge(): OrcaFrameApi | null {
  return ((globalThis as { orca?: OrcaFrameApi }).orca ?? null) as OrcaFrameApi | null
}

function frame(): OrcaFrameApi {
  const f = bridge()
  if (!f) throw Object.assign(new Error('window.orca is missing: this runs only inside an Orca editor frame'), { code: 'unavailable' })
  return f
}

function unavailable(what: string): Error {
  return Object.assign(new Error(`${what} is not available in this frame`), { code: 'not_available', retryable: false })
}

type AnyFn = (...args: never[]) => unknown
const call = <F extends AnyFn>(get: () => F) => ((...args: Parameters<F>) => (get() as AnyFn)(...args)) as F

export const plugin: OrcaFrameApi['plugin'] = {
  request: call(() => frame().plugin.request.bind(frame().plugin)),
  on: call(() => frame().plugin.on.bind(frame().plugin))
} as OrcaFrameApi['plugin']
export const storage: OrcaFrameApi['storage'] = {
  get: (key) => frame().storage.get(key),
  set: (key, value) => frame().storage.set(key, value),
  delete: (key) => frame().storage.delete(key),
  keys: () => frame().storage.keys(),
  onDidChange: (listener) => frame().storage.onDidChange(listener)
}
export const settings = {
  get: (key?: string) => (key === undefined ? frame().settings.get() : frame().settings.get(key)),
  set: (key: string, value: never) => frame().settings.set(key, value),
  onDidChange: (listener: (change: { key: string }) => void) => frame().settings.onDidChange(listener)
} as OrcaFrameApi['settings']
export const secrets: OrcaFrameApi['secrets'] = {
  get: (key) => frame().secrets.get(key),
  set: (key, value) => frame().secrets.set(key, value),
  delete: (key) => frame().secrets.delete(key)
}
export const shell = {
  openExternal: (url: string) => frame().shell?.openExternal(url) ?? Promise.reject(unavailable('shell.openExternal'))
}
export const files = {
  saveAs: (options: { suggestedName?: string; mimeType?: string; data: string | ArrayBuffer }) =>
    frame().files?.saveAs(options) ?? Promise.reject(unavailable('files.saveAs'))
}
export const host = {
  call: (method: string, params?: unknown, options?: unknown) => (frame().host.call as AnyFn as (...a: unknown[]) => unknown)(method, params, options),
  has: (method: string) => {
    const h = frame().host as { has?: (m: string) => boolean }
    return h.has ? h.has(method) : true
  }
}
export function on(event: string, handler: (payload: never) => void): { dispose(): void } {
  return frame().on(event as never, handler as never)
}
const theme = atom<'light' | 'dark'>('dark')
export const env = {
  get locale() {
    return bridge()?.locale ?? 'en-US'
  },
  get theme() {
    return { colorScheme: read(theme) }
  },
  client: 'desktop' as const
}
export const api = {
  get major() {
    return bridge()?.api.major ?? 1
  },
  get minor() {
    return bridge()?.api.minor ?? 0
  }
}

// ---------------------------------------------------------------------------------------------
// The component catalog. Tags are their names, as in Orca, so `<Stack>` is `jsx('Stack', …)`.

export const Stack = 'Stack'
export const Row = 'Row'
export const Text = 'Text'
export const Heading = 'Heading'
export const Button = 'Button'
export const IconButton = 'IconButton'
export const Badge = 'Badge'
export const Card = 'Card'
export const List = 'List'
export const ListItem = 'ListItem'
export const Input = 'Input'
export const Switch = 'Switch'
export const Select = 'Select'
export const Separator = 'Separator'
export const Progress = 'Progress'
export const Spinner = 'Spinner'
export const EmptyState = 'EmptyState'
export const Link = 'Link'
export const Code = 'Code'
export const Textarea = 'Textarea'
export const Checkbox = 'Checkbox'
export const RadioGroup = 'RadioGroup'
export const Slider = 'Slider'
export const Field = 'Field'
export const Tabs = 'Tabs'
export const Tab = 'Tab'
export const Collapsible = 'Collapsible'
export const Toolbar = 'Toolbar'
export const Grid = 'Grid'
export const Table = 'Table'
export const Tree = 'Tree'
export const Markdown = 'Markdown'
export const CodeView = 'CodeView'
export const Image = 'Image'
export const KeyValue = 'KeyValue'
export const Callout = 'Callout'
export const Skeleton = 'Skeleton'
export const RelativeTime = 'RelativeTime'
export const Box = 'Box'

/** A DOM element to draw: `attrs` are attributes, `props` DOM properties set after the children
 *  (a select's value needs its options), `init` properties set only when it is created. */
export type VNode = {
  tag: string
  ns?: string
  key: string | null
  attrs: Record<string, string>
  props: Record<string, unknown>
  init: Record<string, unknown>
  on: Record<string, (event: Event) => void>
  children: VChild[]
}
export type VChild = VNode | string

function v(
  tag: string,
  attrs: Record<string, string | false | null | undefined>,
  children: VChild[] = [],
  extra: { props?: Record<string, unknown>; init?: Record<string, unknown>; on?: Record<string, (event: Event) => void> } = {},
  ns?: string
): VNode {
  const clean: Record<string, string> = {}
  for (const [k, val] of Object.entries(attrs)) if (typeof val === 'string') clean[k] = val
  return { tag, ...(ns ? { ns } : {}), key: null, attrs: clean, props: extra.props ?? {}, init: extra.init ?? {}, on: extra.on ?? {}, children }
}

const cls = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ')

/** Runs a handler from a press or change; a rejection lands in the console, as in Orca's logs. */
function fire(handler: unknown, ...args: unknown[]): void {
  if (typeof handler !== 'function') return
  try {
    const out = (handler as (...a: unknown[]) => unknown)(...args)
    if (out && typeof (out as Promise<unknown>).catch === 'function') (out as Promise<unknown>).catch((e) => console.error(e))
  } catch (e) {
    console.error(e)
  }
}

const ICONS: Record<string, string> = {
  add: '+',
  remove: '−',
  delete: '🗑',
  edit: '✎',
  refresh: '↻',
  search: '⌕',
  settings: '⚙',
  check: '✓',
  close: '×',
  info: 'ℹ',
  warning: '⚠',
  error: '⛔',
  'open-external': '↗',
  copy: '⧉',
  download: '↓',
  upload: '↑',
  play: '▶',
  pause: '⏸',
  stop: '■',
  more: '…',
  expand: '▸',
  collapse: '▾',
  next: '→',
  filter: '⏷',
  branch: '⑂',
  file: '🗎',
  'file-text': '🗎',
  code: '‹›',
  folder: '🗀',
  agent: '◉',
  bot: '◉',
  terminal: '⌨',
  link: '🔗',
  blocks: '▦',
  layers: '≣',
  flag: '⚑',
  bell: '🔔',
  bug: '🐞',
  star: '★',
  zap: '⚡',
  wrench: '🔧',
  hammer: '🔨'
}

function icon(name: unknown): VNode | null {
  if (typeof name !== 'string' || name === '') return null
  return v('span', { class: 'o-icon', 'aria-hidden': 'true' }, [ICONS[name] ?? '•'])
}

const txt = (value: unknown) => (value === null || value === undefined ? '' : String(value))

/** "5 minutes ago", "5m ago" or "5m", as Orca's RelativeTime reads. */
export function relativeTime(at: number, format: 'long' | 'short' | 'duration' = 'long', now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000))
  const units: [number, string, string][] = [
    [86_400, 'd', 'day'],
    [3_600, 'h', 'hour'],
    [60, 'm', 'minute']
  ]
  const [size, short, long] = units.find(([s]) => seconds >= s) ?? [1, 's', 'second']
  const n = Math.floor(seconds / size)
  if (format === 'duration') return `${n}${short}`
  if (format === 'short') return seconds < 10 ? 'just now' : `${n}${short} ago`
  if (seconds < 10) return 'just now'
  return `${n} ${long}${n === 1 ? '' : 's'} ago`
}

/** Tabs the person picked on an uncontrolled `Tabs`, by its label. */
const pickedTabs = new Map<string, string>()

type Renderer = (p: Props) => VChild[] | VNode

const RENDERERS: Record<string, Renderer> = {
  Stack: (p) => v('div', { class: cls('o-stack', `gap-${txt(p.gap) || 'sm'}`, p.align ? `align-${p.align}` : null) }, kids(p.children)),
  Row: (p) =>
    v(
      'div',
      { class: cls('o-row', `gap-${txt(p.gap) || 'sm'}`, `align-${txt(p.align) || 'center'}`, p.justify ? `justify-${p.justify}` : null, p.wrap ? 'wrap' : null) },
      kids(p.children)
    ),
  Box: (p) => {
    const style: string[] = []
    const len = (x: unknown) => (typeof x === 'number' ? `${x}px` : typeof x === 'string' ? x : null)
    for (const [prop, css] of [
      ['width', 'width'],
      ['height', 'height'],
      ['minWidth', 'min-width'],
      ['minHeight', 'min-height'],
      ['maxWidth', 'max-width'],
      ['maxHeight', 'max-height']
    ] as const) {
      const l = len(p[prop])
      if (l) style.push(`${css}:${l}`)
    }
    if (p.columns) style.push(`grid-template-columns:repeat(${Number(p.columns)},minmax(0,1fr))`)
    const border = p.border === true ? 'border' : typeof p.border === 'string' ? `border tone-${p.border}` : null
    return v(
      'div',
      {
        class: cls(
          'o-box',
          p.columns ? 'grid' : p.direction === 'row' ? 'dir-row' : 'dir-col',
          `gap-${txt(p.gap) || 'none'}`,
          p.padding ? `pad-${p.padding}` : null,
          p.paddingX ? `padx-${p.paddingX}` : null,
          p.paddingY ? `pady-${p.paddingY}` : null,
          p.margin ? `mar-${p.margin}` : null,
          p.align ? `align-${p.align}` : null,
          p.justify ? `justify-${p.justify}` : null,
          p.wrap ? 'wrap' : null,
          p.grow ? 'grow' : null,
          p.shrink === false ? 'noshrink' : null,
          p.scroll ? `scroll-${p.scroll}` : null,
          border,
          p.radius ? `radius-${p.radius}` : null,
          p.background && p.background !== 'none' ? `bg-${p.background}` : null
        ),
        style: style.length > 0 ? style.join(';') : null
      },
      kids(p.children)
    )
  },
  Text: (p) =>
    v(
      'div',
      {
        class: cls('o-text', `size-${txt(p.size) || 'md'}`, p.muted ? 'muted' : null, p.tone ? `tone-${p.tone}` : null, p.weight ? `weight-${p.weight}` : null, p.truncate ? 'truncate' : null),
        title: p.truncate ? plainText(p.children) : null
      },
      kids(p.children)
    ),
  Heading: (p) => {
    const level = p.level === 1 || p.level === 3 ? p.level : 2
    return v(`h${level}`, { class: cls('o-heading', `level-${level}`) }, kids(p.children))
  },
  Button: (p) =>
    v(
      'button',
      {
        type: 'button',
        class: cls('o-btn', `variant-${txt(p.variant) || 'solid'}`, `size-${txt(p.size) || 'md'}`, p.tone ? `tone-${p.tone}` : null),
        title: typeof p.tooltip === 'string' ? p.tooltip : null
      },
      [...(icon(p.icon) ? [icon(p.icon) as VNode] : []), ...kids(p.children)],
      { props: { disabled: p.disabled === true }, on: { click: () => fire(p.onPress) } }
    ),
  IconButton: (p) =>
    v(
      'button',
      {
        type: 'button',
        class: cls('o-btn', 'icon-only', `variant-${txt(p.variant) || 'ghost'}`, `size-${txt(p.size) || 'md'}`, p.tone ? `tone-${p.tone}` : null),
        'aria-label': txt(p.label),
        title: txt(p.tooltip ?? p.label)
      },
      [icon(p.icon) ?? '•'],
      { props: { disabled: p.disabled === true }, on: { click: () => fire(p.onPress) } }
    ),
  Badge: (p) => v('span', { class: cls('o-badge', `tone-${txt(p.tone) || 'neutral'}`) }, kids(p.children)),
  Card: (p) =>
    v('section', { class: 'o-card' }, [
      ...(p.title ? [v('div', { class: 'o-card-title' }, [txt(p.title)])] : []),
      ...(p.description ? [v('div', { class: 'o-text size-sm muted' }, [txt(p.description)])] : []),
      ...kids(p.children)
    ]),
  Separator: (p) => v('hr', { class: cls('o-sep', p.orientation === 'vertical' ? 'vertical' : null) }),
  Spinner: (p) => v('span', { class: 'o-spinner', role: 'status', 'aria-label': txt(p.label) }, p.labelHidden ? [] : [txt(p.label)]),
  Progress: (p) =>
    v('div', { class: 'o-field' }, [
      ...(p.labelHidden ? [] : [v('span', { class: 'o-label' }, [txt(p.label)])]),
      v('progress', { 'aria-label': txt(p.label), max: '100', ...(typeof p.value === 'number' ? { value: String(p.value) } : {}) })
    ]),
  EmptyState: (p) =>
    v('div', { class: 'o-empty' }, [
      ...(icon(p.icon) ? [v('div', { class: 'o-empty-icon' }, [icon(p.icon) as VNode])] : []),
      v('div', { class: 'o-empty-title' }, [txt(p.title)]),
      ...(p.description ? [v('div', { class: 'o-text size-sm muted' }, [txt(p.description)])] : []),
      ...(p.children !== undefined ? [v('div', { class: 'o-empty-actions' }, kids(p.children))] : [])
    ]),
  Link: (p) =>
    v('a', { class: 'o-link', href: typeof p.href === 'string' ? p.href : '#', role: p.href ? null : 'button' }, kids(p.children), {
      on: {
        click: (e) => {
          e.preventDefault()
          if (typeof p.onPress === 'function') fire(p.onPress)
          else if (typeof p.href === 'string') fire(() => shell.openExternal(p.href as string))
        }
      }
    }),
  Code: (p) => (p.block ? v('pre', { class: 'o-code block' }, [v('code', {}, kids(p.children))]) : v('code', { class: 'o-code' }, kids(p.children))),
  Callout: (p) => {
    const tone = txt(p.tone) || 'neutral'
    const glyph = icon(p.icon ?? (tone === 'danger' ? 'error' : tone === 'warning' ? 'warning' : tone === 'success' ? 'check' : 'info'))
    return v('div', { class: cls('o-callout', `tone-${tone}`), role: tone === 'danger' ? 'alert' : 'note' }, [
      ...(p.title ? [v('div', { class: 'o-callout-title' }, [...(glyph ? [glyph] : []), txt(p.title)])] : []),
      v('div', { class: 'o-callout-body' }, kids(p.children))
    ])
  },
  Skeleton: (p) => {
    const lines = typeof p.lines === 'number' && p.lines > 0 ? Math.min(20, Math.floor(p.lines)) : 1
    return v(
      'div',
      { class: cls('o-skeleton', `shape-${txt(p.shape) || 'text'}`), role: 'status', 'aria-label': txt(p.label) || 'Loading' },
      Array.from({ length: lines }, () => v('div', { class: 'o-skeleton-line' }))
    )
  },
  RelativeTime: (p) => {
    const at = typeof p.at === 'number' ? p.at : Date.now()
    const format = p.format === 'short' || p.format === 'duration' ? p.format : 'long'
    return v('time', { class: cls('o-time', p.muted ? 'muted' : null, p.tone ? `tone-${p.tone}` : null), datetime: new Date(at).toISOString(), title: new Date(at).toLocaleString() }, [
      relativeTime(at, format)
    ])
  },
  KeyValue: (p) => {
    const items = Array.isArray(p.items) ? (p.items as { label: string; value: unknown; tone?: string; code?: boolean }[]) : []
    return v(
      'dl',
      { class: 'o-kv', 'aria-label': typeof p.label === 'string' ? p.label : null },
      items.map((item) =>
        v('div', { class: 'o-kv-row' }, [
          v('dt', {}, [txt(item.label)]),
          v('dd', { class: cls(item.tone ? `tone-${item.tone}` : null) }, [item.code ? v('code', { class: 'o-code' }, [txt(item.value)]) : txt(item.value)])
        ])
      )
    )
  },
  Collapsible: (p) => {
    const controlled = typeof p.open === 'boolean'
    return v(
      'details',
      { class: 'o-collapsible' },
      [
        v('summary', {}, [
          v('span', { class: 'o-collapsible-title' }, [txt(p.title)]),
          ...(p.description ? [v('span', { class: 'o-text size-xs muted' }, [txt(p.description)])] : [])
        ]),
        v('div', { class: 'o-collapsible-body' }, kids(p.children))
      ],
      {
        props: controlled ? { open: p.open } : {},
        init: controlled ? {} : { open: p.defaultOpen === true },
        on: {
          toggle: (e) => {
            const open = (e.currentTarget as HTMLDetailsElement).open
            // Orca setting `open` from the prop fires `toggle` too; only a change the person made
            // is reported.
            if (!controlled || open !== p.open) fire(p.onChange, open)
          }
        }
      }
    )
  },
  Tabs: (p) => {
    const tabs = flatten(p.children).filter((n): n is OElement => isElement(n) && n.type === 'Tab')
    const label = txt(p.label)
    const enabled = tabs.filter((t) => t.props.disabled !== true)
    const wanted = typeof p.value === 'string' ? p.value : (pickedTabs.get(label) ?? (typeof p.defaultValue === 'string' ? p.defaultValue : undefined))
    const current = tabs.find((t) => t.props.value === wanted) ?? enabled[0] ?? tabs[0]
    const pick = (value: string) => {
      if (typeof p.value !== 'string') {
        pickedTabs.set(label, value)
        schedule()
      }
      fire(p.onChange, value)
    }
    return v('div', { class: 'o-tabs' }, [
      v(
        'div',
        { class: 'o-tablist', role: 'tablist', 'aria-label': label },
        tabs.map((t) => {
          const value = txt(t.props.value)
          const selected = t === current
          const node = v(
            'button',
            { type: 'button', role: 'tab', class: cls('o-tab', selected ? 'selected' : null), 'aria-selected': selected ? 'true' : 'false' },
            [...(icon(t.props.icon) ? [icon(t.props.icon) as VNode] : []), txt(t.props.label)],
            { props: { disabled: t.props.disabled === true }, on: { click: () => pick(value) } }
          )
          node.key = `tab:${value}`
          return node
        })
      ),
      ...(current ? [keyed(v('div', { class: 'o-tabpanel', role: 'tabpanel' }, kids(current.props.children)), `panel:${txt(current.props.value)}`)] : [])
    ])
  },
  Tab: (p) => kids(p.children),
  Input: (p) =>
    field(p, [
      v(
        'input',
        {
          class: cls('o-input', p.invalid ? 'invalid' : null),
          type: p.type === 'search' || p.type === 'password' ? p.type : 'text',
          placeholder: typeof p.placeholder === 'string' ? p.placeholder : null,
          maxlength: typeof p.maxLength === 'number' ? String(p.maxLength) : null,
          'aria-label': txt(p.label),
          'aria-invalid': p.invalid ? 'true' : null
        },
        [],
        {
          props: { disabled: p.disabled === true, ...(typeof p.value === 'string' ? { value: p.value } : {}) },
          init: typeof p.value === 'string' ? {} : { value: txt(p.defaultValue) },
          on: {
            input: (e) => fire(p.onChange, (e.currentTarget as HTMLInputElement).value),
            keydown: (e) => {
              const k = e as KeyboardEvent
              if (k.key === 'Enter' && !k.isComposing) fire(p.onSubmit, (e.currentTarget as HTMLInputElement).value)
            }
          }
        }
      )
    ]),
  Textarea: (p) =>
    field(p, [
      v(
        'textarea',
        {
          class: cls('o-input', 'o-textarea', p.invalid ? 'invalid' : null),
          rows: String(typeof p.rows === 'number' ? Math.min(20, Math.max(2, Math.floor(p.rows))) : 3),
          placeholder: typeof p.placeholder === 'string' ? p.placeholder : null,
          maxlength: typeof p.maxLength === 'number' ? String(p.maxLength) : null,
          'aria-label': txt(p.label),
          'aria-invalid': p.invalid ? 'true' : null
        },
        [],
        {
          props: { disabled: p.disabled === true, ...(typeof p.value === 'string' ? { value: p.value } : {}) },
          init: typeof p.value === 'string' ? {} : { value: txt(p.defaultValue) },
          on: {
            input: (e) => fire(p.onChange, (e.currentTarget as HTMLTextAreaElement).value),
            keydown: (e) => {
              const k = e as KeyboardEvent
              if (k.key === 'Enter' && (k.metaKey || k.ctrlKey)) fire(p.onSubmit, (e.currentTarget as HTMLTextAreaElement).value)
            }
          }
        }
      )
    ]),
  Select: (p) => {
    const options = Array.isArray(p.options) ? (p.options as { value: string; label: string; disabled?: boolean }[]) : []
    const value = typeof p.value === 'string' ? p.value : undefined
    return field(p, [
      v(
        'select',
        { class: 'o-select', 'aria-label': txt(p.label) },
        [
          ...(typeof p.placeholder === 'string' && (value === undefined || !options.some((o) => o.value === value))
            ? [v('option', { value: '', disabled: '' }, [p.placeholder])]
            : []),
          ...options.map((o) => v('option', { value: o.value, ...(o.disabled ? { disabled: '' } : {}) }, [o.label]))
        ],
        {
          props: { disabled: p.disabled === true, ...(value !== undefined ? { value } : {}) },
          init: value === undefined ? { value: txt(p.defaultValue) } : {},
          on: { change: (e) => fire(p.onChange, (e.currentTarget as HTMLSelectElement).value) }
        }
      )
    ])
  },
  Checkbox: (p) =>
    v('label', { class: cls('o-check', p.disabled ? 'disabled' : null) }, [
      v('input', { type: 'checkbox' }, [], {
        props: { disabled: p.disabled === true, ...(typeof p.checked === 'boolean' ? { checked: p.checked } : {}) },
        init: typeof p.checked === 'boolean' ? {} : { checked: p.defaultChecked === true },
        on: { change: (e) => fire(p.onChange, (e.currentTarget as HTMLInputElement).checked) }
      }),
      v('span', { class: 'o-check-text' }, [
        v('span', {}, [txt(p.label)]),
        ...(p.description ? [v('span', { class: 'o-text size-xs muted' }, [txt(p.description)])] : [])
      ])
    ]),
  Switch: (p) =>
    v('label', { class: cls('o-check', 'switch', p.disabled ? 'disabled' : null) }, [
      v('input', { type: 'checkbox', role: 'switch' }, [], {
        props: { disabled: p.disabled === true, ...(typeof p.checked === 'boolean' ? { checked: p.checked } : {}) },
        init: typeof p.checked === 'boolean' ? {} : { checked: p.defaultChecked === true },
        on: { change: (e) => fire(p.onChange, (e.currentTarget as HTMLInputElement).checked) }
      }),
      v('span', {}, [txt(p.label)])
    ]),
  Field: (p) =>
    v('div', { class: 'o-field' }, [
      v('span', { class: 'o-label' }, [txt(p.label), ...(p.required ? [' *'] : [])]),
      ...(p.description ? [v('span', { class: 'o-text size-xs muted' }, [txt(p.description)])] : []),
      ...kids(p.children),
      ...(p.error ? [v('span', { class: 'o-text size-xs tone-danger' }, [txt(p.error)])] : [])
    ]),
  Toolbar: (p) => v('div', { class: cls('o-row', `gap-${txt(p.gap) || 'xs'}`, 'align-center', 'wrap'), role: 'toolbar', 'aria-label': txt(p.label) }, kids(p.children)),
  Grid: (p) =>
    v(
      'div',
      {
        class: cls('o-box', 'grid', `gap-${txt(p.gap) || 'sm'}`),
        style: p.minItemWidth
          ? `grid-template-columns:repeat(auto-fill,minmax(var(--o-min-${txt(p.minItemWidth)}),1fr))`
          : `grid-template-columns:repeat(${Number(p.columns) || 2},minmax(0,1fr))`
      },
      kids(p.children)
    ),
  List: (p) => v('div', { class: 'o-list', role: 'list', 'aria-label': typeof p.label === 'string' ? p.label : null }, kids(p.children)),
  ListItem: (p) =>
    v(
      typeof p.onPress === 'function' ? 'button' : 'div',
      { class: cls('o-listitem', p.current ? 'current' : null), role: 'listitem', type: typeof p.onPress === 'function' ? 'button' : null },
      [
        ...(icon(p.icon) ? [icon(p.icon) as VNode] : []),
        v('span', { class: 'o-stack gap-none' }, [
          ...(p.title ? [v('span', { class: 'o-text size-sm weight-medium' }, [txt(p.title)])] : []),
          ...(p.description ? [v('span', { class: 'o-text size-xs muted' }, [txt(p.description)])] : []),
          ...kids(p.children)
        ])
      ],
      { props: typeof p.onPress === 'function' ? { disabled: p.disabled === true } : {}, on: typeof p.onPress === 'function' ? { click: () => fire(p.onPress) } : {} }
    )
}

function keyed(node: VNode, key: string): VNode {
  node.key = key
  return node
}

/** A labelled control, with the label kept for screen readers when `labelHidden`. */
function field(p: Props, control: VChild[]): VNode {
  return v('label', { class: 'o-field' }, [v('span', { class: cls('o-label', p.labelHidden ? 'visually-hidden' : null) }, [txt(p.label)]), ...control])
}

function flatten(node: ONode, out: ONode[] = []): ONode[] {
  if (Array.isArray(node)) for (const n of node) flatten(n, out)
  else if (isElement(node) && node.type === Fragment) flatten(node.props.children, out)
  else out.push(node)
  return out
}

function plainText(node: ONode): string | null {
  const parts: string[] = []
  const walk = (n: ONode) => {
    if (typeof n === 'string' || typeof n === 'number') parts.push(String(n))
    else if (Array.isArray(n)) n.forEach(walk)
    else if (isElement(n)) walk(n.props.children)
  }
  walk(node)
  return parts.length > 0 ? parts.join('') : null
}

/** Draws `children` (components, function components, text) as `VChild`s. */
export function kids(children: ONode): VChild[] {
  const out: VChild[] = []
  for (const n of flatten(children)) {
    if (n === null || n === undefined || typeof n === 'boolean') continue
    if (typeof n === 'string' || typeof n === 'number') {
      const s = String(n)
      const last = out[out.length - 1]
      // Adjacent text is one text node, as the DOM would make it.
      if (typeof last === 'string') out[out.length - 1] = last + s
      else out.push(s)
      continue
    }
    if (!isElement(n)) continue
    const drawn = renderElement(n)
    const list = Array.isArray(drawn) ? drawn : [drawn]
    if (n.key !== null && list.length === 1 && typeof list[0] !== 'string') list[0].key = `${list[0].key ?? ''}${String(n.key)}`
    out.push(...list)
  }
  return out
}

function renderElement(n: OElement): VChild[] | VNode {
  if (n.type === RAW) {
    const p = n.props as { tag: string; ns?: string; attrs?: DomAttrs; children?: ONode; extra?: DomExtra }
    return v(p.tag, p.attrs ?? {}, kids(p.children), p.extra ?? {}, p.ns)
  }
  if (typeof n.type === 'function') return kids((n.type as (p: Props) => ONode)(n.props))
  if (typeof n.type === 'string') {
    const draw = RENDERERS[n.type]
    if (draw) return draw(n.props)
    return v('div', { class: 'o-callout tone-warning' }, [`${n.type} is not drawn in the board editor.`])
  }
  return []
}

/** The editor's tree as `VNode`s: what `patch` puts in the DOM, and what the tests read. */
export function render(view: () => unknown): VChild[] {
  return kids(jsx(view, {}))
}

/** The text a person would read in `nodes`, for tests. */
export function textOf(nodes: VChild[]): string {
  return nodes.map((n) => (typeof n === 'string' ? n : textOf(n.children))).join(' ').replace(/\s+/g, ' ').trim()
}

// ---------------------------------------------------------------------------------------------
// The DOM: patch the tree in place, so a re-draw keeps focus, the caret and scroll positions.

type Live = globalThis.Element & {
  __key?: string | null
  __ns?: string | null
  __attrs?: Record<string, string>
  __props?: Record<string, unknown>
  __on?: Record<string, (event: Event) => void>
  __bound?: Set<string>
}

function sameKind(node: ChildNode, want: VChild): boolean {
  if (typeof want === 'string') return node.nodeType === 3
  return (
    node.nodeType === 1 &&
    (node as globalThis.Element).tagName.toLowerCase() === want.tag.toLowerCase() &&
    ((node as Live).__ns ?? null) === (want.ns ?? null) &&
    ((node as Live).__key ?? null) === want.key
  )
}

function create(want: VChild, doc: Document): ChildNode {
  if (typeof want === 'string') return doc.createTextNode(want)
  const node = (want.ns ? doc.createElementNS(want.ns, want.tag) : doc.createElement(want.tag)) as unknown as Live
  node.__key = want.key
  node.__ns = want.ns ?? null
  for (const [k, val] of Object.entries(want.init)) (node as unknown as Record<string, unknown>)[k] = val
  updateNode(node, want)
  return node as unknown as ChildNode
}

function updateNode(node: Live, want: VNode): void {
  const before = node.__attrs ?? {}
  for (const k of Object.keys(before)) if (!(k in want.attrs)) node.removeAttribute(k)
  for (const [k, val] of Object.entries(want.attrs)) if (before[k] !== val) node.setAttribute(k, val)
  node.__attrs = want.attrs
  node.__on = want.on
  node.__bound ??= new Set()
  for (const type of Object.keys(want.on)) {
    if (node.__bound.has(type)) continue
    node.__bound.add(type)
    node.addEventListener(type, (event) => node.__on?.[type]?.(event))
  }
  patchChildren(node, want.children)
  // A controlled value replaces what the field holds only when it changed: an echo of what was
  // just typed leaves the caret where it is.
  const last = node.__props ?? {}
  const el = node as unknown as Record<string, unknown>
  // A select has no caret, and new options can move its value: it always shows the prop.
  const echo = node.tagName === 'INPUT' || node.tagName === 'TEXTAREA'
  for (const [k, val] of Object.entries(want.props)) {
    if (k === 'value' && echo ? !Object.is(last[k], val) && el[k] !== val : el[k] !== val) el[k] = val
  }
  node.__props = want.props
}

/** Brings `parent`'s children in line with `want`, reusing nodes of the same kind and key. */
export function patchChildren(parent: globalThis.Element, want: VChild[]): void {
  const doc = parent.ownerDocument
  const keyed = new Map<string, ChildNode>()
  const loose: ChildNode[] = []
  for (const n of Array.from(parent.childNodes)) {
    const k = (n as unknown as Live).__key
    if (typeof k === 'string') keyed.set(k, n)
    else loose.push(n)
  }
  let next = 0
  want.forEach((child, i) => {
    let node: ChildNode | undefined
    if (typeof child !== 'string' && child.key !== null) {
      node = keyed.get(child.key)
      if (node && !sameKind(node, child)) node = undefined
      if (node) keyed.delete(child.key)
    } else {
      const candidate = loose[next]
      next += 1
      if (candidate && sameKind(candidate, child)) node = candidate
    }
    if (node) {
      if (typeof child === 'string') {
        if ((node as CharacterData).data !== child) (node as CharacterData).data = child
      } else updateNode(node as unknown as Live, child)
    } else node = create(child, doc)
    const at = parent.childNodes[i]
    if (at !== node) parent.insertBefore(node, at ?? null)
  })
  while (parent.childNodes.length > want.length) parent.lastChild?.remove()
}

// ---------------------------------------------------------------------------------------------
// Mounting

let mounted: { root: globalThis.Element; view: () => unknown } | null = null
let scheduled = false

function schedule(): void {
  if (scheduled || !mounted) return
  scheduled = true
  queueMicrotask(draw)
}

function draw(): void {
  scheduled = false
  if (!mounted) return
  let tree: VChild[]
  try {
    tree = render(mounted.view)
  } catch (e) {
    console.error(e)
    tree = [v('div', { class: 'o-callout tone-danger', role: 'alert' }, [v('div', { class: 'o-callout-title' }, ['The board editor failed to draw']), v('pre', { class: 'o-code block' }, [String((e as Error)?.stack ?? e)])])]
  }
  patchChildren(mounted.root, tree)
}

export type EditorContext = {
  subscriptions: { dispose(): void }[]
  signal: AbortSignal
  visible: { readonly __orcaAtom: boolean }
  panel: { id: string }
}

/** Optional in Orca; here `boot` mounts instead. */
export function mount(view: () => unknown): void {
  if (mounted) mounted.view = view
}

/**
 * Draws `view` into `root` and keeps it drawn: loads the storage atoms, runs `setup` with a
 * panel-like context (disposed when the frame goes away), follows the theme and visibility, and
 * re-draws on every atom write and every 30 s (for relative times).
 */
/** `view` is a component; typed loosely, as JSX compiled against Orca's own typings hands it in. */
export async function boot({ root, view, setup }: { root: globalThis.Element; view: () => unknown; setup?: (ctx: EditorContext) => void | (() => void) }): Promise<void> {
  const f = frame()
  const visible = atom(document.visibilityState !== 'hidden')
  const controller = new AbortController()
  const ctx: EditorContext = { subscriptions: [], signal: controller.signal, visible, panel: { id: 'board-editor' } }
  await loadStorage(storageAtoms.keys())
  ctx.subscriptions.push(
    f.storage.onDidChange(({ key }) => void loadStorage([key])),
    f.on('theme', (t) => set(theme, t.colorScheme))
  )
  set(theme, document.documentElement.classList.contains('light') ? 'light' : 'dark')
  const onVisibility = () => set(visible, document.visibilityState !== 'hidden')
  document.addEventListener('visibilitychange', onVisibility)
  const ticker = setInterval(schedule, 30_000)
  mounted = { root, view }
  let teardown: void | (() => void)
  try {
    teardown = setup?.(ctx)
  } finally {
    schedule()
  }
  window.addEventListener(
    'pagehide',
    () => {
      controller.abort()
      clearInterval(ticker)
      document.removeEventListener('visibilitychange', onVisibility)
      for (const s of ctx.subscriptions.splice(0)) {
        try {
          s.dispose()
        } catch {
          // Already gone with the frame.
        }
      }
      if (typeof teardown === 'function') teardown()
      mounted = null
    },
    { once: true }
  )
}
