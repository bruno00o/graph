import type { Extents } from './nesting'
import type { Layered } from './structure'

const rowGrowth = 1.25

export interface Rows {
  readonly along: Float64Array
  readonly height: Float64Array
  readonly head: Float64Array
  readonly lead: Float64Array
}

export interface Spans {
  readonly left: Float64Array
  readonly width: Float64Array
  readonly size: Int32Array
}

export interface Shelves {
  readonly across: Float64Array
  readonly along: Float64Array
}

export function rowsOf(
  layered: Layered,
  layerSpacing: number,
  depth: Float64Array,
  side: Uint8Array | null = null,
  extents: Extents | null = null,
): Rows {
  const { real, slots, order, half, componentSlots } = layered
  const count = componentSlots.length - 1
  const along = new Float64Array(slots.length - 1)
  const height = new Float64Array(count)
  const head = new Float64Array(count)
  const lead = new Float64Array(count)
  for (let c = 0; c < count; c++) {
    const first = componentSlots[c] ?? 0
    const last = componentSlots[c + 1] ?? 0
    let firstHalf = 0
    let reach = 0
    for (let slot = first; slot < last; slot++) {
      let thick = 0
      let tail = 0
      for (let at = slots[slot] ?? 0; at < (slots[slot + 1] ?? 0); at++) {
        const node = order[at] ?? 0
        if (node >= real && (!side || side[node] === 0)) continue
        if (extents) {
          thick = Math.max(thick, extents.before[node] ?? 0)
          tail = Math.max(tail, extents.after[node] ?? 0)
        } else {
          thick = Math.max(thick, node < real ? (depth[node] ?? 0) : (half[node] ?? 0))
        }
      }
      along[slot] = slot === first ? 0 : reach + layerSpacing + thick
      reach = (along[slot] ?? 0) + (extents ? tail : thick)
      if (slot === first) firstHalf = thick
    }
    head[c] = firstHalf
    lead[c] = extents ? firstHalf : 0
    height[c] = reach + firstHalf
  }
  return { along, height, head, lead }
}

export function spansOf(
  layered: Layered,
  across: Float64Array,
  side: Uint8Array | null = null,
  extents: Extents | null = null,
): Spans {
  const { real, slots, order, half, componentSlots } = layered
  const count = componentSlots.length - 1
  const left = new Float64Array(count)
  const width = new Float64Array(count)
  const size = new Int32Array(count)
  for (let c = 0; c < count; c++) {
    const from = slots[componentSlots[c] ?? 0] ?? 0
    const to = slots[componentSlots[c + 1] ?? 0] ?? 0
    let min = Number.POSITIVE_INFINITY
    let max = Number.NEGATIVE_INFINITY
    for (let at = from; at < to; at++) {
      const node = order[at] ?? 0
      if (node >= real && (!side || side[node] === 0)) continue
      const own = half[node] ?? 0
      min = Math.min(min, (across[node] ?? 0) - (extents ? (extents.left[node] ?? 0) : own))
      max = Math.max(max, (across[node] ?? 0) + (extents ? (extents.right[node] ?? 0) : own))
      if (node < real) size[c] = (size[c] ?? 0) + 1
    }
    left[c] = min
    width[c] = max - min
  }
  return { left, width, size }
}

export function shelve(
  chosen: readonly number[],
  { left, width, size }: Spans,
  { height, lead }: Pick<Rows, 'height' | 'lead'>,
  gap: number,
  least = 0,
): Shelves {
  const across = new Float64Array(width.length)
  const along = new Float64Array(width.length)
  const sorted = [...chosen].sort((a, b) => (size[b] ?? 0) - (size[a] ?? 0) || a - b)
  let widest = least
  let row = 0
  for (const c of chosen) {
    widest = Math.max(widest, width[c] ?? 0)
    row += (width[c] ?? 0) + gap
  }
  const place = (limit: number, write: boolean): [number, number] => {
    let cursor = 0
    let reach = 0
    let shelf = 0
    let shelfHeight = 0
    for (const c of sorted) {
      if (cursor > 0 && cursor + (width[c] ?? 0) > limit) {
        shelf += shelfHeight + gap
        cursor = 0
        shelfHeight = 0
      }
      if (write) {
        across[c] = cursor - (left[c] ?? 0)
        along[c] = shelf + (lead[c] ?? 0)
      }
      reach = Math.max(reach, cursor + (width[c] ?? 0))
      cursor += (width[c] ?? 0) + gap
      shelfHeight = Math.max(shelfHeight, height[c] ?? 0)
    }
    return [reach, shelf + shelfHeight]
  }
  let best = widest
  let bestSide = Number.POSITIVE_INFINITY
  let bestArea = Number.POSITIVE_INFINITY
  for (let limit = widest; ; limit *= rowGrowth) {
    const [wide, tall] = place(limit, false)
    const longest = Math.max(wide, tall)
    const area = wide * tall
    if (longest < bestSide || (longest === bestSide && area < bestArea)) {
      best = limit
      bestSide = longest
      bestArea = area
    }
    if (limit >= row || limit <= 0) break
  }
  place(best, true)
  return { across, along }
}

export function pack(
  layered: Layered,
  across: Float64Array,
  layerSpacing: number,
  depth: Float64Array,
  side: Uint8Array | null = null,
  extents: Extents | null = null,
): Float64Array {
  const { real, slots, order, componentSlots } = layered
  const rows = rowsOf(layered, layerSpacing, depth, side, extents)
  const spans = spansOf(layered, across, side, extents)
  const all = Array.from({ length: componentSlots.length - 1 }, (_, c) => c)
  const shelves = shelve(all, spans, rows, layerSpacing)
  const placed = new Float64Array(real * 2)
  for (const c of all) {
    for (let slot = componentSlots[c] ?? 0; slot < (componentSlots[c + 1] ?? 0); slot++) {
      for (let at = slots[slot] ?? 0; at < (slots[slot + 1] ?? 0); at++) {
        const node = order[at] ?? 0
        if (node >= real) continue
        placed[node * 2] = (across[node] ?? 0) + (shelves.across[c] ?? 0)
        placed[node * 2 + 1] = (rows.along[slot] ?? 0) + (shelves.along[c] ?? 0)
      }
    }
  }
  return placed
}
