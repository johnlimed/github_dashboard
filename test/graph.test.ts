import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lanePath, layoutGraph } from '../public/graph.js'

const mains = new Map([['reef', 'main'], ['tide', 'main']])
const on = (repo: string, branch = 'main') => ({ repo, branch })

test('each repo has its own line, from its newest run to its oldest', () => {
  const { lanes, laneOfRow, slots } = layoutGraph([on('reef'), on('tide'), on('reef'), on('tide')], mains)
  assert.deepEqual(laneOfRow, [0, 1, 0, 1])
  assert.deepEqual(lanes.map((lane) => [lane.slot, lane.from, lane.to]), [[0, 0, 2], [1, 1, 3]])
  assert.equal(slots, 2)
})

test('a branch joins its repo’s default branch at the next older run', () => {
  const { lanes } = layoutGraph([on('reef'), on('reef', 'try'), on('tide'), on('reef')], mains)
  assert.deepEqual(lanes[1], { repo: 'reef', slot: 1, from: 1, to: 3, joins: 0 })
  assert.equal(lanePath(lanes[1]!, lanes, 20, 40), 'M30 60V100C30 120 10 120 10 140')
})

test('a branch with no older default run just ends', () => {
  const { lanes } = layoutGraph([on('reef'), on('reef', 'try')], mains)
  assert.equal(lanes[1]?.joins, null)
  assert.equal(lanePath(lanes[1]!, lanes, 20, 40), 'M10 60V60')
})

test('a column is used again once its line has ended', () => {
  const { lanes, slots } = layoutGraph([on('reef'), on('tide')], mains)
  assert.deepEqual(lanes.map((lane) => lane.slot), [0, 0])
  assert.equal(slots, 1)
})

test('older runs of a branch start a new line once it has joined', () => {
  const { lanes, laneOfRow, slots } = layoutGraph([on('reef', 'try'), on('reef'), on('reef', 'try'), on('reef')], mains)
  assert.deepEqual(laneOfRow, [0, 1, 2, 1])
  assert.deepEqual(lanes.map((lane) => [lane.slot, lane.to, lane.joins]), [[0, 1, 1], [1, 3, null], [0, 3, 1]])
  assert.equal(slots, 2)
})
