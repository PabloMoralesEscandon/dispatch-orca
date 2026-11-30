// Tier graph view for the main-area board editor (issue #20, MV-05): draws tier columns left to
// right in crossing-reducing order, SVG dependency lines from dependency to dependent, list-parity
// state colours, review flag and assigned actor on nodes, cycle and unknown-dependency warnings,
// and hover/focus highlighting of dependencies and dependents. A click (or Enter/Space) selects a
// task (MV-09): its transitive dependencies and dependents stay highlighted until another task is
// selected, the background is clicked or Escape is pressed; a click on the selected task opens it.
//
// Imports from `./runtime.ts` (which is `orca` inside src/editor/index.html's import map) so the
// component renders and patches identically in the editor frame and in Node tests.
import { buildGraphLayout, computeHighlight, type GraphBoard, type GraphColumn, type GraphEdge, type GraphHighlight, type GraphLayout, type GraphNode } from '../graph-layout.ts'
import type { BoardData, GroupView, TaskView } from '../protocol.ts'
import { atom, Callout, dom, EmptyState, h, read, set, Stack, svg, Text, type OElement, type ONode } from './runtime.ts'

export type TierGraphProps = {
  /** The board to draw: directory, groups and tasks. */
  board: Pick<BoardData, 'dir' | 'groups' | 'tasks'>
  /**
   * Tasks matching the active filters/search. When provided, tasks outside this set are dimmed
   * rather than removed so tier columns and layout stay stable (MV-06), unless `hideUnmatched` is set.
   */
  matchedIds?: ReadonlySet<string>
  /**
   * Leave tasks outside `matchedIds` out of the layout instead of dimming them (MV-08). The graph is
   * laid out again without them and their dependency lines go too; tiers still come from the whole
   * board. Ignored without `matchedIds`.
   */
  hideUnmatched?: boolean
  /**
   * Selected task id (MV-09): highlighted with its transitive dependencies and dependents, ahead of
   * hover and focus, the rest muted. Ignored while the task is not on the layout.
   */
  selectedId?: string | null
  /** Controlled hovered task id (optional; omit to use the component's own pointer hover state). */
  hoveredId?: string | null
  /**
   * Called to change the selection: with a task id when a task other than the selected one is
   * clicked (or gets Enter/Space), with null when the background is clicked or Escape is pressed.
   */
  onSelectTask?: (id: string | null) => void
  /**
   * Called when the selected task is clicked again (or gets Enter/Space): opens the task inspector.
   * Without `onSelectTask`, every click opens the task.
   */
  onOpenTask?: (id: string) => void
  /** Fills the selected task's action bar (the slot under the summary while a task is selected). */
  renderSelectionActions?: (task: TaskView) => ONode
  /** Called when pointer hover changes. */
  onHoverTask?: (id: string | null) => void
}

type Target = { dir: string; id: string }

const hoveredTask = atom<Target | null>(null)
const focusedTask = atom<Target | null>(null)

/** Clears hover and focus state (for test isolation or when leaving the graph view). */
export function resetGraphInteraction(): void {
  set(hoveredTask, null)
  set(focusedTask, null)
}

type CachedLayouts = { groups: readonly GroupView[]; full?: GraphLayout; hidden?: { key: string; layout: GraphLayout } }

/**
 * Memoize layouts by tasks/groups references so hover redraws do not recompute coordinates: the
 * full layout, and the last layout with tasks left out, keyed by the placed ids (the matched set is
 * a new Set on every board render, so its contents are the key, not its identity).
 */
const layoutCache = new WeakMap<readonly TaskView[], CachedLayouts>()

function layoutFor(board: GraphBoard, visibleIds?: ReadonlySet<string>): GraphLayout {
  let cached = layoutCache.get(board.tasks)
  if (!cached || cached.groups !== board.groups) {
    cached = { groups: board.groups }
    layoutCache.set(board.tasks, cached)
  }
  if (!visibleIds) return (cached.full ??= buildGraphLayout(board))
  const key = board.tasks.map((t) => (visibleIds.has(t.id) ? '1' : '0')).join('')
  if (cached.hidden?.key !== key) cached.hidden = { key, layout: buildGraphLayout(board, { visibleIds }) }
  return cached.hidden.layout
}

const cls = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ')
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const stateSlug = (state: string) => state.toLowerCase().replace(/[^a-z0-9_-]/g, '-') || 'unknown'

const UNKNOWN_LIST_LIMIT = 8

function GraphWarnings(layout: GraphLayout): ONode[] {
  const out: ONode[] = []
  if (layout.cycles.length > 0) {
    const title = layout.cycles.length === 1 ? 'Dependency cycle detected' : `${layout.cycles.length} dependency cycles detected`
    out.push(
      h(
        Callout,
        { key: 'warn-cycles', tone: 'warning', title },
        h(Stack, { gap: 'xs' }, [
          ...layout.cycles.map((cycle, i) =>
            h(
              Text,
              { key: `cycle:${i}`, size: 'sm' },
              cycle.length === 1 ? `Task ${cycle[0]} depends on itself.` : `Cycle involving ${cycle.join(', ')}.`
            )
          ),
          h(Text, { size: 'xs', muted: true }, 'Tasks on a cycle have no tier and are shown in the separate Cycle lane.')
        ])
      )
    )
  }
  if (layout.unknown.length > 0) {
    const shown = layout.unknown.slice(0, UNKNOWN_LIST_LIMIT)
    const rest = layout.unknown.length - shown.length
    const title =
      layout.unknown.length === 1 ? 'Ignored unknown dependency' : `Ignored ${layout.unknown.length} unknown dependencies`
    out.push(
      h(
        Callout,
        { key: 'warn-unknown', tone: 'warning', title },
        h(Stack, { gap: 'xs' }, [
          ...shown.map((u) => h(Text, { key: `unk:${u.id}:${u.dep}`, size: 'sm' }, `${u.id} depends on unknown task ${u.dep}.`)),
          ...(rest > 0 ? [h(Text, { size: 'xs', muted: true }, `…and ${rest} more.`)] : [])
        ])
      )
    )
  }
  return out
}

function edgeDefs(): OElement {
  const marker = (id: string, kind: string) =>
    svg(
      'marker',
      {
        id,
        viewBox: '0 0 8 8',
        refX: '7',
        refY: '4',
        markerWidth: '6',
        markerHeight: '6',
        orient: 'auto-start-reverse',
        markerUnits: 'strokeWidth'
      },
      svg('path', { d: 'M 0 1 L 7 4 L 0 7 z', class: `tg-arrow tg-arrow-${kind}` }),
      { key: id }
    )
  return svg(
    'defs',
    {},
    [
      marker('tg-arrow-default', 'default'),
      marker('tg-arrow-dependency', 'dependency'),
      marker('tg-arrow-dependent', 'dependent'),
      marker('tg-arrow-cycle', 'cycle'),
      marker('tg-arrow-muted', 'muted')
    ],
    { key: 'defs' }
  )
}

function drawEdge(edge: GraphEdge, highlight: GraphHighlight | null, matchedIds?: ReadonlySet<string>): { el: OElement; top: boolean } {
  const isDep = highlight?.dependencyEdges.has(edge.key) ?? false
  const isDependent = highlight?.dependentEdges.has(edge.key) ?? false
  const isHighlighted = isDep || isDependent
  const isMuted = highlight !== null && !isHighlighted
  const isFilteredOut = !isHighlighted && matchedIds !== undefined && (!matchedIds.has(edge.from) || !matchedIds.has(edge.to))

  const markerId = isHighlighted
    ? edge.kind === 'cycle'
      ? 'tg-arrow-cycle'
      : isDep
        ? 'tg-arrow-dependency'
        : 'tg-arrow-dependent'
    : isMuted || isFilteredOut
      ? 'tg-arrow-muted'
      : edge.kind === 'cycle'
        ? 'tg-arrow-cycle'
        : 'tg-arrow-default'

  const el = svg(
    'path',
    {
      d: edge.path,
      class: cls(
        'tg-edge',
        edge.kind === 'cycle' ? 'is-cycle' : null,
        isHighlighted ? 'is-highlighted' : null,
        isDep ? 'is-dependency' : null,
        isDependent ? 'is-dependent' : null,
        isMuted ? 'is-muted' : null,
        isFilteredOut ? 'is-filtered-out' : null
      ),
      'marker-end': `url(#${markerId})`,
      'data-from': edge.from,
      'data-to': edge.to
    },
    null,
    { key: edge.key }
  )
  return { el, top: isHighlighted }
}

function drawColumn(col: GraphColumn, height: number): OElement {
  return dom(
    'div',
    {
      class: cls('tg-column', col.kind === 'cycle' ? 'is-cycle' : null),
      style: `left:${col.x}px;width:${col.width}px;height:${height}px`,
      'data-col': String(col.col),
      'data-tier': col.tier === null ? 'cycle' : String(col.tier)
    },
    dom('div', { class: 'tg-column-header' }, [
      dom('span', { class: 'tg-column-title' }, col.label),
      dom('span', { class: cls('o-badge', col.kind === 'cycle' ? 'tone-warning' : 'tone-neutral', 'tg-column-count') }, String(col.nodes.length))
    ]),
    { key: col.tier === null ? 'col:cycle' : `col:${col.tier}` }
  )
}

function nodeLabel(node: GraphNode): string {
  const parts = [`${node.task.id}: ${node.task.title || '(no title)'}`, node.task.state]
  if (node.task.assignedTo) parts.push(`@${node.task.assignedTo}`)
  if (node.task.requiresReview) parts.push('requires review')
  if (node.tier === null) parts.push('cycle')
  else parts.push(`tier ${node.tier}`)
  return parts.join(', ')
}

function drawNode(
  dir: string,
  node: GraphNode,
  highlight: GraphHighlight | null,
  opts: {
    selectedId?: string | null
    matchedIds?: ReadonlySet<string>
    controlledHover: boolean
    pointerHover: string | null
    activate: (id: string) => void
    onHoverTask?: (id: string | null) => void
  }
): OElement {
  const isActive = highlight?.activeId === node.id
  const isDep = highlight?.dependencies.has(node.id) ?? false
  const isDependent = highlight?.dependents.has(node.id) ?? false
  const isRelated = isDep || isDependent
  const isMuted = highlight !== null && !isActive && !isRelated
  const isFilteredOut = opts.matchedIds !== undefined && !opts.matchedIds.has(node.id)
  const isSelected = opts.selectedId === node.id

  const titleText = node.task.title || '(no title)'
  const label = nodeLabel(node)

  const meta: ONode[] = []
  if (node.task.requiresReview) meta.push(dom('span', { class: 'tg-node-review' }, 'requires review'))
  if (node.task.assignedTo) meta.push(dom('span', { class: 'tg-node-actor' }, `@${node.task.assignedTo}`))

  return dom(
    'button',
    {
      type: 'button',
      class: cls(
        'tg-node',
        `tone-${node.tone}`,
        `state-${stateSlug(node.task.state)}`,
        node.tier === null ? 'is-cycle' : null,
        isActive ? 'is-active' : null,
        isDep ? 'is-dependency' : null,
        isDependent ? 'is-dependent' : null,
        isRelated ? 'is-related' : null,
        isMuted ? 'is-muted' : null,
        isSelected ? 'is-selected' : null,
        isFilteredOut ? 'is-filtered-out' : null
      ),
      style: `left:${node.x}px;top:${node.y}px;width:${node.width}px;height:${node.height}px`,
      'data-task-id': node.id,
      'data-tier': node.tier === null ? 'cycle' : String(node.tier),
      'data-state': node.task.state,
      'data-tone': node.tone,
      'aria-label': label,
      'aria-pressed': opts.selectedId !== undefined ? (isSelected ? 'true' : 'false') : null,
      title: label
    },
    [
      dom('div', { class: 'tg-node-head' }, [
        dom('code', { class: 'o-code tg-node-id' }, node.task.id),
        dom('span', { class: cls('o-badge', `tone-${node.tone}`, 'tg-node-state') }, node.task.state)
      ]),
      dom('div', { class: 'tg-node-title' }, titleText),
      ...(meta.length > 0 ? [dom('div', { class: 'tg-node-meta' }, meta)] : [])
    ],
    {
      key: node.id,
      on: {
        mouseenter: () => {
          if (!opts.controlledHover) set(hoveredTask, { dir, id: node.id })
          opts.onHoverTask?.(node.id)
        },
        mouseleave: () => {
          if (!opts.controlledHover) {
            const cur = read(hoveredTask)
            if (cur && cur.dir === dir && cur.id === node.id) {
              set(hoveredTask, null)
              opts.onHoverTask?.(null)
            }
          } else if (opts.pointerHover === node.id) {
            opts.onHoverTask?.(null)
          }
        },
        focus: () => {
          set(focusedTask, { dir, id: node.id })
        },
        blur: () => {
          const cur = read(focusedTask)
          if (cur && cur.dir === dir && cur.id === node.id) set(focusedTask, null)
        },
        click: () => {
          opts.activate(node.id)
        },
        // Enter and Space act here rather than through the button's own click, so one key press is
        // one activation; Space's click would come on keyup, which is cancelled for the same reason.
        keydown: (e: Event) => {
          const key = (e as KeyboardEvent).key
          if (key !== 'Enter' && key !== ' ') return
          e.preventDefault()
          // A held key repeats: it must not run on from selecting into opening.
          if (!(e as KeyboardEvent).repeat) opts.activate(node.id)
        },
        keyup: (e: Event) => {
          if ((e as KeyboardEvent).key === ' ') e.preventDefault()
        }
      }
    }
  )
}

function summaryText(
  layout: GraphLayout,
  highlight: GraphHighlight | null,
  matchedIds?: ReadonlySet<string>,
  hiding = false,
  selected = false
): string {
  if (highlight) {
    return `${highlight.activeId}${selected ? ' selected' : ''} · ${plural(highlight.dependencies.size, 'dependency', 'dependencies')} · ${plural(highlight.dependents.size, 'dependent')}`
  }
  const parts = [
    ...(layout.tierCount > 0 ? [plural(layout.tierCount, 'tier')] : []),
    ...(layout.hasCycles ? ['cycle lane'] : []),
    plural(layout.nodes.length, 'task'),
    plural(layout.edges.length, 'dependency', 'dependencies')
  ]
  if (hiding) {
    if (layout.hiddenCount > 0) parts.push(`${layout.hiddenCount} hidden`)
  } else if (matchedIds !== undefined) {
    let matched = 0
    for (const node of layout.nodes) if (matchedIds.has(node.id)) matched++
    if (matched < layout.nodes.length) parts.push(`${matched} matching`)
  }
  return parts.join(' · ')
}

/** Draws the board's tasks in tier columns with SVG dependency lines and hover highlighting. */
export function TierGraph(props: TierGraphProps): OElement {
  const { board, selectedId, hoveredId, onSelectTask, onOpenTask, onHoverTask } = props
  const hiding = props.hideUnmatched === true && props.matchedIds !== undefined
  // Hidden tasks are not drawn, so nothing left on the graph needs dimming.
  const matchedIds = hiding ? undefined : props.matchedIds
  if (board.tasks.length === 0) {
    return dom(
      'div',
      { class: 'tg-root' },
      h(EmptyState, {
        icon: 'blocks',
        title: 'No tasks yet',
        description:
          board.groups.length === 0
            ? 'Add a group, then tasks in it, here or with the dispatch CLI. The graph updates by itself.'
            : 'Add a task here or with dispatch task add. The graph updates by itself.'
      }),
      { key: 'tier-graph' }
    )
  }

  const layout = layoutFor(board, hiding ? props.matchedIds : undefined)
  const controlledHover = hoveredId !== undefined
  const pointerHover = controlledHover ? hoveredId : (() => {
    const cur = read(hoveredTask)
    return cur && cur.dir === board.dir ? cur.id : null
  })()
  const focusHover = (() => {
    const cur = read(focusedTask)
    return cur && cur.dir === board.dir ? cur.id : null
  })()
  // A hovered or focused task can be hidden by a filter without its node seeing mouseleave or blur;
  // only ids on this layout count, so a hidden one neither shadows the selection nor comes back lit.
  const onLayout = (id: string | null | undefined) => (id && layout.nodeById.has(id) ? id : null)
  // A selection stays lit while the pointer or focus moves over other tasks (MV-09).
  const selected = onLayout(selectedId)
  const highlight = selected
    ? computeHighlight(layout, selected, { transitive: true })
    : computeHighlight(layout, onLayout(pointerHover) ?? onLayout(focusHover))

  const activate = (id: string) => {
    if (onSelectTask && id !== selectedId) onSelectTask(id)
    else onOpenTask?.(id)
  }
  const clearSelection = () => {
    if (selectedId != null) onSelectTask?.(null)
  }

  // Partition edges so highlighted lines always paint on top of normal/muted lines in SVG.
  const backEdges: OElement[] = []
  const topEdges: OElement[] = []
  for (const edge of layout.edges) {
    const drawn = drawEdge(edge, highlight, matchedIds)
    if (drawn.top) topEdges.push(drawn.el)
    else backEdges.push(drawn.el)
  }

  const warnings = GraphWarnings(layout)

  return dom(
    'div',
    { class: 'tg-root' },
    [
      ...warnings,
      dom('div', { class: 'tg-bar' }, [
        dom('span', { class: 'tg-summary' }, summaryText(layout, highlight, props.matchedIds, hiding, selected !== null)),
        dom(
          'span',
          { class: 'tg-hint' },
          selected
            ? 'Showing everything it depends on and everything that depends on it'
            : highlight
              ? 'Highlighting dependencies and dependents'
              : onSelectTask
                ? 'Hover to highlight dependencies · Click a task to select it'
                : onOpenTask
                  ? 'Hover to highlight dependencies · Click a task to inspect'
                  : 'Hover a task to highlight dependencies'
        )
      ]),
      ...(selected ? [SelectionBar(layout.nodeById.get(selected)!.task, onOpenTask !== undefined, props.renderSelectionActions)] : []),
      ...(hiding && layout.nodes.length === 0
        ? [dom('p', { class: 'tg-empty' }, 'Every task is hidden by the filters. Clear them, or turn off Hide filtered-out tasks.', { key: 'tg-empty' })]
        : []),
      dom(
        'div',
        {
          class: 'tg-viewport',
          role: 'region',
          'aria-label': 'Task dependency graph by tiers'
        },
        dom(
          'div',
          {
            class: cls('tg-canvas', highlight ? 'has-highlight' : null),
            style: `width:${layout.width}px;height:${layout.height}px`
          },
          [
            dom(
              'div',
              { class: 'tg-columns' },
              layout.columns.map((col) => drawColumn(col, layout.height))
            ),
            svg(
              'svg',
              {
                class: 'tg-edges',
                width: String(layout.width),
                height: String(layout.height),
                viewBox: `0 0 ${layout.width} ${layout.height}`,
                'aria-hidden': 'true'
              },
              [edgeDefs(), svg('g', { class: 'tg-edge-group' }, [...backEdges, ...topEdges], { key: 'edges' })],
              { key: 'svg-edges' }
            ),
            dom(
              'div',
              { class: 'tg-nodes' },
              layout.nodes.map((node) =>
                drawNode(board.dir, node, highlight, { selectedId: selectedId === undefined ? undefined : selected, matchedIds, controlledHover, pointerHover, activate, onHoverTask })
              )
            )
          ],
          {
            on: {
              mouseleave: () => {
                if (!controlledHover) {
                  const cur = read(hoveredTask)
                  if (cur && cur.dir === board.dir) {
                    set(hoveredTask, null)
                    onHoverTask?.(null)
                  }
                } else if (pointerHover !== null) {
                  onHoverTask?.(null)
                }
              }
            }
          }
        ),
        {
          key: 'tg-viewport',
          on: {
            click: (e: Event) => {
              if (!onTask(e.target)) clearSelection()
            }
          }
        }
      )
    ],
    {
      key: 'tier-graph',
      on: {
        keydown: (e: Event) => {
          if ((e as KeyboardEvent).key !== 'Escape' || selectedId == null || !onSelectTask) return
          // Escape inside the bar's own controls (the agent picker, MV-10) is theirs, not a clear.
          if (inActions(e.target)) return
          e.preventDefault()
          clearSelection()
        }
      }
    }
  )
}

/** Whether a key event came from inside the selection bar's actions (MV-10). */
function inActions(target: EventTarget | null): boolean {
  const el = target as { closest?: (selector: string) => unknown } | null
  return typeof el?.closest === 'function' && el.closest('.tg-selection-actions') !== null
}

/** Whether a click landed on a task node (or inside one) rather than on the graph's background. */
function onTask(target: EventTarget | null): boolean {
  const el = target as { closest?: (selector: string) => unknown } | null
  return typeof el?.closest === 'function' && el.closest('.tg-node') !== null
}

/**
 * The selected task's bar (MV-09): which task is selected, how to open or clear it, and the slot
 * its actions go in (`renderSelectionActions`).
 */
function SelectionBar(task: TaskView, canOpen: boolean, renderActions?: (task: TaskView) => ONode): OElement {
  const how = canOpen ? 'Click it again to open it · Esc or a click on the background clears' : 'Esc or a click on the background clears'
  return dom(
    'div',
    { class: 'tg-selection', role: 'status', 'aria-label': `Selected task ${task.id}` },
    [
      dom('div', { class: 'tg-selection-task' }, [
        dom('code', { class: 'o-code tg-node-id' }, task.id),
        dom('span', { class: 'tg-selection-title' }, task.title || '(no title)'),
        dom('span', { class: 'tg-selection-hint' }, how)
      ]),
      dom('div', { class: 'tg-selection-actions', 'data-slot': 'task-actions' }, renderActions?.(task) ?? null)
    ],
    { key: 'tg-selection' }
  )
}
