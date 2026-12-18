import type { Bounds, FitPadding, Point, View } from '../types'

export type { Bounds }

export interface Viewport {
  readonly width: number
  readonly height: number
}

export interface ViewProjection {
  readonly view: View
  readonly width: number
  readonly height: number
  readonly a: number
  readonly b: number
  readonly c: number
  readonly d: number
  readonly e: number
  readonly inverseA: number
  readonly inverseB: number
  readonly inverseC: number
  readonly inverseD: number
  readonly flat: boolean
  readonly screen: (point: Point, out: { x: number; y: number }, height?: number) => Point
  readonly world: (point: Point, out: { x: number; y: number }, height?: number) => Point
}

interface AffineCoefficients {
  readonly a: number
  readonly b: number
  readonly c: number
  readonly d: number
  readonly e: number
}

export interface FlatOffset {
  readonly zoom: number
  readonly offsetX: number
  readonly offsetY: number
}

export interface ZoomLimits {
  readonly minZoom: number
  readonly maxZoom: number
}

export interface PanLimits {
  readonly box: Bounds
  readonly margin: number
}

export const defaultZoomLimits: ZoomLimits = { minZoom: 1e-3, maxZoom: 64 }

export function tiltActive(view: View): boolean {
  return (view.yaw ?? 0) !== 0 || (view.pitch ?? 0) !== 0
}

const lineHeight = 16
const wheelLimit = 120
const wheelRate = 0.0025
const pinchLimit = 30
const pinchRate = 0.01

export function clampZoom(zoom: number, limits: ZoomLimits = defaultZoomLimits): number {
  return Math.min(limits.maxZoom, Math.max(limits.minZoom, zoom))
}

function clampCenter(center: number, min: number, max: number, half: number): number {
  const low = min + half
  const high = max - half
  return low <= high ? Math.min(high, Math.max(low, center)) : Math.min(low, Math.max(high, center))
}

export function constrainView(
  view: View,
  viewport: Viewport,
  limits: ZoomLimits,
  pan: PanLimits | null,
): View {
  const zoom = clampZoom(view.zoom, limits)
  let { x, y } = view
  if (pan) {
    const margin = pan.margin / zoom
    x = clampCenter(x, pan.box.minX - margin, pan.box.maxX + margin, viewport.width / 2 / zoom)
    y = clampCenter(y, pan.box.minY - margin, pan.box.maxY + margin, viewport.height / 2 / zoom)
  }
  return x === view.x && y === view.y && zoom === view.zoom ? view : { ...view, x, y, zoom }
}

interface ProjectionCacheEntry {
  readonly width: number
  readonly height: number
  readonly x: number
  readonly y: number
  readonly zoom: number
  readonly yaw: number
  readonly pitch: number
  readonly projection: ViewProjection
}

const projectionCache = new WeakMap<View, ProjectionCacheEntry>()

function tiltCoefficients(view: View): AffineCoefficients | undefined {
  const yaw = view.yaw ?? 0
  const pitch = view.pitch ?? 0
  if (yaw === 0 && pitch === 0) return undefined
  const zoom = view.zoom
  const cosYaw = Math.cos(yaw)
  const sinYaw = Math.sin(yaw)
  const cosPitch = Math.cos(pitch)
  return {
    a: zoom * cosYaw,
    b: -zoom * sinYaw,
    c: zoom * sinYaw * cosPitch,
    d: zoom * cosYaw * cosPitch,
    e: -zoom * Math.sin(pitch),
  }
}

function createProjection(
  view: View,
  viewport: Viewport,
  coefficients?: AffineCoefficients,
): ViewProjection {
  const zoom = view.zoom
  const inverse = 1 / zoom
  const centerX = view.x
  const centerY = view.y
  const width = viewport.width
  const viewportHeight = viewport.height
  const a = coefficients?.a ?? zoom
  const b = coefficients?.b ?? 0
  const c = coefficients?.c ?? 0
  const d = coefficients?.d ?? zoom
  const e = coefficients?.e ?? 0
  const flat =
    coefficients === undefined || (a === zoom && b === 0 && c === 0 && d === zoom && e === 0)
  const determinant = a * d - b * c
  if (
    !flat &&
    (![a, b, c, d, e].every(Number.isFinite) || !Number.isFinite(determinant) || determinant === 0)
  ) {
    throw new RangeError('graph: a projection needs finite coefficients and a nonzero determinant')
  }
  const inverseA = flat ? inverse : d / determinant
  const inverseB = flat ? 0 : -b / determinant
  const inverseC = flat ? 0 : -c / determinant
  const inverseD = flat ? inverse : a / determinant
  let screen: ViewProjection['screen']
  let world: ViewProjection['world']
  if (flat) {
    screen = (point: Point, out: { x: number; y: number }): Point => {
      out.x = (point.x - centerX) * zoom + width / 2
      out.y = (point.y - centerY) * zoom + viewportHeight / 2
      return out
    }
    world = (point: Point, out: { x: number; y: number }): Point => {
      out.x = (point.x - width / 2) / zoom + centerX
      out.y = (point.y - viewportHeight / 2) / zoom + centerY
      return out
    }
  } else {
    screen = (point: Point, out: { x: number; y: number }, height = 0): Point => {
      const dx = point.x - centerX
      const dy = point.y - centerY
      out.x = dx * a + dy * b + width / 2
      out.y = dx * c + dy * d + height * e + viewportHeight / 2
      return out
    }
    world = (point: Point, out: { x: number; y: number }, height = 0): Point => {
      const u = point.x - width / 2
      const v = point.y - viewportHeight / 2 - height * e
      out.x = centerX + u * inverseA + v * inverseB
      out.y = centerY + u * inverseC + v * inverseD
      return out
    }
  }
  return {
    view,
    width,
    height: viewportHeight,
    a,
    b,
    c,
    d,
    e,
    inverseA,
    inverseB,
    inverseC,
    inverseD,
    flat,
    screen,
    world,
  }
}

export function viewProjection(
  view: View,
  viewport: Viewport,
  coefficients?: AffineCoefficients,
): ViewProjection {
  if (coefficients !== undefined) return createProjection(view, viewport, coefficients)
  const width = viewport.width
  const height = viewport.height
  const yaw = view.yaw ?? 0
  const pitch = view.pitch ?? 0
  const cached = projectionCache.get(view)
  if (
    cached?.width === width &&
    cached.height === height &&
    cached.x === view.x &&
    cached.y === view.y &&
    cached.zoom === view.zoom &&
    cached.yaw === yaw &&
    cached.pitch === pitch
  ) {
    return cached.projection
  }
  const projection = createProjection(view, viewport, tiltCoefficients(view))
  projectionCache.set(view, {
    width,
    height,
    x: view.x,
    y: view.y,
    zoom: view.zoom,
    yaw,
    pitch,
    projection,
  })
  return projection
}

export function toScreen(
  projection: ViewProjection,
  point: Point,
  out: { x: number; y: number } = { x: 0, y: 0 },
  height = 0,
): Point {
  return projection.screen(point, out, height)
}

export function toWorld(
  projection: ViewProjection,
  point: Point,
  out: { x: number; y: number } = { x: 0, y: 0 },
  height = 0,
): Point {
  return projection.world(point, out, height)
}

export function centeredView(
  projection: ViewProjection,
  world: Point,
  screen: Point,
  height = 0,
): View {
  const { view, width } = projection
  const viewportHeight = projection.height
  const zoom = view.zoom
  if (projection.flat) {
    return {
      ...view,
      x: world.x - (screen.x - width / 2) / zoom,
      y: world.y - (screen.y - viewportHeight / 2) / zoom,
      zoom,
    }
  }
  const at = toWorld(projection, screen, { x: 0, y: 0 }, height)
  return {
    ...view,
    x: world.x - (at.x - view.x),
    y: world.y - (at.y - view.y),
    zoom,
  }
}

export function flatOffset(view: View, viewport: Viewport): FlatOffset {
  return {
    zoom: view.zoom,
    offsetX: viewport.width / 2 - view.x * view.zoom,
    offsetY: viewport.height / 2 - view.y * view.zoom,
  }
}

export function flatOffsetX(offset: FlatOffset, x: number): number {
  return x * offset.zoom + offset.offsetX
}

export function flatOffsetY(offset: FlatOffset, y: number): number {
  return y * offset.zoom + offset.offsetY
}

export function panBy(view: View, dx: number, dy: number): View {
  const coefficients = tiltCoefficients(view)
  if (coefficients === undefined) {
    return { ...view, x: view.x - dx / view.zoom, y: view.y - dy / view.zoom, zoom: view.zoom }
  }
  const { a, b, c, d } = coefficients
  const determinant = a * d - b * c
  if (!Number.isFinite(determinant) || determinant === 0) {
    throw new RangeError('graph: a projection needs finite coefficients and a nonzero determinant')
  }
  const x = (dx * d - dy * b) / determinant
  const y = (dy * a - dx * c) / determinant
  return { ...view, x: view.x - x, y: view.y - y }
}

export function zoomAt(
  view: View,
  viewport: Viewport,
  anchor: Point,
  zoom: number,
  height = 0,
): View {
  const before = toWorld(viewProjection(view, viewport), anchor, { x: 0, y: 0 }, height)
  const after = toWorld(viewProjection({ ...view, zoom }, viewport), anchor, { x: 0, y: 0 }, height)
  return { ...view, x: view.x + before.x - after.x, y: view.y + before.y - after.y, zoom }
}

export function zoomAround(
  view: View,
  viewport: Viewport,
  anchor: Point,
  factor: number,
  limits: ZoomLimits = defaultZoomLimits,
  height = 0,
): View {
  return zoomAt(view, viewport, anchor, clampZoom(view.zoom * factor, limits), height)
}

export interface Sides {
  readonly top: number
  readonly right: number
  readonly bottom: number
  readonly left: number
}

export function resolvePadding(padding: number | FitPadding | undefined, fallback: Sides): Sides {
  if (padding === undefined) return fallback
  if (typeof padding === 'number') {
    return Number.isFinite(padding)
      ? { top: padding, right: padding, bottom: padding, left: padding }
      : fallback
  }
  const side = (value: number | undefined, other: number) =>
    value !== undefined && Number.isFinite(value) ? value : other
  return {
    top: side(padding.top, fallback.top),
    right: side(padding.right, fallback.right),
    bottom: side(padding.bottom, fallback.bottom),
    left: side(padding.left, fallback.left),
  }
}

export function fitBounds(
  bounds: Bounds,
  viewport: Viewport,
  padding: Sides,
  limits: ZoomLimits = defaultZoomLimits,
): View {
  const width = Math.max(1, viewport.width - padding.left - padding.right)
  const height = Math.max(1, viewport.height - padding.top - padding.bottom)
  const spanX = Math.max(1e-9, bounds.maxX - bounds.minX)
  const spanY = Math.max(1e-9, bounds.maxY - bounds.minY)
  const zoom = clampZoom(Math.min(width / spanX, height / spanY), limits)
  return {
    x: (bounds.minX + bounds.maxX) / 2 - (padding.left - padding.right) / 2 / zoom,
    y: (bounds.minY + bounds.maxY) / 2 - (padding.top - padding.bottom) / 2 / zoom,
    zoom,
  }
}

export function wheelPixels(delta: number, deltaMode: number, length: number): number {
  return delta * (deltaMode === 1 ? lineHeight : deltaMode === 2 ? length : 1)
}

export function wheelFactor(
  deltaY: number,
  deltaMode: number,
  viewportHeight: number,
  speed: number,
  pinch = false,
): number {
  const pixels = wheelPixels(deltaY, deltaMode, viewportHeight)
  const limit = pinch ? pinchLimit : wheelLimit
  const delta = Math.max(-limit, Math.min(limit, pixels))
  return Math.exp(-delta * (pinch ? pinchRate : wheelRate) * speed)
}

export function edgePush(position: number, length: number, zone: number): number {
  const size = Math.min(zone, length / 4)
  if (!(size > 0)) return 0
  if (position < size) return -Math.min(1, (size - position) / size)
  if (position > length - size) return Math.min(1, (position - length + size) / size)
  return 0
}

export function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
}

export function easeOut(t: number): number {
  return 1 - (1 - t) ** 3
}

export function glideView(
  from: View,
  to: View,
  viewport: Viewport,
  anchor: Point,
  t: number,
): View {
  const zoom = Math.exp(Math.log(from.zoom) + (Math.log(to.zoom) - Math.log(from.zoom)) * t)
  const start = toWorld(viewProjection(from, viewport), anchor)
  const end = toWorld(viewProjection(to, viewport), anchor)
  return {
    ...from,
    x: start.x + (end.x - start.x) * t - (anchor.x - viewport.width / 2) / zoom,
    y: start.y + (end.y - start.y) * t - (anchor.y - viewport.height / 2) / zoom,
    zoom,
  }
}

export function interpolateView(from: View, to: View, t: number): View {
  const angled =
    from.yaw !== undefined ||
    from.pitch !== undefined ||
    to.yaw !== undefined ||
    to.pitch !== undefined
  const yaw = from.yaw ?? 0
  const pitch = from.pitch ?? 0
  return {
    ...from,
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
    zoom: Math.exp(Math.log(from.zoom) + (Math.log(to.zoom) - Math.log(from.zoom)) * t),
    ...(angled
      ? {
          yaw: yaw + ((to.yaw ?? 0) - yaw) * t,
          pitch: pitch + ((to.pitch ?? 0) - pitch) * t,
        }
      : {}),
  }
}
