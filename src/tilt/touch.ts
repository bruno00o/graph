import type {
  PinchControl,
  PinchFlags,
  TiltGestureCenter,
  TiltGestureContext,
} from '../core/tilt-engine'
import { clampZoom } from '../core/view'
import type { Point, View } from '../types'
import { fallbackCenter, flatDuration, flatPitch, screen, target, verticalRange } from './gesture'
import type { ResolvedTiltOptions } from './options'

const translateLatch = 12
const rotateLatch = (4 * Math.PI) / 180

interface PinchShape {
  readonly center: Point
  readonly distance: number
  readonly angle: number
}

interface SessionState {
  readonly startView: View
  readonly maxPitch: number
  readonly center: TiltGestureCenter
  readonly anchor: Point
  readonly zoom: boolean
  readonly pan: boolean
  readonly base: PinchShape
  pitchLatched: boolean
  rotateLatched: boolean
}

function shapeOf(points: ReadonlyMap<number, Point>): PinchShape | null {
  const [a, b] = [...points.values()]
  if (!a || !b) return null
  return {
    center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.hypot(a.x - b.x, a.y - b.y),
    angle: Math.atan2(b.y - a.y, b.x - a.x),
  }
}

function wrap(angle: number): number {
  let next = angle
  while (next > Math.PI) next -= Math.PI * 2
  while (next < -Math.PI) next += Math.PI * 2
  return next
}

export function createTiltPinch(
  context: TiltGestureContext,
  options: ResolvedTiltOptions,
  startView: View,
  flags: PinchFlags,
  points: ReadonlyMap<number, Point>,
): PinchControl | null {
  const base = shapeOf(points)
  if (!base) return null
  if (!context.layout(true, startView)) return null
  const maxPitch = options.maxPitch
  const center = context.center(startView) ?? fallbackCenter(startView)
  const anchor = screen(startView, context.viewport(), center, maxPitch)
  const state: SessionState = {
    startView,
    maxPitch,
    center,
    anchor,
    zoom: flags.zoom,
    pan: flags.pan,
    base,
    pitchLatched: false,
    rotateLatched: false,
  }
  return {
    move(points) {
      const shape = shapeOf(points)
      if (!shape) return
      const fromPitch = Math.min(state.maxPitch, Math.max(0, state.startView.pitch ?? 0))
      let zoom = state.startView.zoom
      if (state.zoom && base.distance > 0 && shape.distance > 0) {
        zoom = clampZoom(state.startView.zoom * (shape.distance / base.distance), context.limits())
      }
      const drop = shape.center.y - base.center.y
      if (!state.pitchLatched && Math.abs(drop) >= translateLatch) state.pitchLatched = true
      const pitch = state.pitchLatched
        ? Math.min(state.maxPitch, Math.max(0, fromPitch - (drop * state.maxPitch) / verticalRange))
        : fromPitch
      const turn = wrap(shape.angle - base.angle)
      if (!state.rotateLatched && Math.abs(turn) >= rotateLatch) state.rotateLatched = true
      const yaw = state.rotateLatched
        ? (state.startView.yaw ?? 0) + turn
        : (state.startView.yaw ?? 0)
      const anchorPoint = state.pan
        ? { x: state.anchor.x + (shape.center.x - base.center.x), y: state.anchor.y }
        : state.anchor
      const stepped: View = { ...state.startView, zoom }
      context.commit(
        target(context, stepped, state.center, anchorPoint, yaw, pitch, state.maxPitch),
      )
    },
    end(cancelled) {
      if (cancelled) {
        context.commit(state.startView)
        return
      }
      const view = context.view()
      if ((view.pitch ?? 0) >= flatPitch) return
      const center = context.center(view) ?? state.center
      const anchor = screen(view, context.viewport(), center, state.maxPitch)
      context.animate(target(context, view, center, anchor, 0, 0, state.maxPitch), flatDuration)
    },
  }
}
