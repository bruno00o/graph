import { isKey, toAccessor } from '../core/accessor'
import type { EdgeColumns } from '../core/columns'
import { wrapShift } from '../core/edge-waypoints'
import type { FollowContext, FollowHost } from '../core/follow'
import { worldSize } from '../core/geo'
import type { GraphChanges, GraphModel } from '../core/graph-model'
import type { AnyIssue } from '../core/issues'
import { nodeOutline, type Outline } from '../core/route-shape'
import { carriersOf } from '../core/support'
import type { EdgeMark, Key, Mark } from '../types'
import { FollowChain } from './follow-chain'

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
        if (!read) {
          if (this.#unlink(key)) changed = true
          continue
        }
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

  changed(scene: GraphChanges): void {
    if (!this.#active) return
    if (scene !== this.#applied) this.#seed(scene)
    this.#applied = null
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
    this.#full = true
  }

  frame(): void {
    if (!this.#active) return
    if (this.#lists.size === 0) {
      this.#forgetSeeds()
      return
    }
    const { positions } = this.#context
    const moved = positions.takeMoved()
    const shifted = positions.version !== this.#positionsVersion
    this.#positionsVersion = positions.version
    if (this.#full || (shifted && moved === null)) {
      this.#full = false
      this.#forgetSeeds()
      this.#recomputeAll()
      return
    }
    if (shifted && moved) for (const index of moved) this.#seedNodes.push(index)
    if (this.#seedNodes.length === 0 && this.#seedEdges.size === 0) return
    this.#recomputeDirty()
  }

  collectIssues(into: AnyIssue[]): void {
    for (const [carrier, keys] of this.#missing) {
      for (const key of keys) into.push({ type: 'missing-carrier', kind: 'edges', key, carrier })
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

  #recomputeDirty(): void {
    const store = this.#context.edges.waypoints
    if (!store) {
      this.#forgetSeeds()
      return
    }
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
      this.#recomputeAll()
      return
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
    const chain = this.#chain
    let wrapping = this.#context.wrap()
    if (!wrapping) {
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
    for (const carrier of keys) {
      if (!isKey(carrier)) continue
      const carried = this.#model.edge(carrier)
      if (!carried) continue
      found = true
      const source = carried.sourceIndex
      const target = carried.targetIndex
      let reverse = target === end && source !== end
      if (source !== end && target !== end) {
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
      if (from !== end) chain.push(positions.x(from), positions.y(from))
      const inner = store.count[carried.index] ?? 0
      const first = store.start[carried.index] ?? 0
      for (let step = 0; step < inner; step++) {
        const k = first + (reverse ? inner - 1 - step : step)
        chain.push(store.points[k * 2] ?? 0, store.points[k * 2 + 1] ?? 0)
      }
      chain.push(positions.x(to), positions.y(to))
      end = to
    }
    if (end !== record.targetIndex) {
      chain.push(positions.x(record.targetIndex), positions.y(record.targetIndex))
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
    chain.shape(followCornerRadius, this.#start, this.#end)
    const shift =
      wrapping && chain.count > 2 ? worldSize * Math.floor((chain.xs[1] ?? 0) / worldSize) : 0
    if (this.#same(store, record.index, chain, shift, wrapping)) return
    store.set(record.index, chain.inner(shift), wrapping)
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
