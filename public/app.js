import { ago, duration } from './format.js'

/** @import { Dashboard, RepoSummary, Run, State, WorkflowSummary } from '../src/types.ts' */

const REFRESH_MS = 60_000
/** @type {Record<State, { icon: string, label: string }>} */
const STATES = {
  failing: { icon: '✕', label: 'Failing' },
  running: { icon: '●', label: 'Running' },
  passing: { icon: '✓', label: 'Passing' },
  stopped: { icon: '–', label: 'Stopped' },
}

/** @type {Dashboard | null} */
let dashboard = null
/** @type {State | null} */
let filter = null
let lastBody = ''
let updatedAt = 0
let busy = false

/** @param {string} id */
const byId = (id) => /** @type {HTMLElement} */ (document.getElementById(id))
const search = /** @type {HTMLInputElement} */ (byId('search'))
const refreshButton = /** @type {HTMLButtonElement} */ (byId('refresh'))

/**
 * Text is always set as text, never as HTML: commit messages can hold anything.
 * @param {string} tag @param {string} className @param {...(Node | string)} children
 */
function el(tag, className, ...children) {
  const node = document.createElement(tag)
  if (className) node.className = className
  node.append(...children)
  return node
}

/** @param {string} href @param {string} className @param {...(Node | string)} children */
function link(href, className, ...children) {
  const node = /** @type {HTMLAnchorElement} */ (el('a', className, ...children))
  node.href = href
  node.target = '_blank'
  node.rel = 'noreferrer'
  return node
}

/** @param {string} iso */
function when(iso) {
  const node = /** @type {HTMLTimeElement} */ (el('time', '', ago(iso, Date.now())))
  node.dateTime = iso
  node.title = new Date(iso).toLocaleString()
  return node
}

/** @param {State} state */
function icon(state) {
  const node = el('span', `icon ${state}`, STATES[state].icon)
  node.ariaHidden = 'true'
  return node
}

/** @param {State} state */
const badge = (state) => el('span', 'badge', icon(state), STATES[state].label)

/** @param {Run} run */
function historyBar(run) {
  const label = `${run.detail}, ${run.title}, ${new Date(run.startedAt).toLocaleString()}`
  const node = link(run.url, `bar ${run.state}`)
  node.title = label
  node.ariaLabel = label
  return node
}

/** @param {WorkflowSummary} workflow */
function workflowRow({ name, state, latest, history }) {
  const took = state === 'running' ? latest.detail : duration(latest.startedAt, latest.updatedAt)
  const bars = el('div', 'history', ...history.toReversed().map(historyBar))
  bars.role = 'group'
  bars.ariaLabel = `${name}: past runs, oldest first`
  return el(
    'div',
    'workflow',
    badge(state),
    el('div', 'what', link(latest.url, 'name', name), el('span', 'title', latest.title)),
    bars,
    el('div', 'meta', when(latest.startedAt), el('span', '', took)),
  )
}

/** @param {RepoSummary} repo */
function repoCard(repo) {
  const heading = el('h3', '', link(`${repo.url}/actions`, '', repo.fullName))
  if (repo.private) heading.append(el('span', 'tag', 'Private'))
  return el('article', 'repo', heading, ...repo.workflows.map(workflowRow))
}

/** @param {Dashboard['recent'][number]} run */
function recentRow(run) {
  const state = el('span', 'visually-hidden', `${STATES[run.state].label}: `)
  return el(
    'li',
    '',
    icon(run.state),
    el(
      'div',
      'what',
      link(run.url, 'name', state, run.title || run.workflow),
      el('span', 'title', `${run.repo.split('/').at(-1)} · ${run.workflow} · ${run.branch}`),
    ),
    when(run.startedAt),
  )
}

/** @param {RepoSummary[]} repos */
function renderFilters(repos) {
  /** @param {State | null} state @param {string} label */
  const button = (state, label) => {
    const count = state ? repos.filter((repo) => repo.state === state).length : repos.length
    const node = /** @type {HTMLButtonElement} */ (el('button', '', ...(state ? [icon(state)] : []), label, el('b', '', String(count))))
    node.type = 'button'
    node.ariaPressed = String(filter === state)
    node.onclick = () => {
      filter = state
      render()
      const index = [null, 'failing', 'running', 'passing'].indexOf(state)
      ;/** @type {HTMLElement} */ (byId('filters').children[index]).focus()
    }
    return node
  }
  byId('filters').replaceChildren(
    button(null, 'All'),
    button('failing', 'Failing'),
    button('running', 'Running'),
    button('passing', 'Passing'),
  )
}

/** Repos with nothing to show, or that could not be read, stay out of the way at the bottom. @param {RepoSummary[]} repos */
function renderQuiet(repos) {
  const unreadable = repos.filter((repo) => repo.error).length
  const details = byId('quiet')
  details.hidden = !repos.length
  const summary = /** @type {HTMLElement} */ (details.querySelector('summary'))
  summary.textContent = `${repos.length} without runs${unreadable ? `, ${unreadable} of them could not be read` : ''}`
  const items = repos.map((repo) => el('li', '', link(repo.url, '', repo.fullName), repo.error ? ` ${repo.error}` : ''))
  details.querySelector('ul')?.replaceChildren(...items)
}

function render() {
  if (!dashboard) return
  const words = search.value.trim().toLowerCase()
  const found = dashboard.repos.filter((repo) => repo.fullName.toLowerCase().includes(words))
  const active = found.filter((repo) => repo.state)
  const shown = active.filter((repo) => !filter || repo.state === filter)
  renderFilters(active)
  byId('repos').replaceChildren(...(shown.length ? shown.map(repoCard) : [el('p', 'empty', 'No repos to show here.')]))
  renderQuiet(found.filter((repo) => !repo.state))
  byId('recent').replaceChildren(
    ...(dashboard.recent.length ? dashboard.recent.map(recentRow) : [el('li', 'empty', 'No runs yet.')]),
  )
  const failing = dashboard.repos.filter((repo) => repo.state === 'failing').length
  document.title = failing ? `(${failing}) GitHub Dashboard` : 'GitHub Dashboard'
  byId('main').hidden = false
}

function renderTimes() {
  for (const node of document.querySelectorAll('time')) node.textContent = ago(node.dateTime, Date.now())
  if (updatedAt) byId('updated').textContent = `Updated ${ago(new Date(updatedAt).toISOString(), Date.now())}`
}

/** @param {{ code?: string, message: string } | null} problem */
function renderNotice(problem) {
  const notice = byId('notice')
  notice.hidden = !problem
  if (!problem) return notice.replaceChildren()
  notice.replaceChildren(el('p', '', problem.message))
  if (problem.code === 'signed-out') {
    notice.append(el('p', '', 'In a terminal, run ', el('code', '', 'gh auth login'), ' and follow the steps, then press Refresh.'))
  }
  if (!dashboard) byId('updated').textContent = ''
}

async function refresh() {
  if (busy) return
  busy = true
  refreshButton.disabled = true
  try {
    const response = await fetch('/api/dashboard')
    const body = await response.text()
    if (!response.ok) return renderNotice(JSON.parse(body))
    renderNotice(null)
    updatedAt = Date.now()
    // Nothing is redrawn when nothing changed, so focus and hover stay where they are.
    if (body !== lastBody) {
      lastBody = body
      dashboard = JSON.parse(body)
      render()
    }
  } catch {
    renderNotice({ message: 'The dashboard is not running. Start it again with npm start.' })
  } finally {
    busy = false
    refreshButton.disabled = false
    renderTimes()
  }
}

search.oninput = render
refreshButton.onclick = refresh
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - updatedAt > REFRESH_MS) refresh()
})
setInterval(() => (document.hidden ? undefined : refresh()), REFRESH_MS)
refresh()
