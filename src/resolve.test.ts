// Matching the focused workspace to a repo, over rows shaped like Orca 1.4.256's CLI output.
import { assert, test } from 'orca/testing'
import { matchByName, matchWorkspace, shortBranch, type FocusedContext, type TerminalRow, type WorktreeRow } from './resolve.ts'
import { terminalRow, worktreeRow } from './test-stubs.ts'

const DISPATCH = '88c0852c-e7da-487b-a48d-214731e97176'
const ALFRED = '8c22fa55-5147-4194-a5d9-c06078d9db71'
const MAILBOX = '706b2162-0000-0000-0000-000000000000'

// Three repos each have a main worktree named "master": the case workspace.changed cannot tell apart.
const WORKTREES: WorktreeRow[] = [
  worktreeRow(DISPATCH, '/Users/me/orca/Dispatch', 'master', 'master', true),
  worktreeRow(DISPATCH, '/Users/me/orca/workspaces/Dispatch/issue-1-github-link', 'issue-1-github-link', 'issue-1-github-link'),
  worktreeRow(ALFRED, '/Users/me/orca/alfred', 'master', 'master', true),
  worktreeRow(ALFRED, '/Users/me/orca/workspaces/alfred/autenticacion', 'PabloMoralesEscandon/autenticacion', 'autenticacion'),
  worktreeRow(MAILBOX, '/Users/me/orca/Mailbox', 'master', 'master', true)
]

const ctx = (displayName: string, branch: string, terminals: string[] = []): FocusedContext => ({
  displayName,
  branch,
  terminals: terminals.map((id) => ({ id, title: 'Terminal 1' }))
})

test('branches compare without refs/heads/', () => {
  assert.equal(shortBranch('refs/heads/PabloMoralesEscandon/x'), 'PabloMoralesEscandon/x')
  assert.equal(shortBranch('main'), 'main')
  assert.equal(shortBranch(null), '')
})

test('a unique name and branch is enough, without listing terminals', async () => {
  let asked = 0
  const m = await matchWorkspace(ctx('autenticacion', 'PabloMoralesEscandon/autenticacion', ['term_1']), WORKTREES, async () => {
    asked++
    return []
  })
  assert.deepEqual(m, { kind: 'found', repoId: ALFRED, worktreePath: '/Users/me/orca/workspaces/alfred/autenticacion', via: 'name' })
  assert.equal(asked, 0)
})

test('"master" in three repos is settled by a terminal of the workspace', async () => {
  assert.equal(matchByName(ctx('master', 'master'), WORKTREES).length, 3)
  const terminals: TerminalRow[] = [
    terminalRow('term_other', DISPATCH, '/Users/me/orca/Dispatch'),
    terminalRow('term_1890cf57', ALFRED, '/Users/me/orca/alfred')
  ]
  const m = await matchWorkspace(ctx('master', 'master', ['term_1890cf57', 'term_b57b2d8d']), WORKTREES, async () => terminals)
  assert.deepEqual(m, { kind: 'found', repoId: ALFRED, worktreePath: '/Users/me/orca/alfred', via: 'terminal' })
})

test('without a terminal an ambiguous name stays ambiguous and lists the candidates', async () => {
  const m = await matchWorkspace(ctx('master', 'master'), WORKTREES, async () => {
    throw new Error('not asked without terminals')
  })
  assert.equal(m.kind, 'ambiguous')
  assert.deepEqual(m.kind === 'ambiguous' && m.candidates.map((c) => c.repoId), [DISPATCH, ALFRED, MAILBOX])

  const unlisted = await matchWorkspace(ctx('master', 'master', ['term_gone']), WORKTREES, async () => null)
  assert.equal(unlisted.kind, 'ambiguous')
})

test('a folder or unknown workspace matches nothing', async () => {
  const m = await matchWorkspace(ctx('notes', ''), WORKTREES, async () => [])
  assert.deepEqual(m, { kind: 'none' })
})
