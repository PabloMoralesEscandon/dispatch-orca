// The argv DO-07 will run to give a task its worktree with its issue linked (ADR 0009).
import { assert, test } from 'orca/testing'
import { parseTask } from './board.ts'
import { LIST_ISSUE } from './fixtures-issues.ts'
import type { IssueLink } from './protocol.ts'
import { referenceAddArgs, worktreeCreateArgs } from './worktree.ts'

const REPO = '2095c085-d1ae-479e-b9f7-d66d2d4c40bf'
const SLUG = 'PabloMoralesEscandon/dispatch-orca'
/** DE-02's issue as Dispatch printed it: PabloMoralesEscandon/dispatch-orca#6. */
const OWN = parseTask(LIST_ISSUE.tasks[1])!.issue as IssueLink
const OTHER: IssueLink = { repo: 'acme/widgets', number: 7, url: 'https://github.com/acme/widgets/issues/7' }
const BASE = ['worktree', 'create', '--repo', `id:${REPO}`, '--name', 'claude-DE-02', '--no-parent']

test('an issue in the repo itself goes in as --issue <N>, and its URL is attached afterwards', () => {
  const plan = worktreeCreateArgs({ repoId: REPO, name: 'claude-DE-02', issue: OWN, repoSlug: SLUG })
  assert.deepEqual(plan, { ok: true, create: [...BASE, '--issue', '6'], attach: 'https://github.com/PabloMoralesEscandon/dispatch-orca/issues/6' })
  // Orca's own slug can differ in case from the one Dispatch stored.
  const lower = worktreeCreateArgs({ repoId: REPO, name: 'claude-DE-02', issue: OWN, repoSlug: SLUG.toLowerCase() })
  assert.ok(lower.ok && lower.create.includes('--issue'))
})

test('an issue in another repo is never named by number: it goes in as --reference <URL>', () => {
  assert.deepEqual(worktreeCreateArgs({ repoId: REPO, name: 'claude-DE-02', issue: OTHER, repoSlug: SLUG }), {
    ok: true,
    create: [...BASE, '--reference', OTHER.url],
    attach: null
  })
  const noRemote = worktreeCreateArgs({ repoId: REPO, name: 'claude-DE-02', issue: OWN, repoSlug: null })
  assert.ok(noRemote.ok && !noRemote.create.includes('--issue') && noRemote.create.includes('--reference'), 'no known remote: by URL')
})

test('--issue and --reference are never both passed (orca refuses the mix)', () => {
  for (const [issue, repoSlug] of [[OWN, SLUG], [OTHER, SLUG], [OWN, null]] as const) {
    const plan = worktreeCreateArgs({ repoId: REPO, name: 'w', issue, repoSlug })
    assert.ok(plan.ok)
    if (plan.ok) assert.ok(!(plan.create.includes('--issue') && plan.create.includes('--reference')))
  }
})

test('no issue: no link flags, nothing to attach', () => {
  assert.deepEqual(worktreeCreateArgs({ repoId: REPO, name: 'claude-DE-02', issue: null, repoSlug: SLUG }), { ok: true, create: BASE, attach: null })
})

test('nothing can be read as an option, and a bad issue is refused', () => {
  assert.equal(worktreeCreateArgs({ repoId: '--json', name: 'w', issue: null, repoSlug: null }).ok, false)
  assert.equal(worktreeCreateArgs({ repoId: REPO, name: '-w', issue: null, repoSlug: null }).ok, false)
  assert.equal(worktreeCreateArgs({ repoId: REPO, name: 'two words', issue: null, repoSlug: null }).ok, false)
  assert.equal(worktreeCreateArgs({ repoId: REPO, name: 'w', issue: { ...OWN, number: 0 }, repoSlug: SLUG }).ok, false)
  assert.equal(worktreeCreateArgs({ repoId: REPO, name: 'w', issue: { ...OWN, url: 'javascript:alert(1)' }, repoSlug: SLUG }).ok, false)
})

test('the follow-up attaches the URL to the new worktree by id', () => {
  const id = `${REPO}::/Users/me/orca/workspaces/dispatch-orca/claude-DE-02`
  assert.deepEqual(referenceAddArgs(OWN.url, id), ['reference', 'add', OWN.url, '--worktree', `id:${id}`])
})
