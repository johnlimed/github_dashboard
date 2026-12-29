import { setTimeout as sleep } from 'node:timers/promises'
import { UserError } from '../src/types.ts'
import type { LoginStore } from './login.ts'

// The same sign-in as src-tauri/src/auth.rs, for the version that runs in a browser.

const RENEW_EARLY_MS = 300_000
const COMPUTER_TOKEN_MS = 60_000

type Saved = { useComputer: true } | { accessToken: string; refreshToken: string | null; expiresAt: number | null }
type Reply = Record<string, unknown>

const signedOut = () => new UserError('signed-out', 'Please sign in again.')
const cancelled = () => new UserError('cancelled', 'Sign-in was cancelled.')

interface Options {
  clientId: string
  store: LoginStore
  computerToken: () => Promise<string | null>
  fetcher?: typeof fetch
}

export function createAuth({ clientId, store, computerToken, fetcher = fetch }: Options) {
  let loaded: Promise<Saved | null> | null = null
  let renewing: Promise<string> | null = null
  let computer: { token: string; until: number } | null = null
  let attempt: { finished: Promise<void>; stop: AbortController } | null = null

  const current = () =>
    (loaded ??= store.load().then((text) => {
      try {
        return text ? (JSON.parse(text) as Saved) : null
      } catch {
        return null
      }
    }))

  async function keep(saved: Saved) {
    loaded = Promise.resolve(saved)
    // Without the file the login still works until Runboard is stopped.
    await store.save(JSON.stringify(saved)).catch((error) => console.error('The login could not be saved:', error))
  }

  async function forget() {
    loaded = Promise.resolve(null)
    computer = null
    await store.clear()
  }

  async function post(path: string, form: Record<string, string> = {}): Promise<Reply> {
    try {
      const response = await fetcher(`https://github.com${path}`, {
        method: 'POST',
        headers: { accept: 'application/json', 'user-agent': 'runboard' },
        body: new URLSearchParams({ client_id: clientId, ...form }),
        signal: AbortSignal.timeout(20_000),
      })
      if (response.status < 500) return (await response.json()) as Reply
    } catch {
      // Told the same way as a GitHub outage.
    }
    throw new UserError('github', 'Could not reach GitHub.')
  }

  async function keepTokens(reply: Reply): Promise<string> {
    const accessToken = String(reply.access_token)
    const expiresAt = typeof reply.expires_in === 'number' ? Date.now() + reply.expires_in * 1000 : null
    await keep({ accessToken, refreshToken: typeof reply.refresh_token === 'string' ? reply.refresh_token : null, expiresAt })
    return accessToken
  }

  async function renew(refreshToken: string | null): Promise<string> {
    const before = loaded
    const reply = refreshToken ? await post('/login/oauth/access_token', { grant_type: 'refresh_token', refresh_token: refreshToken }) : {}
    // Signed out in the meantime.
    if (loaded !== before) throw signedOut()
    if (typeof reply.access_token === 'string') return keepTokens(reply)
    await forget()
    throw signedOut()
  }

  async function waitForApproval(device: Reply, signal: AbortSignal) {
    const deadline = Date.now() + Number(device.expires_in) * 1000
    let wait = Number(device.interval ?? 5) * 1000
    while (Date.now() < deadline) {
      await sleep(wait, undefined, { signal }).catch(() => {})
      if (signal.aborted) throw cancelled()
      const reply = await post('/login/oauth/access_token', {
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        device_code: String(device.device_code),
        // A dropped connection should not end the sign-in.
      }).catch((): Reply => ({ error: 'authorization_pending' }))
      if (signal.aborted) throw cancelled()
      if (typeof reply.access_token === 'string') {
        await keepTokens(reply)
        return
      }
      if (reply.error === 'slow_down') wait += 5000
      else if (reply.error === 'expired_token') break
      else if (reply.error === 'access_denied') throw new UserError('github', 'The sign-in was turned down on GitHub.')
      else if (reply.error !== 'authorization_pending') throw new UserError('github', `GitHub did not accept the sign-in (${reply.error}).`)
    }
    throw new UserError('github', 'The code ran out. Please try again.')
  }

  function cancel() {
    attempt?.stop.abort()
    attempt = null
  }

  return {
    async session() {
      const saved = await current()
      const usingComputer = saved !== null && 'useComputer' in saved
      return { signedIn: saved !== null, usingComputer, computerLogin: saved === null && (await computerToken()) !== null }
    },

    /** A login GitHub accepts now. Requests share one renewal, because a refresh token works only once. */
    async token(): Promise<string> {
      const saved = await current()
      if (!saved) throw signedOut()
      if ('useComputer' in saved) {
        if (computer && computer.until > Date.now()) return computer.token
        const token = await computerToken()
        if (!token) throw new UserError('signed-out', 'This computer is no longer signed in to GitHub.')
        computer = { token, until: Date.now() + COMPUTER_TOKEN_MS }
        return token
      }
      if (saved.expiresAt === null || saved.expiresAt > Date.now() + RENEW_EARLY_MS) return saved.accessToken
      return (renewing ??= renew(saved.refreshToken).finally(() => (renewing = null)))
    },

    async useComputerLogin() {
      if (!(await computerToken())) throw new UserError('github', 'This computer is not signed in to GitHub. Run gh auth login first.')
      cancel()
      await keep({ useComputer: true })
    },

    async start(): Promise<string> {
      if (!clientId) throw new UserError('github', 'This copy of Runboard is not connected to a GitHub App yet. The README says how.')
      cancel()
      const device = await post('/login/device/code')
      if (typeof device.user_code !== 'string') throw new UserError('github', `GitHub did not start the sign-in (${device.error}).`)
      const stop = new AbortController()
      const finished = waitForApproval(device, stop.signal)
      // The page asks for the result separately, and may be gone by then.
      finished.catch(() => {})
      attempt = { finished, stop }
      return device.user_code
    },

    /** Settles once the person has entered the code, or it runs out, or they cancel. */
    async finish() {
      if (!attempt) throw cancelled()
      await attempt.finished
    },

    cancel,

    async signOut() {
      cancel()
      await forget()
    },
  }
}

export type Auth = ReturnType<typeof createAuth>
