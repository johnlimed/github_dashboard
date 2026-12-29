import type { Dashboard, Repo, RepoSummary, Run, State, WorkflowSummary } from './types.ts'

const HISTORY = 12
const RECENT = 25
const ORDER: State[] = ['failing', 'running', 'passing', 'stopped']

export function runState(status: string, conclusion: string | null): State {
  if (status !== 'completed') return 'running'
  if (conclusion === 'success') return 'passing'
  if (conclusion === 'failure' || conclusion === 'timed_out' || conclusion === 'startup_failure') return 'failing'
  return 'stopped'
}

const worst = (states: State[]): State | null => ORDER.find((state) => states.includes(state)) ?? null
const newestFirst = (a: Run, b: Run) => b.startedAt.localeCompare(a.startedAt)

function summariseWorkflow(runs: Run[], defaultBranch: string): WorkflowSummary | null {
  // A broken feature branch is not a broken repo, so the default branch decides when it has runs.
  const onDefault = runs.filter((run) => run.branch === defaultBranch)
  const history = (onDefault.length ? onDefault : runs).toSorted(newestFirst)
  // A cancelled or skipped run says nothing about the code, so it does not hide the result before it.
  const latest = history.find((run) => run.state !== 'stopped') ?? history[0]
  if (!latest) return null
  return { id: latest.workflowId, name: latest.workflow, state: latest.state, latest, history: history.slice(0, HISTORY) }
}

/** Runs of deleted or disabled workflows are left out, or their last failure would stay red for ever. */
export function summariseRepo(repo: Repo, runs: Run[], activeWorkflowIds: number[]): RepoSummary {
  const active = new Set(activeWorkflowIds)
  const byWorkflow = Map.groupBy(
    runs.filter((run) => active.has(run.workflowId)),
    (run) => run.workflowId,
  )
  const workflows = [...byWorkflow.values()]
    .map((group) => summariseWorkflow(group, repo.defaultBranch))
    .filter((workflow) => workflow !== null)
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.name.localeCompare(b.name))
  return { ...repo, state: worst(workflows.map((workflow) => workflow.state)), workflows }
}

const lastRun = (repo: RepoSummary) => repo.workflows.map((workflow) => workflow.latest.startedAt).sort().at(-1) ?? ''
const rank = (repo: RepoSummary) => (repo.state ? ORDER.indexOf(repo.state) : ORDER.length)

export function buildDashboard(loaded: { summary: RepoSummary; runs: Run[] }[]): Dashboard {
  return {
    repos: loaded
      .map(({ summary }) => summary)
      .sort((a, b) => rank(a) - rank(b) || lastRun(b).localeCompare(lastRun(a)) || a.fullName.localeCompare(b.fullName)),
    recent: loaded
      .flatMap(({ summary, runs }) => runs.map((run) => ({ ...run, repo: summary.fullName })))
      .sort(newestFirst)
      .slice(0, RECENT),
  }
}
