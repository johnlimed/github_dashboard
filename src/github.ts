import { runState } from './summary.ts'
import { UserError, type GitHub, type Repo, type Run } from './types.ts'

const PAGE = 100
const MAX_PAGES = 10

/** GitHub's answer to one request, as the Rust side passes it on. */
export interface Answer {
  status: number
  etag: string | null
  /** The hourly request limit is used up. */
  limited: boolean
  body: string
}

/** Sends a request with the login attached. The page itself never holds the login. */
export type Send = (path: string, etag: string | null) => Promise<Answer>

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const link = (value: unknown) => (text(value).startsWith('https://github.com/') ? text(value) : 'https://github.com/')
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : [])
const field = (value: unknown, key: string) => (isObject(value) ? value[key] : undefined)

const toRepo = (raw: Json): Repo => ({
  fullName: text(raw.full_name),
  url: link(raw.html_url),
  private: raw.private === true,
  defaultBranch: text(raw.default_branch),
})

const toRun = (raw: Json): Run => {
  const status = text(raw.status)
  const conclusion = text(raw.conclusion) || null
  return {
    id: Number(raw.id),
    workflowId: Number(raw.workflow_id),
    workflow: text(raw.name) || 'Workflow',
    title: text(raw.display_title),
    branch: text(raw.head_branch),
    state: runState(status, conclusion),
    detail: (conclusion ?? status).replaceAll('_', ' '),
    url: link(raw.html_url),
    startedAt: text(raw.run_started_at) || text(raw.created_at),
    updatedAt: text(raw.updated_at),
  }
}

function explain({ status, limited }: Answer): UserError {
  if (status === 401) return new UserError('signed-out', 'GitHub no longer accepts this sign-in. Please sign in again.')
  if (limited) return new UserError('github', 'GitHub’s hourly request limit is used up. Try again later.')
  if (status === 403 || status === 404) return new UserError('github', 'Your sign-in cannot read this from GitHub.')
  return new UserError('github', `GitHub answered with an error (${status}).`)
}

/** @param everyRepo for a login that is not Runboard's own, which has no list of chosen repos */
export function createGitHub(send: Send, everyRepo = false): GitHub {
  // GitHub does not count "not modified" answers towards the hourly limit, which makes frequent refreshes cheap.
  const seen = new Map<string, { etag: string; body: unknown }>()

  async function get(path: string): Promise<unknown> {
    const known = seen.get(path)
    const answer = await send(path, known?.etag ?? null)
    if (answer.status === 304 && known) return known.body
    if (answer.status !== 200) throw explain(answer)
    let body: unknown
    try {
      body = JSON.parse(answer.body)
    } catch {
      throw new UserError('github', 'GitHub’s answer could not be read.')
    }
    if (answer.etag) seen.set(path, { etag: answer.etag, body })
    return body
  }

  async function getPages(path: string, key?: string): Promise<Json[]> {
    const items: Json[] = []
    for (let page = 1; page <= MAX_PAGES; page++) {
      const answer = await get(`${path}?per_page=${PAGE}&page=${page}`)
      const batch = list(key ? field(answer, key) : answer)
      items.push(...batch)
      if (batch.length < PAGE) break
    }
    return items
  }

  /** The repos people chose when they installed Runboard's GitHub App on an account or organisation. */
  async function getChosenRepos(): Promise<Json[]> {
    const installations = (await getPages('/user/installations', 'installations')).filter((item) => !item.suspended_at)
    const repos = await Promise.all(installations.map((item) => getPages(`/user/installations/${Number(item.id)}/repositories`, 'repositories')))
    return repos.flat()
  }

  return {
    async listRepos() {
      const repos = await (everyRepo ? getPages('/user/repos') : getChosenRepos())
      return repos.filter((repo) => repo.archived !== true).map(toRepo)
    },
    async listRuns(repo) {
      return list(field(await get(`/repos/${repo}/actions/runs?per_page=50`), 'workflow_runs')).map(toRun)
    },
    async listActiveWorkflowIds(repo) {
      return list(field(await get(`/repos/${repo}/actions/workflows?per_page=${PAGE}`), 'workflows'))
        .filter((workflow) => workflow.state === 'active')
        .map((workflow) => Number(workflow.id))
    },
  }
}
