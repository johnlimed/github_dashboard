import { backend } from './backend.ts'
import { loadDashboard } from './dashboard.ts'
import { ago, duration } from './format.js'
import { createGitHub } from './github.ts'
import { lanePath, layoutGraph } from './graph.js'
import { showWelcome, startSignIn } from './sign-in.js'
import { UserError } from './types.ts'

/** @import { Dashboard, RepoSummary, Run, State, WorkflowSummary } from './types.ts' */

const REFRESH_MS = 60_000
const COLUMN = 22
const ROW = 44
const NODE = 9
/** Line colours, in a fixed order chosen to stay apart for colour-blind eyes. Repos after these are grey. */
const LANES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263']
const OTHER_LANE = '#8089a3'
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
/** The repo picked in the list. @type {string | null} */
let picked = null
/** @type {Map<string, string>} */
let colours = new Map()
let lastBody = ''
let updatedAt = 0
/** What is being refreshed, if anything. A new sign-in does not wait for the last one's. @type {typeof github | null} */
let loading = null
let github = createGitHub(backend.send)
let installUrl = ''
let everyRepo = false

/** @param {string} id */
const byId = (id) => /** @type {HTMLElement} */ (document.getElementById(id))
const search = /** @type {HTMLInputElement} */ (byId('search'))
const chooseButtons = /** @type {NodeListOf<HTMLButtonElement>} */ (document.querySelectorAll('.choose-repos'))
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

/** @param {string} tag @param {Record<string, string | number>} attributes @param {...(Node | string)} children */
function svg(tag, attributes, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value))
  node.append(...children)
  return node
}

/** @param {string} repo */
const colourOf = (repo) => colours.get(repo) ?? OTHER_LANE
/** @param {string} repo */
const shortName = (repo) => repo.split('/').at(-1) ?? repo

/** Gives a node its repo's line colour. @param {HTMLElement} node @param {string} repo */
function tint(node, repo) {
  node.style.setProperty('--lane', colourOf(repo))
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
    link(latest.url, 'name', name),
    badge(state),
    bars,
    el('div', 'meta', when(latest.startedAt), took ? ` · ${took}` : ''),
  )
}

/** @param {RepoSummary} repo */
function healthCard(repo) {
  const heading = el('h3', '', link(`${repo.url}/actions`, '', repo.fullName))
  if (repo.private) heading.append(el('span', 'tag', 'Private'))
  return tint(el('article', 'card', heading, ...repo.workflows.map(workflowRow)), repo.fullName)
}

/** @param {RepoSummary & { state: State }} repo */
function repoItem(repo) {
  const label = el('span', 'visually-hidden', `, ${STATES[repo.state].label}`)
  const button = /** @type {HTMLButtonElement} */ (
    tint(el('button', 'repo', el('span', 'line'), el('span', 'repo-name', shortName(repo.fullName)), icon(repo.state), label), repo.fullName)
  )
  button.type = 'button'
  button.title = repo.fullName
  button.dataset.key = `repo:${repo.fullName}`
  button.ariaPressed = String(picked === repo.fullName)
  button.onclick = () => {
    picked = picked === repo.fullName ? null : repo.fullName
    render()
  }
  return el('li', '', button)
}

/** @param {Dashboard['recent'][number]} run */
function runRow(run) {
  const state = el('span', 'visually-hidden', `${STATES[run.state].label}: `)
  return tint(
    el(
      'li',
      'run',
      el('span', 'chip', shortName(run.repo)),
      el(
        'div',
        'what',
        link(run.url, 'name', state, run.title || run.workflow),
        el('div', 'soft', `${run.workflow} · `, el('span', 'branch', run.branch)),
      ),
      when(run.startedAt),
    ),
    run.repo,
  )
}

/** The lines are decoration for the list beside them, which says the same in words. @param {Dashboard['recent']} runs @param {RepoSummary[]} repos */
function graphLines(runs, repos) {
  const { lanes, laneOfRow, slots } = layoutGraph(runs, new Map(repos.map((repo) => [repo.fullName, repo.defaultBranch])))
  const width = slots * COLUMN
  const height = runs.length * ROW
  const paths = lanes.map((lane) => svg('path', { class: 'lane', d: lanePath(lane, lanes, COLUMN, ROW), stroke: colourOf(lane.repo) }))
  const nodes = runs.flatMap((run, row) => {
    const x = ((lanes[laneOfRow[row] ?? 0]?.slot ?? 0) + 0.5) * COLUMN
    const y = (row + 0.5) * ROW
    const colour = colourOf(run.repo)
    return [
      svg('path', { class: 'lead', d: `M${x + NODE} ${y}H${width}`, stroke: colour }),
      ...(run.state === 'running' ? [svg('circle', { class: 'pulse', cx: x, cy: y, r: NODE, stroke: colour })] : []),
      svg('circle', { class: 'node', cx: x, cy: y, r: NODE, stroke: colour }),
      svg('text', { class: `glyph ${run.state}`, x, y }, STATES[run.state].icon),
    ]
  })
  return svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true' }, ...paths, ...nodes)
}

/** @param {Dashboard['recent']} runs @param {RepoSummary[]} repos */
function renderGraph(runs, repos) {
  byId('graph').replaceChildren(
    ...(runs.length ? [graphLines(runs, repos), el('ol', '', ...runs.map(runRow))] : [el('p', 'empty', 'No recent runs to show here.')]),
  )
}

/** @param {RepoSummary[]} repos */
function renderFilters(repos) {
  /** @param {State | null} state @param {string} label */
  const button = (state, label) => {
    const count = state ? repos.filter((repo) => repo.state === state).length : repos.length
    const node = /** @type {HTMLButtonElement} */ (el('button', '', ...(state ? [icon(state)] : []), label, el('b', '', String(count))))
    node.type = 'button'
    node.dataset.key = `filter:${state}`
    node.ariaPressed = String(filter === state)
    node.onclick = () => {
      filter = state
      picked = null
      render()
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
  summary.textContent = `${repos.length} without runs${unreadable ? `, ${unreadable} could not be read` : ''}`
  const items = repos.map((repo) => el('li', '', link(repo.url, '', repo.fullName), repo.error ? ` ${repo.error}` : ''))
  details.querySelector('ul')?.replaceChildren(...items)
}

/** @param {RepoSummary} repo @returns {repo is RepoSummary & { state: State }} */
const hasRuns = (repo) => repo.state !== null

function render() {
  if (!dashboard) return
  const focused = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.key : undefined
  // By name, not by result, so a repo keeps its colour when its result changes.
  const names = dashboard.repos.filter(hasRuns).map((repo) => repo.fullName).sort()
  colours = new Map(names.map((name, index) => [name, LANES[index] ?? OTHER_LANE]))
  if (picked && !names.includes(picked)) picked = null

  const words = search.value.trim().toLowerCase()
  const found = dashboard.repos.filter((repo) => repo.fullName.toLowerCase().includes(words))
  const active = found.filter(hasRuns)
  const listed = active.filter((repo) => !filter || repo.state === filter)
  const chosen = listed.some((repo) => repo.fullName === picked) ? listed.filter((repo) => repo.fullName === picked) : listed
  const chosenNames = new Set(chosen.map((repo) => repo.fullName))

  renderFilters(active)
  byId('repos').replaceChildren(...(listed.length ? listed.map(repoItem) : [el('li', 'empty', 'No repos to show here.')]))
  renderQuiet(found.filter((repo) => !hasRuns(repo)))
  renderGraph(dashboard.recent.filter((run) => chosenNames.has(run.repo)), chosen)
  byId('health').replaceChildren(...chosen.map(healthCard))
  const failing = dashboard.repos.filter((repo) => repo.state === 'failing').length
  document.title = failing ? `(${failing}) Runboard` : 'Runboard'
  byId('main').hidden = false
  if (focused) /** @type {HTMLElement | null} */ (document.querySelector(`[data-key="${CSS.escape(focused)}"]`))?.focus()
}

function renderTimes() {
  for (const node of document.querySelectorAll('time')) node.textContent = ago(node.dateTime, Date.now())
  if (updatedAt) byId('updated').textContent = `Updated ${ago(new Date(updatedAt).toISOString(), Date.now())}`
}

/** @param {string | null} message */
function renderNotice(message) {
  byId('notice').hidden = !message
  byId('notice').textContent = message
}

/** A new sign-in can see different repos, so there is nothing to show until it has chosen some. */
function renderChoose() {
  const none = !everyRepo && dashboard?.repos.length === 0
  byId('choose').hidden = !none
  byId('filters').hidden = none
  byId('main').classList.toggle('empty-account', none)
}

/** The menu bar or tray icon says how things are while the window is closed. @param {Dashboard} current */
function reportStatus({ repos }) {
  const failing = repos.filter((repo) => repo.state === 'failing').length
  if (failing) return backend.showStatus(`${failing} ${failing === 1 ? 'repo' : 'repos'} failing`, failing)
  return backend.showStatus(repos.length ? 'All good' : 'No repos chosen yet', 0)
}

/** @param {boolean} on */
function showBoard(on) {
  byId('welcome').hidden = on
  for (const node of document.querySelectorAll('header')) node.hidden = !on
  if (!on) {
    byId('main').hidden = true
    byId('choose').hidden = true
    renderNotice(null)
  }
}

/** Shows the sign-in page, or the dashboard when there is a login. @param {string} [problem] */
async function start(problem) {
  dashboard = null
  filter = picked = null
  lastBody = ''
  updatedAt = 0
  search.value = ''
  document.title = 'Runboard'
  showWelcome('Loading your repos…')
  showBoard(false)
  // Anything still loading for the last login is thrown away.
  github = createGitHub(backend.send)
  try {
    const session = await backend.session()
    installUrl = session.installUrl
    everyRepo = session.usingComputer ?? false
    if (session.signedIn && !problem) {
      github = createGitHub(backend.send, everyRepo)
      for (const node of chooseButtons) node.hidden = everyRepo
      return await refresh()
    }
    backend.showStatus('Not signed in', 0)
    startSignIn({ onSignedIn: start, computerLogin: session.computerLogin, problem })
  } catch (error) {
    if (!(error instanceof UserError)) console.error(error)
    showWelcome(error instanceof UserError ? error.message : 'Something went wrong in Runboard.')
  }
}

async function refresh() {
  if (loading === github) return
  const asked = (loading = github)
  refreshButton.disabled = true
  try {
    const loaded = await loadDashboard(asked)
    // Signed out while this was loading.
    if (asked !== github) return
    renderNotice(null)
    updatedAt = Date.now()
    // Nothing is redrawn when nothing changed, so focus and hover stay where they are.
    const body = JSON.stringify(loaded)
    if (body !== lastBody) {
      lastBody = body
      dashboard = loaded
      render()
      renderChoose()
    }
    showBoard(true)
    reportStatus(loaded)
  } catch (error) {
    if (asked !== github) return
    if (error instanceof UserError && error.code === 'signed-out') return void start(error.message)
    if (!(error instanceof UserError)) console.error(error)
    showBoard(true)
    if (!dashboard) byId('updated').textContent = ''
    renderNotice(error instanceof UserError ? error.message : 'Something went wrong in Runboard.')
    backend.showStatus('Could not reach GitHub', 0)
  } finally {
    if (loading === asked) {
      loading = null
      refreshButton.disabled = false
      renderTimes()
    }
  }
}

document.documentElement.classList.toggle('mac', backend.desktop && navigator.userAgent.includes('Mac'))
search.oninput = render
refreshButton.onclick = refresh
for (const node of chooseButtons) node.onclick = () => backend.openLink(installUrl)
for (const node of document.querySelectorAll('.sign-out')) {
  node.addEventListener('click', async () => {
    await backend.signOut()
    start()
  })
}
document.addEventListener('click', (event) => {
  const anchor = event.target instanceof Element ? event.target.closest('a') : null
  // In a browser, links open by themselves.
  if (!anchor || !backend.desktop) return
  event.preventDefault()
  backend.openLink(anchor.href)
})
document.addEventListener('keydown', (event) => {
  if (event.key !== 'r' || !(event.metaKey || event.ctrlKey)) return
  event.preventDefault()
  if (!byId('main').hidden) refresh()
})
const isDue = () => (updatedAt > 0 || !byId('notice').hidden) && Date.now() - updatedAt >= REFRESH_MS - 1000
// The desktop app goes on while its window is closed, for the menu bar or tray icon. A hidden tab can wait.
setInterval(() => {
  if (isDue() && (backend.desktop || !document.hidden)) refresh()
}, REFRESH_MS)
document.addEventListener('visibilitychange', () => {
  if (isDue() && !document.hidden) refresh()
})
// Coming back from choosing repos on GitHub.
window.addEventListener('focus', () => {
  if (dashboard && !dashboard.repos.length) refresh()
})
start()
