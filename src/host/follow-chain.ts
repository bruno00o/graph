import { wrapShift } from '../core/edge-waypoints'
import { attach, type Outline } from '../core/route-shape'

const arcSteps = 8
const tiny = 1e-9

function grown(array: Float64Array, length: number): Float64Array {
  if (length <= array.length) return array
  const next = new Float64Array(Math.max(length, array.length * 2))
  next.set(array)
  return next
}

export class FollowChain {
  xs: Float64Array = new Float64Array(64)
  ys: Float64Array = new Float64Array(64)
  count = 0
  pushed = 0
  wrapping = false
  #px: Float64Array = new Float64Array(64)
  #py: Float64Array = new Float64Array(64)
  #points = 0
  readonly #pool: [number, number][] = []
  readonly #list: [number, number][] = []

  begin(): void {
    this.#points = 0
    this.pushed = 0
  }

  get lastX(): number {
    return this.#px[this.#points - 1] ?? 0
  }

  get lastY(): number {
    return this.#py[this.#points - 1] ?? 0
  }

  push(input: number, y: number): void {
    this.pushed++
    const n = this.#points
    const x = this.wrapping && n > 0 ? input - wrapShift(this.#px[n - 1] ?? 0, input) : input
    if (n > 0 && Math.abs((this.#px[n - 1] ?? 0) - x) < tiny) {
      if (Math.abs((this.#py[n - 1] ?? 0) - y) < tiny) return
    }
    if (n >= this.#px.length) {
      this.#px = grown(this.#px, n + 1)
      this.#py = grown(this.#py, n + 1)
    }
    this.#px[n] = x
    this.#py[n] = y
    this.#points = n + 1
  }

  shape(radius: number, start: Outline, end: Outline): void {
    this.count = 0
    const n = this.#points
    if (n < 2) return
    const px = this.#px
    const py = this.#py
    attach(px, py, start, 0, 1)
    attach(px, py, end, n - 1, n - 2)
    this.#reserve(2 + (n - 2) * (arcSteps + 1))
    this.#out(px[0] ?? 0, py[0] ?? 0)
    const m = n - 1
    for (let k = 1; k < m; k++) {
      const x = px[k] ?? 0
      const y = py[k] ?? 0
      const ax = (px[k - 1] ?? 0) - x
      const ay = (py[k - 1] ?? 0) - y
      const bx = (px[k + 1] ?? 0) - x
      const by = (py[k + 1] ?? 0) - y
      const la = Math.hypot(ax, ay)
      const lb = Math.hypot(bx, by)
      const before = k === 1 ? Math.max(0, la - start.trim) : la / 2
      const after = k === m - 1 ? Math.max(0, lb - end.trim) : lb / 2
      const reach = Math.min(radius, before, after)
      if (radius <= 0 || reach < tiny || la < tiny || lb < tiny) {
        this.#out(x, y)
        continue
      }
      const uax = ax / la
      const uay = ay / la
      const ubx = bx / lb
      const uby = by / lb
      const sx = x + uax * reach
      const sy = y + uay * reach
      const ex = x + ubx * reach
      const ey = y + uby * reach
      const square = Math.abs(uax * ubx + uay * uby) < 1e-6
      const cx = x + (uax + ubx) * reach
      const cy = y + (uay + uby) * reach
      this.#out(sx, sy)
      for (let step = 1; step < arcSteps; step++) {
        const t = step / arcSteps
        if (square) {
          const angle = (t * Math.PI) / 2
          const c = Math.cos(angle)
          const s = Math.sin(angle)
          this.#out(cx + (sx - cx) * c + (ex - cx) * s, cy + (sy - cy) * c + (ey - cy) * s)
        } else {
          const u = 1 - t
          this.#out(
            u * u * sx + 2 * u * t * x + t * t * ex,
            u * u * sy + 2 * u * t * y + t * t * ey,
          )
        }
      }
      this.#out(ex, ey)
    }
    const lastX = px[m] ?? 0
    const lastY = py[m] ?? 0
    if (this.count === 1) this.#out(((px[0] ?? 0) + lastX) / 2, ((py[0] ?? 0) + lastY) / 2)
    this.#out(lastX, lastY)
  }

  inner(shift = 0): readonly [number, number][] {
    const list = this.#list
    const pool = this.#pool
    list.length = 0
    for (let k = 1; k < this.count - 1; k++) {
      let point = pool[k - 1]
      if (!point) {
        point = [0, 0]
        pool.push(point)
      }
      point[0] = (this.xs[k] ?? 0) - shift
      point[1] = this.ys[k] ?? 0
      list.push(point)
    }
    return list
  }

  #reserve(length: number): void {
    this.xs = grown(this.xs, length)
    this.ys = grown(this.ys, length)
  }

  #out(x: number, y: number): void {
    const n = this.count
    if (n > 0 && Math.abs((this.xs[n - 1] ?? 0) - x) < tiny) {
      if (Math.abs((this.ys[n - 1] ?? 0) - y) < tiny) return
    }
    this.xs[n] = x
    this.ys[n] = y
    this.count = n + 1
  }
}
