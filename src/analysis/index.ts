import { isKey, toAccessor } from '../core/accessor'
import type { Adjacency, GraphModel } from '../core/graph-model'
import { type PathSource, pathSourceOf } from '../core/path-registry'
import { sameOptions } from '../core/same-options'
import type { GraphCore } from '../host/mount-graph'
import type {
  EdgeDatum,
  Key,
  Mark,
  NodeDatum,
  PathDirection,
  PathFinder,
  PathWeight,
} from '../types'
import { denseCommunities } from './communities'
import { strongComponents, weakComponents } from './components'
import { coreNumbers } from './cores'
import { buildWorking } from './graph'
import { earlierPlaces, keptPlaces, startOf } from './previous'
import { powerRank } from './rank'

/**
 * Options of `components`, `communities`, `cores` and `nodeRank`. `M` is the union of the marks,
 * whose items the functions read.
 */
export interface AnalysisOptions<M extends Mark = Mark> {
  /** Nodes the measure may take: a function of the item and the key. */
  readonly nodes?: ((datum: NodeDatum<M>, key: Key) => boolean) | undefined
  /** Edges the measure may count: a function of the item and the key. */
  readonly edges?: ((datum: EdgeDatum<M>, key: Key) => boolean) | undefined
  /**
   * Measures the graph as drawn: nodes and edges hidden by the time window or by their zoom range
   * are left out, a folded group stands for the nodes it hides, the edges inside it are left out,
   * and an end hidden in a folded group is replaced by the group. Otherwise the measure runs on
   * every node and edge of the data, folded, filtered or not.
   * @default false
   */
  readonly visible?: boolean | undefined
}

/** Options of `components`. `M` is the union of the marks, whose items the options read. */
export interface ComponentsOptions<M extends Mark = Mark> extends AnalysisOptions<M> {
  /**
   * `'both'`, the default, ignores the direction of the edges and finds the connected components;
   * `'forward'` follows the edges from source to target and finds the strongly connected
   * components.
   * @default 'both'
   */
  readonly direction?: Extract<PathDirection, 'both' | 'forward'> | undefined
}

/** Options of `communities`. `M` is the union of the marks, whose items the options read. */
export interface CommunitiesOptions<M extends Mark = Mark> extends AnalysisOptions<M> {
  /**
   * Weight of an edge: a field or a function of its item. The heavier the edge, the more it holds
   * its two nodes together. An edge that weighs 0 or has no finite weight is left out, and a
   * negative weight throws a `RangeError`. Without it, every edge weighs 1.
   */
  readonly weight?: PathWeight<EdgeDatum<M>> | undefined
  /**
   * How fine the communities are, greater than 0: more and smaller communities above 1, fewer and
   * larger ones below.
   * @default 1
   */
  readonly resolution?: number | undefined
  /**
   * An earlier result to start from, of this graph or of another one with the same keys. Fewer
   * nodes change community after a small change of the data, and a community keeps the index of
   * the earlier one it shares the most nodes with, so colors read from the index stay.
   */
  readonly previous?: GraphCommunities | undefined
}

/** Options of `nodeRank`. `M` is the union of the marks, whose items the options read. */
export interface NodeRankOptions<M extends Mark = Mark> extends AnalysisOptions<M> {
  /**
   * Which way the rank flows along the edges: `'forward'`, the default, from source to target,
   * `'backward'` from target to source, or `'both'` both ways. A node passes its rank on along the
   * edges it leads to, so the default follows them.
   * @default 'forward'
   */
  readonly direction?: PathDirection | undefined
  /**
   * Share of the rank a node passes on at each step, greater than 0 and less than 1.
   * @default 0.85
   */
  readonly damping?: number | undefined
  /**
   * Weight of an edge: a field or a function of its item. An edge without a finite weight is left
   * out, and a negative weight throws a `RangeError`. Without it, every edge weighs 1.
   */
  readonly weight?: PathWeight<EdgeDatum<M>> | undefined
  /**
   * Sum of absolute changes under which the rank has converged.
   * @default 1e-6
   */
  readonly tolerance?: number | undefined
  /**
   * Highest number of iterations.
   * @default 100
   */
  readonly maxIterations?: number | undefined
}

/** Components of a graph, found by `components`. */
export interface GraphComponents {
  /** Number of components. */
  readonly count: number
  /**
   * Keys of the nodes of each component: the largest components first, then by order of arrival
   * of their first node; the keys of one component in order of arrival.
   */
  readonly groups: readonly (readonly Key[])[]
  /** Index of the component of a node in `groups`, or -1 for an unknown or left-out key. */
  of(key: Key): number
}

/** Communities of a graph, found by `communities`. The direction of the edges is ignored. */
export interface GraphCommunities {
  /** Number of communities. */
  readonly count: number
  /**
   * Keys of the nodes of each community, in order of arrival. The largest communities come first,
   * then by order of arrival of their first node; with `previous`, the communities found again
   * keep their index and the others take the free ones, the largest first.
   */
  readonly groups: readonly (readonly Key[])[]
  /**
   * How much the edges stay inside the communities: the share of the edge weight inside them,
   * less `resolution` times the share expected if the edges fell at random. Near 0 when the graph
   * has no clear communities, at most 1.
   */
  readonly modularity: number
  /** Index of the community of a node in `groups`, or -1 for an unknown or left-out key. */
  of(key: Key): number
}

/** k-core decomposition of a graph, found by `cores`. The direction of the edges is ignored. */
export interface GraphCores {
  /** Highest core number, 0 when no node has a core. */
  readonly max: number
  /** Core number of a node, or -1 for an unknown or left-out key. */
  of(key: Key): number
  /** Keys of the nodes whose core number is `k` or more, in order of arrival. */
  keys(k: number): readonly Key[]
}

/** Rank of the nodes of a graph, found by `nodeRank`. The ranks sum to 1 over the taken nodes. */
export interface GraphNodeRank {
  /** Rank of a node, 0 for an unknown or left-out key. */
  of(key: Key): number
  /** Keys of the `n` highest-ranked nodes, by decreasing rank, ties in order of arrival. */
  top(n: number): readonly Key[]
  /** Number of iterations run. */
  readonly iterations: number
  /** Whether the sum of absolute changes fell to the tolerance. */
  readonly converged: boolean
}

const emptyKeys: readonly Key[] = Object.freeze([])

const previousOnly: ReadonlySet<string> = new Set(['previous'])

const noComponents: GraphComponents = Object.freeze({
  count: 0,
  groups: Object.freeze([]),
  of: () => -1,
})

const noCommunities: GraphCommunities = Object.freeze({
  count: 0,
  groups: Object.freeze([]),
  modularity: 0,
  of: () => -1,
})

const noCores: GraphCores = Object.freeze({
  max: 0,
  of: () => -1,
  keys: () => emptyKeys,
})

const noRank: GraphNodeRank = Object.freeze({
  of: () => 0,
  top: () => emptyKeys,
  iterations: 0,
  converged: true,
})

const componentsCache = new WeakMap<
  object,
  { stamp: number; options: object; result: GraphComponents }
>()
const communitiesCache = new WeakMap<
  object,
  { stamp: number; options: CommunitiesOptions<never>; result: GraphCommunities }
>()
const coresCache = new WeakMap<object, { stamp: number; options: object; result: GraphCores }>()
const rankCache = new WeakMap<object, { stamp: number; options: object; result: GraphNodeRank }>()

function frozen<T>(value: T): T {
  Object.freeze(value)
  return value
}

function nodeKey(model: GraphModel, index: number): Key {
  const record = model.nodeAt(index)
  if (!record) throw new Error('graph: a measure reached a missing node')
  return record.key
}

function nodeFilterOf<M extends Mark>(
  source: PathSource,
  options: AnalysisOptions<M>,
): ((index: number) => boolean) | null {
  const { model } = source
  const keepNode = options.nodes ?? null
  const shown = options.visible ? source.shown() : null
  if (!keepNode && !shown) return null
  return (index: number): boolean => {
    if (shown && !shown.node(index)) return false
    if (!keepNode) return true
    const record = model.nodeAt(index)
    return record !== undefined && keepNode(record.datum as NodeDatum<M>, record.key)
  }
}

function edgeFilterOf<M extends Mark>(
  adjacency: Adjacency,
  source: PathSource,
  options: AnalysisOptions<M>,
): ((id: number) => boolean) | null {
  const keepEdge = options.edges ?? null
  const shown = options.visible ? source.shown() : null
  if (!keepEdge && !shown) return null
  return (id: number): boolean => {
    const record = adjacency.edgeAt(id)
    if (!record) return false
    if (shown && !shown.edge(record.index)) return false
    if (!keepEdge) return true
    return keepEdge(record.datum as EdgeDatum<M>, record.key)
  }
}

function weightOf<M extends Mark>(
  caller: string,
  adjacency: Adjacency,
  options: { readonly weight?: PathWeight<EdgeDatum<M>> | undefined },
): ((id: number) => number) | null {
  if (options.weight === undefined) return null
  const read = toAccessor<unknown, unknown>(options.weight as PathWeight<unknown>)
  return (id: number): number => {
    const record = adjacency.edgeAt(id)
    if (!record) return Number.NaN
    const value = read(record.datum)
    if (typeof value !== 'number' || !Number.isFinite(value)) return Number.NaN
    if (value < 0) throw new RangeError(`${caller}: an edge weight is negative`)
    return value
  }
}

function placeOf(pos: Int32Array, keys: readonly Key[], model: GraphModel, key: Key): number {
  if (!isKey(key)) return -1
  const record = model.node(key)
  if (!record) return -1
  const at = record.index
  const p = at < pos.length ? (pos[at] ?? -1) : -1
  return p >= 0 && keys[p] === key ? p : -1
}

function rankedBySize(partOf: Int32Array, count: number): Int32Array {
  const sizes = new Int32Array(count)
  const first = new Int32Array(count).fill(-1)
  for (let p = 0; p < partOf.length; p++) {
    const c = partOf[p] ?? 0
    sizes[c] = (sizes[c] ?? 0) + 1
    if ((first[c] ?? -1) < 0) first[c] = p
  }
  const ids = Array.from({ length: count }, (_, at) => at)
  ids.sort((a, b) => (sizes[b] ?? 0) - (sizes[a] ?? 0) || (first[a] ?? 0) - (first[b] ?? 0))
  const place = new Int32Array(count)
  ids.forEach((c, at) => {
    place[c] = at
  })
  return place
}

function groupsOf(
  keysOf: readonly Key[],
  partOf: Int32Array,
  place: Int32Array,
): readonly (readonly Key[])[] {
  const groups: Key[][] = Array.from(place, () => [])
  keysOf.forEach((key, p) => {
    groups[place[partOf[p] ?? 0] ?? 0]?.push(key)
  })
  for (const group of groups) frozen(group)
  return frozen(groups)
}

function sourceOf(caller: string, target: object): PathSource {
  const source = pathSourceOf(target)
  if (source === undefined) {
    throw new TypeError(
      `${caller}: needs a graph made by mountGraph or createGraph, or a path finder`,
    )
  }
  return source
}

/**
 * Connected components of a graph or a path finder: groups of nodes joined by edges whatever the
 * direction, or strongly connected components with `direction: 'forward'`. The result is frozen.
 * The same object comes back while the previous call on this graph had equal options and the data
 * did not change; a function written inline in the options is never equal. On a destroyed graph or
 * finder, the empty frozen result.
 */
export function components<S extends string, M extends Mark>(
  target: GraphCore<S, M> | PathFinder<M>,
  options: ComponentsOptions<M> = {},
): GraphComponents {
  const source = sourceOf('components', target)
  if (source.destroyed()) return noComponents
  const directed = options.direction === 'forward'
  if (options.direction !== undefined && options.direction !== 'both' && !directed) {
    throw new TypeError("components: direction must be 'both' or 'forward'")
  }
  source.prepare()
  const stamp = source.stamp()
  if (!options.visible) {
    const cached = componentsCache.get(target)
    if (cached !== undefined && cached.stamp === stamp && sameOptions(cached.options, options)) {
      return cached.result
    }
  }
  const { model } = source
  const adjacency = model.adjacency()
  const nodeOk = nodeFilterOf(source, options)
  const edgeOk = edgeFilterOf(adjacency, source, options)
  const working = buildWorking(
    source,
    options.visible === true,
    nodeOk,
    edgeOk,
    null,
    directed ? 1 : 0,
    true,
  )
  const found = directed ? strongComponents(working) : weakComponents(working)
  const keysOf = Array.from(working.nodeIndexOf, (index) => nodeKey(model, index))
  const place = rankedBySize(found.compOf, found.count)
  const pos = working.pos
  const result: GraphComponents = frozen({
    count: found.count,
    groups: groupsOf(keysOf, found.compOf, place),
    of: (key: Key): number => {
      const p = placeOf(pos, keysOf, model, key)
      return p < 0 ? -1 : (place[found.compOf[p] ?? 0] ?? -1)
    },
  })
  if (!options.visible) componentsCache.set(target, { stamp, options, result })
  return result
}

/**
 * Communities of a graph or a path finder: groups of nodes with more edges between them than
 * edges at random would give, found by raising the modularity. Every node is in one community, a
 * node without an edge is alone in its own, and a path inside a community joins any two of its
 * nodes. The direction of the edges is ignored, a loop counts for nothing, and parallel edges add
 * up. Many divisions of a graph are nearly as good as each other: this one is a good one, the same
 * on every call for the same data in the same order.
 *
 * The result is frozen. The same object comes back while the previous call on this graph had equal
 * options and the data did not change, also when `previous` is that object; a function written
 * inline in the options is never equal. On a destroyed graph or finder, the empty frozen result.
 */
export function communities<S extends string, M extends Mark>(
  target: GraphCore<S, M> | PathFinder<M>,
  options: CommunitiesOptions<M> = {},
): GraphCommunities {
  const source = sourceOf('communities', target)
  if (source.destroyed()) return noCommunities
  const resolution = resolutionOf(options.resolution)
  const { previous } = options
  source.prepare()
  const stamp = source.stamp()
  if (!options.visible) {
    const cached = communitiesCache.get(target)
    if (
      cached !== undefined &&
      cached.stamp === stamp &&
      (previous === cached.options.previous || previous === cached.result) &&
      sameOptions(cached.options, options, previousOnly)
    ) {
      return cached.result
    }
  }
  const { model } = source
  const adjacency = model.adjacency()
  const nodeOk = nodeFilterOf(source, options)
  const edgeOk = edgeFilterOf(adjacency, source, options)
  const read = weightOf('communities', adjacency, options)
  const weight = read && ((id: number): number => read(id) || Number.NaN)
  const working = buildWorking(source, options.visible === true, nodeOk, edgeOk, weight, 0, false)
  const keysOf = Array.from(working.nodeIndexOf, (index) => nodeKey(model, index))
  const before = previous ? earlierPlaces(keysOf, previous.groups) : null
  const found = denseCommunities(working, resolution, before && startOf(before))
  const ranked = rankedBySize(found.of, found.count)
  const place = before ? keptPlaces(found.of, ranked, before) : ranked
  const pos = working.pos
  const result: GraphCommunities = frozen({
    count: found.count,
    groups: groupsOf(keysOf, found.of, place),
    modularity: found.modularity,
    of: (key: Key): number => {
      const p = placeOf(pos, keysOf, model, key)
      return p < 0 ? -1 : (place[found.of[p] ?? 0] ?? -1)
    },
  })
  if (!options.visible) communitiesCache.set(target, { stamp, options, result })
  return result
}

/**
 * k-core decomposition of a graph or a path finder: the largest k such that a node belongs to a
 * group where every node has at least k neighbors, the direction of the edges being ignored. A
 * loop counts for nothing, two parallel edges count for two. The result is frozen. The same object
 * comes back while the previous call on this graph had equal options and the data did not change;
 * a function written inline in the options is never equal. On a destroyed graph or finder, the
 * empty frozen result.
 */
export function cores<S extends string, M extends Mark>(
  target: GraphCore<S, M> | PathFinder<M>,
  options: AnalysisOptions<M> = {},
): GraphCores {
  const source = sourceOf('cores', target)
  if (source.destroyed()) return noCores
  source.prepare()
  const stamp = source.stamp()
  if (!options.visible) {
    const cached = coresCache.get(target)
    if (cached !== undefined && cached.stamp === stamp && sameOptions(cached.options, options)) {
      return cached.result
    }
  }
  const { model } = source
  const adjacency = model.adjacency()
  const nodeOk = nodeFilterOf(source, options)
  const edgeOk = edgeFilterOf(adjacency, source, options)
  const working = buildWorking(source, options.visible === true, nodeOk, edgeOk, null, 0, false)
  const found = coreNumbers(working)
  const pos = working.pos
  const keysOf = Array.from(working.nodeIndexOf, (index) => nodeKey(model, index))
  const all = frozen(keysOf)
  const result: GraphCores = frozen({
    max: found.max,
    of: (key: Key): number => {
      const p = placeOf(pos, keysOf, model, key)
      return p < 0 ? -1 : (found.core[p] ?? -1)
    },
    keys: (k: number): readonly Key[] => {
      if (k <= 0) return all
      if (!(k <= found.max)) return emptyKeys
      const need = Math.ceil(k)
      const out: Key[] = []
      for (let p = 0; p < working.count; p++) {
        if ((found.core[p] ?? 0) >= need) out.push(keysOf[p] as Key)
      }
      return frozen(out)
    },
  })
  if (!options.visible) coresCache.set(target, { stamp, options, result })
  return result
}

/**
 * Rank of the nodes of a graph or a path finder: the share of the whole each node holds when
 * every node passes its rank on to the nodes its edges lead to, split by their weights. A node
 * without an exit spreads its rank over every node. The result is frozen. The same object comes
 * back while the previous call on this graph had equal options and the data did not change; a
 * function written inline in the options is never equal. On a destroyed graph or finder, the
 * empty frozen result.
 */
export function nodeRank<S extends string, M extends Mark>(
  target: GraphCore<S, M> | PathFinder<M>,
  options: NodeRankOptions<M> = {},
): GraphNodeRank {
  const source = sourceOf('nodeRank', target)
  if (source.destroyed()) return noRank
  const direction = rankDirectionOf(options.direction)
  const damping = dampingOf(options.damping)
  const tolerance = toleranceOf(options.tolerance)
  const maxIterations = iterationsOf(options.maxIterations)
  source.prepare()
  const stamp = source.stamp()
  if (!options.visible) {
    const cached = rankCache.get(target)
    if (cached !== undefined && cached.stamp === stamp && sameOptions(cached.options, options)) {
      return cached.result
    }
  }
  const { model } = source
  const adjacency = model.adjacency()
  const nodeOk = nodeFilterOf(source, options)
  const edgeOk = edgeFilterOf(adjacency, source, options)
  const weight = weightOf('nodeRank', adjacency, options)
  const working = buildWorking(
    source,
    options.visible === true,
    nodeOk,
    edgeOk,
    weight,
    direction,
    true,
  )
  const run = powerRank(working, damping, tolerance, maxIterations)
  const pos = working.pos
  const keysOf = Array.from(working.nodeIndexOf, (index) => nodeKey(model, index))
  const order = new Int32Array(working.count)
  for (let p = 0; p < working.count; p++) order[p] = p
  order.sort((a, b) => (run.rank[b] ?? 0) - (run.rank[a] ?? 0))
  const result: GraphNodeRank = frozen({
    of: (key: Key): number => {
      const p = placeOf(pos, keysOf, model, key)
      return p < 0 ? 0 : (run.rank[p] ?? 0)
    },
    top: (n: number): readonly Key[] => {
      const take = Math.trunc(n)
      if (!(take > 0)) return emptyKeys
      const out: Key[] = []
      for (let at = 0; at < take && at < working.count; at++) {
        out.push(keysOf[order[at] ?? -1] as Key)
      }
      return frozen(out)
    },
    iterations: run.iterations,
    converged: run.converged,
  })
  if (!options.visible) rankCache.set(target, { stamp, options, result })
  return result
}

function resolutionOf(resolution: number | undefined): number {
  const value = resolution ?? 1
  if (!(value > 0 && Number.isFinite(value))) {
    throw new RangeError('communities: resolution must be a finite number greater than 0')
  }
  return value
}

function rankDirectionOf(direction: PathDirection | undefined): -1 | 0 | 1 {
  if (direction === undefined || direction === 'forward') return 1
  if (direction === 'backward') return -1
  if (direction === 'both') return 0
  throw new TypeError("nodeRank: direction must be 'forward', 'backward' or 'both'")
}

function dampingOf(damping: number | undefined): number {
  const value = damping ?? 0.85
  if (!(value > 0 && value < 1)) {
    throw new RangeError('nodeRank: damping must be greater than 0 and less than 1')
  }
  return value
}

function toleranceOf(tolerance: number | undefined): number {
  const value = tolerance ?? 1e-6
  if (!(value >= 0)) throw new RangeError('nodeRank: tolerance must be a number, 0 or more')
  return value
}

function iterationsOf(maxIterations: number | undefined): number {
  const value = maxIterations ?? 100
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError('nodeRank: maxIterations must be an integer, 0 or more')
  }
  return value
}
