// Output recorded on 2026-11-28 from the real dispatch CLI (log --json, Dispatch ADR 0004), on a
// scratch board with the temporary root rewritten to /work (board /work/board, repo
// /work/board/repo): init, group add DE, task add DE-01 and DE-02 as claude, ready DE-01, workspace
// create and start DE-01 as codex. `skipped` is the same log with one malformed line appended;
// `usage` is Dispatch refusing an empty filter value. Tests use these; Orca never loads this file.
import type { RecordedRun } from './fixtures-actions.ts'

export const LOG_RUNS: Record<string, RecordedRun> = {
  "all": {
    "argv": [
      "log",
      "--limit",
      "200",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"log\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\"\n  },\n  \"query\": {\n    \"task\": null,\n    \"actor\": null,\n    \"agent\": null,\n    \"workspace\": null,\n    \"command\": null,\n    \"action\": null,\n    \"limit\": 200\n  },\n  \"summary\": {\n    \"total\": 7,\n    \"matched\": 7,\n    \"returned\": 7,\n    \"skipped\": 0\n  },\n  \"records\": [\n    {\n      \"line\": 1,\n      \"version\": 1,\n      \"timestamp\": \"2026-11-28T10:21:56Z\",\n      \"actor\": \"user\",\n      \"command\": \"init\",\n      \"action\": \"init\",\n      \"targets\": {\n        \"repo_path\": \"/work/board/repo\"\n      },\n      \"outcome\": \"success\",\n      \"message\": \"Created dispatch.json\",\n      \"context\": null\n    },\n    {\n      \"line\": 2,\n      \"version\": 1,\n      \"timestamp\": \"2026-11-28T10:21:56Z\",\n      \"actor\": \"user\",\n      \"command\": \"group\",\n      \"action\": \"add\",\n      \"targets\": {\n        \"group\": \"DE\"\n      },\n      \"outcome\": \"success\",\n      \"message\": \"Added group Development\",\n      \"context\": {\n        \"name\": \"Development\",\n        \"prefix\": \"DE\"\n      }\n    },\n    {\n      \"line\": 3,\n      \"version\": 1,\n      \"timestamp\": \"2026-11-28T10:21:56Z\",\n      \"actor\": \"claude\",\n      \"command\": \"task\",\n      \"action\": \"add\",\n      \"targets\": {\n        \"task\": \"DE-01\",\n        \"group\": \"DE\"\n      },\n      \"outcome\": \"success\",\n      \"message\": \"Added task DE-01\",\n      \"context\": {\n        \"title\": \"Write the parser\",\n        \"requires_review\": \"true\"\n      }\n    },\n    {\n      \"line\": 4,\n      \"version\": 1,\n      \"timestamp\": \"2026-11-28T10:21:56Z\",\n      \"actor\": \"claude\",\n      \"command\": \"task\",\n      \"action\": \"add\",\n      \"targets\": {\n        \"task\": \"DE-02\",\n        \"group\": \"DE\"\n      },\n      \"outcome\": \"success\",\n      \"message\": \"Added task DE-02\",\n      \"context\": {\n        \"title\": \"Draw the view\",\n        \"requires_review\": \"true\"\n      }\n    },\n    {\n      \"line\": 5,\n      \"version\": 1,\n      \"timestamp\": \"2026-11-28T10:21:56Z\",\n      \"actor\": \"user\",\n      \"command\": \"ready\",\n      \"action\": \"ready\",\n      \"targets\": {\n        \"task\": \"DE-01\"\n      },\n      \"outcome\": \"success\",\n      \"message\": \"Readied DE-01\",\n      \"context\": {\n        \"no_review\": \"false\",\n        \"new_state\": \"ready\"\n      }\n    },\n    {\n      \"line\": 6,\n      \"version\": 1,\n      \"timestamp\": \"2026-11-28T10:21:56Z\",\n      \"actor\": \"codex\",\n      \"command\": \"workspace\",\n      \"action\": \"workspace_create\",\n      \"targets\": {\n        \"task\": \"DE-01\",\n        \"workspace\": \"DE-01\"\n      },\n      \"outcome\": \"success\",\n      \"message\": \"Created workspace DE-01\",\n      \"context\": {\n        \"workspace_path\": \"/work/board/repo-agent-codex-DE-01\",\n        \"workspace_branch\": \"agent/codex/DE-01\",\n        \"repo_path\": \"/work/board/repo\",\n        \"sequence\": \"false\"\n      }\n    },\n    {\n      \"line\": 7,\n      \"version\": 1,\n      \"timestamp\": \"2026-11-28T10:21:56Z\",\n      \"actor\": \"codex\",\n      \"command\": \"start\",\n      \"action\": \"start\",\n      \"targets\": {\n        \"task\": \"DE-01\"\n      },\n      \"outcome\": \"success\",\n      \"message\": \"Started DE-01\",\n      \"context\": {\n        \"new_state\": \"doing\"\n      }\n    }\n  ],\n  \"warnings\": []\n}\n",
    "stderr": ""
  },
  "task": {
    "argv": [
      "log",
      "--task",
      "DE-01",
      "--limit",
      "200",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"log\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\"\n  },\n  \"query\": {\n    \"task\": \"DE-01\",\n    \"actor\": null,\n    \"agent\": null,\n    \"workspace\": null,\n    \"command\": null,\n    \"action\": null,\n    \"limit\": 200\n  },\n  \"summary\": {\n    \"total\": 7,\n    \"matched\": 4,\n    \"returned\": 4,\n    \"skipped\": 0\n  },\n  \"records\": [\n    {\n      \"line\": 3,\n      \"version\": 1,\n      \"timestamp\": \"2026-11-28T10:21:56Z\",\n      \"actor\": \"claude\",\n      \"command\": \"task\",\n      \"action\": \"add\",\n      \"targets\": {\n        \"task\": \"DE-01\",\n        \"group\": \"DE\"\n      },\n      \"outcome\": \"success\",\n      \"message\": \"Added task DE-01\",\n      \"context\": {\n        \"title\": \"Write the parser\",\n        \"requires_review\": \"true\"\n      }\n    },\n    {\n      \"line\": 5,\n      \"version\": 1,\n      \"timestamp\": \"2026-11-28T10:21:56Z\",\n      \"actor\": \"user\",\n      \"command\": \"ready\",\n      \"action\": \"ready\",\n      \"targets\": {\n        \"task\": \"DE-01\"\n      },\n      \"outcome\": \"success\",\n      \"message\": \"Readied DE-01\",\n      \"context\": {\n        \"no_review\": \"false\",\n        \"new_state\": \"ready\"\n      }\n    },\n    {\n      \"line\": 6,\n      \"version\": 1,\n      \"timestamp\": \"2026-11-28T10:21:56Z\",\n      \"actor\": \"codex\",\n      \"command\": \"workspace\",\n      \"action\": \"workspace_create\",\n      \"targets\": {\n        \"task\": \"DE-01\",\n        \"workspace\": \"DE-01\"\n      },\n      \"outcome\": \"success\",\n      \"message\": \"Created workspace DE-01\",\n      \"context\": {\n        \"workspace_path\": \"/work/board/repo-agent-codex-DE-01\",\n        \"workspace_branch\": \"agent/codex/DE-01\",\n        \"repo_path\": \"/work/board/repo\",\n        \"sequence\": \"false\"\n      }\n    },\n    {\n      \"line\": 7,\n      \"version\": 1,\n      \"timestamp\": \"2026-11-28T10:21:56Z\",\n      \"actor\": \"codex\",\n      \"command\": \"start\",\n      \"action\": \"start\",\n      \"targets\": {\n        \"task\": \"DE-01\"\n      },\n      \"outcome\": \"success\",\n      \"message\": \"Started DE-01\",\n      \"context\": {\n        \"new_state\": \"doing\"\n      }\n    }\n  ],\n  \"warnings\": []\n}\n",
    "stderr": ""
  },
  "none": {
    "argv": [
      "log",
      "--actor",
      "nobody",
      "--limit",
      "200",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"log\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\"\n  },\n  \"query\": {\n    \"task\": null,\n    \"actor\": \"nobody\",\n    \"agent\": null,\n    \"workspace\": null,\n    \"command\": null,\n    \"action\": null,\n    \"limit\": 200\n  },\n  \"summary\": {\n    \"total\": 7,\n    \"matched\": 0,\n    \"returned\": 0,\n    \"skipped\": 0\n  },\n  \"records\": [],\n  \"warnings\": []\n}\n",
    "stderr": ""
  },
  "usage": {
    "argv": [
      "log",
      "--task",
      "",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"log\",\n  \"error\": {\n    \"code\": \"usage\",\n    \"message\": \"Usage: dispatch log [--task <id>] [--actor <name>] [--agent <name>] [--workspace <id>] [--command <name>] [--action <name>] [--limit <n>] [--json]\",\n    \"task_id\": null\n  }\n}\n"
  },
  "skipped": {
    "argv": [
      "log",
      "--limit",
      "200",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"log\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/board/repo\"\n  },\n  \"query\": {\n    \"task\": null,\n    \"actor\": null,\n    \"agent\": null,\n    \"workspace\": null,\n    \"command\": null,\n    \"action\": null,\n    \"limit\": 200\n  },\n  \"summary\": {\n    \"total\": 7,\n    \"matched\": 7,\n    \"returned\": 7,\n    \"skipped\": 1\n  },\n  \"records\": [\n    {\n      \"line\": 1,\n      \"version\": 1,\n      \"timestamp\": \"2026-11-28T10:21:56Z\",\n      \"actor\": \"user\",\n      \"command\": \"init\",\n      \"action\": \"init\",\n      \"targets\": {\n        \"repo_path\": \"/work/board/repo\"\n      },\n      \"outcome\": \"success\",\n      \"message\": \"Created dispatch.json\",\n      \"context\": null\n    },\n    {\n      \"line\": 2,\n      \"version\": 1,\n      \"timestamp\": \"2026-11-28T10:21:56Z\",\n      \"actor\": \"user\",\n      \"command\": \"group\",\n      \"action\": \"add\",\n      \"targets\": {\n        \"group\": \"DE\"\n      },\n      \"outcome\": \"success\",\n      \"message\": \"Added group Development\",\n      \"context\": {\n        \"name\": \"Development\",\n        \"prefix\": \"DE\"\n      }\n    },\n    {\n      \"line\": 3,\n      \"version\": 1,\n      \"timestamp\": \"2026-11-28T10:21:56Z\",\n      \"actor\": \"claude\",\n      \"command\": \"task\",\n      \"action\": \"add\",\n      \"targets\": {\n        \"task\": \"DE-01\",\n        \"group\": \"DE\"\n      },\n      \"outcome\": \"success\",\n      \"message\": \"Added task DE-01\",\n      \"context\": {\n        \"title\": \"Write the parser\",\n        \"requires_review\": \"true\"\n      }\n    },\n    {\n      \"line\": 4,\n      \"version\": 1,\n      \"timestamp\": \"2026-11-28T10:21:56Z\",\n      \"actor\": \"claude\",\n      \"command\": \"task\",\n      \"action\": \"add\",\n      \"targets\": {\n        \"task\": \"DE-02\",\n        \"group\": \"DE\"\n      },\n      \"outcome\": \"success\",\n      \"message\": \"Added task DE-02\",\n      \"context\": {\n        \"title\": \"Draw the view\",\n        \"requires_review\": \"true\"\n      }\n    },\n    {\n      \"line\": 5,\n      \"version\": 1,\n      \"timestamp\": \"2026-11-28T10:21:56Z\",\n      \"actor\": \"user\",\n      \"command\": \"ready\",\n      \"action\": \"ready\",\n      \"targets\": {\n        \"task\": \"DE-01\"\n      },\n      \"outcome\": \"success\",\n      \"message\": \"Readied DE-01\",\n      \"context\": {\n        \"no_review\": \"false\",\n        \"new_state\": \"ready\"\n      }\n    },\n    {\n      \"line\": 6,\n      \"version\": 1,\n      \"timestamp\": \"2026-11-28T10:21:56Z\",\n      \"actor\": \"codex\",\n      \"command\": \"workspace\",\n      \"action\": \"workspace_create\",\n      \"targets\": {\n        \"task\": \"DE-01\",\n        \"workspace\": \"DE-01\"\n      },\n      \"outcome\": \"success\",\n      \"message\": \"Created workspace DE-01\",\n      \"context\": {\n        \"workspace_path\": \"/work/board/repo-agent-codex-DE-01\",\n        \"workspace_branch\": \"agent/codex/DE-01\",\n        \"repo_path\": \"/work/board/repo\",\n        \"sequence\": \"false\"\n      }\n    },\n    {\n      \"line\": 7,\n      \"version\": 1,\n      \"timestamp\": \"2026-11-28T10:21:56Z\",\n      \"actor\": \"codex\",\n      \"command\": \"start\",\n      \"action\": \"start\",\n      \"targets\": {\n        \"task\": \"DE-01\"\n      },\n      \"outcome\": \"success\",\n      \"message\": \"Started DE-01\",\n      \"context\": {\n        \"new_state\": \"doing\"\n      }\n    }\n  ],\n  \"warnings\": [\n    {\n      \"code\": \"malformed_log_lines\",\n      \"message\": \"skipped 1 malformed line in dispatch.log, first at line 8\",\n      \"task_id\": null,\n      \"agent\": null,\n      \"count\": 1,\n      \"first_line\": 8\n    }\n  ]\n}\n",
    "stderr": ""
  }
}
