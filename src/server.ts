import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { UserError, type Dashboard } from './types.ts'

const PUBLIC = new URL('../public/', import.meta.url)

// Only these files are served, so no path from a request ever reaches the disk.
const FILES: Record<string, [file: string, type: string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/format.js': ['format.js', 'text/javascript; charset=utf-8'],
  '/graph.js': ['graph.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
}

const HEADERS = {
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  'cross-origin-resource-policy': 'same-origin',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
}

/** The page shows private repos, so another website pointing its own name at this computer is turned away. */
export function isLocalHost(host: string | undefined): boolean {
  return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host ?? '')
}

export function createApp(load: () => Promise<Dashboard>): Server {
  // Several tabs refreshing together share one trip to GitHub.
  let loading: Promise<Dashboard> | null = null
  const loadOnce = () => (loading ??= load().finally(() => (loading = null)))

  return createServer(async (request, response) => {
    const send = (status: number, type: string, body: string | Buffer) => {
      response.writeHead(status, { ...HEADERS, 'content-type': type }).end(body)
    }
    const json = (status: number, body: unknown) => send(status, 'application/json; charset=utf-8', JSON.stringify(body))
    try {
      if (!isLocalHost(request.headers.host)) return json(403, { message: 'Open Runboard at localhost.' })
      if (request.method !== 'GET') return json(405, { message: 'Runboard only reads.' })
      const path = (request.url ?? '/').split('?')[0] ?? '/'
      if (path === '/api/dashboard') return json(200, await loadOnce())
      const file = Object.hasOwn(FILES, path) ? FILES[path] : undefined
      if (!file) return json(404, { message: 'Not found.' })
      send(200, file[1], await readFile(new URL(file[0], PUBLIC)))
    } catch (error) {
      if (error instanceof UserError) return json(error.code === 'signed-out' ? 401 : 502, { code: error.code, message: error.message })
      console.error(error)
      json(500, { message: 'Something went wrong in Runboard. The terminal has the details.' })
    }
  })
}
