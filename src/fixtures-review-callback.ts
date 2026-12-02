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

// Recorded on 2026-12-03 for AG-16 with Orca 1.4.278: the `orchestration send` the brief gives an
// agent with a review callback (src/run-plan.ts, `reviewSendCommand`), run from an agent terminal
// in the worktree claude-AG-16 (renamed claude-DE-01), with the body filled in. To keep it from
// reaching anyone, the recipient was that same terminal, which then read the messages back.
// - `ok_json` / `ok_text`: delivered, with `--json` and as the agent runs it (no `--json`): exit 0,
//   and Orca warns that a terminal mailbox is not durable once the terminal closes.
// - `stale_to`: the recipient terminal is gone: exit 1, `terminal_not_found` (stderr only without
//   --json). This is what the brief tells the agent to report and then wait for the user on.
// - `stale_from`: a `--from` that is no terminal is NOT refused: Orca delivers the message with
//   that sender, so the reply goes nowhere. That is why the brief writes the agent's own handle in.
export const REVIEW_SEND_FROM = 'term_190307aa-b10e-424e-ac72-4c66dee52931'
const SUBJECT = 'AG-16 ready for review'
const BODY = 'fixture probe: summary, branch, commit sha, checks run'
const sendArgs = (to: string, from: string, body: string) => ['orchestration', 'send', '--to', to, '--from', from, '--subject', SUBJECT, '--task-id', 'AG-16', '--body', body]
const NOT_DURABLE = `${REVIEW_SEND_FROM} is a live terminal-only mailbox. Delivery is not durable after that terminal closes; prefer run:<id> or dispatch:<id>.`
const STALE = 'term_00000000-0000-0000-0000-000000000000'
const STALE_REQUEST = '6899f0c2-dc7a-47e5-9e0a-c3cd40ed1acc'
const STALE_MESSAGE = `Terminal ${STALE} has no live pane or durable Run/Dispatch mailbox. Orchestration mutation request ID: ${STALE_REQUEST}.`

export const REVIEW_SEND: Record<'ok_json' | 'ok_text' | 'stale_to' | 'stale_from', RecordedRun> = {
  ok_json: {
    argv: [...sendArgs(REVIEW_SEND_FROM, REVIEW_SEND_FROM, BODY), '--json'],
    code: 0,
    stdout: `${JSON.stringify({ ok: true, result: { messageId: 'msg_38fb0b82252b', warnings: [NOT_DURABLE] } })}\n`,
    stderr: ''
  },
  ok_text: {
    argv: sendArgs(REVIEW_SEND_FROM, REVIEW_SEND_FROM, BODY),
    code: 0,
    stdout: `messageId=msg_fb493e1f71a2 warnings="${NOT_DURABLE}"\n`,
    stderr: ''
  },
  stale_to: {
    argv: [...sendArgs(STALE, REVIEW_SEND_FROM, 'fixture probe'), '--json'],
    code: 1,
    stdout: `${JSON.stringify({
      ok: false,
      error: {
        code: 'terminal_not_found',
        message: STALE_MESSAGE,
        data: { orchestrationRequestId: STALE_REQUEST, originalCommand: ['orca', ...sendArgs(STALE, REVIEW_SEND_FROM, 'fixture probe'), '--json'] }
      }
    })}\n`,
    stderr: `error: terminal_not_found: ${STALE_MESSAGE}\n`
  },
  stale_from: {
    argv: [...sendArgs(REVIEW_SEND_FROM, STALE, 'fixture probe'), '--json'],
    code: 0,
    stdout: `${JSON.stringify({
      ok: true,
      result: {
        messageId: 'msg_60b9220aa1d5',
        warnings: [NOT_DURABLE, `Queued. ${REVIEW_SEND_FROM}'s terminal has typed text that is not sent yet; delivery is held until it is sent or cleared.`]
      }
    })}\n`,
    stderr: ''
  }
}
