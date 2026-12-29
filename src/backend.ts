import type { Answer } from './github.ts'
import { UserError, type ErrorCode } from './types.ts'

/** Everything the page asks of the Rust side (src-tauri/src/lib.rs). */

export interface SignInCode {
  code: string
}

interface Tauri {
  core: { invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> }
}

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { core } = (window as unknown as { __TAURI__: Tauri }).__TAURI__
  try {
    return await core.invoke<T>(command, args)
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && 'message' in error) {
      throw new UserError(error.code as ErrorCode, String(error.message))
    }
    throw error
  }
}

export const backend = {
  session: () => invoke<{ signedIn: boolean }>('session'),
  startSignIn: () => invoke<SignInCode>('start_sign_in'),
  /** Waits until the person has entered the code on GitHub. */
  finishSignIn: () => invoke<void>('finish_sign_in'),
  cancelSignIn: () => invoke<void>('cancel_sign_in'),
  signOut: () => invoke<void>('sign_out'),
  send: (path: string, etag: string | null) => invoke<Answer>('github_get', { path, etag }),
  openLink: (url: string) => invoke<void>('open_link', { url }),
  openSignIn: () => invoke<void>('open_link', { url: 'https://github.com/login/device' }),
  chooseRepos: () => invoke<void>('choose_repos'),
  showStatus: (text: string, failing: number) => invoke<void>('show_status', { text, failing }),
}
