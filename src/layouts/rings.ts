import type { Accessor, Channel, Key, KeyList, Layout, LayoutGraph } from '../types'
import { reader } from './readers'
import {
  centroid,
  indexOfKey,
  instant,
  listed,
  movers,
  type NodeOrder,
  ordered,
  spacingOf,
} from './shared'

/** Options of `rings`. */
export interface RingsOptions<T = unknown> {
  /**
   * Node in the middle, the first node in `order` by default. A fixed center keeps its place and
   * the rings form around it.
   */
  readonly center?: Key | undefined
  /**
   * Order from the middle outward. Ring `n` holds up to `⌊2πn⌋` nodes.
   * @default 'degree'
   */
  readonly order?: NodeOrder<T> | undefined
  /**
   * Ring of each node, a field name or a function of its item, instead of rings filled in `order`.
   * Each distinct value gets one ring, whatever its number of nodes, and the nodes of a ring are
   * spread evenly along it, starting at the top, in `order`. Numbers go from the middle outward,
   * smallest first, then strings in order of first appearance in the data, unless `ranks` says otherwise.
   * Nodes without a finite number or a string go on one more ring after the last. A ring is as far
   * from the previous one as `spacing` leaves between their nodes, and large enough for its own
   * nodes to stay `spacing` apart. A lone node on the first ring sits in the middle, and the
   * `center` node is left out of the rings.
   */
  readonly rank?: Channel<T, number | string> | undefined
  /**
   * Values of `rank` in the order of their rings, from the middle outward. Listed values come
   * first, in this order, and the others follow. A value no node has gets no ring. Ignored without
   * `rank`.
   */
  readonly ranks?: KeyList<number | string> | undefined
  /**
   * Gap between two rings, from the borders of the largest nodes, in world units. Defaults to the
   * largest diameter, blocks aside, and at least 24.
   */
  readonly spacing?: number | undefined
}

/**
 * A layout that puts the first node in the middle and fills rings outward, each longer than the
 * last. It ends at once, and nodes glide to their place.
 */
export function rings<T = unknown>(options: RingsOptions<T> = {}): Layout<T> {
  const { rank } = options
  if (rank !== undefined && typeof rank !== 'string' && typeof rank !== 'function') {
    throw new TypeError('rings: rank takes a field name or a function')
  }
  const read = rank === undefined ? null : reader<T>(rank)
  const ranks = listed(options.ranks)
  return instant(
    'rings',
    { ...options, ranks },
    (graph) => {
      const xy = Float32Array.from(graph.xy)
      const indices = movers(graph)
      if (indices.length === 0) return xy
      const spacing = spacingOf(graph, indices, options.spacing)
      let sorted = ordered(graph, indices, options.order ?? 'degree')
      let [x, y] = centroid(graph, indices)
      const center = options.center === undefined ? -1 : indexOfKey(graph, options.center)
      if (center >= 0 && graph.movable[center] === 1) {
        sorted = [center, ...sorted.filter((index) => index !== center)]
      } else if (center >= 0) {
        x = graph.xy[center * 2] ?? 0
        y = graph.xy[center * 2 + 1] ?? 0
        sorted.unshift(-1)
      }
      if (read) {
        const gap = Math.max(0, spacing - largestDiameter(graph, indices))
        const rest = sorted.filter((index) => index >= 0 && index !== center)
        const middle = center >= 0 ? center : -1
        placeRanked(graph, xy, rest, read, ranks, x, y, gap, middle)
        return xy
      }
      let at = 0
      for (let ring = 0; at < sorted.length; ring++) {
        const room = ring === 0 ? 1 : Math.floor(2 * Math.PI * ring)
        const count = Math.min(room, sorted.length - at)
        for (let slot = 0; slot < count; slot++) {
          const index = sorted[at + slot] ?? -1
          if (index < 0) continue
          const angle = -Math.PI / 2 + (2 * Math.PI * slot) / count
          xy[index * 2] = x + Math.cos(angle) * ring * spacing
          xy[index * 2 + 1] = y + Math.sin(angle) * ring * spacing
        }
        at += count
      }
      return xy
    },
    true,
    'free',
  )
}

function largestDiameter(graph: LayoutGraph, indices: readonly number[]): number {
  let largest = 0
  for (const index of indices) largest = Math.max(largest, (graph.radius[index] ?? 0) * 2)
  return largest
}

function rankValue(value: unknown): number | string | null {
  if (typeof value === 'string') return value
  return typeof value === 'number' && Number.isFinite(value) ? value + 0 : null
}

function ringsOf<T>(
  graph: LayoutGraph,
  nodes: readonly number[],
  read: Accessor<T, unknown>,
  ranks: KeyList<number | string> | undefined,
): number[][] {
  const groups = new Map<number | string, number[]>()
  const loose: number[] = []
  for (const index of nodes) {
    const value = rankValue(read(graph.datum(index) as T))
    if (value === null) {
      loose.push(index)
      continue
    }
    const group = groups.get(value)
    if (group) group.push(index)
    else groups.set(value, [index])
  }
  const rings: number[][] = []
  const take = (value: number | string) => {
    const group = groups.get(value)
    if (!group) return
    groups.delete(value)
    rings.push(group)
  }
  if (ranks) for (const value of ranks) take(value)
  const numbers: number[] = []
  const strings: string[] = []
  for (const value of firstSeen(nodes, graph, read)) {
    if (!groups.has(value)) continue
    if (typeof value === 'number') numbers.push(value)
    else strings.push(value)
  }
  numbers.sort((a, b) => a - b)
  for (const value of numbers) take(value)
  for (const value of strings) take(value)
  if (loose.length > 0) rings.push(loose)
  return rings
}

function firstSeen<T>(
  nodes: readonly number[],
  graph: LayoutGraph,
  read: (datum: T) => unknown,
): (number | string)[] {
  const seen = new Set<number | string>()
  for (const index of [...nodes].sort((a, b) => a - b)) {
    const value = rankValue(read(graph.datum(index) as T))
    if (value !== null) seen.add(value)
  }
  return [...seen]
}

function reachOf(graph: LayoutGraph, nodes: readonly number[]): number {
  let reach = 0
  for (const index of nodes) reach = Math.max(reach, graph.radius[index] ?? 0)
  return reach
}

function crowdedRadius(graph: LayoutGraph, nodes: readonly number[], gap: number): number {
  const count = nodes.length
  if (count < 2) return 0
  let need = 0
  for (let at = 0; at < count; at++) {
    const here = graph.radius[nodes[at] ?? 0] ?? 0
    const next = graph.radius[nodes[(at + 1) % count] ?? 0] ?? 0
    need = Math.max(need, here + next + gap)
  }
  return need / (2 * Math.sin(Math.PI / count))
}

function placeRanked<T>(
  graph: LayoutGraph,
  xy: Float32Array,
  nodes: readonly number[],
  read: Accessor<T, unknown>,
  ranks: KeyList<number | string> | undefined,
  x: number,
  y: number,
  gap: number,
  middle: number,
): void {
  let edge: number | null = null
  if (middle >= 0) {
    if (graph.movable[middle] === 1) {
      xy[middle * 2] = x
      xy[middle * 2 + 1] = y
    }
    edge = graph.radius[middle] ?? 0
  }
  for (const ring of ringsOf(graph, nodes, read, ranks)) {
    const reach = reachOf(graph, ring)
    let radius = crowdedRadius(graph, ring, gap)
    if (edge !== null) radius = Math.max(radius, edge + gap + reach)
    else if (ring.length === 1) radius = 0
    const count = ring.length
    for (let slot = 0; slot < count; slot++) {
      const index = ring[slot] ?? 0
      const angle = -Math.PI / 2 + (2 * Math.PI * slot) / count
      xy[index * 2] = x + Math.cos(angle) * radius
      xy[index * 2 + 1] = y + Math.sin(angle) * radius
    }
    edge = radius + reach
  }
}
