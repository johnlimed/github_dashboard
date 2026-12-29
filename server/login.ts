import { execFile } from 'node:child_process'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'

/** Where the login is kept between visits. */
export interface LoginStore {
  load(): Promise<string | null>
  save(login: string): Promise<void>
  clear(): Promise<void>
}

/** A file only this user can read. The desktop app has the system's password store; a browser version has no way to it. */
export function fileStore(path = join(homedir(), '.config', 'runboard', 'login.json')): LoginStore {
  return {
    load: () => readFile(path, 'utf8').catch(() => null),
    async save(login) {
      await mkdir(dirname(path), { recursive: true, mode: 0o700 })
      // Removed first: the mode only counts for a new file.
      await rm(path, { force: true })
      await writeFile(path, login, { mode: 0o600 })
    },
    clear: () => rm(path, { force: true }),
  }
}

/** The login this computer already has, from GITHUB_TOKEN or the GitHub CLI. Never saved by Runboard. */
export async function computerToken(): Promise<string | null> {
  const fromEnv = process.env.GITHUB_TOKEN?.trim()
  if (fromEnv) return fromEnv
  try {
    const { stdout } = await promisify(execFile)('gh', ['auth', 'token', '--hostname', 'github.com'], { timeout: 10_000 })
    return stdout.trim() || null
  } catch {
    return null
  }
}
