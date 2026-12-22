import { isCoordinate } from '../core/coordinate'
import type { Point, View } from '../types'
import type { FitOptions, ViewOptions } from './graph-instance'

function finite(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value)
}

export function finitePoint(point: Point | null | undefined): boolean {
  return finite(point?.x) && finite(point?.y)
}

export function placeable(point: Point | null | undefined): boolean {
  return isCoordinate(point?.x) && isCoordinate(point?.y)
}

export function checkView(view: View, tilt = false): void {
  if (!finitePoint(view) || !finite(view.zoom)) {
    throw new RangeError('graph: a view needs a finite x, y and zoom')
  }
  const yaw = view.yaw ?? 0
  const pitch = view.pitch ?? 0
  if (!finite(yaw) || !finite(pitch)) {
    throw new RangeError('graph: a view needs finite yaw and pitch angles')
  }
  if (pitch < 0 || pitch >= Math.PI / 2) {
    throw new RangeError('graph: a view pitch must be at least 0 and below PI/2')
  }
  if (!tilt && (yaw !== 0 || pitch !== 0)) {
    throw new RangeError('graph: a nonzero yaw or pitch requires a stackedLayers() engine')
  }
}

export function checkFactor(factor: number): void {
  if (!finite(factor) || factor <= 0) {
    throw new RangeError('graph: a zoom factor must be a positive finite number')
  }
}

export function checkDuration(options: ViewOptions | undefined): void {
  const duration = options?.duration
  if (duration !== undefined && !finite(duration)) {
    throw new RangeError('graph: a duration must be a finite number')
  }
}

export function checkFit(options: FitOptions): void {
  checkDuration(options)
  const { maxZoom, padding } = options
  if (maxZoom !== undefined && !finite(maxZoom)) {
    throw new RangeError('graph: fit maxZoom must be a finite number')
  }
  const sides =
    typeof padding === 'object' && padding !== null
      ? [padding.top, padding.right, padding.bottom, padding.left]
      : [padding]
  if (sides.some((side) => side !== undefined && !finite(side))) {
    throw new RangeError('graph: fit padding must be finite numbers')
  }
}
