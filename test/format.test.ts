import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ago, duration } from '../public/format.js'

const now = Date.parse('2026-01-10T12:00:00Z')

test('ago', () => {
  assert.equal(ago('2026-01-10T11:59:40Z', now), 'just now')
  assert.equal(ago('2026-01-10T11:15:00Z', now), '45 min ago')
  assert.equal(ago('2026-01-10T07:00:00Z', now), '5 h ago')
  assert.equal(ago('2026-01-09T11:00:00Z', now), 'yesterday')
  assert.equal(ago('nonsense', now), '')
})

test('duration', () => {
  assert.equal(duration('2026-01-10T12:00:00Z', '2026-01-10T12:00:42Z'), '42s')
  assert.equal(duration('2026-01-10T12:00:00Z', '2026-01-10T12:03:05Z'), '3m 5s')
  assert.equal(duration('2026-01-10T12:00:00Z', '2026-01-10T13:20:00Z'), '1h 20m')
})
