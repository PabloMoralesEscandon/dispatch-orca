// Layout, crossing-reducing order, SVG edge routing and hover highlighting for the tier graph
// (issue #20, MV-05). Built on src/tiers.ts; pure, with no imports from `orca` or the DOM, so
// every coordinate, ordering rule and SVG path is tested on its own (src/graph-layout.test.ts).
import type { BoardData, GroupView, TaskView } from './protocol.ts'
import { computeTiers } from './tiers.ts'

export type StateTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

/** Matches StateBadge in src/inspector.tsx so graph nodes carry the list's state colours. */
const STATE_TONE: Partial<Record<string, StateTone>> = {
  ready: 'accent',
  doing: 'accent',
  blocked: 'warning',
  review: 'warning',
  done: 'success'
}

export function stateTone(state: string): StateTone {
  return STATE_TONE[state] ?? 'neutral'
}

export const GRAPH_GEOMETRY = {
  nodeWidth: 224,
  nodeHeight: 88,
  colGap: 68,
  rowGap: 20,
  padX: 20,
  padY: 20,
  headerHeight: 36,
  lanePad: 14,
  cycleArcPad: 52
} as const

export type GraphBoard = Pick<BoardData, 'groups' | 'tasks'>

export type GraphNode = {
  readonly id: string
  readonly task: TaskView
  /** 1-based tier number, or null for tasks in the Cycle lane. */
  readonly tier: number | null
  /** Column index (0-based left to right). */
  readonly col: number
  /** Row index inside its column (0-based top to bottom). */
  readonly row: number
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly cx: number
  readonly cy: number
  readonly tone: StateTone
}

export type GraphColumn = {
  readonly kind: 'tier' | 'cycle'
  /** 1-based tier number, or null for the Cycle lane. */
  readonly tier: number | null
  readonly label: string
  readonly col: number
  readonly x: number
  readonly width: number
  readonly nodes: readonly GraphNode[]
}

export type GraphEdge = {
  /** Stable key `<from>-><to>`. */
  readonly key: string
  /** Dependency task id (edge start). */
  readonly from: string
  /** Dependent task id (edge end). */
  readonly to: string
  /** `dependency` for normal tier-to-tier edges; `cycle` when either end is in the Cycle lane. */
  readonly kind: 'dependency' | 'cycle'
  /** SVG path `d` string from dependency to dependent. */
  readonly path: string
}

export type GraphLayout = {
  readonly columns: readonly GraphColumn[]
  readonly nodes: readonly GraphNode[]
  readonly edges: readonly GraphEdge[]
  readonly width: number
  readonly height: number
  readonly tierCount: number
  readonly hasCycles: boolean
  readonly cycles: readonly (readonly string[])[]
  readonly unknown: readonly { readonly id: string; readonly dep: string }[]
  /** Board tasks left out of the layout by `visibleIds` (0 when every task is placed). */
  readonly hiddenCount: number
  readonly nodeById: ReadonlyMap<string, GraphNode>
  /** Known dependencies of each placed task (edges ending at the task). */
  readonly dependenciesOf: ReadonlyMap<string, readonly string[]>
  /** Known dependents of each placed task (edges starting at the task). */
  readonly dependentsOf: ReadonlyMap<string, readonly string[]>
}

export type GraphHighlight = {
  readonly activeId: string
  readonly dependencies: ReadonlySet<string>
  readonly dependents: ReadonlySet<string>
  readonly dependencyEdges: ReadonlySet<string>
  readonly dependentEdges: ReadonlySet<string>
}

const ID_PARTS = /^([^0-9]*)(\d+)$/

/** Deterministic natural comparison for task ids (`DE-2` before `DE-10`, `DE-01` before `DE-02`). */
export function compareTaskIds(a: string, b: string): number {
  const ma = ID_PARTS.exec(a)
  const mb = ID_PARTS.exec(b)
  if (ma && mb) {
    const pa = ma[1].toLowerCase()
    const pb = mb[1].toLowerCase()
    if (pa !== pb) return pa < pb ? -1 : 1
    if (ma[1] !== mb[1]) return ma[1] < mb[1] ? -1 : 1
    const na = Number(ma[2])
    const nb = Number(mb[2])
    if (na !== nb) return na - nb
  }
  const la = a.toLowerCase()
  const lb = b.toLowerCase()
  if (la !== lb) return la < lb ? -1 : 1
  return a === b ? 0 : a < b ? -1 : 1
}

/** Tie-breaker inside a tier: board group order, then task id. */
export function compareTaskOrder(a: Pick<TaskView, 'id' | 'group'>, b: Pick<TaskView, 'id' | 'group'>, groupOrder: ReadonlyMap<string, number>): number {
  const ga = groupOrder.get(a.group)
  const gb = groupOrder.get(b.group)
  if (ga !== undefined && gb !== undefined) {
    if (ga !== gb) return ga - gb
  } else if (ga !== undefined) {
    return -1
  } else if (gb !== undefined) {
    return 1
  } else if (a.group !== b.group) {
    const la = a.group.toLowerCase()
    const lb = b.group.toLowerCase()
    if (la !== lb) return la < lb ? -1 : 1
    return a.group < b.group ? -1 : 1
  }
  return compareTaskIds(a.id, b.id)
}

type PlacedEdge = { from: string; to: string }

/**
 * Counts edge crossings across the tier columns (both adjacent-tier and skip-tier edges whose
 * column spans overlap). Shared endpoints do not count as crossings.
 */
export function countCrossings(columns: readonly (readonly string[])[], edges: readonly PlacedEdge[]): number {
  const colOf = new Map<string, number>()
  const rowOf = new Map<string, number>()
  for (let c = 0; c < columns.length; c++) {
    const col = columns[c]
    for (let r = 0; r < col.length; r++) {
      colOf.set(col[r], c)
      rowOf.set(col[r], r)
    }
  }
  const segs: { u: string; v: string; c1: number; r1: number; c2: number; r2: number }[] = []
  for (const e of edges) {
    const c1 = colOf.get(e.from)
    const c2 = colOf.get(e.to)
    if (c1 === undefined || c2 === undefined || c1 >= c2) continue
    segs.push({ u: e.from, v: e.to, c1, r1: rowOf.get(e.from)!, c2, r2: rowOf.get(e.to)! })
  }
  let crossings = 0
  const eps = 1e-9
  for (let i = 0; i < segs.length; i++) {
    const a = segs[i]
    for (let j = i + 1; j < segs.length; j++) {
      const b = segs[j]
      if (a.u === b.u || a.v === b.v || a.u === b.v || a.v === b.u) continue
      const cL = Math.max(a.c1, b.c1)
      const cR = Math.min(a.c2, b.c2)
      if (cL >= cR) continue
      if (a.c1 === b.c1 && a.c2 === b.c2) {
        if ((a.r1 - b.r1) * (a.r2 - b.r2) < 0) crossings++
        continue
      }
      const yaL = a.r1 + ((a.r2 - a.r1) * (cL - a.c1)) / (a.c2 - a.c1)
      const ybL = b.r1 + ((b.r2 - b.r1) * (cL - b.c1)) / (b.c2 - b.c1)
      const yaR = a.r1 + ((a.r2 - a.r1) * (cR - a.c1)) / (a.c2 - a.c1)
      const ybR = b.r1 + ((b.r2 - b.r1) * (cR - b.c1)) / (b.c2 - b.c1)
      const dL = yaL - ybL
      const dR = yaR - ybR
      if (dL * dR < -eps) crossings++
    }
  }
  return crossings
}

const MAX_EXACT_CROSSING_EDGES = 600

/**
 * Orders tasks inside each tier column to reduce edge crossings: starts from `(group, id)`, sweeps
 * forward by mean dependency position (tie-broken by group and id), and if crossings remain, runs
 * barycenter sweeps and adjacent-pair transpositions that keep only strict reductions.
 */
function orderTierColumns(
  tierIds: string[][],
  byId: ReadonlyMap<string, TaskView>,
  groupOrder: ReadonlyMap<string, number>,
  colOf: ReadonlyMap<string, number>,
  depsById: ReadonlyMap<string, readonly string[]>,
  dependentsById: ReadonlyMap<string, readonly string[]>,
  tierEdges: readonly PlacedEdge[]
): string[][] {
  const tieBreak = (a: string, b: string) => compareTaskOrder(byId.get(a)!, byId.get(b)!, groupOrder)
  const cols = tierIds.map((ids) => [...ids].sort(tieBreak))
  if (cols.length < 2) return cols

  const rowMap = (grid: string[][]): Map<string, number> => {
    const pos = new Map<string, number>()
    for (const col of grid) for (let r = 0; r < col.length; r++) pos.set(col[r], r)
    return pos
  }

  const forwardSweep = (grid: string[][], keepFallbackCurrent: boolean): void => {
    const pos = rowMap(grid)
    for (let c = 1; c < grid.length; c++) {
      const col = grid[c]
      const scores = new Map<string, number>()
      for (let r = 0; r < col.length; r++) {
        const id = col[r]
        const deps = (depsById.get(id) ?? []).filter((d) => {
          const dc = colOf.get(d)
          return dc !== undefined && dc < c
        })
        if (deps.length > 0) {
          let sum = 0
          for (const d of deps) sum += pos.get(d) ?? 0
          scores.set(id, sum / deps.length)
        } else {
          scores.set(id, keepFallbackCurrent ? r : Number.POSITIVE_INFINITY)
        }
      }
      col.sort((a, b) => {
        const d = scores.get(a)! - scores.get(b)!
        return d !== 0 ? d : tieBreak(a, b)
      })
      for (let r = 0; r < col.length; r++) pos.set(col[r], r)
    }
  }

  const backwardSweep = (grid: string[][]): void => {
    const pos = rowMap(grid)
    for (let c = grid.length - 2; c >= 0; c--) {
      const col = grid[c]
      const scores = new Map<string, number>()
      for (let r = 0; r < col.length; r++) {
        const id = col[r]
        const nexts = (dependentsById.get(id) ?? []).filter((d) => {
          const dc = colOf.get(d)
          return dc !== undefined && dc > c
        })
        if (nexts.length > 0) {
          let sum = 0
          for (const d of nexts) sum += pos.get(d) ?? 0
          scores.set(id, sum / nexts.length)
        } else {
          scores.set(id, r)
        }
      }
      col.sort((a, b) => {
        const d = scores.get(a)! - scores.get(b)!
        return d !== 0 ? d : tieBreak(a, b)
      })
      for (let r = 0; r < col.length; r++) pos.set(col[r], r)
    }
  }

  // First forward pass: mean dependency position, tie-broken by (group, id).
  forwardSweep(cols, false)

  if (tierEdges.length > MAX_EXACT_CROSSING_EDGES) {
    backwardSweep(cols)
    forwardSweep(cols, true)
    return cols
  }

  let bestCrossings = countCrossings(cols, tierEdges)
  if (bestCrossings === 0) return cols

  let best = cols.map((col) => [...col])
  const work = cols.map((col) => [...col])

  for (let iter = 0; iter < 4 && bestCrossings > 0; iter++) {
    backwardSweep(work)
    let now = countCrossings(work, tierEdges)
    if (now < bestCrossings) {
      bestCrossings = now
      best = work.map((col) => [...col])
      if (bestCrossings === 0) break
    }
    forwardSweep(work, true)
    now = countCrossings(work, tierEdges)
    if (now < bestCrossings) {
      bestCrossings = now
      best = work.map((col) => [...col])
      if (bestCrossings === 0) break
    }
    // Local adjacent-pair refinement: swap neighbours whenever it strictly reduces crossings.
    let swapped = false
    for (let c = 0; c < work.length && bestCrossings > 0; c++) {
      const col = work[c]
      for (let r = 0; r < col.length - 1; r++) {
        const tmp = col[r]
        col[r] = col[r + 1]
        col[r + 1] = tmp
        const tried = countCrossings(work, tierEdges)
        if (tried < now) {
          now = tried
          swapped = true
          if (tried < bestCrossings) {
            bestCrossings = tried
            best = work.map((cc) => [...cc])
          }
        } else {
          col[r + 1] = col[r]
          col[r] = tmp
        }
      }
    }
    if (!swapped && now >= bestCrossings) break
  }

  return best
}

const fmt = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''))

function buildEdgePath(
  from: GraphNode,
  to: GraphNode,
  columns: readonly GraphColumn[],
  maxRows: number,
  rowTop: number,
  laneUsage: Map<number, number>,
  backwardIndex: { count: number }
): { path: string; maxX: number; maxY: number } {
  const { nodeHeight, rowGap, colGap, lanePad, cycleArcPad } = GRAPH_GEOMETRY
  const rowPitch = nodeHeight + rowGap

  // Self-loop on a cycle task.
  if (from.id === to.id) {
    const x = from.x + from.width
    const yTop = from.cy - 12
    const yBot = from.cy + 12
    const out = x + 32
    return {
      path: `M ${fmt(x)} ${fmt(yTop)} C ${fmt(out)} ${fmt(yTop - 14)}, ${fmt(out)} ${fmt(yBot + 14)}, ${fmt(x + 1)} ${fmt(yBot)}`,
      maxX: out + 8,
      maxY: yBot + 14
    }
  }

  // Same-column edge (between two tasks in the Cycle lane). Offset upward and downward edges
  // differently so a 2-cycle (A <-> B) draws two distinct curves instead of overlapping.
  if (from.col === to.col) {
    const x = from.x + from.width
    const span = Math.abs(to.row - from.row)
    const downward = to.row > from.row
    const baseArc = Math.min(24 + span * 10, cycleArcPad - 12)
    const arc = downward ? baseArc : baseArc + 14
    const y1 = from.cy + (downward ? 6 : -6)
    const y2 = to.cy + (downward ? -6 : 6)
    return {
      path: `M ${fmt(x)} ${fmt(y1)} C ${fmt(x + arc)} ${fmt(y1)}, ${fmt(x + arc)} ${fmt(y2)}, ${fmt(x + 1)} ${fmt(y2)}`,
      maxX: x + arc + 8,
      maxY: Math.max(y1, y2) + 8
    }
  }

  // Backward edge (a tiered task depends on a task in the Cycle lane).
  if (from.col > to.col) {
    const x1 = from.x
    const y1 = from.cy
    const x2 = to.x - 1
    const y2 = to.cy
    const bottomLane = rowTop + Math.max(1, maxRows) * rowPitch - rowGap + 16
    const gutterY = bottomLane + backwardIndex.count * 10
    backwardIndex.count++
    const leaveX = x1 - 20
    const arriveX = Math.max(8, x2 - 14)
    return {
      path:
        `M ${fmt(x1)} ${fmt(y1)} ` +
        `C ${fmt(leaveX)} ${fmt(y1)}, ${fmt(leaveX)} ${fmt(gutterY)}, ${fmt(leaveX - 10)} ${fmt(gutterY)} ` +
        `L ${fmt(arriveX)} ${fmt(gutterY)} ` +
        `C ${fmt(Math.max(4, arriveX - 6))} ${fmt(gutterY)}, ${fmt(arriveX)} ${fmt(y2)}, ${fmt(x2)} ${fmt(y2)}`,
      maxX: x1 + 4,
      maxY: gutterY + 12
    }
  }

  // Normal forward edge: dependency (left) -> dependent (right).
  const x1 = from.x + from.width
  const y1 = from.cy
  const x2 = to.x - 1
  const y2 = to.cy

  // Adjacent tier columns: clean horizontal-tangent cubic Bézier.
  if (to.col === from.col + 1) {
    const c = Math.max(24, (x2 - x1) * 0.5)
    return {
      path: `M ${fmt(x1)} ${fmt(y1)} C ${fmt(x1 + c)} ${fmt(y1)}, ${fmt(x2 - c)} ${fmt(y2)}, ${fmt(x2)} ${fmt(y2)}`,
      maxX: x2 + 4,
      maxY: Math.max(y1, y2) + 4
    }
  }

  // Skip-tier edge: check whether a direct curve would run behind an intermediate card.
  let obstructed = false
  for (let c = from.col + 1; c < to.col && !obstructed; c++) {
    const col = columns[c]
    const tL = (col.x - x1) / (x2 - x1)
    const tR = (col.x + col.width - x1) / (x2 - x1)
    const yL = y1 + (y2 - y1) * tL
    const yR = y1 + (y2 - y1) * tR
    const segMin = Math.min(yL, yR)
    const segMax = Math.max(yL, yR)
    for (const n of col.nodes) {
      if (segMax >= n.y - 4 && segMin <= n.y + n.height + 4) {
        obstructed = true
        break
      }
    }
  }

  if (!obstructed) {
    const c = Math.max(28, Math.min((x2 - x1) * 0.42, 140))
    return {
      path: `M ${fmt(x1)} ${fmt(y1)} C ${fmt(x1 + c)} ${fmt(y1)}, ${fmt(x2 - c)} ${fmt(y2)}, ${fmt(x2)} ${fmt(y2)}`,
      maxX: x2 + 4,
      maxY: Math.max(y1, y2) + 4
    }
  }

  // Route through the nearest clear horizontal channel between rows (or above row 0 / below last row).
  const midY = (y1 + y2) / 2
  let bestLane = 0
  let bestDist = Number.POSITIVE_INFINITY
  let bestY = rowTop - lanePad / 2
  for (let k = 0; k <= maxRows; k++) {
    const candidateY = k === 0 ? rowTop - Math.round(lanePad * 0.6) : k === maxRows ? rowTop + maxRows * rowPitch - rowGap + 10 : rowTop + k * rowPitch - rowGap / 2
    const dist = Math.abs(candidateY - midY)
    if (dist < bestDist) {
      bestDist = dist
      bestLane = k
      bestY = candidateY
    }
  }
  const used = laneUsage.get(bestLane) ?? 0
  laneUsage.set(bestLane, used + 1)
  // Spread parallel skip edges slightly inside the horizontal gap so lines stay distinguishable,
  // while keeping the top channel strictly below the column header and above row 0.
  let laneY: number
  if (bestLane === 0) {
    const minTop = GRAPH_GEOMETRY.padY + GRAPH_GEOMETRY.headerHeight + 3
    const maxTop = rowTop - 3
    const spread = used === 0 ? 0 : (used % 2 === 1 ? 1 : -1) * Math.min(3, Math.ceil(used / 2) * 2)
    laneY = Math.max(minTop, Math.min(maxTop, bestY + spread))
  } else if (bestLane === maxRows) {
    laneY = bestY + Math.min(20, used * 4)
  } else {
    const spread = used === 0 ? 0 : (used % 2 === 1 ? 1 : -1) * Math.min(6, Math.ceil(used / 2) * 3)
    laneY = bestY + spread
  }
  const enterX = x1 + colGap * 0.55
  const exitX = x2 - colGap * 0.55
  return {
    path:
      `M ${fmt(x1)} ${fmt(y1)} ` +
      `C ${fmt(x1 + colGap * 0.35)} ${fmt(y1)}, ${fmt(enterX - colGap * 0.25)} ${fmt(laneY)}, ${fmt(enterX)} ${fmt(laneY)} ` +
      `L ${fmt(exitX)} ${fmt(laneY)} ` +
      `C ${fmt(exitX + colGap * 0.25)} ${fmt(laneY)}, ${fmt(x2 - colGap * 0.35)} ${fmt(y2)}, ${fmt(x2)} ${fmt(y2)}`,
    maxX: x2 + 4,
    maxY: Math.max(y1, y2, laneY + 8)
  }
}

export type GraphLayoutOptions = {
  /**
   * Only these tasks are placed (MV-08: hide filtered-out tasks). Tiers are still computed from the
   * whole board, so a task keeps its tier when its dependencies are left out; tier columns left
   * empty are dropped, and dependency lines touching a left-out task go with it. Omit to place
   * every task.
   */
  readonly visibleIds?: ReadonlySet<string>
}

/**
 * Builds the tier-column graph layout for `board`: tiers from `computeTiers`, crossing-reducing
 * order inside each tier, a separate Cycle lane when needed, node coordinates and SVG dependency lines.
 */
export function buildGraphLayout(board: GraphBoard, options: GraphLayoutOptions = {}): GraphLayout {
  const groupOrder = new Map<string, number>()
  board.groups.forEach((g: GroupView, i: number) => {
    if (!groupOrder.has(g.id)) groupOrder.set(g.id, i)
  })

  // Deduplicate by id in board order, matching computeTiers.
  const uniqueTasks: TaskView[] = []
  const byId = new Map<string, TaskView>()
  for (const t of board.tasks) {
    if (byId.has(t.id)) continue
    byId.set(t.id, t)
    uniqueTasks.push(t)
  }

  // Tiers come from the whole board, before any task is left out.
  const tiers = computeTiers(uniqueTasks)

  const visibleIds = options.visibleIds
  const placed = visibleIds ? uniqueTasks.filter((t) => visibleIds.has(t.id)) : uniqueTasks
  const isPlaced = visibleIds ? (id: string) => visibleIds.has(id) && byId.has(id) : (id: string) => byId.has(id)

  // Deduplicated known dependencies & dependents for every placed task, between placed tasks only.
  const dependenciesOf = new Map<string, string[]>()
  const dependentsOf = new Map<string, string[]>()
  for (const t of placed) {
    dependenciesOf.set(t.id, [])
    dependentsOf.set(t.id, [])
  }
  const allEdges: PlacedEdge[] = []
  for (const t of placed) {
    const seen = new Set<string>()
    for (const dep of t.dependsOn) {
      if (seen.has(dep) || !isPlaced(dep)) continue
      seen.add(dep)
      dependenciesOf.get(t.id)!.push(dep)
      dependentsOf.get(dep)!.push(t.id)
      allEdges.push({ from: dep, to: t.id })
    }
  }

  // Group placed non-cycle tasks into 1-based tier buckets; with every task placed no tier is
  // empty, and when tasks are left out the empty tiers are dropped (the rest keep their numbers).
  let maxTier = 0
  for (const n of tiers.tier.values()) if (n > maxTier) maxTier = n
  const tierBuckets: string[][] = Array.from({ length: maxTier }, () => [])
  for (const [id, n] of tiers.tier) if (isPlaced(id)) tierBuckets[n - 1].push(id)
  const shownTiers: number[] = []
  for (let i = 0; i < tierBuckets.length; i++) if (tierBuckets[i].length > 0) shownTiers.push(i + 1)
  const colOf = new Map<string, number>()
  shownTiers.forEach((tier, col) => {
    for (const id of tierBuckets[tier - 1]) colOf.set(id, col)
  })

  const tierEdges = allEdges.filter((e) => colOf.has(e.from) && colOf.has(e.to))
  const orderedTiers = orderTierColumns(
    shownTiers.map((tier) => tierBuckets[tier - 1]),
    byId,
    groupOrder,
    colOf,
    dependenciesOf,
    dependentsOf,
    tierEdges
  )

  // Separate Cycle lane when any placed task is on a cycle (tasks in cycle order, then board order).
  const cycleIds = tiers.cycles.flat().filter(isPlaced)
  const hasCycles = cycleIds.length > 0

  const { nodeWidth, nodeHeight, colGap, rowGap, padX, padY, headerHeight, lanePad, cycleArcPad } = GRAPH_GEOMETRY
  const rowTop = padY + headerHeight + lanePad
  const colPitch = nodeWidth + colGap
  const rowPitch = nodeHeight + rowGap

  const columns: GraphColumn[] = []
  const nodes: GraphNode[] = []
  const nodeById = new Map<string, GraphNode>()

  const pushColumn = (kind: 'tier' | 'cycle', tier: number | null, label: string, ids: readonly string[]): void => {
    const colIndex = columns.length
    const x = padX + colIndex * colPitch
    const colNodes: GraphNode[] = ids.map((id, row) => {
      const task = byId.get(id)!
      const y = rowTop + row * rowPitch
      const node: GraphNode = {
        id,
        task,
        tier,
        col: colIndex,
        row,
        x,
        y,
        width: nodeWidth,
        height: nodeHeight,
        cx: x + nodeWidth / 2,
        cy: y + nodeHeight / 2,
        tone: stateTone(task.state)
      }
      nodes.push(node)
      nodeById.set(id, node)
      return node
    })
    columns.push({ kind, tier, label, col: colIndex, x, width: nodeWidth, nodes: colNodes })
  }

  for (let i = 0; i < orderedTiers.length; i++) {
    pushColumn('tier', shownTiers[i], `Tier ${shownTiers[i]}`, orderedTiers[i])
  }
  if (hasCycles) {
    pushColumn('cycle', null, 'Cycle', cycleIds)
  }

  const maxRows = columns.reduce((m, c) => Math.max(m, c.nodes.length), 0)
  let width = columns.length === 0 ? 0 : padX * 2 + columns.length * nodeWidth + Math.max(0, columns.length - 1) * colGap
  let height = maxRows === 0 ? 0 : rowTop + maxRows * nodeHeight + Math.max(0, maxRows - 1) * rowGap + padY
  if (hasCycles) width += cycleArcPad

  // Route every known dependency edge in deterministic visual order (left-to-right, top-to-bottom),
  // so edge order and skip-tier lane spreading do not depend on input task order.
  allEdges.sort((a, b) => {
    const fa = nodeById.get(a.from)!
    const fb = nodeById.get(b.from)!
    if (fa.col !== fb.col) return fa.col - fb.col
    if (fa.row !== fb.row) return fa.row - fb.row
    const ta = nodeById.get(a.to)!
    const tb = nodeById.get(b.to)!
    if (ta.col !== tb.col) return ta.col - tb.col
    return ta.row - tb.row
  })
  const laneUsage = new Map<number, number>()
  const backwardIndex = { count: 0 }
  const edges: GraphEdge[] = allEdges.map((e) => {
    const from = nodeById.get(e.from)!
    const to = nodeById.get(e.to)!
    const kind: GraphEdge['kind'] = from.tier === null || to.tier === null ? 'cycle' : 'dependency'
    const routed = buildEdgePath(from, to, columns, maxRows, rowTop, laneUsage, backwardIndex)
    if (routed.maxX + padX > width) width = routed.maxX + padX
    if (routed.maxY + padY > height) height = routed.maxY + padY
    return {
      key: `${e.from}->${e.to}`,
      from: e.from,
      to: e.to,
      kind,
      path: routed.path
    }
  })

  return {
    columns,
    nodes,
    edges,
    width: Math.ceil(width),
    height: Math.ceil(height),
    tierCount: orderedTiers.length,
    hasCycles,
    cycles: tiers.cycles,
    unknown: tiers.unknown,
    hiddenCount: uniqueTasks.length - placed.length,
    nodeById,
    dependenciesOf,
    dependentsOf
  }
}

/**
 * Computes which nodes and edges to highlight when `activeId` is hovered, focused or selected:
 * the task itself, its dependencies (and the edges into them), and its dependents (and the edges
 * out of them). Direct ones only by default; with `transitive` (a selected task, MV-09) every task
 * reachable along dependency lines in either direction, with the lines between them. Returns null
 * when nothing on the layout is active.
 */
export function computeHighlight(
  layout: GraphLayout,
  activeId: string | null | undefined,
  options: { transitive?: boolean } = {}
): GraphHighlight | null {
  if (!activeId || !layout.nodeById.has(activeId)) return null
  const walk = (next: ReadonlyMap<string, readonly string[]>, edgeKey: (from: string, to: string) => string) => {
    const ids = new Set<string>()
    const edges = new Set<string>()
    const queue = [activeId]
    const seen = new Set(queue)
    for (let i = 0; i < queue.length; i++) {
      const at = queue[i]
      for (const other of next.get(at) ?? []) {
        edges.add(edgeKey(at, other))
        // On a cycle the walk comes back to the task itself, which is not its own dependency.
        if (!options.transitive || other !== activeId) ids.add(other)
        if (options.transitive && !seen.has(other)) {
          seen.add(other)
          queue.push(other)
        }
      }
    }
    return { ids, edges }
  }
  const deps = walk(layout.dependenciesOf, (at, dep) => `${dep}->${at}`)
  const dependents = walk(layout.dependentsOf, (at, dependent) => `${at}->${dependent}`)
  return {
    activeId,
    dependencies: deps.ids,
    dependents: dependents.ids,
    dependencyEdges: deps.edges,
    dependentEdges: dependents.edges
  }
}
