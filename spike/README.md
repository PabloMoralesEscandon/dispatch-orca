# DO-02 spike plugin (branch-only)

Throwaway trusted-worker plugin used to answer issue #2; results are in [`docs/spike-worker.md`](../docs/spike-worker.md).
Not part of the shipped plugin. To re-run: `orca plugin dev load spike --json` (approve the fingerprint Orca prints),
then `orca plugin dev request spike spike.env --json` (other handlers are listed at the top of `src/worker.ts`).
`orca plugin dev unload spike` when done.
