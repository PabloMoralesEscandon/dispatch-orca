// Output recorded for the Setup check of board health (ST-02, issue #21; ST-07, issue #73), with the
// temporary root rewritten to /work. Each run used a fresh board (`dispatch init repo` in
// /work/<scenario>, repo a git repository), in the order listed, sharing one HOME (/work/home) that
// starts empty: completions are missing until `clean` installs them, so later runs see them
// installed (the 2026-11-25 runs below shared their own HOME the same way, so pre_json_text does).
// Tests use these; Orca never loads this file.
// master (PabloMoralesEscandon/Dispatch d3e7526, recorded 2026-12-02), skills-only (Dispatch ADR 0014):
// init writes no AGENTS.md or CLAUDE.md and doctor no longer checks for them.
// - fresh:                 as init left it: the dispatch entry and the shell completions missing.
// - clean:                 plus the dispatch symlink and the three completions: no warnings.
// - template_instructions: the long pre-skills AGENTS.md and the slim CLAUDE.md template copied in
//                          (Dispatch tests/fixtures): only `info` notes (instructions_redundant).
// - outside_workspace:     a workspace in /work/workspaces, outside the workflow directory, with
//                          the skills only in project scope: skills_project_only.
// - no_board:              run in an empty directory: board_load_failed on stdout, exit 1.
// - usage:                 an extra argument: a JSON usage error on stderr.
// Older boards, recorded 2026-11-25 with b6818f5 (`doctor --json` since 913c26f, before ADR 0014),
// which still checked the instruction files:
// - old_no_agents_md:      AGENTS.md and CLAUDE.md deleted: agents_md_missing (run in /work/no_instructions).
// - old_instructions:      the long pre-skills AGENTS.md and CLAUDE.md copied in: instructions_outdated.
// pre_json (913c26f^, doctor without --json), on a fresh board:
// - pre_json:              `doctor --json` refused with its usage line.
// - pre_json_text:         `doctor`, the text report the check falls back to.
import type { RecordedRun } from './fixtures-actions.ts'

export type DoctorScenario =
  | "fresh"
  | "clean"
  | "template_instructions"
  | "outside_workspace"
  | "no_board"
  | "usage"
  | "old_no_agents_md"
  | "old_instructions"
  | "pre_json"
  | "pre_json_text"

export const DOCTOR: Record<DoctorScenario, RecordedRun> = {
  "fresh": {
    "argv": [
      "doctor",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"doctor\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/fresh/repo\"\n  },\n  \"summary\": {\n    \"warnings\": 4\n  },\n  \"checks\": [\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"board loaded\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"configured repository is a git repository\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"dispatch found on PATH\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"workflow_entry_missing\",\n      \"subject\": null,\n      \"message\": \"no dispatch executable in workflow directory\",\n      \"fix\": \"ln -sf Dispatch/dispatch dispatch\"\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"completion_missing\",\n      \"subject\": \"fish\",\n      \"message\": \"fish completion installed at /work/home/.config/fish/completions/dispatch.fish\",\n      \"fix\": \"dispatch completion install fish\"\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"completion_missing\",\n      \"subject\": \"bash\",\n      \"message\": \"bash completion installed at /work/home/.local/share/bash-completion/completions/dispatch\",\n      \"fix\": \"dispatch completion install bash\"\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"completion_missing\",\n      \"subject\": \"zsh\",\n      \"message\": \"zsh completion installed at /work/home/.local/share/zsh/site-functions/_dispatch\",\n      \"fix\": \"dispatch completion install zsh\"\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-board installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-plan installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-work installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no orphaned workspaces\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"all done tasks have recorded commits\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no dependency anomalies\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no assignment invariant violations\",\n      \"fix\": null\n    }\n  ]\n}\n",
    "stderr": ""
  },
  "clean": {
    "argv": [
      "doctor",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"doctor\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/clean/repo\"\n  },\n  \"summary\": {\n    \"warnings\": 0\n  },\n  \"checks\": [\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"board loaded\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"configured repository is a git repository\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"dispatch found on PATH\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"workflow dispatch entry is a symlink\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"fish completion installed at /work/home/.config/fish/completions/dispatch.fish\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"bash completion installed at /work/home/.local/share/bash-completion/completions/dispatch\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"zsh completion installed at /work/home/.local/share/zsh/site-functions/_dispatch\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-board installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-plan installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-work installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no orphaned workspaces\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"all done tasks have recorded commits\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no dependency anomalies\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no assignment invariant violations\",\n      \"fix\": null\n    }\n  ]\n}\n",
    "stderr": ""
  },
  "template_instructions": {
    "argv": [
      "doctor",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"doctor\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/template_instructions/repo\"\n  },\n  \"summary\": {\n    \"warnings\": 1\n  },\n  \"checks\": [\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"board loaded\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"configured repository is a git repository\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"info\",\n      \"kind\": \"instructions_redundant\",\n      \"subject\": \"AGENTS.md\",\n      \"message\": \"AGENTS.md contains only the Dispatch template; the agent skills replace it and it can be removed\",\n      \"fix\": \"remove AGENTS.md once the agent skills are installed\"\n    },\n    {\n      \"status\": \"info\",\n      \"kind\": \"instructions_redundant\",\n      \"subject\": \"CLAUDE.md\",\n      \"message\": \"CLAUDE.md contains only the Dispatch template; the agent skills replace it and it can be removed\",\n      \"fix\": \"remove CLAUDE.md once the agent skills are installed\"\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"dispatch found on PATH\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"workflow_entry_missing\",\n      \"subject\": null,\n      \"message\": \"no dispatch executable in workflow directory\",\n      \"fix\": \"ln -sf Dispatch/dispatch dispatch\"\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"fish completion installed at /work/home/.config/fish/completions/dispatch.fish\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"bash completion installed at /work/home/.local/share/bash-completion/completions/dispatch\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"zsh completion installed at /work/home/.local/share/zsh/site-functions/_dispatch\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-board installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-plan installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-work installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no orphaned workspaces\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"all done tasks have recorded commits\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no dependency anomalies\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no assignment invariant violations\",\n      \"fix\": null\n    }\n  ]\n}\n",
    "stderr": ""
  },
  "outside_workspace": {
    "argv": [
      "doctor",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"doctor\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/outside_workspace/repo\"\n  },\n  \"summary\": {\n    \"warnings\": 2\n  },\n  \"checks\": [\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"board loaded\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"configured repository is a git repository\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"dispatch found on PATH\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"workflow_entry_missing\",\n      \"subject\": null,\n      \"message\": \"no dispatch executable in workflow directory\",\n      \"fix\": \"ln -sf Dispatch/dispatch dispatch\"\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"fish completion installed at /work/home/.config/fish/completions/dispatch.fish\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"bash completion installed at /work/home/.local/share/bash-completion/completions/dispatch\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"zsh completion installed at /work/home/.local/share/zsh/site-functions/_dispatch\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-board installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-plan installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-work installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"skills_project_only\",\n      \"subject\": null,\n      \"message\": \"agent skills are installed only in project scope, but workspace DE-01 lives outside the workflow directory\",\n      \"fix\": \"dispatch skills install --global\"\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"workspace DE-01 path exists\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no orphaned workspaces\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"all done tasks have recorded commits\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no dependency anomalies\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no assignment invariant violations\",\n      \"fix\": null\n    }\n  ]\n}\n",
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
  "old_no_agents_md": {
    "argv": [
      "doctor",
      "--json"
    ],
    "code": 0,
    "stdout": "{\n  \"schema_version\": 1,\n  \"command\": \"doctor\",\n  \"board\": {\n    \"name\": \"Dispatch\",\n    \"repo_path\": \"/work/no_instructions/repo\"\n  },\n  \"summary\": {\n    \"warnings\": 5\n  },\n  \"checks\": [\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"board loaded\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"configured repository is a git repository\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"agents_md_missing\",\n      \"subject\": null,\n      \"message\": \"AGENTS.md missing in workflow directory\",\n      \"fix\": \"add repository workflow instructions for agents\"\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"dispatch found on PATH\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"workflow_entry_missing\",\n      \"subject\": null,\n      \"message\": \"no dispatch executable in workflow directory\",\n      \"fix\": \"ln -sf Dispatch/dispatch dispatch\"\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"completion_missing\",\n      \"subject\": \"fish\",\n      \"message\": \"fish completion installed at /work/home/.config/fish/completions/dispatch.fish\",\n      \"fix\": \"dispatch completion install fish\"\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"completion_missing\",\n      \"subject\": \"bash\",\n      \"message\": \"bash completion installed at /work/home/.local/share/bash-completion/completions/dispatch\",\n      \"fix\": \"dispatch completion install bash\"\n    },\n    {\n      \"status\": \"warn\",\n      \"kind\": \"completion_missing\",\n      \"subject\": \"zsh\",\n      \"message\": \"zsh completion installed at /work/home/.local/share/zsh/site-functions/_dispatch\",\n      \"fix\": \"dispatch completion install zsh\"\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-board installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-plan installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"skill dispatch-work installed (3 copies)\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no orphaned workspaces\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"all done tasks have recorded commits\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no dependency anomalies\",\n      \"fix\": null\n    },\n    {\n      \"status\": \"ok\",\n      \"kind\": null,\n      \"subject\": null,\n      \"message\": \"no assignment invariant violations\",\n      \"fix\": null\n    }\n  ]\n}\n",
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
