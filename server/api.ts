import type { Answer } from '../src/github.ts'
import { UserError } from '../src/types.ts'

// Only what the dashboard reads. The desktop app has the same list in src-tauri/src/api.rs.
const ALLOWED = [
  /^\/user\/(installations|repos)$/,
  /^\/user\/installations\/\d+\/repositories$/,
  /^\/repos\/(?!\.{1,2}\/)[\w.-]+\/(?!\.{1,2}\/)[\w.-]+\/actions\/(runs|workflows)$/,
]

export function isAllowed(path: string): boolean {
  const [route = '', query = '', ...rest] = path.split('?')
  return !rest.length && /^[\w=&]*$/.test(query) && ALLOWED.some((pattern) => pattern.test(route))
}

/** Sends one request to GitHub with the login added here, so the page never holds it. */
export async function githubGet(token: string, path: string, etag: string | null, fetcher: typeof fetch = fetch): Promise<Answer> {
  if (!isAllowed(path)) throw new UserError('github', 'Runboard does not read that.')
  try {
    const response = await fetcher(`https://api.github.com${path}`, {
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'user-agent': 'runboard',
        'x-github-api-version': '2022-11-28',
        ...(etag && { 'if-none-match': etag }),
      },
      signal: AbortSignal.timeout(20_000),
    })
    const { status, headers } = response
    const limited = status === 429 || (status === 403 && headers.get('x-ratelimit-remaining') === '0')
    return { status, etag: headers.get('etag'), limited, body: await response.text() }
  } catch {
    throw new UserError('github', 'Could not reach GitHub.')
  }
}
