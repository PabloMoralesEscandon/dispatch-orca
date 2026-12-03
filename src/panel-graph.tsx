// The sidebar panel's Graph view (BP-07, issue #83; an experiment). The panel is `ui: components`,
// so it cannot run the main-area editor's DOM and SVG renderer (src/editor/tier-graph.ts): this
// draws the same layout (src/graph-layout.ts) with Orca components only. At sidebar width the tiers
// stack top to bottom instead of left to right, inside one scroll area, and since components draw
// no lines, each task names its dependency lines as text ("needs …", "unblocks …").
//
// Kept from the editor's graph: tiers and the Cycle lane, the in-tier order, the list's state
// colours (node border and badge), dimmed or hidden filtered-out tasks, the cycle and unknown
// dependency warnings, and selection (MV-09): a first press on a task's title selects it and marks
// its transitive dependencies and dependents, a second press opens the inspector. The selected task
// carries Open task, Clear selection and the quick actions (src/graph-actions.tsx) in its own box.
// Not possible with components: drawn dependency lines, hover and focus highlighting, a click on
// the background or Escape to clear the selection, and a node that is itself a button.
import { Badge, Box, Button, Callout, Code, Link, Row, Stack, Text, type OrcaNode } from 'orca'
import type { GraphViewProps } from './board-view.tsx'
import { buildGraphLayout, computeHighlight, type GraphBoard, type GraphColumn, type GraphHighlight, type GraphLayout, type GraphNode } from './graph-layout.ts'
import { StateBadge } from './inspector.tsx'
import type { GroupView, TaskView } from './protocol.ts'

/** Nodes drawn at most, like the list's MAX_ROWS, to stay inside Orca's render limits. */
export const MAX_GRAPH_NODES = 200
/** Dependency ids named on a node before "+N more". */
const NAMED_DEPS = 4
const UNKNOWN_LIST_LIMIT = 8

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

type CachedLayouts = { groups: readonly GroupView[]; full?: GraphLayout; hidden?: { key: string; layout: GraphLayout } }

/** Layouts by tasks and groups references, so a selection redraw does not lay the board out again. */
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

/** "A, B, C, D +2 more". */
function nameIds(ids: readonly string[]): string {
  const shown = ids.slice(0, NAMED_DEPS).join(', ')
  return ids.length > NAMED_DEPS ? `${shown} +${ids.length - NAMED_DEPS} more` : shown
}

/** The line above the graph: its size, or the selected task and how many tasks it touches. */
export function graphSummary(layout: GraphLayout, highlight: GraphHighlight | null, matchedIds: ReadonlySet<string> | undefined, hiding: boolean): string {
  if (highlight) {
    return `${highlight.activeId} selected · ${plural(highlight.dependencies.size, 'dependency', 'dependencies')} · ${plural(highlight.dependents.size, 'dependent')}`
  }
  const parts = [
    ...(layout.tierCount > 0 ? [plural(layout.tierCount, 'tier')] : []),
    ...(layout.hasCycles ? ['cycle lane'] : []),
    plural(layout.nodes.length, 'task'),
    plural(layout.edges.length, 'dependency', 'dependencies')
  ]
  if (hiding) {
    if (layout.hiddenCount > 0) parts.push(`${layout.hiddenCount} hidden`)
  } else if (matchedIds) {
    const matched = layout.nodes.filter((n) => matchedIds.has(n.id)).length
    if (matched < layout.nodes.length) parts.push(`${matched} matching`)
  }
  return parts.join(' · ')
}

function Warnings({ layout }: { layout: GraphLayout }) {
  const unknown = layout.unknown.slice(0, UNKNOWN_LIST_LIMIT)
  const rest = layout.unknown.length - unknown.length
  return (
    <>
      {layout.cycles.length > 0 ? (
        <Callout tone="warning" title={layout.cycles.length === 1 ? 'Dependency cycle detected' : `${layout.cycles.length} dependency cycles detected`}>
          <Stack gap="xs">
            {layout.cycles.map((cycle, i) => (
              <Text key={`cycle:${i}`} size="sm">
                {cycle.length === 1 ? `Task ${cycle[0]} depends on itself.` : `Cycle involving ${cycle.join(', ')}.`}
              </Text>
            ))}
            <Text size="xs" muted>
              Tasks on a cycle have no tier and are shown in the separate Cycle lane.
            </Text>
          </Stack>
        </Callout>
      ) : null}
      {layout.unknown.length > 0 ? (
        <Callout tone="warning" title={layout.unknown.length === 1 ? 'Ignored unknown dependency' : `Ignored ${layout.unknown.length} unknown dependencies`}>
          <Stack gap="xs">
            {unknown.map((u) => (
              <Text key={`unk:${u.id}:${u.dep}`} size="sm">{`${u.id} depends on unknown task ${u.dep}.`}</Text>
            ))}
            {rest > 0 ? (
              <Text size="xs" muted>
                {`…and ${rest} more.`}
              </Text>
            ) : null}
          </Stack>
        </Callout>
      ) : null}
    </>
  )
}

type NodeContext = {
  layout: GraphLayout
  highlight: GraphHighlight | null
  /** Set when filtered-out tasks are dimmed (not hidden). */
  matchedIds: ReadonlySet<string> | undefined
  activate: (id: string) => void
  props: GraphViewProps
}

function GraphNodeBox({ node, cx }: { node: GraphNode; cx: NodeContext }) {
  const { highlight, matchedIds, props } = cx
  const task = node.task
  const selected = highlight?.activeId === node.id
  const isDep = highlight?.dependencies.has(node.id) ?? false
  const isDependent = highlight?.dependents.has(node.id) ?? false
  const muted = (highlight !== null && !selected && !isDep && !isDependent) || (matchedIds !== undefined && !matchedIds.has(node.id))
  const needs = cx.layout.dependenciesOf.get(node.id) ?? []
  const unblocks = cx.layout.dependentsOf.get(node.id) ?? []
  const border = selected ? 'accent' : muted || node.tone === 'neutral' ? true : node.tone
  return (
    <Box border={border} radius="sm" paddingX="sm" paddingY="xs" gap="xs" background={selected ? 'accent' : isDep || isDependent ? 'muted' : 'none'}>
      <Row gap="xs" align="center" wrap>
        <Code>{node.id}</Code>
        <StateBadge state={task.state} />
        {isDep ? <Badge tone="accent">dependency</Badge> : null}
        {isDependent ? <Badge tone="accent">dependent</Badge> : null}
      </Row>
      <Link onPress={() => cx.activate(node.id)}>{task.title || '(no title)'}</Link>
      {task.requiresReview || task.assignedTo || needs.length > 0 || unblocks.length > 0 ? (
        <Row gap="xs" align="center" wrap>
          {task.requiresReview ? (
            <Text size="xs" muted>
              requires review
            </Text>
          ) : null}
          {task.assignedTo ? <Text size="xs" muted>{`@${task.assignedTo}`}</Text> : null}
          {needs.length > 0 ? <Text size="xs" muted>{`needs ${nameIds(needs)}`}</Text> : null}
          {unblocks.length > 0 ? <Text size="xs" muted>{`unblocks ${nameIds(unblocks)}`}</Text> : null}
        </Row>
      ) : null}
      {selected ? (
        <Stack gap="xs">
          <Row gap="xs" wrap>
            <Button size="xs" icon="next" tooltip={`Open ${node.id} in the inspector`} onPress={() => props.onOpenTask(node.id)}>
              Open task
            </Button>
            <Button size="xs" variant="ghost" icon="close" onPress={() => props.onSelectTask(null)}>
              Clear selection
            </Button>
          </Row>
          {props.selectionActions(task)}
        </Stack>
      ) : null}
    </Box>
  )
}

function Column({ column, nodes, cx }: { column: GraphColumn; nodes: readonly GraphNode[]; cx: NodeContext }) {
  return (
    <Stack gap="xs">
      <Row gap="xs" align="center">
        <Text size="sm" weight="semibold">
          {column.label}
        </Text>
        <Badge tone={column.kind === 'cycle' ? 'warning' : 'neutral'}>{String(column.nodes.length)}</Badge>
      </Row>
      {nodes.map((n) => (
        <GraphNodeBox key={n.id} node={n} cx={cx} />
      ))}
    </Stack>
  )
}

/** The Tasks tab's Graph view in the sidebar: the tier graph with tiers stacked, from components. */
export function PanelGraph(props: GraphViewProps): OrcaNode {
  const { board, selectedId } = props
  const hiding = props.hideUnmatched
  const matchedIds = hiding ? undefined : props.matchedIds
  const layout = layoutFor(board, hiding ? props.matchedIds : undefined)
  const selected = selectedId && layout.nodeById.has(selectedId) ? selectedId : null
  const highlight = selected ? computeHighlight(layout, selected, { transitive: true }) : null
  const cx: NodeContext = {
    layout,
    highlight,
    matchedIds,
    props,
    activate: (id) => (id === selectedId ? props.onOpenTask(id) : props.onSelectTask(id))
  }
  let budget = MAX_GRAPH_NODES
  const drawn = layout.columns.map((column) => {
    const nodes = column.nodes.slice(0, Math.max(0, budget))
    budget -= nodes.length
    return { column, nodes }
  })
  return (
    <Stack gap="sm">
      <Warnings layout={layout} />
      <Text size="xs" muted>
        {graphSummary(layout, highlight, matchedIds, hiding)}
      </Text>
      {layout.nodes.length > 0 ? (
        <Box scroll="y" maxHeight={640} gap="md" paddingY="xs">
          {drawn.map(({ column, nodes }) =>
            nodes.length > 0 ? <Column key={column.tier === null ? 'cycle' : `tier:${column.tier}`} column={column} nodes={nodes} cx={cx} /> : null
          )}
        </Box>
      ) : null}
      {layout.nodes.length > MAX_GRAPH_NODES ? (
        <Text muted size="xs">
          {`Showing ${MAX_GRAPH_NODES} of ${layout.nodes.length} tasks. ${hiding ? 'Narrow the filters or search' : 'Turn on Hide filtered-out tasks and narrow the filters'} to see the rest.`}
        </Text>
      ) : null}
      <Text muted size="xs">
        Tiers run top to bottom. Press a title to select it with what it needs and unblocks; press it again to open it.
      </Text>
    </Stack>
  )
}
