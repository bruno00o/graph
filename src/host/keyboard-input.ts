import { panBy, toScreen, viewProjection, zoomAround } from '../core/view'
import type { ResolvedDefinition } from '../resolved-definition'
import type { HostCamera } from './camera'
import type { Emitter, GraphTarget } from './events'
import type { FocusControl } from './focus-control'
import { keyDuration } from './focus-control'
import type { FoldControl } from './folding'
import type { GraphState } from './graph-instance'
import { keyAction } from './keyboard'
import type { PointerTool } from './pointer-tool'
import type { SelectionControl } from './selection-control'
import type { ViewControl } from './view-control'

const keyPan = 0.1

export interface KeyboardSource {
  readonly element: HTMLElement
  readonly views: ViewControl
  readonly focus: FocusControl
  readonly selection: SelectionControl
  readonly folds: FoldControl
  readonly camera: HostCamera
  readonly emitter: Emitter
  state(): GraphState
  definition(): ResolvedDefinition
  cancelLasso(): boolean
  prepare(): void
  shown(target: GraphTarget): boolean
  tool(): PointerTool | null
  gesture(): PointerTool | null
}

export class KeyboardInput {
  readonly #source: KeyboardSource

  constructor(source: KeyboardSource) {
    this.#source = source
  }

  #run(event: KeyboardEvent): boolean {
    const action = keyAction(event)
    if (!action) return false
    const { views, focus, selection, folds } = this.#source
    this.#source.prepare()
    const definition = this.#source.definition()
    const { interaction } = definition
    const { focused } = this.#source.state()
    const view = views.base()
    const size = views.viewport()
    switch (action.type) {
      case 'move':
        focus.move(action.direction)
        return true
      case 'pan': {
        if (!interaction.pan) return false
        const step = Math.min(size.width, size.height) * keyPan
        views.animation = null
        views.commit(panBy(view, -action.direction.x * step, -action.direction.y * step), 'user')
        return true
      }
      case 'zoom': {
        if (!interaction.zoom || !interaction.keyboardZoom) return false
        const point = focused ? focus.point(focused) : null
        const height = focused ? focus.height(focused) : 0
        const anchor = point
          ? toScreen(viewProjection(view, size), point, { x: 0, y: 0 }, height)
          : { x: size.width / 2, y: size.height / 2 }
        const zoomed = zoomAround(view, size, anchor, action.factor, definition.view, height)
        views.animateTo(zoomed, keyDuration, 'user')
        return true
      }
      case 'fit': {
        if (!interaction.pan || !interaction.zoom || !interaction.keyboardFit) return false
        const fitted = views.fitView(views.wholeFit)
        if (!fitted) return false
        views.animateTo(fitted, keyDuration, 'userFit')
        views.framedNow(views.wholeFit)
        return true
      }
      case 'activate':
        if (!focused || !this.#source.shown(focused)) return false
        if (
          action.toggle &&
          interaction.fold &&
          focused.kind === 'node' &&
          folds.isGroup(focused.key)
        ) {
          folds.toggle(focused.key)
          return true
        }
        if (interaction.select === false) return false
        selection.select(focused, action.additive)
        return true
      case 'escape': {
        if (this.#source.cancelLasso()) return true
        if (!interaction.keyboardClear) return false
        const current = selection.base()
        const count = current.nodes.length + current.edges.length + (current.shapes?.length ?? 0)
        if (interaction.select !== false && count > 0) {
          selection.clear()
          return true
        }
        if (!focused) return false
        focus.set(null)
        return true
      }
    }
  }

  readonly onKeyDown = (event: KeyboardEvent): void => {
    const source = this.#source
    if (event.target !== source.element) return
    if ((source.tool() ?? source.gesture())?.key(event)) {
      event.preventDefault()
      return
    }
    if (source.definition().interaction.keyboard && this.#run(event)) event.preventDefault()
  }

  readonly onContextMenu = (event: MouseEvent): void => {
    const source = this.#source
    if (event.target !== source.element || !source.definition().interaction.keyboard) return
    source.prepare()
    const { focus, camera, views } = source
    const { focused, view } = source.state()
    const target = focused && source.shown(focused) ? focused : null
    const place = target && focus.point(target)
    const { width, height } = views.viewport()
    const point =
      target && place
        ? camera.screenAt(place, view, focus.height(target))
        : { x: width / 2, y: height / 2 }
    const world = place ?? camera.worldAt(point)
    source.emitter.emit('contextmenu', { target, point, world, originalEvent: event })
  }
}
