import { isKey, toAccessor } from '../core/accessor'
import type { EdgeColumns } from '../core/columns'
import type { FollowContext, FollowHost } from '../core/follow'
import type { GraphChanges, GraphModel } from '../core/graph-model'
import type { AnyIssue } from '../core/issues'
import { nodeOutline, type Outline, type RouteShape, shapeRoute } from '../core/route-shape'
import { carriersOf } from '../core/support'
import type { EdgeMark, Key, Mark } from '../types'

export const followCornerRadius = 16

type Read = (datum: unknown) => unknown

type Store = NonNullable<EdgeColumns['waypoints']>

function emptyOutline(): Outline {
  return { x: 0, y: 0, shape: 0, radius: 0, halfWidth: 0, halfHeight: 0, corner: 0, trim: 0 }
}

class ChainFollow implements FollowHost {
  readonly #model: GraphModel
  readonly #context: FollowContext
  readonly #readers = new WeakMap<EdgeMark<unknown>, Read | null>()
  readonly #lists = new Map<Key, readonly Key[]>()
  readonly #missing = new Map<Key, Set<Key>>()
  readonly #start = emptyOutline()
  readonly #end = emptyOutline()
  readonly #shape: RouteShape = { xs: [], ys: [], curved: [], count: 0, room: 0 }
  readonly #dirty = new Set<Key>()
  readonly #queue: Key[] = []
  #followers: Map<Key, Key[]> | null = null
  #incident: Map<number, Key[]> | null = null
  #depths = new Map<Key, number>()
  #active = false
  #full = false
  #overflow = false
  #issueVersion = 0
  #version = 0
  #seen = -1
  #positionsVersion = -1
  #order: Key[] = []
  #orderVersion = -1

  constructor(model: GraphModel, context: FollowContext) {
    this.#model = model
    this.#context = context
  }

  get active(): boolean {
    return this.#active
  }

  get issueVersion(): number {
    return this.#issueVersion
  }

  setMarks(marks: readonly Mark[]): void {
    if (this.#active) return
    this.#active = marks.some(
      (mark) => mark.type === 'edges' && (mark as EdgeMark<unknown>).options.follow !== undefined,
    )
    if (this.#active) this.#context.positions.trackMoves()
  }

  apply(changes: GraphChanges): void {
    if (!this.#active) return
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
      const dependents = up?.get(key)
      if (!dependents || dependents.length === 0) continue
      changed = true
      for (const dependent of dependents) if (model.edge(dependent)) this.#miss(key, dependent)
    }
    if (this.#missing.size > 0) {
      for (const { key } of edges.added) {
        if (this.#missing.delete(key)) this.#issueVersion++
      }
    }
    let lastMark: EdgeMark<unknown> | null = null
    let read: Read | null = null
    for (const refs of [edges.added, edges.updated]) {
      for (const { key, index } of refs) {
        const record = model.edgeAt(index)
        if (!record || record.key !== key) continue
        if (record.mark !== lastMark) {
          lastMark = record.mark
          read = this.#reader(lastMark)
        }
        if (!read) continue
        const keys = carriersOf(read(record.datum))
        const before = this.#lists.get(key) ?? null
        if (keys === before) continue
        changed = true
        if (before) this.#unlink(key)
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

  changed(): void {
    if (!this.#active) return
    this.#full = true
    this.frame()
  }

  sync(): void {
    if (!this.#active) return
    const model = this.#model
    this.#lists.clear()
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
      for (const carrier of keys) {
        if (isKey(carrier) && !model.edge(carrier)) this.#miss(carrier, record.key)
      }
    }
    this.#version++
    this.#orderVersion = -1
  }

  frame(): void {
    if (!this.#active || this.#lists.size === 0) return
    const { positions } = this.#context
    const moved = positions.takeMoved()
    if (this.#version !== this.#seen || this.#full) {
      this.#seen = this.#version
      this.#full = false
      this.#positionsVersion = positions.version
      this.#recomputeAll()
      return
    }
    if (positions.version === this.#positionsVersion) return
    this.#positionsVersion = positions.version
    if (moved === null) {
      this.#recomputeAll()
      return
    }
    if (moved.length === 0) return
    this.#recomputeMoved(moved)
  }

  collectIssues(into: AnyIssue[]): void {
    for (const [carrier, keys] of this.#missing) {
      for (const key of keys) into.push({ type: 'missing-carrier', kind: 'edges', key, carrier })
    }
  }

  #reader(mark: EdgeMark<unknown>): Read | null {
    let read = this.#readers.get(mark)
    if (read === undefined) {
      const channel = mark.options.follow
      read = channel === undefined ? null : toAccessor<unknown, unknown>(channel)
      this.#readers.set(mark, read)
    }
    return read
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
    if (this.#orderVersion === this.#version) return this.#order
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
    return order
  }

  #mark(key: Key, cap: number): void {
    if (this.#dirty.has(key) || !this.#lists.has(key)) return
    this.#dirty.add(key)
    this.#queue.push(key)
    if (this.#dirty.size > cap) this.#overflow = true
  }

  #recomputeAll(): void {
    const { edges } = this.#context
    const store = edges.waypoints
    if (!store) return
    const zoom = this.#context.zoom()
    const boxes = this.#context.boxes()
    for (const key of this.#ordered()) this.#recomputeOne(key, store, zoom, boxes)
  }

  #recomputeMoved(moved: readonly number[]): void {
    const { edges } = this.#context
    const store = edges.waypoints
    if (!store) return
    const up = this.#upward()
    const incident = this.#nodes()
    const cap = Math.max(8, this.#lists.size >> 3)
    this.#dirty.clear()
    this.#queue.length = 0
    this.#overflow = false
    for (const index of moved) {
      const keys = incident.get(index)
      if (!keys) continue
      for (const key of keys) {
        this.#mark(key, cap)
        const followers = up.get(key)
        if (followers) for (const follower of followers) this.#mark(follower, cap)
        if (this.#overflow) {
          this.#recomputeAll()
          return
        }
      }
    }
    while (this.#queue.length > 0) {
      const key = this.#queue.pop() as Key
      const followers = up.get(key)
      if (followers) for (const follower of followers) this.#mark(follower, cap)
      if (this.#overflow) {
        this.#recomputeAll()
        return
      }
    }
    this.#ordered()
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
    const points: number[] = []
    for (const carrier of keys) {
      if (!isKey(carrier)) continue
      const carried = this.#model.edge(carrier)
      if (!carried) continue
      points.push(positions.x(carried.sourceIndex), positions.y(carried.sourceIndex))
      const inner = store.count[carried.index] ?? 0
      const first = store.start[carried.index] ?? 0
      for (let k = 0; k < inner; k++) {
        points.push(store.points[(first + k) * 2] ?? 0, store.points[(first + k) * 2 + 1] ?? 0)
      }
      points.push(positions.x(carried.targetIndex), positions.y(carried.targetIndex))
    }
    if (points.length < 4) {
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
    shapeRoute(
      points,
      0,
      points.length / 2,
      followCornerRadius,
      this.#start,
      this.#end,
      this.#shape,
    )
    const count = this.#shape.count
    const inner: number[][] = []
    for (let k = 1; k < count - 1; k++) {
      inner.push([this.#shape.xs[k] ?? 0, this.#shape.ys[k] ?? 0])
    }
    if (this.#same(store, record.index, inner)) return
    store.set(record.index, inner)
  }

  #same(store: Store, index: number, inner: number[][]): boolean {
    if ((store.count[index] ?? 0) !== inner.length) return false
    const first = store.start[index] ?? 0
    for (let k = 0; k < inner.length; k++) {
      const point = inner[k]
      if (!point) return false
      if (store.points[(first + k) * 2] !== point[0]) return false
      if (store.points[(first + k) * 2 + 1] !== point[1]) return false
    }
    return inner.length > 0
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
