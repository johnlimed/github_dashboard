import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildDashboard, runState, summariseRepo } from '../src/summary.ts'
import { repo, run } from './helpers.ts'

const at = (hour: number) => `2026-01-01T${String(hour).padStart(2, '0')}:00:00Z`

test('GitHub’s results become four states', () => {
  assert.equal(runState('queued', null), 'running')
  assert.equal(runState('completed', 'success'), 'passing')
  assert.equal(runState('completed', 'timed_out'), 'failing')
  assert.equal(runState('completed', 'cancelled'), 'stopped')
})

test('the newest run decides, and one failing workflow makes the repo failing', () => {
  const fixed = [run({ state: 'failing', startedAt: at(1) }), run({ startedAt: at(2) })]
  assert.equal(summariseRepo(repo(), fixed, [1]).state, 'passing')
  const broken = [...fixed, run({ workflowId: 2, workflow: 'Deploy', state: 'failing' })]
  const summary = summariseRepo(repo(), broken, [1, 2])
  assert.equal(summary.state, 'failing')
  assert.equal(summary.workflows[0]?.name, 'Deploy')
})

test('a failing feature branch does not make the repo failing', () => {
  const runs = [run({ startedAt: at(1) }), run({ branch: 'try', state: 'failing', startedAt: at(2) })]
  assert.equal(summariseRepo(repo(), runs, [1]).state, 'passing')
})

test('a workflow that never ran on the default branch still shows', () => {
  assert.equal(summariseRepo(repo(), [run({ branch: 'try', state: 'failing' })], [1]).state, 'failing')
})

test('a cancelled run does not hide the failure before it', () => {
  const runs = [run({ state: 'failing', startedAt: at(1) }), run({ state: 'stopped', startedAt: at(2) })]
  assert.equal(summariseRepo(repo(), runs, [1]).state, 'failing')
})

test('deleted and disabled workflows are left out', () => {
  assert.equal(summariseRepo(repo(), [run({ state: 'failing' })], []).state, null)
})

test('failing repos come first, repos without runs last, and recent runs mix repos', () => {
  const loaded = (name: string, runs: ReturnType<typeof run>[]) => ({ summary: summariseRepo(repo({ fullName: name }), runs, [1]), runs })
  const dashboard = buildDashboard([
    loaded('empty', []),
    loaded('good', [run({ startedAt: at(3) })]),
    loaded('bad', [run({ state: 'failing', startedAt: at(1) })]),
  ])
  assert.deepEqual(dashboard.repos.map((r) => r.fullName), ['bad', 'good', 'empty'])
  assert.deepEqual(dashboard.recent.map((r) => r.repo), ['good', 'bad'])
})
