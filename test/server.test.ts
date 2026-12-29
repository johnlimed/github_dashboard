import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, type TestContext } from 'node:test'
import { createApp } from '../src/server.ts'
import { UserError, type Dashboard } from '../src/types.ts'

async function start(t: TestContext, load: () => Promise<Dashboard>) {
  const server = createApp(load).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  return (path: string, options: { host?: string; method?: string } = {}) =>
    new Promise<{ status?: number; body: string }>((resolve, reject) => {
      const headers = { host: options.host ?? `localhost:${port}` }
      request({ port, host: '127.0.0.1', path, method: options.method ?? 'GET', headers, agent: false }, async (response) => {
        resolve({ status: response.statusCode, body: (await response.toArray()).join('') })
      })
        .on('error', reject)
        .end()
    })
}

const empty = async () => ({ repos: [], recent: [] })

test('serves the page and the data', async (t) => {
  const get = await start(t, empty)
  assert.match((await get('/')).body, /GitHub Dashboard/)
  assert.deepEqual(JSON.parse((await get('/api/dashboard')).body), { repos: [], recent: [] })
})

test('turns away other host names, writes and unlisted files', async (t) => {
  const get = await start(t, empty)
  assert.equal((await get('/api/dashboard', { host: 'evil.example' })).status, 403)
  assert.equal((await get('/api/dashboard', { host: 'localhost.evil.example' })).status, 403)
  assert.equal((await get('/api/dashboard', { method: 'POST' })).status, 405)
  assert.equal((await get('/../package.json')).status, 404)
})

test('says when it is signed out', async (t) => {
  const get = await start(t, async () => { throw new UserError('signed-out', 'Signed out.') })
  const answer = await get('/api/dashboard')
  assert.equal(answer.status, 401)
  assert.equal(JSON.parse(answer.body).code, 'signed-out')
})
