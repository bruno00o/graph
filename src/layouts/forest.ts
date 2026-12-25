import { groupGap } from '../core/group-separation'
import type { Key, KeyList, LayoutGraph } from '../types'
import { centroid, isPlain, rootKeys } from './shared'
import type { Branches } from './tidy'
import { emptyWalk, type Links, linksOf, type Walk, walkFrom } from './walk'

export interface Forest extends Branches {
  readonly roots: readonly number[]
  readonly walk: Walk
}

export interface Measures {
  readonly halfWidth: Float64Array
  readonly halfHeight: Float64Array
  readonly largest: number
  readonly held: number
}

export function gapOf(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) && value >= 0 ? value : fallback
}

export function measure(graph: LayoutGraph): Measures {
  const { capacity, extents, radius } = graph
  const halfWidth = new Float64Array(capacity)
  const halfHeight = new Float64Array(capacity)
  let largest = 0
  let held = 0
  for (let index = 0; index < capacity; index++) {
    if (graph.alive[index] !== 1) continue
    const own = Math.max(0, radius[index] ?? 0)
    const width = extents ? Math.max(0, extents[index * 2] ?? 0) : own
    const height = extents ? Math.max(0, extents[index * 2 + 1] ?? 0) : own
    halfWidth[index] = width
    halfHeight[index] = height
    if (!isPlain(graph, index)) held = groupGap
    else if (graph.movable[index] === 1) largest = Math.max(largest, Math.min(width, height) * 2)
  }
  return { halfWidth, halfHeight, largest, held }
}

function givenRoots(graph: LayoutGraph, root: Key | KeyList | undefined): number[] {
  const wanted = new Map<Key, number>()
  for (const key of rootKeys(root)) if (!wanted.has(key)) wanted.set(key, wanted.size)
  if (wanted.size === 0) return []
  const found: { readonly index: number; readonly rank: number }[] = []
  for (let index = 0; index < graph.capacity; index++) {
    if (graph.alive[index] !== 1) continue
    const key = graph.keys[index]
    let rank = key === undefined ? undefined : wanted.get(key)
    if (rank === undefined && !isPlain(graph, index)) {
      for (const inner of graph.blocks?.keys(index) ?? []) {
        const own = wanted.get(inner)
        if (own !== undefined && (rank === undefined || own < rank)) rank = own
      }
    }
    if (rank !== undefined) found.push({ index, rank })
  }
  return found.sort((a, b) => a.rank - b.rank || a.index - b.index).map(({ index }) => index)
}

function holds(graph: LayoutGraph, root: number, { offsets, neighbors }: Links): boolean {
  if (graph.movable[root] === 1) return true
  for (let at = offsets[root] ?? 0; at < (offsets[root + 1] ?? 0); at++) {
    if (graph.movable[neighbors[at] ?? 0] === 1) return true
  }
  return false
}

function flowsOf(graph: LayoutGraph): readonly [Uint32Array, Uint32Array] {
  const incoming = new Uint32Array(graph.capacity)
  const outgoing = new Uint32Array(graph.capacity)
  for (let at = 0; at + 1 < graph.edges.length; at += 2) {
    const source = graph.edges[at] ?? 0
    const target = graph.edges[at + 1] ?? 0
    if (graph.movable[source] !== 1 || graph.movable[target] !== 1) continue
    outgoing[source] = (outgoing[source] ?? 0) + 1
    incoming[target] = (incoming[target] ?? 0) + 1
  }
  return [incoming, outgoing]
}

function ownRoot(
  graph: LayoutGraph,
  start: number,
  links: Links,
  walk: Walk,
  incoming: Uint32Array,
  outgoing: Uint32Array,
): number {
  walk.reached = 0
  walkFrom(graph, [start], links, walk)
  let first = -1
  let firsts = 0
  let last = -1
  let lasts = 0
  let busiest = start
  let most = -1
  for (let at = 0; at < walk.reached; at++) {
    const node = walk.order[at] ?? 0
    const into = incoming[node] ?? 0
    const out = outgoing[node] ?? 0
    if (into === 0) {
      first = node
      firsts++
    }
    if (out === 0) {
      last = node
      lasts++
    }
    if (into + out > most || (into + out === most && node < busiest)) {
      most = into + out
      busiest = node
    }
  }
  return firsts === 1 ? first : lasts === 1 ? last : busiest
}

export function plant(
  graph: LayoutGraph,
  indices: readonly number[],
  root: Key | KeyList | undefined,
): Forest {
  const { capacity } = graph
  const links = linksOf(graph)
  const walk = emptyWalk(capacity)
  const roots = givenRoots(graph, root).filter((index) => holds(graph, index, links))
  walkFrom(graph, roots, links, walk)
  const left = indices.filter((index) => (walk.level[index] ?? -1) < 0)
  if (left.length > 0) {
    const [incoming, outgoing] = flowsOf(graph)
    const scout = emptyWalk(capacity)
    for (const index of left) {
      if ((walk.level[index] ?? -1) >= 0) continue
      const own = ownRoot(graph, index, links, scout, incoming, outgoing)
      walkFrom(graph, [own], links, walk)
      roots.push(own)
    }
  }
  const first = new Int32Array(capacity)
  const count = new Int32Array(capacity)
  for (let at = 0; at < walk.reached; at++) {
    const parent = walk.parent[walk.order[at] ?? 0] ?? -1
    if (parent < 0) continue
    if (count[parent] === 0) first[parent] = at
    count[parent] = (count[parent] ?? 0) + 1
  }
  return { roots, walk, parent: walk.parent, children: walk.order.slice(), first, count }
}

function median(values: number[]): number {
  values.sort((a, b) => a - b)
  return values[(values.length - 1) >> 1] ?? 0
}

export function settledShift(
  graph: LayoutGraph,
  indices: readonly number[],
  drawn: Float64Array,
): readonly [number, number] {
  const { placed } = graph
  if (placed) {
    const known = indices.filter((index) => !Number.isNaN(placed[index * 2] ?? Number.NaN))
    if (known.length > 0) {
      const moves = (axis: number) =>
        median(known.map((i) => (placed[i * 2 + axis] ?? 0) - (drawn[i * 2 + axis] ?? 0)))
      return [moves(0), moves(1)]
    }
  }
  const [x, y] = centroid(graph, indices)
  let sumX = 0
  let sumY = 0
  for (const index of indices) {
    sumX += drawn[index * 2] ?? 0
    sumY += drawn[index * 2 + 1] ?? 0
  }
  return [x - sumX / indices.length, y - sumY / indices.length]
}

export function hangFrom(
  graph: LayoutGraph,
  { roots, walk }: Forest,
  drawn: Float64Array,
): boolean {
  const fixed = roots.filter((root) => graph.movable[root] !== 1)
  const main = fixed[0]
  if (main === undefined) return false
  const shiftOf = (root: number): readonly [number, number] => [
    (graph.xy[root * 2] ?? 0) - (drawn[root * 2] ?? 0),
    (graph.xy[root * 2 + 1] ?? 0) - (drawn[root * 2 + 1] ?? 0),
  ]
  const shifts = new Map(fixed.map((root) => [root, shiftOf(root)] as const))
  const common = shiftOf(main)
  const top = new Int32Array(graph.capacity)
  for (let at = 0; at < walk.reached; at++) {
    const node = walk.order[at] ?? 0
    const parent = walk.parent[node] ?? -1
    top[node] = parent < 0 ? node : (top[parent] ?? 0)
    const [dx, dy] = shifts.get(top[node] ?? 0) ?? common
    drawn[node * 2] = (drawn[node * 2] ?? 0) + dx
    drawn[node * 2 + 1] = (drawn[node * 2 + 1] ?? 0) + dy
  }
  return true
}
