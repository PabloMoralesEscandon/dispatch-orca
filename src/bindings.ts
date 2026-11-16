// The `boards` setting: which Dispatch workflow directory each Orca repo uses. Settings only hold
// scalars, so it is a multi-line string, one `<repo> = <directory>` per line.
import path from 'node:path'
import { expandHome } from './run.ts'

export type Binding = { key: string; dir: string; line: number }
export type BindingProblem = { line: number; text: string; reason: string }
export type ParsedBindings = { bindings: Binding[]; problems: BindingProblem[] }

/** What a binding key can name: the Orca repo id, `owner/repo`, or `host/owner/repo`. */
export type RepoKeys = { id: string; slug: string | null; canonicalKey: string | null }

export function parseBindings(text: string, home?: string): ParsedBindings {
  const bindings: Binding[] = []
  const problems: BindingProblem[] = []
  const lines = text.split(/\r?\n/)
  lines.forEach((raw, index) => {
    const line = index + 1
    const trimmed = raw.trim()
    if (!trimmed || trimmed.startsWith('#')) return
    const eq = trimmed.indexOf('=')
    if (eq < 0) return problems.push({ line, text: trimmed, reason: 'expected <repo> = <directory>' })
    const key = trimmed.slice(0, eq).trim()
    const rawDir = trimmed.slice(eq + 1).trim()
    if (!key) return problems.push({ line, text: trimmed, reason: 'missing the repo before =' })
    if (!rawDir) return problems.push({ line, text: trimmed, reason: 'missing the directory after =' })
    const dir = expandHome(rawDir, home)
    if (!path.isAbsolute(dir))
      return problems.push({ line, text: trimmed, reason: 'the directory must be absolute or start with ~' })
    bindings.push({ key, dir: path.normalize(dir), line })
  })
  return { bindings, problems }
}

/** The first binding whose key names this repo. Ids match exactly; slugs ignore case. */
export function findBinding(bindings: readonly Binding[], repo: RepoKeys): Binding | null {
  return bindings.find((b) => keyMatches(b.key, repo)) ?? null
}

function keyMatches(key: string, repo: RepoKeys): boolean {
  if (key === repo.id) return true
  const k = normalizeSlug(key)
  return (repo.slug !== null && k === normalizeSlug(repo.slug)) ||
    (repo.canonicalKey !== null && k === normalizeSlug(repo.canonicalKey))
}

function normalizeSlug(s: string): string {
  return s.trim().replace(/\.git$/i, '').replace(/\/+$/, '').toLowerCase()
}

/** `github.com/Owner/Repo` -> `Owner/Repo`; null for anything without host/owner/repo. */
export function slugFromCanonicalKey(canonicalKey: string | null | undefined): string | null {
  if (!canonicalKey) return null
  const parts = canonicalKey.split('/').filter(Boolean)
  return parts.length >= 3 ? parts.slice(-2).join('/') : null
}

/**
 * The setting text with `key = dir` bound: an existing line for the same repo is replaced in
 * place, otherwise the line is appended. Comments and other lines are kept as written.
 */
export function withBinding(text: string, repo: RepoKeys, key: string, dir: string, home?: string): string {
  const lines = text.split(/\r?\n/)
  const { bindings } = parseBindings(text, home)
  const existing = findBinding(bindings, repo)
  const entry = `${key} = ${dir}`
  if (existing) {
    lines[existing.line - 1] = entry
    return lines.join('\n')
  }
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop()
  lines.push(entry)
  return lines.join('\n')
}
