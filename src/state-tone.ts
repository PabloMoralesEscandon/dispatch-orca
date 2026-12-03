// The one map from a task's Dispatch state to an Orca tone. The Tasks list (its rows' state badge
// and accent border, src/board-view.tsx), the board's counts, the inspector's state badge
// (src/inspector.tsx) and the tier graph's nodes (src/graph-layout.ts, drawn by
// src/editor/tier-graph.ts) all colour states from here, so a state reads the same in every view.
// Tones are theme colours (Orca's tokens in the sidebar, --orca-* in src/editor/editor.css), so
// light and dark themes both follow.

export type StateTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

/** States not listed here (proposed, paused, any state a newer Dispatch adds) are neutral. */
export const STATE_TONE: Readonly<Partial<Record<string, StateTone>>> = Object.freeze({
  ready: 'accent',
  doing: 'accent',
  blocked: 'warning',
  review: 'warning',
  done: 'success'
})

export function stateTone(state: string): StateTone {
  return Object.hasOwn(STATE_TONE, state) ? (STATE_TONE[state] ?? 'neutral') : 'neutral'
}
