import type { Key, KeyList, Layout, LayoutGraph } from '../types'
import {
  centroid,
  degrees,
  indexOfKey,
  instant,
  listed,
  movers,
  rootKeys,
  spacingOf,
} from './shared'
import { emptyWalk, linksOf, walkFrom } from './walk'

/** Options of `radial`. */
export interface RadialOptions {
  /**
   * Start of the walk: a key or a list of keys, the free node with the most edges by default.
   * Several roots share the inner ring, and a single fixed root keeps its place.
   */
  readonly root?: Key | KeyList | undefined
  /**
   * Smallest gap between two rings, and between two nodes of a ring, from the borders of the
   * largest nodes, in world units. Defaults to the largest diameter, blocks aside, and at least 24.
   */
  readonly spacing?: number | undefined
}

function rootsOf(graph: LayoutGraph, indices: readonly number[], root: RadialOptions['root']) {
  const keys = rootKeys(root)
  const found = keys.map((key) => indexOfKey(graph, key)).filter((index) => index >= 0)
  if (found.length > 0) return [...new Set(found)]
  const degree = degrees(graph)
  let best = indices[0] ?? -1
  for (const index of indices) {
    if ((degree[index] ?? 0) > (degree[best] ?? 0)) best = index
  }
  return best < 0 ? [] : [best]
}

interface Cluster {
  readonly count: number
  readonly sum: number
}

function closeRing(clusters: readonly Cluster[], gap: number): number[] {
  const starts = clusters.map((cluster) => cluster.sum / cluster.count)
  const before: number[] = []
  let count = 0
  for (const cluster of clusters) {
    before.push(count)
    count += cluster.count
  }
  const slid = starts.map((start, at) => start - (before[at] ?? 0) * gap)
  const room = Math.max(0, 2 * Math.PI - count * gap)
  let low = slid[0] ?? 0
  let high = (slid[slid.length - 1] ?? 0) - room
  if (high - low < 1e-9) return starts
  for (let step = 0; step < 48; step++) {
    const middle = (low + high) / 2
    let pull = 0
    for (const [at, value] of slid.entries()) {
      const weight = clusters[at]?.count ?? 0
      if (value < middle) pull += weight * (middle - value)
      else if (value > middle + room) pull += weight * (middle + room - value)
    }
    if (pull > 0) high = middle
    else low = middle
  }
  return slid.map(
    (value, at) => Math.min(low + room, Math.max(low, value)) + (before[at] ?? 0) * gap,
  )
}

function spread(layer: readonly number[], angle: Float64Array, gap: number): number[] {
  const order = layer.map((_, at) => at)
  order.sort((a, b) => (angle[layer[a] ?? 0] ?? 0) - (angle[layer[b] ?? 0] ?? 0))
  const desired = order.map((at) => angle[layer[at] ?? 0] ?? 0)
  let cut = 0
  let widest = -1
  for (let at = 0; at < desired.length; at++) {
    const next = at + 1 < desired.length ? (desired[at + 1] ?? 0) : (desired[0] ?? 0) + 2 * Math.PI
    if (next - (desired[at] ?? 0) > widest) {
      widest = next - (desired[at] ?? 0)
      cut = (at + 1) % desired.length
    }
  }
  const line = desired.map((_, at) => {
    const from = (cut + at) % desired.length
    return (desired[from] ?? 0) + (from < cut ? 2 * Math.PI : 0)
  })
  const clusters: Cluster[] = []
  for (const value of line) {
    let cluster: Cluster = { count: 1, sum: value }
    for (;;) {
      const previous = clusters[clusters.length - 1]
      if (!previous) break
      const end = previous.sum / previous.count + previous.count * gap
      if (end <= cluster.sum / cluster.count) break
      clusters.pop()
      cluster = {
        count: previous.count + cluster.count,
        sum: previous.sum + cluster.sum - cluster.count * previous.count * gap,
      }
    }
    clusters.push(cluster)
  }
  const starts = closeRing(clusters, gap)
  const placed = new Array<number>(layer.length)
  let at = 0
  for (const [rank, cluster] of clusters.entries()) {
    const first = starts[rank] ?? 0
    for (let k = 0; k < cluster.count; k++) {
      const slot = order[(cut + at) % desired.length] ?? 0
      placed[slot] = first + k * gap
      at++
    }
  }
  return placed
}

/**
 * A layout that walks the graph from its roots and puts each node on the ring of its distance,
 * next to the node it was reached from. It ends at once, and nodes glide to their place.
 */
export function radial(options: RadialOptions = {}): Layout {
  const root = listed(options.root)
  return instant(
    'radial',
    { ...options, root },
    (graph) => {
      const xy = Float32Array.from(graph.xy)
      const indices = movers(graph)
      if (indices.length === 0) return xy
      const spacing = spacingOf(graph, indices, options.spacing)
      const roots = rootsOf(graph, indices, root)
      const tree = emptyWalk(graph.capacity)
      walkFrom(graph, roots, linksOf(graph), tree)
      let [x, y] = centroid(graph, indices)
      const lone = roots.length === 1 ? (roots[0] ?? -1) : -1
      const centered = lone < 0 || graph.movable[lone] === 1
      if (!centered) {
        x = graph.xy[lone * 2] ?? 0
        y = graph.xy[lone * 2 + 1] ?? 0
      }
      const leaves = new Float64Array(graph.capacity)
      for (let at = tree.reached - 1; at >= 0; at--) {
        const index = tree.order[at] ?? 0
        leaves[index] = Math.max(1, leaves[index] ?? 0)
        const parent = tree.parent[index] ?? -1
        if (parent >= 0) leaves[parent] = (leaves[parent] ?? 0) + (leaves[index] ?? 0)
      }
      let total = 0
      for (const root of roots) total += leaves[root] ?? 0
      const start = new Float64Array(graph.capacity)
      const angle = new Float64Array(graph.capacity)
      let cursor = -Math.PI / 2
      for (const root of roots) {
        const wedge = (2 * Math.PI * (leaves[root] ?? 0)) / total
        start[root] = cursor
        angle[root] = roots.length === 1 ? -Math.PI / 2 : cursor + wedge / 2
        cursor += wedge
      }
      const fill = Float64Array.from(start)
      let deepest = 0
      for (let at = 0; at < tree.reached; at++) {
        const index = tree.order[at] ?? 0
        deepest = Math.max(deepest, tree.level[index] ?? 0)
        const parent = tree.parent[index] ?? -1
        if (parent < 0) continue
        const wedge = (2 * Math.PI * (leaves[index] ?? 0)) / total
        start[index] = fill[parent] ?? 0
        fill[index] = start[index] ?? 0
        fill[parent] = (fill[parent] ?? 0) + wedge
        angle[index] = (start[index] ?? 0) + wedge / 2
      }
      const layers: number[][] = Array.from({ length: deepest + 1 }, () => [])
      for (let at = 0; at < tree.reached; at++) {
        const index = tree.order[at] ?? 0
        layers[tree.level[index] ?? 0]?.push(index)
      }
      let radius = -spacing
      for (const [depth, layer] of layers.entries()) {
        const lonely = depth === 0 && layer.length === 1
        radius = lonely ? 0 : Math.max(radius + spacing, (layer.length * spacing) / (2 * Math.PI))
        const placed = lonely ? [angle[layer[0] ?? 0] ?? 0] : spread(layer, angle, spacing / radius)
        layer.forEach((index, at) => {
          if (graph.movable[index] !== 1) return
          const theta = placed[at] ?? 0
          xy[index * 2] = x + Math.cos(theta) * radius
          xy[index * 2 + 1] = y + Math.sin(theta) * radius
        })
      }
      const strays = indices.filter((index) => (tree.level[index] ?? -1) < 0)
      if (strays.length > 0) {
        const outer = Math.max(radius + spacing, (strays.length * spacing) / (2 * Math.PI))
        strays.forEach((index, at) => {
          const theta = -Math.PI / 2 + (2 * Math.PI * at) / strays.length
          xy[index * 2] = x + Math.cos(theta) * outer
          xy[index * 2 + 1] = y + Math.sin(theta) * outer
        })
      }
      if (centered) {
        let sumX = 0
        let sumY = 0
        for (const index of indices) {
          sumX += xy[index * 2] ?? 0
          sumY += xy[index * 2 + 1] ?? 0
        }
        const dx = x - sumX / indices.length
        const dy = y - sumY / indices.length
        indices.forEach((index) => {
          xy[index * 2] = (xy[index * 2] ?? 0) + dx
          xy[index * 2 + 1] = (xy[index * 2 + 1] ?? 0) + dy
        })
      }
      return xy
    },
    true,
    'free',
  )
}
