import type { LayoutGraph } from '../../types'
import type { Extents } from './nesting'
import { crossings, orderLayers, patience, sweepCount } from './order'
import { type Rows, rowsOf, type Spans, shelve, spansOf } from './pack'
import { relaxNodes } from './relax'
import { type Layered, sortAdjacency } from './structure'

export interface Kept {
  readonly across: Float64Array
  readonly along: Float64Array
  readonly known: Uint8Array
  readonly seeds: Seeds | null
}

export interface Seeds {
  readonly across: Float64Array
  readonly along: Float64Array
}

export const fresh = 0
export const grown = 1
export const still = 2
export const opened = 3

export function keptOf(
  graph: LayoutGraph,
  indices: readonly number[],
  direction: 'down' | 'up' | 'right' | 'left',
): Kept | null {
  const places = graph.placed
  if (!places) return null
  const sideways = direction === 'right' || direction === 'left'
  const flip = direction === 'up' || direction === 'left' ? -1 : 1
  const across = new Float64Array(indices.length).fill(Number.NaN)
  const along = new Float64Array(indices.length).fill(Number.NaN)
  const known = new Uint8Array(indices.length)
  let count = 0
  indices.forEach((index, at) => {
    const x = places[index * 2] ?? Number.NaN
    const y = places[index * 2 + 1] ?? Number.NaN
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    across[at] = sideways ? y : x
    along[at] = (sideways ? x : y) * flip
    known[at] = 1
    count++
  })
  if (count === 0) return null
  return { across, along, known, seeds: seedsOf(graph, indices, known, sideways, flip) }
}

function seedsOf(
  graph: LayoutGraph,
  indices: readonly number[],
  known: Uint8Array,
  sideways: boolean,
  flip: number,
): Seeds | null {
  const { placed, groups } = graph
  if (!placed || !groups || groups.order.length === 0) return null
  const held = new Uint8Array(graph.capacity)
  indices.forEach((index, at) => {
    if (known[at] !== 1) return
    for (let group = groups.parent[index] ?? -1; group >= 0 && held[group] === 0; ) {
      held[group] = 1
      group = groups.parent[group] ?? -1
    }
  })
  const across = new Float64Array(indices.length).fill(Number.NaN)
  const along = new Float64Array(indices.length).fill(Number.NaN)
  let found = false
  indices.forEach((index, at) => {
    if (known[at] === 1) return
    for (let group = groups.parent[index] ?? -1; group >= 0; group = groups.parent[group] ?? -1) {
      if (held[group] === 1) return
      const x = placed[group * 2] ?? Number.NaN
      const y = placed[group * 2 + 1] ?? Number.NaN
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue
      across[at] = sideways ? y : x
      along[at] = (sideways ? x : y) * flip
      found = true
    }
  })
  return found ? { across, along } : null
}

export function slackOf(layerSpacing: number, value: number): number {
  return layerSpacing * 0.01 + Math.abs(value) * 1e-6
}

function medianOf(values: number[]): number {
  values.sort((a, b) => a - b)
  return values[values.length >> 1] ?? 0
}

export function offsetsOf(
  layered: Layered,
  kept: Kept,
  rows: Rows,
): { offsets: Float64Array; state: Uint8Array } {
  const { real, slots, order, componentSlots } = layered
  const offsets = new Float64Array(componentSlots.length - 1).fill(Number.NaN)
  const state = new Uint8Array(offsets.length)
  for (let c = 0; c < offsets.length; c++) {
    const shifts: number[] = []
    const seeded: number[] = []
    const first = rows.along[componentSlots[c] ?? 0] ?? 0
    const last = rows.along[(componentSlots[c + 1] ?? 0) - 1] ?? 0
    for (let slot = componentSlots[c] ?? 0; slot < (componentSlots[c + 1] ?? 0); slot++) {
      for (let at = slots[slot] ?? 0; at < (slots[slot + 1] ?? 0); at++) {
        const node = order[at] ?? 0
        if (node >= real) continue
        const seed = kept.seeds?.along[node] ?? Number.NaN
        if (kept.known[node] === 1) {
          shifts.push((kept.along[node] ?? 0) - (rows.along[slot] ?? 0))
        } else if (!Number.isNaN(seed)) {
          seeded.push(seed - (first + last) / 2)
        }
      }
    }
    if (shifts.length === 0 && seeded.length === 0) continue
    offsets[c] = medianOf(shifts.length > 0 ? shifts : seeded)
    state[c] = shifts.length > 0 ? grown : opened
  }
  return { offsets, state }
}

function fits(
  layered: Layered,
  kept: Kept,
  rows: Rows,
  c: number,
  offset: number,
  nodeSpacing: number,
  layerSpacing: number,
): boolean {
  const { real, slots, order, half, componentSlots } = layered
  const slack = (value: number) => slackOf(layerSpacing, value)
  for (let slot = componentSlots[c] ?? 0; slot < (componentSlots[c + 1] ?? 0); slot++) {
    const line = (rows.along[slot] ?? 0) + offset
    const row: number[] = []
    for (let at = slots[slot] ?? 0; at < (slots[slot + 1] ?? 0); at++) {
      const node = order[at] ?? 0
      if (node >= real) continue
      if (kept.known[node] !== 1) return false
      if (Math.abs((kept.along[node] ?? 0) - line) > slack(line)) return false
      row.push(node)
    }
    row.sort((a, b) => (kept.across[a] ?? 0) - (kept.across[b] ?? 0))
    for (let at = 1; at < row.length; at++) {
      const a = row[at - 1] ?? 0
      const b = row[at] ?? 0
      const from = kept.across[a] ?? 0
      const to = kept.across[b] ?? 0
      if (to - from < (half[a] ?? 0) + (half[b] ?? 0) + nodeSpacing - slack(to)) return false
    }
  }
  return true
}

export function seedKeys(layered: Layered, kept: Kept, state: Uint8Array): Float64Array {
  const { real, count, up, down, upper, lower, slots, order, slotOf, componentSlots } = layered
  const keys = new Float64Array(count).fill(Number.NaN)
  for (let node = 0; node < real; node++) {
    keys[node] =
      (kept.known[node] === 1 ? kept.across[node] : kept.seeds?.across[node]) ?? Number.NaN
  }
  const follow = (segment: number, downward: boolean): number => {
    let at = segment
    for (;;) {
      const node = (downward ? lower[at] : upper[at]) ?? 0
      if (node < real) return node
      const lists = downward ? down : up
      at = lists.items[lists.start[node] ?? 0] ?? 0
    }
  }
  const around = (node: number, visit: (other: number) => void): void => {
    for (let k = up.start[node] ?? 0; k < (up.start[node + 1] ?? 0); k++) {
      visit(follow(up.items[k] ?? 0, false))
    }
    for (let k = down.start[node] ?? 0; k < (down.start[node + 1] ?? 0); k++) {
      visit(follow(down.items[k] ?? 0, true))
    }
  }
  const unknown = (node: number) => Number.isNaN(keys[node] ?? 0)
  let wave: number[] = []
  const queued = new Uint8Array(real)
  const queue = (node: number, into: number[]) => {
    if (queued[node] === 1 || !unknown(node)) return
    queued[node] = 1
    into.push(node)
  }
  for (let node = 0; node < real; node++) {
    if (unknown(node)) continue
    around(node, (other) => queue(other, wave))
  }
  while (wave.length > 0) {
    const found = wave.map((node) => {
      let sum = 0
      let total = 0
      around(node, (other) => {
        if (unknown(other)) return
        sum += keys[other] ?? 0
        total++
      })
      return sum / total
    })
    wave.forEach((node, at) => {
      keys[node] = found[at] ?? 0
    })
    const next: number[] = []
    for (const node of wave) around(node, (other) => queue(other, next))
    wave = next
  }
  for (let c = 0; c + 1 < componentSlots.length; c++) {
    if (state[c] !== grown) continue
    const from = slots[componentSlots[c] ?? 0] ?? 0
    const to = slots[componentSlots[c + 1] ?? 0] ?? 0
    let end = Number.NEGATIVE_INFINITY
    for (let at = from; at < to; at++) {
      const node = order[at] ?? 0
      if (node < real && !unknown(node)) end = Math.max(end, keys[node] ?? 0)
    }
    for (let at = from; at < to; at++) {
      const node = order[at] ?? 0
      if (node < real && unknown(node)) keys[node] = end + 1
    }
  }
  for (let segment = 0; segment < upper.length; segment++) {
    const source = upper[segment] ?? 0
    let node = lower[segment] ?? 0
    if (source >= real || node < real) continue
    const target = follow(segment, true)
    const a = keys[source] ?? 0
    const b = keys[target] ?? 0
    const first = slotOf[source] ?? 0
    const length = (slotOf[target] ?? 0) - first
    while (node >= real) {
      keys[node] = a + ((b - a) * ((slotOf[node] ?? 0) - first)) / length
      node = lower[down.items[down.start[node] ?? 0] ?? 0] ?? 0
    }
  }
  return keys
}

function sortByKeys(layered: Layered, keys: Float64Array, state: Uint8Array): void {
  const { slots, order, position, componentSlots } = layered
  for (let c = 0; c + 1 < componentSlots.length; c++) {
    if (state[c] !== grown) continue
    for (let slot = componentSlots[c] ?? 0; slot < (componentSlots[c + 1] ?? 0); slot++) {
      const from = slots[slot] ?? 0
      const row = order.slice(from, slots[slot + 1] ?? 0)
      row.sort((a, b) => (keys[a] ?? 0) - (keys[b] ?? 0) || a - b)
      order.set(row, from)
      row.forEach((node, at) => {
        position[node] = at
      })
    }
  }
}

interface Pool {
  readonly value: Float64Array
  readonly mass: Float64Array
}

function mergeSlot(
  layered: Layered,
  slot: number,
  downward: boolean,
  known: Uint8Array,
  values: Float64Array,
  pool: Pool,
): void {
  const { real, order, position, slots, segWeight } = layered
  const lists = downward ? layered.up : layered.down
  const ends = downward ? layered.upper : layered.lower
  const from = slots[slot] ?? 0
  const row = order.slice(from, slots[slot + 1] ?? 0)
  const held = (node: number) => node < real && known[node] === 1
  const means = new Float64Array(row.length).fill(Number.NaN)
  row.forEach((node, at) => {
    let sum = 0
    let total = 0
    for (let k = lists.start[node] ?? 0; k < (lists.start[node + 1] ?? 0); k++) {
      const segment = lists.items[k] ?? 0
      const weight = Math.max(segWeight[segment] ?? 1, 1e-9)
      sum += weight * (position[ends[segment] ?? 0] ?? 0)
      total += weight
    }
    if (total > 0) means[at] = sum / total
  })
  let blocks = 0
  const members: number[] = []
  row.forEach((node, at) => {
    if (!held(node) || Number.isNaN(means[at] ?? 0)) return
    members.push(at)
    let value = means[at] ?? 0
    let mass = 1
    while (blocks > 0 && (pool.value[blocks - 1] ?? 0) >= value) {
      const before = pool.mass[blocks - 1] ?? 0
      value = ((pool.value[blocks - 1] ?? 0) * before + value * mass) / (before + mass)
      mass += before
      blocks--
    }
    pool.value[blocks] = value
    pool.mass[blocks] = mass
    blocks++
  })
  let member = 0
  for (let block = 0; block < blocks; block++) {
    for (let k = 0; k < (pool.mass[block] ?? 0); k++) {
      means[members[member++] ?? 0] = pool.value[block] ?? 0
    }
  }
  let last = means[members[0] ?? 0] ?? 0
  if (Number.isNaN(last)) last = 0
  row.forEach((node, at) => {
    if (!held(node)) return
    if (Number.isNaN(means[at] ?? 0)) means[at] = last
    last = means[at] ?? 0
  })
  last = Number.NEGATIVE_INFINITY
  row.forEach((node, at) => {
    if (Number.isNaN(means[at] ?? 0)) means[at] = last
    last = means[at] ?? 0
    values[node] = last
  })
  row.sort((a, b) => {
    const x = values[a] ?? 0
    const y = values[b] ?? 0
    return x < y ? -1 : x > y ? 1 : (position[a] ?? 0) - (position[b] ?? 0)
  })
  order.set(row, from)
  row.forEach((node, at) => {
    position[node] = at
  })
}

function orderAround(layered: Layered, kept: Kept, state: Uint8Array): void {
  const { slots, order, position, componentSlots, count } = layered
  let widest = 0
  for (let slot = 0; slot + 1 < slots.length; slot++) {
    widest = Math.max(widest, (slots[slot + 1] ?? 0) - (slots[slot] ?? 0))
  }
  const tree = new Int32Array(widest + 1)
  const values = new Float64Array(count)
  const pool: Pool = {
    value: new Float64Array(widest),
    mass: new Float64Array(widest),
  }
  const sweeps = sweepCount(layered)
  for (let c = 0; c + 1 < componentSlots.length; c++) {
    if (state[c] !== grown) continue
    const first = componentSlots[c] ?? 0
    const last = componentSlots[c + 1] ?? 0
    let fewest = crossings(layered, first, last, tree)
    const from = slots[first] ?? 0
    const to = slots[last] ?? 0
    let best = order.slice(from, to)
    let stale = 0
    for (let sweep = 0; sweep < sweeps && stale < patience && fewest > 0; sweep++) {
      const downward = sweep % 2 === 0
      for (let step = 1; step < last - first; step++) {
        const slot = downward ? first + step : last - 1 - step
        mergeSlot(layered, slot, downward, kept.known, values, pool)
      }
      const found = crossings(layered, first, last, tree)
      if (found < fewest) {
        fewest = found
        best = order.slice(from, to)
        stale = 0
      } else {
        stale++
      }
    }
    order.set(best, from)
    for (let slot = first; slot < last; slot++) {
      for (let at = slots[slot] ?? 0; at < (slots[slot + 1] ?? 0); at++) {
        position[order[at] ?? 0] = at - (slots[slot] ?? 0)
      }
    }
  }
}

function pushApart(
  state: Uint8Array,
  spans: Spans,
  rows: Rows,
  offsets: Float64Array,
  gap: number,
): Float64Array {
  const pushed = new Float64Array(state.length)
  const { left, width } = spans
  const start = (c: number) => (left[c] ?? 0) + (pushed[c] ?? 0)
  const end = (c: number) => start(c) + (width[c] ?? 0)
  const top = (c: number) => (offsets[c] ?? 0) - (rows.head[c] ?? 0)
  const bottom = (c: number) => top(c) + (rows.height[c] ?? 0)
  const moved = (c: number) => state[c] !== still || (pushed[c] ?? 0) !== 0
  const sorted = Array.from(state.keys())
    .filter((c) => state[c] !== fresh)
    .sort((a, b) => (left[a] ?? 0) - (left[b] ?? 0) || a - b)
  let active: number[] = []
  for (const c of sorted) {
    active = active.filter((other) => end(other) + gap > (left[c] ?? 0))
    const beside = active.filter(
      (other) => top(c) < bottom(other) + gap && top(other) < bottom(c) + gap,
    )
    for (let again = true; again; ) {
      again = false
      for (const other of beside) {
        if (!moved(c) && !moved(other)) continue
        if (start(c) >= end(other) + gap || start(other) >= end(c) + gap) continue
        const shift = end(other) + gap - (left[c] ?? 0)
        if (shift <= (pushed[c] ?? 0)) continue
        pushed[c] = shift
        again = true
      }
    }
    active.push(c)
  }
  return pushed
}

export function placeParts(
  layered: Layered,
  kept: Kept,
  state: Uint8Array,
  rows: Rows,
  offsets: Float64Array,
  across: Float64Array,
  layerSpacing: number,
  side: Uint8Array | null = null,
  extents: Extents | null = null,
): Float64Array {
  const { real, slots, order, componentSlots } = layered
  const spans = spansOf(layered, across, side, extents)
  const pushed = pushApart(state, spans, rows, offsets, layerSpacing / 2)
  const added = Array.from(state.keys()).filter((c) => state[c] === fresh)
  let left = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  let head = 0
  for (const c of added) head = Math.max(head, (rows.head[c] ?? 0) - (rows.lead[c] ?? 0))
  for (let c = 0; c < state.length; c++) {
    if (state[c] === fresh) continue
    const start = (spans.left[c] ?? 0) + (pushed[c] ?? 0)
    left = Math.min(left, start)
    right = Math.max(right, start + (spans.width[c] ?? 0))
    bottom = Math.max(bottom, (offsets[c] ?? 0) + (rows.height[c] ?? 0) - (rows.head[c] ?? 0))
  }
  const shelves = shelve(added, spans, rows, layerSpacing, right - left)
  const placed = new Float64Array(real * 2)
  for (let c = 0; c < state.length; c++) {
    const isFresh = state[c] === fresh
    const dx = isFresh ? left + (shelves.across[c] ?? 0) : (pushed[c] ?? 0)
    const dy = isFresh ? bottom + layerSpacing + head + (shelves.along[c] ?? 0) : (offsets[c] ?? 0)
    for (let slot = componentSlots[c] ?? 0; slot < (componentSlots[c + 1] ?? 0); slot++) {
      for (let at = slots[slot] ?? 0; at < (slots[slot + 1] ?? 0); at++) {
        const node = order[at] ?? 0
        if (node >= real) continue
        placed[node * 2] = (across[node] ?? 0) + dx
        placed[node * 2 + 1] =
          state[c] === still ? (kept.along[node] ?? 0) : (rows.along[slot] ?? 0) + dy
      }
    }
  }
  return placed
}

export function placeKept(
  layered: Layered,
  kept: Kept,
  nodeSpacing: number,
  layerSpacing: number,
  depth: Float64Array,
): Float64Array {
  const rows = rowsOf(layered, layerSpacing, depth)
  const { offsets, state } = offsetsOf(layered, kept, rows)
  for (let c = 0; c < state.length; c++) {
    if (state[c] !== grown) continue
    if (fits(layered, kept, rows, c, offsets[c] ?? 0, nodeSpacing, layerSpacing)) state[c] = still
  }
  orderLayers(
    layered,
    state.map((value) => (value === fresh ? 0 : 1)),
  )
  const keys = seedKeys(layered, kept, state)
  sortByKeys(layered, keys, state)
  orderAround(layered, kept, state)
  sortAdjacency(layered)
  const across = relaxNodes(layered, nodeSpacing, {
    start: keys,
    held: kept.known,
    still: state.map((value) => (value === still ? 1 : 0)),
  })
  return placeParts(layered, kept, state, rows, offsets, across, layerSpacing)
}
