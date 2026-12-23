import { containerShape } from '../core/columns'
import type { GraphModel } from '../core/graph-model'
import type { Hierarchy } from '../core/hierarchy'
import { edgesBetween, forEachNodeInside } from '../core/lasso'
import type { Positions } from '../core/positions'
import type { Scene } from '../core/scene'
import type { PinchControl, TiltLayout } from '../core/tilt-engine'
import { edgePush, panBy, wheelFactor, wheelPixels, zoomAround } from '../core/view'
import type { Sight } from '../core/visibility'
import { listenPinch, type PinchGesture } from '../dom/gestures'
import type { ResolvedDefinition } from '../resolved-definition'
import type { Key, NodeOptions, Point, Style } from '../types'
import type { HostCamera } from './camera'
import type { DragFollow } from './drag-follow'
import { keysOf, sameEnd, sameTarget } from './element-keys'
import type { Emitter, GraphTarget, ZoomKey } from './events'
import type { FocusControl } from './focus-control'
import type { FoldControl } from './folding'
import type { GraphState, HostSurface } from './graph-instance'
import type { LayoutHost } from './layout-session'
import { lensContains } from './lens'
import type { LensControl } from './lens-control'
import type { MergeControl } from './merge-control'
import type { HostPicker } from './picking'
import type { PointerTool, ToolPointer } from './pointer-tool'
import { positionEvent } from './position-event'
import type { PositionMotion } from './position-motion'
import type { SelectionControl } from './selection-control'
import type { SpreadHost } from './spread'
import type { StateRegistry } from './state-registry'
import type { ViewControl } from './view-control'
import { glideDuration, type WheelSample } from './wheel-glide'

const svgNamespace = 'http://www.w3.org/2000/svg'
const lassoStep = 3
const clickSlop = 4
const touchSlop = 10
const autoPanZone = 40
const autoPanSpeed = 900
const autoPanFirstStep = 16
const autoPanLongestStep = 50
const lassoStyle =
  'fill:color-mix(in srgb,var(--graph-accent,#c93700) 10%,transparent);stroke:var(--graph-accent,#c93700);stroke-width:1.5;stroke-dasharray:4 3;stroke-linejoin:round'

interface FoldedDrag {
  readonly group: number
  members: number[]
  from: number[]
  readonly startX: number
  readonly startY: number
  x: number
  y: number
}

interface NodeDrag {
  readonly target: GraphTarget & { readonly kind: 'node' }
  readonly index: number
  readonly height: number
  indices: readonly number[]
  keys: readonly Key[]
  reported: readonly number[]
  folds: readonly FoldedDrag[]
  offsets: Float32Array
  readonly carried: ReadonlySet<number>
  readonly inLens: boolean
  started: boolean
}

interface Gesture {
  readonly id: number
  readonly touch: boolean
  readonly start: Point
  readonly target: GraphTarget | null
  drag: NodeDrag | null
  readonly lasso: Point[] | null
  readonly lassoScreen: boolean
  readonly lens: Point | null
  last: Point
  event: PointerEvent
  moved: boolean
  stopped: boolean
}

interface Pinch {
  readonly points: Map<number, Point>
  center: Point
  distance: number
  session: PinchControl | null
}

interface ToolGesture {
  readonly id: number
  readonly touch: boolean
  readonly start: Point
  readonly hit: GraphTarget | null
  last: Point
  moved: boolean
}

interface PointerMove {
  readonly event: PointerEvent
  readonly point: Point
  readonly target: GraphTarget | null | undefined
}

export interface PointerSource {
  readonly element: HTMLElement
  surface(): HostSurface
  readonly model: GraphModel
  readonly scene: Scene
  readonly hierarchy: Hierarchy
  readonly positions: Positions
  readonly registry: StateRegistry
  readonly spread: SpreadHost
  readonly motion: PositionMotion
  readonly views: ViewControl
  readonly camera: HostCamera
  readonly tilt?: () => TiltLayout | null
  readonly gesture: () => PointerTool | null
  readonly lens: LensControl
  readonly focus: FocusControl
  readonly selection: SelectionControl
  readonly folds: FoldControl
  readonly merges: MergeControl
  readonly picker: HostPicker
  readonly layouts: LayoutHost
  readonly follow: DragFollow
  readonly emitter: Emitter
  state(): GraphState
  patch(next: Partial<GraphState>): void
  definition(): ResolvedDefinition
  sight(): Sight
  edgeKeys(index: number, sight: Sight, visit: (key: Key) => void): void
  request(): void
  destroyed(): boolean
}

type PointerListener = readonly [string, (event: never) => void, AddEventListenerOptions?]

interface PinchWatch {
  readonly active: boolean
  stop(): void
}

function pinchShape(points: ReadonlyMap<number, Point>): { center: Point; distance: number } {
  const [a, b] = [...points.values()]
  if (!a || !b) return { center: a ?? { x: 0, y: 0 }, distance: 0 }
  return {
    center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.hypot(a.x - b.x, a.y - b.y),
  }
}

function zoomKey(): ZoomKey {
  const agent = navigator as Navigator & { userAgentData?: { platform?: string } }
  const platform = agent.userAgentData?.platform || agent.platform || ''
  return /mac|iphone|ipad|ipod/i.test(platform) ? 'Meta' : 'Control'
}

function dragStyle(options: NodeOptions<unknown>, container: boolean): Style<unknown, boolean> {
  const own = container ? options.container?.drag : undefined
  return own ?? options.drag ?? true
}

function draggableMarks(definition: ResolvedDefinition): boolean {
  return definition.marks.some((mark) => {
    if (mark.type !== 'nodes') return false
    const options = (mark as { readonly options?: NodeOptions<unknown> }).options
    return options?.drag !== undefined || options?.container?.drag !== undefined
  })
}

function wheelSample(
  event: WheelEvent,
  mode: number,
  delta: number,
  vertical: boolean,
): WheelSample {
  const legacy = event as WheelEvent & {
    readonly wheelDeltaX?: unknown
    readonly wheelDeltaY?: unknown
  }
  const ticks = vertical ? legacy.wheelDeltaY : legacy.wheelDeltaX
  return { mode, delta, ticks: typeof ticks === 'number' ? ticks : undefined, pinch: event.ctrlKey }
}

function stopGesture(current: Gesture): void {
  current.stopped = true
  current.moved = true
}

export class PointerInput {
  #gesture: Gesture | null = null
  #pinch: Pinch | null = null
  #tail: { readonly session: PinchControl; readonly id: number } | null = null
  #autoPanning = false
  #autoPanTime = -1
  #pendingMove: PointerMove | null = null
  #moveRequest = 0
  #lassoLayer: SVGSVGElement | null = null
  #pinchGestures: PinchWatch | null = null
  #listened: {
    readonly canvas: HTMLCanvasElement
    readonly listeners: readonly PointerListener[]
  } | null = null
  #tool: PointerTool | null = null
  #toolGesture: ToolGesture | null = null
  #toolCursor: string | null = null
  #wheelTime = Number.NEGATIVE_INFINITY
  readonly #source: PointerSource

  constructor(source: PointerSource) {
    this.#source = source
  }

  get #canvas(): HTMLCanvasElement {
    return this.#source.surface().events
  }

  listen(canvas: HTMLCanvasElement): void {
    this.unlisten()
    const listeners = this.#pointerListeners()
    for (const [name, listener, options] of listeners) {
      canvas.addEventListener(name, listener as EventListener, options)
    }
    this.#pinchGestures = listenPinch(canvas, {
      start: () => this.#onPinchStart(),
      change: (change) => this.#onPinchChange(change),
    })
    this.#listened = { canvas, listeners }
  }

  unlisten(): void {
    this.#pinchGestures?.stop()
    this.#pinchGestures = null
    const listened = this.#listened
    if (!listened) return
    this.#listened = null
    for (const [name, listener] of listened.listeners) {
      listened.canvas.removeEventListener(name, listener as EventListener)
    }
  }

  #pointerListeners(): readonly PointerListener[] {
    return [
      ['pointerdown', this.onPointerDown],
      ['pointermove', this.onPointerMove],
      ['pointerup', this.onPointerUp],
      ['pointercancel', this.onPointerCancel],
      ['pointerleave', this.onPointerLeave],
      ['dblclick', this.onDoubleClick],
      ['contextmenu', this.onContextMenu],
      ['wheel', this.onWheel, { passive: false }],
    ]
  }

  get tool(): PointerTool | null {
    return this.#tool
  }

  #activeTool(): PointerTool | null {
    return this.#tool ?? this.#source.gesture()
  }

  setTool(tool: PointerTool | null): void {
    const held = this.#toolGesture
    if (held) {
      this.#toolGesture = null
      this.#source.surface().claim(false)
      const canvas = this.#canvas
      if (canvas.hasPointerCapture?.(held.id)) canvas.releasePointerCapture(held.id)
    }
    this.#tool = tool
    this.#toolCursor = null
    this.updateCursor()
  }

  get autoPanning(): boolean {
    return this.#autoPanning
  }

  dragging(): readonly number[] | undefined {
    return this.#gesture?.drag?.indices
  }

  hasDrag(): boolean {
    return Boolean(this.#gesture?.drag)
  }

  redrawLasso(): void {
    const gesture = this.#gesture
    if (gesture?.lasso) this.#drawLasso(gesture.lasso, gesture.lassoScreen)
  }

  #local(event: MouseEvent): Point {
    const rect = this.#canvas.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  #pointerEvent(event: MouseEvent, hit: GraphTarget | null) {
    const point = this.#local(event)
    return {
      target: hit,
      point,
      world: this.#source.camera.worldAt(point),
      originalEvent: event,
    }
  }

  hover(next: GraphTarget | null, event: MouseEvent | null): void {
    const source = this.#source
    const current = source.state().hovered
    const same = sameTarget(current, next)
    if (same && sameEnd(current, next)) return
    if (!same) source.registry.set('hovered', next ? keysOf(next) : {})
    source.patch({ hovered: next })
    if (current && event)
      source.emitter.emit('pointerleave', { target: current, originalEvent: event })
    if (next && event) source.emitter.emit('pointerenter', { target: next, originalEvent: event })
    if (source.destroyed()) return
    this.updateCursor()
    source.request()
  }

  updateCursor(): void {
    const source = this.#source
    const gesture = this.#gesture
    const canvas = this.#canvas
    const interaction = source.definition().interaction
    const interactive = interaction.select !== false || interaction.drag
    const tooled = this.#toolCursor !== null && !gesture && !this.#pinch
    if (tooled || this.#toolGesture) canvas.style.cursor = this.#toolCursor ?? ''
    else if (gesture?.lasso) canvas.style.cursor = 'crosshair'
    else if (gesture?.moved) canvas.style.cursor = 'grabbing'
    else if (source.state().hovered && interactive) canvas.style.cursor = 'pointer'
    else canvas.style.cursor = ''
    source.surface().hover(source.state().hovered !== null || this.#toolCursor !== null)
  }

  #drawLasso(points: readonly Point[] | null, screenSpace = false): void {
    if (!points) {
      this.#lassoLayer?.remove()
      this.#lassoLayer = null
      return
    }
    let layer = this.#lassoLayer
    if (!layer) {
      layer = document.createElementNS(svgNamespace, 'svg')
      layer.setAttribute('aria-hidden', 'true')
      layer.style.cssText =
        'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible'
      const path = document.createElementNS(svgNamespace, 'path')
      path.style.cssText = lassoStyle
      layer.append(path)
      this.#source.element.append(layer)
      this.#lassoLayer = layer
    }
    const camera = this.#source.camera
    const path = points.map((point) => {
      const screen = screenSpace ? point : camera.screenAt(point)
      return `${screen.x} ${screen.y}`
    })
    layer.firstElementChild?.setAttribute('d', `M${path.join('L')}Z`)
  }

  #selectInside(polygon: readonly Point[], screenSpace = false): void {
    const source = this.#source
    const { scene, positions, registry, camera, selection, picker } = source
    const sight = source.sight()
    const edges = source.definition().interaction.lassoEdges
    const inside: Key[] = []
    const within = edges ? new Uint8Array(scene.nodes.capacity) : null
    const view = source.state().view
    const project = screenSpace
      ? (index: number): Point =>
          camera.screenAt(
            { x: positions.x(index), y: positions.y(index) },
            view,
            camera.nodeHeight(index),
          )
      : undefined
    forEachNodeInside(
      polygon,
      scene.nodes,
      positions,
      sight,
      (index) => {
        if (screenSpace && scene.nodes.shape[index] === containerShape) return
        if (!camera.facing(index)) return
        if (within) within[index] = 1
        const key = scene.nodes.keys[index]
        if (key === undefined || scene.nodes.shape[index] === containerShape) return
        if (!registry.has('selected', 'nodes', key)) inside.push(key)
      },
      project,
    )
    const lines: Key[] = []
    if (within) {
      const taken = new Set<Key>()
      edgesBetween(within, scene.nodes, scene.edges, sight, (index) => {
        source.edgeKeys(index, sight, (key) => {
          if (taken.has(key) || registry.has('selected', 'edges', key)) return
          taken.add(key)
          lines.push(key)
        })
      })
    }
    const shapes =
      !screenSpace && registry.shaped
        ? picker
            .shapesInside(polygon, sight)
            .filter((key) => !registry.has('selected', 'shapes', key))
        : []
    if (inside.length === 0 && lines.length === 0 && shapes.length === 0) return
    const current = selection.base()
    selection.ask({
      ...current,
      nodes: [...current.nodes, ...inside],
      ...(lines.length > 0 ? { edges: [...current.edges, ...lines] } : {}),
      ...(registry.shaped ? { shapes: [...(current.shapes ?? []), ...shapes] } : {}),
    })
  }

  cancelLasso(): boolean {
    const gesture = this.#gesture
    if (!gesture?.lasso) return false
    const canvas = this.#canvas
    if (canvas.hasPointerCapture?.(gesture.id)) canvas.releasePointerCapture(gesture.id)
    this.#gesture = null
    this.#autoPanning = false
    this.#source.surface().claim(false)
    this.#drawLasso(null)
    this.updateCursor()
    return true
  }

  #draggable(index: number): boolean {
    const record = this.#source.model.nodeAt(index)
    if (!record) return false
    const style = dragStyle(
      record.mark.options,
      this.#source.scene.nodes.shape[index] === containerShape,
    )
    return (typeof style === 'function' ? style(record.datum) : style) !== false
  }

  #pinned(hit: GraphTarget | null): boolean {
    if (hit?.kind !== 'node' || !draggableMarks(this.#source.definition())) return false
    const index = this.#source.model.node(hit.key)?.index ?? -1
    return index >= 0 && !this.#draggable(index)
  }

  #startDrag(hit: GraphTarget, point: Point): NodeDrag | null {
    if (hit.kind !== 'node' || !this.#source.definition().interaction.drag) return null
    const { model, scene, hierarchy, positions, registry, motion, camera, lens, folds } =
      this.#source
    const chosen = draggableMarks(this.#source.definition())
    const pressed = model.node(hit.key)?.index ?? -1
    if (chosen && pressed >= 0 && !this.#draggable(pressed)) return null
    const group = registry.has('selected', 'nodes', hit.key)
      ? registry.members('selected').nodes
      : [hit.key]
    const shown = lens.shown
    const inLens = shown !== null && shown.follow === null && lensContains(shown, point)
    const height = camera.nodeHeight(pressed)
    const world = camera.worldAt(point, camera.viewAt(point), height)
    const indices: number[] = []
    const folded: FoldedDrag[] = []
    const taken = new Set<number>()
    const carried = new Set<number>()
    const carry = (index: number) => {
      carried.add(index)
      take(index, true)
    }
    const take = (index: number, held = false) => {
      const key = scene.nodes.keys[index]
      if (taken.has(index) || key === undefined || scene.nodes.alive[index] !== 1) return
      if (chosen && !held && !this.#draggable(index)) return
      taken.add(index)
      if (scene.nodes.shape[index] === containerShape) {
        hierarchy.forEachDescendant(index, carry)
        return
      }
      indices.push(index)
      const members = folds.members(index)
      if (!members) return
      const from: number[] = []
      for (const member of members) {
        motion.free(member)
        from.push(positions.x(member), positions.y(member))
      }
      const x = positions.x(index)
      const y = positions.y(index)
      folded.push({ group: index, members, from, startX: x, startY: y, x, y })
    }
    for (const key of group) {
      const record = model.node(key)
      if (record) take(record.index)
    }
    const offsets = new Float32Array(indices.length * 2)
    indices.forEach((index, i) => {
      motion.free(index)
      offsets[i * 2] = positions.x(index) - world.x
      offsets[i * 2 + 1] = positions.y(index) - world.y
    })
    const drag: NodeDrag = {
      target: { ...hit, kind: 'node' },
      index: pressed,
      height,
      indices,
      keys: [],
      reported: [],
      folds: folded,
      offsets,
      carried,
      inLens,
      started: false,
    }
    this.#report(drag)
    return drag
  }

  #report(drag: NodeDrag): void {
    const { model, folds } = this.#source
    const keys: Key[] = []
    const reported: number[] = []
    const add = (index: number) => {
      const key = model.nodeAt(index)?.key
      if (key === undefined) return
      keys.push(key)
      reported.push(index)
    }
    const folded = new Map(drag.folds.map((fold) => [fold.group, fold]))
    for (const index of drag.indices) {
      const fold = folded.get(index)
      if (!fold) {
        add(index)
        continue
      }
      if (folds.reported(index)) add(index)
      for (const member of fold.members) if (folds.reported(member)) add(member)
    }
    drag.keys = keys
    drag.reported = reported
  }

  #dragEvent(drag: NodeDrag, event: PointerEvent) {
    const point = this.#local(event)
    return {
      target: drag.target,
      keys: drag.keys,
      point,
      world: this.#source.camera.worldAt(
        point,
        this.#source.camera.dragView(drag.inLens),
        drag.height,
      ),
      originalEvent: event,
    }
  }

  readonly onPointerDown = (event: PointerEvent): void => {
    const source = this.#source
    if (this.#pinch) return
    const gesture = this.#gesture
    if (gesture) {
      if (gesture.touch && event.pointerType === 'touch' && event.pointerId !== gesture.id) {
        this.#beginPinch(gesture, event)
      }
      return
    }
    const held = this.#toolGesture
    if (held) {
      if (held.touch && event.pointerType === 'touch' && event.pointerId !== held.id) {
        this.#pinchFromTool(held, event)
      }
      return
    }
    if (event.button !== 0) return
    source.views.animation = null
    source.focus.remembered = null
    source.focus.release()
    if (source.destroyed()) return
    const point = this.#local(event)
    source.lens.track(point)
    const hit = source.picker.pick(point)
    const tool = this.#activeTool()
    if (tool && this.#takeTool(tool, event, point, hit)) return
    const drag = hit ? this.#startDrag(hit, point) : null
    const { lasso, select, lassoModifier } = source.definition().interaction
    const solid = hit !== null && hit.kind !== 'shape'
    const loose = !solid || (drag === null && (lassoModifier === null || this.#pinned(hit)))
    const keyed = lassoModifier === null || event.shiftKey
    const lassoing = loose && keyed && lasso && select === 'multiple'
    const screenSpace =
      source.definition().tilt?.pointer?.(source.tilt?.() ?? null)?.lassoScreen ?? false
    const shown = source.lens.shown
    const moveLens = !solid && !lassoing && shown?.follow === null && lensContains(shown, point)
    this.#gesture = {
      id: event.pointerId,
      touch: event.pointerType === 'touch',
      start: point,
      last: point,
      event,
      target: hit,
      drag,
      lasso: lassoing
        ? [
            screenSpace
              ? { x: point.x, y: point.y }
              : source.camera.worldAt(point, source.state().view),
          ]
        : null,
      lassoScreen: screenSpace,
      lens: moveLens && shown ? shown.at : null,
      moved: false,
      stopped: false,
    }
    this.#canvas.setPointerCapture?.(event.pointerId)
    if (drag || lassoing) source.surface().claim(true)
    if (lassoing) this.updateCursor()
  }

  #takeTool(
    tool: PointerTool,
    event: PointerEvent,
    point: Point,
    hit: GraphTarget | null,
  ): boolean {
    const source = this.#source
    const shown = source.lens.shown
    if (shown && lensContains(shown, point)) return false
    if (!tool.down({ event, point, hit })) return false
    if (source.destroyed() || this.#activeTool() !== tool) return true
    this.#toolGesture = {
      id: event.pointerId,
      touch: event.pointerType === 'touch',
      start: point,
      hit,
      last: point,
      moved: false,
    }
    this.#canvas.setPointerCapture?.(event.pointerId)
    source.surface().claim(true)
    this.#toolCursor = tool.cursor({ event, point, hit })
    this.updateCursor()
    return true
  }

  #moveTool(held: ToolGesture, event: PointerEvent, point: Point): void {
    held.last = point
    const slop = held.touch ? touchSlop : clickSlop
    if (!held.moved && Math.hypot(point.x - held.start.x, point.y - held.start.y) > slop) {
      held.moved = true
    }
    this.#queueMove(event, point, undefined)
    const tool = this.#activeTool()
    if (!tool) return
    const pointer: ToolPointer = { event, point, hit: held.hit }
    tool.move(pointer)
    if (this.#source.destroyed() || this.#toolGesture !== held) return
    this.#setToolCursor(tool.cursor(pointer))
  }

  #endTool(held: ToolGesture, event: PointerEvent, cancelled: boolean): void {
    const source = this.#source
    this.#toolGesture = null
    source.surface().claim(false)
    const canvas = this.#canvas
    if (canvas.hasPointerCapture?.(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
    const point = this.#local(event)
    const click = this.#activeTool()?.up({ event, point, hit: held.hit }, cancelled) ?? false
    if (source.destroyed()) return
    const clicked = click && !cancelled && !held.moved ? this.#present(held.hit) : undefined
    if (clicked !== undefined) {
      source.emitter.emit('click', this.#pointerEvent(event, clicked))
      if (source.destroyed()) return
    }
    this.#toolCursor = null
    if (!cancelled && !held.touch) {
      const hit = source.picker.pick(point)
      this.hover(hit, event)
      if (source.destroyed()) return
      this.#hoverTool(event, point, hit)
    }
    this.updateCursor()
  }

  #pinchFromTool(held: ToolGesture, event: PointerEvent): void {
    const source = this.#source
    this.#toolGesture = null
    this.#toolCursor = null
    source.surface().claim(false)
    this.#activeTool()?.up({ event, point: held.last, hit: held.hit }, true)
    if (source.destroyed()) return
    source.views.animation = null
    this.#startPinch(held.id, held.last, event)
  }

  #hoverTool(event: PointerEvent, point: Point, hit: GraphTarget | null): void {
    const tool = this.#activeTool()
    if (tool) this.#setToolCursor(tool.cursor({ event, point, hit }))
  }

  #setToolCursor(cursor: string | null): void {
    if (cursor === this.#toolCursor) return
    this.#toolCursor = cursor
    this.updateCursor()
  }

  #beginPinch(current: Gesture, event: PointerEvent): void {
    const source = this.#source
    this.#gesture = null
    source.surface().claim(false)
    this.#autoPanning = false
    source.views.animation = null
    if (current.drag?.started) {
      source.follow.release()
      source.emitter.emit('dragend', this.#dragEvent(current.drag, current.event))
    }
    if (source.destroyed()) return
    if (current.lasso) this.#drawLasso(null)
    this.#startPinch(current.id, current.last, event)
  }

  #startPinch(id: number, last: Point, event: PointerEvent): void {
    const points = new Map([
      [id, last],
      [event.pointerId, this.#local(event)],
    ])
    const source = this.#source
    const interaction = source.definition().interaction
    const session =
      this.#activeTool()?.pinch?.(
        source.views.base(),
        { zoom: interaction.zoom !== false, pan: interaction.pan },
        points,
      ) ?? null
    this.#tail = null
    this.#pinch = { points, ...pinchShape(points), session }
    this.#canvas.setPointerCapture?.(event.pointerId)
    this.updateCursor()
  }

  #movePinch(current: Pinch): void {
    const source = this.#source
    if (!source.surface().viewGestures) return
    const { center, distance } = pinchShape(current.points)
    if (current.session) {
      current.session.move(current.points)
      current.center = center
      current.distance = distance
      return
    }
    const definition = source.definition()
    const { zoom, pan } = definition.interaction
    const views = source.views
    const size = views.viewport()
    let view = views.base()
    if (zoom && current.distance > 0 && distance > 0) {
      view = zoomAround(view, size, current.center, distance / current.distance, definition.view)
    }
    if (pan) view = panBy(view, center.x - current.center.x, center.y - current.center.y)
    current.center = center
    current.distance = distance
    views.commit(view, 'user')
  }

  #endPinch(current: Pinch, event: PointerEvent, cancelled: boolean): void {
    const canvas = this.#canvas
    const session = current.session
    current.points.delete(event.pointerId)
    if (canvas.hasPointerCapture?.(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
    this.#pinch = null
    const [rest] = current.points
    this.#tail = session && !cancelled && rest ? { session, id: rest[0] } : null
    if (session && !this.#tail) session.end(cancelled)
    if (rest) {
      const [id, point] = rest
      this.#gesture = {
        id,
        touch: true,
        start: point,
        last: point,
        event,
        target: null,
        drag: null,
        lasso: null,
        lassoScreen: false,
        lens: null,
        moved: true,
        stopped: false,
      }
    }
    this.updateCursor()
  }

  #moveDrag(drag: NodeDrag, point: Point, event: PointerEvent): void {
    const { spread, positions, camera, emitter } = this.#source
    if (!drag.started) {
      drag.started = true
      emitter.emit('dragstart', this.#dragEvent(drag, event))
      if (this.#source.destroyed()) return
      for (const index of drag.indices) if (!drag.carried.has(index)) spread.detach(index)
      spread.settle(performance.now())
      this.#source.follow.start(drag.indices)
    }
    const world = camera.worldAtOrNull(point, camera.dragView(drag.inLens), drag.height)
    if (!world) return
    drag.indices.forEach((index, i) => {
      const x = world.x + (drag.offsets[i * 2] ?? 0)
      const y = world.y + (drag.offsets[i * 2 + 1] ?? 0)
      spread.carry(index, x - positions.x(index), y - positions.y(index))
      positions.set(index, x, y)
    })
    for (const fold of drag.folds) {
      const x = positions.x(fold.group)
      const y = positions.y(fold.group)
      const dx = x - fold.startX
      const dy = y - fold.startY
      fold.members.forEach((member, at) => {
        positions.set(member, (fold.from[at * 2] ?? 0) + dx, (fold.from[at * 2 + 1] ?? 0) + dy)
      })
      this.#source.folds.shift(fold.group, fold.members, x - fold.x, y - fold.y)
      fold.x = x
      fold.y = y
    }
    this.#source.layouts.pin(drag.indices)
    this.#source.follow.hold(drag.indices)
    emitter.emit('drag', this.#dragEvent(drag, event))
    if (this.#source.destroyed()) return
    if (drag.keys.length > 0 && emitter.has('positionchange')) {
      const moved = new Map<Key, Point>()
      drag.keys.forEach((key, i) => {
        const index = drag.reported[i] ?? 0
        moved.set(
          key,
          spread.owns(index)
            ? { x: spread.baseX(index), y: spread.baseY(index) }
            : { x: positions.x(index), y: positions.y(index) },
        )
      })
      emitter.emit('positionchange', positionEvent('drag', moved, this.#source.surface()))
    }
    this.#source.request()
  }

  #extendLasso(current: Gesture, lasso: Point[], point: Point): void {
    const camera = this.#source.camera
    const end = lasso[lasso.length - 1]
    const last = end ? (current.lassoScreen ? end : camera.screenAt(end)) : current.start
    if (current.moved && Math.hypot(point.x - last.x, point.y - last.y) >= lassoStep) {
      lasso.push(current.lassoScreen ? { x: point.x, y: point.y } : camera.worldAt(point))
      this.#drawLasso(lasso, current.lassoScreen)
    }
  }

  #autoPanVelocity(): Point | null {
    const current = this.#gesture
    const { autoPan, pan } = this.#source.definition().interaction
    if (!current || !autoPan || !pan || (current.lasso !== null && current.lassoScreen)) {
      return null
    }
    if (!current.drag?.started && !(current.lasso && current.moved)) return null
    const { width, height } = this.#source.views.viewport()
    const x = edgePush(current.last.x, width, autoPanZone)
    const y = edgePush(current.last.y, height, autoPanZone)
    if (x === 0 && y === 0) return null
    const speed = autoPanSpeed * autoPan.speed
    return { x: x * speed, y: y * speed }
  }

  #followEdge(): void {
    if (this.#autoPanning || !this.#autoPanVelocity()) return
    this.#autoPanning = true
    this.#autoPanTime = -1
    this.#source.request()
  }

  stepAutoPan(now: number): void {
    const velocity = this.#autoPanVelocity()
    const current = this.#gesture
    if (!velocity || !current) {
      this.#autoPanning = false
      return
    }
    const elapsed =
      this.#autoPanTime < 0
        ? autoPanFirstStep
        : Math.min(autoPanLongestStep, Math.max(0, now - this.#autoPanTime))
    this.#autoPanTime = now
    const panned = this.#source.views.panAlong(
      (-velocity.x * elapsed) / 1000,
      (-velocity.y * elapsed) / 1000,
    )
    if (!panned) {
      if (elapsed > 0) this.#autoPanning = false
      return
    }
    if (current.drag) this.#moveDrag(current.drag, current.last, current.event)
    else if (current.lasso) this.#extendLasso(current, current.lasso, current.last)
  }

  #queueMove(event: PointerEvent, point: Point, hit: GraphTarget | null | undefined): void {
    if (!this.#source.emitter.has('pointermove')) return
    this.#pendingMove = { event, point, target: hit }
    if (this.#moveRequest === 0) this.#moveRequest = requestAnimationFrame(this.#emitMove)
  }

  readonly #emitMove = (): void => {
    this.#moveRequest = 0
    const move = this.#pendingMove
    this.#pendingMove = null
    if (!move || this.#source.destroyed()) return
    const { event, point } = move
    const hit = move.target === undefined ? this.#source.picker.pick(point, true) : move.target
    this.#source.emitter.emit('pointermove', {
      target: hit,
      point,
      world: this.#source.camera.worldAt(point),
      originalEvent: event,
    })
  }

  readonly onPointerMove = (event: PointerEvent): void => {
    const source = this.#source
    const pinch = this.#pinch
    if (pinch) {
      if (!pinch.points.has(event.pointerId)) return
      pinch.points.set(event.pointerId, this.#local(event))
      this.#movePinch(pinch)
      return
    }
    const point = this.#local(event)
    const held = this.#toolGesture
    if (held) {
      if (held.id !== event.pointerId) return
      source.lens.track(point)
      this.#moveTool(held, event, point)
      return
    }
    const gesture = this.#gesture
    if (!gesture || gesture.id === event.pointerId) source.lens.track(point)
    if (!gesture) {
      const hit = source.picker.pick(point, true)
      this.hover(hit, event)
      if (source.destroyed()) return
      if (this.#activeTool()) this.#hoverTool(event, point, hit)
      this.#queueMove(event, point, hit)
      return
    }
    if (gesture.id !== event.pointerId) return
    gesture.event = event
    this.#queueMove(event, point, gesture.drag?.started ? gesture.drag.target : undefined)
    const slop = gesture.touch ? touchSlop : clickSlop
    if (!gesture.moved && Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y) > slop) {
      gesture.moved = true
      this.updateCursor()
    }
    const { lasso, drag } = gesture
    if (gesture.lens && !source.lens.wanted) stopGesture(gesture)
    if (gesture.stopped) {
      gesture.last = point
      return
    }
    if (gesture.lens && source.lens.wanted) {
      const from = gesture.lens
      source.lens.place({
        x: from.x + point.x - gesture.start.x,
        y: from.y + point.y - gesture.start.y,
      })
      gesture.last = point
      return
    }
    if (lasso) {
      this.#extendLasso(gesture, lasso, point)
      gesture.last = point
      this.#followEdge()
      return
    }
    if (drag) {
      gesture.last = point
      if (!gesture.moved) return
      this.#moveDrag(drag, point, event)
      this.#followEdge()
      return
    }
    if (source.definition().interaction.pan && source.surface().viewGestures) {
      const views = source.views
      views.commit(panBy(views.base(), point.x - gesture.last.x, point.y - gesture.last.y), 'user')
    }
    gesture.last = point
  }

  dropLostDrag(removed: readonly { readonly index: number }[]): void {
    const current = this.#gesture
    const drag = current?.drag
    if (!current || !drag || removed.length === 0) return
    const gone = new Set<number>()
    for (const { index } of removed) gone.add(index)
    if (gone.has(drag.index)) {
      current.drag = null
      stopGesture(current)
      if (!drag.started) return
      this.#source.follow.release()
      this.#source.emitter.emit('dragend', this.#dragEvent(drag, current.event))
      return
    }
    const lost = (index: number) => gone.has(index)
    if (!drag.indices.some(lost) && !drag.folds.some((fold) => fold.members.some(lost))) return
    const indices: number[] = []
    const offsets: number[] = []
    drag.indices.forEach((index, i) => {
      if (gone.has(index)) return
      indices.push(index)
      offsets.push(drag.offsets[i * 2] ?? 0, drag.offsets[i * 2 + 1] ?? 0)
    })
    const folds = drag.folds.filter((fold) => !gone.has(fold.group))
    for (const fold of folds) {
      const members: number[] = []
      const from: number[] = []
      fold.members.forEach((member, at) => {
        if (gone.has(member)) return
        members.push(member)
        from.push(fold.from[at * 2] ?? 0, fold.from[at * 2 + 1] ?? 0)
      })
      fold.members = members
      fold.from = from
    }
    drag.indices = indices
    drag.folds = folds
    drag.offsets = new Float32Array(offsets)
    this.#report(drag)
  }

  #present(target: GraphTarget | null): GraphTarget | null | undefined {
    return target && (this.#source.picker.current(target) ?? undefined)
  }

  #endGesture(event: PointerEvent, cancelled: boolean): void {
    const source = this.#source
    const pinch = this.#pinch
    if (pinch?.points.has(event.pointerId)) {
      this.#endPinch(pinch, event, cancelled)
      return
    }
    const held = this.#toolGesture
    if (held) {
      if (held.id === event.pointerId) this.#endTool(held, event, cancelled)
      return
    }
    const ended = this.#gesture
    if (!ended || ended.id !== event.pointerId) return
    this.#gesture = null
    this.#autoPanning = false
    source.surface().claim(false)
    const canvas = this.#canvas
    if (canvas.hasPointerCapture?.(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
    if (ended.drag?.started) {
      source.follow.release()
      source.emitter.emit('dragend', this.#dragEvent(ended.drag, event))
    }
    if (source.destroyed()) return
    if (this.#tail?.id === ended.id) {
      const tail = this.#tail
      this.#tail = null
      tail.session.end(cancelled)
    }
    if (ended.lasso) {
      this.#drawLasso(null)
      if (!cancelled && ended.moved) this.#selectInside(ended.lasso, ended.lassoScreen)
      if (source.destroyed()) return
    }
    const clicked = cancelled || ended.moved ? undefined : this.#present(ended.target)
    if (clicked !== undefined) {
      source.emitter.emit('click', this.#pointerEvent(event, clicked))
      if (source.destroyed()) return
      const selected = this.#present(clicked)
      if (selected !== undefined) {
        source.selection.select(selected, event.shiftKey || event.metaKey || event.ctrlKey)
        if (source.destroyed()) return
      }
    }
    if (!cancelled && !ended.touch) {
      const point = this.#local(event)
      const hit = source.picker.pick(point)
      this.hover(hit, event)
      if (source.destroyed()) return
      if (this.#activeTool()) this.#hoverTool(event, point, hit)
    } else this.#toolCursor = null
    this.updateCursor()
  }

  readonly onPointerUp = (event: PointerEvent): void => {
    this.#endGesture(event, false)
  }

  readonly onPointerCancel = (event: PointerEvent): void => {
    this.#endGesture(event, true)
  }

  readonly onPointerLeave = (event: PointerEvent): void => {
    if (this.#gesture || this.#pinch || this.#toolGesture) return
    this.#setToolCursor(null)
    this.hover(null, event)
    if (this.#source.destroyed()) return
    this.#source.lens.leave()
  }

  readonly onDoubleClick = (event: MouseEvent): void => {
    const source = this.#source
    if (this.#activeTool()?.doubleClick?.()) return
    const hit = source.picker.pick(this.#local(event))
    source.emitter.emit('doubleclick', this.#pointerEvent(event, hit))
    if (source.destroyed() || event.defaultPrevented) return
    const interaction = source.definition().interaction
    if (interaction.fold && hit?.kind === 'node' && source.folds.isGroup(hit.key)) {
      source.folds.toggle(hit.key)
      return
    }
    if (interaction.openMerges && hit?.kind === 'edge') {
      const id = source.merges.of(hit.key)
      if (id !== null) source.merges.toggle(id)
    }
  }

  readonly onContextMenu = (event: MouseEvent): void => {
    const source = this.#source
    source.emitter.emit(
      'contextmenu',
      this.#pointerEvent(event, source.picker.pick(this.#local(event))),
    )
  }

  #pinchPoint(change: PinchGesture): Point {
    if (change.clientX !== null && change.clientY !== null) {
      const rect = this.#canvas.getBoundingClientRect()
      return { x: change.clientX - rect.left, y: change.clientY - rect.top }
    }
    const pointer = this.#source.lens.pointer
    if (pointer) return pointer
    const { width, height } = this.#source.views.viewport()
    return { x: width / 2, y: height / 2 }
  }

  #onPinchStart(): boolean {
    const source = this.#source
    if (!source.surface().viewGestures || source.destroyed()) return false
    const lens = source.lens
    return Boolean(source.definition().interaction.zoom) || Boolean(lens.shown && lens.wanted)
  }

  #onPinchChange(change: PinchGesture): void {
    if (this.#pinch || this.#gesture?.touch || this.#toolGesture?.touch) return
    const source = this.#source
    const definition = source.definition()
    const { zoom } = definition.interaction
    const at = this.#pinchPoint(change)
    const lens = source.lens
    const shown = lens.shown
    if (shown && lens.wanted && lensContains(shown, at)) {
      lens.magnify(change.factor ** (zoom ? zoom.speed : 1))
      return
    }
    if (!zoom) return
    const views = source.views
    views.animation = null
    const factor = change.factor ** zoom.speed
    views.commit(zoomAround(views.base(), views.viewport(), at, factor, definition.view), 'user')
  }

  readonly onWheel = (event: WheelEvent): void => {
    const source = this.#source
    if (!source.surface().viewGestures) return
    if (event.ctrlKey && this.#pinchGestures?.active) {
      event.preventDefault()
      return
    }
    const deltaX = event.deltaX
    const deltaY = event.deltaY
    const deltaMode = event.deltaMode
    const gap = event.timeStamp - this.#wheelTime
    this.#wheelTime = event.timeStamp
    const definition = source.definition()
    const { zoom, pan, wheel, wheelGlide } = definition.interaction
    const command = event.ctrlKey || event.metaKey
    const { width, height } = source.state()
    const views = source.views
    const lens = source.lens
    const shown = lens.shown
    if (
      shown &&
      lens.wanted &&
      (command || wheel === 'zoom') &&
      lensContains(shown, this.#local(event))
    ) {
      event.preventDefault()
      const speed = zoom ? zoom.speed : 1
      lens.magnify(wheelFactor(deltaY, deltaMode, height, speed, event.ctrlKey))
      return
    }
    if (zoom && (command || wheel === 'zoom')) {
      event.preventDefault()
      const factor = wheelFactor(deltaY, deltaMode, height, zoom.speed, event.ctrlKey)
      const sample = wheelSample(event, deltaMode, deltaY, true)
      views.glideZoom(this.#local(event), factor, glideDuration(gap, sample, wheelGlide))
      return
    }
    if (command) return
    if (wheel === 'pan' && pan) {
      event.preventDefault()
      const vertical = Math.abs(deltaY) >= Math.abs(deltaX)
      const sample = wheelSample(event, deltaMode, vertical ? deltaY : deltaX, vertical)
      let dx = wheelPixels(deltaX, deltaMode, width)
      let dy = wheelPixels(deltaY, deltaMode, height)
      if (event.shiftKey && dx === 0) [dx, dy] = [dy, 0]
      views.glidePan(dx, dy, this.#local(event), glideDuration(gap, sample, wheelGlide))
      return
    }
    if (wheel === 'page' && zoom) {
      source.emitter.emit('zoomhint', { key: zoomKey(), originalEvent: event })
    }
  }

  abandon(): void {
    const source = this.#source
    const canvas = this.#canvas
    this.stopMoves()
    const held = this.#toolGesture
    if (held) {
      this.#endTool(held, new PointerEvent('pointercancel', { pointerId: held.id }), true)
      if (source.destroyed()) return
    }
    const pinch = this.#pinch
    this.#pinch = null
    this.#tail = null
    for (const id of pinch?.points.keys() ?? []) {
      if (canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id)
    }
    const ended = this.#gesture
    this.#gesture = null
    this.#autoPanning = false
    if (ended) {
      if (canvas.hasPointerCapture?.(ended.id)) canvas.releasePointerCapture(ended.id)
      if (ended.lasso) this.#drawLasso(null)
      if (ended.drag?.started) {
        source.follow.release()
        source.emitter.emit('dragend', this.#dragEvent(ended.drag, ended.event))
        if (source.destroyed()) return
      }
    }
    source.surface().claim(false)
    this.#toolCursor = null
    if (source.state().hovered) {
      source.registry.set('hovered', {})
      source.patch({ hovered: null })
    }
    canvas.style.cursor = ''
    source.surface().hover(false)
  }

  stopMoves(): void {
    if (this.#moveRequest !== 0) cancelAnimationFrame(this.#moveRequest)
    this.#moveRequest = 0
    this.#pendingMove = null
  }
}
