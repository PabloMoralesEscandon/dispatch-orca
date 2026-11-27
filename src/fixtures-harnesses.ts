// `orca agent installed` runs for AG-08 (issue #23). Tests use these; Orca never loads this file.
// Recorded on 2026-11-27 with Orca 1.4.278 on this machine, for this plugin's own repo. The repo path
// is rewritten to /work/board/repo, the home directory to /Users/me, and the request and runtime ids
// to `req` and `runtime`.
// - `installed`: `--worktree id:<repo id>::<repo path>`; five agents, claude the default.
// - `installed_some_off`: `installed` with antigravity and cursor removed, as Orca prints the list
//   when they are turned off in Settings → Agents (its help: "ones turned off in Settings → Agents
//   are left out"). Edited, not recorded: the person's settings were not changed to record it.
// - `missing_command`: what an orca CLI that does not know a command prints (`invalid_argument`,
//   "Unknown command: …", exit 1), recorded as `orca agent bogus --json` and renamed to
//   `agent installed`, which Orca older than 1.4.263 does not have.
// - `selector_not_found`: `--worktree` naming a path Orca has no workspace for.
import type { RecordedRun } from './fixtures-actions.ts'
import { harnessListFrom } from './harnesses.ts'
import type { HarnessList } from './protocol.ts'

export type HarnessScenario = 'installed' | 'installed_some_off' | 'missing_command' | 'selector_not_found'

export const HARNESS_ORCA: Record<HarnessScenario, RecordedRun> = {
  "installed": {
    "argv": [
      "agent",
      "installed",
      "--worktree",
      "id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/board/repo",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"req\",\n  \"ok\": true,\n  \"result\": {\n    \"agents\": [\n      {\n        \"id\": \"claude\",\n        \"name\": \"Claude\",\n        \"default\": true\n      },\n      {\n        \"id\": \"claude-agent-teams\",\n        \"name\": \"Claude Agent Teams\",\n        \"default\": false\n      },\n      {\n        \"id\": \"codex\",\n        \"name\": \"Codex\",\n        \"default\": false\n      },\n      {\n        \"id\": \"antigravity\",\n        \"name\": \"Antigravity\",\n        \"default\": false\n      },\n      {\n        \"id\": \"cursor\",\n        \"name\": \"Cursor\",\n        \"default\": false\n      }\n    ]\n  },\n  \"_meta\": {\n    \"runtimeId\": \"runtime\"\n  }\n}\n",
    "stderr": ""
  },
  "installed_some_off": {
    "argv": [
      "agent",
      "installed",
      "--worktree",
      "id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/board/repo",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"id\": \"req\",\n  \"ok\": true,\n  \"result\": {\n    \"agents\": [\n      {\n        \"id\": \"claude\",\n        \"name\": \"Claude\",\n        \"default\": true\n      },\n      {\n        \"id\": \"claude-agent-teams\",\n        \"name\": \"Claude Agent Teams\",\n        \"default\": false\n      },\n      {\n        \"id\": \"codex\",\n        \"name\": \"Codex\",\n        \"default\": false\n      }\n    ]\n  },\n  \"_meta\": {\n    \"runtimeId\": \"runtime\"\n  }\n}\n",
    "stderr": ""
  },
  "missing_command": {
    "argv": [
      "agent",
      "installed",
      "--worktree",
      "id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/work/board/repo",
      "--json"
    ],
    "code": 1,
    "stdout": "{\n  \"id\": \"local\",\n  \"ok\": false,\n  \"error\": {\n    \"code\": \"invalid_argument\",\n    \"message\": \"Unknown command: agent installed\",\n    \"data\": {\n      \"suggestions\": [],\n      \"nextSteps\": []\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": null\n  }\n}\n",
    "stderr": ""
  },
  "selector_not_found": {
    "argv": [
      "agent",
      "installed",
      "--worktree",
      "id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/nonexistent",
      "--json"
    ],
    "code": 1,
    "stdout": "{\n  \"id\": \"req\",\n  \"ok\": false,\n  \"error\": {\n    \"code\": \"selector_not_found\",\n    \"message\": \"selector_not_found\",\n    \"data\": {\n      \"selector\": \"id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/nonexistent\",\n      \"validSelectorForms\": [\n        \"id:<repo-id>::<absolute-path>\",\n        \"folder:<folder-id>\",\n        \"path:<absolute-path>\",\n        \"name:<display-name>\",\n        \"branch:<branch>\",\n        \"identity:<identity-key>\",\n        \"issue:<number>\",\n        \"current\",\n        \"active\"\n      ],\n      \"suggestions\": [],\n      \"nextSteps\": [\n        \"No Orca workspace matched the worktree selector \\\"id:2095c085-d1ae-479e-b9f7-d66d2d4c40bf::/nonexistent\\\".\",\n        \"Valid selector forms: id:<repo-id>::<absolute-path>, folder:<folder-id>, path:<absolute-path>, name:<display-name>, branch:<branch>, identity:<identity-key>, issue:<number>, current, active.\",\n        \"List the exact values, folder workspaces included, with `orca worktree ps --json` (add `--environment <id>` for a workspace in another environment); a bare repository id is not a worktree id.\"\n      ]\n    }\n  },\n  \"_meta\": {\n    \"runtimeId\": \"runtime\"\n  }\n}\n",
    "stderr": ""
  }
}

/**
 * The `agents.installed` answer the worker builds from the recorded run `name`, for panel tests
 * and check scenarios (AG-09).
 */
export function recordedHarnessList(name: HarnessScenario): HarnessList {
  const run = HARNESS_ORCA[name]
  const doc = JSON.parse(run.stdout) as { ok: boolean; result?: unknown; error?: { code: string; message: string } }
  const command = ['orca', ...run.argv].join(' ')
  return harnessListFrom(
    doc.ok
      ? { ok: true, value: doc.result }
      : { ok: false, error: { code: 'orca_failed', orcaCode: doc.error?.code, message: doc.error?.message ?? '', command } },
    command,
    1794924554820
  )
}
