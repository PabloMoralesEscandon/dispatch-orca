// The board file (ADR 0012): a small JSON file with the `.dispatch` extension that opens a
// Dispatch board in the main area. It only names the board's directory; the board itself stays in
// dispatch.json, read and changed through the worker. Example (`board.dispatch`):
//
//     {
//       "board": "~/orca/dispatch-board"
//     }
//
// `board` is the workflow directory that holds dispatch.json: absolute, or starting with `~`
// (the editor never learns where the board file itself is, so a relative path could not be
// resolved). Other keys are kept as they are when the editor changes the directory.

/** The extension Orca opens in the board editor (`contributes.customEditors`). */
export const LAUNCHER_EXTENSION = '.dispatch'
/** Board file name Open board writes into the focused workspace's root (MV-03, MV-07). */
export const LAUNCHER_FILENAME = `board${LAUNCHER_EXTENSION}`
/** Manifest custom editor id (`contributes.customEditors`) and palette command id (`contributes.commands`). */
export const BOARD_EDITOR_ID = 'board'
export const OPEN_BOARD_COMMAND_ID = 'open-board'
/** The longest board file the editor reads; a board file is one short line of JSON. */
export const LAUNCHER_MAX_BYTES = 16 * 1024

export type Launcher =
  | { ok: true; dir: string; rest: Record<string, unknown> }
  | { ok: false; reason: 'empty' | 'not_json' | 'not_object' | 'no_board' | 'not_absolute' | 'too_large'; message: string; rest: Record<string, unknown> }

/** An absolute path (POSIX, or a Windows drive or UNC path) or one starting with `~`. */
export function isBoardPath(dir: string): boolean {
  return dir === '~' || dir.startsWith('~/') || dir.startsWith('/') || /^[A-Za-z]:[\\/]/.test(dir) || dir.startsWith('\\\\')
}

/** Reads a board file. Never throws: a file that names no usable directory says why. */
export function parseLauncher(text: string): Launcher {
  const fail = (reason: Exclude<Launcher, { ok: true }>['reason'], message: string, rest: Record<string, unknown> = {}): Launcher => ({
    ok: false,
    reason,
    message,
    rest
  })
  if (text.length > LAUNCHER_MAX_BYTES) return fail('too_large', `A board file holds one short JSON object; this one is over ${LAUNCHER_MAX_BYTES} bytes.`)
  if (text.trim() === '') return fail('empty', 'This board file is empty. Name the board directory below.')
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    return fail('not_json', 'This board file is not JSON. It should look like {"board": "~/path/to/board"}.')
  }
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc))
    return fail('not_object', 'This board file should hold one JSON object, like {"board": "~/path/to/board"}.')
  const { board, ...rest } = doc as Record<string, unknown>
  if (typeof board !== 'string' || board.trim() === '')
    return fail('no_board', 'This board file names no board directory: its "board" key is missing or empty.', rest)
  const dir = board.trim()
  if (!isBoardPath(dir)) return fail('not_absolute', `"${dir}" is a relative path. Name the board directory as an absolute path, or one starting with ~.`, rest)
  return { ok: true, dir, rest }
}

/**
 * The board file naming `dir`, keeping the other keys of the file it replaces (`rest`). `board`
 * comes first, so a file the editor wrote reads as what it is.
 */
export function formatLauncher(dir: string, rest: Record<string, unknown> = {}): string {
  const { board: _replaced, ...others } = rest
  return `${JSON.stringify({ board: dir.trim(), ...others }, null, 2)}\n`
}

/** Short callout title when Open board fails in the sidebar panel. */
export function openBoardErrorTitle(code: string): string {
  switch (code) {
    case 'missing_dir':
      return 'Board directory not found'
    case 'no_board':
      return 'No board in this directory'
    case 'invalid_dir':
      return 'Invalid board directory'
    case 'no_workspace':
      return 'No workspace to open the board in'
    case 'not_local':
      return 'Not a local workspace'
    case 'launcher_failed':
      return `Could not create ${LAUNCHER_FILENAME}`
    case 'orca_not_found':
      return 'The orca CLI was not found'
    case 'plugin_not_found':
      return 'Could not find the Dispatch plugin'
    default:
      return 'Could not open the board'
  }
}
