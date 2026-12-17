import {
  type Bounds,
  centeredView,
  clampZoom,
  defaultZoomLimits,
  easeInOut,
  type PanLimits,
  type Sides,
  toWorld,
  type Viewport,
  viewProjection,
  type ZoomLimits,
} from '../core/view'
import type { Point, View } from '../types'

function clampCenter(center: number, min: number, max: number, half: number): number {
  const low = min + half
  const high = max - half
  return low <= high ? Math.min(high, Math.max(low, center)) : Math.min(low, Math.max(high, center))
}

function mixViews(from: View, to: View, t: number): View {
  const yawFrom = from.yaw ?? 0
  const yawTo = to.yaw ?? 0
  const pitchFrom = from.pitch ?? 0
  const pitchTo = to.pitch ?? 0
  const delta =
    ((((yawTo - yawFrom + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI
  return {
    ...from,
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
    zoom: Math.exp(Math.log(from.zoom) + (Math.log(to.zoom) - Math.log(from.zoom)) * t),
    yaw: yawFrom + delta * t,
    pitch: pitchFrom + (pitchTo - pitchFrom) * t,
  }
}

export function constrainTiltView(
  view: View,
  viewport: Viewport,
  limits: ZoomLimits,
  pan: PanLimits | null,
): View | null {
  if ((view.yaw ?? 0) === 0 && (view.pitch ?? 0) === 0) return null
  const zoom = clampZoom(view.zoom, limits)
  let { x, y } = view
  if (pan) {
    const projection = viewProjection({ ...view, zoom }, viewport)
    const halfX =
      (Math.abs(projection.inverseA) * viewport.width) / 2 +
      (Math.abs(projection.inverseB) * viewport.height) / 2
    const halfY =
      (Math.abs(projection.inverseC) * viewport.width) / 2 +
      (Math.abs(projection.inverseD) * viewport.height) / 2
    const marginX = pan.margin * (Math.abs(projection.inverseA) + Math.abs(projection.inverseB))
    const marginY = pan.margin * (Math.abs(projection.inverseC) + Math.abs(projection.inverseD))
    x = clampCenter(x, pan.box.minX - marginX, pan.box.maxX + marginX, halfX)
    y = clampCenter(y, pan.box.minY - marginY, pan.box.maxY + marginY, halfY)
  }
  return x === view.x && y === view.y && zoom === view.zoom ? view : { ...view, x, y, zoom }
}

export function fitTiltBounds(
  bounds: Bounds,
  viewport: Viewport,
  padding: Sides,
  limits: ZoomLimits | undefined,
  view: View,
  heights?: readonly number[],
): View {
  const width = Math.max(1, viewport.width - padding.left - padding.right)
  const height = Math.max(1, viewport.height - padding.top - padding.bottom)
  const center = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 }
  const yaw = view.yaw ?? 0
  const pitch = view.pitch ?? 0
  const cosYaw = Math.cos(yaw)
  const sinYaw = Math.sin(yaw)
  const cosPitch = Math.cos(pitch)
  const sinPitch = Math.sin(pitch)
  const levels = heights && heights.length > 0 ? heights : [0]
  let minU = Number.POSITIVE_INFINITY
  let maxU = Number.NEGATIVE_INFINITY
  let minV = Number.POSITIVE_INFINITY
  let maxV = Number.NEGATIVE_INFINITY
  let minHeight = Number.POSITIVE_INFINITY
  let maxHeight = Number.NEGATIVE_INFINITY
  for (const x of [bounds.minX, bounds.maxX]) {
    for (const y of [bounds.minY, bounds.maxY]) {
      const dx = x - center.x
      const dy = y - center.y
      const u = dx * cosYaw - dy * sinYaw
      for (const z of levels) {
        const v = (dx * sinYaw + dy * cosYaw) * cosPitch - z * sinPitch
        minU = Math.min(minU, u)
        maxU = Math.max(maxU, u)
        minV = Math.min(minV, v)
        maxV = Math.max(maxV, v)
        minHeight = Math.min(minHeight, z)
        maxHeight = Math.max(maxHeight, z)
      }
    }
  }
  const zoom = clampZoom(
    Math.min(width / Math.max(1e-9, maxU - minU), height / Math.max(1e-9, maxV - minV)),
    limits ?? defaultZoomLimits,
  )
  const candidate = { ...view, x: center.x, y: center.y, zoom }
  const projection = viewProjection(candidate, viewport)
  return centeredView(
    projection,
    center,
    {
      x: (viewport.width + padding.left - padding.right) / 2,
      y: (viewport.height + padding.top - padding.bottom) / 2,
    },
    (minHeight + maxHeight) / 2,
  )
}

export function glideTiltView(
  from: View,
  to: View,
  viewport: Viewport,
  anchor: Point,
  t: number,
): View | null {
  if (
    (from.yaw ?? 0) === 0 &&
    (from.pitch ?? 0) === 0 &&
    (to.yaw ?? 0) === 0 &&
    (to.pitch ?? 0) === 0
  ) {
    return null
  }
  const start = toWorld(viewProjection(from, viewport), anchor)
  const end = toWorld(viewProjection(to, viewport), anchor)
  const world = { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t }
  const base = { ...mixViews(from, to, t), x: world.x, y: world.y }
  return centeredView(viewProjection(base, viewport), world, anchor)
}

export function interpolateTiltView(from: View, to: View, t: number): View | null {
  const angled =
    from.yaw !== undefined ||
    from.pitch !== undefined ||
    to.yaw !== undefined ||
    to.pitch !== undefined
  if (!angled) return null
  if (t >= 1) return to
  return mixViews(from, to, easeInOut(t))
}
