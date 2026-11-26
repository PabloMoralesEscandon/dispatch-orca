// Output recorded on 2026-11-17 for "Run with agent" (DO-07, ADR 0010). Tests use these; Orca never
// loads this file.
// - RUN_DISPATCH: Dispatch master (6cf4823, built into a temp dir) on one scratch board, in the order
//   listed, so each document shows the board as that command left it. The temporary root is rewritten
//   to /work (board /work/board, repo /work/board/repo with origin github.com/PabloMoralesEscandon/
//   dispatch-orca, worktrees /work/workspaces/repo/<agent>-<task>). The --external ids were given in
//   that /work form.
// - RUN_ORCA: Orca 1.4.256 on a scratch repo registered for the test and removed afterwards. Paths are
//   rewritten to the same layout, the home directory to /Users/me, the repo id to this repo's, and the
//   scratch names (probe-DE-01, claude-LV-01) to claude-DE-01. `terminal_close_agent` and
//   `terminal_show_closed` come from the one real agent the plugin's worker launched with `orca agent
//   launch` (claude, a one-line task), the flow before AG-12. Everything else launched no agent.
// - RUN_ORCA.terminal_switch and terminal_switch_stale (AG-10): Orca 1.4.256 on 2026-11-25, switching
//   to a live terminal and to an unknown handle; handle and worktree rewritten to claude-DE-01's.
// - AG-12 (2026-11-26, Orca 1.4.256): `worktree_create_agent`, `worktree_create_unknown_agent`,
//   `terminal_send_*` and `terminal_close_first_tab`, from throwaway worktrees of this repo
//   (claude-PR-01, claude-PR-02, codex-PR-03, removed afterwards), renamed to claude-DE-01 (codex-DE-01)
//   under /work/workspaces/repo, the home directory to /Users/me. Each `worktree create --agent
//   --surface terminal` answered in about 1 s with the agent as the worktree's only tab. The --text
//   sent was a short test prompt, shown as <text>:
//   - `terminal_send_brief`: claude, a two-line prompt, which it answered. Sent right after create
//     instead (claude-PR-02), the same send also reached turn_started, in 2.5 s.
//   - `terminal_send_no_turn`: claude busy with an earlier prompt, --wait-submit 2.
//   - `terminal_send_blocked`: codex showing its update dialog; the text sat unsubmitted in its input.
//   - `terminal_send_closed`: a terminal already closed.
//   `terminal_show_live` is a live, idle shell tab, renamed the same way.
// - WORKSPACE_HELP: `dispatch workspace --help` from master and from the installed build (ba42f53,
//   before workspace adopt).
import type { RecordedRun } from './fixtures-actions.ts'

export const RUN_DISPATCH: Record<string, RecordedRun> = {
  "show_ready": {
    "argv": [
      "show",
      "DE-01",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"show\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 5,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 1,\n      \"ready\": 2,\n      \"blocked\": 2,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Say hello\",\n      \"description\": \"Add hello.txt with one line: hello.\",\n      \"group\": \"DE\",\n      \"state\": \"ready\",\n      \"stored_state\": \"ready\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": {\n        \"repo\": \"PabloMoralesEscandon/dispatch-orca\",\n        \"number\": 7,\n        \"url\": \"https://github.com/PabloMoralesEscandon/dispatch-orca/issues/7\"\n      },\n      \"workspace\": null,\n      \"created_at\": 1794924064,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794924064,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_link\",\n          \"note\": \"PabloMoralesEscandon/dispatch-orca#7\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        }\n      ]\n    }\n  ],\n  \"warnings\": []\n}\n",
    "stderr": ""
  },
  "show_not_ready": {
    "argv": [
      "show",
      "DE-02",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"show\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-02\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 5,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 1,\n      \"ready\": 2,\n      \"blocked\": 2,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-02\",\n      \"title\": \"Not ready yet\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"proposed\",\n      \"stored_state\": \"proposed\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794924064,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794924064,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        }\n      ]\n    }\n  ],\n  \"warnings\": []\n}\n",
    "stderr": ""
  },
  "adopt_not_a_worktree": {
    "argv": [
      "workspace",
      "adopt",
      "DE-01",
      "--actor",
      "claude",
      "--path",
      "/work/plain",
      "--external",
      "orca:x",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"workspace adopt\",\n  \"error\": {\n    \"code\": \"not_a_worktree\",\n    \"message\": \"Workspace path is not a git worktree of /work/board/repo: /work/plain\",\n    \"task_id\": \"DE-01\"\n  }\n}\n"
  },
  "adopt_not_ready": {
    "argv": [
      "workspace",
      "adopt",
      "DE-02",
      "--actor",
      "codex",
      "--path",
      "/work/workspaces/repo/codex-DE-02",
      "--external",
      "orca:y",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"workspace adopt\",\n  \"error\": {\n    \"code\": \"invalid_state\",\n    \"message\": \"Task DE-02 must be ready and unassigned\",\n    \"task_id\": \"DE-02\"\n  }\n}\n"
  },
  "adopt_bad_external": {
    "argv": [
      "workspace",
      "adopt",
      "DE-01",
      "--actor",
      "claude",
      "--path",
      "/work/workspaces/repo/claude-DE-01",
      "--external",
      "orca:has space",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"workspace adopt\",\n  \"error\": {\n    \"code\": \"invalid_external_id\",\n    \"message\": \"External ID must be <tool>:<id>, with a lowercase tool name and no spaces: orca:has space\",\n    \"task_id\": \"DE-01\"\n  }\n}\n"
  },
  "adopt": {
    "argv": [
      "workspace",
      "adopt",
      "DE-01",
      "--actor",
      "claude",
      "--path",
      "/work/workspaces/repo/claude-DE-01",
      "--external",
      "orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"workspace adopt\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\"\n  },\n  \"query\": {\n    \"workspace\": \"DE-01\"\n  },\n  \"summary\": {\n    \"total\": 1,\n    \"returned\": 1,\n    \"active\": 1,\n    \"removed\": 0\n  },\n  \"workspaces\": [\n    {\n      \"id\": \"DE-01\",\n      \"task_id\": \"DE-01\",\n      \"task_state\": \"ready\",\n      \"actor\": \"claude\",\n      \"path\": \"/work/workspaces/repo/claude-DE-01\",\n      \"branch\": \"claude-DE-01\",\n      \"repo_path\": \"/work/board/repo\",\n      \"state\": \"active\",\n      \"sequence_tasks\": [],\n      \"review_gate\": null,\n      \"adopted\": true,\n      \"external_id\": \"orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\",\n      \"created_at\": 1794924064,\n      \"updated_at\": 1794924064\n    }\n  ],\n  \"result\": {\n    \"action\": \"workspace_adopt\",\n    \"changed\": true,\n    \"task\": \"DE-01\",\n    \"previous_state\": \"ready\",\n    \"new_state\": \"ready\",\n    \"targets\": [\n      {\n        \"task\": \"DE-01\",\n        \"previous_state\": \"ready\",\n        \"new_state\": \"ready\"\n      }\n    ],\n    \"newly_ready\": [],\n    \"workspace\": \"DE-01\",\n    \"external_id\": \"orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\"\n  }\n}\n",
    "stderr": ""
  },
  "adopt_conflict": {
    "argv": [
      "workspace",
      "adopt",
      "DE-03",
      "--actor",
      "claude",
      "--path",
      "/work/workspaces/repo/claude-DE-01",
      "--external",
      "orca:z",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"workspace adopt\",\n  \"error\": {\n    \"code\": \"workspace_conflict\",\n    \"message\": \"Workspace path already reserved: /work/workspaces/repo/claude-DE-01\",\n    \"task_id\": \"DE-03\"\n  }\n}\n"
  },
  "start_owner_mismatch": {
    "argv": [
      "start",
      "DE-01",
      "--actor",
      "codex",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"start\",\n  \"error\": {\n    \"code\": \"workspace_owner_mismatch\",\n    \"message\": \"Workspace for DE-01 belongs to claude\",\n    \"task_id\": \"DE-01\"\n  }\n}\n"
  },
  "start": {
    "argv": [
      "start",
      "DE-01",
      "--actor",
      "claude",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"start\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 5,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 1,\n      \"ready\": 1,\n      \"blocked\": 2,\n      \"doing\": 1,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 1,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Say hello\",\n      \"description\": \"Add hello.txt with one line: hello.\",\n      \"group\": \"DE\",\n      \"state\": \"doing\",\n      \"stored_state\": \"doing\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": \"claude\",\n      \"started_by\": \"claude\",\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": {\n        \"repo\": \"PabloMoralesEscandon/dispatch-orca\",\n        \"number\": 7,\n        \"url\": \"https://github.com/PabloMoralesEscandon/dispatch-orca/issues/7\"\n      },\n      \"workspace\": {\n        \"id\": \"DE-01\",\n        \"actor\": \"claude\",\n        \"path\": \"/work/workspaces/repo/claude-DE-01\",\n        \"branch\": \"claude-DE-01\",\n        \"state\": \"active\",\n        \"adopted\": true,\n        \"external_id\": \"orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\"\n      },\n      \"created_at\": 1794924064,\n      \"started_at\": 1794924064,\n      \"completed_at\": null,\n      \"updated_at\": 1794924064,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_link\",\n          \"note\": \"PabloMoralesEscandon/dispatch-orca#7\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"workspace_adopt\",\n          \"note\": \"path=/work/workspaces/repo/claude-DE-01 branch=claude-DE-01 external=orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"assigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"started\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"start\",\n    \"changed\": true,\n    \"task\": \"DE-01\",\n    \"previous_state\": \"ready\",\n    \"new_state\": \"doing\",\n    \"targets\": [\n      {\n        \"task\": \"DE-01\",\n        \"previous_state\": \"ready\",\n        \"new_state\": \"doing\"\n      }\n    ],\n    \"newly_ready\": []\n  }\n}\n",
    "stderr": ""
  },
  "show_doing": {
    "argv": [
      "show",
      "DE-01",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"show\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 5,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 1,\n      \"ready\": 1,\n      \"blocked\": 2,\n      \"doing\": 1,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 1,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Say hello\",\n      \"description\": \"Add hello.txt with one line: hello.\",\n      \"group\": \"DE\",\n      \"state\": \"doing\",\n      \"stored_state\": \"doing\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": \"claude\",\n      \"started_by\": \"claude\",\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": {\n        \"repo\": \"PabloMoralesEscandon/dispatch-orca\",\n        \"number\": 7,\n        \"url\": \"https://github.com/PabloMoralesEscandon/dispatch-orca/issues/7\"\n      },\n      \"workspace\": {\n        \"id\": \"DE-01\",\n        \"actor\": \"claude\",\n        \"path\": \"/work/workspaces/repo/claude-DE-01\",\n        \"branch\": \"claude-DE-01\",\n        \"state\": \"active\",\n        \"adopted\": true,\n        \"external_id\": \"orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\"\n      },\n      \"created_at\": 1794924064,\n      \"started_at\": 1794924064,\n      \"completed_at\": null,\n      \"updated_at\": 1794924064,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_link\",\n          \"note\": \"PabloMoralesEscandon/dispatch-orca#7\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"workspace_adopt\",\n          \"note\": \"path=/work/workspaces/repo/claude-DE-01 branch=claude-DE-01 external=orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"assigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"started\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        }\n      ]\n    }\n  ],\n  \"warnings\": []\n}\n",
    "stderr": ""
  },
  "remove_doing": {
    "argv": [
      "workspace",
      "remove",
      "DE-01",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"workspace remove\",\n  \"error\": {\n    \"code\": \"invalid_state\",\n    \"message\": \"Workspace task DE-01 is doing; use --force to remove\",\n    \"task_id\": \"DE-01\"\n  }\n}\n"
  },
  "unassign": {
    "argv": [
      "unassign",
      "DE-01",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"unassign\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 5,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 1,\n      \"ready\": 2,\n      \"blocked\": 2,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 1,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Say hello\",\n      \"description\": \"Add hello.txt with one line: hello.\",\n      \"group\": \"DE\",\n      \"state\": \"ready\",\n      \"stored_state\": \"ready\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": {\n        \"repo\": \"PabloMoralesEscandon/dispatch-orca\",\n        \"number\": 7,\n        \"url\": \"https://github.com/PabloMoralesEscandon/dispatch-orca/issues/7\"\n      },\n      \"workspace\": {\n        \"id\": \"DE-01\",\n        \"actor\": \"claude\",\n        \"path\": \"/work/workspaces/repo/claude-DE-01\",\n        \"branch\": \"claude-DE-01\",\n        \"state\": \"active\",\n        \"adopted\": true,\n        \"external_id\": \"orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\"\n      },\n      \"created_at\": 1794924064,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794924064,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_link\",\n          \"note\": \"PabloMoralesEscandon/dispatch-orca#7\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"workspace_adopt\",\n          \"note\": \"path=/work/workspaces/repo/claude-DE-01 branch=claude-DE-01 external=orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"assigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"started\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"unassigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"unassign\",\n    \"changed\": true,\n    \"task\": \"DE-01\",\n    \"previous_state\": \"doing\",\n    \"new_state\": \"ready\",\n    \"targets\": [\n      {\n        \"task\": \"DE-01\",\n        \"previous_state\": \"doing\",\n        \"new_state\": \"ready\"\n      }\n    ],\n    \"newly_ready\": [\n      \"DE-01\"\n    ],\n    \"previous_assignee\": \"claude\"\n  }\n}\n",
    "stderr": ""
  },
  "unassign_not_assigned": {
    "argv": [
      "unassign",
      "DE-01",
      "--actor",
      "user",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"unassign\",\n  \"error\": {\n    \"code\": \"not_assigned\",\n    \"message\": \"Task DE-01 is not assigned\",\n    \"task_id\": \"DE-01\"\n  }\n}\n"
  },
  "remove": {
    "argv": [
      "workspace",
      "remove",
      "DE-01",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"workspace remove\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\"\n  },\n  \"query\": {\n    \"workspace\": \"DE-01\"\n  },\n  \"summary\": {\n    \"total\": 0,\n    \"returned\": 1,\n    \"active\": 0,\n    \"removed\": 0\n  },\n  \"workspaces\": [\n    {\n      \"id\": \"DE-01\",\n      \"task_id\": \"DE-01\",\n      \"task_state\": \"ready\",\n      \"actor\": \"claude\",\n      \"path\": \"/work/workspaces/repo/claude-DE-01\",\n      \"branch\": \"claude-DE-01\",\n      \"repo_path\": \"/work/board/repo\",\n      \"state\": \"removed\",\n      \"sequence_tasks\": [],\n      \"review_gate\": null,\n      \"adopted\": true,\n      \"external_id\": \"orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\",\n      \"created_at\": 1794924064,\n      \"updated_at\": 1794924064\n    }\n  ],\n  \"result\": {\n    \"action\": \"workspace_remove\",\n    \"changed\": true,\n    \"task\": \"DE-01\",\n    \"previous_state\": \"ready\",\n    \"new_state\": \"ready\",\n    \"targets\": [\n      {\n        \"task\": \"DE-01\",\n        \"previous_state\": \"ready\",\n        \"new_state\": \"ready\"\n      }\n    ],\n    \"newly_ready\": [],\n    \"workspace\": \"DE-01\",\n    \"force\": false,\n    \"worktree_deleted\": false\n  }\n}\n",
    "stderr": ""
  },
  "remove_missing": {
    "argv": [
      "workspace",
      "remove",
      "DE-01",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"workspace remove\",\n  \"error\": {\n    \"code\": \"workspace_not_found\",\n    \"message\": \"No workspace for DE-01\",\n    \"task_id\": null\n  }\n}\n"
  },
  "show_after_rollback": {
    "argv": [
      "show",
      "DE-01",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"show\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 5,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 1,\n      \"ready\": 2,\n      \"blocked\": 2,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Say hello\",\n      \"description\": \"Add hello.txt with one line: hello.\",\n      \"group\": \"DE\",\n      \"state\": \"ready\",\n      \"stored_state\": \"ready\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": {\n        \"repo\": \"PabloMoralesEscandon/dispatch-orca\",\n        \"number\": 7,\n        \"url\": \"https://github.com/PabloMoralesEscandon/dispatch-orca/issues/7\"\n      },\n      \"workspace\": null,\n      \"created_at\": 1794924064,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794924064,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_link\",\n          \"note\": \"PabloMoralesEscandon/dispatch-orca#7\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"workspace_adopt\",\n          \"note\": \"path=/work/workspaces/repo/claude-DE-01 branch=claude-DE-01 external=orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"assigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"started\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"unassigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        }\n      ]\n    }\n  ],\n  \"warnings\": []\n}\n",
    "stderr": ""
  },
  "adopt_sequence": {
    "argv": [
      "workspace",
      "adopt",
      "DE-03",
      "--actor",
      "claude",
      "--path",
      "/work/workspaces/repo/claude-DE-03",
      "--sequence",
      "--external",
      "orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-03",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"workspace adopt\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\"\n  },\n  \"query\": {\n    \"workspace\": \"DE-03\"\n  },\n  \"summary\": {\n    \"total\": 1,\n    \"returned\": 1,\n    \"active\": 1,\n    \"removed\": 0\n  },\n  \"workspaces\": [\n    {\n      \"id\": \"DE-03\",\n      \"task_id\": \"DE-03\",\n      \"task_state\": \"ready\",\n      \"actor\": \"claude\",\n      \"path\": \"/work/workspaces/repo/claude-DE-03\",\n      \"branch\": \"claude-DE-03\",\n      \"repo_path\": \"/work/board/repo\",\n      \"state\": \"active\",\n      \"sequence_tasks\": [\n        \"DE-03\",\n        \"DE-04\",\n        \"DE-05\"\n      ],\n      \"review_gate\": \"DE-05\",\n      \"adopted\": true,\n      \"external_id\": \"orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-03\",\n      \"created_at\": 1794924064,\n      \"updated_at\": 1794924064\n    }\n  ],\n  \"result\": {\n    \"action\": \"workspace_adopt\",\n    \"changed\": true,\n    \"task\": \"DE-03\",\n    \"previous_state\": \"ready\",\n    \"new_state\": \"ready\",\n    \"targets\": [\n      {\n        \"task\": \"DE-03\",\n        \"previous_state\": \"ready\",\n        \"new_state\": \"ready\"\n      }\n    ],\n    \"newly_ready\": [],\n    \"workspace\": \"DE-03\",\n    \"external_id\": \"orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-03\"\n  }\n}\n",
    "stderr": ""
  },
  "start_sequence": {
    "argv": [
      "start",
      "DE-03",
      "--actor",
      "claude",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"start\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-03\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 5,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 1,\n      \"ready\": 1,\n      \"blocked\": 2,\n      \"doing\": 1,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 1,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-03\",\n      \"title\": \"Seq A\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"doing\",\n      \"stored_state\": \"doing\",\n      \"requires_review\": false,\n      \"priority\": 0,\n      \"assigned_to\": \"claude\",\n      \"started_by\": \"claude\",\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [\n        \"DE-04\"\n      ],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": {\n        \"id\": \"DE-03\",\n        \"actor\": \"claude\",\n        \"path\": \"/work/workspaces/repo/claude-DE-03\",\n        \"branch\": \"claude-DE-03\",\n        \"state\": \"active\",\n        \"adopted\": true,\n        \"external_id\": \"orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-03\"\n      },\n      \"created_at\": 1794924064,\n      \"started_at\": 1794924064,\n      \"completed_at\": null,\n      \"updated_at\": 1794924064,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"workspace_adopt\",\n          \"note\": \"path=/work/workspaces/repo/claude-DE-03 branch=claude-DE-03 external=orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-03\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"assigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"started\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"start\",\n    \"changed\": true,\n    \"task\": \"DE-03\",\n    \"previous_state\": \"ready\",\n    \"new_state\": \"doing\",\n    \"targets\": [\n      {\n        \"task\": \"DE-03\",\n        \"previous_state\": \"ready\",\n        \"new_state\": \"doing\"\n      }\n    ],\n    \"newly_ready\": []\n  }\n}\n",
    "stderr": ""
  },
  "list_all": {
    "argv": [
      "list",
      "all",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"list\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": null,\n    \"group\": null,\n    \"include_done\": true,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 5,\n    \"returned\": 5,\n    \"states\": {\n      \"proposed\": 1,\n      \"ready\": 1,\n      \"blocked\": 2,\n      \"doing\": 1,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 1,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Say hello\",\n      \"description\": \"Add hello.txt with one line: hello.\",\n      \"group\": \"DE\",\n      \"state\": \"ready\",\n      \"stored_state\": \"ready\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": {\n        \"repo\": \"PabloMoralesEscandon/dispatch-orca\",\n        \"number\": 7,\n        \"url\": \"https://github.com/PabloMoralesEscandon/dispatch-orca/issues/7\"\n      },\n      \"workspace\": null,\n      \"created_at\": 1794924064,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794924064,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_link\",\n          \"note\": \"PabloMoralesEscandon/dispatch-orca#7\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"workspace_adopt\",\n          \"note\": \"path=/work/workspaces/repo/claude-DE-01 branch=claude-DE-01 external=orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"assigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"started\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"unassigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        }\n      ]\n    },\n    {\n      \"id\": \"DE-02\",\n      \"title\": \"Not ready yet\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"proposed\",\n      \"stored_state\": \"proposed\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794924064,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794924064,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        }\n      ]\n    },\n    {\n      \"id\": \"DE-03\",\n      \"title\": \"Seq A\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"doing\",\n      \"stored_state\": \"doing\",\n      \"requires_review\": false,\n      \"priority\": 0,\n      \"assigned_to\": \"claude\",\n      \"started_by\": \"claude\",\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [\n        \"DE-04\"\n      ],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": {\n        \"id\": \"DE-03\",\n        \"actor\": \"claude\",\n        \"path\": \"/work/workspaces/repo/claude-DE-03\",\n        \"branch\": \"claude-DE-03\",\n        \"state\": \"active\",\n        \"adopted\": true,\n        \"external_id\": \"orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-03\"\n      },\n      \"created_at\": 1794924064,\n      \"started_at\": 1794924064,\n      \"completed_at\": null,\n      \"updated_at\": 1794924064,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"workspace_adopt\",\n          \"note\": \"path=/work/workspaces/repo/claude-DE-03 branch=claude-DE-03 external=orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-03\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"assigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"started\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        }\n      ]\n    },\n    {\n      \"id\": \"DE-04\",\n      \"title\": \"Seq B\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"blocked\",\n      \"stored_state\": \"blocked\",\n      \"requires_review\": false,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [\n        \"DE-03\"\n      ],\n      \"blocked_by\": [\n        \"DE-03\"\n      ],\n      \"blocks\": [\n        \"DE-05\"\n      ],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": {\n        \"id\": \"DE-03\",\n        \"actor\": \"claude\",\n        \"path\": \"/work/workspaces/repo/claude-DE-03\",\n        \"branch\": \"claude-DE-03\",\n        \"state\": \"active\",\n        \"adopted\": true,\n        \"external_id\": \"orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-03\"\n      },\n      \"created_at\": 1794924064,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794924064,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        }\n      ]\n    },\n    {\n      \"id\": \"DE-05\",\n      \"title\": \"Seq C\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"blocked\",\n      \"stored_state\": \"blocked\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [\n        \"DE-04\"\n      ],\n      \"blocked_by\": [\n        \"DE-04\"\n      ],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": {\n        \"id\": \"DE-03\",\n        \"actor\": \"claude\",\n        \"path\": \"/work/workspaces/repo/claude-DE-03\",\n        \"branch\": \"claude-DE-03\",\n        \"state\": \"active\",\n        \"adopted\": true,\n        \"external_id\": \"orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-03\"\n      },\n      \"created_at\": 1794924064,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794924064,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        }\n      ]\n    }\n  ],\n  \"warnings\": []\n}\n",
    "stderr": ""
  },
  "status": {
    "argv": [
      "status",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"status\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": null,\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": [\n      \"ready\",\n      \"review\"\n    ]\n  },\n  \"summary\": {\n    \"total\": 5,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 1,\n      \"ready\": 1,\n      \"blocked\": 2,\n      \"doing\": 1,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 1,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Say hello\",\n      \"description\": \"Add hello.txt with one line: hello.\",\n      \"group\": \"DE\",\n      \"state\": \"ready\",\n      \"stored_state\": \"ready\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": {\n        \"repo\": \"PabloMoralesEscandon/dispatch-orca\",\n        \"number\": 7,\n        \"url\": \"https://github.com/PabloMoralesEscandon/dispatch-orca/issues/7\"\n      },\n      \"workspace\": null,\n      \"created_at\": 1794924064,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794924064,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_link\",\n          \"note\": \"PabloMoralesEscandon/dispatch-orca#7\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"workspace_adopt\",\n          \"note\": \"path=/work/workspaces/repo/claude-DE-01 branch=claude-DE-01 external=orca:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"assigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"claude\",\n          \"action\": \"started\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"unassigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794924064\n        }\n      ]\n    }\n  ],\n  \"warnings\": []\n}\n",
    "stderr": ""
  }
}

export const RUN_ORCA: Record<string, RecordedRun> = {
  "worktree_create_reference": {
    "argv": [
      "worktree",
      "create",
      "--repo",
      "id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf",
      "--name",
      "claude-DE-01",
      "--no-parent",
      "--reference",
      "https://github.com/acme/widgets/issues/7",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"d067a7e6-bbc9-4c13-9a9f-ab78b3ffbd08\",\n  \"ok\": true,\n  \"result\": {\n    \"worktree\": {\n      \"id\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\",\n      \"identity\": {\n        \"key\": \"wt2:local:5673bfa4-82b4-4d1c-bab0-3e7f725c23c6\",\n        \"executionHostId\": \"local\",\n        \"instanceId\": \"5673bfa4-82b4-4d1c-bab0-3e7f725c23c6\"\n      },\n      \"instanceId\": \"5673bfa4-82b4-4d1c-bab0-3e7f725c23c6\",\n      \"repoId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf\",\n      \"projectId\": \"repo:2095c085-d1ae-479e-b9f7-d66d2d4c40bf\",\n      \"hostId\": \"local\",\n      \"projectHostSetupId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf\",\n      \"creatorProvenance\": {\n        \"kind\": \"host\"\n      },\n      \"path\": \"/work/workspaces/repo/claude-DE-01\",\n      \"head\": \"6f9c5d7e9d15c37cbe3afd41c33781eafd103fdd\",\n      \"branch\": \"refs/heads/claude-DE-01\",\n      \"isBare\": false,\n      \"isMainWorktree\": false,\n      \"displayName\": \"claude-DE-01\",\n      \"displayNameMode\": \"fixed\",\n      \"comment\": \"\",\n      \"linkedIssue\": 7,\n      \"linkedPR\": null,\n      \"linkedLinearIssue\": null,\n      \"linkedLinearIssueWorkspaceId\": null,\n      \"linkedLinearIssueOrganizationUrlKey\": null,\n      \"linkedGitLabMR\": null,\n      \"linkedGitLabIssue\": null,\n      \"linkedBitbucketPR\": null,\n      \"linkedAzureDevOpsPR\": null,\n      \"linkedGiteaPR\": null,\n      \"linkedWorkItem\": null,\n      \"linkedItems\": [\n        {\n          \"provider\": \"github\",\n          \"type\": \"issue\",\n          \"number\": 7,\n          \"url\": \"https://github.com/acme/widgets/issues/7\"\n        }\n      ],\n      \"linkedTaskSourceContext\": null,\n      \"isArchived\": false,\n      \"isUnread\": false,\n      \"isPinned\": false,\n      \"sortOrder\": 1794923958919,\n      \"lastActivityAt\": 1794923958918,\n      \"createdAt\": 1794923958918,\n      \"cliProvenance\": {\n        \"kind\": \"created-by-cli\",\n        \"createdAt\": 1794923958739,\n        \"callerTerminalHandle\": \"term_481add60-9296-448d-a452-c2e0394c7abb\"\n      },\n      \"baseRef\": \"main\",\n      \"workspaceStatus\": \"in-progress\",\n      \"parentWorktreeId\": null,\n      \"childWorktreeIds\": [],\n      \"lineage\": null,\n      \"workspaceLineage\": null,\n      \"git\": {\n        \"path\": \"/work/workspaces/repo/claude-DE-01\",\n        \"head\": \"6f9c5d7e9d15c37cbe3afd41c33781eafd103fdd\",\n        \"branch\": \"refs/heads/claude-DE-01\",\n        \"isBare\": false,\n        \"isMainWorktree\": false\n      }\n    },\n    \"lineage\": null,\n    \"workspaceLineage\": null,\n    \"warnings\": [],\n    \"catalogVersion\": {\n      \"epoch\": \"d57a4b9c-d61e-41db-89f7-02b1230a9e97\",\n      \"sequence\": 91\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
    "stderr": ""
  },
  "reference_add": {
    "argv": [
      "reference",
      "add",
      "https://github.com/acme/widgets/issues/8",
      "--worktree",
      "id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"373332fc-1834-4d83-ab1d-451b2076462a\",\n  \"ok\": true,\n  \"result\": {\n    \"worktree\": {\n      \"id\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\",\n      \"identity\": {\n        \"key\": \"wt2:local:5673bfa4-82b4-4d1c-bab0-3e7f725c23c6\",\n        \"executionHostId\": \"local\",\n        \"instanceId\": \"5673bfa4-82b4-4d1c-bab0-3e7f725c23c6\"\n      },\n      \"instanceId\": \"5673bfa4-82b4-4d1c-bab0-3e7f725c23c6\",\n      \"repoId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf\",\n      \"projectId\": \"repo:2095c085-d1ae-479e-b9f7-d66d2d4c40bf\",\n      \"hostId\": \"local\",\n      \"projectHostSetupId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf\",\n      \"creatorProvenance\": {\n        \"kind\": \"host\"\n      },\n      \"path\": \"/work/workspaces/repo/claude-DE-01\",\n      \"head\": \"\",\n      \"branch\": \"\",\n      \"isBare\": false,\n      \"isMainWorktree\": false,\n      \"displayName\": \"claude-DE-01\",\n      \"displayNameMode\": \"fixed\",\n      \"comment\": \"\",\n      \"linkedIssue\": 7,\n      \"linkedPR\": null,\n      \"linkedLinearIssue\": null,\n      \"linkedLinearIssueWorkspaceId\": null,\n      \"linkedLinearIssueOrganizationUrlKey\": null,\n      \"linkedGitLabMR\": null,\n      \"linkedGitLabIssue\": null,\n      \"linkedBitbucketPR\": null,\n      \"linkedAzureDevOpsPR\": null,\n      \"linkedGiteaPR\": null,\n      \"linkedWorkItem\": null,\n      \"linkedItems\": [\n        {\n          \"provider\": \"github\",\n          \"type\": \"issue\",\n          \"number\": 7,\n          \"url\": \"https://github.com/acme/widgets/issues/7\"\n        },\n        {\n          \"provider\": \"github\",\n          \"type\": \"issue\",\n          \"number\": 8,\n          \"url\": \"https://github.com/acme/widgets/issues/8\"\n        }\n      ],\n      \"linkedTaskSourceContext\": null,\n      \"isArchived\": false,\n      \"isUnread\": false,\n      \"isPinned\": false,\n      \"sortOrder\": 1794902476135,\n      \"lastActivityAt\": 1794923958918,\n      \"createdAt\": 1794923958918,\n      \"cliProvenance\": {\n        \"kind\": \"created-by-cli\",\n        \"createdAt\": 1794923958739,\n        \"callerTerminalHandle\": \"term_481add60-9296-448d-a452-c2e0394c7abb\"\n      },\n      \"baseRef\": \"main\",\n      \"workspaceStatus\": \"in-progress\",\n      \"kind\": \"worktree\",\n      \"name\": \"claude-DE-01\",\n      \"repo\": \"do07-scratch\"\n    },\n    \"references\": [\n      {\n        \"provider\": \"github\",\n        \"type\": \"issue\",\n        \"number\": 7,\n        \"url\": \"https://github.com/acme/widgets/issues/7\",\n        \"key\": \"[\\\"github\\\",\\\"issue\\\",\\\"github.com\\\",\\\"/acme/widgets/issues/7\\\"]\",\n        \"selected\": true\n      },\n      {\n        \"provider\": \"github\",\n        \"type\": \"issue\",\n        \"number\": 8,\n        \"url\": \"https://github.com/acme/widgets/issues/8\",\n        \"key\": \"[\\\"github\\\",\\\"issue\\\",\\\"github.com\\\",\\\"/acme/widgets/issues/8\\\"]\",\n        \"selected\": false\n      }\n    ],\n    \"changes\": [\n      {\n        \"key\": \"[\\\"github\\\",\\\"issue\\\",\\\"github.com\\\",\\\"/acme/widgets/issues/8\\\"]\",\n        \"operation\": \"add\",\n        \"changed\": true\n      }\n    ]\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
    "stderr": ""
  },
  "reference_add_bad_worktree": {
    "argv": [
      "reference",
      "add",
      "https://github.com/acme/widgets/issues/8",
      "--worktree",
      "id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/nonexistent/x",
      "--json"
    ],
    "code": 1,
    "stdout": "{\n  \"id\": \"22553c64-1eb6-44d3-b0ce-1f58cc83b8fe\",\n  \"ok\": false,\n  \"error\": {\n    \"code\": \"selector_not_found\",\n    \"message\": \"selector_not_found\",\n    \"data\": {\n      \"selector\": \"id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/nonexistent/x\",\n      \"validSelectorForms\": [\n        \"id:<repo-id>::<absolute-path>\",\n        \"folder:<folder-id>\",\n        \"path:<absolute-path>\",\n        \"name:<display-name>\",\n        \"branch:<branch>\",\n        \"identity:<identity-key>\",\n        \"issue:<number>\",\n        \"current\",\n        \"active\"\n      ],\n      \"suggestions\": [],\n      \"nextSteps\": [\n        \"No Orca workspace matched the worktree selector \\\"id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/nonexistent/x\\\".\",\n        \"Valid selector forms: id:<repo-id>::<absolute-path>, folder:<folder-id>, path:<absolute-path>, name:<display-name>, branch:<branch>, identity:<identity-key>, issue:<number>, current, active.\",\n        \"List the exact values, folder workspaces included, with `orca worktree ps --json` (add `--environment <id>` for a workspace in another environment); a bare repository id is not a worktree id.\"\n      ]\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
    "stderr": ""
  },
  "worktree_create_bad_repo": {
    "argv": [
      "worktree",
      "create",
      "--repo",
      "id:00000000-0000-0000-0000-000000000000",
      "--name",
      "probe-DE-02",
      "--no-parent",
      "--json"
    ],
    "code": 1,
    "stdout": "{\n  \"id\": \"18c4104c-7b52-40b4-b595-82b8e09df504\",\n  \"ok\": false,\n  \"error\": {\n    \"code\": \"repo_not_found\",\n    \"message\": \"repo_not_found\"\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
    "stderr": ""
  },
  "terminal_close_unknown": {
    "argv": [
      "terminal",
      "close",
      "--terminal",
      "term_00000000-0000-0000-0000-000000000000",
      "--json"
    ],
    "code": 1,
    "stdout": "{\n  \"id\": \"d6ecec6b-7b57-4f59-999d-ccfe332dae93\",\n  \"ok\": false,\n  \"error\": {\n    \"code\": \"terminal_handle_stale\",\n    \"message\": \"terminal_handle_stale\",\n    \"data\": {\n      \"nextSteps\": [\n        \"Terminal handles belong to the Orca server that issued them. If this handle came from a paired server (for example `orca terminal list --environment <server>`), pass the same --environment <server> to this command.\"\n      ]\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
    "stderr": ""
  },
  "worktree_rm_dirty": {
    "argv": [
      "worktree",
      "rm",
      "--worktree",
      "id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01",
      "--delete-branch",
      "--json"
    ],
    "code": 1,
    "stdout": "{\n  \"id\": \"9e655e11-f1c7-42cc-bedd-08d231cad3fb\",\n  \"ok\": false,\n  \"error\": {\n    \"code\": \"runtime_error\",\n    \"message\": \"Failed to delete worktree at /work/workspaces/repo/claude-DE-01. ?? untracked.txt\"\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
    "stderr": ""
  },
  "worktree_rm": {
    "argv": [
      "worktree",
      "rm",
      "--worktree",
      "id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01",
      "--delete-branch",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"c10fdc22-2288-43f6-a405-beecb307dd8c\",\n  \"ok\": true,\n  \"result\": {\n    \"removed\": true,\n    \"catalogVersion\": {\n      \"epoch\": \"d57a4b9c-d61e-41db-89f7-02b1230a9e97\",\n      \"sequence\": 101\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
    "stderr": ""
  },
  "terminal_close_agent": {
    "argv": [
      "terminal",
      "close",
      "--terminal",
      "term_567f4a07-6976-4bb0-9e94-18eb922c8adb",
      "--json"
    ],
    "code": 1,
    "stdout": "{\n  \"id\": \"dc830ea6-f594-4884-9162-7e0e832a0510\",\n  \"ok\": false,\n  \"error\": {\n    \"code\": \"runtime_error\",\n    \"message\": \"tab_not_found\"\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
    "stderr": ""
  },
  "terminal_show_closed": {
    "argv": [
      "terminal",
      "show",
      "--terminal",
      "term_567f4a07-6976-4bb0-9e94-18eb922c8adb",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"c67639e7-95f1-4abe-9797-29bd5acb12e2\",\n  \"ok\": true,\n  \"result\": {\n    \"terminal\": {\n      \"handle\": \"term_567f4a07-6976-4bb0-9e94-18eb922c8adb\",\n      \"ptyId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01@@997f6fee\",\n      \"incarnationId\": \"a6521b54-8b22-4b5a-b154-0e82a4873857\",\n      \"orphaned\": true,\n      \"recordedPaneKey\": \"c7283a11-3cc7-425c-a47a-f7fcd9f13bec:f8c386c3-9137-4d86-ad57-5d1786882349\",\n      \"worktreeId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\",\n      \"worktreePath\": \"/work/workspaces/repo/claude-DE-01\",\n      \"branch\": \"refs/heads/claude-DE-01\",\n      \"tabId\": \"c7283a11-3cc7-425c-a47a-f7fcd9f13bec\",\n      \"leafId\": \"f8c386c3-9137-4d86-ad57-5d1786882349\",\n      \"title\": null,\n      \"connected\": false,\n      \"writable\": false,\n      \"lastOutputAt\": 1794924573035,\n      \"preview\": \"DE-01 % claude --plugin-dir '/Users/me/Library/Application Support/orca/claude-agent-view/20eea5f4c1ade8ebef3b/orca-agent-view' '--dangerously-skip-permissions'\\nBB\\nResume this session with:\\nclaude --resume 0d2f1372-44bd-42e7-a7cc-eb6bc2526cda\\nme@host claude-DE-01 %\",\n      \"exitCause\": {\n        \"kind\": \"operator_close\"\n      },\n      \"executionHostId\": \"local\",\n      \"paneRuntimeId\": -1,\n      \"rendererGraphEpoch\": 0\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
    "stderr": ""
  },
  "terminal_switch": {
    "argv": [
      "terminal",
      "switch",
      "--terminal",
      "term_567f4a07-6976-4bb0-9e94-18eb922c8adb",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"9d800109-d216-4f97-9c15-4af1a8ff15ed\",\n  \"ok\": true,\n  \"result\": {\n    \"focus\": {\n      \"handle\": \"term_567f4a07-6976-4bb0-9e94-18eb922c8adb\",\n      \"tabId\": \"28691112-b757-465e-90a4-25ec15e9d197\",\n      \"worktreeId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\",\n      \"navigated\": true\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
    "stderr": ""
  },
  "terminal_switch_stale": {
    "argv": [
      "terminal",
      "switch",
      "--terminal",
      "term_567f4a07-6976-4bb0-9e94-18eb922c8adb",
      "--json"
    ],
    "code": 1,
    "stdout": "{\n  \"id\": \"57d26de8-8c8e-44e4-a38b-51bbbfcc74b8\",\n  \"ok\": false,\n  \"error\": {\n    \"code\": \"terminal_handle_stale\",\n    \"message\": \"terminal_handle_stale\",\n    \"data\": {\n      \"nextSteps\": [\n        \"Terminal handles belong to the Orca server that issued them. If this handle came from a paired server (for example `orca terminal list --environment <server>`), pass the same --environment <server> to this command.\"\n      ]\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
    "stderr": ""
  },
  "worktree_create_agent": {
    "argv": [
      "worktree",
      "create",
      "--repo",
      "id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf",
      "--name",
      "claude-DE-01",
      "--no-parent",
      "--agent",
      "claude",
      "--surface",
      "terminal",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"1c195e22-d74f-4b4d-8a9d-49b899dbdac9\",\n  \"ok\": true,\n  \"result\": {\n    \"worktree\": {\n      \"id\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\",\n      \"identity\": {\n        \"key\": \"wt2:local:4a6e9ade-5624-4840-bd26-433ac9eae17c\",\n        \"executionHostId\": \"local\",\n        \"instanceId\": \"4a6e9ade-5624-4840-bd26-433ac9eae17c\"\n      },\n      \"instanceId\": \"4a6e9ade-5624-4840-bd26-433ac9eae17c\",\n      \"repoId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf\",\n      \"projectId\": \"repo:2095c085-d1ae-479e-b9f7-d66d2d4c40bf\",\n      \"hostId\": \"local\",\n      \"projectHostSetupId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf\",\n      \"creatorProvenance\": {\n        \"kind\": \"host\"\n      },\n      \"path\": \"/work/workspaces/repo/claude-DE-01\",\n      \"head\": \"0bb93bb92a12c873931a8f694bbc0b99d23672a4\",\n      \"branch\": \"refs/heads/claude-DE-01\",\n      \"isBare\": false,\n      \"isMainWorktree\": false,\n      \"displayName\": \"claude-DE-01\",\n      \"displayNameMode\": \"fixed\",\n      \"comment\": \"\",\n      \"linkedIssue\": null,\n      \"linkedPR\": null,\n      \"linkedLinearIssue\": null,\n      \"linkedLinearIssueWorkspaceId\": null,\n      \"linkedLinearIssueOrganizationUrlKey\": null,\n      \"linkedGitLabMR\": null,\n      \"linkedGitLabIssue\": null,\n      \"linkedBitbucketPR\": null,\n      \"linkedAzureDevOpsPR\": null,\n      \"linkedGiteaPR\": null,\n      \"linkedWorkItem\": null,\n      \"linkedTaskSourceContext\": null,\n      \"isArchived\": false,\n      \"isUnread\": false,\n      \"isPinned\": false,\n      \"sortOrder\": 1795638866522,\n      \"lastActivityAt\": 1795680648146,\n      \"createdAt\": 1795680648146,\n      \"createdWithAgent\": \"claude\",\n      \"cliProvenance\": {\n        \"kind\": \"created-by-cli\",\n        \"createdAt\": 1795680647318,\n        \"callerTerminalHandle\": \"term_10b910f8-9fb1-46e6-a467-a7dd160381a0\",\n        \"startupAgent\": \"claude\"\n      },\n      \"baseRef\": \"refs/remotes/origin/main\",\n      \"workspaceStatus\": \"in-progress\",\n      \"parentWorktreeId\": null,\n      \"childWorktreeIds\": [],\n      \"lineage\": null,\n      \"git\": {\n        \"path\": \"/work/workspaces/repo/claude-DE-01\",\n        \"head\": \"0bb93bb92a12c873931a8f694bbc0b99d23672a4\",\n        \"branch\": \"refs/heads/claude-DE-01\",\n        \"isBare\": false,\n        \"isMainWorktree\": false\n      },\n      \"linkedItems\": [],\n      \"workspaceLineage\": null\n    },\n    \"lineage\": null,\n    \"workspaceLineage\": null,\n    \"crossStoreLineage\": null,\n    \"launch\": {\n      \"outcome\": {\n        \"kind\": \"terminal\",\n        \"handle\": \"term_2f56262d-b95b-4973-b10e-299e564090d8\",\n        \"paneKey\": \"959a3e93-7d45-4853-8589-dee75c76b341:1c7ae5cb-8a04-456b-8082-238f5f42599f\"\n      },\n      \"worktreeId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\",\n      \"receipt\": {\n        \"mode\": \"terminal\",\n        \"preferred\": \"terminal\",\n        \"reason\": \"requested\",\n        \"detail\": \"Started a terminal agent, as requested.\"\n      },\n      \"operationId\": \"1795680647311-58cc16aac70a48269a5156b6fbd84a4d\"\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
    "stderr": ""
  },
  "worktree_create_unknown_agent": {
    "argv": [
      "worktree",
      "create",
      "--repo",
      "id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf",
      "--name",
      "nosuch-DE-01",
      "--no-parent",
      "--agent",
      "nosuchagent",
      "--surface",
      "terminal",
      "--json"
    ],
    "code": 1,
    "stdout": "{\n  \"id\": \"local\",\n  \"ok\": false,\n  \"error\": {\n    \"code\": \"invalid_argument\",\n    \"message\": \"Unknown TUI agent \\\"nosuchagent\\\"\"\n  },\n  \"_meta\": {\n    \"runtimeId\": null\n  }\n}\n",
    "stderr": ""
  },
  "terminal_send_brief": {
    "argv": [
      "terminal",
      "send",
      "--terminal",
      "term_2f56262d-b95b-4973-b10e-299e564090d8",
      "--text",
      "<text>",
      "--enter",
      "--wait-submit",
      "20",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"6e25592e-9b07-456a-9c02-f497a2905156\",\n  \"ok\": true,\n  \"result\": {\n    \"send\": {\n      \"handle\": \"term_2f56262d-b95b-4973-b10e-299e564090d8\",\n      \"accepted\": true,\n      \"bytesWritten\": 101,\n      \"prompt\": {\n        \"requestId\": \"e3a07e4d-4a16-4a93-92f5-1c784d1f49e5\",\n        \"stages\": [\n          \"input_accepted\",\n          \"turn_started\"\n        ],\n        \"provider\": \"claude\",\n        \"observation\": \"supported\",\n        \"processIncarnation\": \"dd91b39b-e454-467f-8c25-dac1f4b3d74a\",\n        \"generation\": 147,\n        \"baselineWorkingSequence\": 0,\n        \"baselineExplicitWorkingStartedAt\": null,\n        \"baselinePermissionSequence\": 0\n      }\n    },\n    \"mutation\": {\n      \"requestId\": \"e3a07e4d-4a16-4a93-92f5-1c784d1f49e5\",\n      \"replayed\": false\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
    "stderr": ""
  },
  "terminal_send_no_turn": {
    "argv": [
      "terminal",
      "send",
      "--terminal",
      "term_0f1c89bb-7d65-45d4-823e-2e9248f55c08",
      "--text",
      "<text>",
      "--enter",
      "--wait-submit",
      "2",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"2bb14b98-3285-4e15-abcb-0c1c7bf2dd1d\",\n  \"ok\": true,\n  \"result\": {\n    \"send\": {\n      \"handle\": \"term_0f1c89bb-7d65-45d4-823e-2e9248f55c08\",\n      \"accepted\": true,\n      \"bytesWritten\": 40,\n      \"prompt\": {\n        \"requestId\": \"a7f3d866-a620-476d-8baf-854096dd20d8\",\n        \"stages\": [\n          \"input_accepted\"\n        ],\n        \"provider\": \"claude\",\n        \"observation\": \"supported\",\n        \"processIncarnation\": \"621ca2c7-d3c9-4b96-8e56-e490e0dafb05\",\n        \"generation\": 169,\n        \"baselineWorkingSequence\": 2,\n        \"baselineExplicitWorkingStartedAt\": 1795680727252,\n        \"baselinePermissionSequence\": 0\n      }\n    },\n    \"mutation\": {\n      \"requestId\": \"a7f3d866-a620-476d-8baf-854096dd20d8\",\n      \"replayed\": false\n    },\n    \"warnings\": [\n      \"input was accepted, but no turn start was observed yet (a send without --wait-submit does not wait for one). Confirm delivery by reissuing the exact command with --retry-request a7f3d866-a620-476d-8baf-854096dd20d8 --wait-submit <seconds>; the same request ID observes this prompt instead of sending it again.\"\n    ]\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
    "stderr": ""
  },
  "terminal_send_blocked": {
    "argv": [
      "terminal",
      "send",
      "--terminal",
      "term_9acf27bb-1e22-4cad-849a-4009e81cee15",
      "--text",
      "<text>",
      "--enter",
      "--wait-submit",
      "25",
      "--json"
    ],
    "code": 1,
    "stdout": "{\n  \"id\": \"d3521253-1ed6-4122-a238-b7c0fba70b3c\",\n  \"ok\": false,\n  \"error\": {\n    \"code\": \"agent_prompt_blocked\",\n    \"message\": \"agent_prompt_blocked The agent is showing a permission or trust prompt; to answer it, send --text and --enter as separate commands. Terminal prompt request ID: d932a3da-f3e9-49c4-a4a7-deeea37db5f5. Re-issue the exact command with --retry-request d932a3da-f3e9-49c4-a4a7-deeea37db5f5 --wait-submit <seconds>; do not retry it without that ID.\",\n    \"data\": {\n      \"orchestrationRequestId\": \"d932a3da-f3e9-49c4-a4a7-deeea37db5f5\",\n      \"originalCommand\": [\n        \"orca\",\n        \"terminal\",\n        \"send\",\n        \"--terminal\",\n        \"term_9acf27bb-1e22-4cad-849a-4009e81cee15\",\n        \"--text\",\n        \"Reply with the single word ready and do nothing else.\",\n        \"--enter\",\n        \"--wait-submit\",\n        \"25\",\n        \"--json\"\n      ]\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
    "stderr": ""
  },
  "terminal_send_closed": {
    "argv": [
      "terminal",
      "send",
      "--terminal",
      "term_9acf27bb-1e22-4cad-849a-4009e81cee15",
      "--text",
      "<text>",
      "--enter",
      "--wait-submit",
      "2",
      "--json"
    ],
    "code": 1,
    "stdout": "{\n  \"id\": \"8c8b47d3-f920-4de0-8b28-85cf8b700358\",\n  \"ok\": false,\n  \"error\": {\n    \"code\": \"terminal_not_writable\",\n    \"message\": \"terminal_not_writable Terminal prompt request ID: 4cc82f01-c403-4280-b1ec-74c434a81217. Re-issue the exact command with --retry-request 4cc82f01-c403-4280-b1ec-74c434a81217 --wait-submit <seconds>; do not retry it without that ID.\",\n    \"data\": {\n      \"orchestrationRequestId\": \"4cc82f01-c403-4280-b1ec-74c434a81217\",\n      \"originalCommand\": [\n        \"orca\",\n        \"terminal\",\n        \"send\",\n        \"--terminal\",\n        \"term_9acf27bb-1e22-4cad-849a-4009e81cee15\",\n        \"--text\",\n        \"hi\",\n        \"--enter\",\n        \"--wait-submit\",\n        \"2\",\n        \"--json\"\n      ]\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
    "stderr": ""
  },
  "terminal_close_first_tab": {
    "argv": [
      "terminal",
      "close",
      "--terminal",
      "term_2f56262d-b95b-4973-b10e-299e564090d8",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"ae88d6e8-b546-4baf-8702-a7c3a2c69a03\",\n  \"ok\": true,\n  \"result\": {\n    \"close\": {\n      \"handle\": \"term_2f56262d-b95b-4973-b10e-299e564090d8\",\n      \"tabId\": \"959a3e93-7d45-4853-8589-dee75c76b341\",\n      \"ptyKilled\": true\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
    "stderr": ""
  },
  "terminal_show_live": {
    "argv": [
      "terminal",
      "show",
      "--terminal",
      "term_a0d99dc6-68e5-4663-be9b-4de13230cd64",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"e58c402c-22ca-4b6b-b27d-c9f594df5706\",\n  \"ok\": true,\n  \"result\": {\n    \"terminal\": {\n      \"handle\": \"term_a0d99dc6-68e5-4663-be9b-4de13230cd64\",\n      \"ptyId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01@@787c8797\",\n      \"incarnationId\": \"679cea67-6952-4350-8218-1a3f32851d3a\",\n      \"orphaned\": false,\n      \"worktreeId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\",\n      \"worktreePath\": \"/work/workspaces/repo/claude-DE-01\",\n      \"branch\": \"refs/heads/claude-DE-01\",\n      \"tabId\": \"542c3cef-3904-4122-b092-2804d4886618\",\n      \"leafId\": \"34bdcca5-9f6c-4cea-ad46-28667b97fdf1\",\n      \"title\": \"Terminal 1\",\n      \"connected\": true,\n      \"writable\": true,\n      \"lastOutputAt\": 1795680588289,\n      \"preview\": \"me@mac claude-DE-01 %\",\n      \"executionHostId\": \"local\",\n      \"paneRuntimeId\": -1,\n      \"rendererGraphEpoch\": 0,\n      \"agentWait\": null\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
    "stderr": ""
  }
}

export const WORKSPACE_HELP: { master: RecordedRun; old: RecordedRun } = {
  "master": {
    "argv": [
      "workspace",
      "--help"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "Usage: dispatch workspace create <task-id> --actor <name> [--repo <path>] [--dir <path>] [--branch <name>] [--sequence]\n       dispatch workspace adopt <task-id> --actor <name> --path <dir> [--branch <name>] [--sequence] [--external <tool>:<id>]\n       dispatch workspace list\n       dispatch workspace show <task-id-or-workspace>\n       dispatch workspace remove <task-id-or-workspace> [--force] [--delete-worktree]\n       dispatch workspace repair <task-id-or-workspace>\n       dispatch workspace prune [--done] [--stale] [--dry-run]\n"
  },
  "old": {
    "argv": [
      "workspace",
      "--help"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "Usage: dispatch workspace create <task-id> --actor <name> [--repo <path>] [--dir <path>] [--branch <name>] [--sequence]\n       dispatch workspace list\n       dispatch workspace show <task-id-or-workspace>\n       dispatch workspace remove <task-id-or-workspace> [--force]\n       dispatch workspace prune [--done] [--stale] [--dry-run]\n"
  }
}
