import { sideOf } from '../core/geo-arc'
import { type GlobeCamera, globeScreen, globeWorld } from '../core/globe'
import type { Positions } from '../core/positions'
import type { Scene } from '../core/scene'
import type { TiltLayout } from '../core/tilt-engine'
import { toScreen, toWorld, viewProjection } from '../core/view'
import type { Point, View } from '../types'
import type { GraphState } from './graph-instance'
import { type GraphLensState, lensContains, lensView } from './lens'

export interface CameraSource {
  readonly positions: Positions
  readonly scene: Scene
  tilt(): TiltLayout | null
  state(): GraphState
  viewport(): { width: number; height: number }
  lens(): GraphLensState | null
}

export class HostCamera {
  globe: GlobeCamera | null = null
  readonly #source: CameraSource

  constructor(source: CameraSource) {
    this.#source = source
  }

  sphere(): GlobeCamera | null {
    const globe = this.globe
    return globe && globe.mix > 0 ? globe : null
  }

  worldAt(point: Point, view: View = this.viewAt(point), height = 0): Point {
    return (
      this.worldAtOrNull(point, view, height) ??
      toWorld(viewProjection(view, this.#source.viewport()), point, { x: 0, y: 0 }, height)
    )
  }

  worldAtOrNull(point: Point, view: View = this.viewAt(point), height = 0): Point | null {
    const camera = this.sphere()
    return camera
      ? globeWorld(camera, point.x, point.y)
      : toWorld(viewProjection(view, this.#source.viewport()), point, { x: 0, y: 0 }, height)
  }

  screenAt(point: Point, view: View = this.#source.state().view, height = 0): Point {
    const camera = this.sphere()
    if (!camera) {
      return toScreen(viewProjection(view, this.#source.viewport()), point, { x: 0, y: 0 }, height)
    }
    const out = { x: 0, y: 0 }
    globeScreen(camera, point.x, point.y, out)
    return out
  }

  nodeHeight(index: number): number {
    const tilt = this.#source.tilt()
    return tilt ? tilt.engine.height(tilt, this.#source.scene.nodes, index) : 0
  }

  readonly facing = (index: number): boolean => {
    const camera = this.sphere()
    const positions = this.#source.positions
    return !camera || sideOf(camera, positions.x(index), positions.y(index)) >= 0
  }

  viewAt(point: Point): View {
    const current = this.#source.state().view
    const lens = this.#source.lens()
    return lens && lensContains(lens, point)
      ? lensView(current, this.#source.viewport(), lens)
      : current
  }

  dragView(inLens: boolean): View {
    const current = this.#source.state().view
    const lens = this.#source.lens()
    return inLens && lens ? lensView(current, this.#source.viewport(), lens) : current
  }
}
