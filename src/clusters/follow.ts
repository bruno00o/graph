import { isKey, toAccessor } from '../core/accessor'
import { dev } from '../dev'
import type { GraphCore } from '../host/graph-instance'
import { type GraphInternals, internalsOf } from '../host/internals'
import type {
  Accessor,
  Key,
  KeyChannel,
  Layout,
  LiveSource,
  Mark,
  MarkName,
  SourceChange,
} from '../types'
import type { Hierarchy } from './hierarchy'
import type { ClusterEdge, ClusterNode } from './index'
import {
  type ClusterJob,
  type ClusterResult,
  ClusterTask,
  type PreviousClusters,
  runClusters,
} from './job'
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
import { type Reading, readScene, type Steps, sameKeys, sameReading } from './read'
import { ClusterWorkers } from './workers'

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
const firstBatch = 2048
const leastBatch = 256
const stride = 4096

interface Stamp {
  readonly scene: number
  readonly positions: number
}

interface Applied {
  readonly keys: readonly Key[]
  readonly keyIndex: Map<Key, number>
  readonly edgeKeys: readonly Key[]
  edgeIndex: Map<Key, number> | null
  readonly source: Int32Array
  readonly target: Int32Array
  readonly zooms: Float64Array
  readonly hierarchy: Hierarchy
  readonly levelZoom: Float64Array
  readonly groups: readonly Group[]
  readonly links: readonly Link[]
}

interface Mapping {
  readonly nodeOf: Int32Array | null
  readonly edgeOf: Int32Array | null
  readonly keyIndex: Map<Key, number>
  readonly edgeIndex: Map<Key, number> | null
}

interface Built {
  readonly groups: Group[]
  readonly links: Link[]
  readonly groupChanges: SourceChange<ClusterNode>[]
  readonly edgeChanges: SourceChange<ClusterEdge>[]
  readonly refresh: Key[]
  readonly groupDeletes: SourceChange<ClusterNode>[]
  readonly edgeDeletes: SourceChange<ClusterEdge>[]
}

interface Structure {
  readonly keys: readonly Key[]
  readonly hierarchy: Hierarchy
  readonly groups: readonly Group[]
  scene: number
  leafIndex: Int32Array
  groupIndex: Int32Array
  sumX: Float64Array
  sumY: Float64Array
}

const breath: unique symbol = Symbol('breath')

interface Compute {
  readonly job: ClusterJob
}

type Signal = undefined | Compute | typeof breath
type Outcome = 'same' | 'stale' | 'applied' | 'gone'

interface Run {
  scene: number
  positions: number
  committed: boolean
  sync: boolean
  running: boolean
  cancelled: boolean
  waiting: boolean
  local: ClusterTask | null
  input: ClusterResult | undefined
  gen: Generator<Signal, Outcome, ClusterResult | undefined> | null
  readonly done: Promise<void>
  readonly resolve: () => void
}

interface Attachment {
  readonly graph: GraphCore
  settle(): 'busy' | 'done' | Promise<void>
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

function nullable(value: number): number | null {
  return Number.isNaN(value) ? null : value
}

function part<T>(list: T[], from: number, to: number): T[] {
  return from === 0 && to === list.length ? list : list.slice(from, to)
}

function previousOf(state: Applied): PreviousClusters {
  const { hierarchy } = state
  return {
    count: state.keys.length,
    zooms: state.zooms,
    nodeLevel: hierarchy.nodeLevel,
    start: hierarchy.start,
    leaves: hierarchy.leaves,
    groups: hierarchy.groups,
    groupLow: hierarchy.groupLow,
    groupHigh: hierarchy.groupHigh,
    groupWeight: hierarchy.groupWeight,
    groupX: hierarchy.groupX,
    groupY: hierarchy.groupY,
    links: hierarchy.links,
    linkA: hierarchy.linkA,
    linkB: hierarchy.linkB,
    linkCount: hierarchy.linkCount,
    linkLow: hierarchy.linkLow,
    linkHigh: hierarchy.linkHigh,
    source: state.source,
    target: state.target,
  }
}

function* indexKeys(keys: readonly Key[]): Steps<Map<Key, number>> {
  const index = new Map<Key, number>()
  for (let at = 0; at < keys.length; at++) {
    index.set(keys[at] as Key, at)
    if (at % stride === stride - 1) yield
  }
  return index
}

function* deletions<T extends { readonly key: Key }>(
  source: ClusterSource<T>,
  old: readonly T[],
  gone: Int32Array,
): Steps<SourceChange<T>[]> {
  const changes: SourceChange<T>[] = []
  if (gone.length === 0) return changes
  const leaving = new Set<T>()
  for (const at of gone) leaving.add(old[at] as T)
  let seen = 0
  for (const [key, value] of source.entries()) {
    if (leaving.has(value)) changes.push({ type: 'delete', key, value })
    if (++seen % stride === 0) yield
  }
  return changes
}

function* mapKeys(previous: Applied | null, reading: Reading): Steps<Mapping> {
  const { keys, edgeKeys } = reading
  if (previous === null) {
    return { nodeOf: null, edgeOf: null, keyIndex: yield* indexKeys(keys), edgeIndex: null }
  }
  let keyIndex = previous.keyIndex
  let nodeOf: Int32Array | null = null
  if (!(yield* sameKeys(previous.keys, keys))) {
    keyIndex = yield* indexKeys(keys)
    nodeOf = new Int32Array(keys.length)
    for (let at = 0; at < keys.length; at++) {
      nodeOf[at] = previous.keyIndex.get(keys[at] as Key) ?? -1
      if (at % stride === stride - 1) yield
    }
  }
  let edgeIndex = previous.edgeIndex
  let edgeOf: Int32Array | null = null
  if (!(yield* sameKeys(previous.edgeKeys, edgeKeys))) {
    const known = previous.edgeIndex ?? (yield* indexKeys(previous.edgeKeys))
    previous.edgeIndex = known
    edgeOf = new Int32Array(edgeKeys.length)
    for (let at = 0; at < edgeKeys.length; at++) {
      edgeOf[at] = known.get(edgeKeys[at] as Key) ?? -1
      if (at % stride === stride - 1) yield
    }
    edgeIndex = null
  }
  return { nodeOf, edgeOf, keyIndex, edgeIndex }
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
  let applied: Applied | null = null
  let levels: readonly number[] = Object.freeze([])
  let finest: number | null = null
  let attached: Attachment | null = null
  let warned = false

  const isCluster = (key: Key | undefined): boolean => key !== undefined && groupSource.has(key)

  function minZoomOf(key: Key): number | null {
    if (!isKey(key) || applied === null) return null
    const at = applied.keyIndex.get(key)
    return at === undefined ? null : nullable(applied.levelZoom[at] ?? Number.NaN)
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

  function* build(result: ClusterResult, reading: Reading, previous: Applied | null): Steps<Built> {
    const { hierarchy, zooms, groupPrev, groupKeep, linkPrev, linkKeep } = result
    const count = reading.keys.length
    const shared: Shared = {
      hierarchy,
      nodeKeys: reading.keys,
      edgeKeys: reading.edgeKeys,
      source: reading.source,
      target: reading.target,
      directed,
    }
    const lowZoom = (level: number): number | null =>
      level <= 0 ? null : (zooms[level] ?? 0) * low
    const highZoom = (level: number): number => (zooms[level + 1] ?? 0) * high
    const oldGroups = previous?.groups ?? []
    const oldLinks = previous?.links ?? []
    const groups: Group[] = []
    const groupChanges: SourceChange<ClusterNode>[] = []
    for (let group = 0; group < hierarchy.groups; group++) {
      const start = hierarchy.start[count + group] ?? 0
      const old = oldGroups[groupPrev[group] ?? -1]
      let item: Group
      if (old !== undefined && groupKeep[group] === 1) {
        Group.adopt(old, shared, start)
        item = old
      } else {
        const top = hierarchy.groupHigh[group] ?? 0
        const first = reading.keys[hierarchy.leaves[start] ?? 0] as Key
        const key = old?.key ?? `${mark}${top}${mark}${tagged(first)}`
        item = new Group(
          shared,
          key,
          start,
          hierarchy.groupWeight[group] ?? 0,
          hierarchy.groupX[group] ?? 0,
          hierarchy.groupY[group] ?? 0,
          lowZoom(hierarchy.groupLow[group] ?? 0),
          highZoom(top),
        )
        groupChanges.push({ type: old === undefined ? 'insert' : 'update', key, value: item })
      }
      groups.push(item)
      if (group % stride === stride - 1) yield
    }
    const groupDeletes = yield* deletions(groupSource, oldGroups, result.goneGroups)
    const keyAt = (element: number): Key =>
      element < count ? (reading.keys[element] as Key) : (groups[element - count] as Group).key
    const links: Link[] = []
    const edgeChanges: SourceChange<ClusterEdge>[] = []
    for (let link = 0; link < hierarchy.links; link++) {
      const a = hierarchy.linkA[link] ?? 0
      const b = hierarchy.linkB[link] ?? 0
      const old = oldLinks[linkPrev[link] ?? -1]
      let item: Link
      if (old !== undefined && linkKeep[link] === 1) {
        Link.adopt(old, shared, a, b)
        item = old
      } else {
        const source = keyAt(a)
        const target = keyAt(b)
        const key = old?.key ?? `${mark}${JSON.stringify([source, target])}`
        item = new Link(
          shared,
          a,
          b,
          key,
          source,
          target,
          hierarchy.linkCount[link] ?? 0,
          lowZoom(hierarchy.linkLow[link] ?? 0),
          highZoom(hierarchy.linkHigh[link] ?? 0),
        )
        edgeChanges.push({ type: old === undefined ? 'insert' : 'update', key, value: item })
      }
      links.push(item)
      if (link % stride === stride - 1) yield
    }
    const edgeDeletes = yield* deletions(edgeSource, oldLinks, result.goneLinks)
    const refresh: Key[] = []
    const { changed } = result
    for (let at = 0; at < changed.length; at++) {
      refresh.push(reading.keys[changed[at] ?? 0] as Key)
      if (at % stride === stride - 1) yield
    }
    return { groups, links, groupChanges, edgeChanges, refresh, groupDeletes, edgeDeletes }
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
    const work = internals.work
    const sync = !work.workers
    const aim = work.slice * 3
    const workers = new ClusterWorkers()
    let structure: Structure | null = null
    let last: Reading | null = null
    let task: Run | null = null
    let checked: Stamp | null = null
    let forced = false
    let stopped = false
    let checkTimer: ReturnType<typeof setTimeout> | undefined
    let pumpTimer: ReturnType<typeof setTimeout> | undefined
    let dragging = false
    let held: ReadonlySet<Key> = new Set()
    let meansAt = -1

    function dirty(stamp: Stamp): boolean {
      return (
        forced ||
        checked === null ||
        stamp.scene !== checked.scene ||
        stamp.positions !== checked.positions
      )
    }

    function* deliver(run: Run, built: Built): Generator<Signal, boolean, unknown> {
      const { groupChanges, edgeChanges, refresh, groupDeletes, edgeDeletes } = built
      const total =
        groupChanges.length +
        edgeChanges.length +
        refresh.length +
        groupDeletes.length +
        edgeDeletes.length
      if (run.sync || total <= firstBatch) {
        const now = internals.stamp()
        const foreign = now.scene !== run.scene || now.positions !== run.positions
        groupSource.apply(
          groupDeletes.length > 0 ? groupChanges.concat(groupDeletes) : groupChanges,
        )
        edgeSource.apply(edgeDeletes.length > 0 ? edgeChanges.concat(edgeDeletes) : edgeChanges)
        if (refresh.length > 0) core.refresh({ nodes: refresh })
        internals.idle()
        if (!foreign) checked = internals.stamp()
        return foreign
      }
      const parts: readonly (readonly [number, (from: number, to: number) => void])[] = [
        [groupChanges.length, (from, to) => groupSource.apply(part(groupChanges, from, to))],
        [edgeChanges.length, (from, to) => edgeSource.apply(part(edgeChanges, from, to))],
        [refresh.length, (from, to) => core.refresh({ nodes: part(refresh, from, to) })],
        [edgeDeletes.length, (from, to) => edgeSource.apply(part(edgeDeletes, from, to))],
        [groupDeletes.length, (from, to) => groupSource.apply(part(groupDeletes, from, to))],
      ]
      yield breath
      const rates = parts.map(() => aim / firstBatch)
      const done = parts.map(() => 0)
      let expected: Stamp = { scene: run.scene, positions: run.positions }
      let foreign = false
      let kind = 0
      while (kind < parts.length) {
        const now = internals.stamp()
        if (now.scene !== expected.scene || now.positions !== expected.positions) foreign = true
        const begin = performance.now()
        let budget = aim
        let used = 0
        const touched: number[] = []
        while (kind < parts.length && (run.sync || budget > 0)) {
          const [length, apply] = parts[kind] as (typeof parts)[number]
          const from = done[kind] ?? 0
          const left = length - from
          if (left <= 0) {
            kind++
            continue
          }
          const rate = rates[kind] ?? 1
          const count = run.sync
            ? left
            : Math.min(left, Math.max(leastBatch, Math.floor(budget / rate)))
          apply(from, from + count)
          done[kind] = from + count
          budget -= count * rate
          used += count * rate
          touched.push(kind)
          if (count < left) break
          kind++
        }
        internals.idle()
        expected = internals.stamp()
        const spent = performance.now() - begin
        const factor = Math.min(8, Math.max(0.5, spent / Math.max(used, 1e-3)))
        for (const each of touched) rates[each] = (rates[each] ?? 1) * factor
        if (kind < parts.length) yield breath
      }
      if (!foreign) checked = internals.stamp()
      return foreign
    }

    function* pass(run: Run): Generator<Signal, Outcome, ClusterResult | undefined> {
      const nodeSlot = slotOf(internals, 'nodes', names.nodes)
      if (nodeSlot < 0) return 'same'
      const edgeSlot = names.edges === undefined ? -1 : slotOf(internals, 'edges', names.edges)
      const reading = yield* readScene(internals, nodeSlot, edgeSlot)
      if (last !== null && (yield* sameReading(last, reading))) return 'same'
      checkKey(internals, reading)
      const previous = applied
      const mapping = yield* mapKeys(previous, reading)
      const job: ClusterJob = {
        x: reading.x,
        y: reading.y,
        source: reading.source,
        target: reading.target,
        radius,
        minZoom,
        maxZoom,
        directed,
        low,
        high,
        previous: previous === null ? null : previousOf(previous),
        nodeOf: mapping.nodeOf,
        edgeOf: mapping.edgeOf,
        fresh: last === null,
      }
      const result = yield { job }
      if (result === undefined) return 'gone'
      const quiet = internals.idle()
      const stamp = internals.stamp()
      if (
        run.cancelled ||
        !quiet ||
        dragging ||
        stamp.scene !== run.scene ||
        stamp.positions !== run.positions
      ) {
        return 'stale'
      }
      run.committed = true
      structure = null
      const built = yield* build(result, reading, previous)
      const levelCount = Math.max(0, result.zooms.length - 1)
      applied = {
        keys: reading.keys,
        keyIndex: mapping.keyIndex,
        edgeKeys: reading.edgeKeys,
        edgeIndex: mapping.edgeIndex,
        source: reading.source,
        target: reading.target,
        zooms: result.zooms,
        hierarchy: result.hierarchy,
        levelZoom: result.levelZoom,
        groups: built.groups,
        links: built.links,
      }
      levels = Object.freeze(Array.from(result.zooms.subarray(0, levelCount)))
      finest = levelCount > 0 ? (result.zooms[levelCount] ?? null) : null
      last = reading
      const foreign = yield* deliver(run, built)
      const count = reading.keys.length
      structure = {
        keys: reading.keys,
        hierarchy: result.hierarchy,
        groups: built.groups,
        scene: -1,
        leafIndex: reading.index.slice(),
        groupIndex: new Int32Array(0),
        sumX: new Float64Array(count + 1),
        sumY: new Float64Array(count + 1),
      }
      meansAt = foreign ? -1 : internals.stamp().positions
      return 'applied'
    }

    function begin(): Run {
      const stamp = internals.stamp()
      forced = false
      let resolve: () => void = () => {}
      const done = new Promise<void>((settle) => {
        resolve = settle
      })
      const run: Run = {
        scene: stamp.scene,
        positions: stamp.positions,
        committed: false,
        sync,
        running: false,
        cancelled: false,
        waiting: false,
        local: null,
        input: undefined,
        gen: null,
        done,
        resolve,
      }
      run.gen = pass(run)
      task = run
      if (sync) advance(run)
      else pump()
      return run
    }

    function advance(run: Run): 'more' | 'wait' | 'done' {
      const gen = run.gen as Generator<Signal, Outcome, ClusterResult | undefined>
      const until = performance.now() + work.slice
      run.running = true
      try {
        for (;;) {
          const local = run.local
          if (local !== null) {
            if (!local.step()) {
              if (!run.sync && performance.now() >= until) return 'more'
              continue
            }
            run.input = local.result()
            run.local = null
          }
          const input = run.input
          run.input = undefined
          const next = gen.next(input)
          if (run.cancelled) {
            run.running = false
            end(run, 'gone')
            return 'done'
          }
          if (next.done) {
            run.running = false
            end(run, next.value)
            return 'done'
          }
          const signal = next.value
          if (signal === breath) {
            if (run.sync) continue
            return 'more'
          }
          if (signal !== undefined) {
            const { job } = signal
            if (run.sync) {
              run.input = runClusters(job)
              continue
            }
            const waits = workers.run(
              job,
              (result) => resume(run, result),
              () => fallback(run, job),
            )
            if (waits) {
              run.waiting = true
              return 'wait'
            }
            run.local = new ClusterTask(job)
            continue
          }
          if (!run.sync && performance.now() >= until) return 'more'
        }
      } finally {
        run.running = false
      }
    }

    function pump(): void {
      clearTimeout(pumpTimer)
      pumpTimer = undefined
      const run = task
      if (run === null || run.waiting || run.running) return
      if (advance(run) === 'more' && task === run) pumpTimer = setTimeout(pump, 0)
    }

    function resume(run: Run, result: ClusterResult): void {
      if (task !== run) return
      run.waiting = false
      run.input = result
      pump()
    }

    function fallback(run: Run, job: ClusterJob): void {
      if (task !== run) return
      run.waiting = false
      run.local = new ClusterTask(job)
      pump()
    }

    function end(run: Run, outcome: Outcome): void {
      if (task === run) {
        task = null
        clearTimeout(pumpTimer)
        pumpTimer = undefined
      }
      if (run.waiting) workers.cancel()
      run.waiting = false
      run.local = null
      run.gen?.return('gone')
      if (outcome === 'same' && !run.cancelled) {
        checked = { scene: run.scene, positions: run.positions }
      }
      run.resolve()
      if (!stopped && !dragging && task === null && dirty(internals.stamp())) schedule()
    }

    function abandon(run: Run): void {
      if (task !== run || run.committed) return
      run.cancelled = true
      if (run.running) return
      end(run, 'gone')
    }

    function check(): void {
      checkTimer = undefined
      if (stopped || dragging || task !== null) return
      const quiet = internals.idle()
      if (stopped || dragging || task !== null) return
      if (!dirty(internals.stamp())) return
      if (!quiet) {
        checkTimer = setTimeout(check, retry)
        return
      }
      begin()
    }

    function schedule(): void {
      if (checkTimer === undefined && !stopped && !dragging && task === null) {
        checkTimer = setTimeout(check, 0)
      }
    }

    function settle(): 'busy' | 'done' | Promise<void> {
      if (stopped || dragging) return 'done'
      if (task !== null) return task.done
      const quiet = internals.idle()
      if (stopped || dragging) return 'done'
      const running = task as Run | null
      if (running !== null) return running.done
      if (!dirty(internals.stamp())) return 'done'
      if (!quiet) return 'busy'
      const run = begin()
      return sync ? 'busy' : run.done
    }

    function resolve(current: Structure, scene: number): void {
      const { keys, hierarchy, groups } = current
      const sceneKeys = internals.scene.nodes.keys
      const leafIndex = current.leafIndex
      for (let node = 0; node < keys.length; node++) {
        const key = keys[node] as Key
        if (sceneKeys[leafIndex[node] ?? -1] !== key) {
          leafIndex[node] = internals.indexOf('nodes', key)
        }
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
      const run = task
      if (
        run !== null &&
        !run.committed &&
        (stamp.scene !== run.scene || stamp.positions !== run.positions)
      ) {
        abandon(run)
      }
      if (structure !== null && stamp.positions !== meansAt) {
        followMeans(structure, stamp.scene)
        const after = internals.stamp().positions
        meansAt = after
        if (after !== stamp.positions) {
          if (task !== null && !task.committed && task.positions === stamp.positions) {
            task.positions = after
          }
          if (
            checked !== null &&
            checked.scene === stamp.scene &&
            checked.positions === stamp.positions
          ) {
            checked = { scene: stamp.scene, positions: after }
          }
        }
      }
      if (task === null && dirty(internals.stamp())) schedule()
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
      if (task !== null) abandon(task)
    })
    const offEnd = core.on('dragend', (event) => {
      dragging = false
      held = new Set()
      if (stopped) return
      moveMembers(event.keys)
      forced = true
      schedule()
    })

    let unwatch: (() => void) | null = null

    function stop(): void {
      if (stopped) return
      stopped = true
      clearTimeout(checkTimer)
      checkTimer = undefined
      offStart()
      offEnd()
      unwatch?.()
      const run = task
      if (run !== null) {
        if (!run.committed) abandon(run)
        else {
          run.sync = true
          if (!run.running) {
            clearTimeout(pumpTimer)
            pumpTimer = undefined
            advance(run)
          }
        }
      }
      workers.close()
      if (attached === attachment) attached = null
    }

    const attachment: Attachment = { graph: core, settle }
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
      return isKey(key) ? minZoomOf(key) : null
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
        const result = current.settle()
        if (result === 'done') return
        if (result !== 'busy') await result
      }
    },
  }
}
