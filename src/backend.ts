import type { Answer } from './github.ts'
import { UserError, type ErrorCode } from './types.ts'

/**
 * Everything the page asks of the program around it. The same commands are answered by Rust in the desktop app
 * (src-tauri/src/lib.rs) and by the local server in the browser version (server/app.ts).
 */

type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>

export interface Session {
  signedIn: boolean
  /** Where people choose which repos Runboard can see. */
  installUrl: string
  /** Browser version only: signed in with the login this computer already has, which can read every repo. */
  usingComputer?: boolean
  /** Browser version only: there is such a login to use. */
  computerLogin?: boolean
}

const tauri = (globalThis as { __TAURI__?: { core: { invoke: Invoke } } }).__TAURI__

const overHttp: Invoke = async (command, args = {}) => {
  let response: Response
  try {
    response = await fetch(`/command/${command}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(args),
    })
  } catch {
    throw new UserError('github', 'Runboard is not running. Start it again with npm start.')
  }
  const body: unknown = await response.json()
  if (!response.ok) throw body
  return body
}

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return (await (tauri ? tauri.core.invoke : overHttp)(command, args)) as T
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && 'message' in error) {
      throw new UserError(error.code as ErrorCode, String(error.message))
    }
    throw error
  }
}

export const backend = {
  /** In the desktop app, rather than a browser. */
  desktop: tauri !== undefined,
  session: () => invoke<Session>('session'),
  useComputerLogin: () => invoke<void>('use_computer_login'),
  startSignIn: () => invoke<{ code: string }>('start_sign_in'),
  /** Waits until the person has entered the code on GitHub. */
  async finishSignIn() {
    while ((await invoke<{ waiting: boolean } | null>('finish_sign_in'))?.waiting);
  },
  cancelSignIn: () => invoke<void>('cancel_sign_in'),
  signOut: () => invoke<void>('sign_out'),
  send: (path: string, etag: string | null) => invoke<Answer>('github_get', { path, etag }),
  openLink(url: string) {
    if (tauri) return void invoke('open_link', { url })
    window.open(url, '_blank', 'noreferrer')
  },
  /** For the menu bar or tray icon, which only the desktop app has. */
  async showStatus(text: string, failing: number) {
    if (tauri) await invoke('show_status', { text, failing })
  },
}
