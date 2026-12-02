// Output recorded on 2026-12-02 for AG-15 (issue #76) with Orca 1.4.278, for the review callback's
// address rules (src/review-callback.ts). Tests use these; Orca never loads this file. The
// worktree claude-AG-15 of this repo is renamed to claude-DE-01 under /work/workspaces/repo.
// - `terminal_list`: `orca terminal list --worktree current --json` in that worktree: one agent
//   terminal, whose `handle` (`term_<uuid>`) is what a callback's `to` holds today.
// - The `send_*` runs are `orca orchestration send --to <to> --subject "fixture probe" --type
//   status --json` to recipients that do not exist, so no message was delivered:
//   `send_stale_handle` a well-formed handle with no pane, `send_free_text` the text "not a handle"
//   (Orca takes any --to and only fails when nothing has that name, which is why the plugin checks
//   the address itself), and `send_missing_run` / `send_missing_dispatch` / `send_missing_bot` the
//   run:, dispatch: and bot: forms a callback may hold later. Orca prints the JSON error on stdout
//   and its own one-line error on stderr, and exits 1.
import type { RecordedRun } from './fixtures-actions.ts'

export const REVIEW_TERMINAL_HANDLE = 'term_a85a89a3-88d0-46bb-9f86-9343e67df4b1'

const WORKTREE_ID = '2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01'

export const REVIEW_ORCA: Record<string, RecordedRun> = {
  terminal_list: {
    argv: ['terminal', 'list', '--worktree', 'current', '--json'],
    code: 0,
    stdout: JSON.stringify({
      id: '6b85e487-e4f3-44b5-a6cb-8680de5eb392',
      ok: true,
      result: {
        terminals: [
          {
            handle: REVIEW_TERMINAL_HANDLE,
            ptyId: `${WORKTREE_ID}@@984e831e`,
            incarnationId: '4885f56e-0819-4dd6-a2e3-792695c3d374',
            orphaned: false,
            worktreeId: WORKTREE_ID,
            worktreePath: '/work/workspaces/repo/claude-DE-01',
            branch: 'refs/heads/me/claude-DE-01',
            tabId: '45d95d90-26cf-4e3e-98d7-888bfd7bb438',
            leafId: '8edd22b2-0232-4f94-a4a5-f774798b0e2f',
            title: 'Review callback storage for AG-15',
            connected: true,
            writable: true,
            lastOutputAt: 1796240190307,
            preview: "y-skip-permissions'\nOsmosing…",
            executionHostId: 'local',
            agentIdentity: 'claude'
          }
        ],
        hostScope: { hostIds: ['local'], omittedHostIds: [] },
        topologyRevisions: { [WORKTREE_ID]: 273 },
        totalCount: 1,
        truncated: false
      },
      _meta: { runtimeId: '4a92ea1c-6f6e-49fb-b3cf-ed83b17cc766' }
    }, null, 2),
    stderr: ''
  },
  send_stale_handle: sendError(
    'term_00000000-0000-0000-0000-000000000000',
    'terminal_not_found',
    'Terminal term_00000000-0000-0000-0000-000000000000 has no live pane or durable Run/Dispatch mailbox.',
    '0fb8ecf7-d928-44f4-bd5e-621de2a3216f'
  ),
  send_free_text: sendError(
    'not a handle',
    'terminal_not_found',
    'Terminal not a handle has no live pane or durable Run/Dispatch mailbox.',
    '69351e51-acf1-4ea4-a2e0-ab7c3804dd7c'
  ),
  send_missing_run: sendError('run:run_fixture_missing', 'run_not_found', 'Run run_fixture_missing was not found.', 'e1ed4cb6-a93a-4511-bc31-026820c26e1e'),
  send_missing_dispatch: sendError(
    'dispatch:dsp_fixture_missing',
    'dispatch_not_found',
    'Dispatch dsp_fixture_missing was not found.',
    '07ba9d68-520d-4ab7-8c02-e62e21dd2dd0'
  ),
  send_missing_bot: sendError(
    'bot:fixture-missing-bot',
    'runtime_error',
    'There is no bot named fixture-missing-bot on this computer (its bots: bot:Manager), so pick one of those or do the work yourself. One on a paired computer needs --on <computer> before --to.',
    '00085760-c8da-4547-b498-c0c9613b45ea'
  )
}

/** One recorded `orchestration send` refusal: the JSON on stdout, Orca's line on stderr, exit 1. */
function sendError(to: string, code: string, text: string, requestId: string): RecordedRun {
  const argv = ['orchestration', 'send', '--to', to, '--subject', 'fixture probe', '--type', 'status', '--json']
  const message = `${text} Orchestration mutation request ID: ${requestId}.`
  return {
    argv,
    code: 1,
    stdout: JSON.stringify({ ok: false, error: { code, message, data: { orchestrationRequestId: requestId, originalCommand: ['orca', ...argv] } } }),
    stderr: `error: ${code}: ${message}\n`
  }
}
