import { groupGap, separateGroups } from '../../core/group-separation'
import { groupTree } from '../../core/group-tree'
import { slotsOf } from '../../core/layout-slots'
import { dev } from '../../dev'
import type { Accessor, Channel, Key, KeyList, Layout, LayoutGraph } from '../../types'
import { reader } from '../readers'
import { centroid, instant, isPlain, listed, movers, rootKeys } from '../shared'
import { adjacency, components, distinctEdges } from './adjacency'
import { moveAside } from './aside'
import { acyclicRanks } from './cycles'
import { type Kept, keptOf, placeKept } from './keep'
import { placeKeptNested } from './keep-nested'
import { orderNested } from './nested-order'
import {
  type Clusters,
  clustersOf,
  expandNested,
  extentsOf,
  type Nesting,
  type Sides,
  separations,
} from './nesting'
import { orderLayers } from './order'
import { pack } from './pack'
import { placeNodes } from './place'
import { layerNodes, nestedLayers } from './ranks'
import { relaxNodes } from './relax'
import { expand, type Layered, sortAdjacency } from './structure'

/** Where edges point. `'down'` puts the first layer at the top, `'right'` at the left. */
export type LayersDirection = 'down' | 'up' | 'right' | 'left'

/** Options of `layers`. `T` is the item type of the nodes, `E` the item type of the edges. */
export interface LayersOptions<T = unknown, E = unknown> {
  /**
   * Where edges point: `'down'` puts the first layer at the top, `'right'` at the left.
   * @default 'down'
   */
  readonly direction?: LayersDirection | undefined
  /**
   * Nodes forced onto the first layer, a key or a list of keys, the nodes without incoming edges by
   * default. Edges into them are turned around, and edges between two roots are left out.
   */
  readonly root?: Key | KeyList | undefined
  /**
   * Gap between two layers, from the borders of their largest nodes, in world units. Defaults to
   * twice the largest diameter, blocks aside, and at least that diameter plus 24. The diameter of a
   * box is the smaller of its width and height.
   */
  readonly layerSpacing?: number | undefined
  /**
   * Gap between the borders of two neighboring nodes of a layer, in world units. Defaults to the
   * largest diameter, blocks aside, and at least 8.
   */
  readonly nodeSpacing?: number | undefined
  /**
   * Layer of each node, a field name or a function of its item, instead of layers derived from the
   * edges. Only the order of the values counts: the smallest goes on the first layer, and gaps
   * leave no empty layer. Nodes without a finite value go on one more layer after the last. Edges
   * within a layer are left out, edges against the order are laid out turned around, and `root`
   * is ignored. The cost grows with the number of layers an edge crosses: use few distinct
   * values, and bin continuous ones first. `edgeSpan`, `edgeRanked` and `last` are ignored with
   * `rank`; `edgeWeight` still applies to the order and the placement.
   */
  readonly rank?: Channel<T, number> | undefined
  /**
   * Minimum number of layers between the source and the target of an edge, a field name or a
   * function of its item. `0` lets both ends share a layer: the edge is then left out of the order
   * and drawn straight along the layer. A value that is not a non-negative integer falls back to
   * the default. Ignored with `rank`.
   * @default 1
   */
  readonly edgeSpan?: Channel<E, number> | undefined
  /**
   * Weight of an edge, a field name or a function of its item. The layers minimize the sum of
   * weight times length over the edges, and the order and the placement keep heavy edges
   * straighter. `0` is allowed; a negative or non-finite value falls back to the default. Weights
   * that are not all integers count to about a millionth of the largest one.
   * @default 1
   */
  readonly edgeWeight?: Channel<E, number> | undefined
  /**
   * Whether an edge counts in the layer assignment, a field name or a function of its item.
   * `false` leaves the edge out of the layer assignment and the cycle breaking; it is still drawn
   * and counts in the order. Ignored with `rank`.
   * @default true
   */
  readonly edgeRanked?: Channel<E, boolean> | undefined
  /**
   * Nodes forced onto the last layer of their component, a key or a list of keys, the pendant of
   * `root`. Edges out of them are turned around, and edges between two of them are left out. A node
   * in both `root` and `last` goes on the first layer. Ignored with `rank`.
   */
  readonly last?: Key | KeyList | undefined
  /**
   * Whether nodes already placed stay as close as they can to where they are when others arrive.
   * Nodes keep their order within their layer, and the ones that arrive slip in between. The
   * drawing gathers more crossings than a new one would have: `graph.layout.run()` makes a new one.
   * Without effect in a graph whose groups have a layout of their own.
   * @default false
   */
  readonly keepPositions?: boolean | undefined
}

function spanOf(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 1
}

function weightOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 1
}

function gapOf(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) && value >= 0 ? value : fallback
}

function pinnedOf(
  graph: LayoutGraph,
  indices: readonly number[],
  root: Key | KeyList | undefined,
  last: Key | KeyList | undefined,
): { pinned: Uint8Array; lasted: Uint8Array } {
  const pinned = new Uint8Array(indices.length)
  const lasted = new Uint8Array(indices.length)
  if (root === undefined && last === undefined) return { pinned, lasted }
  const roots = new Set<Key>(rootKeys(root))
  const lasts = new Set<Key>(rootKeys(last))
  indices.forEach((index, at) => {
    const key = graph.keys[index]
    if (key === undefined) return
    if (roots.has(key)) pinned[at] = 1
    else if (lasts.has(key)) lasted[at] = 1
  })
  return { pinned, lasted }
}

interface Reads<T, E> {
  readonly rank: Accessor<T, unknown> | null
  readonly span: Accessor<E, unknown> | null
  readonly weight: Accessor<E, unknown> | null
  readonly drawn: Accessor<E, unknown> | null
}

function readOf<D>(channel: Channel<D, unknown> | undefined): Accessor<D, unknown> | null {
  return channel === undefined ? null : reader<D>(channel)
}

const sidesOf: Readonly<Record<LayersDirection, Sides>> = {
  down: [0, 2, 3, 1],
  up: [2, 0, 3, 1],
  right: [3, 1, 0, 2],
  left: [1, 3, 0, 2],
}

interface Arranged {
  readonly placed: Float64Array
  readonly nodeSpacing: number
  readonly layerSpacing: number
  readonly clusters: Clusters | null
  readonly kept?: boolean
}

const crossingBudget = 50
const crossingFloor = 100_000

function warnLongEdges(
  ranked: Int32Array,
  from: Int32Array,
  to: Int32Array,
  edgeCount: number,
  count: number,
): void {
  let crossings = 0
  for (let edge = 0; edge < edgeCount; edge++) {
    crossings += Math.max(0, (ranked[to[edge] ?? 0] ?? 0) - (ranked[from[edge] ?? 0] ?? 0) - 1)
  }
  if (crossings > crossingFloor && crossings > crossingBudget * (count + edgeCount)) {
    console.warn(
      `layers: rank puts ${count} nodes on many layers and ${crossings} virtual nodes are needed, which is slow. Give few distinct values, binning continuous ones first`,
    )
  }
}

function rankedLayers<T>(
  graph: LayoutGraph,
  indices: readonly number[],
  read: Accessor<T, unknown>,
): Int32Array {
  const values = new Float64Array(indices.length)
  const sorted: number[] = []
  indices.forEach((index, at) => {
    const value = read(graph.datum(index) as T)
    const finite = typeof value === 'number' && Number.isFinite(value)
    values[at] = finite ? value + 0 : Number.NaN
    if (finite) sorted.push(value + 0)
  })
  sorted.sort((a, b) => a - b)
  const distinctValues: number[] = []
  for (const value of sorted) {
    if (distinctValues[distinctValues.length - 1] !== value) distinctValues.push(value)
  }
  const layer = new Int32Array(indices.length)
  for (let at = 0; at < indices.length; at++) {
    const value = values[at] ?? Number.NaN
    layer[at] = Number.isNaN(value) ? distinctValues.length : lowerBound(distinctValues, value)
  }
  return layer
}

function lowerBound(values: readonly number[], value: number): number {
  let low = 0
  let high = values.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if ((values[middle] ?? 0) < value) low = middle + 1
    else high = middle
  }
  return low
}

function arrange<T, E>(
  graph: LayoutGraph,
  indices: readonly number[],
  options: LayersOptions<T, E>,
  reads: Reads<T, E>,
): Arranged {
  const count = indices.length
  const local = new Int32Array(graph.capacity).fill(-1)
  const radius = new Float64Array(count)
  const depth = new Float64Array(count)
  const extents = graph.extents
  const sideways = options.direction === 'left' || options.direction === 'right'
  let largest = 0
  indices.forEach((index, at) => {
    local[index] = at
    const own = Math.max(0, graph.radius[index] ?? 0)
    const halfWidth = extents ? Math.max(0, extents[index * 2] ?? 0) : own
    const halfHeight = extents ? Math.max(0, extents[index * 2 + 1] ?? 0) : own
    radius[at] = sideways ? halfHeight : halfWidth
    depth[at] = sideways ? halfWidth : halfHeight
    if (isPlain(graph, index)) largest = Math.max(largest, Math.min(halfWidth, halfHeight) * 2)
  })
  const nodeSpacing = gapOf(options.nodeSpacing, Math.max(largest, 8))
  const layerSpacing = gapOf(options.layerSpacing, Math.max(largest * 2, largest + 24))
  const kept = options.keepPositions ? keptOf(graph, indices, options.direction ?? 'down') : null
  const ranked = reads.rank && rankedLayers(graph, indices, reads.rank)
  const { pinned, lasted } = ranked
    ? { pinned: new Uint8Array(indices.length), lasted: new Uint8Array(indices.length) }
    : pinnedOf(graph, indices, options.root, options.last)
  const spanRead = reads.span
  const weightRead = reads.weight
  const drawnRead = ranked === null ? reads.drawn : null
  const edgeTotal = graph.edges.length / 2
  const from = new Int32Array(edgeTotal)
  const to = new Int32Array(edgeTotal)
  const spans = spanRead ? new Int32Array(edgeTotal) : null
  const weights = weightRead ? new Float64Array(edgeTotal) : null
  const drawn = drawnRead ? new Uint8Array(edgeTotal).fill(1) : null
  const edgeDatum = graph.edgeDatum
  let edgeCount = 0
  for (let at = 0; at + 1 < graph.edges.length; at += 2) {
    const source = local[graph.edges[at] ?? 0] ?? -1
    const target = local[graph.edges[at + 1] ?? 0] ?? -1
    if (source < 0 || target < 0 || source === target) continue
    if (
      (pinned[source] === 1 && pinned[target] === 1) ||
      (lasted[source] === 1 && lasted[target] === 1)
    )
      continue
    if (ranked) {
      const a = ranked[source] ?? 0
      const b = ranked[target] ?? 0
      if (a === b) continue
      from[edgeCount] = a < b ? source : target
      to[edgeCount] = a < b ? target : source
    } else {
      from[edgeCount] = source
      to[edgeCount] = target
    }
    if (spanRead || weightRead || drawnRead) {
      const datum = edgeDatum?.(at >> 1) as E | undefined
      if (spans && spanRead) spans[edgeCount] = spanOf(spanRead(datum as E))
      if (weights && weightRead) weights[edgeCount] = weightOf(weightRead(datum as E))
      if (drawn && drawnRead) drawn[edgeCount] = drawnRead(datum as E) === false ? 0 : 1
    }
    edgeCount++
  }
  if (ranked) {
    const successors = distinctEdges(count, from, to, edgeCount, null, weights)
    const clusters = clustersOf(graph, indices, sidesOf[options.direction ?? 'down'])
    const component = new Int32Array(count)
    if (dev) warnLongEdges(ranked, from, to, edgeCount, count)
    if (clusters) {
      const { layered, nest } = expandNested(
        count,
        ranked,
        component,
        successors,
        radius,
        clusters,
        successors.weights,
      )
      return placeNested(layered, nest, nodeSpacing, layerSpacing, depth, clusters, kept)
    }
    const layered = expand(count, ranked, component, successors, radius, successors.weights)
    return placeFlat(layered, nodeSpacing, layerSpacing, depth, kept)
  }
  const layoutFrom = new Int32Array(edgeCount)
  const layoutTo = new Int32Array(edgeCount)
  const layoutSpans = spans ? new Int32Array(edgeCount) : null
  const layoutWeights = weights ? new Float64Array(edgeCount) : null
  const edgeAt = new Int32Array(edgeCount)
  let layoutCount = 0
  for (let edge = 0; edge < edgeCount; edge++) {
    if (drawn && drawn[edge] === 0) continue
    edgeAt[layoutCount] = edge
    layoutFrom[layoutCount] = from[edge] ?? 0
    layoutTo[layoutCount] = to[edge] ?? 0
    if (layoutSpans) layoutSpans[layoutCount] = spans?.[edge] ?? 1
    if (layoutWeights) layoutWeights[layoutCount] = weights?.[edge] ?? 1
    layoutCount++
  }
  const roots = Int32Array.from(indices.keys()).filter((at) => pinned[at] === 1)
  const lasts = Int32Array.from(indices.keys()).filter((at) => lasted[at] === 1)
  const rank = acyclicRanks(
    count,
    layoutFrom.subarray(0, layoutCount),
    layoutTo.subarray(0, layoutCount),
    roots,
    lasts,
    layoutWeights,
  )
  for (let edge = 0; edge < layoutCount; edge++) {
    const source = layoutFrom[edge] ?? 0
    const target = layoutTo[edge] ?? 0
    if ((rank[source] ?? 0) > (rank[target] ?? 0)) {
      layoutFrom[edge] = target
      layoutTo[edge] = source
    }
  }
  for (let edge = 0; edge < layoutCount; edge++) {
    const at = edgeAt[edge] ?? 0
    from[at] = layoutFrom[edge] ?? 0
    to[at] = layoutTo[edge] ?? 0
  }
  const successors = distinctEdges(
    count,
    layoutFrom,
    layoutTo,
    layoutCount,
    layoutSpans,
    layoutWeights,
  )
  const topological = new Int32Array(count)
  for (let node = 0; node < count; node++) topological[rank[node] ?? 0] = node
  const clusters = clustersOf(graph, indices, sidesOf[options.direction ?? 'down'])
  if (clusters) {
    const nested = nestedLayers(
      count,
      successors,
      topological,
      pinned,
      clusters,
      lasted,
      successors.spans,
      successors.weights,
    )
    const drawnAll = structureEdges(count, from, to, edgeCount, drawn, nested.layer, weights)
    const component = joinedComponents(nested.component, from, to, edgeCount, drawn, nested.layer)
    const { layered, nest } = expandNested(
      count,
      nested.layer,
      component,
      drawnAll,
      radius,
      clusters,
      drawnAll.weights,
    )
    return placeNested(layered, nest, nodeSpacing, layerSpacing, depth, clusters, kept)
  }
  const component = components(count, successors)
  const layer = layerNodes(
    count,
    successors,
    topological,
    component,
    pinned,
    lasted,
    successors.spans,
    successors.weights,
  )
  const packing = components(count, adjacency(count, from, to, edgeCount))
  if (lasts.length > 0) raiseLasts(layer, lasted, packing)
  const drawnAll = structureEdges(count, from, to, edgeCount, drawn, layer, weights)
  const layered = expand(count, layer, packing, drawnAll, radius, drawnAll.weights)
  return placeFlat(layered, nodeSpacing, layerSpacing, depth, kept)
}

function raiseLasts(layer: Int32Array, lasted: Uint8Array, component: Int32Array): void {
  const high = new Int32Array(layer.length)
  for (let node = 0; node < layer.length; node++) {
    const c = component[node] ?? 0
    high[c] = Math.max(high[c] ?? 0, layer[node] ?? 0)
  }
  for (let node = 0; node < layer.length; node++) {
    if (lasted[node] === 1) layer[node] = high[component[node] ?? 0] ?? 0
  }
}

function joinedComponents(
  component: Int32Array,
  from: Int32Array,
  to: Int32Array,
  edgeCount: number,
  drawn: Uint8Array | null,
  layer: Int32Array,
): Int32Array {
  if (!drawn) return component
  let top = 0
  for (const c of component) top = Math.max(top, c)
  const parent = Int32Array.from({ length: top + 1 }, (_, c) => c)
  const find = (c: number): number => {
    while (parent[c] !== c) c = parent[c] = parent[parent[c] ?? c] ?? c
    return c
  }
  for (let edge = 0; edge < edgeCount; edge++) {
    if (drawn[edge] !== 0) continue
    const a = from[edge] ?? 0
    const b = to[edge] ?? 0
    if ((layer[a] ?? 0) === (layer[b] ?? 0)) continue
    const ca = find(component[a] ?? 0)
    const cb = find(component[b] ?? 0)
    if (ca !== cb) parent[cb] = ca
  }
  const dense = new Int32Array(top + 1).fill(-1)
  let count = 0
  const joined = new Int32Array(component.length)
  for (let node = 0; node < component.length; node++) {
    const root = find(component[node] ?? 0)
    if (dense[root] === -1) dense[root] = count++
    joined[node] = dense[root] ?? 0
  }
  return joined
}

function structureEdges(
  count: number,
  from: Int32Array,
  to: Int32Array,
  edgeCount: number,
  drawn: Uint8Array | null,
  layer: Int32Array,
  weights: Float64Array | null,
): ReturnType<typeof distinctEdges> {
  const sFrom = new Int32Array(edgeCount)
  const sTo = new Int32Array(edgeCount)
  const sWeights = weights ? new Float64Array(edgeCount) : null
  let sCount = 0
  for (let edge = 0; edge < edgeCount; edge++) {
    let a = from[edge] ?? 0
    let b = to[edge] ?? 0
    if (drawn && drawn[edge] === 0 && (layer[a] ?? 0) > (layer[b] ?? 0)) {
      const swap = a
      a = b
      b = swap
    }
    if ((layer[a] ?? 0) === (layer[b] ?? 0)) continue
    sFrom[sCount] = a
    sTo[sCount] = b
    if (sWeights) sWeights[sCount] = weights?.[edge] ?? 1
    sCount++
  }
  return distinctEdges(count, sFrom, sTo, sCount, null, sWeights)
}

function placeFlat(
  layered: Layered,
  nodeSpacing: number,
  layerSpacing: number,
  depth: Float64Array,
  kept: Kept | null,
): Arranged {
  if (kept) {
    const placed = placeKept(layered, kept, nodeSpacing, layerSpacing, depth)
    return { placed, nodeSpacing, layerSpacing, clusters: null, kept: true }
  }
  orderLayers(layered)
  sortAdjacency(layered)
  const across = relaxNodes(layered, nodeSpacing)
  const placed = pack(layered, across, layerSpacing, depth)
  return { placed, nodeSpacing, layerSpacing, clusters: null }
}

function placeNested(
  layered: Layered,
  nest: Nesting,
  nodeSpacing: number,
  layerSpacing: number,
  depth: Float64Array,
  clusters: Clusters,
  kept: Kept | null,
): Arranged {
  if (kept) {
    const placed = placeKeptNested(layered, nest, kept, nodeSpacing, layerSpacing, depth)
    return { placed, nodeSpacing, layerSpacing, clusters, kept: true }
  }
  orderNested(layered, nest)
  sortAdjacency(layered)
  const separation = separations(layered, nest, nodeSpacing)
  const across = placeNodes(layered, {
    separation,
    above: nest.above,
    below: nest.below,
  })
  return {
    placed: pack(layered, across, layerSpacing, depth, nest.side, extentsOf(layered, nest, depth)),
    nodeSpacing,
    layerSpacing,
    clusters,
  }
}

/**
 * A layout that draws a directed graph in layers, every edge between moving nodes pointing from one
 * layer to a later one. It ends at once, and nodes glide to their place. Fixed nodes stay put, and
 * a moving node closer to one than `nodeSpacing` moves aside along its layer. With unfolded groups,
 * containers are pushed aside too, and overlaps may remain where fixed nodes leave too little room.
 */
export function layers<T = unknown, E = unknown>(options: LayersOptions<T, E> = {}): Layout<T> {
  const reads: Reads<T, E> = {
    rank: readOf(options.rank),
    span: readOf(options.edgeSpan),
    weight: readOf(options.edgeWeight),
    drawn: readOf(options.edgeRanked),
  }
  const settings = { ...options, root: listed(options.root), last: listed(options.last) }
  return instant(
    'layers',
    settings,
    (graph) => {
      const xy = Float32Array.from(graph.xy)
      const indices = movers(graph)
      if (indices.length === 0) return xy
      const { placed, nodeSpacing, layerSpacing, clusters, kept } = arrange(
        graph,
        indices,
        settings,
        reads,
      )
      const direction = options.direction ?? 'down'
      const sideways = direction === 'right' || direction === 'left'
      const flip = direction === 'up' || direction === 'left' ? -1 : 1
      for (let at = 0; at < indices.length; at++) {
        const across = placed[at * 2] ?? 0
        const along = (placed[at * 2 + 1] ?? 0) * flip
        const x = sideways ? along : across
        const y = sideways ? across : along
        placed[at * 2] = x
        placed[at * 2 + 1] = y
      }
      const [dx, dy] = kept ? [0, 0] : recentered(graph, indices, placed)
      indices.forEach((index, at) => {
        xy[index * 2] = (placed[at * 2] ?? 0) + dx
        xy[index * 2 + 1] = (placed[at * 2 + 1] ?? 0) + dy
      })
      if (clusters && (clusters.round || indices.length < countAlive(graph))) {
        separate(graph, xy, sideways ? 'y' : 'x')
      }
      if (!clusters) moveAside(graph, indices, xy, { sideways, nodeSpacing, layerSpacing })
      return xy
    },
    false,
    'flip',
  )
}

function recentered(
  graph: LayoutGraph,
  indices: readonly number[],
  placed: Float64Array,
): readonly [number, number] {
  const [cx, cy] = centroid(graph, indices)
  let sumX = 0
  let sumY = 0
  for (let at = 0; at < indices.length; at++) {
    sumX += placed[at * 2] ?? 0
    sumY += placed[at * 2 + 1] ?? 0
  }
  return [cx - sumX / indices.length, cy - sumY / indices.length]
}

function countAlive(graph: LayoutGraph): number {
  let count = 0
  for (let index = 0; index < graph.capacity; index++) if (graph.alive[index] === 1) count++
  return count
}

function separate(graph: LayoutGraph, xy: Float32Array, axis: 'x' | 'y'): void {
  const tree = groupTree(graph.capacity, graph.alive, graph.groups)
  if (!tree) return
  const fixed = new Uint8Array(graph.capacity)
  for (let index = 0; index < graph.capacity; index++) {
    fixed[index] = graph.movable[index] === 1 ? 0 : 1
  }
  separateGroups(tree, graph.alive, graph.radius, fixed, xy, {
    spacing: 0,
    groupSpacing: groupGap,
    rounds: 64,
    nodes: 'moved',
    axis,
    slots: slotsOf(graph),
  })
}
