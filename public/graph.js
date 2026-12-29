/**
 * @typedef {{ repo: string, branch: string }} GraphRun
 * @typedef {{ repo: string, slot: number, from: number, to: number, joins: number | null }} Lane
 */

/**
 * Lays runs (newest first, one per row) out as lines. Each repo's default branch is one line. Runs on another branch
 * are a line beside it that joins it at the next older default branch run, so a branch does not hold a column for long.
 * A slot is a column. It is used again once the line in it has ended.
 * @param {GraphRun[]} runs
 * @param {Map<string, string>} defaultBranches by repo
 * @returns {{ lanes: Lane[], laneOfRow: number[], slots: number }}
 */
export function layoutGraph(runs, defaultBranches) {
  /** @type {Lane[]} */
  const lanes = []
  /** Lines that can still go on, as places in lanes: repo, then branch. @type {Map<string, Map<string, number>>} */
  const open = new Map()
  const laneOfRow = runs.map(({ repo, branch }, row) => {
    const branches = open.get(repo) ?? new Map()
    open.set(repo, branches)
    const index = branches.get(branch) ?? lanes.length
    if (index === lanes.length) lanes.push({ repo, slot: 0, from: row, to: row, joins: null })
    branches.set(branch, index)
    if (branch === defaultBranches.get(repo)) {
      for (const [other, place] of branches) {
        if (other === branch) continue
        Object.assign(lanes[place] ?? {}, { to: row, joins: index })
        branches.delete(other)
      }
    }
    const lane = lanes[index]
    if (lane) lane.to = row
    return index
  })

  /** The last row each slot is taken until. @type {number[]} */
  const taken = []
  // Lanes are already in the order they start.
  for (const lane of lanes) {
    const free = taken.findIndex((until) => until < lane.from)
    lane.slot = free === -1 ? taken.length : free
    taken[lane.slot] = lane.to
  }
  return { lanes, laneOfRow, slots: taken.length }
}

/**
 * The SVG path of a line, from its newest run down to its oldest, or into the line it joins.
 * @param {Lane} lane @param {Lane[]} lanes @param {number} column @param {number} rowHeight
 */
export function lanePath(lane, lanes, column, rowHeight) {
  /** @param {number} slot */
  const x = (slot) => (slot + 0.5) * column
  /** @param {number} row */
  const y = (row) => (row + 0.5) * rowHeight
  const start = `M${x(lane.slot)} ${y(lane.from)}`
  const target = lane.joins === null ? undefined : lanes[lane.joins]
  if (!target) return `${start}V${y(lane.to)}`
  const bend = y(lane.to - 1)
  const middle = y(lane.to - 0.5)
  return `${start}V${bend}C${x(lane.slot)} ${middle} ${x(target.slot)} ${middle} ${x(target.slot)} ${y(lane.to)}`
}
