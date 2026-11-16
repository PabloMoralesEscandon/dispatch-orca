// Output recorded from the real dispatch CLI on 2026-11-16, with paths rewritten to /work/board/repo.
// Two builds were used: the installed one (~/.local/bin/dispatch, PabloMoralesEscandon/Dispatch at
// d183c5b), which has no `issue` field on tasks, and the issue-link build (branch
// issue-1-github-link at c6a73f0, Dispatch#1), which adds a nullable `issue`. Each constant says
// which. Tests and src/panel.check.ts use these; Orca never loads this file.
import { boardData } from './board.ts'
import type { DispatchEnvelope } from './dispatch.ts'
import type { BoardData } from './protocol.ts'

/** Issue-link build, `dispatch list all --json`: DE review/blocked/done/proposed, DO doing/proposed, an empty RE group; DE-01 and DO-01 link issues. */
export const LIST_MIXED = {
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
      },
      {
        "id": "RE",
        "name": "Release",
        "prefix": "RE",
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
    "total": 6,
    "returned": 6,
    "states": {
      "proposed": 2,
      "ready": 0,
      "blocked": 1,
      "doing": 1,
      "review": 1,
      "done": 1,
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
      "description": "Read list all --json",
      "group": "DE",
      "state": "review",
      "stored_state": "review",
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
      "commits": [
        "abc1234",
        "def5678"
      ],
      "issue": {
        "repo": "PabloMoralesEscandon/dispatch-orca",
        "number": 4,
        "url": "https://github.com/PabloMoralesEscandon/dispatch-orca/issues/4"
      },
      "workspace": null,
      "created_at": 1794835458,
      "started_at": 1794835458,
      "completed_at": 1794835458,
      "updated_at": 1794835463,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "user",
          "action": "ready",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "codex",
          "action": "assigned",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "codex",
          "action": "started",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "codex",
          "action": "commit",
          "note": "abc1234",
          "timestamp": 1794835458
        },
        {
          "actor": "codex",
          "action": "commit",
          "note": "def5678",
          "timestamp": 1794835458
        },
        {
          "actor": "codex",
          "action": "finished",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "user",
          "action": "issue_link",
          "note": "PabloMoralesEscandon/dispatch-orca#4",
          "timestamp": 1794835463
        }
      ]
    },
    {
      "id": "DE-02",
      "title": "Group tasks by group",
      "description": "",
      "group": "DE",
      "state": "blocked",
      "stored_state": "blocked",
      "requires_review": true,
      "priority": 0,
      "assigned_to": null,
      "started_by": null,
      "completed_by": null,
      "depends_on": [
        "DE-01"
      ],
      "blocked_by": [
        "DE-01"
      ],
      "blocks": [],
      "commits": [],
      "issue": null,
      "workspace": null,
      "created_at": 1794835458,
      "started_at": null,
      "completed_at": null,
      "updated_at": 1794835458,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "user",
          "action": "ready",
          "note": "",
          "timestamp": 1794835458
        }
      ]
    },
    {
      "id": "DE-03",
      "title": "Filter by state",
      "description": "",
      "group": "DE",
      "state": "done",
      "stored_state": "done",
      "requires_review": false,
      "priority": 0,
      "assigned_to": null,
      "started_by": "claude",
      "completed_by": "claude",
      "depends_on": [],
      "blocked_by": [],
      "blocks": [],
      "commits": [
        "9999aaa"
      ],
      "issue": null,
      "workspace": null,
      "created_at": 1794835458,
      "started_at": 1794835458,
      "completed_at": 1794835458,
      "updated_at": 1794835458,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "user",
          "action": "ready",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "claude",
          "action": "assigned",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "claude",
          "action": "started",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "claude",
          "action": "commit",
          "note": "9999aaa",
          "timestamp": 1794835458
        },
        {
          "actor": "claude",
          "action": "finished",
          "note": "",
          "timestamp": 1794835458
        }
      ]
    },
    {
      "id": "DE-04",
      "title": "Watch dispatch.json",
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
      "issue": null,
      "workspace": null,
      "created_at": 1794835458,
      "started_at": null,
      "completed_at": null,
      "updated_at": 1794835458,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794835458
        }
      ]
    },
    {
      "id": "DO-01",
      "title": "Write the ADR",
      "description": "",
      "group": "DO",
      "state": "doing",
      "stored_state": "doing",
      "requires_review": true,
      "priority": 0,
      "assigned_to": "claude",
      "started_by": "claude",
      "completed_by": null,
      "depends_on": [],
      "blocked_by": [],
      "blocks": [],
      "commits": [],
      "issue": {
        "repo": "acme/widgets",
        "number": 12,
        "url": "https://github.com/acme/widgets/issues/12"
      },
      "workspace": null,
      "created_at": 1794835458,
      "started_at": 1794835458,
      "completed_at": null,
      "updated_at": 1794835463,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "user",
          "action": "ready",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "claude",
          "action": "assigned",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "claude",
          "action": "started",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "user",
          "action": "issue_link",
          "note": "acme/widgets#12",
          "timestamp": 1794835463
        }
      ]
    },
    {
      "id": "DO-02",
      "title": "Draft README section",
      "description": "",
      "group": "DO",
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
      "issue": null,
      "workspace": null,
      "created_at": 1794835458,
      "started_at": null,
      "completed_at": null,
      "updated_at": 1794835458,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794835458
        }
      ]
    }
  ],
  "warnings": []
}

/** Installed build, the same board before the issues were linked: no `issue` field at all. */
export const LIST_MIXED_OLD = {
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
      },
      {
        "id": "RE",
        "name": "Release",
        "prefix": "RE",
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
    "total": 6,
    "returned": 6,
    "states": {
      "proposed": 2,
      "ready": 0,
      "blocked": 1,
      "doing": 1,
      "review": 1,
      "done": 1,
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
      "description": "Read list all --json",
      "group": "DE",
      "state": "review",
      "stored_state": "review",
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
      "commits": [
        "abc1234",
        "def5678"
      ],
      "workspace": null,
      "created_at": 1794835458,
      "started_at": 1794835458,
      "completed_at": 1794835458,
      "updated_at": 1794835458,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "user",
          "action": "ready",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "codex",
          "action": "assigned",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "codex",
          "action": "started",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "codex",
          "action": "commit",
          "note": "abc1234",
          "timestamp": 1794835458
        },
        {
          "actor": "codex",
          "action": "commit",
          "note": "def5678",
          "timestamp": 1794835458
        },
        {
          "actor": "codex",
          "action": "finished",
          "note": "",
          "timestamp": 1794835458
        }
      ]
    },
    {
      "id": "DE-02",
      "title": "Group tasks by group",
      "description": "",
      "group": "DE",
      "state": "blocked",
      "stored_state": "blocked",
      "requires_review": true,
      "priority": 0,
      "assigned_to": null,
      "started_by": null,
      "completed_by": null,
      "depends_on": [
        "DE-01"
      ],
      "blocked_by": [
        "DE-01"
      ],
      "blocks": [],
      "commits": [],
      "workspace": null,
      "created_at": 1794835458,
      "started_at": null,
      "completed_at": null,
      "updated_at": 1794835458,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "user",
          "action": "ready",
          "note": "",
          "timestamp": 1794835458
        }
      ]
    },
    {
      "id": "DE-03",
      "title": "Filter by state",
      "description": "",
      "group": "DE",
      "state": "done",
      "stored_state": "done",
      "requires_review": false,
      "priority": 0,
      "assigned_to": null,
      "started_by": "claude",
      "completed_by": "claude",
      "depends_on": [],
      "blocked_by": [],
      "blocks": [],
      "commits": [
        "9999aaa"
      ],
      "workspace": null,
      "created_at": 1794835458,
      "started_at": 1794835458,
      "completed_at": 1794835458,
      "updated_at": 1794835458,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "user",
          "action": "ready",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "claude",
          "action": "assigned",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "claude",
          "action": "started",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "claude",
          "action": "commit",
          "note": "9999aaa",
          "timestamp": 1794835458
        },
        {
          "actor": "claude",
          "action": "finished",
          "note": "",
          "timestamp": 1794835458
        }
      ]
    },
    {
      "id": "DE-04",
      "title": "Watch dispatch.json",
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
      "workspace": null,
      "created_at": 1794835458,
      "started_at": null,
      "completed_at": null,
      "updated_at": 1794835458,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794835458
        }
      ]
    },
    {
      "id": "DO-01",
      "title": "Write the ADR",
      "description": "",
      "group": "DO",
      "state": "doing",
      "stored_state": "doing",
      "requires_review": true,
      "priority": 0,
      "assigned_to": "claude",
      "started_by": "claude",
      "completed_by": null,
      "depends_on": [],
      "blocked_by": [],
      "blocks": [],
      "commits": [],
      "workspace": null,
      "created_at": 1794835458,
      "started_at": 1794835458,
      "completed_at": null,
      "updated_at": 1794835458,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "user",
          "action": "ready",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "claude",
          "action": "assigned",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "claude",
          "action": "started",
          "note": "",
          "timestamp": 1794835458
        }
      ]
    },
    {
      "id": "DO-02",
      "title": "Draft README section",
      "description": "",
      "group": "DO",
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
      "workspace": null,
      "created_at": 1794835458,
      "started_at": null,
      "completed_at": null,
      "updated_at": 1794835458,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794835458
        }
      ]
    }
  ],
  "warnings": []
}

/** Installed build, `dispatch status --json` for that board: no warnings. */
export const STATUS_MIXED = {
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
      },
      {
        "id": "RE",
        "name": "Release",
        "prefix": "RE",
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
    "total": 6,
    "returned": 1,
    "states": {
      "proposed": 2,
      "ready": 0,
      "blocked": 1,
      "doing": 1,
      "review": 1,
      "done": 1,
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
      "description": "Read list all --json",
      "group": "DE",
      "state": "review",
      "stored_state": "review",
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
      "commits": [
        "abc1234",
        "def5678"
      ],
      "workspace": null,
      "created_at": 1794835458,
      "started_at": 1794835458,
      "completed_at": 1794835458,
      "updated_at": 1794835458,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "user",
          "action": "ready",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "codex",
          "action": "assigned",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "codex",
          "action": "started",
          "note": "",
          "timestamp": 1794835458
        },
        {
          "actor": "codex",
          "action": "commit",
          "note": "abc1234",
          "timestamp": 1794835458
        },
        {
          "actor": "codex",
          "action": "commit",
          "note": "def5678",
          "timestamp": 1794835458
        },
        {
          "actor": "codex",
          "action": "finished",
          "note": "",
          "timestamp": 1794835458
        }
      ]
    }
  ],
  "warnings": []
}

/** Issue-link build, `dispatch list all --json`: three tasks in DE and RE, all done. */
export const LIST_DONE = {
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
      },
      {
        "id": "RE",
        "name": "Release",
        "prefix": "RE",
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
      "blocked": 0,
      "doing": 0,
      "review": 0,
      "done": 3,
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
      "title": "Bind boards",
      "description": "",
      "group": "DE",
      "state": "done",
      "stored_state": "done",
      "requires_review": false,
      "priority": 0,
      "assigned_to": null,
      "started_by": "claude",
      "completed_by": "claude",
      "depends_on": [],
      "blocked_by": [],
      "blocks": [],
      "commits": [
        "1111111"
      ],
      "issue": null,
      "workspace": null,
      "created_at": 1794835533,
      "started_at": 1794835533,
      "completed_at": 1794835533,
      "updated_at": 1794835533,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794835533
        },
        {
          "actor": "user",
          "action": "ready",
          "note": "",
          "timestamp": 1794835533
        },
        {
          "actor": "claude",
          "action": "assigned",
          "note": "",
          "timestamp": 1794835533
        },
        {
          "actor": "claude",
          "action": "started",
          "note": "",
          "timestamp": 1794835533
        },
        {
          "actor": "claude",
          "action": "commit",
          "note": "1111111",
          "timestamp": 1794835533
        },
        {
          "actor": "claude",
          "action": "finished",
          "note": "",
          "timestamp": 1794835533
        }
      ]
    },
    {
      "id": "DE-02",
      "title": "Show the board",
      "description": "",
      "group": "DE",
      "state": "done",
      "stored_state": "done",
      "requires_review": false,
      "priority": 0,
      "assigned_to": null,
      "started_by": "claude",
      "completed_by": "claude",
      "depends_on": [],
      "blocked_by": [],
      "blocks": [],
      "commits": [
        "2222222"
      ],
      "issue": null,
      "workspace": null,
      "created_at": 1794835533,
      "started_at": 1794835533,
      "completed_at": 1794835533,
      "updated_at": 1794835533,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794835533
        },
        {
          "actor": "user",
          "action": "ready",
          "note": "",
          "timestamp": 1794835533
        },
        {
          "actor": "claude",
          "action": "assigned",
          "note": "",
          "timestamp": 1794835533
        },
        {
          "actor": "claude",
          "action": "started",
          "note": "",
          "timestamp": 1794835533
        },
        {
          "actor": "claude",
          "action": "commit",
          "note": "2222222",
          "timestamp": 1794835533
        },
        {
          "actor": "claude",
          "action": "finished",
          "note": "",
          "timestamp": 1794835533
        }
      ]
    },
    {
      "id": "RE-01",
      "title": "Tag v0.1.0",
      "description": "",
      "group": "RE",
      "state": "done",
      "stored_state": "done",
      "requires_review": false,
      "priority": 0,
      "assigned_to": null,
      "started_by": "claude",
      "completed_by": "claude",
      "depends_on": [],
      "blocked_by": [],
      "blocks": [],
      "commits": [],
      "issue": null,
      "workspace": null,
      "created_at": 1794835533,
      "started_at": 1794835533,
      "completed_at": 1794835533,
      "updated_at": 1794835533,
      "history": [
        {
          "actor": "user",
          "action": "created",
          "note": "",
          "timestamp": 1794835533
        },
        {
          "actor": "user",
          "action": "ready",
          "note": "",
          "timestamp": 1794835533
        },
        {
          "actor": "claude",
          "action": "assigned",
          "note": "",
          "timestamp": 1794835533
        },
        {
          "actor": "claude",
          "action": "started",
          "note": "",
          "timestamp": 1794835533
        },
        {
          "actor": "claude",
          "action": "finished",
          "note": "",
          "timestamp": 1794835533
        }
      ]
    }
  ],
  "warnings": []
}

/** Issue-link build, `dispatch status --json` for it: RE-01 has no commits. */
export const STATUS_DONE = {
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
      },
      {
        "id": "RE",
        "name": "Release",
        "prefix": "RE",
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
      "blocked": 0,
      "doing": 0,
      "review": 0,
      "done": 3,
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
  "warnings": [
    {
      "code": "missing_commits",
      "message": "RE-01 has no recorded commits",
      "task_id": "RE-01",
      "agent": null
    }
  ]
}

/** Issue-link build, `dispatch list all --json` right after `dispatch init`: no groups, no tasks. */
export const LIST_EMPTY = {
  "schema_version": 1,
  "command": "list",
  "board": {
    "name": "Dispatch",
    "repo_path": "/work/board/repo",
    "groups": []
  },
  "query": {
    "task_id": null,
    "group": null,
    "include_done": true,
    "states": []
  },
  "summary": {
    "total": 0,
    "returned": 0,
    "states": {
      "proposed": 0,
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

/** Issue-link build, `dispatch status --json` for it. */
export const STATUS_EMPTY = {
  "schema_version": 1,
  "command": "status",
  "board": {
    "name": "Dispatch",
    "repo_path": "/work/board/repo",
    "groups": []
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
    "total": 0,
    "returned": 0,
    "states": {
      "proposed": 0,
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

/**
 * A `BoardData` built from recorded output by the worker's own parser, for panel tests and check
 * scenarios that stub `board.current`.
 */
export function recordedBoard(list: unknown, status: unknown, dir = '/Users/me/orca/dispatch-board', stamp = 'stamp-1'): BoardData {
  const repoPath = (list as { board: { repo_path: string } }).board.repo_path
  return boardData({ dir, repoPath, list: list as DispatchEnvelope, status: status as DispatchEnvelope, stamp })
}
