// The few Node APIs the worker and its tests use, so `npx tsc -p .` type-checks without a
// package.json or @types/node (Orca's typings do not include Node's). Signatures are narrowed to
// how this plugin calls them. If @types/node is ever added, delete this file.
declare module 'node:path' {
  const path: {
    dirname(p: string): string
    basename(p: string): string
    join(...parts: string[]): string
    resolve(...parts: string[]): string
    relative(from: string, to: string): string
    normalize(p: string): string
    isAbsolute(p: string): boolean
  }
  export default path
}

declare module 'node:os' {
  export function homedir(): string
  export function tmpdir(): string
}

declare module 'node:url' {
  export function fileURLToPath(url: URL | string): string
}

declare module 'node:fs' {
  export function existsSync(p: string): boolean
  export type FSWatcher = { close(): void; on(event: 'error', listener: (error: unknown) => void): FSWatcher }
  export function watch(
    dir: string,
    options: { persistent?: boolean },
    listener: (event: 'rename' | 'change', filename: string | null) => void
  ): FSWatcher
}

declare module 'node:fs/promises' {
  export function stat(
    p: string
  ): Promise<{ isDirectory(): boolean; isFile(): boolean; ino: number; size: number; mtimeMs: number }>
  export function realpath(p: string): Promise<string>
  export function mkdir(p: string, options?: { recursive?: boolean }): Promise<string | undefined>
  export function mkdtemp(prefix: string): Promise<string>
  export function readFile(p: string, encoding: 'utf8' | 'latin1'): Promise<string>
  export function writeFile(p: string, data: string, options?: { flag?: string; encoding?: 'utf8' }): Promise<void>
  export function appendFile(p: string, data: string, encoding: 'utf8'): Promise<void>
  export function rename(from: string, to: string): Promise<void>
  export function rm(p: string, options?: { recursive?: boolean; force?: boolean }): Promise<void>
  export function chmod(p: string, mode: number): Promise<void>
  export function symlink(target: string, path: string): Promise<void>
}

declare module 'node:child_process' {
  export type ExecFileError = Error & { code?: number | string | null; killed?: boolean; signal?: string | null }
  export function execFile(
    file: string,
    args: string[],
    options: {
      cwd?: string
      timeout?: number
      maxBuffer?: number
      signal?: AbortSignal
      encoding: 'utf8'
      windowsHide?: boolean
    },
    callback: (error: ExecFileError | null, stdout: string, stderr: string) => void
  ): unknown
}

declare const process: { readonly execPath: string; readonly env: Record<string, string | undefined> }
