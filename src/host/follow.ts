import { isKey } from '../core/accessor'
import { cancelTurn, defer, type Turn } from '../core/chain'
import type { EdgeColumns } from '../core/columns'
import { wrapShift } from '../core/edge-waypoints'
import type { FollowContext, FollowHost } from '../core/follow'
import { worldSize } from '../core/geo'
import type { GraphChanges, GraphModel } from '../core/graph-model'
import { guardedAccessor } from '../core/guarded'
import type { AnyIssue } from '../core/issues'
import { maxLayerSlots } from '../core/mark-layers'
import { nodeOutline, type Outline } from '../core/route-shape'
import { carriersOf } from '../core/support'
import type { EdgeMark, Key, Mark } from '../types'
import { FollowChain } from './follow-chain'
import { type LaneLine, LanePacks, type LaneSource } from './follow-lanes'

export const followCornerRadius = 16

const followLaneGap = 8
const laneZoomStep = 1.25

function rankOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

type Read = (datum: unknown) => unknown

type Store = NonNullable<EdgeColumns['waypoints']>

function emptyOutline(): Outline {
  return { x: 0, y: 0, shape: 0, radius: 0, halfWidth: 0, halfHeight: 0, corner: 0, trim: 0 }
}

class ChainFollow implements FollowHost {
  readonly #model: GraphModel
  readonly #context: FollowContext
  readonly #readers = new WeakMap<EdgeMark<unknown>, Read | null>()
  readonly #lanes = new WeakMap<EdgeMark<unknown>, { gap: number; rank: Read | null } | null>()
  readonly #markOrder = new Map<EdgeMark<unknown>, number>()
  readonly #nodeSlots = new Map<Mark, number>()
  readonly #groups = new Int16Array(maxLayerSlots + 1).fill(-1)
  #heights: Float32Array | null = null
  #grouped: Float32Array | null = null
  #judged = false
  readonly #lists = new Map<Key, readonly Key[]>()
  readonly #ranks = new Map<Key, number>()
  readonly #missing = new Map<Key, Set<Key>>()
  readonly #start = emptyOutline()
  readonly #end = emptyOutline()
  readonly #chain = new FollowChain()
  readonly #dirty = new Set<Key>()
  readonly #queue: Key[] = []
  readonly #seedEdges = new Set<Key>()
  readonly #seedNodes: number[] = []
  #followers: Map<Key, Key[]> | null = null
  #incident: Map<number, Key[]> | null = null
  #depths = new Map<Key, number>()
  #active = false
  #full = false
  #overflow = false
  #issueVersion = 0
  #version = 0
  #positionsVersion = -1
  #applied: GraphChanges | null = null
  #order: Key[] = []
  #laneZoom = Number.NaN
  #orderVersion = -1
  readonly #gaps = new Map<Key, number>()
  readonly #relink = new Set<Key>()
  readonly #packs: LanePacks
  #widths: Float64Array = new Float64Array(16)
  #d: Float64Array = new Float64Array(16)
  #timer: ReturnType<typeof setTimeout> | undefined = undefined
  #turn: Turn | undefined = undefined
  #inserting: Key[] = []
  #insertAt = 0
  readonly #waiting = new Set<Key>()
  #lineQueue: Key[] = []
  #lineAt = 0
  #shownEnd = 0
  #queued = false

  constructor(model: GraphModel, context: FollowContext) {
    this.#model = model
    this.#context = context
    const { positions } = context
    const source: LaneSource = {
      edge: (key) => model.edge(key),
      list: (key) => this.#lists.get(key),
      x: (node) => positions.x(node),
      y: (node) => positions.y(node),
      waypoints: (index) => {
        const store = context.edges.waypoints
        const count = store?.count[index] ?? 0
        return store && count > 0 ? { first: store.start[index] ?? 0, count } : null
      },
      point: (at, axis) => context.edges.waypoints?.points[at * 2 + axis] ?? 0,
      wrap: () => context.wrap(),
    }
    this.#packs = new LanePacks(source)
  }

  get pending(): boolean {
    return (
      (this.#packs.stale && this.#packs.size > 0) ||
      this.#ordering ||
      this.#waiting.size > 0 ||
      this.#full ||
      this.#zoomed() ||
      (this.#lists.size > 0 && this.#context.positions.version !== this.#positionsVersion)
    )
  }

  #zoomed(): boolean {
    if (!this.#packs.anyWide) return false
    const zoom = this.#context.zoom()
    const reference = this.#laneZoom
    return zoom > reference * laneZoomStep || zoom * laneZoomStep < reference
  }

  get #ordering(): boolean {
    return this.#relink.size > 0 || this.#insertAt < this.#inserting.length || this.#packs.busy
  }

  destroy(): void {
    clearTimeout(this.#timer)
    this.#timer = undefined
    cancelTurn(this.#turn)
    this.#turn = undefined
    this.#active = false
  }

  get active(): boolean {
    return this.#active
  }

  get issueVersion(): number {
    return this.#issueVersion
  }

  setMarks(marks: readonly Mark[]): void {
    this.#markOrder.clear()
    this.#nodeSlots.clear()
    marks.forEach((mark, index) => {
      if (mark.type === 'edges') this.#markOrder.set(mark as EdgeMark<unknown>, index)
      if (mark.type === 'nodes') this.#nodeSlots.set(mark, this.#nodeSlots.size)
    })
    if (this.#active) return
    this.#active = marks.some(
      (mark) => mark.type === 'edges' && (mark as EdgeMark<unknown>).options.follow !== undefined,
    )
    if (this.#active) this.#context.positions.trackMoves()
  }

  apply(changes: GraphChanges): void {
    if (!this.#active) return
    this.#applied = changes
    this.#seed(changes)
    const model = this.#model
    const edges = changes.edges
    if (edges.added.length > 0 || edges.updated.length > 0 || edges.removed.length > 0) {
      this.#incident = null
    }
    let changed = false
    const removed = edges.removed
    const up = removed.length > 0 && this.#lists.size > 0 ? this.#upward() : this.#followers
    for (const { key } of removed) {
      if (model.edge(key)) continue
      if (this.#unlink(key)) changed = true
      if (this.#ranks.delete(key)) changed = true
      if (this.#gaps.delete(key)) this.#relink.add(key)
      if (this.#packs.size > 0) {
        this.#packs.forgetAngles(key)
        this.#packs.stale = true
      }
      const dependents = up?.get(key)
      if (!dependents || dependents.length === 0) continue
      changed = true
      for (const dependent of dependents) {
        if (model.edge(dependent)) this.#miss(key, dependent)
        if (this.#gaps.has(dependent)) this.#relink.add(dependent)
      }
    }
    if (this.#missing.size > 0) {
      for (const { key } of edges.added) {
        if (this.#missing.delete(key)) this.#issueVersion++
      }
    }
    let lastMark: EdgeMark<unknown> | null = null
    let read: Read | null = null
    let lane: { gap: number; rank: Read | null } | null = null
    for (const refs of [edges.added, edges.updated]) {
      for (const { key, index } of refs) {
        const record = model.edgeAt(index)
        if (!record || record.key !== key) continue
        if (record.mark !== lastMark) {
          lastMark = record.mark
          read = this.#reader(lastMark)
          lane = this.#lane(lastMark)
        }
        if (this.#gaps.size > 0) this.#carrierMoved(key, refs === edges.added)
        if (!read) {
          if (this.#unlink(key)) changed = true
          if (this.#ranks.delete(key)) changed = true
          if (this.#gaps.delete(key)) this.#relink.add(key)
          continue
        }
        const keys = carriersOf(read(record.datum))
        const rank = lane?.rank ? rankOf(lane.rank(record.datum)) : null
        const gap = lane && keys !== null ? lane.gap : null
        const before = this.#lists.get(key) ?? null
        const beforeRank = this.#ranks.get(key) ?? null
        const beforeGap = this.#gaps.get(key) ?? null
        if (gap !== beforeGap || (gap !== null && (keys !== before || rank !== beforeRank))) {
          this.#relink.add(key)
          if (gap === null) this.#gaps.delete(key)
          else this.#gaps.set(key, gap)
        }
        if (keys === before && rank === beforeRank) continue
        changed = true
        if (before) this.#unlink(key)
        if (rank === null) this.#ranks.delete(key)
        else this.#ranks.set(key, rank)
        if (keys === null) continue
        this.#lists.set(key, keys)
        if (this.#followers) this.#link(this.#followers, key, keys)
        for (const carrier of keys) {
          if (isKey(carrier) && !model.edge(carrier)) this.#miss(carrier, key)
        }
      }
    }
    if (changed) this.#version++
  }

  changed(scene: GraphChanges): void {
    if (!this.#active) return
    if (scene !== this.#applied) this.#seed(scene)
    this.#applied = null
    this.#advance()
  }

  remeasured(): void {
    if (this.#lists.size > 0) this.#full = true
  }

  sync(): void {
    if (!this.#active) return
    const model = this.#model
    this.#lists.clear()
    this.#ranks.clear()
    this.#gaps.clear()
    this.#relink.clear()
    this.#packs.clear()
    this.#followers = null
    this.#incident = null
    if (this.#missing.size > 0) {
      this.#missing.clear()
      this.#issueVersion++
    }
    for (const record of model.edges()) {
      const read = this.#reader(record.mark)
      if (!read) continue
      const keys = carriersOf(read(record.datum))
      if (keys === null) continue
      this.#lists.set(record.key, keys)
      const lane = this.#lane(record.mark)
      const rank = lane?.rank ? rankOf(lane.rank(record.datum)) : null
      if (rank === null) this.#ranks.delete(record.key)
      else this.#ranks.set(record.key, rank)
      if (lane) {
        this.#gaps.set(record.key, lane.gap)
        this.#relink.add(record.key)
      }
      for (const carrier of keys) {
        if (isKey(carrier) && !model.edge(carrier)) this.#miss(carrier, record.key)
      }
    }
    this.#version++
    this.#orderVersion = -1
    this.#full = true
  }

  frame(): void {
    this.#advance()
    this.level()
  }

  level(): void {
    const heights = this.#lists.size > 0 ? this.#context.heights() : null
    this.#heights = heights
    if (!heights) return
    if (heights !== this.#grouped) this.#group(heights)
    const store = this.#context.edges.waypoints
    if (this.#judged || !store) return
    this.#judged = true
    for (const key of this.#ordered()) this.#judge(key, store, heights)
  }

  #group(heights: Float32Array): void {
    this.#grouped = heights
    const groups = this.#groups
    for (let slot = 0; slot < groups.length; slot++) {
      const group = heights.indexOf(heights[slot] ?? 0)
      if (groups[slot] === group) continue
      groups[slot] = group
      this.#judged = false
    }
  }

  #height(node: number, heights: Float32Array): number {
    const { nodes } = this.#context
    if (nodes.alive[node] === 1) return heights[nodes.slot[node] ?? -1] ?? 0
    const mark = this.#model.nodeAt(node)?.mark
    return (mark && heights[this.#nodeSlots.get(mark) ?? -1]) ?? 0
  }

  #judge(key: Key, store: Store, heights: Float32Array): void {
    const record = this.#model.edge(key)
    if (!record) return
    const height = this.#height(record.sourceIndex, heights)
    let found = false
    let crossing = this.#height(record.targetIndex, heights) !== height
    for (const carrier of this.#lists.get(key) ?? []) {
      const carried = isKey(carrier) ? this.#model.edge(carrier) : undefined
      if (!carried) continue
      found = true
      crossing ||=
        this.#height(carried.sourceIndex, heights) !== height ||
        this.#height(carried.targetIndex, heights) !== height ||
        (this.#lists.has(carried.key) && store.crossing[carried.index] === 1)
      if (crossing) break
    }
    store.cross(record.index, found && crossing)
  }

  #advance(): void {
    if (!this.#active) return
    if (this.#lists.size === 0) {
      this.#relane(Number.POSITIVE_INFINITY)
      this.#packs.settle()
      this.#forgetSeeds()
      this.#packs.placed.clear()
      this.#packs.widened.clear()
      this.#full = false
      this.#dropQueue()
      return
    }
    const { positions } = this.#context
    const moved = positions.takeMoved()
    const shifted = positions.version !== this.#positionsVersion
    this.#positionsVersion = positions.version
    if (shifted) {
      if (this.#packs.size > 0) this.#packs.stale = true
      if (moved === null) this.#full = true
      else for (const index of moved) this.#seedNodes.push(index)
    }
    this.#work(performance.now() + this.#context.slice, false)
  }

  collectIssues(into: AnyIssue[]): void {
    for (const [carrier, keys] of this.#missing) {
      for (const key of keys) into.push({ type: 'missing-carrier', kind: 'edges', key, carrier })
    }
  }

  #work(deadline: number, outside: boolean): void {
    if (!this.#active) return
    if (!this.#orderLanes(deadline)) {
      if (this.#full || this.#seedEdges.size > 0 || this.#seedNodes.length > 0) this.#judged = false
      this.#schedule()
      return
    }
    const store = this.#context.edges.waypoints
    if (!store) {
      this.#full = false
      this.#forgetSeeds()
      this.#dropQueue()
      return
    }
    const version = store.version
    if (this.#full) {
      this.#full = false
      this.#judged = false
      this.#forgetSeeds()
      this.#queueAll()
    } else {
      this.#rezoom()
      if (
        this.#seedNodes.length > 0 ||
        this.#seedEdges.size > 0 ||
        this.#packs.placed.size > 0 ||
        this.#packs.widened.size > 0
      ) {
        this.#recomputeDirty(store)
      }
    }
    const shown = this.#lineAt >= this.#shownEnd
    const done = this.#drain(store, deadline)
    if (!done) this.#schedule()
    if (
      outside &&
      store.version !== version &&
      (done || (!shown && this.#lineAt >= this.#shownEnd))
    ) {
      this.#context.request()
    }
  }

  #schedule(): void {
    if (this.#turn !== undefined || !this.#active) return
    this.#turn = defer(this.#pump)
  }

  readonly #pump = (): void => {
    this.#turn = undefined
    this.#work(performance.now() + this.#context.slice, true)
  }

  #orderLanes(deadline: number): boolean {
    this.#ordered()
    if (this.#packs.aiming && !this.#packs.settle(deadline)) return false
    if (!this.#relane(deadline)) return false
    if (this.#packs.stale) this.#rest()
    return this.#packs.settle(deadline)
  }

  #rezoom(): void {
    if (!this.#zoomed()) return
    const zoom = this.#context.zoom()
    const wide = [...this.#packs.wide()]
    this.#laneZoom = zoom
    const up = this.#upward()
    const cap = Math.max(8, this.#lists.size >> 3)
    const found = new Set<Key>()
    const stack: Key[] = []
    const reach = (carrier: Key): void => {
      const followers = up.get(carrier)
      if (!followers) return
      for (const key of followers) {
        if (found.has(key) || !this.#lists.has(key)) continue
        found.add(key)
        stack.push(key)
      }
    }
    for (const carrier of wide) reach(carrier)
    while (stack.length > 0 && found.size <= cap) reach(stack.pop() as Key)
    if (found.size > cap) {
      this.#queueAll()
      return
    }
    for (const key of found) this.#waiting.add(key)
    if (found.size > 0) this.#queued = true
  }

  #queueAll(): void {
    this.#laneZoom = this.#context.zoom()
    this.#packs.placed.clear()
    this.#packs.widened.clear()
    for (const key of this.#lists.keys()) this.#waiting.add(key)
    this.#queued = true
  }

  #dropQueue(): void {
    this.#waiting.clear()
    this.#lineQueue = []
    this.#lineAt = 0
    this.#shownEnd = 0
    this.#queued = false
  }

  #drain(store: Store, deadline: number): boolean {
    const waiting = this.#waiting
    if (waiting.size === 0) return true
    if (this.#queued) this.#line()
    const zoom = this.#context.zoom()
    const boxes = this.#context.boxes()
    const queue = this.#lineQueue
    let first = true
    while (this.#lineAt < queue.length) {
      if (!first && performance.now() >= deadline) return false
      const key = queue[this.#lineAt++] as Key
      if (!waiting.delete(key)) continue
      first = false
      this.#recomputeOne(key, store, zoom, boxes)
    }
    this.#dropQueue()
    return true
  }

  #line(): void {
    this.#queued = false
    const waiting = this.#waiting
    const order = this.#ordered()
    let keys: Key[]
    if (waiting.size * 8 < order.length) {
      const depths = this.#depths
      keys = [...waiting].sort((a, b) => (depths.get(a) ?? 0) - (depths.get(b) ?? 0))
    } else {
      keys = []
      for (const key of order) if (waiting.has(key)) keys.push(key)
    }
    const area = this.#area()
    if (!area) {
      this.#lineQueue = keys
      this.#lineAt = 0
      this.#shownEnd = 0
      return
    }
    const shown = new Set<Key>()
    for (let at = keys.length - 1; at >= 0; at--) {
      const key = keys[at] as Key
      if (!shown.has(key) && !this.#seen(key, area)) continue
      shown.add(key)
      for (const carrier of this.#lists.get(key) ?? []) {
        if (isKey(carrier) && waiting.has(carrier)) shown.add(carrier)
      }
    }
    const queue: Key[] = []
    for (const key of keys) if (shown.has(key)) queue.push(key)
    this.#shownEnd = queue.length
    for (const key of keys) if (!shown.has(key)) queue.push(key)
    this.#lineQueue = queue
    this.#lineAt = 0
  }

  #area(): readonly [number, number, number, number] | null {
    const view = this.#context.view()
    const { width, height } = this.#context.viewport()
    const zoom = view.zoom
    if (!(zoom > 0) || !(width > 0) || !(height > 0)) return null
    const half = Math.max(width, height) / zoom
    if (!Number.isFinite(half + view.x + view.y)) return null
    return [view.x - half, view.y - half, view.x + half, view.y + half]
  }

  #seen(key: Key, area: readonly [number, number, number, number]): boolean {
    const record = this.#model.edge(key)
    const store = this.#context.edges.waypoints
    if (!record || !store) return false
    const index = record.index
    if ((store.count[index] ?? 0) > 0) {
      const bounds = store.bounds
      return !(
        (bounds[index * 4] ?? 0) > area[2] ||
        (bounds[index * 4 + 2] ?? 0) < area[0] ||
        (bounds[index * 4 + 1] ?? 0) > area[3] ||
        (bounds[index * 4 + 3] ?? 0) < area[1]
      )
    }
    const { positions } = this.#context
    let minX = Math.min(positions.x(record.sourceIndex), positions.x(record.targetIndex))
    let maxX = Math.max(positions.x(record.sourceIndex), positions.x(record.targetIndex))
    let minY = Math.min(positions.y(record.sourceIndex), positions.y(record.targetIndex))
    let maxY = Math.max(positions.y(record.sourceIndex), positions.y(record.targetIndex))
    const steps = this.#packs.line(key)?.steps
    if (steps) {
      for (let at = 0; at < steps.length; at += 4) {
        const node = steps[at] as number
        if (node < 0) continue
        const x = positions.x(node)
        const y = positions.y(node)
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
    return !(minX > area[2] || maxX < area[0] || minY > area[3] || maxY < area[1])
  }

  #rest(): void {
    if (this.#packs.size === 0) {
      this.#packs.stale = false
      return
    }
    if (this.#context.busy()) {
      this.#wait()
      return
    }
    clearTimeout(this.#timer)
    this.#timer = undefined
    if (!this.#packs.aiming) this.#packs.reorder()
  }

  #wait(): void {
    if (this.#timer !== undefined) return
    this.#timer = setTimeout(() => {
      this.#timer = undefined
      if (!this.pending) return
      if (this.#context.busy()) this.#wait()
      else this.#context.request()
    }, this.#context.quiet)
  }

  #carrierMoved(key: Key, arrived: boolean): void {
    const dependents = this.#upward().get(key)
    if (arrived || this.#packs.size > 0) this.#packs.stale = true
    if (!dependents) return
    for (const dependent of dependents) {
      if (!this.#gaps.has(dependent) || this.#relink.has(dependent)) continue
      const line = this.#packs.line(dependent)
      const record = this.#model.edge(dependent)
      if (arrived || !line || !record || !this.#packs.sameWalk(line, record.sourceIndex)) {
        this.#relink.add(dependent)
      }
    }
  }

  #seed(changes: GraphChanges): void {
    const edges = changes.edges
    for (const refs of [edges.added, edges.updated, edges.removed]) {
      for (const { key } of refs) this.#seedEdges.add(key)
    }
    for (const { index } of changes.nodes.updated) this.#seedNodes.push(index)
  }

  #forgetSeeds(): void {
    this.#seedEdges.clear()
    this.#seedNodes.length = 0
  }

  #reader(mark: EdgeMark<unknown>): Read | null {
    let read = this.#readers.get(mark)
    if (read === undefined) {
      const channel = mark.options.follow
      read = channel === undefined ? null : guardedAccessor<unknown, unknown>(channel)
      this.#readers.set(mark, read)
    }
    return read
  }

  #lane(mark: EdgeMark<unknown>): { gap: number; rank: Read | null } | null {
    let lane = this.#lanes.get(mark)
    if (lane === undefined) {
      const options = mark.options.followLane
      lane = options
        ? {
            gap: options.gap ?? followLaneGap,
            rank: options.rank === undefined ? null : guardedAccessor(options.rank),
          }
        : null
      this.#lanes.set(mark, lane)
    }
    return lane
  }

  #miss(carrier: Key, key: Key): void {
    let keys = this.#missing.get(carrier)
    if (!keys) {
      keys = new Set()
      this.#missing.set(carrier, keys)
    }
    if (keys.has(key)) return
    keys.add(key)
    this.#issueVersion++
  }

  #unlink(key: Key): boolean {
    const carriers = this.#lists.get(key)
    if (!carriers) return false
    this.#lists.delete(key)
    const record = this.#model.edge(key)
    if (record) this.#context.edges.waypoints?.cross(record.index, false)
    if (this.#missing.size > 0) {
      for (const carrier of carriers) {
        const keys = isKey(carrier) ? this.#missing.get(carrier) : undefined
        if (!keys?.delete(key)) continue
        this.#issueVersion++
        if (keys.size === 0) this.#missing.delete(carrier)
      }
    }
    const up = this.#followers
    if (!up) return true
    for (const carrier of carriers) {
      const dependents = isKey(carrier) ? up.get(carrier) : undefined
      if (!dependents) continue
      const at = dependents.lastIndexOf(key)
      if (at < 0) continue
      dependents.splice(at, 1)
      if (dependents.length === 0) up.delete(carrier)
    }
    return true
  }

  #link(up: Map<Key, Key[]>, key: Key, carriers: readonly Key[]): void {
    for (const carrier of carriers) {
      if (!isKey(carrier)) continue
      const dependents = up.get(carrier)
      if (dependents) dependents.push(key)
      else up.set(carrier, [key])
    }
  }

  #upward(): Map<Key, Key[]> {
    if (this.#followers) return this.#followers
    const up = new Map<Key, Key[]>()
    for (const [key, carriers] of this.#lists) this.#link(up, key, carriers)
    this.#followers = up
    return up
  }

  #nodes(): Map<number, Key[]> {
    if (this.#incident) return this.#incident
    const model = this.#model
    const incident = new Map<number, Key[]>()
    const add = (key: Key, index: number): void => {
      const keys = incident.get(index)
      if (keys) keys.push(key)
      else incident.set(index, [key])
    }
    for (const key of this.#lists.keys()) {
      const record = model.edge(key)
      if (!record) continue
      add(key, record.sourceIndex)
      add(key, record.targetIndex)
    }
    for (const carrier of this.#upward().keys()) {
      const record = model.edge(carrier)
      if (!record) continue
      add(carrier, record.sourceIndex)
      add(carrier, record.targetIndex)
    }
    this.#incident = incident
    return incident
  }

  #ordered(): Key[] {
    if (this.#orderVersion !== this.#version) {
      const depths = new Map<Key, number>()
      const visiting = new Set<Key>()
      const depth = (key: Key): number => {
        const known = depths.get(key)
        if (known !== undefined) return known
        if (visiting.has(key)) return 0
        visiting.add(key)
        let best = 0
        for (const carrier of this.#lists.get(key) ?? []) {
          if (!isKey(carrier) || !this.#lists.has(carrier)) continue
          best = Math.max(best, depth(carrier))
        }
        visiting.delete(key)
        const value = best + 1
        depths.set(key, value)
        return value
      }
      const order = [...this.#lists.keys()]
      for (const key of order) depth(key)
      order.sort((a, b) => (depths.get(a) ?? 0) - (depths.get(b) ?? 0))
      this.#order = order
      this.#depths = depths
      this.#orderVersion = this.#version
    }
    return this.#order
  }

  #relane(deadline: number): boolean {
    const packs = this.#packs
    let first = true
    for (;;) {
      if (this.#insertAt >= this.#inserting.length) {
        if (this.#relink.size === 0) return true
        this.#inserting = [...this.#relink]
        this.#insertAt = 0
        this.#relink.clear()
        for (const key of this.#inserting) packs.remove(key)
      }
      const inserting = this.#inserting
      while (this.#insertAt < inserting.length) {
        if (!first && performance.now() >= deadline) return false
        first = false
        const key = inserting[this.#insertAt++] as Key
        const gap = this.#gaps.get(key)
        const keys = this.#lists.get(key)
        const record = this.#model.edge(key)
        if (gap === undefined || !keys || !record) continue
        packs.insert(
          key,
          keys,
          gap,
          this.#ranks.get(key) ?? 0,
          this.#arrival(key),
          record.sourceIndex,
        )
      }
      this.#inserting = []
      this.#insertAt = 0
    }
  }

  #takeLanes(): void {
    const packs = this.#packs
    for (const key of packs.placed) if (this.#lists.has(key)) this.#seedEdges.add(key)
    packs.placed.clear()
    if (packs.widened.size === 0) return
    const up = this.#upward()
    for (const carrier of packs.widened) {
      const followers = up.get(carrier)
      if (followers) for (const key of followers) this.#seedEdges.add(key)
    }
    packs.widened.clear()
  }

  #arrival(key: Key): number {
    const record = this.#model.edge(key)
    if (!record) return 0
    return (this.#markOrder.get(record.mark) ?? 0) * 1e6 + record.order
  }

  #mark(key: Key, cap: number): void {
    if (this.#dirty.has(key) || !this.#lists.has(key)) return
    this.#dirty.add(key)
    this.#queue.push(key)
    if (this.#dirty.size > cap) this.#overflow = true
  }

  #recomputeDirty(store: Store): void {
    this.#takeLanes()
    const up = this.#upward()
    const cap = Math.max(8, this.#lists.size >> 3)
    this.#dirty.clear()
    this.#queue.length = 0
    this.#overflow = false
    const touch = (key: Key): void => {
      this.#mark(key, cap)
      const followers = up.get(key)
      if (followers) for (const follower of followers) this.#mark(follower, cap)
    }
    for (const key of this.#seedEdges) {
      touch(key)
      if (this.#overflow) break
    }
    if (!this.#overflow && this.#seedNodes.length > 0) {
      const incident = this.#nodes()
      for (const index of this.#seedNodes) {
        const keys = incident.get(index)
        if (keys) for (const key of keys) touch(key)
        if (this.#overflow) break
      }
    }
    this.#forgetSeeds()
    while (!this.#overflow && this.#queue.length > 0) {
      const followers = up.get(this.#queue.pop() as Key)
      if (followers) for (const follower of followers) this.#mark(follower, cap)
    }
    if (this.#overflow) {
      this.#judged = false
      this.#queueAll()
      return
    }
    const depths = this.#depths
    const keys = [...this.#dirty].sort((a, b) => (depths.get(a) ?? 0) - (depths.get(b) ?? 0))
    const zoom = this.#context.zoom()
    const boxes = this.#context.boxes()
    for (const key of keys) this.#recomputeOne(key, store, zoom, boxes)
  }

  #recomputeOne(key: Key, store: Store, zoom: number, boxes: Float32Array | null): void {
    const { nodes, positions } = this.#context
    const record = this.#model.edge(key)
    const keys = this.#lists.get(key)
    if (!record || !keys) return
    if (this.#heights) this.#judge(key, store, this.#heights)
    else this.#judged = false
    const chain = this.#chain
    const line = this.#packs.line(key)
    let wrapping = this.#context.wrap()
    if (!wrapping && store.geoEdges > 0) {
      for (const carrier of keys) {
        const carried = isKey(carrier) ? this.#model.edge(carrier) : undefined
        if (carried && store.geo[carried.index] === 1) {
          wrapping = true
          break
        }
      }
    }
    chain.wrapping = wrapping
    chain.begin()
    chain.push(positions.x(record.sourceIndex), positions.y(record.sourceIndex))
    let end = record.sourceIndex
    let found = false
    let wide = false
    if (this.#widths.length < keys.length) {
      this.#widths = new Float64Array(Math.max(keys.length, this.#widths.length * 2))
    }
    const widths = this.#widths
    const steps = line?.steps
    const packs = this.#packs.size > 0 ? this.#packs : null
    for (let at = 0; at < keys.length; at++) {
      widths[at] = 0
      const carrier = keys[at]
      if (!isKey(carrier)) continue
      const stored = steps ? (steps[at * 4 + 2] as number) : -1
      let carried = stored >= 0 ? this.#model.edgeAt(stored) : undefined
      if (carried?.key !== carrier) carried = this.#model.edge(carrier)
      if (!carried) continue
      found = true
      const width = line ? (line.packs[at]?.width ?? 0) : packs ? packs.width(carrier) : 0
      widths[at] = width
      if (width > 0) wide = true
      const source = carried.sourceIndex
      const target = carried.targetIndex
      const known = line?.dirs[at] ?? 0
      let reverse = known !== 0 ? known < 0 : target === end && source !== end
      if (known === 0 && source !== end && target !== end) {
        const x = chain.lastX
        const y = chain.lastY
        const sx = positions.x(source)
        const tx = positions.x(target)
        const toSource =
          (sx - (wrapping ? wrapShift(x, sx) : 0) - x) ** 2 + (positions.y(source) - y) ** 2
        const toTarget =
          (tx - (wrapping ? wrapShift(x, tx) : 0) - x) ** 2 + (positions.y(target) - y) ** 2
        reverse = toTarget < toSource
      }
      const from = reverse ? target : source
      const to = reverse ? source : target
      if (from !== end) chain.push(positions.x(from), positions.y(from), at)
      const inner = store.count[carried.index] ?? 0
      const first = store.start[carried.index] ?? 0
      for (let step = 0; step < inner; step++) {
        const k = first + (reverse ? inner - 1 - step : step)
        chain.push(store.points[k * 2] ?? 0, store.points[k * 2 + 1] ?? 0, at)
      }
      chain.push(positions.x(to), positions.y(to), at)
      end = to
    }
    if (end !== record.targetIndex) {
      chain.push(
        positions.x(record.targetIndex),
        positions.y(record.targetIndex),
        chain.sectionAt(chain.points - 1),
      )
    }
    if (!found || chain.pushed < 2) {
      store.clear(record.index)
      return
    }
    nodeOutline(
      nodes,
      boxes,
      record.sourceIndex,
      positions.x(record.sourceIndex),
      positions.y(record.sourceIndex),
      zoom,
      this.#start,
    )
    nodeOutline(
      nodes,
      boxes,
      record.targetIndex,
      positions.x(record.targetIndex),
      positions.y(record.targetIndex),
      zoom,
      this.#end,
    )
    const scale = this.#laneZoom > 0 ? this.#laneZoom : zoom > 0 ? zoom : 1
    if (wide) this.#radii(scale)
    chain.shape(followCornerRadius, this.#start, this.#end, wide)
    const shift =
      wrapping && chain.count > 2 ? worldSize * Math.floor((chain.xs[1] ?? 0) / worldSize) : 0
    if (!line || !this.#laneOffsets(line, scale)) {
      if (this.#same(store, record.index, chain, shift, wrapping)) return
      store.set(record.index, chain.inner(shift), wrapping)
      return
    }
    chain.offset(this.#d)
    chain.land(this.#start, this.#end)
    if (this.#sameLane(store, record.index, chain, shift, wrapping)) return
    store.set(record.index, chain.laneInner(shift), wrapping)
  }

  #laneOffsets(line: LaneLine, scale: number): boolean {
    const length = line.carriers.length
    if (this.#d.length < length) this.#d = new Float64Array(Math.max(length, this.#d.length * 2))
    const d = this.#d
    let any = false
    for (let at = 0; at < length; at++) {
      const value = ((line.places[at] ?? 0) * (line.dirs[at] ?? 0)) / scale
      d[at] = value === 0 ? 0 : value
      if (value !== 0) any = true
    }
    return any
  }

  #radii(scale: number): void {
    const chain = this.#chain
    const radii = chain.radii
    const widths = this.#widths
    const last = chain.points - 1
    for (let k = 1; k < last; k++) {
      const width = Math.max(widths[chain.sectionAt(k - 1)] ?? 0, widths[chain.sectionAt(k)] ?? 0)
      radii[k] = width / (2 * scale)
    }
  }

  #sameLane(store: Store, index: number, chain: FollowChain, shift: number, geo: boolean): boolean {
    if ((store.geo[index] === 1) !== geo && (store.count[index] ?? 0) > 0) return false
    const length = chain.laneCount
    if (length === 0 || (store.count[index] ?? 0) !== length) return false
    const first = store.start[index] ?? 0
    for (let k = 0; k < length; k++) {
      if (store.points[(first + k) * 2] !== (chain.lane[k * 2] ?? 0) - shift) return false
      if (store.points[(first + k) * 2 + 1] !== chain.lane[k * 2 + 1]) return false
    }
    return true
  }

  #same(store: Store, index: number, chain: FollowChain, shift: number, geo: boolean): boolean {
    if ((store.geo[index] === 1) !== geo && (store.count[index] ?? 0) > 0) return false
    const length = chain.count - 2
    if (length <= 0 || (store.count[index] ?? 0) !== length) return false
    const first = store.start[index] ?? 0
    for (let k = 0; k < length; k++) {
      if (store.points[(first + k) * 2] !== (chain.xs[k + 1] ?? 0) - shift) return false
      if (store.points[(first + k) * 2 + 1] !== chain.ys[k + 1]) return false
    }
    return true
  }
}

export function createFollow(
  model: GraphModel,
  context: FollowContext,
  marks: readonly Mark[],
): FollowHost {
  const host = new ChainFollow(model, context)
  host.setMarks(marks)
  host.sync()
  return host
}
