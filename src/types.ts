export type State = 'failing' | 'running' | 'passing' | 'stopped'

export interface Repo {
  fullName: string
  url: string
  private: boolean
  defaultBranch: string
}

export interface Run {
  id: number
  workflowId: number
  workflow: string
  title: string
  branch: string
  state: State
  /** What GitHub calls it, for example "timed out" or "queued". */
  detail: string
  url: string
  startedAt: string
  updatedAt: string
}

export interface WorkflowSummary {
  id: number
  name: string
  state: State
  latest: Run
  /** Newest first. */
  history: Run[]
}

export interface RepoSummary extends Repo {
  /** null when the repo has no runs to show, or could not be read. */
  state: State | null
  workflows: WorkflowSummary[]
  error?: string
}

export interface Dashboard {
  repos: RepoSummary[]
  recent: (Run & { repo: string })[]
}

/** Where the data comes from. The real one is in github.ts; tests pass their own. */
export interface GitHub {
  listRepos(): Promise<Repo[]>
  listRuns(repo: string): Promise<Run[]>
  listActiveWorkflowIds(repo: string): Promise<number[]>
}

export type ErrorCode = 'signed-out' | 'github' | 'cancelled'

/** An error whose message is written for the person looking at the page. */
export class UserError extends Error {
  code: ErrorCode
  constructor(code: ErrorCode, message: string) {
    super(message)
    this.code = code
  }
}
