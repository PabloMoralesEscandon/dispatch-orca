// The task inspector, the task and group forms, and running the panel's actions (ADR 0008). Every
// action is one `board.act` request; the worker runs `dispatch … --json` as actor `user` and
// answers Dispatch's result and the fresh board. Errors are drawn next to what caused them: under
// the inspector's actions, in a group, or in the form (where they stay with the unsent draft).
import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Checkbox,
  Code,
  Collapsible,
  EmptyState,
  Heading,
  Input,
  KeyValue,
  Link,
  plugin,
  read,
  RelativeTime,
  Row,
  Select,
  set,
  shell,
  Skeleton,
  Stack,
  Text,
  Textarea,
  type OrcaNode
} from 'orca'
import { ACTION_LABELS, actionArgs, actionErrorTitle, describeResult, issueRef, offeredActions, requestError } from './actions.ts'
import { acting, applied, isActing, scopeKey, screenClosed, showLog } from './acting.ts'
import { progressBadge, progressForTask } from './agent-progress.ts'
import { AgentProgressSection, readAgentProgress, sendAgentBack } from './agent-progress-panel.tsx'
import { DiffView, hasDiff, loadDiff, syncDiff } from './diff-panel.tsx'
import { issueLabel } from './filters.ts'
import { loadCallback, ReviewCallbackSection } from './review-callback-panel.tsx'
import { RunSection } from './run-panel.tsx'
import { stateTone } from './state-tone.ts'
import { BlockedNote, blockedReason } from './setup-panel.tsx'
import type { ActionAnswer, ActionError, ActionResult, BoardData, SendBackAnswer, TaskAction, TaskDetail, TaskView, ViewError } from './protocol.ts'

/** What the board area shows instead of the task list, per board directory. */
export type Screen =
  | { kind: 'task'; id: string }
  | { kind: 'edit'; id: string }
  /** The task's diff (BP-05); Back returns to the task. */
  | { kind: 'diff'; id: string }
  | { kind: 'new-task'; group?: string }
  | { kind: 'new-group' }

/** Kept across runs, so the panel reopens on the task the person was looking at. */
export const screens = atom<Record<string, Screen>>('screens', {}, { persist: 'plugin' })

type Detail = {
  dir: string
  id: string
  /** The board stamp this detail was asked for; a board with another stamp asks again. */
  stamp: string | null
  status: 'loading' | 'ok' | 'error'
  task: TaskDetail | null
  error: ViewError | null
}
const detail = atom<Detail | null>('taskDetail', null)

type Outcome = { ok: true; text: string } | { ok: false; error: ActionError }
/** The last action's result per `<dir>\n<scope>` (scope: `task:<id>`, `group:<id>`, `board`); this run only. */
const outcomes = atom<Record<string, Outcome>>('outcomes', {})

/** How long a short non-obvious result message stays before clearing itself (ADR 0008). */
export const NOTICE_TIMEOUT_MS = 5_000
let noticeTimeoutMs = NOTICE_TIMEOUT_MS
const outcomeTimers = new Map<string, ReturnType<typeof setTimeout>>()

/** Overrides the self-clearing notice timeout; tests pass a short duration and reset afterwards. */
export function setNoticeTimeout(ms = NOTICE_TIMEOUT_MS): void {
  noticeTimeoutMs = ms
}

function cancelOutcomeTimer(k: string): void {
  const timer = outcomeTimers.get(k)
  if (timer !== undefined) {
    clearTimeout(timer)
    outcomeTimers.delete(k)
  }
}

/** Cancels every pending notice timeout; the panel calls it when unmounting. */
export function clearOutcomeTimers(): void {
  for (const timer of outcomeTimers.values()) clearTimeout(timer)
  outcomeTimers.clear()
}

/** An unsent form: its fields and, when Dispatch refused it, why. Kept across runs like the Create board draft. */
export type FormDraft = { values: Record<string, string>; flags?: Record<string, boolean>; error?: ActionError | null }
export const formDrafts = atom<Record<string, FormDraft>>('formDrafts', {}, { persist: 'plugin' })

const confirming = atom<{ dir: string; id: string; force: boolean } | null>('confirmDelete', null)
/** The dependency picked in the inspector's Add dependency select, per `<dir>\n<id>`. */
const depPick = atom<Record<string, string>>('depPick', {})
const movePick = atom<Record<string, string>>('movePick', {})

/** How many history entries the inspector lists, newest first. */
export const HISTORY_SHOWN = 20

export { isActing, setActionHooks, type ActionHooks } from './acting.ts'

const key = scopeKey

export function screenOf(dir: string): Screen | null {
  return read(screens)[dir] ?? null
}

export function openScreen(dir: string, screen: Screen | null): void {
  const all = { ...read(screens) }
  if (screen) all[dir] = screen
  else delete all[dir]
  set(screens, all)
  set(confirming, null)
  if (!screen) screenClosed(dir)
}

export function openTask(board: BoardData, id: string): void {
  openScreen(board.dir, { kind: 'task', id })
  syncDetail(board)
}

/** Shows the task's diff in place of the inspector (BP-05). */
export function openDiff(board: BoardData, id: string): void {
  openScreen(board.dir, { kind: 'diff', id })
  void loadDiff(board.dir, id, board.stamp)
}

/** The inspected task's id on `board`, if the inspector or its edit form is open. */
function inspectedId(dir: string): string | null {
  const s = screenOf(dir)
  return s && (s.kind === 'task' || s.kind === 'edit') ? s.id : null
}

/**
 * Asks for the inspected task in full when the board shown is newer than the detail held (or the
 * task changed). The panel calls it after every board it draws; it never runs while rendering.
 */
export function syncDetail(board: BoardData | null): void {
  if (!board) return
  const s = screenOf(board.dir)
  if (s?.kind === 'diff') return syncDiff(board, s.id)
  const id = inspectedId(board.dir)
  if (!id) return
  const d = read(detail)
  if (d && d.dir === board.dir && d.id === id && d.stamp === board.stamp) return
  void loadDetail(board.dir, id, board.stamp)
}

let detailSeq = 0

export async function loadDetail(dir: string, id: string, stamp: string | null): Promise<void> {
  const mine = ++detailSeq
  const before = read(detail)
  const keep = before && before.dir === dir && before.id === id ? before.task : null
  set(detail, { dir, id, stamp, status: 'loading', task: keep, error: null })
  void loadCallback(dir, id)
  try {
    const answer = await plugin.request('task.show', { dir, id })
    if (mine !== detailSeq) return
    set(
      detail,
      answer.ok
        ? { dir, id, stamp, status: 'ok', task: answer.task, error: null }
        : { dir, id, stamp, status: 'error', task: null, error: answer.error }
    )
  } catch (e) {
    if (mine === detailSeq) set(detail, { dir, id, stamp, status: 'error', task: null, error: requestError(e) })
  }
}

/** Sends one action. The answer's board goes to the panel; the caller decides where the outcome shows. */
async function send(dir: string, scope: string, action: TaskAction): Promise<ActionAnswer> {
  set(acting, key(dir, scope))
  let board: BoardData | null = null
  try {
    const answer = await plugin.request('board.act', { dir, action }, { timeoutMs: 60_000 })
    if (answer.ok) board = answer.board
    return answer
  } catch (e) {
    return { ok: false, error: requestError(e) }
  } finally {
    set(acting, null)
    applied(board)
  }
}

/** Runs an action and shows its outcome at `scope`: errors always, successes only when non-obvious. */
export async function act(dir: string, scope: string, action: TaskAction, onDone?: (answer: ActionAnswer) => void): Promise<void> {
  if (isActing()) return
  const answer = await send(dir, scope, action)
  if (answer.ok) setResultOutcome(dir, scope, answer.result, action)
  else setOutcome(dir, scope, { ok: false, error: answer.error })
  onDone?.(answer)
}

function setResultOutcome(dir: string, scope: string, result: ActionResult, sent?: TaskAction): void {
  const text = describeResult(result, sent)
  setOutcome(dir, scope, text ? { ok: true, text } : null)
}

/** Shows a short, self-clearing success note at `scope` (the graph's action bar says what its press did, MV-10). */
export function noteOutcome(dir: string, scope: string, text: string): void {
  setOutcome(dir, scope, { ok: true, text })
}

function setOutcome(dir: string, scope: string, outcome: Outcome | null): void {
  const k = key(dir, scope)
  cancelOutcomeTimer(k)
  const current = read(outcomes)
  if (!outcome && !(k in current)) return
  const all = { ...current }
  if (outcome) all[k] = outcome
  else delete all[k]
  set(outcomes, all)
  if (outcome?.ok) {
    const timer = setTimeout(() => {
      if (outcomeTimers.get(k) !== timer) return
      outcomeTimers.delete(k)
      const now = read(outcomes)
      if (now[k] !== outcome) return
      const next = { ...now }
      delete next[k]
      set(outcomes, next)
    }, noticeTimeoutMs)
    outcomeTimers.set(k, timer)
  }
}

/** Shows a terminal-switch failure at `scope`, or clears an earlier one after a successful switch. */
export function reportTerminalOutcome(dir: string, scope: string, error: ActionError | null): void {
  if (error) {
    setOutcome(dir, scope, { ok: false, error })
    return
  }
  const existing = read(outcomes)[key(dir, scope)]
  if (existing && !existing.ok && (existing.error.code === 'terminal_switch_failed' || existing.error.code === 'orca_not_found'))
    setOutcome(dir, scope, null)
}

/** Shows what Send back did at `scope` (AG-04): a short notice when it reached the agent, else why not. */
export function reportSendBackOutcome(dir: string, scope: string, answer: SendBackAnswer): void {
  if (!answer.ok) {
    setOutcome(dir, scope, { ok: false, error: answer.error })
    return
  }
  const who = answer.agent.trim() || 'The agent'
  const text = answer.confirmed
    ? `Sent ${who} back to ${answer.taskId}: it started working on it.`
    : `Typed the nudge into ${who}'s terminal, but Orca did not see it start a turn. Open its terminal to check.`
  setOutcome(dir, scope, { ok: true, text })
}

/**
 * Opens a linked issue in the browser (`shell.openExternal`; it must run from a press). Orca may
 * ask the person first; a cancel says nothing. Anything else that keeps it closed shows at `scope`.
 */
export async function openIssue(dir: string, scope: string, url: string): Promise<void> {
  let problem: string | null
  try {
    const r = await shell.openExternal(url)
    problem = r.opened || r.reason === 'cancelled' ? null : 'Orca could not ask before opening it: its window was hidden. Try again with Orca in front.'
  } catch (e) {
    problem = requestError(e).message
  }
  if (problem) setOutcome(dir, scope, { ok: false, error: { code: 'open_failed', message: problem, command: `open ${url}` } })
}

// --- Forms -------------------------------------------------------------------------------------

function draftOf(dir: string, form: string): FormDraft | undefined {
  return read(formDrafts)[key(dir, form)]
}

function setDraft(dir: string, form: string, draft: FormDraft | null): void {
  const all = { ...read(formDrafts) }
  if (draft) all[key(dir, form)] = draft
  else delete all[key(dir, form)]
  set(formDrafts, all)
}

/** Edits one field; editing clears the error Dispatch gave for the last submit. */
function editDraft(dir: string, form: string, initial: FormDraft['values'], change: { value?: [string, string]; flag?: [string, boolean] }): void {
  const d = draftOf(dir, form) ?? { values: { ...initial } }
  // Persisted atoms hold plain JSON only: no undefined fields.
  const next: FormDraft = { values: change.value ? { ...d.values, [change.value[0]]: change.value[1] } : d.values, error: null }
  const flags = change.flag ? { ...d.flags, [change.flag[0]]: change.flag[1] } : d.flags
  if (flags) next.flags = flags
  set(formDrafts, { ...read(formDrafts), [key(dir, form)]: next })
}

async function submitForm(dir: string, form: string, action: TaskAction, onSuccess: (answer: Extract<ActionAnswer, { ok: true }>) => void): Promise<void> {
  if (isActing()) return
  const answer = await send(dir, `form:${form}`, action)
  const d = draftOf(dir, form) ?? { values: {} }
  if (!answer.ok) return setDraft(dir, form, { ...d, error: answer.error })
  setDraft(dir, form, null)
  onSuccess(answer)
}

// --- Pieces ------------------------------------------------------------------------------------

export function StateBadge({ state }: { state: string }) {
  return <Badge tone={stateTone(state)}>{state}</Badge>
}

/** An error from Dispatch or the worker. With `onDismiss`, it stays until Dismiss. */
export function ErrorCallout({ error, children, onDismiss }: { error: ActionError | ViewError; children?: OrcaNode; onDismiss?: () => void }) {
  return (
    <Callout tone="danger" title={actionErrorTitle(error.code)}>
      <Stack gap="xs">
        <Text size="sm">{error.message}</Text>
        {error.detail ? <Code block>{error.detail}</Code> : null}
        {error.command ? (
          <Text muted size="xs">
            {`${error.command} · ${error.code}`}
          </Text>
        ) : null}
        {children ?? null}
        {onDismiss ? (
          <Row justify="end">
            <Button variant="ghost" size="xs" onPress={onDismiss}>
              Dismiss
            </Button>
          </Row>
        ) : null}
      </Stack>
    </Callout>
  )
}

/** The outcome of the last action at `scope`: errors stay until Dismiss; non-obvious results self-clear. */
export function OutcomeNote({ dir, scope, children }: { dir: string; scope: string; children?: OrcaNode }) {
  const o = read(outcomes)[key(dir, scope)]
  if (!o) return null
  if (!o.ok)
    return (
      <ErrorCallout error={o.error} onDismiss={() => setOutcome(dir, scope, null)}>
        {children}
      </ErrorCallout>
    )
  return (
    <Box border radius="sm" paddingX="sm" paddingY="xs" background="muted">
      <Text size="sm">{o.text}</Text>
    </Box>
  )
}

/** The `dispatch finish` command the Agent progress section's Finish runs, for its tooltip (AG-04). */
function finishTooltip(id: string): string | undefined {
  const built = actionArgs({ kind: 'finish', id })
  return built.ok ? `dispatch ${built.args.join(' ')} --json` : undefined
}

/** An action is running, or Setup found the dispatch build cannot run actions (ST-04). */
function busy(): boolean {
  return read(acting) !== null || blockedReason('actions') !== null
}

/** Linking issues also needs a dispatch with `--issue` (Dispatch#1). */
function issuesOff(): boolean {
  return busy() || blockedReason('issues') !== null
}

// --- Group actions (in each group section) -----------------------------------------------------

export function GroupActions({ board, group }: { board: BoardData; group: string }) {
  if (!group) return null
  const proposed = board.tasks.filter((t) => t.group === group && t.state === 'proposed').length
  const dir = board.dir
  const scope = `group:${group}`
  return (
    <Stack gap="xs">
      <Row gap="xs" wrap>
        {proposed > 0 ? (
          <Button
            size="xs"
            variant="outline"
            disabled={busy()}
            tooltip={`dispatch group ready ${group} --actor user --json`}
            onPress={() => act(dir, scope, { kind: 'group-ready', group })}
          >
            {`Ready ${proposed} proposed`}
          </Button>
        ) : null}
        {proposed > 0 || board.tasks.some((t) => t.group === group && t.requiresReview && !t.startedBy && (t.state === 'ready' || t.state === 'blocked')) ? (
          <Button
            size="xs"
            variant="ghost"
            disabled={busy()}
            tooltip={`dispatch group ready ${group} --actor user --no-review --json`}
            onPress={() => act(dir, scope, { kind: 'group-ready', group, noReview: true })}
          >
            Ready without review
          </Button>
        ) : null}
        <Button size="xs" variant="ghost" icon="add" disabled={busy()} onPress={() => openScreen(dir, { kind: 'new-task', group })}>
          Task
        </Button>
      </Row>
      <OutcomeNote dir={dir} scope={scope} />
    </Stack>
  )
}

// --- The inspector -----------------------------------------------------------------------------

/** The way back from a task, edit or new-item screen (issue #84): an outlined button that reads as
 *  "back", not a ghost X that reads as "close". Orca's icon set has no back arrow, so the arrow is
 *  part of the label. The plugin API offers no key handling, so there is no Escape shortcut; the
 *  button is reached with Tab like any other. */
export const BACK_TO_BOARD = '← Back to board'

function BackButton({ dir }: { dir: string }) {
  return (
    <Button variant="outline" size="sm" onPress={() => openScreen(dir, null)}>
      {BACK_TO_BOARD}
    </Button>
  )
}

export function Inspector({ board, id, slug, repoId = null }: { board: BoardData; id: string; slug: string | null; repoId?: string | null }) {
  const d = read(detail)
  const mine = d && d.dir === board.dir && d.id === id ? d : null
  const row = board.tasks.find((t) => t.id === id) ?? null
  const task = mine?.task ?? null
  const title = task?.title ?? row?.title ?? ''
  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <BackButton dir={board.dir} />
        {mine?.status === 'loading' && task ? (
          <Text muted size="xs">
            Updating…
          </Text>
        ) : null}
      </Row>
      <Heading level={3}>
        <Code>{id}</Code> {title || '(no title)'}
      </Heading>
      {task ? (
        <TaskBody board={board} task={task} slug={slug} repoId={repoId} />
      ) : mine?.status === 'error' && mine.error ? (
        <ErrorCallout error={mine.error}>
          <Row gap="xs">
            <Button size="sm" variant="outline" icon="refresh" onPress={() => loadDetail(board.dir, id, board.stamp)}>
              Try again
            </Button>
          </Row>
        </ErrorCallout>
      ) : (
        <Skeleton lines={4} label={`Loading ${id}`} />
      )}
    </Stack>
  )
}

function TaskBody({ board, task, slug, repoId }: { board: BoardData; task: TaskDetail; slug: string | null; repoId: string | null }) {
  const dir = board.dir
  const scope = `task:${task.id}`
  const offered = offeredActions(task)
  const issueText = issueLabel(task, slug)
  const group = board.groups.find((g) => g.id === task.group)
  const progress = progressForTask(dir, task, readAgentProgress())
  const badge = progress ? progressBadge(progress) : null
  const workspaceId = task.workspace?.id ?? null
  return (
    <Stack gap="md">
      <Row gap="xs" align="center" wrap>
        <StateBadge state={task.state} />
        {badge ? <Badge tone={badge.tone}>{badge.label}</Badge> : null}
        {task.requiresReview ? <Badge tone="neutral">requires review</Badge> : null}
        {issueText ? <Badge tone="accent">{issueText}</Badge> : null}
      </Row>

      <BlockedNote gate="actions" />
      {offered.length > 0 ? (
        <Row gap="xs" wrap>
          {offered.map((o) => (
            <Button
              key={o.label}
              size="sm"
              variant={o.primary ? 'solid' : 'outline'}
              tooltip={o.tooltip}
              disabled={busy()}
              onPress={() => act(dir, scope, o.action)}
            >
              {o.label}
            </Button>
          ))}
        </Row>
      ) : null}
      <OutcomeNote dir={dir} scope={scope}>
        <HasDependentsFix dir={dir} id={task.id} />
      </OutcomeNote>
      <DeleteConfirm board={board} task={task} />
      <RunSection board={board} task={task} repoId={repoId} />
      {progress ? (
        <AgentProgressSection
          taskId={task.id}
          progress={progress}
          onTerminalResult={(error) => reportTerminalOutcome(dir, scope, error)}
          actions={{
            taskState: task.state,
            disabled: busy(),
            finishTooltip: finishTooltip(task.id),
            onFinish: () => act(dir, scope, { kind: 'finish', id: task.id }),
            onSendBack: () => sendAgentBack(dir, task.id, (answer) => reportSendBackOutcome(dir, scope, answer))
          }}
        />
      ) : null}

      {task.description ? (
        <Text size="sm">{task.description}</Text>
      ) : (
        <Text size="sm" muted>
          No description.
        </Text>
      )}

      <KeyValue
        items={[
          { label: 'Group', value: group ? `${group.prefix} · ${group.name}` : task.group || 'none' },
          { label: 'Assigned to', value: task.assignedTo ?? 'nobody' },
          ...(task.startedBy ? [{ label: 'Started by', value: task.startedBy }] : []),
          ...(task.completedBy ? [{ label: 'Completed by', value: task.completedBy }] : []),
          ...(task.storedState !== task.state ? [{ label: 'Stored state', value: task.storedState }] : [])
        ]}
      />
      {task.updatedAt ? (
        <Text muted size="xs">
          Updated <RelativeTime at={task.updatedAt} />
        </Text>
      ) : null}

      <ReviewCallbackSection dir={dir} id={task.id} />

      <IssueSection board={board} task={task} slug={slug} />

      <Dependencies board={board} task={task} />

      <Stack gap="xs">
        <Text size="sm" weight="semibold">
          {`Commits (${task.commitRefs.length})`}
        </Text>
        {task.commitRefs.length > 0 ? (
          <Row gap="xs" wrap>
            {task.commitRefs.map((c) => (
              <Code key={c}>{c}</Code>
            ))}
          </Row>
        ) : (
          <Text size="xs" muted>
            None recorded.
          </Text>
        )}
        {hasDiff(task) ? (
          <Row gap="xs">
            <Button
              size="xs"
              variant="outline"
              icon="code"
              tooltip={
                task.commitRefs.length > 0
                  ? `Show the changes of the ${task.commitRefs.length === 1 ? 'recorded commit' : `${task.commitRefs.length} recorded commits`} (git show, read-only)`
                  : `Show the workspace's changes: ${task.workspace?.branch ?? 'its branch'} against the main branch, and what is not committed yet (git diff, read-only)`
              }
              onPress={() => openDiff(board, task.id)}
            >
              Open diff
            </Button>
          </Row>
        ) : null}
      </Stack>

      <Stack gap="xs">
        <Text size="sm" weight="semibold">
          Workspace
        </Text>
        {workspaceId !== null && task.workspace ? (
          <Stack gap="xs">
            <KeyValue
              items={[
                { label: 'Branch', value: task.workspace.branch, code: true },
                { label: 'Path', value: task.workspace.path, code: true },
                { label: 'Agent', value: task.workspace.actor },
                { label: 'State', value: task.workspace.state }
              ]}
            />
            <Row gap="xs">
              <Button
                size="xs"
                variant="outline"
                icon="file-text"
                tooltip={`Open the Logs tab filtered to workspace ${workspaceId} (dispatch log --workspace ${workspaceId})`}
                onPress={() => showLog(dir, { workspace: workspaceId })}
              >
                Show workspace log
              </Button>
            </Row>
          </Stack>
        ) : (
          <Text size="xs" muted>
            No active workspace.
          </Text>
        )}
      </Stack>

      <History dir={dir} task={task} />
      <Manage board={board} task={task} />
    </Stack>
  )
}

/** Dispatch's codes for a `--issue` value it refused: the issue field is marked. */
function issueRefused(error: ActionError | null | undefined): boolean {
  return error?.code === 'invalid_issue' || error?.code === 'issue_unresolvable'
}

const ISSUE_FORMS = '#12, 12, owner/repo#12 or an issue URL'

/**
 * The linked GitHub issue: open it, unlink it, or link one (replacing the current one). What the
 * person types goes to Dispatch as typed (ADR 0009); a refusal stays under the field with the draft.
 */
function IssueSection({ board, task, slug }: { board: BoardData; task: TaskDetail; slug: string | null }) {
  const dir = board.dir
  const scope = `task:${task.id}`
  const form = `issue:${task.id}`
  const issue = task.issue
  const draft = draftOf(dir, form)
  const ref = draft?.values.issue ?? ''
  const unlink: TaskAction = { kind: 'unlink-issue', id: task.id }
  const linkWith = (value: string): TaskAction => ({ kind: 'link-issue', id: task.id, issue: value })
  const built = actionArgs(linkWith(ref))
  const unlinkArgs = actionArgs(unlink)
  const label = issueLabel(task, slug)
  const submit = (value: string) => {
    if (value.trim() === '') return
    const action = linkWith(value)
    void submitForm(dir, form, action, (a) => setResultOutcome(dir, scope, a.result, action))
  }
  return (
    <Stack gap="xs">
      <Text size="sm" weight="semibold">
        GitHub issue
      </Text>
      {issue ? (
        <Row gap="xs" align="center" wrap>
          <Badge tone="accent">{label ?? ''}</Badge>
          {label !== issueRef(issue) ? (
            <Text size="xs" muted truncate>
              {issueRef(issue)}
            </Text>
          ) : null}
          <Button size="xs" variant="outline" icon="open-external" tooltip={issue.url} onPress={() => openIssue(dir, scope, issue.url)}>
            Open issue
          </Button>
          <Button size="xs" variant="ghost" icon="remove" disabled={issuesOff()} tooltip={unlinkArgs.ok ? `dispatch ${unlinkArgs.args.join(' ')} --json` : undefined} onPress={() => act(dir, scope, unlink)}>
            Unlink
          </Button>
        </Row>
      ) : (
        <Text size="xs" muted>
          No linked issue.
        </Text>
      )}
      <Row gap="xs" align="end">
        <Input
          label={issue ? 'Replace the linked issue' : 'Link a GitHub issue'}
          labelHidden
          placeholder={issue ? `Replace with ${ISSUE_FORMS}` : ISSUE_FORMS}
          value={ref}
          disabled={issuesOff()}
          invalid={issueRefused(draft?.error)}
          onChange={(value) => editDraft(dir, form, { issue: '' }, { value: ['issue', value] })}
          onSubmit={submit}
        />
        <Button
          size="sm"
          variant="outline"
          icon="link"
          disabled={issuesOff() || ref.trim() === ''}
          tooltip={built.ok ? `dispatch ${built.args.join(' ')} --json` : undefined}
          onPress={() => submit(ref)}
        >
          {issue ? 'Replace' : 'Link'}
        </Button>
      </Row>
      {blockedReason('actions') ? null : <BlockedNote gate="issues" />}
      <FormError dir={dir} form={form} draft={draft} />
    </Stack>
  )
}

function TaskLine({ board, id, onRemove }: { board: BoardData; id: string; onRemove?: () => void }) {
  const t: TaskView | undefined = board.tasks.find((x) => x.id === id)
  return (
    <Row gap="xs" align="center">
      <Link onPress={() => openTask(board, id)}>{id}</Link>
      <Text size="xs" truncate>
        {t?.title ?? '(not on this board)'}
      </Text>
      {t ? <StateBadge state={t.state} /> : null}
      {onRemove ? (
        <Button size="xs" variant="ghost" icon="remove" tooltip={`Remove the dependency on ${id}`} disabled={busy()} onPress={onRemove}>
          Remove
        </Button>
      ) : null}
    </Row>
  )
}

function Dependencies({ board, task }: { board: BoardData; task: TaskDetail }) {
  const dir = board.dir
  const scope = `task:${task.id}`
  const pickKey = key(dir, task.id)
  const candidates = board.tasks.filter((t) => t.id !== task.id && !task.dependsOn.includes(t.id)).slice(0, 400)
  const pick = read(depPick)[pickKey] ?? ''
  const chosen = candidates.some((t) => t.id === pick) ? pick : ''
  return (
    <Stack gap="sm">
      <Stack gap="xs">
        <Text size="sm" weight="semibold">
          {`Depends on (${task.dependsOn.length})`}
        </Text>
        {task.blockedBy.length > 0 ? (
          <Text size="xs" tone="warning">
            {`Waits on ${task.blockedBy.join(', ')}`}
          </Text>
        ) : null}
        {task.dependsOn.map((dep) => (
          <TaskLine
            key={dep}
            board={board}
            id={dep}
            onRemove={() => act(dir, scope, { kind: 'dep-remove', dependency: dep, dependent: task.id })}
          />
        ))}
        {candidates.length > 0 ? (
          <Row gap="xs" align="end">
            <Select
              label="Add a dependency"
              labelHidden
              placeholder="Add a dependency…"
              value={chosen}
              options={candidates.map((t) => ({ value: t.id, label: `${t.id} ${t.title}`.slice(0, 120) }))}
              onChange={(value) => set(depPick, { ...read(depPick), [pickKey]: value })}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={busy() || chosen === ''}
              tooltip={chosen ? `dispatch dep add ${chosen} ${task.id} --json` : undefined}
              onPress={() =>
                act(dir, scope, { kind: 'dep-add', dependency: chosen, dependent: task.id }, (a) => {
                  if (a.ok) set(depPick, { ...read(depPick), [pickKey]: '' })
                })
              }
            >
              Add
            </Button>
          </Row>
        ) : null}
      </Stack>
      <Stack gap="xs">
        <Text size="sm" weight="semibold">
          {`Dependents (${task.dependents.length})`}
        </Text>
        {task.dependents.length > 0 ? (
          task.dependents.map((dep) => <TaskLine key={dep} board={board} id={dep} />)
        ) : (
          <Text size="xs" muted>
            No task depends on this one.
          </Text>
        )}
      </Stack>
    </Stack>
  )
}

function History({ dir, task }: { dir: string; task: TaskDetail }) {
  const newest = [...task.history].reverse().slice(0, HISTORY_SHOWN)
  return (
    <Collapsible title={`History (${task.historyTotal})`} defaultOpen>
      <Stack gap="xs">
        <Row gap="xs">
          <Button size="xs" variant="outline" icon="file-text" tooltip={`Open the Logs tab filtered to task ${task.id} (dispatch log --task ${task.id})`} onPress={() => showLog(dir, { task: task.id })}>
            Show log
          </Button>
        </Row>
        {newest.map((h, i) => (
          <Row key={`${i}:${h.action}:${h.at ?? ''}`} gap="xs" align="center" wrap>
            <Text size="xs">{`${h.actor || 'someone'} ${h.action.replace(/_/g, ' ')}${h.note ? `: ${h.note}` : ''}`}</Text>
            {h.at ? <RelativeTime at={h.at} muted /> : null}
          </Row>
        ))}
        {task.historyTotal > newest.length ? (
          <Text size="xs" muted>
            {`Latest ${newest.length} of ${task.historyTotal}. dispatch show ${task.id} lists them all.`}
          </Text>
        ) : null}
      </Stack>
    </Collapsible>
  )
}

function Manage({ board, task }: { board: BoardData; task: TaskDetail }) {
  const dir = board.dir
  const pickKey = key(dir, task.id)
  const others = board.groups.filter((g) => g.id !== task.group)
  const pick = read(movePick)[pickKey] ?? ''
  const chosen = others.some((g) => g.id === pick) ? pick : ''
  return (
    <Stack gap="xs">
      <Text size="sm" weight="semibold">
        Change
      </Text>
      <Row gap="xs" wrap>
        <Button size="sm" variant="outline" icon="edit" disabled={busy()} onPress={() => openScreen(dir, { kind: 'edit', id: task.id })}>
          Edit
        </Button>
        <Button
          size="sm"
          variant="outline"
          tone="danger"
          icon="delete"
          disabled={busy()}
          onPress={() => set(confirming, { dir, id: task.id, force: task.dependents.length > 0 })}
        >
          Delete
        </Button>
      </Row>
      {others.length > 0 ? (
        <Row gap="xs" align="end">
          <Select
            label="Move to group"
            labelHidden
            placeholder="Move to group…"
            value={chosen}
            options={others.map((g) => ({ value: g.id, label: `${g.prefix} · ${g.name}` }))}
            onChange={(value) => set(movePick, { ...read(movePick), [pickKey]: value })}
          />
          <Button
            size="sm"
            variant="outline"
            disabled={busy() || chosen === ''}
            onPress={() => act(dir, `task:${task.id}`, { kind: 'move', id: task.id, group: chosen })}
          >
            Move
          </Button>
        </Row>
      ) : null}
    </Stack>
  )
}

/** After Dispatch refused a delete for dependents the board did not show yet, offer the forced one. */
function HasDependentsFix({ dir, id }: { dir: string; id: string }) {
  const o = read(outcomes)[key(dir, `task:${id}`)]
  if (!o || o.ok || o.error.code !== 'has_dependents') return null
  return (
    <Row gap="xs">
      <Button size="sm" variant="outline" tone="danger" onPress={() => set(confirming, { dir, id, force: true })}>
        Delete anyway…
      </Button>
    </Row>
  )
}

function DeleteConfirm({ board, task }: { board: BoardData; task: TaskDetail }) {
  const c = read(confirming)
  if (!c || c.dir !== board.dir || c.id !== task.id) return null
  const dependents = task.dependents
  return (
    <Callout tone="warning" title={`Delete ${task.id}?`}>
      <Stack gap="xs">
        <Text size="sm">
          {c.force
            ? `${dependents.length > 0 ? dependents.join(', ') : 'Other tasks'} ${dependents.length === 1 ? 'depends' : 'depend'} on it. Deleting it with --force also removes it from their dependencies, which can make them ready.`
            : 'The task and its history are removed from the board. This cannot be undone.'}
        </Text>
        <Row gap="xs">
          <Button
            size="sm"
            tone="danger"
            disabled={busy()}
            tooltip={`dispatch task delete ${task.id}${c.force ? ' --force' : ''} --json`}
            onPress={() =>
              act(board.dir, `task:${task.id}`, { kind: 'delete', id: task.id, force: c.force }, (a) => {
                set(confirming, null)
                if (!a.ok) return
                setOutcome(board.dir, `task:${task.id}`, null)
                setResultOutcome(board.dir, 'board', a.result)
                openScreen(board.dir, null)
              })
            }
          >
            {c.force ? `Delete ${task.id} with --force` : `Delete ${task.id}`}
          </Button>
          <Button size="sm" variant="ghost" onPress={() => set(confirming, null)}>
            Cancel
          </Button>
        </Row>
      </Stack>
    </Callout>
  )
}

// --- Forms -------------------------------------------------------------------------------------

/** Dispatch's reason for the last refused submit; Dismiss clears it and keeps what was typed. */
function FormError({ dir, form, draft }: { dir: string; form: string; draft: FormDraft | undefined }) {
  return draft?.error ? <ErrorCallout error={draft.error} onDismiss={() => setDraft(dir, form, { ...draft, error: null })} /> : null
}

export function NewTaskForm({ board, group }: { board: BoardData; group?: string }) {
  const dir = board.dir
  if (board.groups.length === 0)
    return (
      <Stack gap="md">
        <BackButton dir={dir} />
        <EmptyState icon="layers" title="Add a group first" description="Every Dispatch task belongs to a group.">
          <Button size="sm" icon="add" onPress={() => openScreen(dir, { kind: 'new-group' })}>
            New group
          </Button>
        </EmptyState>
      </Stack>
    )
  const initial = { group: board.groups.some((g) => g.id === group) ? (group as string) : board.groups[0].id, title: '', description: '', issue: '' }
  const draft = draftOf(dir, 'new-task')
  const v = { ...initial, ...draft?.values }
  const review = draft?.flags?.review ?? true
  const edit = (name: string) => (value: string) => editDraft(dir, 'new-task', initial, { value: [name, value] })
  const issueOk = blockedReason('issues') === null
  return (
    <Stack gap="md">
      <BackButton dir={dir} />
      <Heading level={3}>New task</Heading>
      <BlockedNote gate="actions" />
      <Select label="Group" value={v.group} options={board.groups.map((g) => ({ value: g.id, label: `${g.prefix} · ${g.name}` }))} onChange={edit('group')} />
      <Input label="Title" value={v.title} placeholder="What needs doing, without an id" invalid={draft?.error?.code === 'invalid_title'} onChange={edit('title')} />
      <Textarea label="Description" value={v.description} rows={4} onChange={edit('description')} />
      <Input label="GitHub issue (optional)" value={issueOk ? v.issue : ''} placeholder={ISSUE_FORMS} disabled={!issueOk} invalid={issueRefused(draft?.error)} onChange={edit('issue')} />
      {blockedReason('actions') ? null : <BlockedNote gate="issues" />}
      <Checkbox
        label="Requires review"
        description="Finishing it puts it in review until someone accepts it."
        checked={review}
        onChange={(checked) => editDraft(dir, 'new-task', initial, { flag: ['review', checked] })}
      />
      <FormError dir={dir} form="new-task" draft={draft} />
      <Row gap="xs">
        <Button
          icon="add"
          disabled={busy() || v.title.trim() === ''}
          onPress={() =>
            submitForm(dir, 'new-task', { kind: 'create', group: v.group, title: v.title, description: v.description, ...(issueOk && v.issue.trim() ? { issue: v.issue } : {}), noReview: !review }, (a) => {
              if (a.result.task) {
                openTask(a.board ?? board, a.result.task)
                setResultOutcome(dir, `task:${a.result.task}`, a.result)
              } else {
                openScreen(dir, null)
                setResultOutcome(dir, 'board', a.result)
              }
            })
          }
        >
          {ACTION_LABELS.create}
        </Button>
        <Button variant="ghost" onPress={() => openScreen(dir, null)}>
          Cancel
        </Button>
      </Row>
      <Text muted size="xs">
        Runs dispatch task add as actor user. New tasks start as proposed. Dispatch checks the issue's form, not that it exists.
      </Text>
    </Stack>
  )
}

export function NewGroupForm({ board }: { board: BoardData }) {
  const dir = board.dir
  const initial = { name: '', prefix: '', description: '' }
  const draft = draftOf(dir, 'new-group')
  const v = { ...initial, ...draft?.values }
  const edit = (name: string) => (value: string) => editDraft(dir, 'new-group', initial, { value: [name, value] })
  return (
    <Stack gap="md">
      <BackButton dir={dir} />
      <Heading level={3}>New group</Heading>
      <BlockedNote gate="actions" />
      <Input label="Name" value={v.name} placeholder="Development" invalid={draft?.error?.code === 'invalid_group' || draft?.error?.code === 'group_exists'} onChange={edit('name')} />
      <Input label="Prefix" value={v.prefix} placeholder="DE (optional: Dispatch picks one)" invalid={draft?.error?.code === 'invalid_prefix'} onChange={edit('prefix')} />
      <Textarea label="Description" value={v.description} rows={3} placeholder="What belongs in this group" onChange={edit('description')} />
      <FormError dir={dir} form="new-group" draft={draft} />
      <Row gap="xs">
        <Button
          icon="add"
          disabled={busy() || v.name.trim() === ''}
          onPress={() =>
            submitForm(dir, 'new-group', { kind: 'group-add', name: v.name, prefix: v.prefix, description: v.description }, (a) => {
              openScreen(dir, null)
              setResultOutcome(dir, 'board', a.result)
            })
          }
        >
          {ACTION_LABELS['group-add']}
        </Button>
        <Button variant="ghost" onPress={() => openScreen(dir, null)}>
          Cancel
        </Button>
      </Row>
    </Stack>
  )
}

export function EditTaskForm({ board, id }: { board: BoardData; id: string }) {
  const dir = board.dir
  const d = read(detail)
  const task = d && d.dir === dir && d.id === id ? d.task : null
  if (!task) return <Skeleton lines={3} label={`Loading ${id}`} />
  const form = `edit:${id}`
  const initial = { title: task.title, description: task.description }
  const draft = draftOf(dir, form)
  const v = { ...initial, ...draft?.values }
  const edit = (name: string) => (value: string) => editDraft(dir, form, initial, { value: [name, value] })
  const change: TaskAction = {
    kind: 'edit',
    id,
    ...(v.title !== task.title ? { title: v.title } : {}),
    ...(v.description !== task.description ? { description: v.description } : {})
  }
  const unchanged = v.title === task.title && v.description === task.description
  const back = () => {
    setDraft(dir, form, null)
    openScreen(dir, { kind: 'task', id })
  }
  return (
    <Stack gap="md">
      <Heading level={3}>
        Edit <Code>{id}</Code>
      </Heading>
      <BlockedNote gate="actions" />
      <Input label="Title" value={v.title} invalid={draft?.error?.code === 'invalid_title'} onChange={edit('title')} />
      <Textarea label="Description" value={v.description} rows={6} onChange={edit('description')} />
      <FormError dir={dir} form={form} draft={draft} />
      <Row gap="xs">
        <Button
          icon="check"
          disabled={busy() || unchanged || v.title.trim() === ''}
          onPress={() =>
            submitForm(dir, form, change, (a) => {
              openScreen(dir, { kind: 'task', id })
              setResultOutcome(dir, `task:${id}`, a.result)
            })
          }
        >
          {ACTION_LABELS.edit}
        </Button>
        <Button variant="ghost" onPress={back}>
          Cancel
        </Button>
      </Row>
    </Stack>
  )
}

/** Where the board shows a whole-board outcome (a new group, unblocked tasks after delete, or a board-row error). */
export function BoardOutcome({ dir }: { dir: string }) {
  return <OutcomeNote dir={dir} scope="board" />
}

export function ScreenView({ board, screen, slug, repoId = null }: { board: BoardData; screen: Screen; slug: string | null; repoId?: string | null }) {
  switch (screen.kind) {
    case 'task':
      return <Inspector board={board} id={screen.id} slug={slug} repoId={repoId} />
    case 'edit':
      return <EditTaskForm board={board} id={screen.id} />
    case 'diff':
      return <DiffView board={board} id={screen.id} onBack={() => openTask(board, screen.id)} />
    case 'new-task':
      return <NewTaskForm board={board} group={screen.group} />
    case 'new-group':
      return <NewGroupForm board={board} />
  }
}
