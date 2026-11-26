// What the panel's actions share: the one action running now and what to do with the board an
// answer brings. Its own module so the inspector (src/inspector.tsx) and "Run with agent"
// (src/run-panel.tsx) both use it without importing each other.
import { atom, read } from 'orca'
import type { BoardData } from './protocol.ts'

/** The `<dir>\n<scope>` of the action running now; one at a time. */
export const acting = atom<string | null>('acting', null)

/** What the panel does with an action's answer or screen close; set by the panel's setup. */
export type ActionHooks = { applied: (board: BoardData | null) => void; screenClosed?: (dir: string) => void }
let hooks: ActionHooks = { applied: () => {} }

export function setActionHooks(next: ActionHooks): void {
  hooks = next
}

/** Hands an answer's board (null: none came) to the panel. */
export function applied(board: BoardData | null): void {
  hooks.applied(board)
}

/** Tells the panel a screen closed back to the board view. */
export function screenClosed(dir: string): void {
  hooks.screenClosed?.(dir)
}

export function isActing(): boolean {
  return read(acting) !== null
}

export const scopeKey = (dir: string, scope: string) => `${dir}\n${scope}`
