// Output recorded on 2026-11-17 from the real dispatch CLI, with the temporary root rewritten to /work
// (board /work/board, repo /work/board/repo with origin github.com/PabloMoralesEscandon/dispatch-orca).
// Issue links are Dispatch#1 (PR #9); the build is master's stack at 5d8f6e1 (issue-8-macos-goldens),
// run on one scratch board in the order listed, so each document shows the board as that command
// left it. `OLD_ISSUE_STDERR` is what the installed build (~/.local/bin/dispatch, before issue links) prints for the
// same flags. Tests and src/panel.check.ts use these; Orca never loads this file.
import type { RecordedRun } from './fixtures-actions.ts'

export const RECORDED_ISSUES: Record<string, RecordedRun> = {
  "group_add": {
    "argv": [
      "group",
      "add",
      "Development",
      "--prefix",
      "DE",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"group add\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": null,\n    \"group\": \"DE\",\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 0,\n    \"returned\": 0,\n    \"states\": {\n      \"proposed\": 0,\n      \"ready\": 0,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"group_add\",\n    \"changed\": true,\n    \"task\": null,\n    \"previous_state\": null,\n    \"new_state\": null,\n    \"targets\": [],\n    \"newly_ready\": [],\n    \"group\": \"DE\"\n  }\n}\n",
    "stderr": ""
  },
  "task_add": {
    "argv": [
      "task",
      "add",
      "DE",
      "Parse the board JSON",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"task add\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 1,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 1,\n      \"ready\": 0,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Parse the board JSON\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"proposed\",\n      \"stored_state\": \"proposed\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794922710,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794922710,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794922710\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"task_add\",\n    \"changed\": true,\n    \"task\": \"DE-01\",\n    \"previous_state\": null,\n    \"new_state\": \"proposed\",\n    \"targets\": [\n      {\n        \"task\": \"DE-01\",\n        \"previous_state\": null,\n        \"new_state\": \"proposed\"\n      }\n    ],\n    \"newly_ready\": []\n  }\n}\n",
    "stderr": ""
  },
  "task_add_issue": {
    "argv": [
      "task",
      "add",
      "DE",
      "Link issues from the panel",
      "--issue",
      "#6",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"task add\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-02\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 2,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 2,\n      \"ready\": 0,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-02\",\n      \"title\": \"Link issues from the panel\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"proposed\",\n      \"stored_state\": \"proposed\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": {\n        \"repo\": \"PabloMoralesEscandon/dispatch-orca\",\n        \"number\": 6,\n        \"url\": \"https://github.com/PabloMoralesEscandon/dispatch-orca/issues/6\"\n      },\n      \"workspace\": null,\n      \"created_at\": 1794922710,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794922710,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794922710\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_link\",\n          \"note\": \"PabloMoralesEscandon/dispatch-orca#6\",\n          \"timestamp\": 1794922710\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"task_add\",\n    \"changed\": true,\n    \"task\": \"DE-02\",\n    \"previous_state\": null,\n    \"new_state\": \"proposed\",\n    \"targets\": [\n      {\n        \"task\": \"DE-02\",\n        \"previous_state\": null,\n        \"new_state\": \"proposed\"\n      }\n    ],\n    \"newly_ready\": []\n  }\n}\n",
    "stderr": ""
  },
  "task_add_bad_issue": {
    "argv": [
      "task",
      "add",
      "DE",
      "Nowhere to link",
      "--issue",
      "issue six",
      "--actor",
      "user",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"task add\",\n  \"error\": {\n    \"code\": \"invalid_issue\",\n    \"message\": \"Invalid issue reference 'issue six'; use #123, 123, owner/repo#123 or https://github.com/owner/repo/issues/123\",\n    \"task_id\": null\n  }\n}\n"
  },
  "task_edit_link": {
    "argv": [
      "task",
      "edit",
      "DE-01",
      "--issue",
      "12",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"task edit\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 2,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 2,\n      \"ready\": 0,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Parse the board JSON\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"proposed\",\n      \"stored_state\": \"proposed\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": {\n        \"repo\": \"PabloMoralesEscandon/dispatch-orca\",\n        \"number\": 12,\n        \"url\": \"https://github.com/PabloMoralesEscandon/dispatch-orca/issues/12\"\n      },\n      \"workspace\": null,\n      \"created_at\": 1794922710,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794922710,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794922710\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_link\",\n          \"note\": \"PabloMoralesEscandon/dispatch-orca#12\",\n          \"timestamp\": 1794922710\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"task_edit\",\n    \"changed\": true,\n    \"task\": \"DE-01\",\n    \"previous_state\": \"proposed\",\n    \"new_state\": \"proposed\",\n    \"targets\": [\n      {\n        \"task\": \"DE-01\",\n        \"previous_state\": \"proposed\",\n        \"new_state\": \"proposed\"\n      }\n    ],\n    \"newly_ready\": []\n  }\n}\n",
    "stderr": ""
  },
  "task_edit_link_same": {
    "argv": [
      "task",
      "edit",
      "DE-01",
      "--issue",
      "PabloMoralesEscandon/dispatch-orca#12",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"task edit\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 2,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 2,\n      \"ready\": 0,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Parse the board JSON\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"proposed\",\n      \"stored_state\": \"proposed\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": {\n        \"repo\": \"PabloMoralesEscandon/dispatch-orca\",\n        \"number\": 12,\n        \"url\": \"https://github.com/PabloMoralesEscandon/dispatch-orca/issues/12\"\n      },\n      \"workspace\": null,\n      \"created_at\": 1794922710,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794922710,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794922710\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_link\",\n          \"note\": \"PabloMoralesEscandon/dispatch-orca#12\",\n          \"timestamp\": 1794922710\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"task_edit\",\n    \"changed\": false,\n    \"task\": \"DE-01\",\n    \"previous_state\": \"proposed\",\n    \"new_state\": \"proposed\",\n    \"targets\": [\n      {\n        \"task\": \"DE-01\",\n        \"previous_state\": \"proposed\",\n        \"new_state\": \"proposed\"\n      }\n    ],\n    \"newly_ready\": []\n  }\n}\n",
    "stderr": ""
  },
  "task_edit_relink": {
    "argv": [
      "task",
      "edit",
      "DE-01",
      "--issue",
      "https://github.com/acme/widgets/issues/7",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"task edit\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 2,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 2,\n      \"ready\": 0,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Parse the board JSON\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"proposed\",\n      \"stored_state\": \"proposed\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": {\n        \"repo\": \"acme/widgets\",\n        \"number\": 7,\n        \"url\": \"https://github.com/acme/widgets/issues/7\"\n      },\n      \"workspace\": null,\n      \"created_at\": 1794922710,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794922710,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794922710\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_link\",\n          \"note\": \"PabloMoralesEscandon/dispatch-orca#12\",\n          \"timestamp\": 1794922710\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_unlink\",\n          \"note\": \"PabloMoralesEscandon/dispatch-orca#12\",\n          \"timestamp\": 1794922710\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_link\",\n          \"note\": \"acme/widgets#7\",\n          \"timestamp\": 1794922710\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"task_edit\",\n    \"changed\": true,\n    \"task\": \"DE-01\",\n    \"previous_state\": \"proposed\",\n    \"new_state\": \"proposed\",\n    \"targets\": [\n      {\n        \"task\": \"DE-01\",\n        \"previous_state\": \"proposed\",\n        \"new_state\": \"proposed\"\n      }\n    ],\n    \"newly_ready\": []\n  }\n}\n",
    "stderr": ""
  },
  "task_edit_bad_issue": {
    "argv": [
      "task",
      "edit",
      "DE-01",
      "--issue",
      "https://github.com/acme/widgets/pull/7",
      "--actor",
      "user",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"task edit\",\n  \"error\": {\n    \"code\": \"invalid_issue\",\n    \"message\": \"Invalid issue reference 'https://github.com/acme/widgets/pull/7'; use #123, 123, owner/repo#123 or https://github.com/owner/repo/issues/123\",\n    \"task_id\": null\n  }\n}\n"
  },
  "task_edit_unlink": {
    "argv": [
      "task",
      "edit",
      "DE-01",
      "--clear-issue",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"task edit\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 2,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 2,\n      \"ready\": 0,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Parse the board JSON\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"proposed\",\n      \"stored_state\": \"proposed\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794922710,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794922710,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794922710\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_link\",\n          \"note\": \"PabloMoralesEscandon/dispatch-orca#12\",\n          \"timestamp\": 1794922710\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_unlink\",\n          \"note\": \"PabloMoralesEscandon/dispatch-orca#12\",\n          \"timestamp\": 1794922710\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_link\",\n          \"note\": \"acme/widgets#7\",\n          \"timestamp\": 1794922710\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_unlink\",\n          \"note\": \"acme/widgets#7\",\n          \"timestamp\": 1794922710\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"task_edit\",\n    \"changed\": true,\n    \"task\": \"DE-01\",\n    \"previous_state\": \"proposed\",\n    \"new_state\": \"proposed\",\n    \"targets\": [\n      {\n        \"task\": \"DE-01\",\n        \"previous_state\": \"proposed\",\n        \"new_state\": \"proposed\"\n      }\n    ],\n    \"newly_ready\": []\n  }\n}\n",
    "stderr": ""
  },
  "task_edit_unlink_none": {
    "argv": [
      "task",
      "edit",
      "DE-01",
      "--clear-issue",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"task edit\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 2,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 2,\n      \"ready\": 0,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Parse the board JSON\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"proposed\",\n      \"stored_state\": \"proposed\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794922710,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794922710,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794922710\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_link\",\n          \"note\": \"PabloMoralesEscandon/dispatch-orca#12\",\n          \"timestamp\": 1794922710\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_unlink\",\n          \"note\": \"PabloMoralesEscandon/dispatch-orca#12\",\n          \"timestamp\": 1794922710\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_link\",\n          \"note\": \"acme/widgets#7\",\n          \"timestamp\": 1794922710\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_unlink\",\n          \"note\": \"acme/widgets#7\",\n          \"timestamp\": 1794922710\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"task_edit\",\n    \"changed\": false,\n    \"task\": \"DE-01\",\n    \"previous_state\": \"proposed\",\n    \"new_state\": \"proposed\",\n    \"targets\": [\n      {\n        \"task\": \"DE-01\",\n        \"previous_state\": \"proposed\",\n        \"new_state\": \"proposed\"\n      }\n    ],\n    \"newly_ready\": []\n  }\n}\n",
    "stderr": ""
  },
  "task_edit_unresolvable": {
    "argv": [
      "task",
      "edit",
      "DE-01",
      "--issue",
      "#5",
      "--actor",
      "user",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"task edit\",\n  \"error\": {\n    \"code\": \"issue_unresolvable\",\n    \"message\": \"Cannot resolve issue #5: the board repo has no origin remote; use owner/repo#5\",\n    \"task_id\": null\n  }\n}\n"
  },
  "task_edit_link_url": {
    "argv": [
      "task",
      "edit",
      "DE-01",
      "--issue",
      "https://github.com/PabloMoralesEscandon/dispatch-orca/issues/4",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"task edit\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 2,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 2,\n      \"ready\": 0,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Parse the board JSON\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"proposed\",\n      \"stored_state\": \"proposed\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": {\n        \"repo\": \"PabloMoralesEscandon/dispatch-orca\",\n        \"number\": 4,\n        \"url\": \"https://github.com/PabloMoralesEscandon/dispatch-orca/issues/4\"\n      },\n      \"workspace\": null,\n      \"created_at\": 1794922710,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794922710,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794922710\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_link\",\n          \"note\": \"PabloMoralesEscandon/dispatch-orca#12\",\n          \"timestamp\": 1794922710\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_unlink\",\n          \"note\": \"PabloMoralesEscandon/dispatch-orca#12\",\n          \"timestamp\": 1794922710\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_link\",\n          \"note\": \"acme/widgets#7\",\n          \"timestamp\": 1794922710\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_unlink\",\n          \"note\": \"acme/widgets#7\",\n          \"timestamp\": 1794922710\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"issue_link\",\n          \"note\": \"PabloMoralesEscandon/dispatch-orca#4\",\n          \"timestamp\": 1794922710\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"task_edit\",\n    \"changed\": true,\n    \"task\": \"DE-01\",\n    \"previous_state\": \"proposed\",\n    \"new_state\": \"proposed\",\n    \"targets\": [\n      {\n        \"task\": \"DE-01\",\n        \"previous_state\": \"proposed\",\n        \"new_state\": \"proposed\"\n      }\n    ],\n    \"newly_ready\": []\n  }\n}\n",
    "stderr": ""
  }
}

/** `dispatch show DE-02 --json`: a proposed task created with `--issue #6`, so it links PabloMoralesEscandon/dispatch-orca#6. */
export const SHOW_ISSUE = {
  "schema_version": 1,
  "command": "show",
  "board": {
    "name": "Dispatch",
    "repo_path": "/work/board/repo",
    "groups": [
      {
        "id": "DE",
        "name": "Development",
        "prefix": "DE",
        "description": ""
      }
    ]
  },
  "query": {
    "task_id": "DE-02",
    "group": null,
    "include_done": null,
    "states": []
  },
  "summary": {
    "total": 2,
    "returned": 1,
    "states": {
      "proposed": 2,
      "ready": 0,
      "blocked": 0,
      "doing": 0,
      "review": 0,
      "done": 0,
      "paused": 0
    },
    "agents": {
      "enabled": 0,
      "archived": 0,
      "with_current_task": 0
    },
    "workspaces": {
      "active": 0,
      "removed": 0
    }
  },
  "tasks": [
    {
      "id": "DE-02",
      "title": "Link issues from the panel",
      "description": "",
      "group": "DE",
      "state": "proposed",
      "stored_state": "proposed",
      "requires_review": true,
      "priority": 0,
      "assigned_to": null,
      "started_by": null,
      "completed_by": null,
      "depends_on": [],
      "blocked_by": [],
      "blocks": [],
      "commits": [],
      "issue": {
        "repo": "PabloMoralesEscandon/dispatch-orca",
        "number": 6,
        "url": "https://github.com/PabloMoralesEscandon/dispatch-orca/issues/6"
      },
      "workspace": null,
      "created_at": 1794922710,
      "started_at": null,
      "completed_at": null,
      "updated_at": 1794922710,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794922710
        },
        {
          "actor": "user",
          "action": "issue_link",
          "note": "PabloMoralesEscandon/dispatch-orca#6",
          "timestamp": 1794922710
        }
      ]
    }
  ],
  "warnings": []
}

/** `dispatch list all --json` at the end: DE-01 links #4 (after a link, relink to acme/widgets#7, unlink and a URL link), DE-02 links #6. */
export const LIST_ISSUE = {
  "schema_version": 1,
  "command": "list",
  "board": {
    "name": "Dispatch",
    "repo_path": "/work/board/repo",
    "groups": [
      {
        "id": "DE",
        "name": "Development",
        "prefix": "DE",
        "description": ""
      }
    ]
  },
  "query": {
    "task_id": null,
    "group": null,
    "include_done": true,
    "states": []
  },
  "summary": {
    "total": 2,
    "returned": 2,
    "states": {
      "proposed": 2,
      "ready": 0,
      "blocked": 0,
      "doing": 0,
      "review": 0,
      "done": 0,
      "paused": 0
    },
    "agents": {
      "enabled": 0,
      "archived": 0,
      "with_current_task": 0
    },
    "workspaces": {
      "active": 0,
      "removed": 0
    }
  },
  "tasks": [
    {
      "id": "DE-01",
      "title": "Parse the board JSON",
      "description": "",
      "group": "DE",
      "state": "proposed",
      "stored_state": "proposed",
      "requires_review": true,
      "priority": 0,
      "assigned_to": null,
      "started_by": null,
      "completed_by": null,
      "depends_on": [],
      "blocked_by": [],
      "blocks": [],
      "commits": [],
      "issue": {
        "repo": "PabloMoralesEscandon/dispatch-orca",
        "number": 4,
        "url": "https://github.com/PabloMoralesEscandon/dispatch-orca/issues/4"
      },
      "workspace": null,
      "created_at": 1794922710,
      "started_at": null,
      "completed_at": null,
      "updated_at": 1794922710,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794922710
        },
        {
          "actor": "user",
          "action": "issue_link",
          "note": "PabloMoralesEscandon/dispatch-orca#12",
          "timestamp": 1794922710
        },
        {
          "actor": "user",
          "action": "issue_unlink",
          "note": "PabloMoralesEscandon/dispatch-orca#12",
          "timestamp": 1794922710
        },
        {
          "actor": "user",
          "action": "issue_link",
          "note": "acme/widgets#7",
          "timestamp": 1794922710
        },
        {
          "actor": "user",
          "action": "issue_unlink",
          "note": "acme/widgets#7",
          "timestamp": 1794922710
        },
        {
          "actor": "user",
          "action": "issue_link",
          "note": "PabloMoralesEscandon/dispatch-orca#4",
          "timestamp": 1794922710
        }
      ]
    },
    {
      "id": "DE-02",
      "title": "Link issues from the panel",
      "description": "",
      "group": "DE",
      "state": "proposed",
      "stored_state": "proposed",
      "requires_review": true,
      "priority": 0,
      "assigned_to": null,
      "started_by": null,
      "completed_by": null,
      "depends_on": [],
      "blocked_by": [],
      "blocks": [],
      "commits": [],
      "issue": {
        "repo": "PabloMoralesEscandon/dispatch-orca",
        "number": 6,
        "url": "https://github.com/PabloMoralesEscandon/dispatch-orca/issues/6"
      },
      "workspace": null,
      "created_at": 1794922710,
      "started_at": null,
      "completed_at": null,
      "updated_at": 1794922710,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794922710
        },
        {
          "actor": "user",
          "action": "issue_link",
          "note": "PabloMoralesEscandon/dispatch-orca#6",
          "timestamp": 1794922710
        }
      ]
    }
  ],
  "warnings": []
}

/** `dispatch status --json` of the same board. */
export const STATUS_ISSUE = {
  "schema_version": 1,
  "command": "status",
  "board": {
    "name": "Dispatch",
    "repo_path": "/work/board/repo",
    "groups": [
      {
        "id": "DE",
        "name": "Development",
        "prefix": "DE",
        "description": ""
      }
    ]
  },
  "query": {
    "task_id": null,
    "group": null,
    "include_done": null,
    "states": [
      "ready",
      "review"
    ]
  },
  "summary": {
    "total": 2,
    "returned": 0,
    "states": {
      "proposed": 2,
      "ready": 0,
      "blocked": 0,
      "doing": 0,
      "review": 0,
      "done": 0,
      "paused": 0
    },
    "agents": {
      "enabled": 0,
      "archived": 0,
      "with_current_task": 0
    },
    "workspaces": {
      "active": 0,
      "removed": 0
    }
  },
  "tasks": [],
  "warnings": []
}

/** stderr of the installed dispatch (before issue links) for the issue flags; each exits 1 and changes nothing. */
export const OLD_ISSUE_STDERR: Record<string, string> = {
  "task_edit_issue": "Unknown task edit option: --issue\n",
  "task_edit_clear": "Unknown task edit option: --clear-issue\n",
  "task_add_issue": "Unknown task option: --issue\n"
}
