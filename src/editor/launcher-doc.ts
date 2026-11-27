// The board file as the editor holds it: the document Orca sends (`orca.document.session`),
// read as a board file (src/launcher.ts), and the one edit the editor makes to it, naming another
// board directory. No other module touches the document.
import type { EditorSession } from 'orca/frame'
import { formatLauncher, parseLauncher, type Launcher } from '../launcher.ts'

export type LauncherDoc = {
  readonly launcher: Launcher
  readonly readOnly: boolean
  /** Writes `dir` as the board directory, keeping the file's other keys, and saves it to Orca. */
  setDir(dir: string): Promise<void>
  /** The file changed outside the editor (an agent, Source view, another window). */
  onChange(handler: (launcher: Launcher) => void): { dispose(): void }
  dispose(): void
}

export async function openLauncher(): Promise<LauncherDoc> {
  const document = (globalThis as { orca?: { document?: { session<T>(o?: object): Promise<EditorSession<T>> } } }).orca?.document
  if (!document) throw new Error('This file runs as the Dispatch board editor, inside Orca.')
  // Last write wins: the editor only ever replaces the directory, so a merge has nothing to keep.
  const session = await document.session<string>({ debounceMs: 0 })
  let launcher = parseLauncher(session.value)
  const handlers = new Set<(launcher: Launcher) => void>()
  const replaced = session.onReplace((text) => {
    launcher = parseLauncher(text)
    for (const h of handlers) h(launcher)
  })
  return {
    get launcher() {
      return launcher
    },
    get readOnly() {
      return session.readOnly
    },
    async setDir(dir) {
      if (session.readOnly) throw Object.assign(new Error('This board file is read-only.'), { code: 'not_permitted' })
      const text = formatLauncher(dir, launcher.rest)
      launcher = parseLauncher(text)
      session.change(text)
      await session.flush()
    },
    onChange(handler) {
      handlers.add(handler)
      return { dispose: () => void handlers.delete(handler) }
    },
    dispose() {
      handlers.clear()
      replaced.dispose()
      session.dispose()
    }
  }
}
