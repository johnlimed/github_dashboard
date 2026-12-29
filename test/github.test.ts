import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadDashboard } from '../src/dashboard.ts'
import { createGitHub, type Answer } from '../src/github.ts'
import { UserError, type GitHub } from '../src/types.ts'
import { repo, run } from './helpers.ts'

const answer = (body: unknown, over: Partial<Answer> = {}): Answer => ({ status: 200, etag: null, limited: false, body: JSON.stringify(body), ...over })

test('repos come from every installation, page by page, without archived ones', async () => {
  const raw = { full_name: 'sam/reef', html_url: 'https://github.com/sam/reef', default_branch: 'main' }
  const github = createGitHub(async (path) => {
    if (path.startsWith('/user/installations?')) return answer({ installations: [{ id: 1 }, { id: 2 }, { id: 3, suspended_at: '2026-01-01' }] })
    if (path.startsWith('/user/installations/1/')) return answer({ repositories: path.endsWith('&page=1') ? Array(100).fill(raw) : [raw] })
    if (path.startsWith('/user/installations/2/')) return answer({ repositories: [raw, { ...raw, archived: true }] })
    throw new Error(`Not expected: ${path}`)
  })
  assert.equal((await github.listRepos()).length, 102)
})

test('the computer’s own login lists every repo', async () => {
  const github = createGitHub(async (path) => {
    assert.match(path, /^\/user\/repos\?/)
    return answer([{ full_name: 'sam/reef' }])
  }, true)
  assert.deepEqual((await github.listRepos()).map((r) => r.fullName), ['sam/reef'])
})

test('an unchanged answer is reused', async () => {
  const etags: (string | null)[] = []
  const github = createGitHub(async (_path, etag) => {
    etags.push(etag)
    if (etag) return answer('', { status: 304 })
    return answer({ workflows: [{ id: 7, state: 'active' }, { id: 8, state: 'disabled_manually' }] }, { etag: '"a"' })
  })
  assert.deepEqual(await github.listActiveWorkflowIds('sam/reef'), [7])
  assert.deepEqual(await github.listActiveWorkflowIds('sam/reef'), [7])
  assert.deepEqual(etags, [null, '"a"'])
})

test('a link that is not to GitHub is replaced', async () => {
  const github = createGitHub(async () => answer({ workflow_runs: [{ id: 1, html_url: 'javascript:alert(1)' }] }))
  assert.equal((await github.listRuns('sam/reef'))[0]?.url, 'https://github.com/')
})

test('a refused sign-in and a used-up limit are told apart', async () => {
  await assert.rejects(createGitHub(async () => answer('', { status: 401 })).listRepos(), { code: 'signed-out' })
  await assert.rejects(createGitHub(async () => answer('', { status: 403, limited: true })).listRepos(), /hourly request limit/)
})

const fake = (listRuns: GitHub['listRuns']): GitHub => ({
  listRepos: async () => [repo(), repo({ fullName: 'sam/locked' })],
  listRuns,
  listActiveWorkflowIds: async () => [1],
})

test('one unreadable repo does not hide the others', async () => {
  const dashboard = await loadDashboard(
    fake(async (name) => {
      if (name === 'sam/locked') throw new UserError('github', 'No access.')
      return [run()]
    }),
  )
  assert.deepEqual(dashboard.repos.map((r) => [r.state, r.error]), [['passing', undefined], [null, 'No access.']])
})

test('being signed out stops the whole load', async () => {
  const signedOut = fake(async () => { throw new UserError('signed-out', 'Signed out.') })
  await assert.rejects(loadDashboard(signedOut), { code: 'signed-out' })
})
