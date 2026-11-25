// Output recorded on 2026-11-25 for the Setup check of the orca and gh CLIs (ST-03, issue #21).
// Tests use these; Orca never loads this file.
// - orca: the CLI bundled with Orca 1.4.256 (`Orca.app/Contents/Resources/bin/orca`).
// - gh 2.96.0. Logged out ran with an empty GH_CONFIG_DIR and no GH_TOKEN. The bad token runs used
//   GH_TOKEN=ghp_invalid… with an empty GH_CONFIG_DIR. The logged-in account is renamed `octocat`.
// - gh_json_refused: no recorded gh build without `auth status --json` was at hand. This is gh 2.96's
//   own refusal of an unknown flag (`--bogus`), with the flag renamed to `--json`.
// - gh_text_logged_in_as: the "Logged in to <host> as <login>" wording of gh builds before 2.40.
//   Written by hand, not recorded.
import type { RecordedRun } from './fixtures-actions.ts'

export const SETUP_ORCA: Record<'version', RecordedRun> = {
  version: { argv: ['--version'], code: 0, stdout: '1.4.256\n', stderr: '' }
}

export type GhRun =
  | 'version'
  | 'json_logged_in'
  | 'json_logged_out'
  | 'json_bad_token'
  | 'json_refused'
  | 'text_logged_in'
  | 'text_logged_in_as'
  | 'text_logged_out'
  | 'text_bad_token'

const JSON_ARGV = ['auth', 'status', '--json', 'hosts']
const TEXT_ARGV = ['auth', 'status']

export const SETUP_GH: Record<GhRun, RecordedRun> = {
  version: {
    argv: ['--version'],
    code: 0,
    stdout: 'gh version 2.96.0 (2026-07-02)\nhttps://github.com/cli/cli/releases/tag/v2.96.0\n',
    stderr: ''
  },
  json_logged_in: {
    argv: JSON_ARGV,
    code: 0,
    stdout:
      '{"hosts":{"github.com":[{"state":"success","active":true,"host":"github.com","login":"octocat","tokenSource":"keyring","scopes":"gist, read:org, repo, workflow","gitProtocol":"ssh"}]}}\n',
    stderr: ''
  },
  json_logged_out: {
    argv: JSON_ARGV,
    code: 0,
    stdout: '{"hosts":{}}\n',
    stderr: 'You are not logged into any GitHub hosts. To log in, run: gh auth login\n'
  },
  json_bad_token: {
    argv: JSON_ARGV,
    code: 0,
    stdout:
      '{"hosts":{"github.com":[{"state":"error","error":"non-200 OK status code: 401 Unauthorized body: \\"{\\\\r\\\\n  \\\\\\"message\\\\\\": \\\\\\"Bad credentials\\\\\\",\\\\r\\\\n  \\\\\\"documentation_url\\\\\\": \\\\\\"https://docs.github.com/rest\\\\\\",\\\\r\\\\n  \\\\\\"status\\\\\\": \\\\\\"401\\\\\\"\\\\r\\\\n}\\"","active":true,"host":"github.com","login":"","tokenSource":"GH_TOKEN","gitProtocol":"https"}]}}\n',
    stderr: ''
  },
  json_refused: {
    argv: JSON_ARGV,
    code: 1,
    stdout: '',
    stderr:
      'unknown flag: --json\n\nUsage:  gh auth status [flags]\n\nFlags:\n  -a, --active            Display the active account only\n  -h, --hostname string   Check only a specific hostname\'s auth status\n  -t, --show-token        Display the auth token\n  \n'
  },
  text_logged_in: {
    argv: TEXT_ARGV,
    code: 0,
    stdout:
      "github.com\n  ✓ Logged in to github.com account octocat (keyring)\n  - Active account: true\n  - Git operations protocol: ssh\n  - Token: gho_************************************\n  - Token scopes: 'gist', 'read:org', 'repo', 'workflow'\n",
    stderr: ''
  },
  text_logged_in_as: {
    argv: TEXT_ARGV,
    code: 0,
    stdout: '',
    stderr:
      "github.com\n  ✓ Logged in to github.com as octocat (keyring)\n  ✓ Git operations for github.com configured to use ssh protocol.\n  ✓ Token: gho_************************************\n  ✓ Token scopes: gist, read:org, repo, workflow\n"
  },
  text_logged_out: {
    argv: TEXT_ARGV,
    code: 1,
    stdout: '',
    stderr: 'You are not logged into any GitHub hosts. To log in, run: gh auth login\n'
  },
  text_bad_token: {
    argv: TEXT_ARGV,
    code: 1,
    stdout: '',
    stderr:
      'github.com\n  X Failed to log in to github.com using token (GH_TOKEN)\n  - Active account: true\n  - The token in GH_TOKEN is invalid.\n'
  }
}
