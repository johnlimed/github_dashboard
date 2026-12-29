import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { isAllowed } from '../server/api.ts'
import { createApp } from '../server/app.ts'
import { createAuth } from '../server/auth.ts'
import { fileStore, type LoginStore } from '../server/login.ts'

const DEVICE = { device_code: 'd', user_code: 'ABCD-1234', expires_in: 60, interval: 0 }
const TOKENS = { access_token: 'new', refresh_token: 'next', expires_in: 28800 }

function memoryStore(saved: unknown = null) {
  let text = saved ? JSON.stringify(saved) : null
  const store: LoginStore = {
    load: async () => text,
    save: async (login) => void (text = login),
    clear: async () => void (text = null),
  }
  return { store, read: () => text }
}

/** Answers each request to github.com with the next reply. A number is a bare status. */
function fakeGitHub(...replies: (object | number)[]) {
  const sent: string[] = []
  const fetcher = (async (_url: string, init: RequestInit) => {
    sent.push(String(init.body))
    const reply = replies.shift()
    if (reply === undefined) throw new Error('No reply left')
    return typeof reply === 'number' ? new Response('', { status: reply }) : Response.json(reply)
  }) as typeof fetch
  return { fetcher, sent }
}

const none = async () => null

test('signs in once the code is entered, and remembers it', async () => {
  const { fetcher, sent } = fakeGitHub(DEVICE, { error: 'authorization_pending' }, TOKENS)
  const { store, read } = memoryStore()
  const auth = createAuth({ clientId: 'c', store, computerToken: none, fetcher })
  assert.equal((await auth.session()).signedIn, false)
  assert.equal(await auth.start(), 'ABCD-1234')
  await auth.finish()
  assert.equal(await auth.token(), 'new')
  assert.match(sent[2] ?? '', /device_code=d/)
  assert.match(read() ?? '', /next/)
})

test('a cancelled or turned down sign-in leaves nothing behind', async () => {
  const { fetcher } = fakeGitHub(DEVICE, { error: 'access_denied' }, { ...DEVICE, interval: 60 })
  const { store, read } = memoryStore()
  const auth = createAuth({ clientId: 'c', store, computerToken: none, fetcher })
  await auth.start()
  await assert.rejects(auth.finish(), /turned down/)
  await auth.start()
  const finished = assert.rejects(auth.finish(), { code: 'cancelled' })
  auth.cancel()
  await finished
  assert.equal(read(), null)
})

test('a login about to run out is renewed only once', async () => {
  const { fetcher, sent } = fakeGitHub(TOKENS)
  const { store } = memoryStore({ accessToken: 'old', refreshToken: 'again', expiresAt: Date.now() + 1000 })
  const auth = createAuth({ clientId: 'c', store, computerToken: none, fetcher })
  assert.deepEqual(await Promise.all([auth.token(), auth.token()]), ['new', 'new'])
  assert.equal(sent.length, 1)
})

test('a refused renewal signs out, but an outage does not', async () => {
  const { fetcher } = fakeGitHub(502, { error: 'bad_refresh_token' })
  const { store, read } = memoryStore({ accessToken: 'old', refreshToken: 'again', expiresAt: 1 })
  const auth = createAuth({ clientId: 'c', store, computerToken: none, fetcher })
  await assert.rejects(auth.token(), { code: 'github' })
  assert.equal((await auth.session()).signedIn, true)
  await assert.rejects(auth.token(), { code: 'signed-out' })
  assert.equal(read(), null)
})

test('the computer’s own login is used only when chosen, and its token is never saved', async () => {
  const { store, read } = memoryStore()
  const auth = createAuth({ clientId: '', store, computerToken: async () => 'gh-token' })
  assert.deepEqual(await auth.session(), { signedIn: false, usingComputer: false, computerLogin: true })
  await assert.rejects(auth.token(), { code: 'signed-out' })
  await auth.useComputerLogin()
  assert.equal(await auth.token(), 'gh-token')
  assert.doesNotMatch(read() ?? '', /gh-token/)
  await auth.signOut()
  assert.equal((await auth.session()).signedIn, false)
})

test('the login file can be read by its owner only', { skip: process.platform === 'win32' }, async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'runboard-'))
  t.after(() => rm(folder, { recursive: true }))
  const path = join(folder, 'new', 'login.json')
  const store = fileStore(path)
  await store.save('one')
  await store.save('two')
  assert.equal(await store.load(), 'two')
  assert.equal((await stat(path)).mode & 0o777, 0o600)
  await store.clear()
  assert.equal(await store.load(), null)
})

test('only the dashboard’s own requests are sent to GitHub', () => {
  for (const path of ['/user/repos?per_page=100&page=1', '/user/installations/1/repositories?page=1', '/repos/sam/reef.web/actions/runs?per_page=50']) {
    assert.ok(isAllowed(path), path)
  }
  for (const path of ['/user', '/repos/sam/../actions/runs', '/repos/sam/reef/actions/secrets', '/repos/sam/reef/contents/x?a=/actions/runs', '@evil.example/user/repos', '/user/repos?a?b']) {
    assert.ok(!isAllowed(path), path)
  }
})

async function start(t: TestContext, auth: ReturnType<typeof createAuth>) {
  const get = async (token: string, path: string) => ({ status: 200, etag: null, limited: false, body: `${token} ${path}` })
  const server = createApp({ auth, installUrl: 'https://github.com/apps/x', get, patienceMs: 20 }).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  return (path: string, { method = 'POST', headers = {} }: { method?: string; headers?: Record<string, string> } = {}, body = '{}') =>
    new Promise<{ status?: number; body: string }>((resolve, reject) => {
      const all = { host: `localhost:${port}`, 'content-type': 'application/json', ...headers }
      request({ port, host: '127.0.0.1', path, method, headers: all, agent: false }, async (response) => {
        resolve({ status: response.statusCode, body: (await response.toArray()).join('') })
      })
        .on('error', reject)
        .end(method === 'POST' ? body : undefined)
    })
}

test('the local server answers the page, and nobody else', async (t) => {
  const auth = createAuth({ clientId: '', store: memoryStore().store, computerToken: async () => 'gh-token' })
  const ask = await start(t, auth)
  assert.equal(JSON.parse((await ask('/command/github_get', {}, '{"path":"/user/repos"}')).body).code, 'signed-out')
  assert.equal((await ask('/command/use_computer_login')).status, 200)
  assert.equal(JSON.parse((await ask('/command/github_get', {}, '{"path":"/user/repos"}')).body).body, 'gh-token /user/repos')

  assert.equal((await ask('/command/session', { headers: { host: 'evil.example' } })).status, 403)
  assert.equal((await ask('/command/session', { headers: { 'content-type': 'text/plain' } })).status, 405)
  assert.equal((await ask('/command/session', { method: 'GET' })).status, 405)
  assert.equal((await ask('/command/toString')).status, 404)
  assert.equal((await ask('/command/session', {}, 'x'.repeat(20_000))).status, 413)
  assert.equal((await ask('/../package.json', { method: 'GET' })).status, 404)
})

test('waiting for a sign-in is told to ask again, not cut off', async (t) => {
  const { fetcher } = fakeGitHub({ ...DEVICE, interval: 60 })
  const auth = createAuth({ clientId: 'c', store: memoryStore().store, computerToken: none, fetcher })
  const ask = await start(t, auth)
  await ask('/command/start_sign_in')
  assert.deepEqual(JSON.parse((await ask('/command/finish_sign_in')).body), { waiting: true })
  await ask('/command/cancel_sign_in')
  assert.equal(JSON.parse((await ask('/command/finish_sign_in')).body).code, 'cancelled')
})
