import { isKey, toAccessor } from '../core/accessor'
import { geoToWorld, worldToGeo } from '../core/geo'
import type { Accessor, Channel, Key, KeyChannel } from '../types'
import { buildHierarchy, type Hierarchy } from './hierarchy'
import { levelZooms } from './zooms'

/** Options of `zoomClusters` for nodes alone. `N` is the type of the node items. */
export interface ZoomClusterOptions<N = unknown> {
  /**
   * Node key, as in `nodes()`. Items without a key, and items whose key comes again, are left
   * out: the first item with a key wins.
   * @default 'id'
   */
  readonly key?: KeyChannel<N> | undefined
  /** Horizontal position in world units, as in `nodes()`. Defaults to the `x` field. */
  readonly x?: Channel<N, number> | undefined
  /** Vertical position in world units, as in `nodes()`. Defaults to the `y` field. */
  readonly y?: Channel<N, number> | undefined
  /**
   * Longitude in degrees, projected with Web Mercator on the world of 512 units, as in `nodes()`.
   * Read only with `latitude`, and when neither `x` nor `y` is given.
   */
  readonly longitude?: Channel<N, number> | undefined
  /** Latitude in degrees, from -85.05 to 85.05. Goes with `longitude`. */
  readonly latitude?: Channel<N, number> | undefined
  /**
   * Distance on screen, in pixels, within which nodes join one group. Two elements shown at the
   * same zoom are always farther apart than this.
   * @default 60
   */
  readonly radius?: number | undefined
  /**
   * Zoom of the coarsest level, in screen pixels per world unit, as in `View`. Below it, the
   * coarsest groups stay. Defaults to the zoom where all the nodes fit within `radius`, rounded
   * down to a power of two.
   */
  readonly minZoom?: number | undefined
  /**
   * Zoom at and above which no node is grouped. Defaults to the zoom where no two nodes at
   * distinct places are within `radius` any more, at most 24 zoom doublings above `minZoom`.
   */
  readonly maxZoom?: number | undefined
  /**
   * Widens every range of zoom by the length of its fade, a quarter of a zoom doubling, on each
   * side: at each level, the outgoing elements fade out while the incoming ones fade in, and one
   * of them is always fully drawn. Within these bands, a node may show twice, alone and in a
   * group; outside them, it shows once. With `false`, it shows once at any zoom, but both levels
   * fade at once and the view is nearly empty at each limit.
   * @default true
   */
  readonly crossFade?: boolean | undefined
}

/** Options of `zoomClusters` with edges. `N` is the type of the node items, `E` of the edges. */
export interface ZoomClusterEdgeOptions<N = unknown, E = unknown> extends ZoomClusterOptions<N> {
  /**
   * Edge key, as in `edges()`. Edges without a key, and edges whose key comes again, are left out.
   * @default 'id'
   */
  readonly edgeKey?: KeyChannel<E> | undefined
  /** Key of the source node, as in `edges()`. Edges whose ends are missing are left out. */
  readonly source: KeyChannel<E>
  /** Key of the target node. */
  readonly target: KeyChannel<E>
  /**
   * Keeps the two directions apart: the edges from a group to another one, and the edges back,
   * make two merged edges. Otherwise they make one, whose `source` and `target` follow no
   * direction.
   * @default false
   */
  readonly directed?: boolean | undefined
}

/**
 * A group of nodes made by `zoomClusters`, shown from `minZoom` to `maxZoom` in place of its
 * members.
 */
export interface ClusterNode {
  /** Key of the group. It never meets a key of the data, and comes back the same for the same data. */
  readonly key: string
  /** Number of nodes in the group. */
  readonly count: number
  /** Keys of the nodes in the group, made on the first read. */
  readonly members: readonly Key[]
  /** Horizontal position of the group in world units: the mean of its members. */
  readonly x: number
  /** Vertical position of the group in world units: the mean of its members. */
  readonly y: number
  /** Longitude of the group in degrees, when the nodes are placed by `longitude` and `latitude`. */
  readonly longitude?: number
  /** Latitude of the group in degrees, when the nodes are placed by `longitude` and `latitude`. */
  readonly latitude?: number
  /** Zoom at and below which the group is hidden, for the `minZoom` of `nodes()`. `null`: no limit. */
  readonly minZoom: number | null
  /** Zoom at and above which the group is hidden, for the `maxZoom` of `nodes()`. */
  readonly maxZoom: number
}

/**
 * Edges merged by `zoomClusters`, drawn in place of every edge between two shown elements when at
 * least one of them is a group.
 */
export interface ClusterEdge {
  /** Key of the merged edge. It never meets a key of the data. */
  readonly key: string
  /** Key of one end: a group of `nodes`, or a node of the data. */
  readonly source: Key
  /** Key of the other end: a group of `nodes`, or a node of the data. */
  readonly target: Key
  /** Number of edges merged. */
  readonly count: number
  /** Keys of the edges merged, in the order of the data, made on the first read. */
  readonly members: readonly Key[]
  /** Zoom at and below which the edge is hidden, for the `minZoom` of `edges()`. `null`: no limit. */
  readonly minZoom: number | null
  /** Zoom at and above which the edge is hidden, for the `maxZoom` of `edges()`. */
  readonly maxZoom: number
}

/** Groups of nodes and merged edges by level of zoom, made by `zoomClusters`. */
export interface ZoomClusters {
  /** The groups, to draw with a mark of `nodes()`. */
  readonly nodes: readonly ClusterNode[]
  /** The merged edges, to draw with a mark of `edges()`. */
  readonly edges: readonly ClusterEdge[]
  /** Zoom where each level starts, from the coarsest to the finest, one zoom doubling apart. */
  readonly levels: readonly number[]
  /**
   * Zoom of the limit of the finest level, or `null` without any level. Above it, no node is
   * grouped, once the fade of `crossFade` is over.
   */
  readonly maxZoom: number | null
  /**
   * Zoom at and below which a node of the data is hidden in a group, for the `minZoom` of its
   * mark. `null` for a node never grouped, a node without a finite position and an unknown key.
   */
  minZoomOf(key: Key): number | null
}

const mark = ''
const fade = 2 ** 0.25
const defaultRadius = 60

function tagged(value: Key): string {
  return typeof value === 'number' ? `n${value}` : `s${value}`
}

function positive(name: string, value: number | undefined): number | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`zoomClusters: ${name} must be a finite number above 0`)
  }
  return value
}

function flag(name: string, value: boolean | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') throw new TypeError(`zoomClusters: ${name} must be a boolean`)
  return value
}

function finite(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : Number.NaN
}

interface Shared {
  readonly hierarchy: Hierarchy
  readonly nodeKeys: readonly Key[]
  readonly leafKeys: readonly Key[]
  readonly edgeKeys: readonly Key[]
  readonly source: Int32Array
  readonly target: Int32Array
  readonly directed: boolean
}

class Group implements ClusterNode {
  readonly key: string
  readonly count: number
  readonly x: number
  readonly y: number
  declare readonly longitude?: number
  declare readonly latitude?: number
  readonly minZoom: number | null
  readonly maxZoom: number
  readonly #shared: Shared
  readonly #start: number
  #members: readonly Key[] | undefined

  constructor(
    shared: Shared,
    key: string,
    start: number,
    count: number,
    x: number,
    y: number,
    minZoom: number | null,
    maxZoom: number,
  ) {
    this.#shared = shared
    this.#start = start
    this.key = key
    this.count = count
    this.x = x
    this.y = y
    this.minZoom = minZoom
    this.maxZoom = maxZoom
  }

  get members(): readonly Key[] {
    this.#members ??= Object.freeze(
      this.#shared.leafKeys.slice(this.#start, this.#start + this.count),
    )
    return this.#members
  }
}

function spanOf(hierarchy: Hierarchy, nodes: number, element: number): number {
  return element < nodes ? 1 : (hierarchy.groupWeight[element - nodes] ?? 0)
}

function linkMembers(shared: Shared, a: number, b: number): readonly Key[] {
  const { hierarchy, source, target, directed, edgeKeys } = shared
  const nodes = shared.nodeKeys.length
  const { start, leaves, incident, incidentStart } = hierarchy
  const fromA = start[a] ?? 0
  const toA = fromA + spanOf(hierarchy, nodes, a)
  const fromB = start[b] ?? 0
  const toB = fromB + spanOf(hierarchy, nodes, b)
  const smallA = toA - fromA <= toB - fromB
  const walkFrom = smallA ? fromA : fromB
  const walkTo = smallA ? toA : toB
  const otherFrom = smallA ? fromB : fromA
  const otherTo = smallA ? toB : toA
  const found: number[] = []
  for (let at = walkFrom; at < walkTo; at++) {
    const node = leaves[at] ?? 0
    const end = incidentStart[node + 1] ?? 0
    for (let slot = incidentStart[node] ?? 0; slot < end; slot++) {
      const edge = incident[slot] ?? 0
      const from = source[edge] ?? 0
      const other = from === node ? (target[edge] ?? 0) : from
      const place = start[other] ?? 0
      if (place < otherFrom || place >= otherTo) continue
      if (directed) {
        const head = start[from] ?? 0
        if (head < fromA || head >= toA) continue
      }
      found.push(edge)
    }
  }
  found.sort((left, right) => left - right)
  return Object.freeze(found.map((edge) => edgeKeys[edge] as Key))
}

class Link implements ClusterEdge {
  readonly key: string
  readonly source: Key
  readonly target: Key
  readonly count: number
  readonly minZoom: number | null
  readonly maxZoom: number
  readonly #shared: Shared
  readonly #a: number
  readonly #b: number
  #members: readonly Key[] | undefined

  constructor(
    shared: Shared,
    a: number,
    b: number,
    source: Key,
    target: Key,
    count: number,
    minZoom: number | null,
    maxZoom: number,
  ) {
    this.#shared = shared
    this.#a = a
    this.#b = b
    this.key = `${mark}${a}${mark}${b}`
    this.source = source
    this.target = target
    this.count = count
    this.minZoom = minZoom
    this.maxZoom = maxZoom
  }

  get members(): readonly Key[] {
    this.#members ??= linkMembers(this.#shared, this.#a, this.#b)
    return this.#members
  }
}

interface NodeTable {
  readonly keys: Key[]
  readonly index: Map<Key, number>
  readonly x: Float64Array
  readonly y: Float64Array
  readonly placed: Int32Array
  readonly geo: boolean
}

function readNodes<N>(items: Iterable<N>, options: ZoomClusterOptions<N>): NodeTable {
  const keyOf = toAccessor<N, unknown>((options.key ?? 'id') as string | Accessor<N, unknown>)
  const geo =
    options.x === undefined &&
    options.y === undefined &&
    options.longitude !== undefined &&
    options.latitude !== undefined
  const first = toAccessor<N, unknown>(
    (geo ? options.longitude : (options.x ?? 'x')) as string | Accessor<N, unknown>,
  )
  const second = toAccessor<N, unknown>(
    (geo ? options.latitude : (options.y ?? 'y')) as string | Accessor<N, unknown>,
  )
  const keys: Key[] = []
  const index = new Map<Key, number>()
  const xs: number[] = []
  const ys: number[] = []
  for (const item of items) {
    const key = keyOf(item)
    if (!isKey(key) || index.has(key)) continue
    index.set(key, keys.length)
    keys.push(key)
    let px = finite(first(item))
    let py = finite(second(item))
    if (geo && !Number.isNaN(px) && !Number.isNaN(py)) {
      const point = geoToWorld({ longitude: px, latitude: py })
      px = point.x
      py = point.y
    }
    xs.push(px)
    ys.push(py)
  }
  const x = Float64Array.from(xs)
  const y = Float64Array.from(ys)
  let count = 0
  for (let node = 0; node < keys.length; node++) {
    if (!Number.isNaN(x[node] ?? Number.NaN) && !Number.isNaN(y[node] ?? Number.NaN)) count++
  }
  const placed = new Int32Array(count)
  let at = 0
  for (let node = 0; node < keys.length; node++) {
    if (!Number.isNaN(x[node] ?? Number.NaN) && !Number.isNaN(y[node] ?? Number.NaN)) {
      placed[at++] = node
    }
  }
  return { keys, index, x, y, placed, geo }
}

interface EdgeTable {
  readonly keys: Key[]
  readonly source: Int32Array
  readonly target: Int32Array
}

function readEdges<N, E>(
  items: Iterable<E>,
  options: ZoomClusterEdgeOptions<N, E>,
  index: Map<Key, number>,
): EdgeTable {
  const keyOf = toAccessor<E, unknown>((options.edgeKey ?? 'id') as string | Accessor<E, unknown>)
  const sourceOf = toAccessor<E, unknown>(options.source as string | Accessor<E, unknown>)
  const targetOf = toAccessor<E, unknown>(options.target as string | Accessor<E, unknown>)
  const keys: Key[] = []
  const seen = new Set<Key>()
  const sources: number[] = []
  const targets: number[] = []
  for (const item of items) {
    const key = keyOf(item)
    if (!isKey(key) || seen.has(key)) continue
    seen.add(key)
    const from = sourceOf(item)
    const to = targetOf(item)
    const a = isKey(from) ? index.get(from) : undefined
    const b = isKey(to) ? index.get(to) : undefined
    if (a === undefined || b === undefined) continue
    keys.push(key)
    sources.push(a)
    targets.push(b)
  }
  return { keys, source: Int32Array.from(sources), target: Int32Array.from(targets) }
}

function iterable(value: unknown): value is Iterable<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { [Symbol.iterator]?: unknown })[Symbol.iterator] === 'function'
  )
}

/**
 * Groups the nodes close to each other on screen, by level of zoom, and merges the edges between
 * groups. Each level is one zoom doubling: there, the nodes within `radius` pixels of each other
 * join one group, at the mean of their positions, and the groups of a level gather the groups of
 * the finer one. A group, a merged edge or a node keeps one range of zoom over the levels where
 * it stays the same. Draw the result with marks of `nodes()` and `edges()` whose `minZoom` and
 * `maxZoom` read it: nothing moves when the zoom changes, the elements fade in and out at the
 * limits of their ranges. Only nodes with a finite position are grouped.
 */
export function zoomClusters<N>(
  nodes: Iterable<N>,
  options?: ZoomClusterOptions<NoInfer<N>>,
): ZoomClusters
export function zoomClusters<N, E>(
  nodes: Iterable<N>,
  edges: Iterable<E>,
  options: ZoomClusterEdgeOptions<NoInfer<N>, NoInfer<E>>,
): ZoomClusters
export function zoomClusters<N, E>(
  nodes: Iterable<N>,
  second?: Iterable<E> | ZoomClusterOptions<N>,
  third?: ZoomClusterEdgeOptions<N, E>,
): ZoomClusters {
  const withEdges = iterable(second)
  const options = (withEdges ? third : second) as ZoomClusterEdgeOptions<N, E> | undefined
  const given: ZoomClusterOptions<N> = options ?? {}
  const radius = positive('radius', given.radius) ?? defaultRadius
  const minZoom = positive('minZoom', given.minZoom)
  const maxZoom = positive('maxZoom', given.maxZoom)
  if (minZoom !== undefined && maxZoom !== undefined && minZoom >= maxZoom) {
    throw new RangeError('zoomClusters: minZoom must be below maxZoom')
  }
  const crossFade = flag('crossFade', given.crossFade, true)
  const directed = flag('directed', options?.directed, false)
  if (withEdges && (options?.source === undefined || options.target === undefined)) {
    throw new TypeError('zoomClusters: edges need the source and target options')
  }
  const table = readNodes(nodes, given)
  const links: EdgeTable =
    withEdges && options
      ? readEdges(second as Iterable<E>, options, table.index)
      : { keys: [], source: new Int32Array(0), target: new Int32Array(0) }
  const zooms = levelZooms(table.placed, table.x, table.y, radius, { minZoom, maxZoom })
  const levels = Math.max(0, zooms.length - 1)
  const nodeCount = table.keys.length
  const hierarchy = buildHierarchy({
    nodes: nodeCount,
    x: table.x,
    y: table.y,
    placed: levels > 0 ? table.placed : new Int32Array(0),
    zooms,
    radius,
    source: links.source,
    target: links.target,
    directed,
  })
  const low = crossFade ? 1 / fade : 1
  const high = crossFade ? fade : 1
  const lowZoom = (level: number): number | null => (level <= 0 ? null : (zooms[level] ?? 0) * low)
  const highZoom = (level: number): number => (zooms[level + 1] ?? 0) * high
  const leafKeys = Array.from(hierarchy.leaves, (node) => table.keys[node] as Key)
  const shared: Shared = {
    hierarchy,
    nodeKeys: table.keys,
    leafKeys,
    edgeKeys: links.keys,
    source: links.source,
    target: links.target,
    directed,
  }
  const groupKeys: string[] = []
  const groups: ClusterNode[] = []
  for (let group = 0; group < hierarchy.groups; group++) {
    const start = hierarchy.start[nodeCount + group] ?? 0
    const finest = hierarchy.groupHigh[group] ?? 0
    const key = `${mark}${finest}${mark}${tagged(leafKeys[start] as Key)}`
    groupKeys.push(key)
    const x = hierarchy.groupX[group] ?? 0
    const y = hierarchy.groupY[group] ?? 0
    const item = new Group(
      shared,
      key,
      start,
      hierarchy.groupWeight[group] ?? 0,
      x,
      y,
      lowZoom(hierarchy.groupLow[group] ?? 0),
      highZoom(finest),
    )
    if (table.geo) {
      const place = worldToGeo({ x, y })
      Object.defineProperty(item, 'longitude', { value: place.longitude, enumerable: true })
      Object.defineProperty(item, 'latitude', { value: place.latitude, enumerable: true })
    }
    groups.push(item)
  }
  const keyOf = (element: number): Key =>
    element < nodeCount ? (table.keys[element] as Key) : (groupKeys[element - nodeCount] as Key)
  const edges: ClusterEdge[] = []
  for (let link = 0; link < hierarchy.links; link++) {
    const a = hierarchy.linkA[link] ?? 0
    const b = hierarchy.linkB[link] ?? 0
    edges.push(
      new Link(
        shared,
        a,
        b,
        keyOf(a),
        keyOf(b),
        hierarchy.linkCount[link] ?? 0,
        lowZoom(hierarchy.linkLow[link] ?? 0),
        highZoom(hierarchy.linkHigh[link] ?? 0),
      ),
    )
  }
  const { nodeLevel } = hierarchy
  const index = table.index
  return Object.freeze({
    nodes: Object.freeze(groups),
    edges: Object.freeze(edges),
    levels: Object.freeze(Array.from(zooms.subarray(0, levels))),
    maxZoom: levels > 0 ? (zooms[levels] ?? null) : null,
    minZoomOf(key: Key): number | null {
      const node = isKey(key) ? index.get(key) : undefined
      if (node === undefined) return null
      return lowZoom(nodeLevel[node] ?? 0)
    },
  })
}
