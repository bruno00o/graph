import type { GraphModel } from '../core/graph-model'
import type { Positions } from '../core/positions'
import type { Scene } from '../core/scene'
import { nearestNode, nodeToward } from '../core/spatial'
import type { TiltLayout } from '../core/tilt-engine'
import { centeredView, toScreen, viewProjection } from '../core/view'
import { nodeShown, type Sight } from '../core/visibility'
import { activeAround } from '../dom/shadow'
import type { ResolvedDefinition } from '../resolved-definition'
import type { Key, Point } from '../types'
import type { HostCamera } from './camera'
import { kindOf, sameTarget } from './element-keys'
import type { Emitter, GraphTarget } from './events'
import type { GraphState } from './graph-instance'
import type { StateRegistry } from './state-registry'
import type { ViewCause, ViewControl } from './view-control'

export const keyDuration = 200
const followMargin = 48
const focusOutline = '2px solid var(--graph-focus-ring,#c93700)'

export interface FocusSource {
  readonly element: HTMLElement
  readonly announcer: HTMLElement
  readonly model: GraphModel
  readonly scene: Scene
  readonly positions: Positions
  readonly registry: StateRegistry
  readonly views: ViewControl
  readonly camera: HostCamera
  readonly tilt?: () => TiltLayout | null
  readonly emitter: Emitter
  state(): GraphState
  patch(next: Partial<GraphState>): void
  definition(): ResolvedDefinition
  sight(): Sight
  target(kind: 'node' | 'edge', key: Key): GraphTarget | null
  focusable(target: GraphTarget): boolean
  prepare(): void
  request(): void
  destroyed(): boolean
}

export class FocusControl {
  remembered: GraphTarget | null = null
  #ring = 'none'
  readonly #source: FocusSource

  constructor(source: FocusSource) {
    this.#source = source
  }

  #nodePoint(key: Key): Point | null {
    const { model, positions } = this.#source
    const record = model.node(key)
    return record ? { x: positions.x(record.index), y: positions.y(record.index) } : null
  }

  point(focus: GraphTarget): Point | null {
    if (focus.kind === 'node') return this.#nodePoint(focus.key)
    const ends = this.#source.model.endpoints(focus.key)
    const a = ends ? this.#nodePoint(ends.source) : null
    const b = ends ? this.#nodePoint(ends.target) : null
    return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null
  }

  height(focus: GraphTarget): number {
    const tilt = this.#source.tilt?.() ?? null
    return tilt
      ? tilt.engine.focusHeight(
          tilt,
          focus.kind,
          focus.key,
          this.#source.model,
          this.#source.scene.nodes,
        )
      : 0
  }

  lensPoint(): Point {
    const { state, views } = this.#source
    const focused = state().focused
    const point = focused ? this.point(focused) : null
    const size = views.viewport()
    if (!focused || !point) return { x: size.width / 2, y: size.height / 2 }
    const projection = viewProjection(state().view, size)
    return toScreen(projection, point, { x: 0, y: 0 }, this.height(focused))
  }

  #labelOf(focus: GraphTarget): string {
    const { model, scene } = this.#source
    const record = focus.kind === 'node' ? model.node(focus.key) : model.edge(focus.key)
    const labels = focus.kind === 'node' ? scene.nodes.label : scene.edges.label
    return (record && labels[record.index]) || String(focus.key)
  }

  #announce(text: string): void {
    const announcer = this.#source.announcer
    announcer.textContent = announcer.textContent === text ? `${text} ` : text
  }

  #reveal(focus: GraphTarget, cause: ViewCause): void {
    const { views, camera } = this.#source
    if (cause === 'user' && !this.#source.definition().interaction.pan) return
    const point = this.point(focus)
    if (!point) return
    const view = views.base()
    const size = views.viewport()
    const height = this.height(focus)
    const screen = camera.screenAt(point, view, height)
    const inside =
      screen.x >= followMargin &&
      screen.x <= size.width - followMargin &&
      screen.y >= followMargin &&
      screen.y <= size.height - followMargin
    if (!inside) {
      const center = { x: size.width / 2, y: size.height / 2 }
      const target = centeredView(viewProjection(view, size), point, center, height)
      views.animateTo(target, keyDuration, cause)
    }
  }

  #holdsPageFocus(): boolean {
    const element = this.#source.element
    return activeAround(element) === element
  }

  set(next: GraphTarget | null, follow: ViewCause | null = null): void {
    this.#change(next, follow, focusOutline)
  }

  release(): void {
    this.setRing('none')
    this.#change(null, null, 'none')
  }

  #change(next: GraphTarget | null, follow: ViewCause | null, ring: string): void {
    const source = this.#source
    if (sameTarget(source.state().focused, next)) return
    source.registry.set('focused', next ? { [kindOf[next.kind]]: [next.key] } : {})
    source.patch({ focused: next })
    if (source.destroyed()) return
    if (next) {
      this.setRing('none')
      this.#announce(this.#labelOf(next))
      if (follow) this.#reveal(next, follow)
    } else if (!source.state().focused) {
      source.announcer.textContent = ''
      if (source.definition().interaction.keyboard && this.#holdsPageFocus()) this.setRing(ring)
    }
    source.emitter.emit('focuschange', { target: next })
    source.request()
  }

  move(direction: Point): void {
    const { model, scene, positions, registry, state, camera, views } = this.#source
    const current = state().focused
    const from = current?.kind === 'node' ? (model.node(current.key)?.index ?? -1) : -1
    const seen = this.#source.sight()
    const view = state().view
    const policy = this.#source
      .definition()
      .tilt?.focus?.(this.#source.tilt?.() ?? null, view, views.viewport(), positions, (index) =>
        camera.nodeHeight(index),
      )
    const project = policy?.project
    let index = from >= 0 ? nodeToward(from, direction, scene.nodes, positions, seen, project) : -1
    if (from < 0) {
      const selected = registry.members('selected').nodes
      const last = selected[selected.length - 1]
      const lastIndex = last === undefined ? -1 : (model.node(last)?.index ?? -1)
      const center = policy?.center ?? view
      const currentPoint = current ? this.point(current) : null
      const origin = currentPoint
        ? policy && current
          ? policy.origin(currentPoint, this.height(current))
          : currentPoint
        : center
      index =
        scene.nodes.alive[lastIndex] === 1 && nodeShown(scene.nodes, lastIndex, seen)
          ? lastIndex
          : nearestNode(origin, scene.nodes, positions, seen, project)
    }
    const key = index >= 0 ? scene.nodes.keys[index] : undefined
    const next = key !== undefined ? this.#source.target('node', key) : null
    if (next) this.set(next, 'user')
  }

  #focusVisible(): boolean {
    try {
      return this.#source.element.matches(':focus-visible')
    } catch {
      return true
    }
  }

  readonly onFocus = (): void => {
    if (!this.#source.definition().interaction.keyboard || !this.#focusVisible()) return
    this.#source.prepare()
    const remembered = this.remembered
    const restored =
      remembered && remembered.kind !== 'shape'
        ? this.#source.target(remembered.kind, remembered.key)
        : null
    this.remembered = null
    if (restored && this.#source.focusable(restored)) this.set(restored, 'user')
    else if (!this.#source.state().focused) this.setRing(focusOutline)
  }

  setRing(outline: string): void {
    if (this.#ring === outline) return
    this.#ring = outline
    this.#source.element.style.outline = outline
  }

  readonly onBlur = (): void => {
    this.remembered = this.#source.state().focused ?? this.remembered
    this.release()
  }

  applyKeyboard(): void {
    const element = this.#source.element
    if (this.#source.definition().interaction.keyboard) {
      element.tabIndex = 0
      element.setAttribute('role', 'application')
      return
    }
    element.removeAttribute('tabindex')
    element.setAttribute('role', 'img')
    this.setRing('none')
    this.set(null)
  }
}
