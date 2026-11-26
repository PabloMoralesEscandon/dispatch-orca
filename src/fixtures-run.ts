// Output recorded on 2026-11-17 for "Run with agent" (DO-07, ADR 0010). Tests use these; Orca never
// loads this file.
// - RUN_DISPATCH: Dispatch master (6cf4823, built into a temp dir) on one scratch board, in the order
//   listed, so each document shows the board as that command left it. The temporary root is rewritten
//   to /work (board /work/board, repo /work/board/repo with origin github.com/PabloMoralesEscandon/
//   dispatch-orca, worktrees /work/workspaces/repo/<agent>-<task>). The --external ids were given in
//   that /work form.
// - RUN_ORCA: Orca 1.4.256 on a scratch repo registered for the test and removed afterwards. Paths are
//   rewritten to the same layout, the home directory to /Users/me, the repo id to this repo's, and the
//   scratch names (probe-DE-01, claude-LV-01) to claude-DE-01. `agent_launch`, `terminal_close_agent` and
//   `terminal_show_closed` come from the one real agent launched by the plugin's worker (claude, a
//   one-line task); its --prompt is shown as <brief>. Everything else launched no agent.
// - RUN_ORCA.terminal_switch and terminal_switch_stale (AG-10): Orca 1.4.256 on 2026-11-25, switching
//   to a live terminal and to an unknown handle; handle and worktree rewritten to claude-DE-01's.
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
  "agent_launch_unknown_agent": {
    "argv": [
      "agent",
      "launch",
      "--agent",
      "nosuchagent",
      "--surface",
      "terminal",
      "--worktree",
      "id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01",
      "--prompt",
      "<brief>",
      "--json"
    ],
    "code": 1,
    "stdout": "{\n  \"id\": \"local\",\n  \"ok\": false,\n  \"error\": {\n    \"code\": \"invalid_argument\",\n    \"message\": \"Unknown TUI agent \\\"nosuchagent\\\"\"\n  },\n  \"_meta\": {\n    \"runtimeId\": null\n  }\n}\n",
    "stderr": ""
  },
  "agent_launch_bad_worktree": {
    "argv": [
      "agent",
      "launch",
      "--agent",
      "claude",
      "--surface",
      "terminal",
      "--worktree",
      "id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/nonexistent/x",
      "--prompt",
      "<brief>",
      "--json"
    ],
    "code": 1,
    "stdout": "{\n  \"id\": \"72421c5a-3e67-41f2-97bb-a71b48ea36f9\",\n  \"ok\": false,\n  \"error\": {\n    \"code\": \"selector_not_found\",\n    \"message\": \"selector_not_found\",\n    \"data\": {\n      \"selector\": \"id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/nonexistent/x\",\n      \"validSelectorForms\": [\n        \"id:<repo-id>::<absolute-path>\",\n        \"folder:<folder-id>\",\n        \"path:<absolute-path>\",\n        \"name:<display-name>\",\n        \"branch:<branch>\",\n        \"identity:<identity-key>\",\n        \"issue:<number>\",\n        \"current\",\n        \"active\"\n      ],\n      \"suggestions\": [],\n      \"nextSteps\": [\n        \"No Orca workspace matched the worktree selector \\\"id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/nonexistent/x\\\".\",\n        \"Valid selector forms: id:<repo-id>::<absolute-path>, folder:<folder-id>, path:<absolute-path>, name:<display-name>, branch:<branch>, identity:<identity-key>, issue:<number>, current, active.\",\n        \"List the exact values, folder workspaces included, with `orca worktree ps --json` (add `--environment <id>` for a workspace in another environment); a bare repository id is not a worktree id.\"\n      ]\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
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
  "agent_launch": {
    "argv": [
      "agent",
      "launch",
      "--agent",
      "claude",
      "--surface",
      "terminal",
      "--worktree",
      "id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01",
      "--prompt",
      "<brief>",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"7de20250-fa4c-4f57-96d6-1c1f40e1c2a2\",\n  \"ok\": true,\n  \"result\": {\n    \"outcome\": {\n      \"kind\": \"terminal\",\n      \"handle\": \"term_567f4a07-6976-4bb0-9e94-18eb922c8adb\",\n      \"paneKey\": \"c7283a11-3cc7-425c-a47a-f7fcd9f13bec:f8c386c3-9137-4d86-ad57-5d1786882349\"\n    },\n    \"worktreeId\": \"2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/workspaces/repo/claude-DE-01\",\n    \"receipt\": {\n      \"mode\": \"terminal\",\n      \"preferred\": \"terminal\",\n      \"reason\": \"requested\",\n      \"detail\": \"Started a terminal agent, as requested.\"\n    },\n    \"prompt\": {\n      \"delivery\": \"submit\",\n      \"outcome\": \"handed-to-terminal\"\n    },\n    \"placement\": {\n      \"groupId\": \"504aafc5-283d-440e-a221-4ed47dc51311\"\n    },\n    \"operationId\": \"1794924554271-e062c865d102475eb6c8caf188da0e63\"\n  },\n  \"_meta\": {\n    \"runtimeId\": \"b17e2d3c-724a-45c3-ba34-7c4b19df4f4d\"\n  }\n}\n",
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
