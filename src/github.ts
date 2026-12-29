import { runState } from './summary.ts'
import { UserError, type GitHub, type Repo, type Run } from './types.ts'

const API = 'https://api.github.com'
const PAGE = 100
const MAX_PAGES = 10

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

function explain(response: Response): UserError {
  if (response.status === 401) return new UserError('signed-out', 'GitHub did not accept the sign-in. It may have expired.')
  if (response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0') {
    return new UserError('github', 'GitHub’s hourly request limit is used up. Try again later.')
  }
  if (response.status === 403 || response.status === 404) return new UserError('github', 'Your sign-in cannot read this from GitHub.')
  return new UserError('github', `GitHub answered with an error (${response.status}).`)
}

export function createGitHub(getToken: () => Promise<string>, fetcher: typeof fetch = fetch): GitHub {
  // GitHub does not count "not modified" answers towards the hourly limit, which makes frequent refreshes cheap.
  const seen = new Map<string, { etag: string; body: unknown }>()

  async function get(path: string): Promise<unknown> {
    const token = await getToken()
    const known = seen.get(path)
    let response: Response
    try {
      response = await fetcher(API + path, {
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${token}`,
          'user-agent': 'github-dashboard',
          'x-github-api-version': '2022-11-28',
          ...(known && { 'if-none-match': known.etag }),
        },
        signal: AbortSignal.timeout(20_000),
      })
      if (response.status === 304 && known) return known.body
      if (response.ok) {
        const body: unknown = await response.json()
        const etag = response.headers.get('etag')
        if (etag) seen.set(path, { etag, body })
        return body
      }
    } catch {
      throw new UserError('github', 'Could not reach GitHub.')
    }
    throw explain(response)
  }

  return {
    async listRepos() {
      const repos: Json[] = []
      for (let page = 1; page <= MAX_PAGES; page++) {
        const batch = list(await get(`/user/repos?sort=pushed&per_page=${PAGE}&page=${page}`))
        repos.push(...batch)
        if (batch.length < PAGE) break
      }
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
