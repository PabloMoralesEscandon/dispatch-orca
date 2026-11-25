// Output recorded on 2026-11-25 for the Setup check of the dispatch binary (ST-01, issue #21).
// Tests use these; Orca never loads this file. Each build of PabloMoralesEscandon/Dispatch was built
// into a temp dir and every probe ran in an empty directory, as src/setup-dispatch.ts runs them:
// - pre_json:    16c4a64^, before JSON output: no feature the plugin uses.
// - ba42f53:     JSON reads only (the build the earlier fixtures call "installed").
// - issue_links: ad108b3 (Dispatch#9 merged): JSON reads and issue links, no JSON mutations or adopt.
// - no_version:  8b5c636: every feature, but no `dispatch --version` yet.
// - master:      3ad4c7b: every feature and `dispatch --version` (0.1.0).
import type { RecordedRun } from './fixtures-actions.ts'

export type SetupProbe = 'version' | 'json_reads' | 'json_mutations' | 'issue_links' | 'workspace_adopt'
export type SetupBuild = 'pre_json' | 'ba42f53' | 'issue_links' | 'no_version' | 'master'

export const SETUP_DISPATCH: Record<SetupBuild, Record<SetupProbe, RecordedRun>> = {
  "pre_json": {
    "version": {
      "argv": [
        "--version"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "Unknown Dispatch command: --version\n"
    },
    "json_reads": {
      "argv": [
        "status",
        "--json"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "Usage: dispatch status\n"
    },
    "json_mutations": {
      "argv": [
        "start",
        "--json"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "Usage: dispatch start <id> --actor <name>\n"
    },
    "issue_links": {
      "argv": [
        "task",
        "--help"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "Usage: dispatch task add <group> <title> [--description text] [--actor <name>] [--no-review]\n       dispatch task edit <id> [--title <text>] [--description <text>] [--actor <name>]\n       dispatch task move <id> <group> [--actor <name>]\n       dispatch task delete <id> [--force]\n"
    },
    "workspace_adopt": {
      "argv": [
        "workspace",
        "--help"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "Usage: dispatch workspace create <task-id> --actor <name> [--repo <path>] [--dir <path>] [--branch <name>] [--sequence]\n       dispatch workspace list\n       dispatch workspace show <task-id-or-workspace>\n       dispatch workspace remove <task-id-or-workspace> [--force]\n       dispatch workspace prune [--done] [--stale] [--dry-run]\n"
    }
  },
  "ba42f53": {
    "version": {
      "argv": [
        "--version"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "Unknown Dispatch command: --version\n"
    },
    "json_reads": {
      "argv": [
        "status",
        "--json"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "No dispatch board in this directory; run dispatch init <repo-path> or cd to the workflow directory\n"
    },
    "json_mutations": {
      "argv": [
        "start",
        "--json"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "Usage: dispatch start <id> --actor <name>\n"
    },
    "issue_links": {
      "argv": [
        "task",
        "--help"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "Usage: dispatch task add <group> <title> [--description text] [--actor <name>] [--no-review]\n       dispatch task edit <id> [--title <text>] [--description <text>] [--actor <name>]\n       dispatch task move <id> <group> [--actor <name>]\n       dispatch task delete <id> [--force]\n       dispatch task priority <id> <value> [--actor <name>]\n"
    },
    "workspace_adopt": {
      "argv": [
        "workspace",
        "--help"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "Usage: dispatch workspace create <task-id> --actor <name> [--repo <path>] [--dir <path>] [--branch <name>] [--sequence]\n       dispatch workspace list\n       dispatch workspace show <task-id-or-workspace>\n       dispatch workspace remove <task-id-or-workspace> [--force]\n       dispatch workspace repair <task-id-or-workspace>\n       dispatch workspace prune [--done] [--stale] [--dry-run]\n"
    }
  },
  "issue_links": {
    "version": {
      "argv": [
        "--version"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "Unknown Dispatch command: --version\n"
    },
    "json_reads": {
      "argv": [
        "status",
        "--json"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "No dispatch board in this directory; run dispatch init <repo-path> or cd to the workflow directory\n"
    },
    "json_mutations": {
      "argv": [
        "start",
        "--json"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "Usage: dispatch start <id> --actor <name>\n"
    },
    "issue_links": {
      "argv": [
        "task",
        "--help"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "Usage: dispatch task add <group> <title> [--description text] [--actor <name>] [--no-review] [--issue <ref>]\n       dispatch task edit <id> [--title <text>] [--description <text>] [--issue <ref>|--clear-issue] [--actor <name>]\n       dispatch task move <id> <group> [--actor <name>]\n       dispatch task delete <id> [--force]\n       dispatch task priority <id> <value> [--actor <name>]\n"
    },
    "workspace_adopt": {
      "argv": [
        "workspace",
        "--help"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "Usage: dispatch workspace create <task-id> --actor <name> [--repo <path>] [--dir <path>] [--branch <name>] [--sequence]\n       dispatch workspace list\n       dispatch workspace show <task-id-or-workspace>\n       dispatch workspace remove <task-id-or-workspace> [--force]\n       dispatch workspace repair <task-id-or-workspace>\n       dispatch workspace prune [--done] [--stale] [--dry-run]\n"
    }
  },
  "no_version": {
    "version": {
      "argv": [
        "--version"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "Unknown Dispatch command: --version\n"
    },
    "json_reads": {
      "argv": [
        "status",
        "--json"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"status\",\n  \"error\": {\n    \"code\": \"board_missing\",\n    \"message\": \"No dispatch board in this directory; run dispatch init <repo-path> or cd to the workflow directory\",\n    \"task_id\": null\n  }\n}\n"
    },
    "json_mutations": {
      "argv": [
        "start",
        "--json"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"start\",\n  \"error\": {\n    \"code\": \"usage\",\n    \"message\": \"Usage: dispatch start <id> --actor <name>\",\n    \"task_id\": null\n  }\n}\n"
    },
    "issue_links": {
      "argv": [
        "task",
        "--help"
      ],
      "code": 0,
      "stdout": "Usage: dispatch task add <group> <title> [--description <text>] [--actor <name>] [--no-review] [--issue <ref>]\n       dispatch task add <group> --from-issue <ref> [--actor <name>] [--no-review]\n       dispatch task edit <id> [--title <text>] [--description <text>] [--issue <ref>|--clear-issue] [--actor <name>]\n       dispatch task move <id> <group> [--actor <name>]\n       dispatch task delete <id> [--force]\n       dispatch task priority <id> <value> [--actor <name>]\n",
      "stderr": ""
    },
    "workspace_adopt": {
      "argv": [
        "workspace",
        "--help"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "Usage: dispatch workspace create <task-id> --actor <name> [--repo <path>] [--dir <path>] [--branch <name>] [--sequence]\n       dispatch workspace adopt <task-id> --actor <name> --path <dir> [--branch <name>] [--sequence] [--external <tool>:<id>]\n       dispatch workspace list [--external <tool>:<id>]\n       dispatch workspace show <task-id-or-workspace>\n       dispatch workspace remove <task-id-or-workspace> [--force] [--delete-worktree]\n       dispatch workspace repair <task-id-or-workspace>\n       dispatch workspace prune [--done] [--stale] [--dry-run]\n"
    }
  },
  "master": {
    "version": {
      "argv": [
        "--version"
      ],
      "code": 0,
      "stdout": "dispatch 0.1.0\n",
      "stderr": ""
    },
    "json_reads": {
      "argv": [
        "status",
        "--json"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"status\",\n  \"error\": {\n    \"code\": \"board_missing\",\n    \"message\": \"No dispatch board in this directory; run dispatch init <repo-path> or cd to the workflow directory\",\n    \"task_id\": null\n  }\n}\n"
    },
    "json_mutations": {
      "argv": [
        "start",
        "--json"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"start\",\n  \"error\": {\n    \"code\": \"usage\",\n    \"message\": \"Usage: dispatch start <id> --actor <name>\",\n    \"task_id\": null\n  }\n}\n"
    },
    "issue_links": {
      "argv": [
        "task",
        "--help"
      ],
      "code": 0,
      "stdout": "Usage: dispatch task add <group> <title> [--description <text>] [--actor <name>] [--no-review] [--issue <ref>]\n       dispatch task add <group> --from-issue <ref> [--actor <name>] [--no-review]\n       dispatch task edit <id> [--title <text>] [--description <text>] [--issue <ref>|--clear-issue] [--actor <name>]\n       dispatch task move <id> <group> [--actor <name>]\n       dispatch task delete <id> [--force]\n       dispatch task priority <id> <value> [--actor <name>]\n",
      "stderr": ""
    },
    "workspace_adopt": {
      "argv": [
        "workspace",
        "--help"
      ],
      "code": 1,
      "stdout": "",
      "stderr": "Usage: dispatch workspace create <task-id> --actor <name> [--repo <path>] [--dir <path>] [--branch <name>] [--sequence]\n       dispatch workspace adopt <task-id> --actor <name> --path <dir> [--branch <name>] [--sequence] [--external <tool>:<id>]\n       dispatch workspace list [--external <tool>:<id>]\n       dispatch workspace show <task-id-or-workspace>\n       dispatch workspace remove <task-id-or-workspace> [--force] [--delete-worktree]\n       dispatch workspace repair <task-id-or-workspace>\n       dispatch workspace prune [--done] [--stale] [--dry-run]\n"
    }
  }
}
