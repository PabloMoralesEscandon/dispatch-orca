# 0006. Refresh the board by watching dispatch.json, with a slow re-arm from the panel

- **Status:** Accepted
- **Date:** 2026-11-16
- **Decides:** the refresh part of issue #4 (DO-04)

## Context

The board panel must show changes soon after they happen. Most changes do not come from the
panel: an agent runs `dispatch start` or `dispatch finish` in its terminal, or a person uses the
CLI or the TUI. Checked against Dispatch (d183c5b and c6a73f0) and Orca 1.4.256:

- **How Dispatch saves.** It writes `dispatch.json.tmp.<pid>` and renames it over `dispatch.json`
  (`dispatch_store_save`). The rename gives the file a new inode each time.
- **Every command takes the board lock, reads included.** Each one creates `dispatch.json.lock`
  with `O_EXCL` and removes it afterwards. A command that finds the lock waits in 10 ms steps, then
  fails with "Dispatch board is locked by another process; retry shortly." `list` and `status`
  never rewrite `dispatch.json`.
- **Orca has no file event** a worker or panel can subscribe to. The worker is plain Node
  (`trusted-worker`), so `node:fs` `watch` is available.
- **Orca reaps idle workers.** `orca plugin logs` shows "worker reaped after idle period". A reaped
  worker loses its in-memory state, watchers included, and starts again on the next panel request.
  Measured with the dev plugin on 2026-11-16: the last request came at 13:36:44, and the worker
  was reaped at 13:44:04, about 7 minutes later, even though it held an open watch. A
  `dispatch ready` after that produced no change at all.
- **The real worker sees the save.** In a live run, `fs.watch` in the dev plugin's worker logged a
  `dispatch ready` about 160 ms after it returned. The `dispatch list` that came right after it,
  which only touched the lock file, produced nothing.

Options considered:

1. **Poll by running `dispatch` every few seconds.** Each run spawns a process and takes the board
   lock, so it competes with the agents it is watching. Their commands would wait, and sometimes
   fail with "retry shortly". Rejected.
2. **Poll `stat(dispatch.json)`** (`fs.watchFile` or a timer). This is cheap and needs no lock, but
   it is late by up to one interval, and the panel could not run it without a worker request per
   tick.
3. **`fs.watch` in the worker**, which hears changes as they happen. On its own it misses changes
   while the worker is reaped, and file events can be dropped or coalesced.

## Decision

Use option 3, and back it with a slow version of option 2 driven by the panel.

**Worker** (`src/watch.ts`, `BoardWatchers`):
- Watches the board's **directory**, not the file, because the rename replaces the file. Events for
  names that do not start with `dispatch.json` (such as `dispatch.log` and `AGENTS.md`) are ignored.
- An event only schedules a check: after 150 ms of quiet, it stats `dispatch.json`. A board counts
  as changed when its stamp `<inode>:<size>:<mtimeMs>` differs from the last one seen. Lock churn
  from read commands, the board's own reads included, therefore never counts as a change, and one
  save that fires several events gives one change.
- Each board read (`readBoard`) takes the stamp *before* `list all` and stores it as the known
  stamp. A save that lands during the read is still reported. The stamp is also sent to the panel
  in `BoardData.stamp`.
- On a change it posts `board.changed { reason: 'disk', dir }` to every panel and logs one line.
- Watches use `persistent: false`, so a watch never keeps the worker or a test run alive. A
  directory that no panel has re-armed for 2 minutes is unwatched. `deactivate()` closes all of them.

**Panel** (`src/panel.tsx`):
- On `board.changed` with `reason: 'disk'` it re-reads only when `dir` is the board it shows, with
  `board.current { context, reuse: true }`. With `reuse`, the worker skips finding the repo again
  (no `orca worktree list`) when it already resolved this same context. A focus change, Refresh and
  `reason: 'settings'` still resolve from scratch.
- If such a re-read finds the board `busy` (someone holds the lock), the board stays on screen and
  is re-read once after 1 s, instead of flashing an error.
- Every 30 s, and only while visible, it calls `board.watch { dir }`. The worker re-arms the watch,
  creating it again if the worker was reaped, and answers the current stamp. If that stamp is not
  the one the panel drew, the panel re-reads. This costs one `stat` and no `dispatch` process, and
  limits how stale a board can get to about 30 s when events are missed.

**Mutations.** Every Dispatch mutation, whoever runs it, rewrites `dispatch.json`, so it reaches
every open panel through the watch. A mutation requested from the panel also answers with the
fresh view, as Create board already does, so the panel that asked does not wait for the event.
DO-05's lifecycle actions follow the same rule. No separate "mutation" event is needed.

## Consequences

- Changes made by agents and by the CLI show up in well under a second while the worker is
  running, without the plugin ever taking the board lock unprompted.
- While a panel is visible, its 30 s `board.watch` keeps the worker busy well inside the ~7 minute
  idle window, so it is not reaped. If it is restarted anyway (a crash, a dev reload), the board can
  be up to 30 s stale: the next `board.watch` starts the worker, re-arms the watch and catches up by
  comparing stamps. A hidden panel does not
  re-arm, so its watch lapses after 2 minutes. When the panel is shown again, the next tick catches up.
- A re-read costs two `dispatch` runs (`list all`, `status`), and, when the cached repo list is
  older than 30 s, one `orca repo list`.
- Only the local host is covered. `fs.watch` on a network or remote file system may deliver no
  events at all. There the 30 s stamp check is the only mechanism, which is still correct, just slower.
- **Revisit** if Dispatch grows a change feed (for example, tailing `dispatch.log`), or if Orca adds
  a file-watch event for plugins. Either would remove the timer.
