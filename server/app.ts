import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Answer } from '../src/github.ts'
import { UserError } from '../src/types.ts'
import type { Auth } from './auth.ts'

const PAGE = new URL('../build/', import.meta.url)
const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
}
const HEADERS = {
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  'cross-origin-resource-policy': 'same-origin',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
}
const MAX_BODY = 10_000

/** The page shows private repos, so another website pointing its own name at this computer is turned away. */
export function isLocalHost(host: string | undefined): boolean {
  return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host ?? '')
}

interface Options {
  auth: Auth
  installUrl: string
  get: (token: string, path: string, etag: string | null) => Promise<Answer>
  /** How long one request waits for a sign-in. Browsers give up on requests that take minutes, so the page asks again. */
  patienceMs?: number
}

type Command = (args: Record<string, unknown>) => Promise<unknown>

/** The same commands as the desktop app (src-tauri/src/lib.rs), over HTTP. */
export function createApp({ auth, installUrl, get, patienceMs = 50_000 }: Options): Server {
  const commands: Record<string, Command> = {
    session: async () => ({ ...(await auth.session()), installUrl }),
    use_computer_login: async () => auth.useComputerLogin(),
    start_sign_in: async () => ({ code: await auth.start() }),
    finish_sign_in: async () => {
      const waited = new AbortController()
      const late = sleep(patienceMs, { waiting: true }, { signal: waited.signal }).catch(() => null)
      return Promise.race([auth.finish(), late]).finally(() => waited.abort())
    },
    cancel_sign_in: async () => auth.cancel(),
    sign_out: async () => auth.signOut(),
    github_get: async ({ path, etag }) => get(await auth.token(), String(path), typeof etag === 'string' ? etag : null),
  }

  return createServer(async (request, response) => {
    const send = (status: number, type: string, body: string | Buffer) => {
      response.writeHead(status, { ...HEADERS, 'content-type': type }).end(body)
    }
    const json = (status: number, body: unknown) => send(status, 'application/json; charset=utf-8', JSON.stringify(body ?? null))
    try {
      if (!isLocalHost(request.headers.host)) return json(403, { message: 'Open Runboard at localhost.' })
      const path = (request.url ?? '/').split('?')[0] ?? '/'

      const name = /^\/command\/(\w+)$/.exec(path)?.[1]
      if (name !== undefined) {
        // Another website cannot send this type here without permission, which is never given.
        if (request.method !== 'POST' || request.headers['content-type'] !== 'application/json') return json(405, { message: 'Not allowed.' })
        const command = Object.hasOwn(commands, name) ? commands[name] : undefined
        if (!command) return json(404, { message: 'Not found.' })
        let body = ''
        for await (const chunk of request) {
          body += chunk
          if (body.length > MAX_BODY) return json(413, { message: 'Too long.' })
        }
        return json(200, await command(JSON.parse(body) as Record<string, unknown>))
      }

      if (request.method !== 'GET') return json(405, { message: 'Not allowed.' })
      // Plain names only, so a request cannot reach outside the page's folder.
      const file = path === '/' ? 'index.html' : (/^\/([a-z-]+\.(js|css|svg))$/.exec(path)?.[1] ?? null)
      const content = file && (await readFile(new URL(file, PAGE)).catch(() => null))
      if (!file || !content) return json(404, { message: 'Not found.' })
      send(200, TYPES[file.split('.')[1] ?? ''] ?? 'text/plain', content)
    } catch (error) {
      if (error instanceof UserError) return json(400, { code: error.code, message: error.message })
      if (error instanceof SyntaxError) return json(400, { message: 'Not understood.' })
      console.error(error)
      json(500, { message: 'Something went wrong in Runboard. The terminal has the details.' })
    }
  })
}
