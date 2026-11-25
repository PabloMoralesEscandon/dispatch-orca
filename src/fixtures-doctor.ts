// Output recorded on 2026-11-25 for the Setup check of board health (ST-02, issue #21), with the
// temporary root rewritten to /work. Each run used a fresh board (`dispatch init repo` in
// /work/<scenario>, repo a git repository), in the order listed, sharing one HOME (/work/home) that
// starts empty: completions are missing until `clean` installs them, so pre_json sees them installed.
// Tests use these; Orca never loads this file.
// master (PabloMoralesEscandon/Dispatch b6818f5, `doctor --json` since 913c26f):
// - fresh:            as init left it: the dispatch entry and the shell completions missing.
// - clean:            plus the dispatch symlink and the three completions: no warnings.
// - no_instructions:  AGENTS.md and CLAUDE.md deleted. Doctor reports AGENTS.md only.
// - no_claude_md:     CLAUDE.md deleted, which doctor does not report.
// - old_instructions: the long pre-skills AGENTS.md and CLAUDE.md copied in.
// - no_board:         run in an empty directory: board_load_failed on stdout, exit 1.
// - usage:            an extra argument: a JSON usage error on stderr.
// pre_json (913c26f^, doctor without --json), on a fresh board with CLAUDE.md deleted:
// - pre_json:         `doctor --json` refused with its usage line.
// - pre_json_text:    `doctor`, the text report the check falls back to.
import type { RecordedRun } from './fixtures-actions.ts'

export type DoctorScenario =
  | "fresh"
  | "clean"
  | "no_instructions"
  | "no_claude_md"
  | "old_instructions"
  | "no_board"
  | "usage"
  | "pre_json"
  | "pre_json_text"

export const DOCTOR: Record<DoctorScenario, RecordedRun> = {
  "fresh": {
    "argv": [
      "doctor",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"doctor\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/fresh/repo\"\n  },\n  \"summary\": {\n    \"warnings\": 4\n  },\n  \"checks\": [\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"board loaded\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"configured repository is a git repository\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"AGENTS.md found in workflow directory\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"dispatch found on PATH\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"workflow_entry_missing\",\n      \"subject\": null,\n      \"message\": \"no dispatch executable in workflow directory\",\n      \"fix\": \"ln -sf Dispatch/dispatch dispatch\"\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"completion_missing\",\n      \"subject\": \"fish\",\n      \"message\": \"fish completion installed at /work/home/.config/fish/completions/dispatch.fish\",\n      \"fix\": \"dispatch completion install fish\"\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"completion_missing\",\n      \"subject\": \"bash\",\n      \"message\": \"bash completion installed at /work/home/.local/share/bash-completion/completions/dispatch\",\n      \"fix\": \"dispatch completion install bash\"\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"completion_missing\",\n      \"subject\": \"zsh\",\n      \"message\": \"zsh completion installed at /work/home/.local/share/zsh/site-functions/_dispatch\",\n      \"fix\": \"dispatch completion install zsh\"\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-board installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-plan installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-work installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no orphaned workspaces\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"all done tasks have recorded commits\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no dependency anomalies\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no assignment invariant violations\",\n      \"fix\": null\n    }\n  ]\n}\n",
    "stderr": ""
  },
  "clean": {
    "argv": [
      "doctor",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"doctor\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/clean/repo\"\n  },\n  \"summary\": {\n    \"warnings\": 0\n  },\n  \"checks\": [\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"board loaded\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"configured repository is a git repository\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"AGENTS.md found in workflow directory\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"dispatch found on PATH\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"workflow dispatch entry is a symlink\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"fish completion installed at /work/home/.config/fish/completions/dispatch.fish\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"bash completion installed at /work/home/.local/share/bash-completion/completions/dispatch\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"zsh completion installed at /work/home/.local/share/zsh/site-functions/_dispatch\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-board installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-plan installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-work installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no orphaned workspaces\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"all done tasks have recorded commits\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no dependency anomalies\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no assignment invariant violations\",\n      \"fix\": null\n    }\n  ]\n}\n",
    "stderr": ""
  },
  "no_instructions": {
    "argv": [
      "doctor",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"doctor\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/no_instructions/repo\"\n  },\n  \"summary\": {\n    \"warnings\": 5\n  },\n  \"checks\": [\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"board loaded\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"configured repository is a git repository\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"agents_md_missing\",\n      \"subject\": null,\n      \"message\": \"AGENTS.md missing in workflow directory\",\n      \"fix\": \"add repository workflow instructions for agents\"\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"dispatch found on PATH\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"workflow_entry_missing\",\n      \"subject\": null,\n      \"message\": \"no dispatch executable in workflow directory\",\n      \"fix\": \"ln -sf Dispatch/dispatch dispatch\"\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"completion_missing\",\n      \"subject\": \"fish\",\n      \"message\": \"fish completion installed at /work/home/.config/fish/completions/dispatch.fish\",\n      \"fix\": \"dispatch completion install fish\"\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"completion_missing\",\n      \"subject\": \"bash\",\n      \"message\": \"bash completion installed at /work/home/.local/share/bash-completion/completions/dispatch\",\n      \"fix\": \"dispatch completion install bash\"\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"completion_missing\",\n      \"subject\": \"zsh\",\n      \"message\": \"zsh completion installed at /work/home/.local/share/zsh/site-functions/_dispatch\",\n      \"fix\": \"dispatch completion install zsh\"\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-board installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-plan installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-work installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no orphaned workspaces\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"all done tasks have recorded commits\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no dependency anomalies\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no assignment invariant violations\",\n      \"fix\": null\n    }\n  ]\n}\n",
    "stderr": ""
  },
  "no_claude_md": {
    "argv": [
      "doctor",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"doctor\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/no_claude_md/repo\"\n  },\n  \"summary\": {\n    \"warnings\": 4\n  },\n  \"checks\": [\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"board loaded\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"configured repository is a git repository\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"AGENTS.md found in workflow directory\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"dispatch found on PATH\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"workflow_entry_missing\",\n      \"subject\": null,\n      \"message\": \"no dispatch executable in workflow directory\",\n      \"fix\": \"ln -sf Dispatch/dispatch dispatch\"\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"completion_missing\",\n      \"subject\": \"fish\",\n      \"message\": \"fish completion installed at /work/home/.config/fish/completions/dispatch.fish\",\n      \"fix\": \"dispatch completion install fish\"\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"completion_missing\",\n      \"subject\": \"bash\",\n      \"message\": \"bash completion installed at /work/home/.local/share/bash-completion/completions/dispatch\",\n      \"fix\": \"dispatch completion install bash\"\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"completion_missing\",\n      \"subject\": \"zsh\",\n      \"message\": \"zsh completion installed at /work/home/.local/share/zsh/site-functions/_dispatch\",\n      \"fix\": \"dispatch completion install zsh\"\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-board installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-plan installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-work installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no orphaned workspaces\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"all done tasks have recorded commits\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no dependency anomalies\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no assignment invariant violations\",\n      \"fix\": null\n    }\n  ]\n}\n",
    "stderr": ""
  },
  "old_instructions": {
    "argv": [
      "doctor",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"doctor\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/old_instructions/repo\"\n  },\n  \"summary\": {\n    \"warnings\": 6\n  },\n  \"checks\": [\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"board loaded\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"configured repository is a git repository\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"AGENTS.md found in workflow directory\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"instructions_outdated\",\n      \"subject\": \"AGENTS.md\",\n      \"message\": \"AGENTS.md carries the old long Dispatch instructions; the agent skills now hold them\",\n      \"fix\": \"dispatch skills install, then shorten AGENTS.md to the slim template (README: Upgrading Older Boards)\"\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"instructions_outdated\",\n      \"subject\": \"CLAUDE.md\",\n      \"message\": \"CLAUDE.md carries the old long Dispatch instructions; the agent skills now hold them\",\n      \"fix\": \"dispatch skills install, then shorten CLAUDE.md to the slim template (README: Upgrading Older Boards)\"\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"dispatch found on PATH\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"workflow_entry_missing\",\n      \"subject\": null,\n      \"message\": \"no dispatch executable in workflow directory\",\n      \"fix\": \"ln -sf Dispatch/dispatch dispatch\"\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"completion_missing\",\n      \"subject\": \"fish\",\n      \"message\": \"fish completion installed at /work/home/.config/fish/completions/dispatch.fish\",\n      \"fix\": \"dispatch completion install fish\"\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"completion_missing\",\n      \"subject\": \"bash\",\n      \"message\": \"bash completion installed at /work/home/.local/share/bash-completion/completions/dispatch\",\n      \"fix\": \"dispatch completion install bash\"\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"completion_missing\",\n      \"subject\": \"zsh\",\n      \"message\": \"zsh completion installed at /work/home/.local/share/zsh/site-functions/_dispatch\",\n      \"fix\": \"dispatch completion install zsh\"\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-board installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-plan installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-work installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no orphaned workspaces\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"all done tasks have recorded commits\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no dependency anomalies\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no assignment invariant violations\",\n      \"fix\": null\n    }\n  ]\n}\n",
    "stderr": ""
  },
  "no_board": {
    "argv": [
      "doctor",
      "--json"
    ],
    "code": 1,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"doctor\",\n  \"board\": null,\n  \"summary\": {\n    \"warnings\": 1\n  },\n  \"checks\": [\n    {\n      \"status\": \"warn\",\n      \"kind\": \"board_load_failed\",\n      \"subject\": null,\n      \"message\": \"could not load Dispatch board\",\n      \"fix\": \"run dispatch normalize after resolving the load error\"\n    }\n  ]\n}\n",
    "stderr": ""
  },
  "usage": {
    "argv": [
      "doctor",
      "--json",
      "extra"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "{\n  \"schema_version\": 1,\n  \"command\": \"doctor\",\n  \"error\": {\n    \"code\": \"usage\",\n    \"message\": \"Usage: dispatch doctor [--json]\",\n    \"task_id\": null\n  }\n}\n"
  },
  "pre_json": {
    "argv": [
      "doctor",
      "--json"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "Usage: dispatch doctor\n"
  },
  "pre_json_text": {
    "argv": [
      "doctor"
    ],
    "code": 0,
    "stdout": "Dispatch doctor\n[ok] board loaded\n[ok] configured repository is a git repository\n[ok] AGENTS.md found in workflow directory\n[ok] dispatch found on PATH\n[warn] no dispatch executable in workflow directory\n       fix: ln -sf Dispatch/dispatch dispatch\n[ok] fish completion installed at /work/home/.config/fish/completions/dispatch.fish\n[ok] bash completion installed at /work/home/.local/share/bash-completion/completions/dispatch\n[ok] zsh completion installed at /work/home/.local/share/zsh/site-functions/_dispatch\n[ok] no orphaned workspaces\n[ok] all done tasks have recorded commits\n[ok] no dependency anomalies\n[ok] no assignment invariant violations\nSummary: 1 warning\n",
    "stderr": ""
  }
}
