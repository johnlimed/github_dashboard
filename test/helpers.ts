import type { Repo, Run } from '../src/types.ts'

export const repo = (over: Partial<Repo> = {}): Repo => ({
  fullName: 'sam/reef',
  url: 'https://github.com/sam/reef',
  private: false,
  defaultBranch: 'main',
  ...over,
})

export const run = (over: Partial<Run> = {}): Run => ({
  id: 1,
  workflowId: 1,
  workflow: 'Check',
  title: 'Add coral',
  branch: 'main',
  state: 'passing',
  detail: 'success',
  url: 'https://github.com/sam/reef/actions/runs/1',
  startedAt: '2026-01-01T10:00:00Z',
  updatedAt: '2026-01-01T10:01:00Z',
  ...over,
})
