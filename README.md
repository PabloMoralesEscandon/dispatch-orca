# Dispatch Orca

An Orca plugin that brings [Dispatch](https://github.com/PabloMoralesEscandon/Dispatch) task boards
into an Orca sidebar panel. Dispatch stays the backend: the worker runs the `dispatch` CLI with
`--json` in the board's directory and never touches `dispatch.json` itself (see [`docs/adr/`](docs/adr)).

## What it does now (DO-03)

The **Dispatch** panel follows the focused workspace and shows its repo's board: name, repo path,
board directory and task counts from `dispatch status --json`. A repo with no board gets a
**Create board** form that runs `dispatch init <repo path>` in a directory you choose and binds it.
The full board UI is DO-04.

Settings (Orca → Settings → Dispatch Orca):

| Setting | Default | |
|---|---|---|
| Boards | empty | One `<repo> = <workflow directory>` per line. `<repo>` is the Orca repo id or `owner/repo`; the directory holds `dispatch.json`. Create board adds lines. |
| dispatch binary | `dispatch` | Command or path of the Dispatch CLI. |
| orca binary | empty | Path to the `orca` CLI; empty uses the one inside Orca.app, then PATH. |

Without a Boards line, a `dispatch.json` in the repo's parent directory (Dispatch's recommended
`work/repo` layout) is used when it records that repo. How the focused repo is found and why is in
[ADR 0005](docs/adr/0005-board-binding.md).

## Layout

| File | |
|---|---|
| `src/panel.tsx` | The components panel. |
| `src/worker.ts` | `board.current` and `board.create` handlers. |
| `src/protocol.ts` | The panel ↔ worker contract. |
| `src/dispatch.ts` | Runs `dispatch` with `--json` and an explicit cwd; parsed JSON or a typed error. |
| `src/orca-cli.ts` | Runs `orca … --json`; resolves the binary from the app bundle. |
| `src/resolve.ts` | Focused workspace → Orca repo. |
| `src/bindings.ts` | Parses and edits the Boards setting. |
| `src/run.ts` | The child-process runner both use. |
| `src/node.d.ts` | The Node typings the plugin uses, so `tsc` needs no `@types/node`. |

## Develop

```sh
orca plugin test .        # unit tests; worker tests use stub dispatch/orca binaries (src/test-stubs.ts)
orca plugin check .       # renders the panel per scenario in src/panel.check.ts
orca plugin validate .
npx tsc -p .              # after `orca plugin types .`
orca plugin dev watch .   # loads the folder into Orca, streams logs and reloads; Ctrl-C unloads
orca plugin dev request . board.current --data '{"context":{"branch":"main","displayName":"main","terminals":[]}}'
```

Orca transpiles the sources on load, so there is no build step. `spike/` is the DO-02 experiment
plugin (`local.dispatch-orca-spike`), kept for reference.
