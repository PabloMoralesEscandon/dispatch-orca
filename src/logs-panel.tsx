// The Logs tab (LG-01): `dispatch log --json` through the worker's `board.log`, filtered by task,
// actor, agent and workspace, newest record first. Dispatch filters (exact matches, AND); the
// filters are kept per board. It reads again when the board's stamp changes (every logged command
// writes dispatch.json too), on Refresh and on a filter change. The inspector's Show log opens it
// filtered to that task or workspace (`showTaskLog`, through src/acting.ts's hooks).
import { atom, Badge, Box, Button, Callout, Code, EmptyState, Link, plugin, read, RelativeTime, Row, Select, set, Skeleton, Stack, Text } from 'orca'
import { requestError } from './actions.ts'
import { openTask } from './inspector.tsx'
import {
  activeLogFilters,
  emptyChoices,
  LOG_FILTER_KEYS,
  LOG_FILTER_LABELS,
  logChoices,
  logSummary,
  mergeChoices,
  NO_LOG_FILTERS,
  normalizeLogFilters,
  targetsText,
  type LogChoices,
  type LogFilterKey
} from './logs.ts'
import type { BoardData, LogData, LogFilters, LogRecord, ViewError } from './protocol.ts'

/** The Select value for "any", as the board's own filters use it; `validLogValue` never lets `*` through. */
const ANY = '*'
const BUSY_RETRY_MS = 1_000

type LogState = {
  dir: string
  filters: LogFilters
  /** The board stamp this read was asked for. */
  stamp: string | null
  status: 'loading' | 'ok' | 'error'
  data: LogData | null
  error: ViewError | null
}

/** Filters per board directory: tasks, actors and workspaces differ between boards. */
const filtersByDir = atom<Record<string, LogFilters>>('logFilters', {}, { persist: 'plugin' })
const state = atom<LogState | null>('logState', null)
/** Values each filter has seen in a board's log this run, so narrowing one filter keeps the others' choices. */
const seen = atom<Record<string, LogChoices>>('logChoices', {})

let seq = 0
let inflight: AbortController | null = null
let busyTimer: ReturnType<typeof setTimeout> | null = null

function clearBusyTimer(): void {
  if (busyTimer !== null) {
    clearTimeout(busyTimer)
    busyTimer = null
  }
}

/** Stops the read in flight and its retry; the surface calls it when it goes away. */
export function abortLogs(): void {
  seq++
  clearBusyTimer()
  inflight?.abort()
  inflight = null
}

export function logFiltersFor(dir: string): LogFilters {
  return normalizeLogFilters(read(filtersByDir)[dir])
}

function sameFilters(a: LogFilters, b: LogFilters): boolean {
  return LOG_FILTER_KEYS.every((k) => a[k] === b[k])
}

/** Sets the board's filters and reads the log with them. */
export function setLogFilters(dir: string, stamp: string | null, filters: LogFilters): void {
  set(filtersByDir, { ...read(filtersByDir), [dir]: normalizeLogFilters(filters) })
  void loadLogs(dir, stamp)
}

/** Leaves only `filter` set (a task or a workspace), for Show log; the next `syncLogs` reads with it. */
export function filterLogTo(dir: string, filter: Partial<LogFilters>): void {
  set(filtersByDir, { ...read(filtersByDir), [dir]: normalizeLogFilters({ ...NO_LOG_FILTERS, ...filter }) })
}

/** Reads again when the board changed since the shown read, its filters changed, or `force`. */
export function syncLogs(board: BoardData | null, { force = false }: { force?: boolean } = {}): void {
  if (!board) return
  const s = read(state)
  if (
    !force &&
    s &&
    s.dir === board.dir &&
    board.stamp !== null &&
    s.stamp === board.stamp &&
    s.status !== 'error' &&
    sameFilters(s.filters, logFiltersFor(board.dir))
  )
    return
  void loadLogs(board.dir, board.stamp, { background: !force })
}

export async function loadLogs(
  dir: string,
  stamp: string | null,
  { background = false, retried = false }: { background?: boolean; retried?: boolean } = {}
): Promise<void> {
  const mine = ++seq
  clearBusyTimer()
  inflight?.abort()
  const controller = new AbortController()
  inflight = controller
  const filters = logFiltersFor(dir)
  const before = read(state)
  const keep = before && before.dir === dir ? before.data : null
  set(state, { dir, filters, stamp, status: 'loading', data: keep, error: null })
  try {
    const answer = await plugin.request('board.log', { dir, filters }, { signal: controller.signal })
    if (mine !== seq) return
    if (!answer.ok && background && answer.error.code === 'busy' && keep) {
      set(state, { dir, filters, stamp: before?.stamp ?? stamp, status: 'ok', data: keep, error: null })
      if (!retried)
        busyTimer = setTimeout(() => {
          busyTimer = null
          if (mine === seq) void loadLogs(dir, stamp, { background: true, retried: true })
        }, BUSY_RETRY_MS)
      return
    }
    if (answer.ok) {
      const all = read(seen)
      set(seen, { ...all, [dir]: mergeChoices(all[dir] ?? emptyChoices(), answer.data.records) })
      set(state, { dir, filters, stamp, status: 'ok', data: answer.data, error: null })
    } else set(state, { dir, filters, stamp, status: 'error', data: null, error: answer.error })
  } catch (e) {
    if (mine !== seq || controller.signal.aborted) return
    set(state, { dir, filters, stamp, status: 'error', data: null, error: requestError(e) })
  } finally {
    if (mine === seq) inflight = null
  }
}

export function logErrorTitle(code: string): string {
  switch (code) {
    case 'json_unsupported':
      return 'This dispatch cannot print its log as JSON'
    case 'busy':
      return 'Board is busy'
    case 'not_installed':
      return 'dispatch is not installed'
    case 'no_board':
      return 'No board in this directory'
    case 'usage':
      return 'Dispatch refused these filters'
    default:
      return "Couldn't read the log"
  }
}

export function LogsView({ board }: { board: BoardData }) {
  const s = read(state)
  const mine = s && s.dir === board.dir ? s : null
  const filters = logFiltersFor(board.dir)
  const choices = logChoices(board, read(seen)[board.dir] ?? emptyChoices(), filters)
  const filtered = activeLogFilters(filters) > 0
  const setOne = (k: LogFilterKey, value: string) => setLogFilters(board.dir, board.stamp, { ...filters, [k]: value === ANY ? '' : value })
  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Row gap="xs" wrap>
          {LOG_FILTER_KEYS.map((k) => (
            <Select
              key={k}
              label={LOG_FILTER_LABELS[k].label}
              value={filters[k] || ANY}
              options={[{ value: ANY, label: LOG_FILTER_LABELS[k].all }, ...choices[k].map((v) => ({ value: v, label: v }))]}
              onChange={(value) => setOne(k, value)}
            />
          ))}
        </Row>
        {filtered ? (
          <Row gap="xs">
            <Button size="xs" variant="ghost" icon="close" onPress={() => setLogFilters(board.dir, board.stamp, NO_LOG_FILTERS)}>
              Clear filters
            </Button>
          </Row>
        ) : null}
      </Stack>
      <LogBody board={board} s={mine} filtered={filtered} />
    </Stack>
  )
}

function LogBody({ board, s, filtered }: { board: BoardData; s: LogState | null; filtered: boolean }) {
  if (!s || (s.status === 'loading' && !s.data)) return <Skeleton lines={4} label="Loading the log" />
  if (s.status === 'error' && s.error) {
    return (
      <Callout tone="danger" title={logErrorTitle(s.error.code)}>
        <Stack gap="xs">
          <Text size="sm">{s.error.message}</Text>
          {s.error.detail ? <Code block>{s.error.detail}</Code> : null}
          {s.error.command ? (
            <Text muted size="xs">
              {s.error.command}
            </Text>
          ) : null}
          <Row gap="xs">
            <Button size="sm" variant="outline" icon="refresh" onPress={() => loadLogs(board.dir, board.stamp)}>
              Try again
            </Button>
          </Row>
        </Stack>
      </Callout>
    )
  }
  const data = s.data
  if (!data) return <Skeleton lines={4} label="Loading the log" />
  return (
    <Stack gap="sm">
      <Row justify="between" align="center" gap="xs" wrap>
        <Text size="sm" weight="medium">
          {logSummary(data.records.length, data.matched, data.total, filtered)}
        </Text>
        {s.status === 'loading' ? (
          <Text muted size="xs">
            Updating…
          </Text>
        ) : null}
      </Row>
      {data.skipped > 0 || data.warnings.length > 0 ? (
        <Callout tone="warning" title={`dispatch log skipped ${data.skipped} ${data.skipped === 1 ? 'line' : 'lines'}`}>
          <Stack gap="xs">
            {data.warnings.map((w, i) => (
              <Text key={`${i}:${w}`} size="sm">
                {w}
              </Text>
            ))}
          </Stack>
        </Callout>
      ) : null}
      {data.records.length === 0 ? (
        <EmptyState
          icon={filtered ? 'filter' : 'blocks'}
          title={filtered ? 'No records match' : 'Nothing logged yet'}
          description={filtered ? 'Dispatch logged nothing with these filters.' : 'Dispatch adds a record here for every command that changes the board.'}
        />
      ) : (
        data.records.map((r) => <LogRow key={r.line} board={board} record={r} />)
      )}
    </Stack>
  )
}

function LogRow({ board, record: r }: { board: BoardData; record: LogRecord }) {
  const task = r.targets.task
  const onBoard = task ? board.tasks.some((t) => t.id === task) : false
  const targets = targetsText(r)
  return (
    <Box border radius="sm" paddingX="sm" paddingY="xs">
      <Stack gap="xs">
        <Row gap="xs" align="center" wrap>
          <Code>{r.action === r.command ? r.command : `${r.command} ${r.action.replace(/_/g, ' ')}`}</Code>
          {task && onBoard ? <Link onPress={() => openTask(board, task)}>{task}</Link> : null}
          <Text size="xs" muted>
            {r.actor}
          </Text>
          {r.at !== null ? <RelativeTime at={r.at} muted /> : <Text size="xs" muted>{r.timestamp}</Text>}
          {r.outcome && r.outcome !== 'success' ? <Badge tone="danger">{r.outcome}</Badge> : null}
        </Row>
        {r.message ? <Text size="sm">{r.message}</Text> : null}
        {targets ? (
          <Text size="xs" muted>
            {targets}
          </Text>
        ) : null}
      </Stack>
    </Box>
  )
}
