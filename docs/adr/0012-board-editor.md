# 0012. The board in the main area: a `.dispatch` board file and a custom editor drawn by a DOM stand-in for `orca`

- **Status:** Accepted
- **Date:** 2026-11-27
- **Decides:** the editor part of issue #19 (MV-02); MV-01 split the board out of the sidebar for it

## Context

The right sidebar is too narrow for a full board. Orca plugins cannot add a main-area tab of their
own, but they can contribute a **custom editor** (`contributes.customEditors`), which opens a file
in the editor tab. Checked against Orca 1.4.256:

- A custom editor's `entry` is an HTML file, or a `.ts`/`.tsx` module Orca loads in a generated
  page. Either way it runs in a plain web frame with `window.orca` (`orca/frame`): the document
  (`orca.document.session`), the worker bridge, storage, settings, events and, in the desktop's
  isolated frame, `shell.openExternal`. It is **not** a components panel: Orca draws `<Stack>`,
  `<Button>` and the rest only for `ui: "components"` panels, whose tree goes to Orca's renderer.
  The manifest has no `ui` field for editors.
- Orca transpiles `.ts`/`.tsx` in frames with Sucrase (`jsxImportSource: "orca"`), so JSX compiles
  to imports of `orca/jsx-runtime`. Imports may be `orca`, `orca/…` or relative files; Orca leaves
  `orca` specifiers alone for the page to resolve. The frame's CSP allows inline scripts, so an
  HTML entry can carry an import map.
- An editor never learns its file's path, only the file's content.
- Orca opens `.json` itself, so an editor on `dispatch.json` would only be offered in the view
  toggle. A suffix of its own opens straight in the editor (`priority: "default"`).
- `orca plugin check` renders components panels but only statically checks editors: it confirms
  that every file the editor loads exists and imports cleanly.

## Decision

- **The board file.** A file with the `.dispatch` extension (for example `board.dispatch`) holds
  one JSON object naming the board's workflow directory: `{"board": "~/orca/dispatch-board"}`
  (`src/launcher.ts`). The directory is absolute or starts with `~`, because the editor cannot
  resolve a path relative to a file whose path it does not know. Other keys are kept when the
  editor rewrites the file. The board itself stays in dispatch.json.
- **`board.open { dir }`** in the worker reads the board in `dir` as `board.current` reads a bound
  one (`list all` and `status`, and the watch of ADR 0006), and finds the Orca repo whose path is
  the one dispatch.json records. It never runs `dispatch init` and never writes Boards. The answer
  is the sidebar's `BoardView`; `source` says how Boards relates to the directory: `setting` (a
  line binds this repo to it), `detected` (it is the repo's parent, Dispatch's layout) or `file`
  (no line binds this repo here; the board still opens, with a note that the sidebar shows another
  board or none). A relative path, a missing directory, a directory with no dispatch.json and a
  board whose repo Orca does not list are `error` views naming the directory.
- **The editor reuses the sidebar's modules unchanged.** `src/editor/index.html` maps `orca` and
  `orca/jsx-runtime` to `src/editor/runtime.ts`, a stand-in that gives those modules what they
  import from Orca: atoms (`plugin` persistence in the frame's localStorage, `storage` atoms from
  the plugin's storage), the worker bridge, storage, settings, shell and events from
  `window.orca`, and the component catalog drawn as DOM with Orca's theme tokens
  (`src/editor/editor.css`). So `src/board-view.tsx`, `src/inspector.tsx`, the Workspaces tab,
  Run with agent and Setup are the same code in both places; the editor adds only its board source
  (`board.open` with the file's directory) and the board-file states (`src/editor/main.tsx`).
  Each write to an atom re-draws the editor on the next microtask; the DOM is patched in place, so
  focus, the caret and open sections survive a re-draw.
- **What the editor writes.** Every board change is a Dispatch command run by the worker
  (ADR 0003, ADR 0008), exactly as in the sidebar. The only file the editor writes is the board
  file, and only its `board` key, when the person names another directory (offered when the file
  names none, or names one that cannot be opened). It never writes dispatch.json.
- **`"frame": "isolated"`.** The inspector opens issues with `shell.openExternal`, which only the
  desktop app's isolated frame has.

## Consequences

- One board, two surfaces: an action in either shows in the other, because both read the same
  board and the worker's watch tells every panel and editor when dispatch.json changes.
- The stand-in draws only what the shared modules use as Orca does (layout, text, buttons, forms,
  tabs, collapsibles, callouts, key-value lists, relative times). The rest of the catalog
  (`Table`, `Tree`, `Markdown`, `CodeView`, `Image`, `RadioGroup`, `Slider`) draws a placeholder,
  so a shared module that starts using one must add it to `src/editor/runtime.ts` first. Its look
  approximates Orca's components; it is not pixel-identical.
- `orca plugin check` cannot render the editor, so it is covered by tests instead: the board-file
  format (`src/launcher.test.ts`), its document sync over `mockEditorHost`
  (`src/editor/launcher-doc.test.ts`), the stand-in's atoms and components
  (`src/editor/runtime.test.ts`) and `board.open` for a bound board, an unbound repo, the
  detected layout, a missing directory, no board and an unknown repo (`src/worker-open.test.ts`).
  `orca plugin check` still loads every file the editor imports.
- Persisted UI state (filters, open inspector, collapsed groups) is the editor's own, kept apart
  from the sidebar's.
- Creating a board file and opening it from the panel and the palette is MV-03.
