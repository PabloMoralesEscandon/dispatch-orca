// Tiers for the graph view (issue #20): a task with no dependencies is tier 1, any other task is
// 1 + the highest tier among its dependencies. Done tasks count like any other, since they still
// place their dependents. Pure, no imports from `orca`, so it is tested on its own (src/tiers.test.ts).
//
// Dispatch refuses dependency cycles, but the board guards anyway: tasks on a cycle get no tier and
// are reported in `cycles`, and a dependency on one of them is ignored when placing its dependents.
// A dependency on an id that is not on the board is ignored too, and reported in `unknown`.
import type { TaskView } from './protocol.ts'

export type TierInput = Pick<TaskView, 'id' | 'dependsOn'>

export type Tiers = {
  /** Tier (1 or more) of every task not on a cycle. */
  tier: Map<string, number>
  /** Tasks on a dependency cycle, one list per cycle, each in board order; cycles in board order of their first task. */
  cycles: string[][]
  /** Dependencies naming no task on the board, in board order. */
  unknown: { id: string; dep: string }[]
}

export function computeTiers(tasks: readonly TierInput[]): Tiers {
  // Board order; a repeated id keeps its first entry.
  const order = new Map<string, number>()
  const deps: string[][] = []
  const unknown: Tiers['unknown'] = []
  for (const t of tasks) if (!order.has(t.id)) order.set(t.id, order.size)
  const ids = [...order.keys()]
  const byId = new Map<string, TierInput>()
  for (const t of tasks) if (!byId.has(t.id)) byId.set(t.id, t)
  for (const id of ids) {
    const seen = new Set<string>()
    const known: string[] = []
    for (const dep of byId.get(id)!.dependsOn) {
      if (seen.has(dep)) continue
      seen.add(dep)
      if (order.has(dep)) known.push(dep)
      else unknown.push({ id, dep })
    }
    deps.push(known)
  }

  // Strongly connected components (Tarjan, iterative so a long chain cannot overflow the stack).
  // Edges run from a task to its dependencies, so a component is emitted only after every
  // component it depends on: tiers can be filled in emission order.
  const n = ids.length
  const index = new Array<number>(n).fill(-1)
  const low = new Array<number>(n).fill(0)
  const onStack = new Array<boolean>(n).fill(false)
  const stack: number[] = []
  const components: number[][] = []
  const depIdx = deps.map((d) => d.map((dep) => order.get(dep)!))
  let next = 0
  for (let root = 0; root < n; root++) {
    if (index[root] !== -1) continue
    const frames: { v: number; i: number }[] = [{ v: root, i: 0 }]
    index[root] = low[root] = next++
    stack.push(root)
    onStack[root] = true
    while (frames.length > 0) {
      const frame = frames[frames.length - 1]
      const { v } = frame
      if (frame.i < depIdx[v].length) {
        const w = depIdx[v][frame.i++]
        if (index[w] === -1) {
          index[w] = low[w] = next++
          stack.push(w)
          onStack[w] = true
          frames.push({ v: w, i: 0 })
        } else if (onStack[w]) {
          low[v] = Math.min(low[v], index[w])
        }
        continue
      }
      frames.pop()
      if (frames.length > 0) {
        const parent = frames[frames.length - 1].v
        low[parent] = Math.min(low[parent], low[v])
      }
      if (low[v] === index[v]) {
        const component: number[] = []
        let w: number
        do {
          w = stack.pop()!
          onStack[w] = false
          component.push(w)
        } while (w !== v)
        components.push(component)
      }
    }
  }

  const tier = new Map<string, number>()
  const cycles: number[][] = []
  for (const component of components) {
    const v = component[0]
    if (component.length > 1 || depIdx[v].includes(v)) {
      cycles.push(component.sort((a, b) => a - b))
      continue
    }
    let t = 1
    for (const w of depIdx[v]) {
      const wt = tier.get(ids[w])
      if (wt !== undefined && wt + 1 > t) t = wt + 1
    }
    tier.set(ids[v], t)
  }
  cycles.sort((a, b) => a[0] - b[0])
  return { tier, cycles: cycles.map((c) => c.map((i) => ids[i])), unknown }
}
