// Output recorded on 2026-12-02 for AG-13 (issue #61): Orca 1.4.278 starting Antigravity CLI
// (1.5.19, then 1.5.22 after its own update) in throwaway worktrees of this repo, all removed
// afterwards with their branches. Tests use these; Orca never loads this file. The worktrees
// (antigravity-PR-13 … PR-17, probe-AG-13) are renamed to antigravity-DE-01 under
// /work/workspaces/repo, the home directory to /Users/me, the user/host to me@host and the
// account to me@example.com. `--text` in argv is shown as <text>; the text typed was a short test
// prompt ("Reply with the single word ok. Do not run any tools." or "Count from 1 to 30, …"),
// which the screens show as typed.
// - A normal start (`worktree create --agent antigravity --surface terminal`, then reads):
//   `screen_launching` (1.4 s: only the shell line), `screen_starting` (1.5 s: the input box, but no
//   model yet: Antigravity is still signing in), `screen_ready` (2.4 s: the model on the header and
//   on the "? for shortcuts" footer), `screen_ready_notice` (3.4 s: a dismissable notice and the
//   "Auto mode" placeholder). `show_starting` / `show_signed_in` are `terminal show` at 2.4 s and
//   12 s: its `preview` (and `read_stream_signed_in`, the accumulated stream) still ends in
//   "Signing in..." long after sign-in finished, so only the rendered screen (`--screen`) tells.
//   `wait_tui_idle` is `terminal wait --for tui-idle` called right after create: satisfied at 3.5 s.
// - `send_right_after_create`: `terminal send --enter --wait-submit 8` right after create; this
//   time sign-in was quick and the turn started. `screen_working` is the screen right after it
//   ("Generating...", "esc to cancel"), `send_retry_replayed` the same command with
//   `--retry-request <its id>` (Orca replays, `replayed: true`, nothing typed again) and
//   `screen_answered` the idle screen after the answer.
// - `send_no_wait`: a send without --wait-submit (stages input_accepted only, with Orca's warning);
//   `wait_tui_idle_timeout`: `terminal wait --for tui-idle --timeout-ms 300` while the agent
//   worked; `send_retry_observed`: the same send again with `--retry-request` and --wait-submit 8,
//   which observed turn_started without typing it twice; `send_retry_mismatch`: that request id
//   with other text.
// - A stalled sign-in (probe-AG-13): `agy --dangerously-skip-permissions` started by hand in a
//   plain terminal (`orca terminal create --command …`) with HTTPS_PROXY pointed at a closed port, so
//   sign-in never finished, which is what AG-03, CI-03 and LG-01 hit. The screen keeps the shell
//   line with that command. `screen_trust_prompt`: the folder trust dialog a hand-started agy shows
//   first (Orca's own launch pre-trusts). After Enter: `screen_sign_in_stalled` (input box, no
//   model, output quiet for seconds) and `show_sign_in_stalled`; `wait_tui_idle_sign_in_stalled`:
//   tui-idle is satisfied anyway. `send_sign_in_stalled`: the send (Orca still saw the trust
//   dialog and answered agent_prompt_blocked) left the text typed but not submitted
//   (`screen_typed_not_submitted`). Enter then submitted it before sign-in had finished:
//   `screen_brief_lost` shows Antigravity's "failed to construct executor: plan model not
//   specified" and the empty input again: the prompt was lost and no turn started.
import type { RecordedRun } from './fixtures-actions.ts'

export const BRIEF_ORCA: Record<string, RecordedRun> = {
  "screen_launching": {
    "argv": [
      "terminal",
      "read",
      "--terminal",
      "term_d203f5fd-bce2-4c44-93f2-45a1a9bf3058",
      "--screen",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"389d88af-d3ee-4c24-af61-39d5d0adfe87\",\n  \"ok\": true,\n  \"result\": {\n    \"terminal\": {\n      \"handle\": \"term_d203f5fd-bce2-4c44-93f2-45a1a9bf3058\",\n      \"status\": \"running\",\n      \"tail\": [\n        \"me@host antigravity-DE-01 % agy '--dangerously-skip-permissions'\"\n      ],\n      \"truncated\": false,\n      \"limited\": false,\n      \"oldestCursor\": \"0\",\n      \"nextCursor\": \"1\",\n      \"latestCursor\": \"1\",\n      \"returnedLineCount\": 1,\n      \"tailRows\": [\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        }\n      ],\n      \"source\": \"screen\"\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "screen_starting": {
    "argv": [
      "terminal",
      "read",
      "--terminal",
      "term_d203f5fd-bce2-4c44-93f2-45a1a9bf3058",
      "--screen",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"bc2812f3-8924-454c-9345-d5ad7691bfd7\",\n  \"ok\": true,\n  \"result\": {\n    \"terminal\": {\n      \"handle\": \"term_d203f5fd-bce2-4c44-93f2-45a1a9bf3058\",\n      \"status\": \"running\",\n      \"tail\": [\n        \"me@host antigravity-DE-01 % agy '--dangerously-skip-permissions'\",\n        \"      ▄▀▀▄        Antigravity CLI 1.5.22\",\n        \"     ▀▀▀▀▀▀       me@example.com\",\n        \"    ▀▀▀▀▀▀▀▀      /work/workspaces/repo/antigravity-DE-01\",\n        \"   ▄▀▀    ▀▀▄\",\n        \"  ▄▀▀      ▀▀▄\",\n        \"─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\",\n        \">\",\n        \"─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\",\n        \"? for shortcuts\"\n      ],\n      \"truncated\": false,\n      \"limited\": false,\n      \"oldestCursor\": \"0\",\n      \"nextCursor\": \"20\",\n      \"latestCursor\": \"20\",\n      \"returnedLineCount\": 10,\n      \"tailRows\": [\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        }\n      ],\n      \"source\": \"screen\"\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "screen_ready": {
    "argv": [
      "terminal",
      "read",
      "--terminal",
      "term_d203f5fd-bce2-4c44-93f2-45a1a9bf3058",
      "--screen",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"00a9eebf-9d55-440b-85e8-976611951e39\",\n  \"ok\": true,\n  \"result\": {\n    \"terminal\": {\n      \"handle\": \"term_d203f5fd-bce2-4c44-93f2-45a1a9bf3058\",\n      \"status\": \"running\",\n      \"tail\": [\n        \"me@host antigravity-DE-01 % agy '--dangerously-skip-permissions'\",\n        \"      ▄▀▀▄        Antigravity CLI 1.5.22\",\n        \"     ▀▀▀▀▀▀       me@example.com\",\n        \"    ▀▀▀▀▀▀▀▀      Gemini 4 Neon (XHigh)\",\n        \"   ▄▀▀    ▀▀▄     /work/workspaces/repo/antigravity-DE-01\",\n        \"  ▄▀▀      ▀▀▄\",\n        \"─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\",\n        \">\",\n        \"─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\",\n        \"? for shortcuts                                                                                                                                                                         Gemini 4 Neon · xhigh\"\n      ],\n      \"truncated\": false,\n      \"limited\": false,\n      \"oldestCursor\": \"0\",\n      \"nextCursor\": \"27\",\n      \"latestCursor\": \"27\",\n      \"returnedLineCount\": 10,\n      \"tailRows\": [\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        }\n      ],\n      \"source\": \"screen\"\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "screen_ready_notice": {
    "argv": [
      "terminal",
      "read",
      "--terminal",
      "term_d203f5fd-bce2-4c44-93f2-45a1a9bf3058",
      "--screen",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"66117857-28f0-4d8f-8f74-36622e340e55\",\n  \"ok\": true,\n  \"result\": {\n    \"terminal\": {\n      \"handle\": \"term_d203f5fd-bce2-4c44-93f2-45a1a9bf3058\",\n      \"status\": \"running\",\n      \"tail\": [\n        \"me@host antigravity-DE-01 % agy '--dangerously-skip-permissions'\",\n        \"      ▄▀▀▄        Antigravity CLI 1.5.22\",\n        \"     ▀▀▀▀▀▀       me@example.com (Google AI Pro)\",\n        \"    ▀▀▀▀▀▀▀▀      Gemini 4 Neon (XHigh)\",\n        \"   ▄▀▀    ▀▀▄     /work/workspaces/repo/antigravity-DE-01\",\n        \"  ▄▀▀      ▀▀▄\",\n        \" ┃ Gemini 4 Carbon now available!\",\n        \" ┃ Both Carbon and Argon are now included as part of the entire Gemini entitlement, so you can use them for much longer.\",\n        \" ┃ esc to dismiss\",\n        \"─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\",\n        \"> Auto mode: edits & safe commands auto-approved (shift+tab to cycle)\",\n        \"─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\",\n        \"? for shortcuts                                                                                                                                                                  auto · Gemini 4 Neon · xhigh\"\n      ],\n      \"truncated\": false,\n      \"limited\": false,\n      \"oldestCursor\": \"0\",\n      \"nextCursor\": \"42\",\n      \"latestCursor\": \"42\",\n      \"returnedLineCount\": 13,\n      \"tailRows\": [\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        }\n      ],\n      \"source\": \"screen\"\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "show_starting": {
    "argv": [
      "terminal",
      "show",
      "--terminal",
      "term_28ce66d3-4ef4-4db8-b324-14eef223a011",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"1598638a-cded-4056-b2eb-bc979710671c\",\n  \"ok\": true,\n  \"result\": {\n    \"terminal\": {\n      \"handle\": \"term_28ce66d3-4ef4-4db8-b324-14eef223a011\",\n      \"ptyId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/antigravity-DE-01@@1653a027\",\n      \"incarnationId\": \"76729454-0ca0-46d4-befb-f0d8130362cb\",\n      \"orphaned\": false,\n      \"worktreeId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/antigravity-DE-01\",\n      \"worktreePath\": \"/work/workspaces/repo/antigravity-DE-01\",\n      \"branch\": \"refs/heads/PabloMoralesEscandon/antigravity-DE-01\",\n      \"tabId\": \"4da4a117-f7dd-42c0-9b13-3403347365b8\",\n      \"leafId\": \"10a6219a-60f0-40a9-b0d7-719ba06dfe37\",\n      \"title\": \"Terminal 1\",\n      \"connected\": true,\n      \"writable\": true,\n      \"lastOutputAt\": 1796204647246,\n      \"preview\": \".com\\n▀▀▀▀▀▀▀▀      /work/workspaces/repo/antigravity-DE-01\\n▄▀▀    ▀▀▄\\n▄▀▀      ▀▀▄\\n─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\\n>\",\n      \"executionHostId\": \"local\",\n      \"agentIdentity\": \"antigravity\",\n      \"paneRuntimeId\": -1,\n      \"rendererGraphEpoch\": 0,\n      \"agentWait\": null\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "show_signed_in": {
    "argv": [
      "terminal",
      "show",
      "--terminal",
      "term_28ce66d3-4ef4-4db8-b324-14eef223a011",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"d885a763-ac2e-40cd-a1c0-598295cfb004\",\n  \"ok\": true,\n  \"result\": {\n    \"terminal\": {\n      \"handle\": \"term_28ce66d3-4ef4-4db8-b324-14eef223a011\",\n      \"ptyId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/antigravity-DE-01@@1653a027\",\n      \"incarnationId\": \"76729454-0ca0-46d4-befb-f0d8130362cb\",\n      \"orphaned\": false,\n      \"worktreeId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/antigravity-DE-01\",\n      \"worktreePath\": \"/work/workspaces/repo/antigravity-DE-01\",\n      \"branch\": \"refs/heads/PabloMoralesEscandon/antigravity-DE-01\",\n      \"tabId\": \"4da4a117-f7dd-42c0-9b13-3403347365b8\",\n      \"leafId\": \"10a6219a-60f0-40a9-b0d7-719ba06dfe37\",\n      \"title\": \"Terminal 1\",\n      \"connected\": true,\n      \"writable\": true,\n      \"lastOutputAt\": 1796204649209,\n      \"preview\": \"▄▀▀      ▀▀▄\\nWelcome to the Antigravity CLI. You are currently not signed in.\\n⣷  Signing in...\\n▄▀▀▄        Antigravity CLI 1.5.19\\n▀▀▀▀▀▀       me@example.com\\n▀▀\\t\\t  Gemini 4 Neon (XHigh)                        (Google AI Pro)\",\n      \"executionHostId\": \"local\",\n      \"agentIdentity\": \"antigravity\",\n      \"paneRuntimeId\": -1,\n      \"rendererGraphEpoch\": 0,\n      \"agentWait\": null\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "read_stream_signed_in": {
    "argv": [
      "terminal",
      "read",
      "--terminal",
      "term_28ce66d3-4ef4-4db8-b324-14eef223a011",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"93026300-f189-4b39-9f90-5a0b84f00df6\",\n  \"ok\": true,\n  \"result\": {\n    \"terminal\": {\n      \"handle\": \"term_28ce66d3-4ef4-4db8-b324-14eef223a011\",\n      \"status\": \"running\",\n      \"tail\": [\n        \"me@host antigravity-DE-01 % agy '--dangerously-skip-permissions'\",\n        \"^[[?1;2c\",\n        \"     ▄▀▀▄\",\n        \"    ▀▀▀▀▀▀\",\n        \"   ▀▀▀▀▀▀▀▀\",\n        \"  ▄▀▀    ▀▀▄\",\n        \" ▄▀▀      ▀▀▄\",\n        \"\",\n        \" Welcome to the Antigravity CLI. You are currently not signed in.\",\n        \"\",\n        \" ⣷  Signing in...\",\n        \"      ▄▀▀▄        Antigravity CLI 1.5.19\",\n        \"▀▀▀▀▀▀       me@example.com\",\n        \"▀▀\\t\\t  Gemini 4 Neon (XHigh)                        (Google AI Pro)\",\n        \"\",\n        \"\",\n        \"\",\n        \"\",\n        \"\",\n        \"\",\n        \"\",\n        \"\",\n        \"\"\n      ],\n      \"truncated\": false,\n      \"limited\": false,\n      \"oldestCursor\": \"0\",\n      \"nextCursor\": \"46\",\n      \"latestCursor\": \"46\",\n      \"returnedLineCount\": 23,\n      \"source\": \"stream\"\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "wait_tui_idle": {
    "argv": [
      "terminal",
      "wait",
      "--terminal",
      "term_6bb200d6-ddae-4cf3-b501-c55db30bc75a",
      "--for",
      "tui-idle",
      "--timeout-ms",
      "20000",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"491a0d2a-017b-4b75-abeb-475d55a2bd16\",\n  \"ok\": true,\n  \"result\": {\n    \"wait\": {\n      \"handle\": \"term_6bb200d6-ddae-4cf3-b501-c55db30bc75a\",\n      \"condition\": \"tui-idle\",\n      \"satisfied\": true,\n      \"status\": \"running\",\n      \"exitCode\": null\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "wait_tui_idle_timeout": {
    "argv": [
      "terminal",
      "wait",
      "--terminal",
      "term_89ba4eea-fa85-4034-a405-cf6813f6b0c3",
      "--for",
      "tui-idle",
      "--timeout-ms",
      "300",
      "--json"
    ],
    "code": 1,
    "stdout": "{\n  \"id\": \"43070cf0-2015-47a2-96d2-1aa1ca25a5f3\",\n  \"ok\": false,\n  \"error\": {\n    \"code\": \"timeout\",\n    \"message\": \"timeout\"\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "send_no_wait": {
    "argv": [
      "terminal",
      "send",
      "--terminal",
      "term_89ba4eea-fa85-4034-a405-cf6813f6b0c3",
      "--text",
      "<text>",
      "--enter",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"dbd57530-856e-4685-a931-95326f8040d4\",\n  \"ok\": true,\n  \"result\": {\n    \"send\": {\n      \"handle\": \"term_89ba4eea-fa85-4034-a405-cf6813f6b0c3\",\n      \"accepted\": true,\n      \"bytesWritten\": 75,\n      \"prompt\": {\n        \"requestId\": \"c19ae0c5-7232-4ace-8cd6-c1d4e560e062\",\n        \"stages\": [\n          \"input_accepted\"\n        ],\n        \"provider\": \"antigravity\",\n        \"observation\": \"supported\",\n        \"processIncarnation\": \"4fa3665c-bc25-4714-96c2-3bb7102571dc\",\n        \"generation\": 154,\n        \"baselineWorkingSequence\": 0,\n        \"baselineExplicitWorkingStartedAt\": null,\n        \"baselinePermissionSequence\": 0,\n        \"submit\": {\n          \"pastedAt\": 1796204753980,\n          \"enteredAt\": 1796204754527\n        }\n      }\n    },\n    \"mutation\": {\n      \"requestId\": \"c19ae0c5-7232-4ace-8cd6-c1d4e560e062\",\n      \"replayed\": false\n    },\n    \"warnings\": [\n      \"input was accepted, but no turn start was observed yet (a send without --wait-submit does not wait for one). Confirm delivery by reissuing the exact command with --retry-request c19ae0c5-7232-4ace-8cd6-c1d4e560e062 --wait-submit <seconds>; the same request ID observes this prompt instead of sending it again.\"\n    ]\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "send_retry_observed": {
    "argv": [
      "terminal",
      "send",
      "--terminal",
      "term_89ba4eea-fa85-4034-a405-cf6813f6b0c3",
      "--text",
      "<text>",
      "--enter",
      "--wait-submit",
      "8",
      "--retry-request",
      "c19ae0c5-7232-4ace-8cd6-c1d4e560e062",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"ea4bdb1f-30fc-451b-acc2-0925dca14b2f\",\n  \"ok\": true,\n  \"result\": {\n    \"send\": {\n      \"handle\": \"term_89ba4eea-fa85-4034-a405-cf6813f6b0c3\",\n      \"accepted\": true,\n      \"bytesWritten\": 75,\n      \"prompt\": {\n        \"requestId\": \"c19ae0c5-7232-4ace-8cd6-c1d4e560e062\",\n        \"stages\": [\n          \"input_accepted\",\n          \"turn_started\"\n        ],\n        \"provider\": \"antigravity\",\n        \"observation\": \"supported\",\n        \"processIncarnation\": \"4fa3665c-bc25-4714-96c2-3bb7102571dc\",\n        \"generation\": 154,\n        \"baselineWorkingSequence\": 0,\n        \"baselineExplicitWorkingStartedAt\": null,\n        \"baselinePermissionSequence\": 0,\n        \"submit\": {\n          \"pastedAt\": 1796204753980,\n          \"enteredAt\": 1796204754527\n        }\n      }\n    },\n    \"mutation\": {\n      \"requestId\": \"c19ae0c5-7232-4ace-8cd6-c1d4e560e062\",\n      \"replayed\": true\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "send_retry_mismatch": {
    "argv": [
      "terminal",
      "send",
      "--terminal",
      "term_89ba4eea-fa85-4034-a405-cf6813f6b0c3",
      "--text",
      "different text",
      "--enter",
      "--wait-submit",
      "2",
      "--retry-request",
      "c19ae0c5-7232-4ace-8cd6-c1d4e560e062",
      "--json"
    ],
    "code": 1,
    "stdout": "{\n  \"id\": \"d50724bd-c19a-48ff-b87b-a697e89b1910\",\n  \"ok\": false,\n  \"error\": {\n    \"code\": \"request_mismatch\",\n    \"message\": \"Mutation request c19ae0c5-7232-4ace-8cd6-c1d4e560e062 was already used with different input. Terminal prompt request ID: c19ae0c5-7232-4ace-8cd6-c1d4e560e062. Re-issue the exact command with --retry-request c19ae0c5-7232-4ace-8cd6-c1d4e560e062 --wait-submit <seconds>; do not retry it without that ID.\",\n    \"data\": {\n      \"orchestrationRequestId\": \"c19ae0c5-7232-4ace-8cd6-c1d4e560e062\",\n      \"originalCommand\": [\n        \"orca\",\n        \"terminal\",\n        \"send\",\n        \"--terminal\",\n        \"term_89ba4eea-fa85-4034-a405-cf6813f6b0c3\",\n        \"--text\",\n        \"different text\",\n        \"--enter\",\n        \"--wait-submit\",\n        \"2\",\n        \"--json\"\n      ]\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "send_right_after_create": {
    "argv": [
      "terminal",
      "send",
      "--terminal",
      "term_f12ea56b-2e47-47b1-90d5-f4626dc44065",
      "--text",
      "<text>",
      "--enter",
      "--wait-submit",
      "8",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"929078a4-b090-4174-8b46-7cce92775f2a\",\n  \"ok\": true,\n  \"result\": {\n    \"send\": {\n      \"handle\": \"term_f12ea56b-2e47-47b1-90d5-f4626dc44065\",\n      \"accepted\": true,\n      \"bytesWritten\": 65,\n      \"prompt\": {\n        \"requestId\": \"17594b7a-1cd2-4e45-b3d2-2dbb9fa05cf1\",\n        \"stages\": [\n          \"input_accepted\",\n          \"turn_started\"\n        ],\n        \"provider\": \"antigravity\",\n        \"observation\": \"supported\",\n        \"processIncarnation\": \"ef700909-84d6-493e-a638-4a06c04bd616\",\n        \"generation\": 153,\n        \"baselineWorkingSequence\": 0,\n        \"baselineExplicitWorkingStartedAt\": null,\n        \"baselinePermissionSequence\": 0,\n        \"submit\": {\n          \"pastedAt\": 1796204714462,\n          \"enteredAt\": 1796204715011\n        }\n      }\n    },\n    \"mutation\": {\n      \"requestId\": \"17594b7a-1cd2-4e45-b3d2-2dbb9fa05cf1\",\n      \"replayed\": false\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "send_retry_replayed": {
    "argv": [
      "terminal",
      "send",
      "--terminal",
      "term_f12ea56b-2e47-47b1-90d5-f4626dc44065",
      "--text",
      "<text>",
      "--enter",
      "--wait-submit",
      "8",
      "--retry-request",
      "17594b7a-1cd2-4e45-b3d2-2dbb9fa05cf1",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"15c0742a-9fd6-41c9-a395-1b830b80024f\",\n  \"ok\": true,\n  \"result\": {\n    \"send\": {\n      \"handle\": \"term_f12ea56b-2e47-47b1-90d5-f4626dc44065\",\n      \"accepted\": true,\n      \"bytesWritten\": 65,\n      \"prompt\": {\n        \"requestId\": \"17594b7a-1cd2-4e45-b3d2-2dbb9fa05cf1\",\n        \"stages\": [\n          \"input_accepted\",\n          \"turn_started\"\n        ],\n        \"provider\": \"antigravity\",\n        \"observation\": \"supported\",\n        \"processIncarnation\": \"ef700909-84d6-493e-a638-4a06c04bd616\",\n        \"generation\": 153,\n        \"baselineWorkingSequence\": 0,\n        \"baselineExplicitWorkingStartedAt\": null,\n        \"baselinePermissionSequence\": 0,\n        \"submit\": {\n          \"pastedAt\": 1796204714462,\n          \"enteredAt\": 1796204715011\n        }\n      }\n    },\n    \"mutation\": {\n      \"requestId\": \"17594b7a-1cd2-4e45-b3d2-2dbb9fa05cf1\",\n      \"replayed\": true\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "screen_working": {
    "argv": [
      "terminal",
      "read",
      "--terminal",
      "term_f12ea56b-2e47-47b1-90d5-f4626dc44065",
      "--screen",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"bcd72ab6-fbaf-4f9b-af2e-a6b0797443e4\",\n  \"ok\": true,\n  \"result\": {\n    \"terminal\": {\n      \"handle\": \"term_f12ea56b-2e47-47b1-90d5-f4626dc44065\",\n      \"status\": \"running\",\n      \"tail\": [\n        \"me@host antigravity-DE-01 % agy '--dangerously-skip-permissions'\",\n        \"      ▄▀▀▄        Antigravity CLI 1.5.22\",\n        \"     ▀▀▀▀▀▀       me@example.com (Google AI Pro)\",\n        \"    ▀▀▀▀▀▀▀▀      Gemini 4 Neon (XHigh)\",\n        \"   ▄▀▀    ▀▀▄     /work/workspaces/repo/antigravity-DE-01\",\n        \"  ▄▀▀      ▀▀▄\",\n        \"────────────────────────────────────────────────────────────\",\n        \"> Reply with the single word ok. Do not run any tools.\",\n        \"⣯  Generating...\",\n        \"─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\",\n        \"> Auto mode: edits & safe commands auto-approved (shift+tab to cycle)\",\n        \"─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\",\n        \"esc to cancel                                                                                                                                                                    auto · Gemini 4 Neon · xhigh\"\n      ],\n      \"truncated\": false,\n      \"limited\": false,\n      \"oldestCursor\": \"0\",\n      \"nextCursor\": \"46\",\n      \"latestCursor\": \"46\",\n      \"returnedLineCount\": 13,\n      \"tailRows\": [\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        }\n      ],\n      \"source\": \"screen\"\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "screen_answered": {
    "argv": [
      "terminal",
      "read",
      "--terminal",
      "term_f12ea56b-2e47-47b1-90d5-f4626dc44065",
      "--screen",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"b1301377-4b21-4d43-834a-79160c3a9f57\",\n  \"ok\": true,\n  \"result\": {\n    \"terminal\": {\n      \"handle\": \"term_f12ea56b-2e47-47b1-90d5-f4626dc44065\",\n      \"status\": \"running\",\n      \"tail\": [\n        \"me@host antigravity-DE-01 % agy '--dangerously-skip-permissions'\",\n        \"      ▄▀▀▄        Antigravity CLI 1.5.22\",\n        \"     ▀▀▀▀▀▀       me@example.com (Google AI Pro)\",\n        \"    ▀▀▀▀▀▀▀▀      Gemini 4 Neon (XHigh)\",\n        \"   ▄▀▀    ▀▀▄     /work/workspaces/repo/antigravity-DE-01\",\n        \"  ▄▀▀      ▀▀▄\",\n        \"────────────────────────────────────────────────────────────\",\n        \"> Reply with the single word ok. Do not run any tools.\",\n        \"  ok\",\n        \"─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\",\n        \"> Auto mode: edits & safe commands auto-approved (shift+tab to cycle)\",\n        \"─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\",\n        \"? for shortcuts                                                                                                                                                                  auto · Gemini 4 Neon · xhigh\"\n      ],\n      \"truncated\": false,\n      \"limited\": false,\n      \"oldestCursor\": \"0\",\n      \"nextCursor\": \"120\",\n      \"latestCursor\": \"120\",\n      \"returnedLineCount\": 13,\n      \"tailRows\": [\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        }\n      ],\n      \"source\": \"screen\"\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "screen_trust_prompt": {
    "argv": [
      "terminal",
      "read",
      "--terminal",
      "term_55b787f4-0329-4e0b-861c-66a1bd8d3acf",
      "--screen",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"8e071e21-2ab3-4721-8ad6-9697f65db06c\",\n  \"ok\": true,\n  \"result\": {\n    \"terminal\": {\n      \"handle\": \"term_55b787f4-0329-4e0b-861c-66a1bd8d3acf\",\n      \"status\": \"running\",\n      \"tail\": [\n        \"Accessing workspace:\",\n        \"/work/workspaces/repo/antigravity-DE-01\",\n        \"Do you trust the contents of this project?\",\n        \"Antigravity CLI requires permission to read, edit, and execute files here.\",\n        \"> Yes, I trust this folder\",\n        \"  No, exit\",\n        \"  ↑/↓ Navigate · enter Confirm\"\n      ],\n      \"truncated\": false,\n      \"limited\": false,\n      \"oldestCursor\": \"0\",\n      \"nextCursor\": \"21\",\n      \"latestCursor\": \"21\",\n      \"returnedLineCount\": 7,\n      \"tailRows\": [\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        }\n      ],\n      \"source\": \"screen\"\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "screen_sign_in_stalled": {
    "argv": [
      "terminal",
      "read",
      "--terminal",
      "term_55b787f4-0329-4e0b-861c-66a1bd8d3acf",
      "--screen",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"9567e70f-8a81-4f91-9542-4e58fa131cc2\",\n  \"ok\": true,\n  \"result\": {\n    \"terminal\": {\n      \"handle\": \"term_55b787f4-0329-4e0b-861c-66a1bd8d3acf\",\n      \"status\": \"running\",\n      \"tail\": [\n        \"me@host antigravity-DE-01 % HTTPS_PROXY=http://127.0.0.1:9 HTTP_PROXY=http://127.0.0.1:9 ALL_PROXY=http://127.0.0.1:9 agy --dangerously-skip-permissions\",\n        \"      ▄▀▀▄        Antigravity CLI 1.5.22\",\n        \"     ▀▀▀▀▀▀       me@example.com\",\n        \"    ▀▀▀▀▀▀▀▀      /work/workspaces/repo/antigravity-DE-01\",\n        \"   ▄▀▀    ▀▀▄\",\n        \"  ▄▀▀      ▀▀▄\",\n        \"─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\",\n        \">\",\n        \"─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\",\n        \"? for shortcuts\"\n      ],\n      \"truncated\": false,\n      \"limited\": false,\n      \"oldestCursor\": \"0\",\n      \"nextCursor\": \"31\",\n      \"latestCursor\": \"31\",\n      \"returnedLineCount\": 10,\n      \"tailRows\": [\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        }\n      ],\n      \"source\": \"screen\"\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "show_sign_in_stalled": {
    "argv": [
      "terminal",
      "show",
      "--terminal",
      "term_55b787f4-0329-4e0b-861c-66a1bd8d3acf",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"978fe09f-1df8-46ea-b1a0-d481331406aa\",\n  \"ok\": true,\n  \"result\": {\n    \"terminal\": {\n      \"handle\": \"term_55b787f4-0329-4e0b-861c-66a1bd8d3acf\",\n      \"ptyId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/antigravity-DE-01@@fd1122cd\",\n      \"incarnationId\": \"ae2f7251-3646-400c-a233-bc52bff4daec\",\n      \"orphaned\": false,\n      \"worktreeId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/antigravity-DE-01\",\n      \"worktreePath\": \"/work/workspaces/repo/antigravity-DE-01\",\n      \"branch\": \"refs/heads/PabloMoralesEscandon/antigravity-DE-01\",\n      \"tabId\": \"d85fb884-89e7-4ba6-a19f-1f64c5858aee\",\n      \"leafId\": \"8e595ce2-265f-4e41-930c-1d5b63822c21\",\n      \"title\": \"Terminal 2\",\n      \"connected\": true,\n      \"writable\": true,\n      \"lastOutputAt\": 1796204967377,\n      \"preview\": \"@example.com\\n▀▀▀▀▀▀▀▀      /work/workspaces/repo/antigravity-DE-01\\n▄▀▀    ▀▀▄\\n▄▀▀      ▀▀▄\\n─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\\n>\",\n      \"executionHostId\": \"local\",\n      \"agentIdentity\": \"antigravity\",\n      \"paneRuntimeId\": -1,\n      \"rendererGraphEpoch\": 0,\n      \"agentWait\": null\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "wait_tui_idle_sign_in_stalled": {
    "argv": [
      "terminal",
      "wait",
      "--terminal",
      "term_55b787f4-0329-4e0b-861c-66a1bd8d3acf",
      "--for",
      "tui-idle",
      "--timeout-ms",
      "3000",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"13f98629-f967-4800-a8ab-1960a1d2b5a6\",\n  \"ok\": true,\n  \"result\": {\n    \"wait\": {\n      \"handle\": \"term_55b787f4-0329-4e0b-861c-66a1bd8d3acf\",\n      \"condition\": \"tui-idle\",\n      \"satisfied\": true,\n      \"status\": \"running\",\n      \"exitCode\": null\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "send_sign_in_stalled": {
    "argv": [
      "terminal",
      "send",
      "--terminal",
      "term_55b787f4-0329-4e0b-861c-66a1bd8d3acf",
      "--text",
      "<text>",
      "--enter",
      "--wait-submit",
      "8",
      "--json"
    ],
    "code": 1,
    "stdout": "{\n  \"id\": \"492b8fbc-be62-47d7-b28a-435d1643b8ec\",\n  \"ok\": false,\n  \"error\": {\n    \"code\": \"agent_prompt_blocked\",\n    \"message\": \"agent_prompt_blocked The agent is showing a permission or trust prompt; a person answers it with separate --text and --enter sends, and another agent never answers it. Terminal prompt request ID: 14407a00-100f-489e-a3d6-b0fdd4e56ba4. Re-issue the exact command with --retry-request 14407a00-100f-489e-a3d6-b0fdd4e56ba4 --wait-submit <seconds>; do not retry it without that ID.\",\n    \"data\": {\n      \"orchestrationRequestId\": \"14407a00-100f-489e-a3d6-b0fdd4e56ba4\",\n      \"originalCommand\": [\n        \"orca\",\n        \"terminal\",\n        \"send\",\n        \"--terminal\",\n        \"term_55b787f4-0329-4e0b-861c-66a1bd8d3acf\",\n        \"--text\",\n        \"Reply with the single word ok. Do not run any tools.\",\n        \"--enter\",\n        \"--wait-submit\",\n        \"8\",\n        \"--json\"\n      ]\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "screen_typed_not_submitted": {
    "argv": [
      "terminal",
      "read",
      "--terminal",
      "term_55b787f4-0329-4e0b-861c-66a1bd8d3acf",
      "--screen",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"68adde33-2f44-4ef2-a39f-746663603163\",\n  \"ok\": true,\n  \"result\": {\n    \"terminal\": {\n      \"handle\": \"term_55b787f4-0329-4e0b-861c-66a1bd8d3acf\",\n      \"status\": \"running\",\n      \"tail\": [\n        \"me@host antigravity-DE-01 % HTTPS_PROXY=http://127.0.0.1:9 HTTP_PROXY=http://127.0.0.1:9 ALL_PROXY=http://127.0.0.1:9 agy --dangerously-skip-permissions\",\n        \"      ▄▀▀▄        Antigravity CLI 1.5.22\",\n        \"     ▀▀▀▀▀▀       me@example.com\",\n        \"    ▀▀▀▀▀▀▀▀      /work/workspaces/repo/antigravity-DE-01\",\n        \"   ▄▀▀    ▀▀▄\",\n        \"  ▄▀▀      ▀▀▄\",\n        \"─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\",\n        \"> Reply with the single word ok. Do not run any tools.\",\n        \"─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\"\n      ],\n      \"truncated\": false,\n      \"limited\": false,\n      \"oldestCursor\": \"0\",\n      \"nextCursor\": \"34\",\n      \"latestCursor\": \"34\",\n      \"returnedLineCount\": 9,\n      \"tailRows\": [\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        }\n      ],\n      \"source\": \"screen\"\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "screen_brief_lost": {
    "argv": [
      "terminal",
      "read",
      "--terminal",
      "term_55b787f4-0329-4e0b-861c-66a1bd8d3acf",
      "--screen",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"e7765165-239e-4e98-850a-37d6fe6aa605\",\n  \"ok\": true,\n  \"result\": {\n    \"terminal\": {\n      \"handle\": \"term_55b787f4-0329-4e0b-861c-66a1bd8d3acf\",\n      \"status\": \"running\",\n      \"tail\": [\n        \"me@host antigravity-DE-01 % HTTPS_PROXY=http://127.0.0.1:9 HTTP_PROXY=http://127.0.0.1:9 ALL_PROXY=http://127.0.0.1:9 agy --dangerously-skip-permissions\",\n        \"      ▄▀▀▄        Antigravity CLI 1.5.22\",\n        \"     ▀▀▀▀▀▀       me@example.com\",\n        \"    ▀▀▀▀▀▀▀▀      /work/workspaces/repo/antigravity-DE-01\",\n        \"   ▄▀▀    ▀▀▄\",\n        \"  ▄▀▀      ▀▀▄\",\n        \"────────────────────────────────────────────────────────────\",\n        \"> Reply with the single word ok. Do not run any tools.\",\n        \"⚠ failed to construct executor: plan model not specified; you must specify a valid model\",\n        \"Error ID: 52113c98-c03e-4dfa-97ab-dd93d8900e41-1\",\n        \"─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\",\n        \">\",\n        \"─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\",\n        \"? for shortcuts\"\n      ],\n      \"truncated\": false,\n      \"limited\": false,\n      \"oldestCursor\": \"0\",\n      \"nextCursor\": \"47\",\n      \"latestCursor\": \"47\",\n      \"returnedLineCount\": 14,\n      \"tailRows\": [\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        },\n        {\n          \"wrapped\": false,\n          \"trailingSpaces\": 0\n        }\n      ],\n      \"source\": \"screen\"\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  },
  "show_brief_lost": {
    "argv": [
      "terminal",
      "show",
      "--terminal",
      "term_55b787f4-0329-4e0b-861c-66a1bd8d3acf",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"8093cb65-2837-4c99-9393-87949aacde44\",\n  \"ok\": true,\n  \"result\": {\n    \"terminal\": {\n      \"handle\": \"term_55b787f4-0329-4e0b-861c-66a1bd8d3acf\",\n      \"ptyId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/antigravity-DE-01@@fd1122cd\",\n      \"incarnationId\": \"ae2f7251-3646-400c-a233-bc52bff4daec\",\n      \"orphaned\": false,\n      \"worktreeId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/antigravity-DE-01\",\n      \"worktreePath\": \"/work/workspaces/repo/antigravity-DE-01\",\n      \"branch\": \"refs/heads/PabloMoralesEscandon/antigravity-DE-01\",\n      \"tabId\": \"d85fb884-89e7-4ba6-a19f-1f64c5858aee\",\n      \"leafId\": \"8e595ce2-265f-4e41-930c-1d5b63822c21\",\n      \"title\": \"Terminal 2\",\n      \"connected\": true,\n      \"writable\": true,\n      \"lastOutputAt\": 1796205020910,\n      \"preview\": \"t specified; you must specify a valid model\\nError ID: 52113c98-c03e-4dfa-97ab-dd93d8900e41-1\\n─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\\n>\",\n      \"executionHostId\": \"local\",\n      \"agentIdentity\": \"antigravity\",\n      \"paneRuntimeId\": -1,\n      \"rendererGraphEpoch\": 0,\n      \"agentWait\": null\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"710a0e65-06d4-4d0b-aea2-ae9d93fe4e00\"\n  }\n}\n",
    "stderr": ""
  }
}

