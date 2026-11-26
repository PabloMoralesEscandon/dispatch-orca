// Recorded output for the Workspaces view (WS-01, DO-09), shaped from Dispatch 0.1.0
// (`dispatch workspace list --json`) and Orca 1.4.256 (`orca worktree list --repo id:<id> --json`).
// Paths are rewritten under `/work` so worker tests can localize them into any temp sandbox.
// Tests and check scenarios use these; Orca never loads this file.
import type { RecordedRun } from './fixtures-actions.ts'

export const WS_REPO_ID = '2095c085-d1ae-479e-b9f7-d66d2d4c40bf'
export const WS_OTHER_REPO_ID = '88c0852c-e7da-487b-a48d-214731e97176'

export const WORKSPACE_LIST_MIXED = {
  schema_version: 1,
  command: 'workspace list',
  board: {
    name: 'Dispatch',
    repo_path: '/work/board/repo'
  },
  query: {
    workspace: null,
    external_id: null
  },
  summary: {
    total: 6,
    returned: 6,
    active: 6,
    removed: 0
  },
  workspaces: [
    {
      id: 'DE-05',
      task_id: 'DE-05',
      task_state: 'done',
      actor: 'claude',
      path: '/work/workspaces/repo/claude-DE-05',
      branch: 'claude-DE-05',
      repo_path: '/work/board/repo',
      state: 'active',
      sequence_tasks: [],
      review_gate: null,
      adopted: true,
      external_id: `orca:${WS_REPO_ID}::/work/workspaces/repo/claude-DE-05`,
      created_at: 1795608638,
      updated_at: 1795608638
    },
    {
      id: 'DE-04',
      task_id: 'DE-04',
      task_state: 'done',
      actor: 'claude',
      path: '/work/workspaces/repo/claude-DE-04',
      branch: 'claude-DE-04',
      repo_path: '/work/board/repo',
      state: 'active',
      sequence_tasks: [],
      review_gate: null,
      adopted: true,
      external_id: `orca:${WS_REPO_ID}::/work/workspaces/repo/claude-DE-04`,
      created_at: 1795613599,
      updated_at: 1795613599
    },
    {
      id: 'DE-02',
      task_id: 'DE-02',
      task_state: 'review',
      actor: 'codex',
      path: '/work/workspaces/repo/codex-DE-02',
      branch: 'codex-DE-02',
      repo_path: '/work/board/repo',
      state: 'active',
      sequence_tasks: [],
      review_gate: null,
      adopted: false,
      external_id: null,
      created_at: 1795677123,
      updated_at: 1795677123
    },
    {
      id: 'DE-01',
      task_id: 'DE-01',
      task_state: 'doing',
      actor: 'antigravity',
      path: '/work/workspaces/repo/antigravity-DE-01',
      branch: 'antigravity-DE-01',
      repo_path: '/work/board/repo',
      state: 'active',
      sequence_tasks: [],
      review_gate: null,
      adopted: true,
      external_id: `orca:${WS_REPO_ID}::/work/workspaces/repo/antigravity-DE-01`,
      created_at: 1795680609,
      updated_at: 1795680609
    },
    {
      id: 'DE-03',
      task_id: 'DE-03',
      task_state: 'doing',
      actor: 'claude',
      path: '/work/workspaces/repo/claude-DE-03',
      branch: 'claude-DE-03',
      repo_path: '/work/board/repo',
      state: 'active',
      sequence_tasks: ['DE-03', 'DE-06'],
      review_gate: 'DE-06',
      adopted: true,
      external_id: 'orca:wt2:local:11111111-2222-3333-4444-555555555555',
      created_at: 1795680610,
      updated_at: 1795680610
    },
    {
      id: 'DO-01',
      task_id: 'DO-01',
      task_state: 'doing',
      actor: 'codex',
      path: '/work/workspaces/repo/local-only-DO-01',
      branch: 'agent/codex/DO-01',
      repo_path: '/work/board/repo',
      state: 'active',
      sequence_tasks: [],
      review_gate: null,
      adopted: false,
      external_id: null,
      created_at: 1795680612,
      updated_at: 1795680612
    }
  ]
}

export const WORKSPACE_LIST_EMPTY = {
  schema_version: 1,
  command: 'workspace list',
  board: {
    name: 'Dispatch',
    repo_path: '/work/board/repo'
  },
  query: {
    workspace: null,
    external_id: null
  },
  summary: {
    total: 0,
    returned: 0,
    active: 0,
    removed: 0
  },
  workspaces: []
}

export const ORCA_WORKTREES_MIXED = [
  {
    id: `${WS_REPO_ID}::/work/board/repo`,
    identity: { key: 'wt2:local:00000000-0000-0000-0000-000000000001', executionHostId: 'local', instanceId: '00000000-0000-0000-0000-000000000001' },
    repoId: WS_REPO_ID,
    hostId: 'local',
    path: '/work/board/repo',
    branch: 'refs/heads/main',
    isMainWorktree: true,
    displayName: 'main',
    isArchived: false,
    linkedIssue: null
  },
  {
    id: `${WS_REPO_ID}::/work/workspaces/repo/antigravity-DE-01`,
    identity: { key: 'wt2:local:aaaaaaaa-1111-2222-3333-444444444444', executionHostId: 'local', instanceId: 'aaaaaaaa-1111-2222-3333-444444444444' },
    repoId: WS_REPO_ID,
    hostId: 'local',
    path: '/work/workspaces/repo/antigravity-DE-01',
    branch: 'refs/heads/antigravity-DE-01',
    isMainWorktree: false,
    displayName: 'antigravity-DE-01',
    isArchived: false,
    linkedIssue: 9
  },
  {
    id: `${WS_REPO_ID}::/work/workspaces/repo/codex-DE-02`,
    identity: { key: 'wt2:local:bbbbbbbb-1111-2222-3333-444444444444', executionHostId: 'local', instanceId: 'bbbbbbbb-1111-2222-3333-444444444444' },
    repoId: WS_REPO_ID,
    hostId: 'local',
    path: '/work/workspaces/repo/codex-DE-02',
    branch: 'refs/heads/hotfix-DE-02',
    isMainWorktree: false,
    displayName: 'codex-DE-02',
    isArchived: false,
    linkedIssue: null
  },
  {
    id: `${WS_REPO_ID}::/work/workspaces/repo/claude-DE-03`,
    identity: { key: 'wt2:local:11111111-2222-3333-4444-555555555555', executionHostId: 'local', instanceId: '11111111-2222-3333-4444-555555555555' },
    repoId: WS_REPO_ID,
    hostId: 'local',
    path: '/work/workspaces/repo/claude-DE-03',
    branch: 'refs/heads/claude-DE-03',
    isMainWorktree: false,
    displayName: 'claude-DE-03',
    isArchived: false,
    linkedIssue: null
  },
  {
    id: `${WS_REPO_ID}::/work/workspaces/repo/claude-DE-04`,
    identity: { key: 'wt2:local:cccccccc-1111-2222-3333-444444444444', executionHostId: 'local', instanceId: 'cccccccc-1111-2222-3333-444444444444' },
    repoId: WS_REPO_ID,
    hostId: 'local',
    path: '/work/workspaces/repo/claude-DE-04',
    branch: 'refs/heads/claude-DE-04',
    isMainWorktree: false,
    displayName: 'claude-DE-04',
    isArchived: false,
    linkedIssue: null
  },
  {
    id: `${WS_REPO_ID}::/work/workspaces/repo/manual-spike`,
    identity: { key: 'wt2:local:dddddddd-1111-2222-3333-444444444444', executionHostId: 'local', instanceId: 'dddddddd-1111-2222-3333-444444444444' },
    repoId: WS_REPO_ID,
    hostId: 'local',
    path: '/work/workspaces/repo/manual-spike',
    branch: 'refs/heads/manual-spike',
    isMainWorktree: false,
    displayName: 'manual-spike',
    isArchived: false,
    linkedIssue: null
  },
  {
    id: `${WS_OTHER_REPO_ID}::/work/workspaces/other/other-branch`,
    identity: { key: 'wt2:local:eeeeeeee-1111-2222-3333-444444444444', executionHostId: 'local', instanceId: 'eeeeeeee-1111-2222-3333-444444444444' },
    repoId: WS_OTHER_REPO_ID,
    hostId: 'local',
    path: '/work/workspaces/other/other-branch',
    branch: 'refs/heads/other-branch',
    isMainWorktree: false,
    displayName: 'other-branch',
    isArchived: false,
    linkedIssue: null
  }
]

/** Recorded refusal from Dispatch builds before `workspace list --json` (Dispatch#2). */
export const WORKSPACE_LIST_RUNS: Record<string, RecordedRun> = {
  mixed: {
    argv: ['workspace', 'list', '--json'],
    code: 0,
    stdout: JSON.stringify(WORKSPACE_LIST_MIXED, null, 2) + '\n',
    stderr: ''
  },
  empty: {
    argv: ['workspace', 'list', '--json'],
    code: 0,
    stdout: JSON.stringify(WORKSPACE_LIST_EMPTY, null, 2) + '\n',
    stderr: ''
  },
  old_usage: {
    argv: ['workspace', 'list', '--json'],
    code: 1,
    stdout: '',
    stderr: 'Usage: dispatch workspace list\n'
  },
  locked_json: {
    argv: ['workspace', 'list', '--json'],
    code: 1,
    stdout: '',
    stderr:
      JSON.stringify({
        schema_version: 1,
        command: 'workspace list',
        error: { code: 'board_locked', message: 'Dispatch board is being updated; retry shortly.', task_id: null }
      }) + '\n'
  }
}
