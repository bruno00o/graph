import {
  fresh,
  grown,
  type Kept,
  offsetsOf,
  opened,
  placeParts,
  seedKeys,
  slackOf,
  still,
} from './keep'
import { orderNested } from './nested-order'
import { extentsOf, member, type Nesting, opening, separations } from './nesting'
import { crossings, patience, sweepCount } from './order'
import { rowsOf } from './pack'
import { placeNodes } from './place'
import { Spacing } from './spacing'
import { type Layered, sortAdjacency } from './structure'

const maxSweeps = 12
const rounds = 24
const tightenings = 6
const biases = [0, 1, 0.5]
const realWeight = 1
const mixedWeight = 2
const virtualWeight = 8
const anchorWeight = 10

function groupKeys(layered: Layered, nest: Nesting, kept: Kept, keys: Float64Array): Float64Array {
  const { count, parent } = nest.clusters
  const low = new Float64Array(count).fill(Number.POSITIVE_INFINITY)
  const high = new Float64Array(count).fill(Number.NEGATIVE_INFINITY)
  const sum = new Float64Array(count)
  const size = new Int32Array(count)
  for (let node = 0; node < layered.real; node++) {
    const key = keys[node] ?? 0
    for (let c = nest.owner[node] ?? -1; c >= 0; c = parent[c] ?? -1) {
      if (kept.known[node] === 1) {
        low[c] = Math.min(low[c] ?? 0, key)
        high[c] = Math.max(high[c] ?? 0, key)
      }
      sum[c] = (sum[c] ?? 0) + key
      size[c] = (size[c] ?? 0) + 1
    }
  }
  return sum.map((total, c) => {
    const from = low[c] ?? 0
    const to = high[c] ?? 0
    return from <= to ? (from + to) / 2 : total / Math.max(1, size[c] ?? 0)
  })
}

function sortNested(
  layered: Layered,
  nest: Nesting,
  keys: Float64Array,
  groups: Float64Array,
  state: Uint8Array,
): void {
  const { slots, order, position, componentSlots } = layered
  const { owner, side, clusters } = nest
  const { parent, depth } = clusters
  const depthOf = (c: number) => (c < 0 ? -1 : (depth[c] ?? 0))
  const compare = (a: number, b: number): number => {
    let inA = owner[a] ?? -1
    let inB = owner[b] ?? -1
    let unitA = -1
    let unitB = -1
    while (inA !== inB) {
      const deepA = depthOf(inA)
      const deepB = depthOf(inB)
      if (deepA >= deepB) {
        unitA = inA
        inA = parent[inA] ?? -1
      }
      if (deepB >= deepA) {
        unitB = inB
        inB = parent[inB] ?? -1
      }
    }
    if (unitA < 0 && side[a] !== member) return side[a] === opening ? -1 : 1
    if (unitB < 0 && side[b] !== member) return side[b] === opening ? 1 : -1
    const keyA = (unitA < 0 ? keys[a] : groups[unitA]) ?? 0
    const keyB = (unitB < 0 ? keys[b] : groups[unitB]) ?? 0
    if (keyA !== keyB) return keyA - keyB
    if (unitA < 0 !== unitB < 0) return unitA < 0 ? -1 : 1
    return unitA < 0 ? a - b : unitA - unitB
  }
  for (let c = 0; c < state.length; c++) {
    if (state[c] !== grown) continue
    for (let slot = componentSlots[c] ?? 0; slot < (componentSlots[c + 1] ?? 0); slot++) {
      const from = slots[slot] ?? 0
      const row = order.slice(from, slots[slot + 1] ?? 0).sort(compare)
      order.set(row, from)
      row.forEach((node, at) => {
        position[node] = at
      })
    }
  }
}

function spacingOf(layered: Layered, nest: Nesting, nodeSpacing: number): Spacing {
  const { real, slots, order } = layered
  const starts = new Int32Array(slots.length)
  const kept = new Int32Array(order.length)
  let size = 0
  for (let slot = 0; slot + 1 < slots.length; slot++) {
    for (let at = slots[slot] ?? 0; at < (slots[slot + 1] ?? 0); at++) {
      const node = order[at] ?? 0
      if (node < real || nest.side[node] !== member) kept[size++] = node
    }
    starts[slot + 1] = size
  }
  const visible = { ...layered, slots: starts, order: kept.subarray(0, size) }
  return new Spacing(visible, nest, separations(visible, nest, nodeSpacing))
}

function orderAround(
  layered: Layered,
  nest: Nesting,
  kept: Kept,
  seeds: Float64Array,
  state: Uint8Array,
  spacing: number,
): void {
  const { real, count, slots, slotOf, order, position, componentSlots, segWeight } = layered
  let widest = 0
  for (let slot = 0; slot + 1 < slots.length; slot++) {
    widest = Math.max(widest, (slots[slot + 1] ?? 0) - (slots[slot] ?? 0))
  }
  const tree = new Int32Array(widest + 1)
  const crossed = (c: number) =>
    crossings(layered, componentSlots[c] ?? 0, componentSlots[c + 1] ?? 0, tree)
  const fewest = Float64Array.from(state, (value, c) => (value === grown ? crossed(c) : 0))
  const best = order.slice()
  const x = seeds.slice()
  const y = new Float64Array(count)
  const free = (node: number) =>
    nest.side[node] === member && !(node < real && kept.known[node] === 1)
  const sweeps = Math.min(maxSweeps, sweepCount(layered))
  let stale = 0
  for (let sweep = 0; sweep < sweeps && stale < patience; sweep++) {
    if (fewest.every((value) => value === 0)) break
    const spread = spacingOf(layered, nest, spacing)
    spread.wrap(x)
    spread.apply(x, y)
    for (let node = 0; node < count; node++) {
      x[node] = (free(node) ? y[node] : seeds[node]) ?? 0
    }
    const downward = sweep % 2 === 0
    const lists = downward ? layered.up : layered.down
    const ends = downward ? layered.upper : layered.lower
    for (let step = 0; step < count; step++) {
      const node = order[downward ? step : count - 1 - step] ?? 0
      if (!free(node)) continue
      let sum = 0
      let total = 0
      for (let k = lists.start[node] ?? 0; k < (lists.start[node + 1] ?? 0); k++) {
        const segment = lists.items[k] ?? 0
        const weight = segWeight[segment] ?? 1
        sum += weight * (x[ends[segment] ?? 0] ?? 0)
        total += weight
      }
      if (total > 0) x[node] = sum / total
    }
    sortNested(layered, nest, x, groupKeys(layered, nest, kept, x), state)
    stale++
    for (let c = 0; c < state.length; c++) {
      if (state[c] !== grown) continue
      const found = crossed(c)
      if (found >= (fewest[c] ?? 0)) continue
      fewest[c] = found
      stale = 0
      const from = slots[componentSlots[c] ?? 0] ?? 0
      best.set(order.subarray(from, slots[componentSlots[c + 1] ?? 0] ?? 0), from)
    }
  }
  order.set(best)
  for (let at = 0; at < count; at++) {
    const node = order[at] ?? 0
    position[node] = at - (slots[slotOf[node] ?? 0] ?? 0)
  }
}

function settleNodes(
  layered: Layered,
  nest: Nesting,
  kept: Kept,
  keys: Float64Array,
  spacing: Spacing,
  x: Float64Array,
): void {
  const { real, count, up, down, upper, lower, segWeight } = layered
  const wish = new Float64Array(count)
  const pull = (a: number, b: number) =>
    a < real ? (b < real ? realWeight : mixedWeight) : b < real ? mixedWeight : virtualWeight
  for (let round = 0; round < rounds; round++) {
    spacing.tighten(x, wish)
    for (let node = 0; node < count; node++) {
      if (nest.side[node] !== member) continue
      let sum = 0
      let total = 0
      for (let k = up.start[node] ?? 0; k < (up.start[node + 1] ?? 0); k++) {
        const segment = up.items[k] ?? 0
        const other = upper[segment] ?? 0
        const weight = pull(node, other) * (segWeight[segment] ?? 1)
        sum += weight * (x[other] ?? 0)
        total += weight
      }
      for (let k = down.start[node] ?? 0; k < (down.start[node + 1] ?? 0); k++) {
        const segment = down.items[k] ?? 0
        const other = lower[segment] ?? 0
        const weight = pull(node, other) * (segWeight[segment] ?? 1)
        sum += weight * (x[other] ?? 0)
        total += weight
      }
      if (node < real && kept.known[node] === 1) {
        sum += anchorWeight * (keys[node] ?? 0)
        total += anchorWeight
      }
      const here = x[node] ?? 0
      wish[node] = ((total > 0 ? sum / total : here) + here) / 2
    }
    spacing.apply(wish, x)
  }
}

function pushAside(
  layered: Layered,
  kept: Kept,
  keys: Float64Array,
  spacing: Spacing,
  x: Float64Array,
): void {
  const { real, count, slots, order, half, componentSlots } = layered
  const wish = x.slice()
  for (let node = 0; node < real; node++) {
    if (kept.known[node] === 1) wish[node] = keys[node] ?? 0
  }
  spacing.wrap(wish)
  const parts = componentSlots.length - 1
  const least = new Float64Array(parts).fill(Number.POSITIVE_INFINITY)
  const y = new Float64Array(count)
  for (const bias of biases) {
    const target = wish.slice()
    spacing.apply(target, y, bias)
    for (let round = 0; round < tightenings; round++) {
      spacing.tighten(y, target)
      spacing.apply(target, y, bias)
    }
    for (let c = 0; c < parts; c++) {
      const from = slots[componentSlots[c] ?? 0] ?? 0
      const to = slots[componentSlots[c + 1] ?? 0] ?? 0
      let moved = 0
      for (let at = from; at < to; at++) {
        const node = order[at] ?? 0
        if (node >= real || kept.known[node] !== 1) continue
        const away = Math.abs((y[node] ?? 0) - (keys[node] ?? 0))
        moved += Math.min(1, away / Math.max(1e-9, 2 * (half[node] ?? 0)))
      }
      if (moved >= (least[c] ?? 0)) continue
      least[c] = moved
      for (let at = from; at < to; at++) {
        const node = order[at] ?? 0
        x[node] = y[node] ?? 0
      }
    }
  }
}

function centerOn(layered: Layered, c: number, across: Float64Array, seeds: Float64Array): void {
  const { real, slots, order, half, componentSlots } = layered
  const from = slots[componentSlots[c] ?? 0] ?? 0
  const to = slots[componentSlots[c + 1] ?? 0] ?? 0
  let low = Number.POSITIVE_INFINITY
  let high = Number.NEGATIVE_INFINITY
  let sum = 0
  let count = 0
  for (let at = from; at < to; at++) {
    const node = order[at] ?? 0
    if (node >= real) continue
    low = Math.min(low, (across[node] ?? 0) - (half[node] ?? 0))
    high = Math.max(high, (across[node] ?? 0) + (half[node] ?? 0))
    const seed = seeds[node] ?? Number.NaN
    if (Number.isNaN(seed)) continue
    sum += seed
    count++
  }
  const shift = sum / Math.max(1, count) - (low + high) / 2
  for (let at = from; at < to; at++) {
    const node = order[at] ?? 0
    across[node] = (across[node] ?? 0) + shift
  }
}

export function placeKeptNested(
  layered: Layered,
  nest: Nesting,
  kept: Kept,
  nodeSpacing: number,
  layerSpacing: number,
  depth: Float64Array,
): Float64Array {
  const { real, count, slots, order, position, componentSlots } = layered
  const extents = extentsOf(layered, nest, depth)
  const rows = rowsOf(layered, layerSpacing, depth, nest.side, extents)
  const { offsets, state } = offsetsOf(layered, kept, rows)
  orderNested(layered, nest)
  const keys = seedKeys(layered, kept, state)
  for (let node = 0; node < count; node++) {
    if (Number.isNaN(keys[node] ?? 0)) keys[node] = position[node] ?? 0
  }
  sortNested(layered, nest, keys, groupKeys(layered, nest, kept, keys), state)
  orderAround(layered, nest, kept, keys, state, nodeSpacing)
  sortAdjacency(layered)
  const spacing = spacingOf(layered, nest, nodeSpacing)
  spacing.wrap(keys)
  const x = new Float64Array(count)
  spacing.apply(keys, x)
  for (let c = 0; c < state.length; c++) {
    if (state[c] !== grown) continue
    let same = true
    for (let slot = componentSlots[c] ?? 0; same && slot < (componentSlots[c + 1] ?? 0); slot++) {
      const line = (rows.along[slot] ?? 0) + (offsets[c] ?? 0)
      for (let at = slots[slot] ?? 0; same && at < (slots[slot + 1] ?? 0); at++) {
        const node = order[at] ?? 0
        if (node >= real) continue
        const key = keys[node] ?? 0
        same =
          kept.known[node] === 1 &&
          Math.abs((kept.along[node] ?? 0) - line) <= slackOf(layerSpacing, line) &&
          Math.abs((x[node] ?? 0) - key) <= slackOf(layerSpacing, key)
      }
    }
    if (same) state[c] = still
  }
  if (state.includes(grown)) {
    settleNodes(layered, nest, kept, keys, spacing, x)
    pushAside(layered, kept, keys, spacing, x)
  }
  const alone = state.some((value) => value === fresh || value === opened)
    ? placeNodes(layered, {
        separation: separations(layered, nest, nodeSpacing),
        above: nest.above,
        below: nest.below,
      })
    : x
  for (let c = 0; c < state.length; c++) {
    if (state[c] === grown) continue
    const source = state[c] === still ? keys : alone
    const to = slots[componentSlots[c + 1] ?? 0] ?? 0
    for (let at = slots[componentSlots[c] ?? 0] ?? 0; at < to; at++) {
      const node = order[at] ?? 0
      x[node] = source[node] ?? 0
    }
    if (state[c] === opened && kept.seeds) centerOn(layered, c, x, kept.seeds.across)
  }
  return placeParts(layered, kept, state, rows, offsets, x, layerSpacing, nest.side, extents)
}
