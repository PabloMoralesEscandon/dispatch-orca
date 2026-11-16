// Output recorded on 2026-11-16 from the real dispatch CLI, with the temporary root rewritten to /work
// (board /work/board, repo /work/board/repo). Mutations come from the JSON-mutation build
// (PabloMoralesEscandon/Dispatch#10, branch issue-3-json-mutations at 264425a), run on one scratch
// board in the order listed, so each document shows the board as that command left it. `OLD_STDERR`
// is what the installed build (ba42f53, before #10) prints for the same commands with --json: it
// refuses every one with exit 1 and leaves the board alone. Tests use these; Orca never loads this file.

/** One recorded run: argv as given (the cwd was the board), exit code, stdout and stderr verbatim. */
export type RecordedRun = { argv: string[]; code: number; stdout: string; stderr: string }

export const RECORDED: Record<string, RecordedRun> = {
  "group_add": {
    "argv": [
      "group",
      "add",
      "Development",
      "--prefix",
      "DE",
      "--description",
      "Core work",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"group add\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": null,\n    \"group\": \"DE\",\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 0,\n    \"returned\": 0,\n    \"states\": {\n      \"proposed\": 0,\n      \"ready\": 0,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"group_add\",\n    \"changed\": true,\n    \"task\": null,\n    \"previous_state\": null,\n    \"new_state\": null,\n    \"targets\": [],\n    \"newly_ready\": [],\n    \"group\": \"DE\"\n  }\n}\n",
    "stderr": ""
  },
  "group_add_docs": {
    "argv": [
      "group",
      "add",
      "Docs",
      "--prefix",
      "DO",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"group add\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": null,\n    \"group\": \"DO\",\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 0,\n    \"returned\": 0,\n    \"states\": {\n      \"proposed\": 0,\n      \"ready\": 0,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"group_add\",\n    \"changed\": true,\n    \"task\": null,\n    \"previous_state\": null,\n    \"new_state\": null,\n    \"targets\": [],\n    \"newly_ready\": [],\n    \"group\": \"DO\"\n  }\n}\n",
    "stderr": ""
  },
  "group_add_exists": {
    "argv": [
      "group",
      "add",
      "Development",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"group add\",\n  \"error\": {\n    \"code\": \"group_exists\",\n    \"message\": \"Could not add group 'Development'\",\n    \"task_id\": null\n  }\n}\n"
  },
  "task_add": {
    "argv": [
      "task",
      "add",
      "DE",
      "Parse the board JSON",
      "--description",
      "Read list all --json",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"task add\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 1,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 1,\n      \"ready\": 0,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Parse the board JSON\",\n      \"description\": \"Read list all --json\",\n      \"group\": \"DE\",\n      \"state\": \"proposed\",\n      \"stored_state\": \"proposed\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"task_add\",\n    \"changed\": true,\n    \"task\": \"DE-01\",\n    \"previous_state\": null,\n    \"new_state\": \"proposed\",\n    \"targets\": [\n      {\n        \"task\": \"DE-01\",\n        \"previous_state\": null,\n        \"new_state\": \"proposed\"\n      }\n    ],\n    \"newly_ready\": []\n  }\n}\n",
    "stderr": ""
  },
  "task_add_2": {
    "argv": [
      "task",
      "add",
      "DE",
      "Group tasks by group",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"task add\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-02\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 2,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 2,\n      \"ready\": 0,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-02\",\n      \"title\": \"Group tasks by group\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"proposed\",\n      \"stored_state\": \"proposed\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"task_add\",\n    \"changed\": true,\n    \"task\": \"DE-02\",\n    \"previous_state\": null,\n    \"new_state\": \"proposed\",\n    \"targets\": [\n      {\n        \"task\": \"DE-02\",\n        \"previous_state\": null,\n        \"new_state\": \"proposed\"\n      }\n    ],\n    \"newly_ready\": []\n  }\n}\n",
    "stderr": ""
  },
  "task_add_3": {
    "argv": [
      "task",
      "add",
      "DE",
      "Watch dispatch.json",
      "--no-review",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"task add\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-03\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 3,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 3,\n      \"ready\": 0,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-03\",\n      \"title\": \"Watch dispatch.json\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"proposed\",\n      \"stored_state\": \"proposed\",\n      \"requires_review\": false,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"task_add\",\n    \"changed\": true,\n    \"task\": \"DE-03\",\n    \"previous_state\": null,\n    \"new_state\": \"proposed\",\n    \"targets\": [\n      {\n        \"task\": \"DE-03\",\n        \"previous_state\": null,\n        \"new_state\": \"proposed\"\n      }\n    ],\n    \"newly_ready\": []\n  }\n}\n",
    "stderr": ""
  },
  "task_add_4": {
    "argv": [
      "task",
      "add",
      "DO",
      "Write the ADR",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"task add\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DO-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 4,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 4,\n      \"ready\": 0,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DO-01\",\n      \"title\": \"Write the ADR\",\n      \"description\": \"\",\n      \"group\": \"DO\",\n      \"state\": \"proposed\",\n      \"stored_state\": \"proposed\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"task_add\",\n    \"changed\": true,\n    \"task\": \"DO-01\",\n    \"previous_state\": null,\n    \"new_state\": \"proposed\",\n    \"targets\": [\n      {\n        \"task\": \"DO-01\",\n        \"previous_state\": null,\n        \"new_state\": \"proposed\"\n      }\n    ],\n    \"newly_ready\": []\n  }\n}\n",
    "stderr": ""
  },
  "task_add_bad_title": {
    "argv": [
      "task",
      "add",
      "DE",
      "DE-09 Fix it",
      "--actor",
      "user",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"task add\",\n  \"error\": {\n    \"code\": \"invalid_title\",\n    \"message\": \"Task titles should not include Dispatch IDs; use a human-readable title without a prefix like DE-01\",\n    \"task_id\": null\n  }\n}\n"
  },
  "task_add_no_group": {
    "argv": [
      "task",
      "add",
      "ZZ",
      "Nowhere",
      "--actor",
      "user",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"task add\",\n  \"error\": {\n    \"code\": \"group_not_found\",\n    \"message\": \"Could not add task 'Nowhere' to group 'ZZ'\",\n    \"task_id\": null\n  }\n}\n"
  },
  "dep_add": {
    "argv": [
      "dep",
      "add",
      "DE-01",
      "DE-02",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"dep add\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-02\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 4,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 4,\n      \"ready\": 0,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-02\",\n      \"title\": \"Group tasks by group\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"proposed\",\n      \"stored_state\": \"proposed\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [\n        \"DE-01\"\n      ],\n      \"blocked_by\": [\n        \"DE-01\"\n      ],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"dependency_add\",\n    \"changed\": true,\n    \"task\": \"DE-02\",\n    \"previous_state\": \"proposed\",\n    \"new_state\": \"proposed\",\n    \"targets\": [\n      {\n        \"task\": \"DE-02\",\n        \"previous_state\": \"proposed\",\n        \"new_state\": \"proposed\"\n      }\n    ],\n    \"newly_ready\": [],\n    \"dependency\": \"DE-01\",\n    \"dependent\": \"DE-02\"\n  }\n}\n",
    "stderr": ""
  },
  "dep_add_cycle": {
    "argv": [
      "dep",
      "add",
      "DE-02",
      "DE-01",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"dep add\",\n  \"error\": {\n    \"code\": \"dependency_cycle\",\n    \"message\": \"Could not add dependency DE-02 -> DE-01 (DE-01 depends on DE-02)\",\n    \"task_id\": \"DE-01\"\n  }\n}\n"
  },
  "dep_add_again": {
    "argv": [
      "dep",
      "add",
      "DE-01",
      "DE-02",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"dep add\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-02\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 4,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 4,\n      \"ready\": 0,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-02\",\n      \"title\": \"Group tasks by group\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"proposed\",\n      \"stored_state\": \"proposed\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [\n        \"DE-01\"\n      ],\n      \"blocked_by\": [\n        \"DE-01\"\n      ],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"dependency_add\",\n    \"changed\": false,\n    \"task\": \"DE-02\",\n    \"previous_state\": \"proposed\",\n    \"new_state\": \"proposed\",\n    \"targets\": [\n      {\n        \"task\": \"DE-02\",\n        \"previous_state\": \"proposed\",\n        \"new_state\": \"proposed\"\n      }\n    ],\n    \"newly_ready\": [],\n    \"dependency\": \"DE-01\",\n    \"dependent\": \"DE-02\"\n  }\n}\n",
    "stderr": ""
  },
  "dep_add_3": {
    "argv": [
      "dep",
      "add",
      "DE-03",
      "DO-01",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"dep add\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DO-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 4,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 4,\n      \"ready\": 0,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DO-01\",\n      \"title\": \"Write the ADR\",\n      \"description\": \"\",\n      \"group\": \"DO\",\n      \"state\": \"proposed\",\n      \"stored_state\": \"proposed\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [\n        \"DE-03\"\n      ],\n      \"blocked_by\": [\n        \"DE-03\"\n      ],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"dependency_add\",\n    \"changed\": true,\n    \"task\": \"DO-01\",\n    \"previous_state\": \"proposed\",\n    \"new_state\": \"proposed\",\n    \"targets\": [\n      {\n        \"task\": \"DO-01\",\n        \"previous_state\": \"proposed\",\n        \"new_state\": \"proposed\"\n      }\n    ],\n    \"newly_ready\": [],\n    \"dependency\": \"DE-03\",\n    \"dependent\": \"DO-01\"\n  }\n}\n",
    "stderr": ""
  },
  "dep_remove": {
    "argv": [
      "dep",
      "remove",
      "DE-03",
      "DO-01",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"dep remove\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DO-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 4,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 4,\n      \"ready\": 0,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DO-01\",\n      \"title\": \"Write the ADR\",\n      \"description\": \"\",\n      \"group\": \"DO\",\n      \"state\": \"proposed\",\n      \"stored_state\": \"proposed\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"dependency_remove\",\n    \"changed\": true,\n    \"task\": \"DO-01\",\n    \"previous_state\": \"proposed\",\n    \"new_state\": \"proposed\",\n    \"targets\": [\n      {\n        \"task\": \"DO-01\",\n        \"previous_state\": \"proposed\",\n        \"new_state\": \"proposed\"\n      }\n    ],\n    \"newly_ready\": [],\n    \"dependency\": \"DE-03\",\n    \"dependent\": \"DO-01\"\n  }\n}\n",
    "stderr": ""
  },
  "dep_remove_missing": {
    "argv": [
      "dep",
      "remove",
      "DE-03",
      "DO-01",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"dep remove\",\n  \"error\": {\n    \"code\": \"dependency_not_found\",\n    \"message\": \"Could not remove dependency DE-03 -> DO-01 (DO-01 depends on DE-03)\",\n    \"task_id\": \"DO-01\"\n  }\n}\n"
  },
  "ready": {
    "argv": [
      "ready",
      "DE-01",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"ready\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 4,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 3,\n      \"ready\": 1,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Parse the board JSON\",\n      \"description\": \"Read list all --json\",\n      \"group\": \"DE\",\n      \"state\": \"ready\",\n      \"stored_state\": \"ready\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [\n        \"DE-02\"\n      ],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"ready\",\n    \"changed\": true,\n    \"task\": \"DE-01\",\n    \"previous_state\": \"proposed\",\n    \"new_state\": \"ready\",\n    \"targets\": [\n      {\n        \"task\": \"DE-01\",\n        \"previous_state\": \"proposed\",\n        \"new_state\": \"ready\"\n      }\n    ],\n    \"newly_ready\": [\n      \"DE-01\"\n    ]\n  }\n}\n",
    "stderr": ""
  },
  "ready_no_review": {
    "argv": [
      "ready",
      "DE-02",
      "--actor",
      "user",
      "--no-review",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"ready\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-02\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 4,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 2,\n      \"ready\": 1,\n      \"blocked\": 1,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-02\",\n      \"title\": \"Group tasks by group\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"blocked\",\n      \"stored_state\": \"blocked\",\n      \"requires_review\": false,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [\n        \"DE-01\"\n      ],\n      \"blocked_by\": [\n        \"DE-01\"\n      ],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"ready\",\n    \"changed\": true,\n    \"task\": \"DE-02\",\n    \"previous_state\": \"proposed\",\n    \"new_state\": \"blocked\",\n    \"targets\": [\n      {\n        \"task\": \"DE-02\",\n        \"previous_state\": \"proposed\",\n        \"new_state\": \"blocked\"\n      }\n    ],\n    \"newly_ready\": []\n  }\n}\n",
    "stderr": ""
  },
  "start_blocked": {
    "argv": [
      "start",
      "DE-02",
      "--actor",
      "user",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"start\",\n  \"error\": {\n    \"code\": \"invalid_state\",\n    \"message\": \"Cannot start DE-02: task is blocked, not ready\",\n    \"task_id\": \"DE-02\"\n  }\n}\n"
  },
  "start": {
    "argv": [
      "start",
      "DE-01",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"start\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 4,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 2,\n      \"ready\": 0,\n      \"blocked\": 1,\n      \"doing\": 1,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Parse the board JSON\",\n      \"description\": \"Read list all --json\",\n      \"group\": \"DE\",\n      \"state\": \"doing\",\n      \"stored_state\": \"doing\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": \"user\",\n      \"started_by\": \"user\",\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [\n        \"DE-02\"\n      ],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": 1794837111,\n      \"completed_at\": null,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"assigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"started\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"start\",\n    \"changed\": true,\n    \"task\": \"DE-01\",\n    \"previous_state\": \"ready\",\n    \"new_state\": \"doing\",\n    \"targets\": [\n      {\n        \"task\": \"DE-01\",\n        \"previous_state\": \"ready\",\n        \"new_state\": \"doing\"\n      }\n    ],\n    \"newly_ready\": []\n  }\n}\n",
    "stderr": ""
  },
  "start_assigned": {
    "argv": [
      "start",
      "DE-01",
      "--actor",
      "user",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"start\",\n  \"error\": {\n    \"code\": \"invalid_state\",\n    \"message\": \"Cannot start DE-01: task is doing, not ready\",\n    \"task_id\": \"DE-01\"\n  }\n}\n"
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
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"unassign\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 4,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 2,\n      \"ready\": 1,\n      \"blocked\": 1,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Parse the board JSON\",\n      \"description\": \"Read list all --json\",\n      \"group\": \"DE\",\n      \"state\": \"ready\",\n      \"stored_state\": \"ready\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [\n        \"DE-02\"\n      ],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"assigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"started\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"unassigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"unassign\",\n    \"changed\": true,\n    \"task\": \"DE-01\",\n    \"previous_state\": \"doing\",\n    \"new_state\": \"ready\",\n    \"targets\": [\n      {\n        \"task\": \"DE-01\",\n        \"previous_state\": \"doing\",\n        \"new_state\": \"ready\"\n      }\n    ],\n    \"newly_ready\": [\n      \"DE-01\"\n    ],\n    \"previous_assignee\": \"user\"\n  }\n}\n",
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
  "start_again": {
    "argv": [
      "start",
      "DE-01",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"start\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 4,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 2,\n      \"ready\": 0,\n      \"blocked\": 1,\n      \"doing\": 1,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Parse the board JSON\",\n      \"description\": \"Read list all --json\",\n      \"group\": \"DE\",\n      \"state\": \"doing\",\n      \"stored_state\": \"doing\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": \"user\",\n      \"started_by\": \"user\",\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [\n        \"DE-02\"\n      ],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": 1794837111,\n      \"completed_at\": null,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"assigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"started\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"unassigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"assigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"started\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"start\",\n    \"changed\": true,\n    \"task\": \"DE-01\",\n    \"previous_state\": \"ready\",\n    \"new_state\": \"doing\",\n    \"targets\": [\n      {\n        \"task\": \"DE-01\",\n        \"previous_state\": \"ready\",\n        \"new_state\": \"doing\"\n      }\n    ],\n    \"newly_ready\": []\n  }\n}\n",
    "stderr": ""
  },
  "finish": {
    "argv": [
      "finish",
      "DE-01",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"finish\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 4,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 2,\n      \"ready\": 0,\n      \"blocked\": 1,\n      \"doing\": 0,\n      \"review\": 1,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Parse the board JSON\",\n      \"description\": \"Read list all --json\",\n      \"group\": \"DE\",\n      \"state\": \"review\",\n      \"stored_state\": \"review\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": \"user\",\n      \"completed_by\": \"user\",\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [\n        \"DE-02\"\n      ],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": 1794837111,\n      \"completed_at\": 1794837111,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"assigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"started\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"unassigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"assigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"started\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"finished\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"finish\",\n    \"changed\": true,\n    \"task\": \"DE-01\",\n    \"previous_state\": \"doing\",\n    \"new_state\": \"review\",\n    \"targets\": [\n      {\n        \"task\": \"DE-01\",\n        \"previous_state\": \"doing\",\n        \"new_state\": \"review\"\n      }\n    ],\n    \"newly_ready\": [],\n    \"review_required\": true\n  }\n}\n",
    "stderr": ""
  },
  "finish_not_doing": {
    "argv": [
      "finish",
      "DE-01",
      "--actor",
      "user",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"finish\",\n  \"error\": {\n    \"code\": \"invalid_state\",\n    \"message\": \"Could not finish DE-01\",\n    \"task_id\": \"DE-01\"\n  }\n}\n"
  },
  "review": {
    "argv": [
      "review",
      "DE-01",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"review\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 4,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 2,\n      \"ready\": 1,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 1,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Parse the board JSON\",\n      \"description\": \"Read list all --json\",\n      \"group\": \"DE\",\n      \"state\": \"done\",\n      \"stored_state\": \"done\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": \"user\",\n      \"completed_by\": \"user\",\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [\n        \"DE-02\"\n      ],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": 1794837111,\n      \"completed_at\": 1794837111,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"assigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"started\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"unassigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"assigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"started\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"finished\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"reviewed\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"review\",\n    \"changed\": true,\n    \"task\": \"DE-01\",\n    \"previous_state\": \"review\",\n    \"new_state\": \"done\",\n    \"targets\": [\n      {\n        \"task\": \"DE-01\",\n        \"previous_state\": \"review\",\n        \"new_state\": \"done\"\n      }\n    ],\n    \"newly_ready\": [\n      \"DE-02\"\n    ]\n  }\n}\n",
    "stderr": ""
  },
  "review_not_review": {
    "argv": [
      "review",
      "DE-01",
      "--actor",
      "user",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"review\",\n  \"error\": {\n    \"code\": \"invalid_state\",\n    \"message\": \"Could not review DE-01\",\n    \"task_id\": \"DE-01\"\n  }\n}\n"
  },
  "group_ready": {
    "argv": [
      "group",
      "ready",
      "DO",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"group ready\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DO-01\",\n    \"group\": \"DO\",\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 4,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 1,\n      \"ready\": 2,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 1,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DO-01\",\n      \"title\": \"Write the ADR\",\n      \"description\": \"\",\n      \"group\": \"DO\",\n      \"state\": \"ready\",\n      \"stored_state\": \"ready\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"group_ready\",\n    \"changed\": true,\n    \"task\": \"DO-01\",\n    \"previous_state\": \"proposed\",\n    \"new_state\": \"ready\",\n    \"targets\": [\n      {\n        \"task\": \"DO-01\",\n        \"previous_state\": \"proposed\",\n        \"new_state\": \"ready\"\n      }\n    ],\n    \"newly_ready\": [\n      \"DO-01\"\n    ],\n    \"group\": \"DO\",\n    \"no_review\": false\n  }\n}\n",
    "stderr": ""
  },
  "group_ready_no_review": {
    "argv": [
      "group",
      "ready",
      "DO",
      "--actor",
      "user",
      "--no-review",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"group ready\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DO-01\",\n    \"group\": \"DO\",\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 4,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 1,\n      \"ready\": 2,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 1,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DO-01\",\n      \"title\": \"Write the ADR\",\n      \"description\": \"\",\n      \"group\": \"DO\",\n      \"state\": \"ready\",\n      \"stored_state\": \"ready\",\n      \"requires_review\": false,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"group_ready\",\n    \"changed\": true,\n    \"task\": \"DO-01\",\n    \"previous_state\": \"ready\",\n    \"new_state\": \"ready\",\n    \"targets\": [\n      {\n        \"task\": \"DO-01\",\n        \"previous_state\": \"ready\",\n        \"new_state\": \"ready\"\n      }\n    ],\n    \"newly_ready\": [],\n    \"group\": \"DO\",\n    \"no_review\": true\n  }\n}\n",
    "stderr": ""
  },
  "group_ready_noop": {
    "argv": [
      "group",
      "ready",
      "DO",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"group ready\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": null,\n    \"group\": \"DO\",\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 4,\n    \"returned\": 0,\n    \"states\": {\n      \"proposed\": 1,\n      \"ready\": 2,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 1,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"group_ready\",\n    \"changed\": false,\n    \"task\": null,\n    \"previous_state\": null,\n    \"new_state\": null,\n    \"targets\": [],\n    \"newly_ready\": [],\n    \"group\": \"DO\",\n    \"no_review\": false\n  }\n}\n",
    "stderr": ""
  },
  "group_ready_missing": {
    "argv": [
      "group",
      "ready",
      "ZZ",
      "--actor",
      "user",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"group ready\",\n  \"error\": {\n    \"code\": \"group_not_found\",\n    \"message\": \"No group with id, prefix, or name ZZ\",\n    \"task_id\": null\n  }\n}\n"
  },
  "task_edit": {
    "argv": [
      "task",
      "edit",
      "DO-01",
      "--title",
      "Write the ADRs",
      "--description",
      "One record per decision",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"task edit\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DO-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 4,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 1,\n      \"ready\": 2,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 1,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DO-01\",\n      \"title\": \"Write the ADRs\",\n      \"description\": \"One record per decision\",\n      \"group\": \"DO\",\n      \"state\": \"ready\",\n      \"stored_state\": \"ready\",\n      \"requires_review\": false,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"edited\",\n          \"note\": \"title and description\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"task_edit\",\n    \"changed\": true,\n    \"task\": \"DO-01\",\n    \"previous_state\": \"ready\",\n    \"new_state\": \"ready\",\n    \"targets\": [\n      {\n        \"task\": \"DO-01\",\n        \"previous_state\": \"ready\",\n        \"new_state\": \"ready\"\n      }\n    ],\n    \"newly_ready\": []\n  }\n}\n",
    "stderr": ""
  },
  "task_edit_missing": {
    "argv": [
      "task",
      "edit",
      "DE-99",
      "--title",
      "x",
      "--actor",
      "user",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"task edit\",\n  \"error\": {\n    \"code\": \"task_not_found\",\n    \"message\": \"No task with id DE-99\",\n    \"task_id\": \"DE-99\"\n  }\n}\n"
  },
  "task_move": {
    "argv": [
      "task",
      "move",
      "DE-03",
      "DO",
      "--actor",
      "user",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"task move\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-03\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 4,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 1,\n      \"ready\": 2,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 1,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-03\",\n      \"title\": \"Watch dispatch.json\",\n      \"description\": \"\",\n      \"group\": \"DO\",\n      \"state\": \"proposed\",\n      \"stored_state\": \"proposed\",\n      \"requires_review\": false,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"moved\",\n          \"note\": \"from DE to DO\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"task_move\",\n    \"changed\": true,\n    \"task\": \"DE-03\",\n    \"previous_state\": \"proposed\",\n    \"new_state\": \"proposed\",\n    \"targets\": [\n      {\n        \"task\": \"DE-03\",\n        \"previous_state\": \"proposed\",\n        \"new_state\": \"proposed\"\n      }\n    ],\n    \"newly_ready\": [],\n    \"from_group\": \"DE\",\n    \"to_group\": \"DO\"\n  }\n}\n",
    "stderr": ""
  },
  "task_move_same": {
    "argv": [
      "task",
      "move",
      "DE-03",
      "DO",
      "--actor",
      "user",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"task move\",\n  \"error\": {\n    \"code\": \"already_in_group\",\n    \"message\": \"Task DE-03 already belongs to group DO\",\n    \"task_id\": \"DE-03\"\n  }\n}\n"
  },
  "show": {
    "argv": [
      "show",
      "DE-02",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"show\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-02\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 4,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 1,\n      \"ready\": 2,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 1,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-02\",\n      \"title\": \"Group tasks by group\",\n      \"description\": \"\",\n      \"group\": \"DE\",\n      \"state\": \"ready\",\n      \"stored_state\": \"ready\",\n      \"requires_review\": false,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": null,\n      \"completed_by\": null,\n      \"depends_on\": [\n        \"DE-01\"\n      ],\n      \"blocked_by\": [],\n      \"blocks\": [],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": null,\n      \"completed_at\": null,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": []\n}\n",
    "stderr": ""
  },
  "show_done": {
    "argv": [
      "show",
      "DE-01",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"show\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 4,\n    \"returned\": 1,\n    \"states\": {\n      \"proposed\": 1,\n      \"ready\": 2,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 1,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [\n    {\n      \"id\": \"DE-01\",\n      \"title\": \"Parse the board JSON\",\n      \"description\": \"Read list all --json\",\n      \"group\": \"DE\",\n      \"state\": \"done\",\n      \"stored_state\": \"done\",\n      \"requires_review\": true,\n      \"priority\": 0,\n      \"assigned_to\": null,\n      \"started_by\": \"user\",\n      \"completed_by\": \"user\",\n      \"depends_on\": [],\n      \"blocked_by\": [],\n      \"blocks\": [\n        \"DE-02\"\n      ],\n      \"commits\": [],\n      \"issue\": null,\n      \"workspace\": null,\n      \"created_at\": 1794837111,\n      \"started_at\": 1794837111,\n      \"completed_at\": 1794837111,\n      \"updated_at\": 1794837111,\n      \"history\": [\n        {\n          \"actor\": \"user\",\n          \"action\": \"created\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"ready\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"assigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"started\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"unassigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"assigned\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"started\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"finished\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        },\n        {\n          \"actor\": \"user\",\n          \"action\": \"reviewed\",\n          \"note\": \"\",\n          \"timestamp\": 1794837111\n        }\n      ]\n    }\n  ],\n  \"warnings\": []\n}\n",
    "stderr": ""
  },
  "show_missing": {
    "argv": [
      "show",
      "DE-99",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "No task with id DE-99\n"
  },
  "task_delete_dependents": {
    "argv": [
      "task",
      "delete",
      "DE-01",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"task delete\",\n  \"error\": {\n    \"code\": \"has_dependents\",\n    \"message\": \"Could not delete DE-01 (task may have dependents; use --force)\",\n    \"task_id\": \"DE-01\"\n  }\n}\n"
  },
  "task_delete_force": {
    "argv": [
      "task",
      "delete",
      "DE-01",
      "--force",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"task delete\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-01\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 3,\n    \"returned\": 0,\n    \"states\": {\n      \"proposed\": 1,\n      \"ready\": 2,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"task_delete\",\n    \"changed\": true,\n    \"task\": \"DE-01\",\n    \"previous_state\": \"done\",\n    \"new_state\": null,\n    \"targets\": [\n      {\n        \"task\": \"DE-01\",\n        \"previous_state\": \"done\",\n        \"new_state\": null\n      }\n    ],\n    \"newly_ready\": [],\n    \"force\": true\n  }\n}\n",
    "stderr": ""
  },
  "task_delete": {
    "argv": [
      "task",
      "delete",
      "DE-03",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"task delete\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\",\n    \"groups\": [\n      {\n        \"id\": \"DE\",\n        \"name\": \"Development\",\n        \"prefix\": \"DE\",\n        \"description\": \"Core work\"\n      },\n      {\n        \"id\": \"DO\",\n        \"name\": \"Docs\",\n        \"prefix\": \"DO\",\n        \"description\": \"\"\n      }\n    ]\n  },\n  \"query\": {\n    \"task_id\": \"DE-03\",\n    \"group\": null,\n    \"include_done\": null,\n    \"states\": []\n  },\n  \"summary\": {\n    \"total\": 2,\n    \"returned\": 0,\n    \"states\": {\n      \"proposed\": 0,\n      \"ready\": 2,\n      \"blocked\": 0,\n      \"doing\": 0,\n      \"review\": 0,\n      \"done\": 0,\n      \"paused\": 0\n    },\n    \"agents\": {\n      \"enabled\": 0,\n      \"archived\": 0,\n      \"with_current_task\": 0\n    },\n    \"workspaces\": {\n      \"active\": 0,\n      \"removed\": 0\n    }\n  },\n  \"tasks\": [],\n  \"warnings\": [],\n  \"result\": {\n    \"action\": \"task_delete\",\n    \"changed\": true,\n    \"task\": \"DE-03\",\n    \"previous_state\": \"proposed\",\n    \"new_state\": null,\n    \"targets\": [\n      {\n        \"task\": \"DE-03\",\n        \"previous_state\": \"proposed\",\n        \"new_state\": null\n      }\n    ],\n    \"newly_ready\": [],\n    \"force\": false\n  }\n}\n",
    "stderr": ""
  },
  "task_delete_missing": {
    "argv": [
      "task",
      "delete",
      "DE-03",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"task delete\",\n  \"error\": {\n    \"code\": \"task_not_found\",\n    \"message\": \"Could not delete DE-03 (task may have dependents; use --force)\",\n    \"task_id\": \"DE-03\"\n  }\n}\n"
  },
  "start_locked": {
    "argv": [
      "start",
      "DE-02",
      "--actor",
      "user",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"start\",\n  \"error\": {\n    \"code\": \"board_locked\",\n    \"message\": \"Dispatch board is locked by another process; retry shortly.\",\n    \"task_id\": null\n  }\n}\n"
  }
}

/** `dispatch show DE-02 --json` (issue-3-json-mutations build): doing for claude in a workspace, a dependency, a dependent, two commits and a linked issue. */
export const SHOW_RICH = {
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
        "description": "Core work"
      },
      {
        "id": "DO",
        "name": "Docs",
        "prefix": "DO",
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
    "total": 3,
    "returned": 1,
    "states": {
      "proposed": 0,
      "ready": 0,
      "blocked": 1,
      "doing": 1,
      "review": 0,
      "done": 1,
      "paused": 0
    },
    "agents": {
      "enabled": 0,
      "archived": 0,
      "with_current_task": 0
    },
    "workspaces": {
      "active": 1,
      "removed": 0
    }
  },
  "tasks": [
    {
      "id": "DE-02",
      "title": "Task inspector",
      "description": "Show the task's description, dependencies and dependents, blockers, commits, history and workspace. Lifecycle actions run dispatch with --json and actor user.",
      "group": "DE",
      "state": "doing",
      "stored_state": "doing",
      "requires_review": true,
      "priority": 0,
      "assigned_to": "claude",
      "started_by": "claude",
      "completed_by": null,
      "depends_on": [
        "DE-01"
      ],
      "blocked_by": [],
      "blocks": [
        "DO-01"
      ],
      "commits": [
        "3f2c9a1",
        "9b07e4d"
      ],
      "issue": {
        "repo": "PabloMoralesEscandon/dispatch-orca",
        "number": 5,
        "url": "https://github.com/PabloMoralesEscandon/dispatch-orca/issues/5"
      },
      "workspace": {
        "id": "DE-02",
        "actor": "claude",
        "path": "/work/board/repo-agent-claude-DE-02",
        "branch": "agent/claude/DE-02",
        "state": "active"
      },
      "created_at": 1794837191,
      "started_at": 1794837196,
      "completed_at": null,
      "updated_at": 1794837196,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794837191
        },
        {
          "actor": "user",
          "action": "issue_link",
          "note": "PabloMoralesEscandon/dispatch-orca#5",
          "timestamp": 1794837191
        },
        {
          "actor": "user",
          "action": "ready",
          "note": "",
          "timestamp": 1794837191
        },
        {
          "actor": "user",
          "action": "commit",
          "note": "3f2c9a1",
          "timestamp": 1794837191
        },
        {
          "actor": "user",
          "action": "commit",
          "note": "9b07e4d",
          "timestamp": 1794837191
        },
        {
          "actor": "claude",
          "action": "assigned",
          "note": "",
          "timestamp": 1794837196
        },
        {
          "actor": "claude",
          "action": "started",
          "note": "",
          "timestamp": 1794837196
        }
      ]
    }
  ],
  "warnings": []
}

/** stderr of the installed dispatch (ba42f53) for each mutation run with --json; every one exits 1. */
export const OLD_STDERR: Record<string, string> = {
  "group_add": "Unknown group option: --json\n",
  "group_ready": "Unknown group ready option: --json\n",
  "task_add": "Unknown task option: --json\n",
  "task_edit": "Unknown task edit option: --json\n",
  "task_move": "Unknown task move option: --json\n",
  "task_delete": "Unknown task delete option: --json\n",
  "dep": "Usage: dispatch dep add <dependency-id> <dependent-id>\n       dispatch dep remove <dependency-id> <dependent-id>\nExample: dispatch dep add DE-01 DE-02 means DE-02 depends on DE-01\n",
  "ready": "--json is only valid when listing ready tasks\n",
  "start": "Usage: dispatch start <id> --actor <name>\n",
  "finish": "Usage: dispatch finish <id> --actor <name>\n",
  "review": "Usage: dispatch review <id> [<id> ...] [--actor <name>]\n",
  "unassign": "Usage: dispatch unassign <id> --actor <name>\n"
}

/** `dispatch list all --json` of the board SHOW_RICH comes from: DE-01 done (codex), DE-02 doing (claude), DO-01 blocked on DE-02. */
export const LIST_RICH = {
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
        "description": "Core work"
      },
      {
        "id": "DO",
        "name": "Docs",
        "prefix": "DO",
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
    "total": 3,
    "returned": 3,
    "states": {
      "proposed": 0,
      "ready": 0,
      "blocked": 1,
      "doing": 1,
      "review": 0,
      "done": 1,
      "paused": 0
    },
    "agents": {
      "enabled": 0,
      "archived": 0,
      "with_current_task": 0
    },
    "workspaces": {
      "active": 1,
      "removed": 0
    }
  },
  "tasks": [
    {
      "id": "DE-01",
      "title": "Read the board",
      "description": "",
      "group": "DE",
      "state": "done",
      "stored_state": "done",
      "requires_review": true,
      "priority": 0,
      "assigned_to": null,
      "started_by": "codex",
      "completed_by": "codex",
      "depends_on": [],
      "blocked_by": [],
      "blocks": [
        "DE-02"
      ],
      "commits": [],
      "issue": null,
      "workspace": null,
      "created_at": 1794837191,
      "started_at": 1794837191,
      "completed_at": 1794837191,
      "updated_at": 1794837191,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794837191
        },
        {
          "actor": "user",
          "action": "ready",
          "note": "",
          "timestamp": 1794837191
        },
        {
          "actor": "codex",
          "action": "assigned",
          "note": "",
          "timestamp": 1794837191
        },
        {
          "actor": "codex",
          "action": "started",
          "note": "",
          "timestamp": 1794837191
        },
        {
          "actor": "codex",
          "action": "finished",
          "note": "",
          "timestamp": 1794837191
        },
        {
          "actor": "user",
          "action": "reviewed",
          "note": "",
          "timestamp": 1794837191
        }
      ]
    },
    {
      "id": "DE-02",
      "title": "Task inspector",
      "description": "Show the task's description, dependencies and dependents, blockers, commits, history and workspace. Lifecycle actions run dispatch with --json and actor user.",
      "group": "DE",
      "state": "doing",
      "stored_state": "doing",
      "requires_review": true,
      "priority": 0,
      "assigned_to": "claude",
      "started_by": "claude",
      "completed_by": null,
      "depends_on": [
        "DE-01"
      ],
      "blocked_by": [],
      "blocks": [
        "DO-01"
      ],
      "commits": [
        "3f2c9a1",
        "9b07e4d"
      ],
      "issue": {
        "repo": "PabloMoralesEscandon/dispatch-orca",
        "number": 5,
        "url": "https://github.com/PabloMoralesEscandon/dispatch-orca/issues/5"
      },
      "workspace": {
        "id": "DE-02",
        "actor": "claude",
        "path": "/work/board/repo-agent-claude-DE-02",
        "branch": "agent/claude/DE-02",
        "state": "active"
      },
      "created_at": 1794837191,
      "started_at": 1794837196,
      "completed_at": null,
      "updated_at": 1794837196,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794837191
        },
        {
          "actor": "user",
          "action": "issue_link",
          "note": "PabloMoralesEscandon/dispatch-orca#5",
          "timestamp": 1794837191
        },
        {
          "actor": "user",
          "action": "ready",
          "note": "",
          "timestamp": 1794837191
        },
        {
          "actor": "user",
          "action": "commit",
          "note": "3f2c9a1",
          "timestamp": 1794837191
        },
        {
          "actor": "user",
          "action": "commit",
          "note": "9b07e4d",
          "timestamp": 1794837191
        },
        {
          "actor": "claude",
          "action": "assigned",
          "note": "",
          "timestamp": 1794837196
        },
        {
          "actor": "claude",
          "action": "started",
          "note": "",
          "timestamp": 1794837196
        }
      ]
    },
    {
      "id": "DO-01",
      "title": "Document the inspector",
      "description": "",
      "group": "DO",
      "state": "blocked",
      "stored_state": "blocked",
      "requires_review": true,
      "priority": 0,
      "assigned_to": null,
      "started_by": null,
      "completed_by": null,
      "depends_on": [
        "DE-02"
      ],
      "blocked_by": [
        "DE-02"
      ],
      "blocks": [],
      "commits": [],
      "issue": null,
      "workspace": null,
      "created_at": 1794837191,
      "started_at": null,
      "completed_at": null,
      "updated_at": 1794837191,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794837191
        },
        {
          "actor": "user",
          "action": "ready",
          "note": "",
          "timestamp": 1794837191
        }
      ]
    }
  ],
  "warnings": []
}

/** `dispatch status --json` of the same board. */
export const STATUS_RICH = {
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
        "description": "Core work"
      },
      {
        "id": "DO",
        "name": "Docs",
        "prefix": "DO",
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
    "total": 3,
    "returned": 0,
    "states": {
      "proposed": 0,
      "ready": 0,
      "blocked": 1,
      "doing": 1,
      "review": 0,
      "done": 1,
      "paused": 0
    },
    "agents": {
      "enabled": 0,
      "archived": 0,
      "with_current_task": 0
    },
    "workspaces": {
      "active": 1,
      "removed": 0
    }
  },
  "tasks": [],
  "warnings": [
    {
      "code": "missing_commits",
      "message": "DE-01 has no recorded commits",
      "task_id": "DE-01",
      "agent": null
    }
  ]
}
