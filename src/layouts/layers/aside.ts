import type { LayoutGraph } from '../../types'
import { slackOf } from './keep'

export interface AsideOptions {
  readonly sideways: boolean
  readonly nodeSpacing: number
  readonly layerSpacing: number
}

type Side = 1 | -1

interface Boxes {
  readonly across: Float64Array
  readonly along: Float64Array
  readonly wide: Float64Array
  readonly tall: Float64Array
  readonly square: boolean
}

interface Line {
  readonly nodes: number[]
  readonly low: number
  readonly high: number
}

interface Obstacles {
  blocks(node: number, slack: number): boolean
  clear(node: number, from: number, side: Side): number
}

interface Run {
  readonly end: number
  readonly last: number
  readonly cost: number
}

const fewestStarts = 16
const mostSteps = 32_768
const rounding = 2.5e-7

export function moveAside(
  graph: LayoutGraph,
  indices: readonly number[],
  xy: Float32Array,
  options: AsideOptions,
): void {
  const fixed: number[] = []
  for (let index = 0; index < graph.capacity; index++) {
    if (graph.alive[index] === 1 && graph.movable[index] !== 1) fixed.push(index)
  }
  if (fixed.length === 0) return
  const { sideways, nodeSpacing, layerSpacing } = options
  const count = indices.length
  const boxes = boxesOf(graph, [...indices, ...fixed], xy, sideways)
  const lines = linesOf(boxes, count, layerSpacing)
  const lows = Float64Array.from(lines, (line) => line.low)
  const reached = new Float64Array(lines.length)
  let most = Number.NEGATIVE_INFINITY
  lines.forEach((line, at) => {
    most = Math.max(most, line.high)
    reached[at] = most
  })
  const forLines = (low: number, high: number, visit: (at: number) => void) => {
    for (let at = seek(lows, high, 0) - 1; at >= 0 && (reached[at] ?? 0) > low; at--) {
      if ((lines[at]?.high ?? 0) > low) visit(at)
    }
  }
  const beside = lines.map((): number[] => [])
  for (let item = count; item < boxes.across.length; item++) {
    const along = boxes.along[item] ?? 0
    const reach = (boxes.tall[item] ?? 0) + nodeSpacing
    forLines(along - reach, along + reach, (at) => beside[at]?.push(item))
  }
  const partGap = Math.min(nodeSpacing, layerSpacing / 2)
  const gapOf = (item: number) => (item < count ? partGap : nodeSpacing)
  lines.forEach((line, at) => {
    const near = beside[at] ?? []
    if (near.length === 0) return
    const slack = slackAt(boxes, line, nodeSpacing)
    const fixedOnly = obstaclesOf(boxes, near, gapOf)
    if (!line.nodes.some((node) => fixedOnly.blocks(node, slack))) return
    forLines(line.low - partGap, line.high + partGap, (other) => {
      if (other !== at) for (const node of lines[other]?.nodes ?? []) near.push(node)
    })
    const places = settle(boxes, obstaclesOf(boxes, near, gapOf), line.nodes, nodeSpacing, slack)
    line.nodes.forEach((node, k) => {
      const place = places[k] ?? 0
      if (place === boxes.across[node]) return
      const slot = (indices[node] ?? 0) * 2 + (sideways ? 1 : 0)
      xy[slot] = place
      boxes.across[node] = xy[slot] ?? 0
    })
  })
}

function boxesOf(
  graph: LayoutGraph,
  indices: readonly number[],
  xy: Float32Array,
  sideways: boolean,
): Boxes {
  const { extents, radius } = graph
  const count = indices.length
  const main = sideways ? 1 : 0
  const across = new Float64Array(count)
  const along = new Float64Array(count)
  const wide = new Float64Array(count)
  const tall = new Float64Array(count)
  for (let at = 0; at < count; at++) {
    const index = indices[at] ?? 0
    const own = radius[index] ?? 0
    across[at] = xy[index * 2 + main] ?? 0
    along[at] = xy[index * 2 + 1 - main] ?? 0
    wide[at] = Math.max(0, extents ? (extents[index * 2 + main] ?? 0) : own)
    tall[at] = Math.max(0, extents ? (extents[index * 2 + 1 - main] ?? 0) : own)
  }
  return { across, along, wide, tall, square: extents !== undefined }
}

function linesOf(boxes: Boxes, count: number, layerSpacing: number): Line[] {
  const { across, along, tall } = boxes
  const by = (values: Float64Array) => (a: number, b: number) =>
    (values[a] ?? 0) - (values[b] ?? 0) || a - b
  const sorted = Array.from({ length: count }, (_, node) => node).sort(by(along))
  const lines: Line[] = []
  for (let from = 0; from < count; ) {
    const start = along[sorted[from] ?? 0] ?? 0
    const limit = start + 2 * slackOf(layerSpacing, start)
    let to = from
    let low = Number.POSITIVE_INFINITY
    let high = Number.NEGATIVE_INFINITY
    do {
      const node = sorted[to] ?? 0
      low = Math.min(low, (along[node] ?? 0) - (tall[node] ?? 0))
      high = Math.max(high, (along[node] ?? 0) + (tall[node] ?? 0))
      to++
    } while (to < count && (along[sorted[to] ?? 0] ?? 0) <= limit)
    lines.push({ nodes: sorted.slice(from, to).sort(by(across)), low, high })
    from = to
  }
  return lines.sort((a, b) => a.low - b.low)
}

function seek(sorted: Float64Array, value: number, hint: number): number {
  let low = hint
  let high = hint
  for (let step = 1; low > 0 && (sorted[low - 1] ?? 0) >= value; step *= 2) {
    high = low - 1
    low = Math.max(0, low - step)
  }
  for (let step = 1; high < sorted.length && (sorted[high] ?? 0) < value; step *= 2) {
    low = high + 1
    high = Math.min(sorted.length, high + step)
  }
  while (low < high) {
    const middle = (low + high) >>> 1
    if ((sorted[middle] ?? 0) < value) low = middle + 1
    else high = middle
  }
  return low
}

function slackAt(boxes: Boxes, line: Line, spacing: number): number {
  let largest = Math.abs(line.low) + Math.abs(line.high) + spacing
  for (const node of [line.nodes[0] ?? 0, line.nodes[line.nodes.length - 1] ?? 0]) {
    largest = Math.max(largest, Math.abs(boxes.across[node] ?? 0) + (boxes.wide[node] ?? 0))
  }
  return largest * rounding
}

function obstaclesOf(
  boxes: Boxes,
  found: readonly number[],
  gapOf: (item: number) => number,
): Obstacles {
  const { across, wide } = boxes
  const items = Int32Array.from(found).sort((a, b) => (across[a] ?? 0) - (across[b] ?? 0) || a - b)
  const count = items.length
  const centers = new Float64Array(count)
  const gaps = new Float64Array(count)
  const far = new Float64Array(count)
  const near = new Float64Array(count)
  let limit = Number.NEGATIVE_INFINITY
  for (let at = 0; at < count; at++) {
    const item = items[at] ?? 0
    centers[at] = across[item] ?? 0
    gaps[at] = gapOf(item)
    limit = Math.max(limit, (centers[at] ?? 0) + (wide[item] ?? 0) + (gaps[at] ?? 0))
    far[at] = limit
  }
  limit = Number.POSITIVE_INFINITY
  for (let at = count - 1; at >= 0; at--) {
    limit = Math.min(limit, (centers[at] ?? 0) - (wide[items[at] ?? 0] ?? 0) - (gaps[at] ?? 0))
    near[at] = limit
  }
  let cursor = 0
  const blockerOf = (node: number, place: number, slack: number): number => {
    const own = wide[node] ?? 0
    cursor = seek(centers, place, cursor)
    for (let at = cursor - 1; at >= 0 && (far[at] ?? 0) + own > place; at--) {
      const reach = reachOf(boxes, node, items[at] ?? 0, (gaps[at] ?? 0) - slack)
      if ((centers[at] ?? 0) + reach > place) return at
    }
    for (let at = cursor; at < count && (near[at] ?? 0) - own < place; at++) {
      const reach = reachOf(boxes, node, items[at] ?? 0, (gaps[at] ?? 0) - slack)
      if ((centers[at] ?? 0) - reach < place) return at
    }
    return -1
  }
  return {
    blocks: (node, slack) => blockerOf(node, across[node] ?? 0, slack) >= 0,
    clear(node, from, side) {
      let place = from
      for (;;) {
        const at = blockerOf(node, place, 0)
        if (at < 0) return place
        place = (centers[at] ?? 0) + side * reachOf(boxes, node, items[at] ?? 0, gaps[at] ?? 0)
      }
    },
  }
}

function reachOf(boxes: Boxes, a: number, b: number, gap: number): number {
  const { along, wide, tall, square } = boxes
  const off = Math.abs((along[a] ?? 0) - (along[b] ?? 0))
  const sum = (wide[a] ?? 0) + (wide[b] ?? 0)
  if (!square) return off >= sum + gap ? 0 : Math.sqrt((sum + gap) ** 2 - off ** 2)
  const past = off - (tall[a] ?? 0) - (tall[b] ?? 0)
  if (past >= gap) return 0
  return Math.max(0, sum + (past <= 0 ? gap : Math.sqrt(gap ** 2 - past ** 2)))
}

function settle(
  boxes: Boxes,
  obstacles: Obstacles,
  nodes: readonly number[],
  nodeSpacing: number,
  slack: number,
): Float64Array {
  const count = nodes.length
  const wanted = Float64Array.from(nodes, (node) => boxes.across[node] ?? 0)
  const blocked = Uint8Array.from(nodes, (node) => (obstacles.blocks(node, slack) ? 1 : 0))
  const apart = new Float64Array(count)
  for (let at = 1; at < count; at++) {
    const sizes = (boxes.wide[nodes[at - 1] ?? 0] ?? 0) + (boxes.wide[nodes[at] ?? 0] ?? 0)
    const gap = (wanted[at] ?? 0) - (wanted[at - 1] ?? 0) - sizes
    apart[at] = sizes + Math.min(nodeSpacing, Math.max(0, gap))
  }
  const run = (from: number, side: Side, stops: Uint8Array | null, into?: Float64Array): Run => {
    let last = wanted[from] ?? 0
    let cost = 0
    let at = from
    for (; at >= 0 && at < count; at += side) {
      const own = wanted[at] ?? 0
      let place = own
      if (at !== from) {
        const pushed = last + side * (apart[side === 1 ? at : at + 1] ?? 0)
        if (side * (pushed - own) > slack) place = pushed
      }
      if (place !== own || blocked[at] === 1) {
        place = obstacles.clear(nodes[at] ?? 0, place, side)
      } else if (stops?.[at] === 1) break
      cost += Math.abs(place - own)
      last = place
      if (into) into[at] = place
    }
    return { end: at - side, last, cost }
  }
  const { heads, tails } = startsOf(count, blocked, apart, slack, run)
  const best = new Float64Array(count + 1).fill(Number.POSITIVE_INFINITY)
  const from = new Int32Array(count + 1)
  const sides = new Int8Array(count + 1)
  const edge = new Float64Array(count + 1).fill(Number.NEGATIVE_INFINITY)
  best[0] = 0
  const offer = (to: number, cost: number, start: number, side: Side | 0, last: number) => {
    if (cost >= (best[to] ?? 0)) return
    best[to] = cost
    from[to] = start
    sides[to] = side
    edge[to] = last
  }
  for (let at = 0; at < count; at++) {
    const spent = best[at] ?? 0
    if (blocked[at] === 0) {
      offer(at + 1, spent, at, 0, wanted[at] ?? 0)
      continue
    }
    if (heads[at] === 1 && spent < Number.POSITIVE_INFINITY) {
      const { end, last, cost } = run(at, 1, heads)
      offer(end + 1, spent + cost, at, 1, last)
    }
    if (tails[at] === 1) {
      const { end, last, cost } = run(at, -1, tails)
      if ((edge[end] ?? 0) + (apart[end] ?? 0) <= last + slack) {
        offer(at + 1, (best[end] ?? 0) + cost, end, -1, wanted[at] ?? 0)
      }
    }
  }
  const places = wanted.slice()
  for (let to = count; to > 0; to = from[to] ?? 0) {
    if (sides[to] === 1) run(from[to] ?? 0, 1, heads, places)
    else if (sides[to] === -1) run(to - 1, -1, tails, places)
  }
  return places
}

function startsOf(
  count: number,
  blocked: Uint8Array,
  apart: Float64Array,
  slack: number,
  run: (from: number, side: Side, stops: null, into: Float64Array) => Run,
): { heads: Uint8Array; tails: Uint8Array } {
  const right = new Float64Array(count)
  const left = new Float64Array(count)
  run(0, 1, null, right)
  run(count - 1, -1, null, left)
  const heads = new Uint8Array(count).fill(1)
  const tails = new Uint8Array(count).fill(1)
  for (let from = 0; from < count; ) {
    let to = from
    const held: number[] = []
    do {
      if (blocked[to] === 1) held.push(to)
      to++
    } while (to < count && (right[to - 1] ?? 0) + (apart[to] ?? 0) > (left[to] ?? 0) + slack)
    const step = Math.ceil(held.length / Math.max(fewestStarts, mostSteps / (to - from)))
    if (step > 1) {
      held.forEach((at, k) => {
        if (k % step === 0) return
        heads.fill(0, (held[k - 1] ?? 0) + 1, at + 1)
        tails.fill(0, held[k - 1] ?? 0, at)
      })
    }
    from = to
  }
  return { heads, tails }
}
