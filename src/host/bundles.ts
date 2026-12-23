import { type EdgeColumns, type NodeColumns, triangleShape } from '../core/columns'
import { EdgePaths, type PathResult } from '../core/edge-paths'
import type { PositionReader, Positions } from '../core/positions'
import { nodeOutline, type Outline } from '../core/route-shape'
import { shallowEqual } from '../core/shallow-equal'
import { easeInOut } from '../core/view'
import { edgeShown, nodeShown, type Sight } from '../core/visibility'
import { dev } from '../dev'
import type {
  BundleGraph,
  BundleListener,
  BundlePaths,
  BundleRun,
  EdgeBundling,
  EdgeRouting,
  Key,
  LayoutWork,
} from '../types'
import { progress } from './frame-cost'
import { report } from './isolate'

export interface BundleContext {
  readonly edges: EdgeColumns
  readonly nodes: NodeColumns
  readonly positions: Positions
  readonly datum: (index: number) => unknown
  readonly busy: () => boolean
  readonly held: () => boolean
  readonly duration: () => number
  readonly frameCost: () => number
  readonly request: () => void
  readonly running: (running: boolean, kind: PathKind) => void
  readonly zoom: () => number
  readonly boxes: () => Float32Array | null
  readonly holder: (index: number) => number
  readonly sight: () => Sight
  readonly work: LayoutWork
  readonly quiet: number
}

export type PathKind = 'bundle' | 'route'

type Method =
  | { readonly kind: 'bundle'; readonly bundling: EdgeBundling }
  | { readonly kind: 'route'; readonly routing: EdgeRouting }

interface Obstacles {
  readonly extents: Float32Array
  readonly parents: Int32Array
  readonly ports?: Float32Array
}

interface Input {
  readonly edges: Uint32Array
  readonly ends: Uint32Array
  readonly keys: readonly (Key | undefined)[]
  readonly xy: Float32Array
  readonly shapes: Uint8Array
  readonly corners: Float32Array
  readonly obstacles: Obstacles | null
  readonly data: Map<number, unknown>
}

interface Drawn extends PathResult {
  readonly xy: Float32Array
  readonly keys: readonly (Key | undefined)[]
  readonly endKeys: readonly (Key | undefined)[]
}

const zoomDrift = 1.5
const longestWait = 1000
const trianglePortAcross = 0.8
const trianglePortDown = 0.7

function sameSettings(a: EdgeBundling | EdgeRouting, b: EdgeBundling | EdgeRouting): boolean {
  return (
    a.name === b.name &&
    a.maxEdges === b.maxEdges &&
    shallowEqual(a.options as Record<string, unknown>, b.options as Record<string, unknown>)
  )
}

function sameMethod(a: Method, b: Method): boolean {
  if (a.kind === 'route') return b.kind === 'route' && sameSettings(a.routing, b.routing)
  return b.kind === 'bundle' && sameSettings(a.bundling, b.bundling)
}

function fits(paths: BundlePaths, count: number): boolean {
  const end = paths.offsets[count] ?? -1
  return paths.offsets.length === count + 1 && end * 2 <= paths.points.length
}

function sameList(a: ArrayLike<unknown>, b: ArrayLike<unknown>): boolean {
  if (a.length !== b.length) return false
  for (let at = 0; at < a.length; at++) if (a[at] !== b[at]) return false
  return true
}

function samePair(
  a: Float32Array | undefined,
  b: Float32Array | undefined,
  index: number,
): boolean {
  return (
    (a?.[index * 2] ?? 0) === (b?.[index * 2] ?? 0) &&
    (a?.[index * 2 + 1] ?? 0) === (b?.[index * 2 + 1] ?? 0)
  )
}

function sameObstacles(a: Input, b: Input): boolean {
  const before = a.obstacles
  const after = b.obstacles
  if (!before || !after) return before === after
  const count = Math.max(before.parents.length, after.parents.length)
  for (let index = 0; index < count; index++) {
    if (
      !samePair(before.extents, after.extents, index) ||
      !samePair(before.ports, after.ports, index) ||
      (before.parents[index] ?? -1) !== (after.parents[index] ?? -1)
    ) {
      return false
    }
    const stands = after.extents[index * 2] !== 0 && after.extents[index * 2 + 1] !== 0
    if (!stands) continue
    if (a.shapes[index] !== b.shapes[index] || a.corners[index] !== b.corners[index]) return false
    if (!samePair(a.xy, b.xy, index)) return false
  }
  return true
}

function methodOf(bundling: EdgeBundling | null, routing: EdgeRouting | null): Method | null {
  if (routing) return { kind: 'route', routing }
  return bundling ? { kind: 'bundle', bundling } : null
}

export class BundleHost {
  readonly paths: EdgePaths = new EdgePaths()
  readonly #context: BundleContext
  readonly #outline: Outline = {
    x: 0,
    y: 0,
    shape: 0,
    radius: 0,
    halfWidth: 0,
    halfHeight: 0,
    corner: 0,
    trim: 0,
  }
  #method: Method | null = null
  #routedZoom = 0
  #shapedZoom = 0
  #run: BundleRun | null = null
  #serial = 0
  #timer: ReturnType<typeof setTimeout> | undefined
  #result: Drawn | null = null
  #pending: Input | null = null
  #last: Input | null = null
  #patient = false
  #waiting: number | null = null
  #animation: { readonly start: number; readonly duration: number } | null = null
  #positionsVersion = -1
  #waiters: Array<(done: boolean) => void> = []
  #warned = false
  #running: PathKind = 'bundle'
  #reduced: () => boolean

  constructor(context: BundleContext, reduced: () => boolean) {
    this.#context = context
    this.#reduced = reduced
  }

  get running(): boolean {
    return this.#run !== null
  }

  get busy(): boolean {
    return this.#run !== null || this.#timer !== undefined || this.#animation !== null
  }

  get kind(): PathKind | null {
    return this.#method?.kind ?? null
  }

  setBundling(bundling: EdgeBundling | null, routing: EdgeRouting | null = null): void {
    const previous = this.#method
    const next = methodOf(bundling, routing)
    this.#method = next
    if (!next) {
      this.#halt(false)
      this.#result = null
      this.fade()
      return
    }
    if (previous && previous.kind === next.kind) {
      const before = previous.kind === 'bundle' ? previous.bundling : previous.routing
      const after = next.kind === 'bundle' ? next.bundling : next.routing
      if (sameSettings(before, after)) {
        if (this.#result && this.#look(previous) !== this.#look(next)) this.#ease(this.#result)
        return
      }
    } else if (previous) {
      this.#halt(false)
    }
    this.#result = null
    this.#forget()
    this.#patient = false
    this.#schedule(0)
  }

  get routes(): boolean {
    return this.#method?.kind === 'route'
  }

  shownChanged(): void {
    if (this.#method?.kind !== 'route') return
    this.#waiting = null
    this.#schedule()
  }

  changed(structural: boolean, nodes = false): void {
    const { edges } = this.#context
    this.paths.fixed = edges.waypoints
    this.paths.reserve(edges.capacity)
    if (!this.#method && this.paths.bundled === 0) return
    const before = this.paths.version
    this.paths.validateAll(edges, this.#column())
    const routed = this.#method?.kind === 'route' && nodes
    const cleared = this.paths.version !== before
    if (cleared) this.#last = null
    if (structural || routed || cleared) this.#schedule()
  }

  follow(): void {
    const { positions } = this.#context
    if (positions.version !== this.#positionsVersion) {
      this.#positionsVersion = positions.version
      if (this.#method) {
        if (this.#run && !this.#patient) {
          this.#halt(null)
          this.#patient = true
        }
        this.#schedule()
      }
    }
    if (this.#method?.kind === 'route' && this.#result) this.#rezoom()
  }

  frame(now: number): boolean {
    this.follow()
    const animation = this.#animation
    if (!animation) return false
    const t =
      animation.duration > 0
        ? progress(now, animation.start, animation.duration, this.#context.frameCost())
        : 1
    this.paths.mix = easeInOut(t)
    if (t < 1) return true
    this.#animation = null
    this.paths.mix = 1
    this.paths.settle()
    return false
  }

  fade(): void {
    this.#last = null
    if (this.#run) this.#halt(null)
    if (this.paths.bundled === 0) return
    this.paths.start(null, 0, this.#context.positions)
    this.#animate()
  }

  run(kind: PathKind = 'bundle'): Promise<boolean> {
    if (this.#method?.kind !== kind) return Promise.resolve(false)
    const done = new Promise<boolean>((resolve) => this.#waiters.push(resolve))
    clearTimeout(this.#timer)
    this.#timer = undefined
    this.#forget()
    this.#compute()
    return done
  }

  destroy(): void {
    this.#halt(false)
    this.#method = null
  }

  #forget(): void {
    this.#pending = null
    this.#last = null
  }

  #column(): Uint8Array {
    const { edges } = this.#context
    return this.#method?.kind === 'route' || (!this.#method && !this.paths.lanes)
      ? edges.route
      : edges.bundle
  }

  #look(method: Method): number {
    return method.kind === 'bundle' ? method.bundling.strength : method.routing.radius
  }

  #screenUnits(): boolean {
    const { nodes } = this.#context
    for (let index = 0; index < nodes.capacity; index++) {
      if (nodes.alive[index] === 1 && nodes.screenUnits[index] === 1) return true
    }
    return false
  }

  #rezoom(): void {
    const zoom = this.#context.zoom()
    if (zoom === this.#shapedZoom || this.#animation || this.#context.busy()) return
    if (!this.#screenUnits()) {
      this.#shapedZoom = zoom
      return
    }
    const drift = Math.max(zoom / this.#routedZoom, this.#routedZoom / zoom)
    if (drift > zoomDrift) {
      this.#shapedZoom = zoom
      this.#schedule()
      return
    }
    const result = this.#result
    if (!result) return
    this.#shape(result)
    this.#clean(result)
    this.paths.mix = 1
    this.#context.request()
  }

  #halt(outcome: boolean | null): void {
    clearTimeout(this.#timer)
    this.#timer = undefined
    this.#waiting = null
    if (this.#run) {
      this.#stop()
      this.#pending = null
      this.#serial++
      this.#context.running(false, this.#running)
    }
    if (outcome !== null) this.#settle(outcome)
  }

  #stop(): void {
    const run = this.#run
    this.#run = null
    try {
      run?.stop()
    } catch (error) {
      report(error)
    }
  }

  #settle(outcome: boolean): void {
    const waiters = this.#waiters
    this.#waiters = []
    for (const resolve of waiters) resolve(outcome)
  }

  #schedule(delay = this.#context.quiet): void {
    if (!this.#method) return
    const now = performance.now()
    this.#waiting ??= now
    this.#arm(Math.max(0, Math.min(delay, this.#waiting + longestWait - now)))
  }

  #arm(delay: number): void {
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => this.#due(), delay)
  }

  #due(): void {
    this.#timer = undefined
    if (this.#context.held() || (this.#run && this.#patient)) {
      this.#waiting = null
      this.#schedule()
      return
    }
    const now = performance.now()
    const waited = now - (this.#waiting ?? now)
    if (this.#context.busy() && waited < longestWait) {
      this.#arm(this.#context.quiet)
      return
    }
    if (waited >= longestWait) this.#patient = true
    this.#compute()
  }

  #current(input: Input): boolean {
    const known = this.#run ? this.#pending : this.#last
    if (!known) return false
    if (!sameList(known.edges, input.edges) || !sameList(known.ends, input.ends)) return false
    if (!sameList(known.keys, input.keys)) return false
    for (const node of input.ends) if (!samePair(known.xy, input.xy, node)) return false
    for (const [edge, datum] of known.data) if (this.#context.datum(edge) !== datum) return false
    return sameObstacles(known, input)
  }

  #compute(): void {
    const method = this.#method
    if (!method) return
    this.#waiting = null
    const { edges, positions } = this.#context
    const column = method.kind === 'route' ? edges.route : edges.bundle
    const limit = method.kind === 'route' ? method.routing.maxEdges : method.bundling.maxEdges
    const listed: number[] = []
    const sight = method.kind === 'route' ? this.#context.sight() : null
    const { nodes } = this.#context
    for (let index = 0; index < edges.capacity; index++) {
      if (edges.alive[index] !== 1 || column[index] !== 1) continue
      if (sight && !edgeShown(nodes, edges, index, sight)) continue
      listed.push(index)
    }
    if (listed.length === 0 || listed.length > limit) {
      if (dev && listed.length > 0 && !this.#warned) {
        this.#warned = true
        const verb = method.kind === 'route' ? 'route' : 'bundle'
        console.warn(
          `graph: ${listed.length} edges to ${verb}, more than maxEdges (${limit}); edges stay straight`,
        )
      }
      this.#result = null
      this.fade()
      this.#serial++
      this.#settle(false)
      this.#context.running(false, this.#running)
      return
    }
    const capacity = Math.max(positions.capacity, this.#context.nodes.capacity)
    const xy = new Float32Array(capacity * 2)
    for (let index = 0; index < positions.capacity; index++) {
      xy[index * 2] = positions.x(index)
      xy[index * 2 + 1] = positions.y(index)
    }
    const indices = Uint32Array.from(listed)
    const ends = new Uint32Array(listed.length * 2)
    const endKeys: (Key | undefined)[] = []
    listed.forEach((edge, at) => {
      ends[at * 2] = edges.source[edge] ?? 0
      ends[at * 2 + 1] = edges.target[edge] ?? 0
      endKeys.push(nodes.keys[ends[at * 2] ?? 0], nodes.keys[ends[at * 2 + 1] ?? 0])
    })
    const input: Input = {
      edges: indices,
      ends,
      keys: listed.map((edge) => edges.keys[edge]),
      xy,
      shapes: nodes.shape.slice(),
      corners: nodes.corner.slice(),
      obstacles: method.kind === 'route' ? this.#obstacles(capacity) : null,
      data: new Map(),
    }
    if (this.#current(input)) {
      if (method.kind === 'route') this.#routedZoom = this.#context.zoom()
      if (!this.#run) this.#settle(true)
      return
    }
    if (this.#run) {
      this.#stop()
      this.#patient = true
    }
    const graph: BundleGraph = {
      xy: xy.slice(),
      edges: indices,
      ends: ends.slice(),
      keys: edges.keys,
      work: this.#context.work,
      datum: (index) => {
        const datum = this.#context.datum(index)
        input.data.set(index, datum)
        return datum
      },
    }
    this.#pending = input
    const serial = ++this.#serial
    const name = method.kind === 'route' ? 'routing' : 'bundling'
    this.#running = method.kind
    this.#context.running(true, method.kind)
    if (serial !== this.#serial) return
    if (!this.#method || !sameMethod(this.#method, method)) {
      this.#context.running(false, method.kind)
      return
    }
    const listener: BundleListener = {
      end: (paths) => {
        if (serial !== this.#serial) return
        this.#run = null
        this.#serial++
        this.#last = this.#pending
        this.#pending = null
        this.#patient = this.#timer !== undefined
        this.#context.running(false, method.kind)
        if (!fits(paths, listed.length)) {
          if (dev) console.warn(`graph: ${name} returned paths that do not match its edges`)
          this.#settle(false)
          return
        }
        this.#result = { edges: indices, ends, paths, xy, keys: input.keys, endKeys }
        this.#ease(this.#result)
        this.#settle(true)
      },
      fail: (error) => this.#fail(serial, error),
    }
    try {
      let run: BundleRun
      if (method.kind === 'route') {
        this.#routedZoom = this.#context.zoom()
        run = method.routing.start({ ...graph, ...this.#obstacles(capacity) }, listener)
      } else {
        run = method.bundling.start(graph, listener)
      }
      if (serial === this.#serial) this.#run = run
    } catch (error) {
      this.#fail(serial, error)
    }
  }

  #fail(serial: number, error: unknown): void {
    if (serial === this.#serial) {
      this.#run = null
      this.#serial++
      this.#settle(false)
      this.#context.running(false, this.#running)
    }
    report(error)
  }

  #obstacles(capacity: number): {
    extents: Float32Array
    parents: Int32Array
    ports?: Float32Array
  } {
    const { nodes, positions, holder } = this.#context
    const boxes = this.#context.boxes()
    const zoom = this.#context.zoom()
    const sight = this.#context.sight()
    const extents = new Float32Array(capacity * 2)
    const parents = new Int32Array(capacity).fill(-1)
    const outline = this.#outline
    let ports: Float32Array | null = null
    for (let index = 0; index < Math.min(capacity, nodes.capacity); index++) {
      if (nodes.alive[index] !== 1) continue
      if (!nodeShown(nodes, index, sight)) continue
      nodeOutline(nodes, boxes, index, positions.x(index), positions.y(index), zoom, outline)
      extents[index * 2] = outline.halfWidth
      extents[index * 2 + 1] = outline.halfHeight
      if (outline.shape === triangleShape) {
        ports ??= new Float32Array(capacity * 2)
        ports[index * 2] = outline.radius * trianglePortAcross
        ports[index * 2 + 1] = outline.radius * trianglePortDown
      }
      parents[index] = holder(index)
    }
    return ports ? { extents, parents, ports } : { extents, parents }
  }

  #shape(result: Drawn): void {
    const { nodes, positions } = this.#context
    const { xy } = result
    const at: PositionReader = {
      source: positions.source,
      x: (index) => xy[index * 2] ?? positions.x(index),
      y: (index) => xy[index * 2 + 1] ?? positions.y(index),
    }
    const boxes = this.#context.boxes()
    const zoom = this.#context.zoom()
    this.#shapedZoom = zoom
    const radius = this.#method?.kind === 'route' ? this.#method.routing.radius : 0
    this.paths.route(
      result,
      radius,
      (index, out) => nodeOutline(nodes, boxes, index, at.x(index), at.y(index), zoom, out),
      at,
    )
  }

  #ease(result: Drawn): void {
    const { edges, positions } = this.#context
    this.paths.reserve(edges.capacity)
    const method = this.#method
    if (method?.kind === 'route') this.#shape(result)
    else {
      const strength = method?.kind === 'bundle' ? method.bundling.strength : 1
      this.paths.start(result, strength, positions)
    }
    this.#clean(result)
    this.#animate()
  }

  #clean(result: Drawn): void {
    const { edges, nodes } = this.#context
    const { version } = this.paths
    this.paths.validateAll(edges, this.#column())
    result.edges.forEach((edge, at) => {
      const own =
        edges.keys[edge] === result.keys[at] &&
        nodes.keys[result.ends[at * 2] ?? 0] === result.endKeys[at * 2] &&
        nodes.keys[result.ends[at * 2 + 1] ?? 0] === result.endKeys[at * 2 + 1]
      if (!own) this.paths.clear(edge)
    })
    if (this.paths.version !== version) this.#last = null
  }

  #animate(): void {
    const duration = this.#reduced() ? 0 : this.#context.duration()
    this.#animation = { start: performance.now(), duration }
    this.#context.request()
  }
}
