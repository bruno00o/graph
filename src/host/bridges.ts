import { BridgeFinder, type BridgeInput, BridgeSet } from '../core/bridges'
import { cancelTurn, defer, type Turn } from '../core/chain'
import { boxShape, type EdgeColumns, type NodeColumns, triangleShape } from '../core/columns'
import type { EdgePaths } from '../core/edge-paths'
import type { Positions } from '../core/positions'
import { nodeOutline, type Outline } from '../core/route-shape'
import { edgeShown, type Sight } from '../core/visibility'
import { dev } from '../dev'
import type { ResolvedBridges } from '../resolved-definition'

export interface BridgeContext {
  readonly edges: EdgeColumns
  readonly nodes: NodeColumns
  readonly positions: Positions
  readonly paths: EdgePaths
  readonly zoom: () => number
  readonly boxes: () => Float32Array | null
  readonly busy: () => boolean
  readonly held: () => boolean
  readonly request: () => void
  readonly sight: () => Sight
  readonly quiet: number
  readonly slice: number
}

const longestWait = 1000

export class BridgeHost {
  readonly set: BridgeSet = new BridgeSet()
  readonly #context: BridgeContext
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
  #options: ResolvedBridges | null = null
  #timer: ReturnType<typeof setTimeout> | undefined
  #turn: Turn | undefined
  #finder: BridgeFinder | null = null
  #last: BridgeInput | null = null
  #patient = false
  #waiting: number | null = null
  #stamp = ''
  #zoom: number | null = null
  #warned = false

  constructor(context: BridgeContext) {
    this.#context = context
  }

  get enabled(): boolean {
    return this.#options !== null
  }

  get active(): boolean {
    return this.#options !== null && this.set.count > 0
  }

  get busy(): boolean {
    return this.#timer !== undefined || this.#finder !== null
  }

  setOptions(options: ResolvedBridges | null): void {
    const previous = this.#options
    this.#options = options
    if (!options) {
      this.#stop()
      this.#stamp = ''
      if (this.set.count > 0) {
        this.set.clear()
        this.#context.request()
      }
      return
    }
    this.set.shape = options.shape
    this.set.size = options.size
    if (previous && previous.shape === options.shape && previous.size === options.size) {
      if (previous.maxEdges !== options.maxEdges) this.#schedule(0)
      return
    }
    this.set.version++
    this.#context.request()
    if (!previous) this.#schedule(0)
  }

  changed(): void {
    if (this.#options) this.#schedule()
  }

  shownChanged(): void {
    this.#waiting = null
    this.changed()
  }

  follow(): void {
    if (!this.#options) return
    const { positions, paths } = this.#context
    const stamp = `${positions.version}:${paths.version}:${paths.pointsVersion}`
    const zoom = this.#zoom === null ? null : this.#context.zoom()
    if (stamp === this.#stamp && zoom === this.#zoom) return
    this.#stamp = stamp
    this.#zoom = zoom
    this.#schedule()
  }

  destroy(): void {
    this.#stop()
    this.#options = null
  }

  #stop(): void {
    clearTimeout(this.#timer)
    this.#timer = undefined
    this.#waiting = null
    this.#last = null
    this.#patient = false
    this.#abandon()
  }

  #abandon(): void {
    cancelTurn(this.#turn)
    this.#turn = undefined
    this.#finder = null
  }

  #schedule(delay = this.#context.quiet): void {
    if (this.#finder && !this.#patient) {
      this.#abandon()
      this.#patient = true
    }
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
    if (this.#context.held() || this.#finder) {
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
    this.#start()
  }

  #start(): void {
    const options = this.#options
    if (!options) return
    this.#waiting = null
    const { edges, nodes, positions, paths } = this.#context
    const boxes = this.#context.boxes()
    const zoom = this.#context.zoom()
    const outline = this.#outline
    const sight = this.#context.sight()
    this.#zoom = null
    const finder = new BridgeFinder({
      edges,
      positions,
      paths,
      maxEdges: options.maxEdges,
      shown: (edge) => edgeShown(nodes, edges, edge, sight),
      radius: (node) => {
        if (nodes.screenUnits[node] === 1) this.#zoom = zoom
        nodeOutline(nodes, boxes, node, positions.x(node), positions.y(node), zoom, outline)
        if (outline.shape === triangleShape) return outline.halfHeight
        return outline.shape === boxShape ? outline.halfWidth : outline.radius
      },
    })
    finder.collect()
    if (this.#last?.same(finder.input)) {
      this.#patient = false
      return
    }
    this.#finder = finder
    const loop = (): void => {
      this.#turn = undefined
      if (this.#finder !== finder) return
      const done = finder.step(performance.now() + this.#context.slice, this.set)
      if (!done) {
        this.#turn = defer(loop)
        return
      }
      this.#finder = null
      this.#last = finder.input
      this.#patient = this.#timer !== undefined
      if (finder.over && dev && !this.#warned) {
        this.#warned = true
        console.warn(
          `graph: more than maxEdges (${options.maxEdges}) edges to check for crossings; no bridges`,
        )
      }
      this.#context.request()
    }
    loop()
  }
}
