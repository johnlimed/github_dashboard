import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { UserError } from './types.ts'

/** Read each time it is needed, so signing in with gh works without a restart. Never stored or logged. */
export async function getToken(): Promise<string> {
  const fromEnv = process.env.GITHUB_TOKEN?.trim()
  if (fromEnv) return fromEnv
  try {
    const { stdout } = await promisify(execFile)('gh', ['auth', 'token', '--hostname', 'github.com'])
    if (stdout.trim()) return stdout.trim()
  } catch {
    // gh is missing or signed out: the message below covers both.
  }
  throw new UserError('signed-out', 'The dashboard is not signed in to GitHub.')
}
