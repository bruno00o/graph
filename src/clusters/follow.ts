import { isKey, toAccessor } from '../core/accessor'
import { dev } from '../dev'
import type { GraphCore } from '../host/graph-instance'
import { type GraphInternals, internalsOf } from '../host/internals'
import type { Accessor, Key, KeyChannel, Layout, LiveSource, Mark, MarkName } from '../types'
import { buildHierarchy, type Hierarchy } from './hierarchy'
import type { ClusterEdge, ClusterNode } from './index'
import { KeyCache } from './key-cache'
import { clusterLayout, sameInner } from './layout'
import { ClusterSource } from './live'
import {
  defaultRadius,
  fade,
  flag,
  Group,
  Link,
  mark,
  positive,
  type Shared,
  tagged,
} from './objects'
import { levelZooms } from './zooms'

/**
 * Options of `createZoomClusters`. `N` is the type of the items of the node mark it follows, read
 * by `key`.
 */
export interface ZoomClusterFollowOptions<N = unknown> {
  /**
   * Key of an item of the followed node mark, read by the `minZoom` function: the same key as in
   * `nodes()`.
   * @default 'id'
   */
  readonly key?: KeyChannel<N> | undefined
  /**
   * Distance on screen, in pixels, within which nodes join one group.
   * @default 60
   */
  readonly radius?: number | undefined
  /**
   * Zoom of the coarsest level, in screen pixels per world unit. Defaults to the zoom where all the
   * nodes fit within `radius`, rounded down to a power of two, read again on each computation.
   */
  readonly minZoom?: number | undefined
  /**
   * Zoom at and above which no node is grouped. Defaults to the zoom where no two nodes at
   * distinct places are within `radius` any more.
   */
  readonly maxZoom?: number | undefined
  /**
   * Widens every range of zoom by a quarter of a zoom doubling on each side, so that the outgoing
   * and incoming elements fade at once, as in `zoomClusters`.
   * @default true
   */
  readonly crossFade?: boolean | undefined
  /**
   * Keeps the two directions apart: the edges from a group to another one, and the edges back,
   * make two merged edges.
   * @default false
   */
  readonly directed?: boolean | undefined
}

/**
 * Names of the marks of `M`, a union of marks, of kind `K`: `string` for the plain `Mark` type,
 * and nothing for marks without a name.
 */
export type ClusterMarkName<M extends Mark, K extends 'nodes' | 'edges'> = M extends {
  readonly type: K
  readonly name: infer N extends MarkName
}
  ? Exclude<N, undefined>
  : M extends { readonly name: unknown }
    ? never
    : string

/** Marks that `follow` groups, by name. `M` is the union of the marks of the graph. */
export interface ZoomClusterMarks<M extends Mark = Mark> {
  /** Name of the node mark whose nodes are grouped. */
  readonly nodes: ClusterMarkName<M, 'nodes'>
  /** Name of the edge mark whose edges are merged. Defaults to no merged edges. */
  readonly edges?: ClusterMarkName<M, 'edges'> | undefined
}

/**
 * Groups by level of zoom that follow the positions of a graph, made by `createZoomClusters`.
 * `N` is the type of the items of the followed node mark.
 */
export interface FollowedZoomClusters<N = unknown> {
  /**
   * The groups, as a live source for a mark of `nodes()`, keyed by `key`. Empty until the graph
   * first rests; then the groups that change are the only ones the graph reads again.
   */
  readonly nodes: LiveSource<ClusterNode>
  /** The merged edges, as a live source for a mark of `edges()`, keyed by their two ends. */
  readonly edges: LiveSource<ClusterEdge>
  /**
   * Zoom at and below which an item of the followed mark is hidden in a group, for the `minZoom`
   * of that mark. Always the same function: pass it as it is, never inside another function.
   * `null` before the first computation, for an item never grouped and an unknown key.
   */
  readonly minZoom: (datum: N) => number | null
  /** Same as `minZoom`, by key of the node. */
  minZoomOf(key: Key): number | null
  /** Zoom where each level starts, from the coarsest to the finest, after the last computation. */
  readonly levels: readonly number[]
  /** Zoom of the limit of the finest level after the last computation, or `null` without levels. */
  readonly maxZoom: number | null
  /**
   * Wraps a layout so that it never sees the groups nor the merged edges: without it, they push
   * and pull the nodes they stand for. A layout that lays out every node again when nodes arrive
   * skips a run whose input has not changed since its last run. Calling it again with a layout of
   * the same name and options returns the same object. Not for `container.layout`.
   */
  layout<T>(inner: Layout<T>): Layout<T>
  /**
   * Follows the positions of the nodes of the mark `marks.nodes` in `graph`, and merges the edges
   * of `marks.edges`. The groups are computed again once the graph rests with nodes that moved,
   * arrived or left, never during a layout run nor a drag. In between, each group stays at the
   * mean of its members. Dropping a group moves its members along. Returns the function that
   * stops following; the destruction of the graph stops it too. Throws a `TypeError` when it
   * already follows a graph, and when no mark has the name.
   */
  follow<S extends string, M extends Mark>(
    graph: GraphCore<S, M>,
    marks: ZoomClusterMarks<M>,
  ): () => void
  /**
   * Resolves once the followed graph is settled and the groups match its positions, at once when
   * it follows none. Rejects as `graph.settled()` does once the graph is destroyed.
   */
  settled(): Promise<void>
}

const caller = 'createZoomClusters'
const retry = 100

interface Reading {
  readonly keys: Key[]
  readonly index: Int32Array
  readonly x: Float64Array
  readonly y: Float64Array
  readonly edgeKeys: Key[]
  readonly source: Int32Array
  readonly target: Int32Array
}

interface Structure {
  readonly reading: Reading
  readonly hierarchy: Hierarchy
  readonly groups: readonly Group[]
  scene: number
  leafIndex: Int32Array
  groupIndex: Int32Array
  sumX: Float64Array
  sumY: Float64Array
}

interface Attachment {
  readonly graph: GraphCore
  readonly check: () => 'pushed' | 'busy' | 'done'
}

function sameNumbers(left: Float64Array | Int32Array, right: Float64Array | Int32Array): boolean {
  if (left.length !== right.length) return false
  for (let at = 0; at < left.length; at++) {
    const a = left[at] ?? 0
    const b = right[at] ?? 0
    if (a !== b && !(Number.isNaN(a) && Number.isNaN(b))) return false
  }
  return true
}

function sameKeys(left: readonly Key[], right: readonly Key[]): boolean {
  if (left.length !== right.length) return false
  for (let at = 0; at < left.length; at++) if (left[at] !== right[at]) return false
  return true
}

function sameReading(left: Reading, right: Reading): boolean {
  return (
    sameKeys(left.keys, right.keys) &&
    sameNumbers(left.index, right.index) &&
    sameNumbers(left.x, right.x) &&
    sameNumbers(left.y, right.y) &&
    sameKeys(left.edgeKeys, right.edgeKeys) &&
    sameNumbers(left.source, right.source) &&
    sameNumbers(left.target, right.target)
  )
}

function slotOf(internals: GraphInternals, kind: 'nodes' | 'edges', name: string): number {
  let slot = 0
  for (const each of internals.definition().marks) {
    if (each.type !== kind) continue
    if ((each as { readonly name?: MarkName }).name === name) return slot
    slot++
  }
  return -1
}

function read(internals: GraphInternals, marks: ZoomClusterMarks): Reading | null {
  const nodeSlot = slotOf(internals, 'nodes', marks.nodes)
  if (nodeSlot < 0) return null
  const edgeSlot = marks.edges === undefined ? -1 : slotOf(internals, 'edges', marks.edges)
  const { nodes, edges } = internals.scene
  const positions = internals.positions
  const leafOf = new Int32Array(nodes.capacity).fill(-1)
  const keys: Key[] = []
  const index: number[] = []
  const xs: number[] = []
  const ys: number[] = []
  for (let at = 0; at < nodes.capacity; at++) {
    if (nodes.alive[at] !== 1 || nodes.slot[at] !== nodeSlot || nodes.container[at] === 1) continue
    const key = nodes.keys[at]
    if (key === undefined) continue
    leafOf[at] = keys.length
    keys.push(key)
    index.push(at)
    const placed = positions.placed[at] === 1
    xs.push(placed ? internals.baseX(at) : Number.NaN)
    ys.push(placed ? internals.baseY(at) : Number.NaN)
  }
  const edgeKeys: Key[] = []
  const sources: number[] = []
  const targets: number[] = []
  if (edgeSlot >= 0) {
    for (let at = 0; at < edges.capacity; at++) {
      if (edges.alive[at] !== 1 || edges.slot[at] !== edgeSlot) continue
      const key = edges.keys[at]
      const from = leafOf[edges.source[at] ?? 0] ?? -1
      const to = leafOf[edges.target[at] ?? 0] ?? -1
      if (key === undefined || from < 0 || to < 0) continue
      edgeKeys.push(key)
      sources.push(from)
      targets.push(to)
    }
  }
  return {
    keys,
    index: Int32Array.from(index),
    x: Float64Array.from(xs),
    y: Float64Array.from(ys),
    edgeKeys,
    source: Int32Array.from(sources),
    target: Int32Array.from(targets),
  }
}

function touchedLeaves(before: Reading | null, after: Reading): ReadonlySet<Key> | null {
  if (
    before !== null &&
    sameKeys(before.edgeKeys, after.edgeKeys) &&
    sameKeys(before.keys, after.keys) &&
    sameNumbers(before.source, after.source) &&
    sameNumbers(before.target, after.target)
  ) {
    return null
  }
  const touched = new Set<Key>()
  if (before === null) return touched
  const ends = new Map<Key, readonly [Key, Key]>()
  for (let edge = 0; edge < before.edgeKeys.length; edge++) {
    ends.set(before.edgeKeys[edge] as Key, [
      before.keys[before.source[edge] ?? 0] as Key,
      before.keys[before.target[edge] ?? 0] as Key,
    ])
  }
  for (let edge = 0; edge < after.edgeKeys.length; edge++) {
    const key = after.edgeKeys[edge] as Key
    const from = after.keys[after.source[edge] ?? 0] as Key
    const to = after.keys[after.target[edge] ?? 0] as Key
    const old = ends.get(key)
    ends.delete(key)
    if (old && old[0] === from && old[1] === to) continue
    touched.add(from)
    touched.add(to)
    if (old) {
      touched.add(old[0])
      touched.add(old[1])
    }
  }
  for (const [from, to] of ends.values()) {
    touched.add(from)
    touched.add(to)
  }
  return touched
}

/**
 * Makes groups by level of zoom, as `zoomClusters` does, that follow the positions of a graph:
 * after a layout run, a drag or new data. Create it before the graph and draw `nodes` and `edges`
 * with marks of `nodes()` and `edges()`, give `minZoom` to the mark of the grouped nodes, wrap the
 * layout with `layout`, then call `follow` once the graph exists.
 */
export function createZoomClusters<N = unknown>(
  options: ZoomClusterFollowOptions<N> = {},
): FollowedZoomClusters<N> {
  const radius = positive(caller, 'radius', options.radius) ?? defaultRadius
  const minZoom = positive(caller, 'minZoom', options.minZoom)
  const maxZoom = positive(caller, 'maxZoom', options.maxZoom)
  if (minZoom !== undefined && maxZoom !== undefined && minZoom >= maxZoom) {
    throw new RangeError(`${caller}: minZoom must be below maxZoom`)
  }
  const crossFade = flag(caller, 'crossFade', options.crossFade, true)
  const directed = flag(caller, 'directed', options.directed, false)
  const keyOf = toAccessor<N, unknown>((options.key ?? 'id') as string | Accessor<N, unknown>)
  const low = crossFade ? 1 / fade : 1
  const high = crossFade ? fade : 1
  const groupSource = new ClusterSource<ClusterNode>()
  const edgeSource = new ClusterSource<ClusterEdge>()
  const wrappers: { inner: Layout<never>; wrapper: Layout<never> }[] = []
  const groupKeyCache = new KeyCache()
  const linkKeyCache = new KeyCache()
  let levelOf = new Map<Key, number>()
  let levels: readonly number[] = Object.freeze([])
  let finest: number | null = null
  let attached: Attachment | null = null
  let warned = false

  const isCluster = (key: Key | undefined): boolean => key !== undefined && groupSource.has(key)

  function minZoomOf(key: Key): number | null {
    return isKey(key) ? (levelOf.get(key) ?? null) : null
  }

  function checkKey(internals: GraphInternals, reading: Reading): void {
    if (!dev || warned || reading.keys.length === 0) return
    const datum = internals.datum('nodes', reading.index[0] ?? 0)
    if (typeof datum !== 'object' || datum === null) return
    const read = keyOf(datum as N)
    if (read === reading.keys[0]) return
    warned = true
    console.warn(
      `${caller}: the key option reads ${String(read)} where the node has the key ${String(reading.keys[0])}: give the key option that reads the keys of the followed mark`,
    )
  }

  function compute(graph: GraphCore, reading: Reading, before: Reading | null): Structure {
    const count = reading.keys.length
    const placedList: number[] = []
    for (let node = 0; node < count; node++) {
      if (
        !Number.isNaN(reading.x[node] ?? Number.NaN) &&
        !Number.isNaN(reading.y[node] ?? Number.NaN)
      ) {
        placedList.push(node)
      }
    }
    const placed = Int32Array.from(placedList)
    const zooms = levelZooms(placed, reading.x, reading.y, radius, { minZoom, maxZoom })
    const levelCount = Math.max(0, zooms.length - 1)
    const hierarchy = buildHierarchy({
      nodes: count,
      x: reading.x,
      y: reading.y,
      placed: levelCount > 0 ? placed : new Int32Array(0),
      zooms,
      radius,
      source: reading.source,
      target: reading.target,
      directed,
    })
    const lowZoom = (level: number): number | null =>
      level <= 0 ? null : (zooms[level] ?? 0) * low
    const highZoom = (level: number): number => (zooms[level + 1] ?? 0) * high
    const leafKeys = Array.from(hierarchy.leaves, (node) => reading.keys[node] as Key)
    const shared: Shared = {
      hierarchy,
      nodeKeys: reading.keys,
      leafKeys,
      edgeKeys: reading.edgeKeys,
      source: reading.source,
      target: reading.target,
      directed,
    }
    const touched = touchedLeaves(before, reading)
    let touchedBefore: Int32Array | null = null
    if (touched !== null && touched.size > 0) {
      touchedBefore = new Int32Array(count + 1)
      for (let at = 0; at < count; at++) {
        const hit = touched.has(leafKeys[at] as Key) ? 1 : 0
        touchedBefore[at + 1] = (touchedBefore[at] ?? 0) + hit
      }
    }
    const steady = new Uint8Array(hierarchy.groups)
    const groups: Group[] = []
    const groupKeys: string[] = []
    groupSource.begin()
    groupKeyCache.begin()
    for (let group = 0; group < hierarchy.groups; group++) {
      const start = hierarchy.start[count + group] ?? 0
      const weight = hierarchy.groupWeight[group] ?? 0
      const top = hierarchy.groupHigh[group] ?? 0
      const first = leafKeys[start] as Key
      const key = groupKeyCache.get(first, top, () => `${mark}${top}${mark}${tagged(first)}`)
      groupKeys.push(key)
      const x = hierarchy.groupX[group] ?? 0
      const y = hierarchy.groupY[group] ?? 0
      const low = lowZoom(hierarchy.groupLow[group] ?? 0)
      const high = highZoom(top)
      const slot = groupSource.find(key)
      const old = slot?.value
      let item: Group | null = null
      if (old instanceof Group && Group.sameMembers(old, leafKeys, start, weight)) {
        const clean =
          touchedBefore === null ||
          (touchedBefore[start + weight] ?? 0) === (touchedBefore[start] ?? 0)
        if (clean) steady[group] = 1
        if (old.x === x && old.y === y && old.minZoom === low && old.maxZoom === high) {
          Group.adopt(old, shared, start)
          item = old
        }
      }
      item ??= new Group(shared, key, start, weight, x, y, low, high)
      groupSource.put(key, slot, item)
      groups.push(item)
    }
    const keyAt = (element: number): Key =>
      element < count ? (reading.keys[element] as Key) : (groupKeys[element - count] as Key)
    const cleanEnd = (element: number): boolean => {
      if (element >= count) return steady[element - count] === 1
      return touched === null || !touched.has(reading.keys[element] as Key)
    }
    groupKeyCache.end()
    edgeSource.begin()
    linkKeyCache.begin()
    for (let link = 0; link < hierarchy.links; link++) {
      const a = hierarchy.linkA[link] ?? 0
      const b = hierarchy.linkB[link] ?? 0
      const source = keyAt(a)
      const target = keyAt(b)
      const key = linkKeyCache.get(
        source,
        target,
        () => `${mark}${JSON.stringify([source, target])}`,
      )
      const weight = hierarchy.linkCount[link] ?? 0
      const low = lowZoom(hierarchy.linkLow[link] ?? 0)
      const high = highZoom(hierarchy.linkHigh[link] ?? 0)
      const slot = edgeSource.find(key)
      const old = slot?.value
      let item: Link
      if (
        old instanceof Link &&
        old.count === weight &&
        old.minZoom === low &&
        old.maxZoom === high &&
        cleanEnd(a) &&
        cleanEnd(b)
      ) {
        Link.adopt(old, shared, a, b)
        item = old
      } else {
        item = new Link(shared, a, b, key, source, target, weight, low, high)
      }
      edgeSource.put(key, slot, item)
    }
    linkKeyCache.end()
    const nextLevels = new Map<Key, number>()
    const changed: Key[] = []
    for (let node = 0; node < count; node++) {
      const key = reading.keys[node] as Key
      const level = lowZoom(hierarchy.nodeLevel[node] ?? 0)
      if (level !== null) nextLevels.set(key, level)
      if ((levelOf.get(key) ?? null) !== level) changed.push(key)
    }
    levelOf = nextLevels
    levels = Object.freeze(Array.from(zooms.subarray(0, levelCount)))
    finest = levelCount > 0 ? (zooms[levelCount] ?? null) : null
    groupSource.commit()
    edgeSource.commit()
    if (changed.length > 0) graph.refresh({ nodes: changed })
    return {
      reading,
      hierarchy,
      groups,
      scene: -1,
      leafIndex: reading.index.slice(),
      groupIndex: new Int32Array(0),
      sumX: new Float64Array(count + 1),
      sumY: new Float64Array(count + 1),
    }
  }

  function follow<S extends string, M extends Mark>(
    graph: GraphCore<S, M>,
    marks: ZoomClusterMarks<M>,
  ): () => void {
    if (attached !== null) throw new TypeError(`${caller}: it already follows a graph`)
    const core = graph as unknown as GraphCore
    const internals = internalsOf(core, `${caller}.follow`)
    const names = marks as ZoomClusterMarks
    if (!graph.destroyed && slotOf(internals, 'nodes', names.nodes) < 0) {
      throw new TypeError(`${caller}: no node mark is named "${names.nodes}"`)
    }
    if (
      !graph.destroyed &&
      names.edges !== undefined &&
      slotOf(internals, 'edges', names.edges) < 0
    ) {
      throw new TypeError(`${caller}: no edge mark is named "${names.edges}"`)
    }
    let structure: Structure | null = null
    let last: Reading | null = null
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let pending = true
    let dragging = false
    let held: ReadonlySet<Key> = new Set()
    let seenScene = -1
    let seenPositions = -1
    let meansAt = -1

    function check(): 'pushed' | 'busy' | 'done' {
      pending = false
      if (stopped) return 'done'
      if (dragging) return 'done'
      if (!internals.idle()) {
        pending = true
        return 'busy'
      }
      const reading = read(internals, names)
      if (reading === null || (last !== null && sameReading(last, reading))) return 'done'
      checkKey(internals, reading)
      structure = compute(core, reading, last)
      last = reading
      meansAt = -1
      return 'pushed'
    }

    function run(): void {
      timer = undefined
      if (stopped || dragging) return
      if (check() === 'busy') timer = setTimeout(run, retry)
    }

    function schedule(): void {
      if (timer === undefined && !stopped && !dragging) timer = setTimeout(run, 0)
    }

    function resolve(current: Structure, scene: number): void {
      const { reading, hierarchy, groups } = current
      const keys = internals.scene.nodes.keys
      const leafIndex = current.leafIndex
      for (let node = 0; node < reading.keys.length; node++) {
        const key = reading.keys[node] as Key
        if (keys[leafIndex[node] ?? -1] !== key) leafIndex[node] = internals.indexOf('nodes', key)
      }
      const groupIndex = new Int32Array(hierarchy.groups)
      for (let group = 0; group < groups.length; group++) {
        groupIndex[group] = internals.indexOf('nodes', (groups[group] as Group).key)
      }
      current.groupIndex = groupIndex
      current.scene = scene
    }

    function followMeans(current: Structure, scene: number): void {
      if (current.scene !== scene) resolve(current, scene)
      const { hierarchy, leafIndex, groupIndex, sumX, sumY } = current
      const positions = internals.positions
      const count = leafIndex.length
      const { leaves, start, groupWeight } = hierarchy
      for (let at = 0; at < count; at++) {
        const index = leafIndex[leaves[at] ?? 0] ?? -1
        const usable = index >= 0 && positions.placed[index] === 1
        sumX[at + 1] = (sumX[at] ?? 0) + (usable ? internals.baseX(index) : 0)
        sumY[at + 1] = (sumY[at] ?? 0) + (usable ? internals.baseY(index) : 0)
      }
      for (let group = 0; group < groupIndex.length; group++) {
        const index = groupIndex[group] ?? -1
        if (index < 0) continue
        const key = (current.groups[group] as Group).key
        if (held.has(key) || internals.spreads(index)) continue
        const from = start[count + group] ?? 0
        const weight = groupWeight[group] ?? 0
        if (weight <= 0) continue
        const x = ((sumX[from + weight] ?? 0) - (sumX[from] ?? 0)) / weight
        const y = ((sumY[from + weight] ?? 0) - (sumY[from] ?? 0)) / weight
        if (Number.isFinite(x) && Number.isFinite(y) && !positions.holds(index, x, y)) {
          positions.set(index, x, y)
        }
      }
    }

    function frame(): void {
      if (stopped) return
      const stamp = internals.stamp()
      if (structure !== null && stamp.positions !== meansAt) {
        followMeans(structure, stamp.scene)
        meansAt = internals.stamp().positions
      }
      const now = internals.stamp()
      if (now.scene !== seenScene || now.positions !== seenPositions) {
        seenScene = now.scene
        seenPositions = now.positions
        pending = true
      }
      if (pending) schedule()
    }

    function moveMembers(keys: readonly Key[]): void {
      const dropped = new Set(keys)
      const moves = new Map<Key, { x: number; y: number }>()
      const positions = internals.positions
      for (const key of keys) {
        const group = groupSource.get(key)
        if (!(group instanceof Group)) continue
        const index = internals.indexOf('nodes', key)
        if (index < 0) continue
        const dx = positions.x(index) - group.x
        const dy = positions.y(index) - group.y
        if (dx === 0 && dy === 0) continue
        for (const member of group.members) {
          if (dropped.has(member) || moves.has(member)) continue
          const at = internals.indexOf('nodes', member)
          if (at < 0 || positions.placed[at] !== 1) continue
          moves.set(member, { x: positions.x(at) + dx, y: positions.y(at) + dy })
        }
      }
      if (moves.size > 0) core.positions.set(moves, { duration: 0 })
    }

    const offStart = core.on('dragstart', (event) => {
      dragging = true
      held = new Set(event.keys)
    })
    const offEnd = core.on('dragend', (event) => {
      dragging = false
      held = new Set()
      if (stopped) return
      moveMembers(event.keys)
      pending = true
      schedule()
    })

    let unwatch: (() => void) | null = null

    function stop(): void {
      if (stopped) return
      stopped = true
      clearTimeout(timer)
      offStart()
      offEnd()
      unwatch?.()
      if (attached === attachment) attached = null
    }

    const attachment: Attachment = { graph: core, check }
    attached = attachment
    unwatch = internals.watch({ frame, destroy: stop })
    if (!stopped) schedule()
    return stop
  }

  return {
    nodes: groupSource,
    edges: edgeSource,
    minZoom(datum: N): number | null {
      const key = keyOf(datum)
      return isKey(key) ? (levelOf.get(key) ?? null) : null
    },
    minZoomOf,
    get levels(): readonly number[] {
      return levels
    },
    get maxZoom(): number | null {
      return finest
    },
    layout<T>(inner: Layout<T>): Layout<T> {
      const given = inner as Layout<never>
      const found = wrappers.find((entry) => sameInner(entry.inner, given))
      if (found) return found.wrapper as Layout<T>
      const wrapper = clusterLayout(inner, isCluster)
      wrappers.push({ inner: given, wrapper: wrapper as Layout<never> })
      return wrapper
    },
    follow,
    async settled(): Promise<void> {
      for (;;) {
        const current = attached
        if (current === null) return
        await current.graph.settled()
        if (attached !== current) return
        const result = current.check()
        if (result === 'done') return
      }
    },
  }
}
