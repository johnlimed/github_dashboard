import { buildDashboard, summariseRepo } from './summary.ts'
import { UserError, type Dashboard, type GitHub, type Repo } from './types.ts'

const AT_ONCE = 8

async function mapLimited<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  const queue = items.entries()
  const worker = async () => {
    for (const [index, item] of queue) results[index] = await work(item)
  }
  await Promise.all(Array.from({ length: limit }, worker))
  return results
}

export async function loadDashboard(github: GitHub): Promise<Dashboard> {
  const loadRepo = async (repo: Repo) => {
    try {
      const [runs, active] = await Promise.all([github.listRuns(repo.fullName), github.listActiveWorkflowIds(repo.fullName)])
      return { summary: summariseRepo(repo, runs, active), runs }
    } catch (error) {
      // One unreadable repo must not hide the others. Being signed out affects them all.
      if (!(error instanceof UserError) || error.code === 'signed-out') throw error
      return { summary: { ...repo, state: null, workflows: [], error: error.message }, runs: [] }
    }
  }
  return buildDashboard(await mapLimited(await github.listRepos(), AT_ONCE, loadRepo))
}
