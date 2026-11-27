// Recorded `orca terminal show --terminal <id> --json` and `orca worktree list --json` outputs
// captured from Orca 1.4.256 (AG-03, DO-08). Paths are rewritten under `/work` so unit and worker
// tests can localize them into any temp sandbox. Tests only; Orca never loads this file.
import type { RecordedRun } from './fixtures-actions.ts'
import { RUN_ORCA } from './fixtures-run.ts'

export const HEALTH_REPO_ID = '2095c085-d1ae-479e-b9f7-d66d2d4c40bf'

/** Recorded `orca terminal show --terminal <id> --json` runs from Orca 1.4.256. */
export const HEALTH_TERMINAL_SHOW: Record<string, RecordedRun> = {
  /** Live agent terminal actively producing output (`connected: true`, `lastOutputAt` set, `agentIdentity: "claude"`). */
  live_agent: {
    argv: ['terminal', 'show', '--terminal', 'term_8a5375e4-ec10-4165-b31a-1415fb0c09c7', '--json'],
    code: 0,
    stdout:
      JSON.stringify(
        {
          id: '43ce0d33-71f4-401b-98bc-36f532046e48',
          ok: true,
          result: {
            terminal: {
              handle: 'term_8a5375e4-ec10-4165-b31a-1415fb0c09c7',
              ptyId: `${HEALTH_REPO_ID}::/work/workspaces/repo/claude-DE-01@@502049e9`,
              incarnationId: '11035ecd-31dd-4124-b9ec-d2b34e4d52a4',
              orphaned: false,
              worktreeId: `${HEALTH_REPO_ID}::/work/workspaces/repo/claude-DE-01`,
              worktreePath: '/work/workspaces/repo/claude-DE-01',
              branch: 'refs/heads/claude-DE-01',
              tabId: '01fc175b-f3e6-49ea-a666-d56b283ba3b9',
              leafId: '4aadf954-c626-4d8c-a9f7-cf4afc31466e',
              title: 'Claude Code',
              connected: true,
              writable: true,
              lastOutputAt: 1_795_760_924_900,
              preview: '──────────────────────────────────────────────\n❯\n',
              executionHostId: 'local',
              agentIdentity: 'claude',
              paneRuntimeId: 1,
              rendererGraphEpoch: 0,
              agentWait: null
            }
          },
          _meta: { runtimeId: '710a0e65-06d4-4d0b-aea2-ae9d93fe4e00' }
        },
        null,
        2
      ) + '\n',
    stderr: ''
  },

  /** Live terminal before any PTY output (`connected: true`, `lastOutputAt: null`). */
  live_no_output: {
    argv: ['terminal', 'show', '--terminal', 'term_c6276241-a623-4b6c-b3de-9bce33a8e395', '--json'],
    code: 0,
    stdout:
      JSON.stringify(
        {
          id: '1779564a-6e12-4c35-acbb-867bf908df49',
          ok: true,
          result: {
            terminal: {
              handle: 'term_c6276241-a623-4b6c-b3de-9bce33a8e395',
              ptyId: `${HEALTH_REPO_ID}::/work/workspaces/repo/codex-DE-02@@add233db`,
              incarnationId: 'd0c70741-90ac-4bee-b76d-4a7f1e6b6810',
              orphaned: false,
              worktreeId: `${HEALTH_REPO_ID}::/work/workspaces/repo/codex-DE-02`,
              worktreePath: '/work/workspaces/repo/codex-DE-02',
              branch: 'refs/heads/codex-DE-02',
              tabId: '8383e618-4373-456b-b06d-74127356a473',
              leafId: '9ed566f7-a676-4bb5-a5d1-66600837e8a5',
              title: 'Codex',
              connected: true,
              writable: true,
              lastOutputAt: null,
              preview: 'me@mac codex-DE-02 %',
              executionHostId: 'local',
              agentIdentity: 'codex',
              paneRuntimeId: 1,
              rendererGraphEpoch: 0,
              agentWait: null
            }
          },
          _meta: { runtimeId: '710a0e65-06d4-4d0b-aea2-ae9d93fe4e00' }
        },
        null,
        2
      ) + '\n',
    stderr: ''
  },

  /** Closed agent terminal (`connected: false`, `orphaned: true`, `exitCause: { kind: "operator_close" }`). */
  closed_operator: RUN_ORCA.terminal_show_closed,

  /** Live shell tab (`connected: true`, `lastOutputAt` set, no `agentIdentity`). */
  live_shell: RUN_ORCA.terminal_show_live,

  /** Stale / unknown terminal handle after close or runtime restart (`error.code: "terminal_handle_stale"`). */
  stale_handle: {
    argv: ['terminal', 'show', '--terminal', 'term_00000000-0000-0000-0000-000000000000', '--json'],
    code: 1,
    stdout:
      JSON.stringify(
        {
          id: '20c932c1-8d42-4179-b00e-2995ec54152e',
          ok: false,
          error: {
            code: 'terminal_handle_stale',
            message: 'terminal_handle_stale',
            data: {
              nextSteps: [
                'Terminal handles belong to the Orca server that issued them. If this handle came from a paired server (for example `orca terminal list --environment <server>`), pass the same --environment <server> to this command.'
              ]
            }
          },
          _meta: { runtimeId: '710a0e65-06d4-4d0b-aea2-ae9d93fe4e00' }
        },
        null,
        2
      ) + '\n',
    stderr: ''
  },

  /** Transient runtime error (should NOT falsely flag a terminal as dead). */
  transient_error: {
    argv: ['terminal', 'show', '--terminal', 'term_8a5375e4-ec10-4165-b31a-1415fb0c09c7', '--json'],
    code: 1,
    stdout:
      JSON.stringify(
        {
          id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
          ok: false,
          error: {
            code: 'runtime_busy',
            message: 'Orca runtime is temporarily busy.'
          },
          _meta: { runtimeId: '710a0e65-06d4-4d0b-aea2-ae9d93fe4e00' }
        },
        null,
        2
      ) + '\n',
    stderr: ''
  }
}

/** Builds a recorded `orca terminal show` envelope with custom handle/worktree/lastOutputAt overrides. */
export function recordedTerminalShow(overrides: {
  handle: string
  worktreePath: string
  connected?: boolean
  orphaned?: boolean
  lastOutputAt?: number | null
  title?: string | null
  agentIdentity?: string | null
  exitCause?: { kind: string } | null
}): RecordedRun {
  const connected = overrides.connected ?? true
  const orphaned = overrides.orphaned ?? !connected
  return {
    argv: ['terminal', 'show', '--terminal', overrides.handle, '--json'],
    code: 0,
    stdout:
      JSON.stringify(
        {
          id: 'recorded-terminal-show',
          ok: true,
          result: {
            terminal: {
              handle: overrides.handle,
              ptyId: `${HEALTH_REPO_ID}::${overrides.worktreePath}@@abcd1234`,
              incarnationId: '11035ecd-31dd-4124-b9ec-d2b34e4d52a4',
              orphaned,
              worktreeId: `${HEALTH_REPO_ID}::${overrides.worktreePath}`,
              worktreePath: overrides.worktreePath,
              branch: 'refs/heads/main',
              tabId: '01fc175b-f3e6-49ea-a666-d56b283ba3b9',
              leafId: '4aadf954-c626-4d8c-a9f7-cf4afc31466e',
              title: overrides.title === undefined ? 'Claude Code' : overrides.title,
              connected,
              writable: connected,
              lastOutputAt: overrides.lastOutputAt === undefined ? 1_795_760_924_900 : overrides.lastOutputAt,
              preview: '',
              executionHostId: 'local',
              ...(overrides.agentIdentity === undefined
                ? { agentIdentity: 'claude' }
                : overrides.agentIdentity !== null
                  ? { agentIdentity: overrides.agentIdentity }
                  : {}),
              ...(overrides.exitCause ? { exitCause: overrides.exitCause } : {}),
              paneRuntimeId: connected ? 1 : -1,
              rendererGraphEpoch: 0,
              agentWait: null
            }
          }
        },
        null,
        2
      ) + '\n',
    stderr: ''
  }
}

/** Recorded `orca worktree list --json` envelopes from Orca 1.4.256. */
export function recordedWorktreeList(
  worktrees: { id?: string; repoId?: string; path: string; branch?: string; displayName?: string; isMainWorktree?: boolean }[],
  extra: { truncated?: boolean; omittedHostIds?: string[] } = {}
): string {
  return JSON.stringify(
    {
      id: '13e6a6d9-49af-4cb1-b9c4-7009cf0fa049',
      ok: true,
      result: {
        worktrees: worktrees.map((w) => {
          const repoId = w.repoId ?? HEALTH_REPO_ID
          return {
            id: w.id ?? `${repoId}::${w.path}`,
            repoId,
            hostId: 'local',
            path: w.path,
            branch: `refs/heads/${w.branch ?? 'main'}`,
            isMainWorktree: w.isMainWorktree ?? false,
            displayName: w.displayName ?? w.path.split('/').pop() ?? 'wt',
            isArchived: false,
            linkedIssue: null
          }
        }),
        hostScope: {
          hostIds: ['local'],
          omittedHostIds: extra.omittedHostIds ?? []
        },
        truncated: extra.truncated ?? false
      }
    },
    null,
    2
  )
}
