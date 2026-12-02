// The inspector's Review callback row (BP-06, issue #76): who the agent must tell when the task
// reaches review. It shows User when the task has none, otherwise the label and the Orca address;
// Edit offers the live Orca agent terminals (`reviewCallback.recipients`, `orca terminal list`)
// and User (none), and a callback whose terminal is gone is flagged with a way to pick another.
// Reads and writes go through the worker's `reviewCallback.get|set|clear` (AG-15): plugin storage
// only, never Dispatch state. Shared by the sidebar and the main-area board editor. A change
// re-reads the Run form's callbacks (`loadRunCallbacks`, AG-16), so both show the same one.
import { atom, type Atom, Badge, Box, Button, Callout, Code, plugin, read, Row, Select, set, Stack, Text } from 'orca'
import { requestError } from './actions.ts'
import { scopeKey } from './acting.ts'
import type { ReviewCallback, ReviewRecipient, ViewError } from './protocol.ts'
import { callbackLiveness, reviewAddressKind } from './review-callback.ts'
import { loadRunCallbacks } from './run-panel.tsx'

/** The Select value for "no callback": the agent stops and waits for the user. */
export const USER_CHOICE = 'user'

type CallbackState =
  | { status: 'loading'; callback: ReviewCallback | null }
  | { status: 'ok'; callback: ReviewCallback | null }
  | { status: 'error'; callback: null; error: ViewError }

/** Each task's callback as the worker last answered it, per `<dir>\n<id>`; this run only. */
const callbacks = atom<Record<string, CallbackState>>('reviewCallbacks', {})

type RecipientsState =
  | { status: 'loading'; recipients: ReviewRecipient[] | null; complete: boolean }
  | { status: 'ok'; recipients: ReviewRecipient[]; complete: boolean }
  | { status: 'error'; recipients: null; complete: false; error: ViewError }

/** The live agent terminals as Orca last listed them; null before the first ask. */
const recipients = atom<RecipientsState | null>('reviewRecipients', null)

/** The open editor per `<dir>\n<id>`: what is picked (`USER_CHOICE` or a handle), and why the last save failed. */
type Editing = { pick: string; error: ViewError | null }
const editing = atom<Record<string, Editing>>('reviewCallbackEdit', {})
/** The `<dir>\n<id>` whose save is on its way. */
const saving = atom<string | null>('reviewCallbackSaving', null)

const callbackSeq = new Map<string, number>()
let recipientSeq = 0

function patch<T>(store: Atom<Record<string, T>>, k: string, value: T | null): void {
  const all = { ...read(store) }
  if (value === null) delete all[k]
  else all[k] = value
  set(store, all)
}

/**
 * Asks the worker for task `id`'s callback. The inspector calls it whenever it loads the task; a
 * terminal callback also lists the live terminals once, so a closed one is flagged.
 */
export async function loadCallback(dir: string, id: string): Promise<void> {
  const k = scopeKey(dir, id)
  const mine = (callbackSeq.get(k) ?? 0) + 1
  callbackSeq.set(k, mine)
  const before = read(callbacks)[k]
  patch<CallbackState>(callbacks, k, { status: 'loading', callback: before && before.status !== 'error' ? before.callback : null })
  let next: CallbackState
  try {
    const answer = await plugin.request('reviewCallback.get', { dir, id })
    next = answer.ok ? { status: 'ok', callback: answer.callback } : { status: 'error', callback: null, error: answer.error }
  } catch (e) {
    next = { status: 'error', callback: null, error: requestError(e) }
  }
  if (callbackSeq.get(k) !== mine) return
  patch<CallbackState>(callbacks, k, next)
  if (next.callback && reviewAddressKind(next.callback.to) === 'terminal') void loadRecipients()
}

/** Lists the live agent terminals (`orca terminal list`, through the worker). */
export async function loadRecipients(): Promise<void> {
  const mine = ++recipientSeq
  const before = read(recipients)
  set(recipients, { status: 'loading', recipients: before?.status === 'error' ? null : (before?.recipients ?? null), complete: before?.complete ?? false })
  let next: RecipientsState
  try {
    const answer = await plugin.request('reviewCallback.recipients', undefined, { timeoutMs: 30_000 })
    next = answer.ok
      ? { status: 'ok', recipients: answer.recipients, complete: answer.complete }
      : { status: 'error', recipients: null, complete: false, error: answer.error }
  } catch (e) {
    next = { status: 'error', recipients: null, complete: false, error: requestError(e) }
  }
  if (mine === recipientSeq) set(recipients, next)
}

/** Opens the editor on the current callback (or User) and lists the live terminals afresh. */
function startEdit(dir: string, id: string, current: ReviewCallback | null, live: boolean): void {
  patch<Editing>(editing, scopeKey(dir, id), { pick: current && live ? current.to : USER_CHOICE, error: null })
  void loadRecipients()
}

async function save(dir: string, id: string, pick: string, offered: readonly ReviewRecipient[]): Promise<void> {
  const k = scopeKey(dir, id)
  if (read(saving)) return
  const chosen = offered.find((r) => r.to === pick) ?? null
  if (pick !== USER_CHOICE && !chosen) return
  set(saving, k)
  let error: ViewError | null = null
  try {
    const answer = chosen
      ? await plugin.request('reviewCallback.set', { dir, id, callback: { to: chosen.to, label: chosen.label } })
      : await plugin.request('reviewCallback.clear', { dir, id })
    if (answer.ok) {
      callbackSeq.set(k, (callbackSeq.get(k) ?? 0) + 1)
      patch<CallbackState>(callbacks, k, { status: 'ok', callback: answer.callback })
      patch<Editing>(editing, k, null)
      // The Run form shows the board's callbacks too (AG-16): read them again so both views agree.
      void loadRunCallbacks(dir)
    } else error = answer.error
  } catch (e) {
    error = requestError(e)
  } finally {
    set(saving, null)
  }
  if (error) patch<Editing>(editing, k, { pick, error })
}

/** `claude · claude-MV-10 · Fix the graph` for the picker. */
function optionLabel(r: ReviewRecipient): string {
  return [r.agent, r.worktree, r.title].filter(Boolean).join(' · ').slice(0, 160)
}

function Problem({ title, error, onDismiss }: { title: string; error: ViewError; onDismiss?: () => void }) {
  return (
    <Callout tone="danger" title={title}>
      <Stack gap="xs">
        <Text size="sm">{error.message}</Text>
        {error.command ? (
          <Text muted size="xs">
            {`${error.command} · ${error.code}`}
          </Text>
        ) : null}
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

/** The Review callback row of task `id` on the board in `dir`. */
export function ReviewCallbackSection({ dir, id }: { dir: string; id: string }) {
  const k = scopeKey(dir, id)
  const state = read(callbacks)[k]
  const list = read(recipients)
  const edit = read(editing)[k] ?? null
  const callback = state && state.status !== 'error' ? state.callback : null
  const liveness = callbackLiveness(callback, list && list.status !== 'error' && list.recipients ? { recipients: list.recipients, complete: list.complete } : null)
  const stale = liveness === 'stale'
  return (
    <Stack gap="xs">
      <Text size="sm" weight="semibold">
        Review callback
      </Text>
      {!state || (state.status === 'loading' && !state.callback) ? (
        <Text size="xs" muted>
          Reading…
        </Text>
      ) : state.status === 'error' ? (
        <Stack gap="xs">
          <Text size="xs" tone="warning">
            {`Could not read the review callback: ${state.error.message}`}
          </Text>
          <Row gap="xs">
            <Button size="xs" variant="outline" icon="refresh" onPress={() => loadCallback(dir, id)}>
              Try again
            </Button>
          </Row>
        </Stack>
      ) : (
        <Row gap="xs" align="center" wrap>
          {callback ? (
            <>
              <Text size="sm">{callback.label}</Text>
              <Code>{callback.to}</Code>
              {stale ? <Badge tone="warning">not live</Badge> : null}
            </>
          ) : (
            <Text size="sm">User</Text>
          )}
          {edit ? null : (
            <Button
              size="xs"
              variant="outline"
              icon="edit"
              tooltip="Pick who the agent tells when it finishes: a live Orca agent terminal, or User (none)"
              onPress={() => startEdit(dir, id, callback, !stale)}
            >
              Edit
            </Button>
          )}
        </Row>
      )}
      {callback && stale && !edit ? (
        <Callout tone="warning" title="The review callback is not live">
          <Stack gap="xs">
            <Text size="sm">{`Orca no longer lists ${callback.label} (${callback.to}) as a live agent terminal: its tab was closed or its handle is stale. A message sent there would not arrive.`}</Text>
            <Row gap="xs">
              <Button size="xs" variant="outline" onPress={() => startEdit(dir, id, callback, false)}>
                Pick another
              </Button>
            </Row>
          </Stack>
        </Callout>
      ) : null}
      {!edit && !callback && state?.status === 'ok' ? (
        <Text size="xs" muted>
          The agent stops and waits for you when it finishes.
        </Text>
      ) : null}
      {edit ? <Editor dir={dir} id={id} edit={edit} current={callback} currentStale={stale} list={list} /> : null}
    </Stack>
  )
}

/**
 * The picker. A current callback the live list does not hold (the list is on its way, failed or
 * was cut, or the address is not a terminal) stays offered as "current", so the picker never shows
 * User for it and one Save cannot clear it unasked. A stale one is not offered again.
 */
function Editor({
  dir,
  id,
  edit,
  current,
  currentStale,
  list
}: {
  dir: string
  id: string
  edit: Editing
  current: ReviewCallback | null
  currentStale: boolean
  list: RecipientsState | null
}) {
  const k = scopeKey(dir, id)
  const offered = list?.recipients ?? []
  const keepCurrent = current && !currentStale && !offered.some((r) => r.to === current.to) ? current : null
  const busy = read(saving) !== null
  const pick = edit.pick === USER_CHOICE || offered.some((r) => r.to === edit.pick) || edit.pick === keepCurrent?.to ? edit.pick : USER_CHOICE
  const unchanged = pick === USER_CHOICE ? current === null : current?.to === pick
  return (
    <Box border radius="sm" padding="sm">
      <Stack gap="xs">
        <Select
          label="Review callback"
          labelHidden
          value={pick}
          disabled={busy}
          options={[
            { value: USER_CHOICE, label: 'User (none)' },
            ...(keepCurrent ? [{ value: keepCurrent.to, label: `${keepCurrent.label} (current)`.slice(0, 160) }] : []),
            ...offered.map((r) => ({ value: r.to, label: optionLabel(r) }))
          ]}
          onChange={(value) => patch<Editing>(editing, k, { pick: value, error: null })}
        />
        {!list || (list.status === 'loading' && !list.recipients) ? (
          <Text size="xs" muted>
            Listing the live agent terminals…
          </Text>
        ) : list.status === 'error' ? (
          <Text size="xs" tone="warning">
            {`Could not list the agent terminals: ${list.error.message} ${keepCurrent ? 'Only the current callback and User are offered.' : 'Only User is offered.'}`}
          </Text>
        ) : offered.length === 0 ? (
          <Text size="xs" muted>
            {keepCurrent ? 'No other live agent terminal in Orca.' : 'No live agent terminal in Orca. Only User is offered.'}
          </Text>
        ) : null}
        {edit.error ? <Problem title="Could not change the review callback" error={edit.error} onDismiss={() => patch<Editing>(editing, k, { pick, error: null })} /> : null}
        <Row gap="xs">
          <Button size="sm" icon="check" disabled={busy || unchanged} onPress={() => save(dir, id, pick, offered)}>
            Save
          </Button>
          <Button size="sm" variant="ghost" icon="refresh" disabled={busy || list?.status === 'loading'} tooltip="List the live agent terminals again (orca terminal list)" onPress={() => loadRecipients()}>
            Refresh
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onPress={() => patch<Editing>(editing, k, null)}>
            Cancel
          </Button>
        </Row>
      </Stack>
    </Box>
  )
}
