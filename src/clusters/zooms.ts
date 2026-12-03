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

export class ZoomSearch {
  readonly #placed: Int32Array
  readonly #x: Float64Array
  readonly #y: Float64Array
  readonly #radius: number
  readonly #maxZoom: number | undefined
  readonly #grid = new CellGrid()
  #base = 1
  #cap = 0
  #stage = 0
  #same = false
  #low = 0
  #high = 0
  #count = 0

  constructor(
    placed: Int32Array,
    x: Float64Array,
    y: Float64Array,
    radius: number,
    bounds: ZoomBounds,
  ) {
    this.#placed = placed
    this.#x = x
    this.#y = y
    this.#radius = radius
    this.#maxZoom = bounds.maxZoom
    if (placed.length < 2) return
    const base = bounds.minZoom ?? baseZoom(placed, x, y, radius)
    let cap = defaultDepth
    if (bounds.maxZoom !== undefined) {
      cap = 0
      while (cap < deepest && base * 2 ** cap < bounds.maxZoom) cap++
    }
    this.#base = base
    this.#cap = cap
    this.#stage = cap === 0 ? 0 : 1
  }

  #apart(level: number): boolean {
    const found = closeness(
      this.#placed,
      this.#x,
      this.#y,
      this.#radius / (this.#base * 2 ** level),
      this.#grid,
    )
    if (!found.apart) this.#same = found.same
    return found.apart
  }

  step(): boolean {
    const cap = this.#cap
    const bounded = this.#maxZoom !== undefined
    if (this.#stage === 1) {
      if (!this.#apart(0)) {
        this.#count = this.#same ? (bounded ? cap : 1) : 0
        this.#stage = 0
      } else {
        this.#stage = 2
      }
    } else if (this.#stage === 2) {
      if (this.#apart(cap - 1)) {
        this.#count = cap
        this.#stage = 0
      } else {
        this.#low = 0
        this.#high = cap - 1
        this.#stage = 3
      }
    } else if (this.#stage === 3) {
      if (this.#high - this.#low > 1) {
        const middle = (this.#low + this.#high) >> 1
        if (this.#apart(middle)) this.#low = middle
        else this.#high = middle
      } else {
        let count = this.#low + 1
        if (this.#same) count = bounded ? cap : count + 1
        this.#count = count
        this.#stage = 0
      }
    }
    return this.#stage === 0
  }

  result(): Float64Array {
    const count = this.#count
    if (count === 0) return new Float64Array(0)
    const base = this.#base
    const cap = this.#cap
    const zooms = new Float64Array(count + 1)
    for (let level = 0; level < count; level++) zooms[level] = base * 2 ** level
    zooms[count] = this.#maxZoom !== undefined && count === cap ? this.#maxZoom : base * 2 ** count
    return zooms
  }
}

export function levelZooms(
  placed: Int32Array,
  x: Float64Array,
  y: Float64Array,
  radius: number,
  bounds: ZoomBounds,
): Float64Array {
  const search = new ZoomSearch(placed, x, y, radius, bounds)
  while (!search.step()) {}
  return search.result()
}
