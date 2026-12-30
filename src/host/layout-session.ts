import { containerShape } from '../core/columns'
import { isCoordinate } from '../core/coordinate'
import { holdStrays, type Places, warnStrays } from '../core/finite-positions'
import { type GraphChanges, type GraphModel, linkStride } from '../core/graph-model'
import { checkLists, type StringCheck, stringCheck } from '../core/key-list'
import { type ArrangedPlaces, sameLayout, scopeEngine } from '../core/layout-scopes'
import type { Positions } from '../core/positions'
import type { Projection } from '../core/projection'
import { reportReading } from '../core/report'
import type { Scene } from '../core/scene'
import { dev } from '../dev'
import type { ResolvedDefinition } from '../resolved-definition'
import type {
  Key,
  Layout,
  LayoutGraph,
  LayoutListener,
  LayoutRun,
  LayoutWork,
  NodeOptions,
  Point,
} from '../types'
import type { BundleHost } from './bundles'
import { countAlive } from './element-keys'
import type { Emitter } from './events'
import { nothingRevealed, type Revealed } from './folding'
import type {
  GraphLayout,
  GraphState,
  LayoutComputeOptions,
  LayoutOthers,
  LayoutRunOptions,
  SurfaceCapabilities,
} from './graph-instance'
import { checkDuration, checkFit } from './inputs'
import type { LabelRoom } from './label-room'
import { type KeyedScope, keyedLayoutGraph, layoutGraph } from './layout-graph'
import { positionEvent } from './position-event'
import type { PositionMotion } from './position-motion'
import { clearRoom, RoomLedger, same } from './room'
import type { SpreadHost } from './spread'
import {
  type FitKeys,
  type FitRequest,
  type FramedBounds,
  fitRequest,
  type ViewControl,
} from './view-control'

export interface LayoutSettings {
  readonly fit: FitRequest | null
  readonly duration: number
  readonly alone: boolean
  readonly replace: Layout | null
  readonly signal: AbortSignal | null
  readonly room: boolean
  readonly placed: Float32Array | null
}

const others: readonly LayoutOthers[] = ['anchors', 'ignored']

function checkOthers(options: { readonly others?: LayoutOthers | undefined }): boolean {
  const value = options.others
  if (value === undefined) return false
  if (!others.includes(value)) {
    throw new TypeError(`graph: others must be 'anchors' or 'ignored', not ${String(value)}`)
  }
  return value === 'ignored'
}

export interface LayoutSession extends LayoutSettings {
  readonly layout: Layout | null
  readonly name: string
  readonly partial: boolean
  movable: Uint8Array
  readonly auto: boolean
  readonly resolve: (completed: boolean) => void
  readonly scope: ((index: number) => boolean) | null
  readonly scoped: boolean
  readonly rerun: ReadonlySet<number> | null
  inner: readonly number[] | null
  run: LayoutRun | null
  carry: number
  carried: boolean
  progressed: boolean
  strayed: boolean
  animation: number
  fitted: boolean
}

export interface LayoutSource {
  surface(): SurfaceCapabilities
  readonly scene: Scene
  readonly model: GraphModel
  readonly positions: Positions
  readonly projection: Projection
  readonly spread: SpreadHost
  readonly motion: PositionMotion
  readonly views: ViewControl
  readonly bundles: BundleHost
  readonly emitter: Emitter
  readonly work: LayoutWork
  sceneVersion(): number
  state(): GraphState
  patch(next: Partial<GraphState>): void
  definition(): ResolvedDefinition
  dragging(): readonly number[] | undefined
  boundsAfter(
    indices: readonly number[],
    to: readonly number[],
    keys: FitKeys | null,
  ): FramedBounds | null
  labelsAfter(indices: readonly number[], to: readonly number[], keys: FitKeys | null): LabelRoom
  prepare(): void
  request(): void
  containers(): void
  destroyed(): boolean
  waiting(): boolean
}

interface Launch {
  readonly name: string
  readonly movable: Uint8Array
  readonly partial: boolean
  readonly scoped?: boolean
  readonly keys?: readonly (Key | undefined)[]
  start(listener: LayoutListener): LayoutRun
}

interface Starting {
  readonly auto: boolean
  readonly movable: (index: number) => boolean
  stopped: boolean
}

interface Outgoing {
  readonly version: number
  readonly start: Int32Array
  readonly edges: Int32Array
}

let engineLoad: Promise<void> | null = null
let engineFailed = false

function loadEngine(): Promise<void> {
  engineLoad ??= import('../layouts/scopes').then(
    (module) => {
      module.enableScopes()
    },
    (error: unknown) => {
      engineFailed = true
      if (dev) {
        console.warn(
          'graph: the engine of container.layout did not load, groups are laid out as if they had no layout',
          error,
        )
      }
    },
  )
  return engineLoad
}

function declaresLayouts(definition: ResolvedDefinition): boolean {
  return definition.marks.some((mark) => {
    if (mark.type !== 'nodes') return false
    const options = (mark as { readonly options?: NodeOptions<unknown> }).options
    return options?.container?.layout !== undefined && options.container.layout !== null
  })
}

function firstName(scopes: ReadonlyMap<number, Layout> | null): string {
  for (const layout of scopes?.values() ?? []) return layout.name
  return ''
}

export class LayoutHost {
  session: LayoutSession | null = null
  #starting: Starting | null = null
  #laidOut = false
  #relayout = false
  #waited = false
  #restoring = false
  readonly #late = new Set<number>()
  readonly #unplaced = new Set<number>()
  #unplacedAll = false
  readonly #source: LayoutSource
  readonly #check: StringCheck = stringCheck()
  readonly #computing = new Set<(reason: unknown) => void>()
  #seed = false
  readonly #memory: object = {}
  #warnedMap = false
  #loading = false
  #known: Map<number, Layout | null> | null = null
  #counts: Map<number, number> | null = null
  readonly #growth = new Set<number>()
  readonly #lateRerun = new Set<number>()
  #arranged: ArrangedPlaces | null = null
  #layout: Layout | null | undefined
  #paused: Set<number> | null = null
  #ledger: RoomLedger | null = null
  #warnedRoom = false
  #leaving = false
  #outgoing: Outgoing | null = null

  constructor(source: LayoutSource) {
    this.#source = source
    this.#layout = source.surface().layouts ? source.definition().layout : undefined
  }

  get busy(): boolean {
    return this.session !== null || this.#loading
  }

  reshaped(): void {
    if (this.#source.definition().relayout && this.#laidOut) this.#relayout = true
  }

  replaced(previous: Layout | null): void {
    if (!this.#source.surface().layouts) return
    const layout = this.#source.definition().layout
    const before = this.#layout === undefined ? previous : this.#layout
    this.#layout = layout
    if (!sameLayout(before, layout)) {
      if (this.session?.auto || this.#starting?.auto) this.stop()
      this.#relayout = layout !== null || this.#scopes() !== null
    }
  }

  rooms(): boolean {
    if (!this.#source.definition().groupRoom) return false
    if (this.#source.surface().layouts) return true
    if (dev && !this.#warnedRoom) {
      this.#warnedRoom = true
      console.warn('graph: groups do not make room on a map')
    }
    return false
  }

  #holders(moving: readonly number[]): Set<number> {
    const { projection } = this.#source
    const hierarchy = projection.hierarchy
    const holders = new Set<number>()
    if (projection.containers.size === 0) return holders
    for (const index of moving) {
      for (let at = hierarchy.parent[index] ?? -1; at >= 0; at = hierarchy.parent[at] ?? -1) {
        if (!projection.containers.has(at)) continue
        holders.add(at)
        break
      }
    }
    return holders
  }

  giveBack(folded: readonly number[]): void {
    const ledger = this.#ledger
    if (!ledger || ledger.empty || folded.length === 0) return
    const { scene, positions, projection, spread, motion } = this.#source
    const hierarchy = projection.hierarchy
    const closed = new Set(folded)
    const within = (group: number) => {
      for (let at = group; at >= 0; at = hierarchy.parent[at] ?? -1) if (closed.has(at)) return true
      return false
    }
    const dragged = this.#dragged()
    const settled = motion.settled()
    const indices: number[] = []
    const to: number[] = []
    ledger.takeBack(within, (index, homeX, homeY, x, y) => {
      if (scene.nodes.alive[index] !== 1) return
      if (dragged?.has(index) || spread.owns(index)) return
      if (!Number.isNaN(positions.source[index * 2] ?? Number.NaN)) return
      if (!same(settled.x(index), x) || !same(settled.y(index), y)) return
      indices.push(index)
      to.push(homeX, homeY)
    })
    motion.move(indices, to, this.#source.definition().transitions.layout)
  }

  #found(): Map<number, Layout> | null {
    const { scene, projection } = this.#source
    const onMap = this.#source.surface().onMap
    const layouts = scene.nodes.containerLayouts
    if (layouts.size === 0) return null
    if (onMap) {
      if (dev && !this.#warnedMap) {
        this.#warnedMap = true
        console.warn('graph: container layouts do not run on a map')
      }
      return null
    }
    if (engineFailed) return null
    let found: Map<number, Layout> | null = null
    for (const index of projection.containers) {
      const layout = layouts.get(index)
      if (!layout) continue
      found ??= new Map()
      found.set(index, layout)
    }
    return found
  }

  #scopes(): Map<number, Layout> | null {
    return scopeEngine() ? this.#found() : null
  }

  places(): ArrangedPlaces | null {
    this.#arranged ??= scopeEngine()?.places() ?? null
    return this.#arranged
  }

  #load(): void {
    if (this.#loading) return
    this.#loading = true
    void loadEngine().then(() => {
      this.#loading = false
      if (this.#source.destroyed()) return
      this.release()
      this.#source.request()
    })
  }

  #held(): boolean {
    if (scopeEngine() || !this.#found()) return false
    this.#load()
    return true
  }

  #ready(): Promise<void> | null {
    return this.#held() ? (engineLoad ?? Promise.resolve()) : null
  }

  arranger(index: number): Layout | null {
    const { scene, projection } = this.#source
    const layouts = scene.nodes.containerLayouts
    if (layouts.size === 0 || engineFailed || !this.#source.surface().layouts) return null
    if (!projection.containers.has(index)) return null
    return layouts.get(index) ?? null
  }

  arranges(): boolean {
    return (
      this.#source.scene.nodes.containerLayouts.size > 0 &&
      !engineFailed &&
      this.#source.surface().layouts
    )
  }

  placedBy(index: number): boolean {
    const { scene, projection } = this.#source
    const onMap = this.#source.surface().onMap
    const layouts = scene.nodes.containerLayouts
    if (layouts.size === 0 || onMap || engineFailed) return false
    const hierarchy = projection.hierarchy
    for (let at = hierarchy.parent[index] ?? -1; at >= 0; at = hierarchy.parent[at] ?? -1) {
      if (layouts.has(at) && projection.containers.has(at)) return true
    }
    return false
  }

  #rerun(changes: GraphChanges, scopes: ReadonlyMap<number, Layout>): Set<number> | null {
    const { scene, projection } = this.#source
    let rerun: Set<number> | null = null
    const added = new Set<number>()
    for (const ref of changes.nodes.added) added.add(ref.index)
    const known = this.#known
    const next = new Map<number, Layout | null>()
    for (const index of projection.containers) {
      const layout = scene.nodes.containerLayouts.get(index) ?? null
      next.set(index, layout)
      if (!layout || added.has(index) || !this.#laidOut) continue
      const before = known ? known.get(index) : null
      if (before === undefined || sameLayout(before, layout)) continue
      rerun ??= new Set()
      rerun.add(index)
    }
    this.#known = next
    if (changes.nodes.added.length === 0 && changes.nodes.removed.length === 0) return rerun
    const hierarchy = projection.hierarchy
    const counts = new Map<number, number>()
    for (const [index, layout] of scopes) {
      if (layout.incremental !== false) continue
      let count = 0
      hierarchy.forEachDescendant(index, () => {
        count++
      })
      counts.set(index, count)
      const before = this.#counts?.get(index)
      if (before === undefined || count >= before) continue
      rerun ??= new Set()
      rerun.add(index)
    }
    this.#counts = counts
    return rerun
  }

  #dragged(): Set<number> | null {
    const dragging = this.#source.dragging()
    return dragging ? new Set(dragging) : null
  }

  makeRoom(moving: readonly number[], to: readonly number[], hold = false, only = false): void {
    const rooms = this.rooms()
    const grown = rooms || !hold ? this.#holders(moving) : null
    if (only && !grown?.size) return
    const { scene, model, projection, spread, motion } = this.#source
    const keep = new Set(moving)
    const dragged = this.#dragged()
    const still = (index: number) => !motion.moving(index)
    const graph = layoutGraph(
      scene.nodes,
      scene.edges,
      motion.settled(),
      this.#source.state().view.zoom,
      (index) =>
        !dragged?.has(index) &&
        !spread.owns(index) &&
        (hold ? !keep.has(index) && still(index) : keep.has(index) || still(index)),
      (key) => model.node(key)?.datum,
      (index) => projection.aggregateAt(index) ?? model.edgeAt(index)?.datum,
      {
        indices: projection.containers,
        hierarchy: projection.hierarchy,
        measure: scene.textWidth,
      },
    )
    moving.forEach((index, at) => {
      graph.xy[index * 2] = to[at * 2] ?? 0
      graph.xy[index * 2 + 1] = to[at * 2 + 1] ?? 0
    })
    const xy = clearRoom(graph, grown?.size ? grown : null)
    if (!xy) return
    const indices: number[] = []
    const targets: number[] = []
    for (let index = 0; index < graph.capacity; index++) {
      if (graph.movable[index] !== 1) continue
      const x = xy[index * 2] ?? 0
      const y = xy[index * 2 + 1] ?? 0
      if (x === graph.xy[index * 2] && y === graph.xy[index * 2 + 1]) continue
      indices.push(index)
      targets.push(x, y)
    }
    if (rooms && grown && grown.size > 0) {
      this.#ledger ??= new RoomLedger()
      indices.forEach((index, at) => {
        if (keep.has(index)) return
        const homeX = graph.xy[index * 2] ?? 0
        const homeY = graph.xy[index * 2 + 1] ?? 0
        const x = targets[at * 2] ?? 0
        const y = targets[at * 2 + 1] ?? 0
        this.#ledger?.lend(index, homeX, homeY, x, y, grown)
      })
    }
    motion.move(indices, targets, this.#source.definition().transitions.layout)
  }

  follow(changes: GraphChanges, revealed: Revealed = nothingRevealed): void {
    if (this.#source.destroyed()) return
    const arranged = this.#arranged
    if (arranged && !arranged.empty) {
      for (const { index } of changes.nodes.removed) arranged.forget(index)
    }
    for (const { index } of changes.nodes.removed) this.#unplaced.delete(index)
    for (const index of revealed.growing) this.#growth.add(index)
    this.#ledger?.forget(changes.nodes.removed)
    this.#forget(changes.nodes.removed)
    this.#follow(changes, revealed)
    if (!this.#waited) this.#growth.clear()
  }

  #forget(removed: readonly { readonly index: number }[]): void {
    const current = this.session
    if (!current || removed.length === 0) return
    const movable = current.movable.slice()
    for (const { index } of removed) if (index < movable.length) movable[index] = 0
    current.movable = movable
    current.inner = current.inner?.filter((index) => movable[index] === 1) ?? null
  }

  #follow(changes: GraphChanges, revealed: Revealed): void {
    if (!scopeEngine() && !engineFailed && this.#source.surface().layouts) {
      if (declaresLayouts(this.#source.definition())) this.#load()
    }
    const held = this.#held()
    const scopes = held ? null : this.#scopes()
    const layout = this.#source.definition().layout
    const rooms = this.rooms()
    if (!layout && !scopes && !held) {
      if (rooms) this.#arrivalRoom(changes, revealed, false)
      return
    }
    let rerun = scopes ? this.#rerun(changes, scopes) : null
    if (revealed.whole.length > 0) rerun = new Set([...(rerun ?? []), ...revealed.whole])
    const projection = this.#source.projection
    const restored = this.#source.positions.restored
    let anyRestored = false
    const added = [
      ...changes.nodes.added.filter((ref) => {
        if (restored[ref.index] === 1) {
          anyRestored = true
          this.#late.delete(ref.index)
          return false
        }
        return projection.nodeShown(ref.index)
      }),
      ...revealed.placed.map((index) => ({ index })),
      ...revealed.keyed.map((index) => ({ index })),
    ]
    if (anyRestored && !this.#laidOut) {
      this.#laidOut = true
      this.#restoring = true
    }
    if (held) {
      this.#waited = true
      for (const { index } of added) this.#late.add(index)
      for (const index of rerun ?? []) this.#lateRerun.add(index)
      return
    }
    if (this.#relayout || !this.#laidOut) {
      if (!this.#relayout && added.length === 0 && !rerun && !this.#waited) return
      if (this.#source.waiting()) {
        this.#waited = true
        for (const { index } of added) this.#late.add(index)
        return
      }
      this.#runAll(layout)
      return
    }
    if (this.#restoring && (added.length > 0 || this.#late.size > 0)) {
      if (this.#source.waiting()) {
        this.#waited = true
        for (const { index } of added) this.#late.add(index)
        return
      }
      this.#restoring = false
      this.#waited = false
      for (const index of this.#late) added.push({ index })
      this.#late.clear()
    }
    if (added.length === 0 && !rerun) return
    if (!scopes && layout?.incremental === false) {
      this.#arrive(
        layout,
        added.map((ref) => ref.index),
      )
      return
    }
    if (rooms) this.#arrivalRoom(changes, revealed, true)
    const fresh = new Set(added.map((ref) => ref.index))
    const current = this.session
    if (current) {
      current.run?.stop()
      this.session = null
      const movable = (index: number) => current.movable[index] === 1 || fresh.has(index)
      const within = current.scope
      const scope = within ? (index: number) => within(index) || fresh.has(index) : null
      const all =
        current.rerun || rerun ? new Set([...(current.rerun ?? []), ...(rerun ?? [])]) : null
      const settings = rooms && !current.room ? { ...current, room: true } : current
      if (!this.#launch(current.layout, movable, settings, scope, all))
        this.#settle(current.name, current, current.resolve)
      return
    }
    void this.begin(layout, (index) => fresh.has(index), true, this.#autoSettings(rooms), rerun)
  }

  #arrivalRoom(changes: GraphChanges, revealed: Revealed, tracked: boolean): void {
    const { positions, projection, model } = this.#source
    if (changes.nodes.added.length >= model.nodeCount) return
    const moving: number[] = []
    const to: number[] = []
    const take = (index: number) => {
      if (tracked && Number.isNaN(positions.source[index * 2] ?? Number.NaN)) return
      moving.push(index)
      to.push(positions.x(index), positions.y(index))
    }
    for (const { index } of changes.nodes.added) {
      if (positions.restored[index] !== 1 && projection.nodeShown(index)) take(index)
    }
    if (!tracked) for (const index of revealed.placed) take(index)
    if (moving.length > 0) this.makeRoom(moving, to, true, true)
  }

  leave(): void {
    const current = this.session
    const starting = this.#starting
    if (!current && !starting) return
    if (current?.auto) {
      const paused = this.#paused ?? new Set<number>()
      current.movable.forEach((flag, index) => {
        if (flag === 1) paused.add(index)
      })
      this.#paused = paused
    } else if (!current && starting?.auto) {
      const paused = this.#paused ?? new Set<number>()
      const { alive, capacity } = this.#source.scene.nodes
      for (let index = 0; index < capacity; index++) {
        if (alive[index] === 1 && starting.movable(index)) paused.add(index)
      }
      this.#paused = paused
    }
    this.#leaving = true
    this.stop()
    this.#leaving = false
  }

  enter(arrived: readonly number[]): void {
    if (!this.#source.surface().layouts || this.#source.destroyed()) return
    const layout = this.#source.definition().layout
    const before = this.#layout
    this.#layout = layout
    if (before !== undefined && !sameLayout(before, layout)) this.#relayout = layout !== null
    const held = this.#held()
    const scopes = held ? null : this.#scopes()
    const paused = this.#paused
    this.#paused = null
    if (!layout && !scopes && !held) return
    if (held) {
      this.#waited = true
      for (const index of [...(paused ?? []), ...arrived]) this.#late.add(index)
      return
    }
    if (this.#relayout || !this.#laidOut) {
      if (this.#source.waiting()) {
        this.#waited = true
        return
      }
      this.#runAll(layout)
      return
    }
    const fresh = new Set(paused)
    for (const index of arrived) fresh.add(index)
    const alive = this.#source.scene.nodes.alive
    for (const index of fresh) if (alive[index] !== 1) fresh.delete(index)
    if (fresh.size === 0) return
    if (!scopes && layout?.incremental === false) {
      this.#arrive(layout, fresh)
      return
    }
    void this.begin(layout, (index) => fresh.has(index), true, this.#autoSettings())
  }

  release(): void {
    if (!this.#waited || this.#source.destroyed()) return
    if (this.#held()) return
    const layout = this.#source.definition().layout
    const scopes = this.#scopes()
    if (!layout && !scopes) return
    if (this.#relayout || !this.#laidOut) {
      this.#runAll(layout)
      return
    }
    this.#restoring = false
    this.#waited = false
    const late = new Set(this.#late)
    this.#late.clear()
    const rerun = this.#lateRerun.size > 0 ? new Set(this.#lateRerun) : null
    this.#lateRerun.clear()
    if (late.size === 0 && !rerun) return
    if (!scopes && layout?.incremental === false) {
      this.#arrive(layout, late)
      return
    }
    void this.begin(
      layout,
      (index) => late.has(index),
      true,
      this.#autoSettings(this.rooms()),
      rerun,
    )
  }

  #runAll(layout: Layout | null): void {
    const first = !this.#laidOut
    this.#waited = false
    this.#restoring = false
    this.#late.clear()
    this.#lateRerun.clear()
    this.#relayout = false
    this.#laidOut = true
    this.#seed = first
    this.#unplacedAll = true
    void this.begin(layout, () => true, true, this.#autoSettings())
    this.#seed = false
  }

  #arrive(layout: Layout, fresh: Iterable<number>): void {
    for (const index of fresh) this.#unplaced.add(index)
    void this.begin(layout, () => true, true, { ...this.#autoSettings(), placed: this.#places() })
  }

  #places(): Float32Array | null {
    if (this.#unplacedAll) return null
    const { scene, motion } = this.#source
    const { alive, capacity } = scene.nodes
    const settled = motion.settled()
    const placed = new Float32Array(capacity * 2).fill(Number.NaN)
    for (let index = 0; index < capacity; index++) {
      if (alive[index] !== 1 || this.#unplaced.has(index)) continue
      placed[index * 2] = settled.x(index)
      placed[index * 2 + 1] = settled.y(index)
    }
    return placed
  }

  #whole(movable: Uint8Array): boolean {
    const { scene, positions } = this.#source
    const { alive, shape, capacity } = scene.nodes
    for (let index = 0; index < capacity; index++) {
      if (alive[index] !== 1 || movable[index] === 1 || shape[index] === containerShape) continue
      if (Number.isNaN(positions.source[index * 2] ?? Number.NaN)) return false
    }
    return true
  }

  #delivered(current: LayoutSession): void {
    if (this.#unplacedAll && this.#whole(current.movable)) this.#unplacedAll = false
    const { shape } = this.#source.scene.nodes
    for (const index of this.#unplaced) {
      if (current.movable[index] === 1 || shape[index] === containerShape) {
        this.#unplaced.delete(index)
      }
    }
  }

  #autoSettings(room = false): LayoutSettings {
    return {
      fit: null,
      duration: this.#source.definition().transitions.layout,
      alone: false,
      replace: null,
      signal: null,
      room,
      placed: null,
    }
  }

  #place(current: LayoutSession, xy: Float32Array): void {
    const { scene, positions, spread, motion } = this.#source
    const dragged = this.#dragged()
    const limit = Math.min(current.movable.length, xy.length / 2, scene.nodes.capacity)
    for (let index = 0; index < limit; index++) {
      if (current.movable[index] !== 1 || scene.nodes.alive[index] !== 1) continue
      if (dragged?.has(index) || motion.owned(index) !== 0 || spread.owns(index)) continue
      if (!Number.isNaN(positions.source[index * 2] ?? Number.NaN)) continue
      positions.set(index, xy[index * 2] ?? 0, xy[index * 2 + 1] ?? 0)
    }
  }

  #glide(current: LayoutSession, xy: Float32Array): void {
    const { scene, positions, spread, motion, views } = this.#source
    const dragged = this.#dragged()
    const indices: number[] = []
    const to: number[] = []
    const limit = Math.min(current.movable.length, xy.length / 2, scene.nodes.capacity)
    for (let index = 0; index < limit; index++) {
      if (current.movable[index] !== 1 || scene.nodes.alive[index] !== 1) continue
      if (dragged?.has(index) || spread.owns(index)) continue
      if (!Number.isNaN(positions.source[index * 2] ?? Number.NaN)) continue
      indices.push(index)
      to.push(xy[index * 2] ?? 0, xy[index * 2 + 1] ?? 0)
    }
    this.#source.patch({ layout: { running: true, progress: 1 } })
    if (this.session !== current) return
    const fit = current.fit ?? (views.stillFraming() ? views.framingFit() : null)
    views.framing = false
    if (fit) {
      const after = this.#source.boundsAfter(indices, to, fit.keys)
      if (after && views.sized()) {
        views.pendingFit = null
        const duration = fit.options.duration ?? current.duration
        const room = () => this.#source.labelsAfter(indices, to, fit.keys)
        const target = views.frameBox(after.box, fit.options, fit.keys, room, after.heights)
        views.animateTo(target, duration, 'apiFit')
        views.framedNow(fit)
        current.fitted = true
      } else if (after) {
        views.pendingFit = null
        views.pendingBounds = { ...after, options: fit.options, fit }
        current.fitted = true
      }
    }
    if (this.session !== current) return
    current.animation = motion.move(indices, to, current.duration, () =>
      this.#finish(current, true),
    )
    if (current.partial || current.room) this.makeRoom(indices, to, true, !current.partial)
  }

  #innerOf(movable: Uint8Array): readonly number[] | null {
    const inner: number[] = []
    const alive = this.#source.scene.nodes.alive
    for (let index = 0; index < movable.length; index++) {
      if (movable[index] === 1 && alive[index] === 1 && this.placedBy(index)) inner.push(index)
    }
    return inner.length > 0 ? inner : null
  }

  #carry(current: LayoutSession, xy: Float32Array): void {
    const inner = current.inner
    if (!inner) return
    const { scene, positions, spread, motion } = this.#source
    if (!current.carried) {
      current.carried = true
      const dragged = this.#dragged()
      const indices: number[] = []
      const to: number[] = []
      for (const index of inner) {
        if (scene.nodes.alive[index] !== 1 || dragged?.has(index) || spread.owns(index)) continue
        if (!Number.isNaN(positions.source[index * 2] ?? Number.NaN)) continue
        indices.push(index)
        to.push(xy[index * 2] ?? 0, xy[index * 2 + 1] ?? 0)
      }
      current.carry = motion.move(indices, to, current.duration)
      return
    }
    if (current.carry !== 0 && !motion.carry(current.carry, xy)) {
      motion.release(current.carry, inner)
      current.carry = 0
    }
  }

  #record(current: LayoutSession): void {
    const arranged = this.places()
    if (!arranged) return
    const { scene, positions, projection } = this.#source
    this.#source.containers()
    arranged.remember(
      current.movable,
      scene.nodes,
      projection.hierarchy,
      positions,
      this.#dragged(),
    )
  }

  #room(current: LayoutSession, xy: Float32Array): void {
    const { scene } = this.#source
    const indices: number[] = []
    const to: number[] = []
    const limit = Math.min(current.movable.length, xy.length / 2, scene.nodes.capacity)
    for (let index = 0; index < limit; index++) {
      if (current.movable[index] !== 1 || scene.nodes.alive[index] !== 1) continue
      indices.push(index)
      to.push(xy[index * 2] ?? 0, xy[index * 2 + 1] ?? 0)
    }
    this.makeRoom(indices, to, true, !current.partial)
  }

  #finish(
    current: LayoutSession,
    completed: boolean,
    failure: { readonly error: unknown } | null = null,
  ): void {
    if (this.session !== current) return
    const { scene, positions, emitter, views } = this.#source
    this.session = null
    if (current.animation !== 0) this.#source.motion.cancel(current.animation)
    if (completed && current.scoped) this.#record(current)
    current.resolve(completed)
    this.#source.patch({
      layout: {
        running: false,
        progress: completed ? 1 : this.#source.state().layout.progress,
      },
    })
    if (completed && emitter.has('positionchange')) {
      const moved = new Map<Key, Point>()
      const limit = Math.min(current.movable.length, scene.nodes.capacity)
      for (let index = 0; index < limit; index++) {
        const key = scene.nodes.keys[index]
        if (current.movable[index] !== 1 || scene.nodes.alive[index] !== 1 || key === undefined)
          continue
        moved.set(key, { x: positions.x(index), y: positions.y(index) })
      }
      if (moved.size > 0)
        emitter.emit('positionchange', positionEvent('layout', moved, this.#source.surface()))
    }
    if (completed) {
      views.frameLayout()
      views.framing = false
    }
    if (completed && current.fit && !current.fitted) views.pendingFit = current.fit
    emitter.emit(
      'layoutend',
      failure
        ? { name: current.name, completed, error: failure.error }
        : { name: current.name, completed },
    )
    this.#source.request()
  }

  #graph(
    movable: (index: number) => boolean,
    scope: ((index: number) => boolean) | null,
  ): LayoutGraph {
    const { scene, model, projection, spread, motion } = this.#source
    const dragged = this.#dragged()
    return layoutGraph(
      scene.nodes,
      scene.edges,
      motion.settled(),
      this.#source.state().view.zoom,
      (index) => movable(index) && !dragged?.has(index) && !spread.owns(index),
      (key) => model.node(key)?.datum,
      (index) => projection.aggregateAt(index) ?? model.edgeAt(index)?.datum,
      projection.active
        ? {
            indices: projection.containers,
            hierarchy: projection.hierarchy,
            measure: scene.textWidth,
          }
        : undefined,
      scope ?? undefined,
      this.#source.work,
    )
  }

  #prepare(
    layout: Layout | null,
    movable: (index: number) => boolean,
    scope: ((index: number) => boolean) | null,
    auto: boolean,
    replace: Layout | null,
    rerun: ReadonlySet<number> | null,
    placed: Float32Array | null = null,
  ): Launch | null {
    const scopes = this.#scopes()
    if (scopes) return this.#plan(layout, movable, scope, scopes, auto, replace, rerun)
    if (!layout) return null
    const read = this.#graph(movable, scope)
    const graph = placed ? { ...read, placed } : read
    if (!graph.movable.includes(1)) return null
    return {
      name: layout.name,
      movable: graph.movable,
      partial: false,
      start: (listener) => layout.start(graph, listener),
    }
  }

  #plan(
    layout: Layout | null,
    movable: (index: number) => boolean,
    scope: ((index: number) => boolean) | null,
    scopes: ReadonlyMap<number, Layout>,
    auto: boolean,
    replace: Layout | null,
    rerun: ReadonlySet<number> | null,
  ): Launch | null {
    const engine = scopeEngine()
    if (!engine) return null
    const graph = this.#graph(() => true, scope)
    const keyed = new Uint8Array(graph.capacity)
    for (let index = 0; index < graph.capacity; index++) keyed[index] = movable(index) ? 1 : 0
    const plan = engine.plan({
      graph,
      keyed,
      top: layout,
      layouts: scopes,
      replace,
      rerun,
      arrivals: auto,
      fresh: this.#seed,
      memory: this.#memory,
    })
    return plan && { ...plan, scoped: true }
  }

  #listener(current: LayoutSession): LayoutListener {
    const { views, positions } = this.#source
    const strayed = () => {
      if (!current.strayed) warnStrays(current.name)
      current.strayed = true
    }
    const held = (xy: Float32Array) => holdStrays(xy, current.movable, positions, strayed)
    return {
      progress: (given, progress) => {
        if (this.session !== current) return
        const xy = held(given)
        current.progressed = true
        this.#delivered(current)
        this.#carry(current, xy)
        this.#place(current, xy)
        this.#source.patch({ layout: { running: true, progress } })
        views.frameLayout()
        this.#source.request()
      },
      end: (given, options) => {
        if (this.session !== current) return
        const xy = held(given)
        this.#delivered(current)
        const glides = current.inner !== null || options?.glide === true
        if (current.progressed && glides && current.duration > 0) {
          this.#glide(current, xy)
        } else if (current.progressed || current.duration <= 0) {
          this.#place(current, xy)
          if (current.partial || current.room) this.#room(current, xy)
          this.#finish(current, true)
        } else {
          this.#glide(current, xy)
        }
      },
      fail: (error) => {
        if (this.session === current) this.#finish(current, false, { error })
        reportReading(error)
      },
    }
  }

  #launch(
    layout: Layout | null,
    movable: (index: number) => boolean,
    previous: LayoutSettings & Pick<LayoutSession, 'auto' | 'resolve'>,
    scope: ((index: number) => boolean) | null = previous.alone ? movable : null,
    rerun: ReadonlySet<number> | null = null,
    early?: Launch | null,
  ): boolean {
    if (this.#source.destroyed()) return false
    const { scene, motion } = this.#source
    const launch =
      early !== undefined
        ? early
        : this.#prepare(
            layout,
            movable,
            scope,
            previous.auto,
            previous.replace,
            rerun,
            previous.placed,
          )
    if (!launch) return false
    this.#starting ??= { auto: previous.auto, movable, stopped: false }
    const starting = this.#starting
    let moving = 0
    for (const flag of launch.movable) moving += flag
    if (moving * 2 > countAlive(scene.nodes.alive, scene.nodes.capacity)) {
      this.#source.bundles.fade()
      if (starting.stopped || this.#superseded()) {
        this.#yield(launch.name, previous.resolve)
        return true
      }
    }
    const growth = this.#growth.size > 0 ? new Set(this.#growth) : undefined
    this.#growth.clear()
    motion.freeMovable(launch.movable, launch.movable.length, growth)
    const scoped = launch.scoped === true
    const current: LayoutSession = {
      layout,
      name: launch.name,
      partial: launch.partial,
      movable: launch.movable,
      auto: previous.auto,
      resolve: previous.resolve,
      fit: previous.fit,
      duration: previous.duration,
      alone: previous.alone,
      replace: previous.replace,
      signal: previous.signal,
      room: previous.room,
      placed: previous.placed,
      scope,
      scoped,
      rerun,
      inner: scoped ? this.#innerOf(launch.movable) : null,
      run: null,
      carry: 0,
      carried: false,
      progressed: false,
      strayed: false,
      animation: 0,
      fitted: false,
    }
    this.#starting = null
    this.session = current
    try {
      const run = launch.start(this.#listener(current))
      if (this.session === current) current.run = run
      else run.stop()
    } catch (error) {
      this.#finish(current, false, { error })
      reportReading(error)
    }
    return true
  }

  begin(
    layout: Layout | null,
    movable: (index: number) => boolean,
    auto: boolean,
    settings: LayoutSettings,
    rerun: ReadonlySet<number> | null = null,
  ): Promise<boolean> {
    this.stop()
    if (this.#leaving || this.#superseded()) return Promise.resolve(false)
    return new Promise<boolean>((resolve) => {
      const scopes = this.#scopes()
      const early = scopes
        ? this.#plan(
            layout,
            movable,
            settings.alone ? movable : null,
            scopes,
            auto,
            settings.replace,
            rerun,
          )
        : undefined
      const name = early?.name ?? layout?.name ?? firstName(scopes)
      const starting: Starting = { auto, movable, stopped: false }
      this.#starting = starting
      this.#source.patch({ layout: { running: true, progress: 0 } })
      if (starting.stopped || this.#superseded()) {
        this.#drop(resolve)
        return
      }
      this.#source.emitter.emit('layoutstart', { name })
      if (starting.stopped || this.#superseded()) {
        this.#yield(name, resolve)
        return
      }
      if (!this.#launch(layout, movable, { ...settings, auto, resolve }, undefined, rerun, early)) {
        this.#settle(name, settings, resolve)
      }
    })
  }

  #superseded(): boolean {
    return this.session !== null || this.#source.destroyed()
  }

  #drop(resolve: (completed: boolean) => void): void {
    resolve(false)
    if (this.#superseded()) return
    this.#starting = null
    const progress = this.#source.state().layout.progress
    this.#source.patch({ layout: { running: false, progress } })
  }

  #yield(name: string, resolve: (completed: boolean) => void): void {
    this.#drop(resolve)
    this.#source.emitter.emit('layoutend', { name, completed: false })
  }

  #settle(name: string, settings: LayoutSettings, resolve: (completed: boolean) => void): void {
    this.#starting = null
    resolve(true)
    if (settings.fit) this.#source.views.pendingFit = settings.fit
    this.#source.patch({ layout: { running: false, progress: 1 } })
    this.#source.emitter.emit('layoutend', { name, completed: true })
  }

  stop(): void {
    if (this.#starting) this.#starting.stopped = true
    const current = this.session
    if (!current) return
    current.run?.stop()
    this.#finish(current, false)
  }

  pin(indices: readonly number[]): void {
    const run = this.session?.run
    if (!run) return
    const positions = this.#source.positions
    for (const index of indices) run.pin(index, positions.x(index), positions.y(index))
  }

  #indices(keys: NonNullable<LayoutRunOptions['keys']>): Set<number> {
    const indices = new Set<number>()
    for (const key of keys) {
      const record = this.#source.model.node(key)
      if (record) indices.add(record.index)
    }
    return indices
  }

  #keyed(keys: LayoutRunOptions['keys']): ((index: number) => boolean) | null {
    if (!keys) return null
    const indices = this.#indices(keys)
    return (index) => indices.has(index)
  }

  #edgesFrom(): KeyedScope['outgoing'] {
    const { model, projection, scene } = this.#source
    if (!projection.active) {
      const { nodeEnd, endHead, links, edgeAt } = model.adjacency()
      return (index, visit) => {
        const end = nodeEnd[index] ?? -1
        let id = end < 0 ? -1 : (endHead[end] ?? -1)
        while (id !== -1) {
          const at = id * linkStride
          const outgoing = links[at] === end
          if (outgoing) {
            const record = edgeAt(id)
            if (record) visit(record.index)
          }
          id = links[at + (outgoing ? 2 : 4)] ?? -1
        }
      }
    }
    const version = this.#source.sceneVersion()
    let outgoing = this.#outgoing
    if (outgoing?.version !== version) {
      const { nodes, edges } = scene
      const start = new Int32Array(nodes.capacity + 1)
      for (let edge = 0; edge < edges.capacity; edge++) {
        const source = edges.source[edge] ?? 0
        if (edges.alive[edge] === 1 && source < nodes.capacity) {
          start[source + 1] = (start[source + 1] ?? 0) + 1
        }
      }
      for (let index = 0; index < nodes.capacity; index++) {
        start[index + 1] = (start[index + 1] ?? 0) + (start[index] ?? 0)
      }
      const listed = new Int32Array(start[nodes.capacity] ?? 0)
      const fill = start.slice(0, nodes.capacity)
      for (let edge = 0; edge < edges.capacity; edge++) {
        const source = edges.source[edge] ?? 0
        if (edges.alive[edge] !== 1 || source >= nodes.capacity) continue
        listed[fill[source] ?? 0] = edge
        fill[source] = (fill[source] ?? 0) + 1
      }
      outgoing = { version, start, edges: listed }
      this.#outgoing = outgoing
    }
    const { start, edges } = outgoing
    return (index, visit) => {
      const end = start[index + 1] ?? 0
      for (let at = start[index] ?? 0; at < end; at++) visit(edges[at] ?? 0)
    }
  }

  #keyedLaunch(layout: Layout, keys: NonNullable<LayoutRunOptions['keys']>): Launch | null {
    const { scene, model, projection, spread, motion } = this.#source
    const dragged = this.#dragged()
    const graph = keyedLayoutGraph(
      scene.nodes,
      scene.edges,
      motion.settled(),
      this.#source.state().view.zoom,
      (index) => !dragged?.has(index) && !spread.owns(index),
      (key) => model.node(key)?.datum,
      { indices: this.#indices(keys), outgoing: this.#edgesFrom() },
      (index) => projection.aggregateAt(index) ?? model.edgeAt(index)?.datum,
      projection.active
        ? {
            indices: projection.containers,
            hierarchy: projection.hierarchy,
            measure: scene.textWidth,
          }
        : undefined,
      this.#source.work,
    )
    if (!graph.movable.includes(1)) return null
    return {
      name: layout.name,
      movable: graph.movable,
      partial: false,
      keys: graph.keys,
      start: (listener) => layout.start(graph, listener),
    }
  }

  #homes(keys: readonly (Key | undefined)[]): Places {
    const { model, motion } = this.#source
    const settled = motion.settled()
    const indexOf = (at: number) => {
      const key = keys[at]
      return key === undefined ? -1 : (model.node(key)?.index ?? -1)
    }
    const read = (at: number, axis: 'x' | 'y') => {
      const index = indexOf(at)
      return index < 0 ? Number.NaN : settled[axis](index)
    }
    return { x: (at) => read(at, 'x'), y: (at) => read(at, 'y') }
  }

  #compute(layout: Layout | undefined, options: LayoutComputeOptions): Promise<Map<Key, Point>> {
    const signal = options.signal
    if (signal?.aborted) return Promise.reject(signal.reason)
    if (!this.#source.surface().layouts)
      return Promise.reject(new Error('graph: layouts do not run on a map'))
    const ready = this.#ready()
    if (ready) {
      return new Promise<Map<Key, Point>>((resolve, reject) => {
        const fail = (reason: unknown) => {
          this.#computing.delete(fail)
          reject(reason)
        }
        this.#computing.add(fail)
        const proceed = () => {
          if (this.#computing.delete(fail)) this.#compute(layout, options).then(resolve, reject)
        }
        ready.then(proceed, fail)
      })
    }
    const chosen = layout ?? this.#source.definition().layout
    if (!chosen && !this.#scopes()) {
      return Promise.reject(new Error('graph: no layout to compute'))
    }
    let alone: boolean
    try {
      alone = checkOthers(options)
    } catch (error) {
      return Promise.reject(error)
    }
    this.#check(options.keys, 'layout.compute({ keys })')
    this.#source.prepare()
    let launch: Launch | null
    if (alone && options.keys && chosen && !this.#scopes()) {
      launch = this.#keyedLaunch(chosen, options.keys)
    } else {
      const keyed = this.#keyed(options.keys) ?? (() => true)
      launch = this.#prepare(chosen, keyed, alone ? keyed : null, false, layout ?? null, null)
    }
    if (!launch) return Promise.resolve(new Map())
    const keys = launch.keys ?? this.#source.scene.nodes.keys.slice(0, launch.movable.length)
    return new Promise<Map<Key, Point>>((resolve, reject) => {
      let run: LayoutRun | null = null
      let done = false
      const finish = (): boolean => {
        if (done) return false
        done = true
        this.#computing.delete(fail)
        signal?.removeEventListener('abort', abort)
        return true
      }
      const fail = (reason: unknown) => {
        if (!finish()) return
        run?.stop()
        reject(reason)
      }
      const abort = () => fail(signal?.reason)
      this.#computing.add(fail)
      signal?.addEventListener('abort', abort, { once: true })
      try {
        run = launch.start({
          progress: () => {},
          end: (xy) => {
            if (!finish()) return
            const held = holdStrays(xy, launch.movable, this.#homes(keys), () =>
              warnStrays(launch.name),
            )
            resolve(positionsOf(keys, launch.movable, held))
          },
          fail: (error) => {
            if (finish()) reject(error)
          },
        })
        if (done) run.stop()
      } catch (error) {
        fail(error)
      }
    })
  }

  api(): GraphLayout {
    return {
      compute: (layout, computeOptions = {}) => this.#compute(layout, computeOptions),
      run: (layout, runOptions = {}) => this.#run(layout, runOptions),
      stop: () => this.stop(),
    }
  }

  #run(layout: Layout | undefined, runOptions: LayoutRunOptions): Promise<boolean> {
    const signal = runOptions.signal
    if (signal?.aborted) return Promise.resolve(false)
    if (!this.#source.surface().layouts)
      return Promise.reject(new Error('graph: layouts do not run on a map'))
    const ready = this.#ready()
    if (ready)
      return ready.then(() => (this.#source.destroyed() ? false : this.#run(layout, runOptions)))
    const definition = this.#source.definition()
    const chosen = layout ?? definition.layout
    if (!chosen && !this.#scopes()) {
      return Promise.reject(new Error('graph: no layout to run'))
    }
    let alone: boolean
    try {
      checkDuration(runOptions)
      if (runOptions.fit && runOptions.fit !== true) checkFit(runOptions.fit)
      alone = checkOthers(runOptions)
    } catch (error) {
      return Promise.reject(error)
    }
    this.#check(runOptions.keys, 'layout.run({ keys })')
    if (runOptions.fit && runOptions.fit !== true) {
      checkLists(this.#check, runOptions.fit, 'layout.run({ fit: { $ } })')
    }
    this.#source.prepare()
    const fit = runOptions.fit === true ? {} : runOptions.fit || null
    const settings: LayoutSettings = {
      fit: fit && fitRequest(fit),
      duration: Math.max(0, runOptions.duration ?? this.#source.definition().transitions.layout),
      alone,
      replace: layout ?? null,
      signal: signal ?? null,
      room: runOptions.keys !== undefined && this.rooms(),
      placed: null,
    }
    const done = this.begin(chosen, this.#keyed(runOptions.keys) ?? (() => true), false, settings)
    if (!signal) return done
    const abort = () => {
      if (this.session?.signal === signal) this.stop()
    }
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
    return done.then((completed) => {
      signal.removeEventListener('abort', abort)
      return completed
    })
  }

  destroy(reason?: unknown): void {
    const current = this.session
    this.session = null
    current?.run?.stop()
    current?.resolve(false)
    for (const fail of [...this.#computing]) fail(reason)
  }
}

function positionsOf(
  keys: readonly (Key | undefined)[],
  movable: Uint8Array,
  xy: Float32Array,
): Map<Key, Point> {
  const positions = new Map<Key, Point>()
  const limit = Math.min(movable.length, xy.length / 2)
  for (let index = 0; index < limit; index++) {
    const key = keys[index]
    if (movable[index] !== 1 || key === undefined) continue
    const x = xy[index * 2]
    const y = xy[index * 2 + 1]
    if (isCoordinate(x) && isCoordinate(y)) positions.set(key, { x, y })
  }
  return positions
}
