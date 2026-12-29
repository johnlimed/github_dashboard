import { backend } from './backend.ts'

const body = () => /** @type {HTMLElement} */ (document.getElementById('welcome-body'))

/** @param {string} text @param {string} [className] */
function paragraph(text, className = '') {
  const node = document.createElement('p')
  node.textContent = text
  node.className = className
  return node
}

/** @param {string} label @param {() => void} onClick @param {string} [className] */
function button(label, onClick, className = '') {
  const node = document.createElement('button')
  node.type = 'button'
  node.textContent = label
  node.className = className
  node.onclick = onClick
  return node
}

/** @param {string} text */
export function showWelcome(text) {
  body().replaceChildren(paragraph(text))
}

/**
 * The sign-in page: a button, then the code to enter on GitHub.
 * @param {{ onSignedIn: () => void, computerLogin?: boolean, problem?: string }} options
 */
export function startSignIn({ onSignedIn, computerLogin = false, problem }) {
  /** @param {unknown} error */
  const again = (error) =>
    startSignIn({ onSignedIn, computerLogin, problem: error instanceof Error ? error.message : 'Sign-in did not work. Please try again.' })

  async function begin() {
    showWelcome('Asking GitHub for a code…')
    try {
      const { code } = await backend.startSignIn()
      showCode(code)
      await backend.finishSignIn()
      onSignedIn()
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'cancelled') return
      again(error)
    }
  }

  const useComputerLogin = () => backend.useComputerLogin().then(onSignedIn, again)

  /** @param {string} code */
  function showCode(code) {
    const shown = paragraph(code, 'code')
    const open = button(
      'Copy code and open GitHub',
      () => {
        // Not waited for: a browser only opens a new tab straight after the click.
        // If copying is not allowed, the code is still there to type.
        navigator.clipboard.writeText(code).catch(() => {})
        backend.openLink('https://github.com/login/device')
      },
      'primary',
    )
    const cancel = button('Cancel', () => {
      backend.cancelSignIn()
      startSignIn({ onSignedIn, computerLogin })
    })
    body().replaceChildren(paragraph('Enter this code on GitHub to sign in.'), shown, open, paragraph('Waiting for GitHub…'), cancel)
    open.focus()
  }

  body().replaceChildren(
    ...(problem ? [paragraph(problem, 'problem')] : []),
    paragraph('See the GitHub Actions of all your repos in one place.'),
    button('Sign in with GitHub', begin, 'primary'),
    ...(computerLogin ? [button('Use this computer’s GitHub login', useComputerLogin)] : []),
    paragraph('Runboard can only read your runs. It never sees your code or your password.'),
  )
}
