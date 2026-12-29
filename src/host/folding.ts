import { containerShape } from '../core/columns'
import { isCoordinate } from '../core/coordinate'
import type { GraphChanges, GraphModel } from '../core/graph-model'
import { groupingOf, groupKey, readGroupKey } from '../core/group-index'
import { type StringCheck, stringCheck } from '../core/key-list'
import { type ArrangedPlaces, scopeEngine, type UnfoldArranging } from '../core/layout-scopes'
import {
  goldenAngle,
  type PlacementUnit,
  type PositionReader,
  type Positions,
  placementSpacing,
} from '../core/positions'
import type { Projection, ProjectionChanges } from '../core/projection'
import type { Scene } from '../core/scene'
import type { ResolvedDefinition } from '../resolved-definition'
import type { Key, Layout } from '../types'
import { requestMemory, sameList } from './element-keys'
import type { Emitter, GraphFoldEvent } from './events'
import type { GraphGroups, GraphState } from './graph-instance'
import { isolated } from './isolate'
import type { PositionMotion } from './position-motion'
import { PendingRequests } from './requests'

export interface FoldSource {
  readonly controlled: boolean
  readonly model: GraphModel
  readonly scene: Scene
  readonly positions: Positions
  readonly projection: Projection
  readonly motion: PositionMotion
  readonly emitter: Emitter
  state(): GraphState
  patch(next: Partial<GraphState>): void
  definition(): ResolvedDefinition
  places(): ArrangedPlaces | null
  makeRoom(moving: readonly number[], to: readonly number[]): void
  giveBack(folded: readonly number[]): void
  rooms(): boolean
  arranger(index: number): Layout | null
  arranges(): boolean
  request(flush: boolean): void
  prepare(): void
  unit: PlacementUnit
}

export interface Revealed {
  readonly placed: readonly number[]
  readonly keyed: readonly number[]
  readonly whole: readonly number[]
  readonly growing: readonly number[]
}

export const nothingRevealed: Revealed = Object.freeze({
  placed: [],
  keyed: [],
  whole: [],
  growing: [],
})

export class FoldControl {
  readonly #asks = new PendingRequests<readonly Key[]>(sameList, requestMemory)
  readonly #origins = new Map<number, readonly [number, number]>()
  #listener: ((event: GraphFoldEvent) => void) | undefined
  readonly #source: FoldSource
  readonly check: StringCheck = stringCheck()

  constructor(source: FoldSource, listener: ((event: GraphFoldEvent) => void) | undefined) {
    this.#source = source
    this.#listener = isolated(listener)
  }

  listen(listener: (event: GraphFoldEvent) => void): void {
    this.#listener = isolated(listener)
  }

  isGroup(key: Key): boolean {
    const { model, projection } = this.#source
    const index = model.node(key)?.index ?? -1
    return index >= 0 && (projection.hierarchy.childCount[index] ?? 0) > 0
  }

  folded(index: number): boolean {
    const hierarchy = this.#source.projection.hierarchy
    return hierarchy.folded[index] === 1 && (hierarchy.childCount[index] ?? 0) > 0
  }

  reported(index: number): boolean {
    const { positions, projection } = this.#source
    const hierarchy = projection.hierarchy
    if ((hierarchy.childCount[index] ?? 0) === 0) return true
    if (Number.isNaN(positions.source[index * 2] ?? Number.NaN)) return false
    return readGroupKey(hierarchy.keys[index]) === null
  }

  members(group: number): number[] | null {
    const { positions, projection } = this.#source
    if (!this.folded(group)) return null
    const members: number[] = []
    projection.hierarchy.forEachDescendant(group, (index) => {
      if (projection.seen(index) || !Number.isNaN(positions.source[index * 2] ?? Number.NaN))
        members.push(index)
    })
    return members
  }

  carry(
    group: number,
    dx: number,
    dy: number,
    given: ReadonlySet<number>,
    reader: PositionReader,
    visit: (index: number, x: number, y: number) => void,
  ): void {
    const hierarchy = this.#source.projection.hierarchy
    const members = (this.members(group) ?? []).filter((member) => {
      if (given.has(member)) return false
      for (let at = hierarchy.parent[member] ?? -1; at >= 0 && at !== group; ) {
        if (given.has(at) && this.folded(at)) return false
        at = hierarchy.parent[at] ?? -1
      }
      return true
    })
    const moved = members.filter((member) => {
      const x = reader.x(member) + dx
      const y = reader.y(member) + dy
      if (!isCoordinate(x) || !isCoordinate(y)) return false
      visit(member, x, y)
      return true
    })
    this.shift(group, moved, dx, dy)
  }

  shift(group: number, members: readonly number[], dx: number, dy: number): void {
    const origins = this.#origins
    const move = (index: number) => {
      const origin = origins.get(index)
      if (origin) origins.set(index, [origin[0] + dx, origin[1] + dy])
    }
    move(group)
    members.forEach(move)
  }

  apply(next: Iterable<Key>): void {
    const folded = [...new Set(next)]
    if (sameList(this.#source.state().folded, folded)) return
    this.#source.projection.setFolded(folded)
    this.#source.patch({ folded })
    this.#source.emitter.emit('foldchange', { folded })
    this.#source.request(true)
  }

  answer(next: Iterable<Key>): void {
    const folded = [...new Set(next)]
    this.#asks.answer(folded)
    this.apply(folded)
  }

  base(): readonly Key[] {
    return this.#asks.base(this.#source.state().folded)
  }

  ask(next: Iterable<Key>): void {
    const folded = [...new Set(next)]
    if (!this.#source.controlled) {
      this.apply(folded)
      return
    }
    if (sameList(this.base(), folded)) return
    this.#asks.send(folded)
    this.#listener?.({ folded })
  }

  #all(): Key[] {
    const hierarchy = this.#source.projection.hierarchy
    const keys: Key[] = []
    for (let index = 0; index < hierarchy.capacity; index++) {
      const key = hierarchy.keys[index]
      if (
        hierarchy.present[index] === 1 &&
        (hierarchy.childCount[index] ?? 0) > 0 &&
        key !== undefined
      )
        keys.push(key)
    }
    return keys
  }

  toggle(key: Key): void {
    const folded = this.base()
    this.ask(
      folded.includes(key) ? folded.filter((each) => !Object.is(each, key)) : [...folded, key],
    )
  }

  foldNew(changes: GraphChanges): readonly Key[] | null {
    const { model, projection } = this.#source
    const born: Key[] = []
    for (const { key, index } of changes.nodes.added) {
      const record = model.nodeAt(index)
      if (record && groupingOf(record.mark)?.folded) born.push(key)
    }
    if (born.length === 0) return null
    if (this.#source.controlled) {
      this.ask([...this.base(), ...born])
      return null
    }
    const folded = [...new Set([...this.#source.state().folded, ...born])]
    projection.setFolded(folded)
    this.#source.patch({ folded })
    return folded
  }

  adopt(): void {
    const source = this.#source
    const born = source.projection.hierarchy.takeBorn()
    if (born.length === 0) return
    const folded = [...new Set([...source.state().folded, ...born])]
    if (source.controlled) {
      const asked = [...new Set([...this.base(), ...born])]
      source.patch({ folded })
      this.#asks.send(asked)
      this.#listener?.({ folded: asked })
    } else source.patch({ folded })
    source.emitter.emit('foldchange', { folded })
  }

  #placeFolded(
    changes: GraphChanges,
    projected: ProjectionChanges,
    tracked: (index: number) => boolean,
    restored: ReadonlySet<number> | null,
  ): Set<number> {
    const { positions, projection } = this.#source
    const hierarchy = projection.hierarchy
    const origins = this.#origins
    const grouped = new Set<number>()
    let added: Set<number> | null = null
    const fresh = new Set(projected.fresh)
    for (const { index } of projected.scene.nodes.added) {
      if (hierarchy.folded[index] !== 1 || (hierarchy.childCount[index] ?? 0) === 0) continue
      added ??= new Set(changes.nodes.added.map((ref) => ref.index))
      if (!tracked(index) && !restored?.has(index) && (added.has(index) || fresh.has(index))) {
        let minX = Number.POSITIVE_INFINITY
        let minY = Number.POSITIVE_INFINITY
        let maxX = Number.NEGATIVE_INFINITY
        let maxY = Number.NEGATIVE_INFINITY
        hierarchy.forEachDescendant(index, (descendant) => {
          if (!tracked(descendant) && !projection.seen(descendant)) return
          const x = positions.x(descendant)
          const y = positions.y(descendant)
          minX = Math.min(minX, x)
          minY = Math.min(minY, y)
          maxX = Math.max(maxX, x)
          maxY = Math.max(maxY, y)
        })
        if (maxX >= minX) {
          positions.set(index, (minX + maxX) / 2, (minY + maxY) / 2)
          grouped.add(index)
        }
      }
      if (!origins.has(index)) origins.set(index, [positions.x(index), positions.y(index)])
    }
    return grouped
  }

  reveal(
    changes: GraphChanges,
    projected: ProjectionChanges,
    restored: readonly number[] = [],
  ): Revealed {
    const { positions, projection, scene } = this.#source
    const hierarchy = projection.hierarchy
    const origins = this.#origins
    for (const { index } of changes.nodes.removed) origins.delete(index)
    this.#source.giveBack(projected.folded)
    for (const group of projected.folded) {
      origins.set(group, [positions.x(group), positions.y(group)])
    }
    const tracked = (index: number) => !Number.isNaN(positions.source[index * 2] ?? Number.NaN)
    const opened = new Set<number>()
    for (const group of projected.unfolded) {
      opened.add(group)
      const origin = origins.get(group)
      origins.delete(group)
      if (!origin) continue
      const dx = positions.x(group) - origin[0]
      const dy = positions.y(group) - origin[1]
      if (dx === 0 && dy === 0) continue
      hierarchy.forEachDescendant(group, (index) => {
        const nested = origins.get(index)
        if (nested) origins.set(index, [nested[0] + dx, nested[1] + dy])
        if (!tracked(index)) positions.set(index, positions.x(index) + dx, positions.y(index) + dy)
      })
    }
    const grouped = projection.active
      ? this.#placeFolded(
          changes,
          projected,
          tracked,
          restored.length > 0 ? new Set(restored) : null,
        )
      : new Set<number>()
    if (projected.revealed.length === 0) return nothingRevealed
    const fresh = new Set(projected.fresh)
    const anchorOf = (index: number): number => {
      for (let at = hierarchy.parent[index] ?? -1; at >= 0; at = hierarchy.parent[at] ?? -1) {
        if (opened.has(at)) return at
      }
      return -1
    }
    const homes = this.#homes(projected, opened)
    const arranging = homes ? this.#arranging(homes, opened) : null
    const indices: number[] = []
    const to: number[] = []
    const room: number[] = []
    const roomTo: number[] = []
    const placed: number[] = []
    for (const index of projected.revealed) {
      const anchor = anchorOf(index)
      if (anchor < 0 || tracked(index) || scene.nodes.shape[index] === containerShape) continue
      const ax = positions.x(anchor)
      const ay = positions.y(anchor)
      if (arranging?.place(index, fresh.has(index) && !grouped.has(index))) {
        positions.set(index, ax, ay)
        continue
      }
      if (fresh.has(index) && !grouped.has(index)) {
        const ring = positions.nextRing(anchor)
        const angle = ring * goldenAngle
        const scale = positions.followed > 0 ? this.#source.unit(index, ay) : 1
        const radius = placementSpacing * Math.sqrt(ring + 1) * scale
        positions.set(index, ax + radius * Math.cos(angle), ay + radius * Math.sin(angle))
        placed.push(index)
        continue
      }
      const x = positions.x(index)
      const y = positions.y(index)
      indices.push(index)
      to.push(x, y)
      room.push(index)
      roomTo.push(x, y)
      positions.set(index, ax, ay)
    }
    const plan = arranging?.decide() ?? null
    if (arranging && plan) {
      for (const [index, [x, y]] of arranging.starts) {
        indices.push(index)
        to.push(x, y)
      }
      for (const [index, x, y] of plan.settled) {
        room.push(index)
        roomTo.push(x, y)
      }
    }
    const definition = this.#source.definition()
    this.#source.motion.move(indices, to, definition.transitions.layout)
    if ((definition.layout || this.#source.arranges() || this.#source.rooms()) && room.length > 0) {
      this.#source.makeRoom(room, roomTo)
    }
    if (homes && !arranging) return { ...nothingRevealed, placed, whole: [...homes] }
    if (!plan) return placed.length > 0 ? { ...nothingRevealed, placed } : nothingRevealed
    return { placed, keyed: plan.keyed, whole: plan.whole, growing: plan.growing }
  }

  #homes(projected: ProjectionChanges, opened: ReadonlySet<number>): Set<number> | null {
    const source = this.#source
    let homes: Set<number> | null = null
    for (const group of opened) {
      if (!source.arranger(group)) continue
      homes ??= new Set()
      homes.add(group)
    }
    for (const index of projected.revealed) {
      if (source.scene.nodes.shape[index] !== containerShape || !source.arranger(index)) continue
      homes ??= new Set()
      homes.add(index)
    }
    return homes
  }

  #arranging(homes: ReadonlySet<number>, opened: ReadonlySet<number>): UnfoldArranging | null {
    const source = this.#source
    const engine = scopeEngine()
    const arranged = engine && source.places()
    if (!engine || !arranged) return null
    const { positions, projection } = source
    const arranger = (index: number) => source.arranger(index)
    return engine.arrange({ positions, projection, arranged, arranger }, homes, opened)
  }

  api(): GraphGroups {
    const { model, projection } = this.#source
    const hierarchy = projection.hierarchy
    const prepare = () => this.#source.prepare()
    return {
      folded: () => this.#source.state().folded,
      isFolded: (key) => projection.folded.has(key),
      fold: (keys) => {
        this.check(keys, 'groups.fold')
        prepare()
        this.ask([...this.base(), ...(keys ?? this.#all())])
      },
      unfold: (keys) => {
        this.check(keys, 'groups.unfold')
        prepare()
        if (!keys) return this.ask([])
        const removed = new Set(keys)
        this.ask(this.base().filter((key) => !removed.has(key)))
      },
      toggle: (key) => {
        prepare()
        this.toggle(key)
      },
      set: (keys) => {
        this.check(keys, 'groups.set')
        prepare()
        this.ask(keys)
      },
      parent: (key) => {
        prepare()
        const index = model.node(key)?.index ?? -1
        const parent = index >= 0 ? (hierarchy.parent[index] ?? -1) : -1
        return parent >= 0 ? hierarchy.keys[parent] : undefined
      },
      children: (key) => {
        prepare()
        const index = model.node(key)?.index ?? -1
        const children: Key[] = []
        if (index < 0) return children
        for (
          let child = hierarchy.firstChild[index] ?? -1;
          child >= 0;
          child = hierarchy.nextSibling[child] ?? -1
        ) {
          const childKey = hierarchy.keys[child]
          if (childKey !== undefined) children.push(childKey)
        }
        return children.reverse()
      },
      shownAs: (key) => {
        prepare()
        const record = model.node(key)
        if (!record) return undefined
        const shown = projection.active ? hierarchy.representative(record.index) : record.index
        return shown === record.index ? record.key : hierarchy.keys[shown]
      },
      keyOf: (name, value, parent) => groupKey(name, value, parent),
    }
  }
}
