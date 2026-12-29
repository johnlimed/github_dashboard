import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadDashboard } from '../src/dashboard.ts'
import { createGitHub } from '../src/github.ts'
import { UserError, type GitHub } from '../src/types.ts'
import { repo, run } from './helpers.ts'

const withFetch = (answer: (url: string, init: RequestInit) => Response) =>
  createGitHub(async () => 'secret', (async (url: string, init: RequestInit) => answer(url, init)) as typeof fetch)

test('repos are read page by page, without archived ones', async () => {
  const raw = { full_name: 'sam/reef', html_url: 'https://github.com/sam/reef', default_branch: 'main' }
  const github = withFetch((url) => Response.json(url.endsWith('&page=1') ? Array(100).fill(raw) : [raw, { ...raw, archived: true }]))
  assert.equal((await github.listRepos()).length, 101)
})

test('an unchanged answer is reused', async () => {
  let calls = 0
  const github = withFetch((_url, init) => {
    calls++
    if (new Headers(init.headers).get('if-none-match') === '"a"') return new Response(null, { status: 304 })
    return Response.json({ workflows: [{ id: 7, state: 'active' }, { id: 8, state: 'disabled_manually' }] }, { headers: { etag: '"a"' } })
  })
  assert.deepEqual(await github.listActiveWorkflowIds('sam/reef'), [7])
  assert.deepEqual(await github.listActiveWorkflowIds('sam/reef'), [7])
  assert.equal(calls, 2)
})

test('a link that is not to GitHub is replaced', async () => {
  const github = withFetch(() => Response.json({ workflow_runs: [{ id: 1, html_url: 'javascript:alert(1)' }] }))
  assert.equal((await github.listRuns('sam/reef'))[0]?.url, 'https://github.com/')
})

test('a refused sign-in and a used-up limit are told apart', async () => {
  await assert.rejects(withFetch(() => new Response('', { status: 401 })).listRepos(), { code: 'signed-out' })
  const limited = withFetch(() => new Response('', { status: 403, headers: { 'x-ratelimit-remaining': '0' } }))
  await assert.rejects(limited.listRepos(), /hourly request limit/)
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
