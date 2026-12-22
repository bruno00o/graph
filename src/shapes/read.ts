import { isCoordinate } from '../core/coordinate'
import { projectLatitude, projectLongitude } from '../core/geo'
import type { InvalidShapeReason } from '../core/issues'
import { type ShapeGeometryData, shapeKinds } from '../core/shape-engine'
import { type Filled, fillShape } from './fill'
import { detailedFrom } from './simplify'
import { ringArea } from './triangulate'

const earthRadius = 6_371_008.8
const circleSteps = 128
const degrees = Math.PI / 180
const noPoints = new Float64Array(0)
const noIndices = new Uint32Array(0)

export function emptyShape(): ShapeGeometryData {
  return {
    kind: shapeKinds.polygon,
    points: noPoints,
    rings: noIndices,
    closed: true,
    triangles: noIndices,
    minX: 0,
    minY: 0,
    maxX: 0,
    maxY: 0,
    round: null,
    invalid: 'empty',
  }
}

export function filledWith(geometry: ShapeGeometryData, filled: Filled): ShapeGeometryData {
  return {
    ...geometry,
    triangles: filled.triangles,
    invalid: filled.bad ? 'self-intersecting' : geometry.invalid,
    pending: false,
    levels: filled.levels,
  }
}

const sameTolerance = 1e-9
const flatTolerance = 1e-12

function sameIndices(a: Uint32Array | undefined, b: Uint32Array | undefined): boolean {
  if (a === b) return true
  if (!a || !b || a.length !== b.length) return false
  for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return false
  return true
}

function movedPoints(points: Float64Array, dx: number, dy: number): Float64Array {
  const out = new Float64Array(points.length)
  for (let k = 0; k < points.length; k += 2) {
    out[k] = (points[k] ?? 0) + dx
    out[k + 1] = (points[k + 1] ?? 0) + dy
  }
  return out
}

export function translatedFrom(
  previous: ShapeGeometryData,
  next: ShapeGeometryData,
): ShapeGeometryData | null {
  const before = previous.points
  const after = next.points
  if (!next.pending || previous.pending || previous.round || next.round) return null
  if (previous.kind !== next.kind || previous.closed !== next.closed) return null
  if (before.length !== after.length || before.length === 0) return null
  if (!sameIndices(previous.rings, next.rings) || !sameIndices(previous.polygons, next.polygons)) {
    return null
  }
  const dx = (after[0] ?? 0) - (before[0] ?? 0)
  const dy = (after[1] ?? 0) - (before[1] ?? 0)
  const reach = Math.max(
    Math.abs(previous.minX),
    Math.abs(previous.maxX),
    Math.abs(previous.minY),
    Math.abs(previous.maxY),
    Math.abs(next.minX),
    Math.abs(next.maxX),
    Math.abs(next.minY),
    Math.abs(next.maxY),
  )
  const tolerance = reach * sameTolerance
  for (let k = 2; k < after.length; k += 2) {
    if (Math.abs((after[k] ?? 0) - (before[k] ?? 0) - dx) > tolerance) return null
    if (Math.abs((after[k + 1] ?? 0) - (before[k + 1] ?? 0) - dy) > tolerance) return null
  }
  const levels = previous.levels
  const moved: ShapeGeometryData = {
    ...next,
    triangles: previous.triangles,
    invalid: previous.invalid,
    pending: false,
  }
  if (!levels) return moved
  return {
    ...moved,
    levels: levels.map((level) => ({ ...level, points: movedPoints(level.points, dx, dy) })),
  }
}

interface Field {
  readonly x?: unknown
  readonly y?: unknown
  readonly longitude?: unknown
  readonly latitude?: unknown
}

class Builder {
  xs: number[] = []
  rings: number[] = []
  polygons: number[] = []
  invalid: InvalidShapeReason | null = null
  geo = false
  #ringStart = 0
  #longitude = Number.NaN
  #anchor = Number.NaN

  get count(): number {
    return this.xs.length / 2
  }

  begin(): void {
    this.#ringStart = this.count
    this.#longitude = Number.NaN
  }

  push(x: number, y: number): void {
    if (!isCoordinate(x)) return
    const xs = this.xs
    const n = xs.length
    if (n / 2 > this.#ringStart && xs[n - 2] === x && xs[n - 1] === y) return
    xs.push(x, y)
  }

  pushPlace(longitude: number, latitude: number): void {
    const known = Number.isNaN(this.#longitude) ? this.#anchor : this.#longitude
    const lon = Number.isNaN(known)
      ? longitude
      : longitude - 360 * Math.round((longitude - known) / 360)
    if (Number.isNaN(this.#anchor)) this.#anchor = lon
    this.#longitude = lon
    this.geo = true
    this.push(projectLongitude(lon), projectLatitude(latitude))
  }

  pushPoint(point: unknown): void {
    if (typeof point !== 'object' || point === null) return
    let x: unknown
    let y: unknown
    if (Array.isArray(point)) {
      x = point[0]
      y = point[1]
    } else {
      const field = point as Field
      if (field.longitude !== undefined || field.latitude !== undefined) {
        if (isCoordinate(field.longitude) && isCoordinate(field.latitude)) {
          this.pushPlace(field.longitude, field.latitude)
        }
        return
      }
      x = field.x
      y = field.y
    }
    if (isCoordinate(x) && isCoordinate(y)) this.push(x, y)
  }

  pushPosition(position: unknown): void {
    if (!Array.isArray(position)) return
    const longitude: unknown = position[0]
    const latitude: unknown = position[1]
    if (isCoordinate(longitude) && isCoordinate(latitude)) this.pushPlace(longitude, latitude)
  }

  end(minimum: number, closed: boolean): boolean {
    const start = this.#ringStart
    const xs = this.xs
    if (closed) {
      while (
        this.count - start > 1 &&
        xs[xs.length - 2] === xs[start * 2] &&
        xs[xs.length - 1] === xs[start * 2 + 1]
      ) {
        xs.length -= 2
      }
    }
    if (this.count - start < minimum) {
      xs.length = start * 2
      return false
    }
    this.rings.push(this.count)
    return true
  }
}

function iterable(value: unknown): value is Iterable<unknown> {
  return typeof value === 'object' && value !== null && Symbol.iterator in value
}

function reverseRing(points: number[], from: number, to: number): void {
  for (let a = from, b = to - 1; a < b; a++, b--) {
    const ax = points[a * 2] ?? 0
    const ay = points[a * 2 + 1] ?? 0
    points[a * 2] = points[b * 2] ?? 0
    points[a * 2 + 1] = points[b * 2 + 1] ?? 0
    points[b * 2] = ax
    points[b * 2 + 1] = ay
  }
}

function finishPolygon(builder: Builder, firstRing: number): void {
  const rings = builder.rings
  if (rings.length <= firstRing) return
  const xs = builder.xs
  const first = firstRing === 0 ? 0 : (rings[firstRing - 1] ?? 0)
  const last = rings[rings.length - 1] ?? first
  let start = first
  let outer = 0
  for (let ring = firstRing; ring < rings.length; ring++) {
    const end = rings[ring] ?? start
    const area = ringArea(xs, start, end)
    if (area > 0 !== (ring === firstRing) && area !== 0) reverseRing(xs, start, end)
    if (ring === firstRing) outer = area
    start = end
  }
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (let k = first * 2; k < last * 2; k += 2) {
    minX = Math.min(minX, xs[k] ?? 0)
    minY = Math.min(minY, xs[k + 1] ?? 0)
    maxX = Math.max(maxX, xs[k] ?? 0)
    maxY = Math.max(maxY, xs[k + 1] ?? 0)
  }
  const box = (maxX - minX) * (maxY - minY)
  const outerEnd = rings[firstRing] ?? first
  const extent = maxX - minX + maxY - minY
  if (!(box > 0) || (outer === 0 && flatRing(xs, first, outerEnd, extent))) {
    xs.length = first * 2
    rings.length = firstRing
    return
  }
  builder.polygons.push(firstRing)
}

function flatRing(points: readonly number[], from: number, to: number, extent: number): boolean {
  const ox = points[from * 2] ?? 0
  const oy = points[from * 2 + 1] ?? 0
  const tolerance = extent * extent * flatTolerance
  for (let i = from + 1; i + 1 < to; i++) {
    const ax = (points[i * 2] ?? 0) - ox
    const ay = (points[i * 2 + 1] ?? 0) - oy
    const bx = (points[i * 2 + 2] ?? 0) - ox
    const by = (points[i * 2 + 3] ?? 0) - oy
    if (Math.abs(ax * by - ay * bx) > tolerance) return false
  }
  return true
}

function readRings(builder: Builder, rings: unknown, positions: boolean): void {
  if (!iterable(rings)) return
  const firstRing = builder.rings.length
  let outer = true
  for (const ring of rings) {
    if (!iterable(ring)) {
      if (outer) return
      continue
    }
    builder.begin()
    for (const point of ring) {
      if (positions) builder.pushPosition(point)
      else builder.pushPoint(point)
    }
    const kept = builder.end(3, true)
    if (outer && !kept) return
    outer = false
  }
  finishPolygon(builder, firstRing)
}

function readLine(builder: Builder, points: unknown, positions: boolean, closed: boolean): void {
  if (!iterable(points)) return
  builder.begin()
  for (const point of points) {
    if (positions) builder.pushPosition(point)
    else builder.pushPoint(point)
  }
  builder.end(2, closed)
}

function place(point: unknown): { longitude: number; latitude: number } | null {
  if (typeof point !== 'object' || point === null || Array.isArray(point)) return null
  const field = point as Field
  if (field.longitude === undefined && field.latitude === undefined) return null
  return isCoordinate(field.longitude) && isCoordinate(field.latitude)
    ? { longitude: field.longitude, latitude: field.latitude }
    : null
}

function worldPoint(point: unknown): readonly [number, number] | null {
  if (typeof point !== 'object' || point === null) return null
  const x: unknown = Array.isArray(point) ? point[0] : (point as Field).x
  const y: unknown = Array.isArray(point) ? point[1] : (point as Field).y
  return isCoordinate(x) && isCoordinate(y) ? [x, y] : null
}

function geodesicRing(builder: Builder, longitude: number, latitude: number, meters: number): void {
  const phi = latitude * degrees
  const lambda = longitude * degrees
  const delta = meters / earthRadius
  const sinPhi = Math.sin(phi)
  const cosPhi = Math.cos(phi)
  const sinDelta = Math.sin(delta)
  const cosDelta = Math.cos(delta)
  builder.begin()
  for (let step = 0; step < circleSteps; step++) {
    const bearing = (step / circleSteps) * 2 * Math.PI
    const sinLat = sinPhi * cosDelta + cosPhi * sinDelta * Math.cos(bearing)
    const lat = Math.asin(Math.max(-1, Math.min(1, sinLat)))
    const lon =
      lambda + Math.atan2(Math.sin(bearing) * sinDelta * cosPhi, cosDelta - sinPhi * Math.sin(lat))
    builder.pushPlace(lon / degrees, lat / degrees)
  }
  builder.end(3, true)
}

function readCircle(value: {
  readonly center?: unknown
  readonly radius?: unknown
  readonly inner?: unknown
}): ShapeGeometryData {
  const radius = value.radius
  const inner = isCoordinate(value.inner) && value.inner > 0 ? value.inner : 0
  if (!isCoordinate(radius) || radius <= 0 || inner >= radius) return emptyShape()
  const geo = place(value.center)
  if (geo) {
    const builder = new Builder()
    geodesicRing(builder, geo.longitude, geo.latitude, radius)
    if (inner > 0) geodesicRing(builder, geo.longitude, geo.latitude, inner)
    finishPolygon(builder, 0)
    return polygonOf(builder)
  }
  const center = worldPoint(value.center)
  if (!center) return emptyShape()
  const [x, y] = center
  return roundOf(shapeKinds.circle, x - radius, y - radius, x + radius, y + radius, [
    x,
    y,
    radius,
    inner,
  ])
}

function readRectangle(value: {
  readonly x?: unknown
  readonly y?: unknown
  readonly width?: unknown
  readonly height?: unknown
  readonly cornerRadius?: unknown
}): ShapeGeometryData {
  const { x, y, width, height } = value
  if (!isCoordinate(x) || !isCoordinate(y) || !isCoordinate(width) || !isCoordinate(height))
    return emptyShape()
  if (width <= 0 || height <= 0) return emptyShape()
  const corner = isCoordinate(value.cornerRadius)
    ? Math.max(0, Math.min(value.cornerRadius, width / 2, height / 2))
    : 0
  return roundOf(shapeKinds.rectangle, x, y, x + width, y + height, [
    x + width / 2,
    y + height / 2,
    width / 2,
    height / 2,
    corner,
  ])
}

function roundOf(
  kind: typeof shapeKinds.circle | typeof shapeKinds.rectangle,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  round: readonly number[],
): ShapeGeometryData {
  if (![minX, minY, maxX, maxY].every(isCoordinate)) return emptyShape()
  return {
    kind,
    points: new Float64Array(0),
    rings: new Uint32Array(0),
    closed: true,
    triangles: new Uint32Array(0),
    minX,
    minY,
    maxX,
    maxY,
    round: Float64Array.from(round),
    invalid: null,
  }
}

function finish(builder: Builder, kind: 0 | 1, closed: boolean): ShapeGeometryData {
  if (builder.rings.length === 0) {
    const empty = emptyShape()
    return builder.invalid ? { ...empty, invalid: builder.invalid } : empty
  }
  const points = new Float64Array(builder.xs)
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (let k = 0; k < points.length; k += 2) {
    const x = points[k] ?? 0
    const y = points[k + 1] ?? 0
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  return {
    kind,
    points,
    rings: new Uint32Array(builder.rings),
    closed,
    triangles: noIndices,
    minX,
    minY,
    maxX,
    maxY,
    round: null,
    invalid: builder.invalid,
    geo: builder.geo,
    polygons: Uint32Array.from(builder.polygons),
    pending: kind === shapeKinds.polygon || points.length / 2 >= detailedFrom,
  }
}

function polygonOf(builder: Builder): ShapeGeometryData {
  return finish(builder, shapeKinds.polygon, true)
}

interface GeometryFields {
  readonly type?: unknown
  readonly coordinates?: unknown
  readonly rings?: unknown
  readonly points?: unknown
  readonly closed?: unknown
  readonly center?: unknown
  readonly radius?: unknown
  readonly inner?: unknown
  readonly x?: unknown
  readonly y?: unknown
  readonly width?: unknown
  readonly height?: unknown
  readonly cornerRadius?: unknown
}

export function readOutline(value: unknown): ShapeGeometryData | null {
  if (value === null) return null
  if (typeof value !== 'object') return emptyShape()
  const fields = value as GeometryFields
  const builder = new Builder()
  if (typeof fields.type === 'string' && fields.coordinates !== undefined) {
    const coordinates = fields.coordinates
    switch (fields.type) {
      case 'Polygon':
        readRings(builder, coordinates, true)
        return polygonOf(builder)
      case 'MultiPolygon':
        if (iterable(coordinates)) {
          for (const polygon of coordinates) readRings(builder, polygon, true)
        }
        return polygonOf(builder)
      case 'LineString':
        readLine(builder, coordinates, true, false)
        return finish(builder, shapeKinds.line, false)
      case 'MultiLineString':
        if (iterable(coordinates)) {
          for (const line of coordinates) readLine(builder, line, true, false)
        }
        return finish(builder, shapeKinds.line, false)
      default:
        return emptyShape()
    }
  }
  if (fields.rings !== undefined) {
    readRings(builder, fields.rings, false)
    return polygonOf(builder)
  }
  if (fields.points !== undefined) {
    const closed = fields.closed === true
    readLine(builder, fields.points, false, closed)
    const kept = builder.rings.length > 0
    const loop = closed && kept && (builder.rings[0] ?? 0) >= 3
    return finish(builder, shapeKinds.line, loop)
  }
  if (fields.center !== undefined && fields.radius !== undefined) return readCircle(fields)
  if (fields.width !== undefined && fields.height !== undefined) return readRectangle(fields)
  return emptyShape()
}

export function readShape(value: unknown): ShapeGeometryData | null {
  const read = readOutline(value)
  if (!read?.pending) return read
  return filledWith(
    read,
    fillShape({
      points: read.points,
      rings: read.rings,
      polygons: read.polygons ?? noIndices,
      polygon: read.kind === shapeKinds.polygon,
      closed: read.closed,
    }),
  )
}
