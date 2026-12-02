import { closeness } from './close'
import { CellGrid } from './grid'

const defaultDepth = 24
const deepest = 60

export interface ZoomBounds {
  readonly minZoom: number | undefined
  readonly maxZoom: number | undefined
}

function baseZoom(placed: Int32Array, x: Float64Array, y: Float64Array, radius: number): number {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (let at = 0; at < placed.length; at++) {
    const node = placed[at] ?? 0
    const px = x[node] ?? 0
    const py = y[node] ?? 0
    if (px < minX) minX = px
    if (px > maxX) maxX = px
    if (py < minY) minY = py
    if (py > maxY) maxY = py
  }
  const extent = Math.max(maxX - minX, maxY - minY)
  if (!(extent > 0) || !Number.isFinite(extent)) return 1
  return 2 ** Math.floor(Math.log2(radius / extent))
}

export function levelZooms(
  placed: Int32Array,
  x: Float64Array,
  y: Float64Array,
  radius: number,
  bounds: ZoomBounds,
): Float64Array {
  if (placed.length < 2) return new Float64Array(0)
  const base = bounds.minZoom ?? baseZoom(placed, x, y, radius)
  let cap = defaultDepth
  if (bounds.maxZoom !== undefined) {
    cap = 0
    while (cap < deepest && base * 2 ** cap < bounds.maxZoom) cap++
  }
  if (cap === 0) return new Float64Array(0)
  const grid = new CellGrid()
  let same = false
  const apart = (level: number): boolean => {
    const found = closeness(placed, x, y, radius / (base * 2 ** level), grid)
    if (!found.apart) same = found.same
    return found.apart
  }
  let count: number
  if (!apart(0)) {
    count = same ? (bounds.maxZoom !== undefined ? cap : 1) : 0
  } else if (apart(cap - 1)) {
    count = cap
  } else {
    let low = 0
    let high = cap - 1
    while (high - low > 1) {
      const middle = (low + high) >> 1
      if (apart(middle)) low = middle
      else high = middle
    }
    count = low + 1
    if (same) count = bounds.maxZoom !== undefined ? cap : count + 1
  }
  if (count === 0) return new Float64Array(0)
  const zooms = new Float64Array(count + 1)
  for (let level = 0; level < count; level++) zooms[level] = base * 2 ** level
  zooms[count] = bounds.maxZoom !== undefined && count === cap ? bounds.maxZoom : base * 2 ** count
  return zooms
}
