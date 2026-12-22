import { triangleShape } from '../core/columns'
import { wrapShift } from '../core/edge-waypoints'
import { attach, exit, type Outline } from '../core/route-shape'

const arcSteps = 8
const tiny = 1e-9
const mitreLimit = 4
const windowShare = 0.45
const windowSteps = 6
const landShare = 0.999

function widened(radius: number, reach: number, cosine: number, square: boolean): number {
  if (reach <= 0) return radius
  const bend = square ? 1 : (1 - cosine) / 2 / Math.sqrt(Math.max((1 + cosine) / 2, tiny))
  return Math.max(radius, reach / Math.max(bend, tiny))
}

function grown(array: Float64Array, length: number): Float64Array {
  if (length <= array.length) return array
  const next = new Float64Array(Math.max(length, array.length * 2))
  next.set(array)
  return next
}

function grownInt(array: Int32Array, length: number): Int32Array {
  if (length <= array.length) return array
  const next = new Int32Array(Math.max(length, array.length * 2))
  next.set(array)
  return next
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t)
}

export class FollowChain {
  xs: Float64Array = new Float64Array(64)
  ys: Float64Array = new Float64Array(64)
  count = 0
  pushed = 0
  wrapping = false
  radii: Float64Array = new Float64Array(64)
  lane: Float64Array = new Float64Array(64)
  laneCount = 0
  #px: Float64Array = new Float64Array(64)
  #py: Float64Array = new Float64Array(64)
  #sections: Int32Array = new Int32Array(64)
  #points = 0
  #merged = 0
  #kept = 0
  #keptX = 0
  #keptY = 0
  #arcFrom: Int32Array = new Int32Array(64)
  #arcTo: Int32Array = new Int32Array(64)
  #onArc: Int32Array = new Int32Array(64)
  #along: Float64Array = new Float64Array(64)
  #lengths: Float64Array = new Float64Array(64)
  #ml: Float64Array = new Float64Array(64)
  #mx: Float64Array = new Float64Array(64)
  #my: Float64Array = new Float64Array(64)
  #ms: Float64Array = new Float64Array(64)
  #centers: Float64Array = new Float64Array(16)
  #arcs: Float64Array = new Float64Array(16)
  #before: Float64Array = new Float64Array(16)
  #after: Float64Array = new Float64Array(16)
  #window: Float64Array = new Float64Array(32)
  #samples: Float64Array = new Float64Array(64)
  readonly #pool: [number, number][] = []
  readonly #list: [number, number][] = []

  begin(): void {
    this.#points = 0
    this.pushed = 0
  }

  get points(): number {
    return this.#points
  }

  get lastX(): number {
    return this.#px[this.#points - 1] ?? 0
  }

  get lastY(): number {
    return this.#py[this.#points - 1] ?? 0
  }

  sectionAt(segment: number): number {
    return this.#sections[segment] ?? 0
  }

  push(input: number, y: number, section = 0): void {
    this.pushed++
    const n = this.#points
    const x = this.wrapping && n > 0 ? input - wrapShift(this.#px[n - 1] ?? 0, input) : input
    if (n > 0 && Math.abs((this.#px[n - 1] ?? 0) - x) < tiny) {
      if (Math.abs((this.#py[n - 1] ?? 0) - y) < tiny) return
    }
    if (n >= this.#px.length) {
      this.#px = grown(this.#px, n + 1)
      this.#py = grown(this.#py, n + 1)
      this.radii = grown(this.radii, n + 1)
    }
    if (n >= this.#sections.length) this.#sections = grownInt(this.#sections, n + 1)
    if (n > 0) this.#sections[n - 1] = section
    this.#sections[n] = section
    this.#px[n] = x
    this.#py[n] = y
    this.#points = n + 1
  }

  shape(radius: number, start: Outline, end: Outline, varied = false): void {
    this.count = 0
    const n = this.#points
    if (n < 2) return
    const px = this.#px
    const py = this.#py
    attach(px, py, start, 0, 1)
    attach(px, py, end, n - 1, n - 2)
    this.#reserve(2 + (n - 2) * (arcSteps + 1))
    if (n > this.#arcFrom.length) {
      this.#arcFrom = grownInt(this.#arcFrom, n)
      this.#arcTo = grownInt(this.#arcTo, n)
    }
    this.#arcFrom[0] = -1
    this.#arcTo[0] = -1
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
      if (radius <= 0 || la < tiny || lb < tiny) {
        this.#out(x, y)
        this.#arcFrom[k] = this.count - 1
        this.#arcTo[k] = this.count - 1
        continue
      }
      const uax = ax / la
      const uay = ay / la
      const ubx = bx / lb
      const uby = by / lb
      const square = Math.abs(uax * ubx + uay * uby) < 1e-6
      const wanted = varied
        ? widened(radius, this.radii[k] ?? 0, uax * ubx + uay * uby, square)
        : radius
      const reach = Math.min(wanted, before, after)
      if (reach < tiny) {
        this.#out(x, y)
        this.#arcFrom[k] = this.count - 1
        this.#arcTo[k] = this.count - 1
        continue
      }
      const sx = x + uax * reach
      const sy = y + uay * reach
      const ex = x + ubx * reach
      const ey = y + uby * reach
      const cx = x + (uax + ubx) * reach
      const cy = y + (uay + uby) * reach
      this.#out(sx, sy)
      const from = this.count - 1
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
      const to = this.count - 1
      this.#arcFrom[k] = from
      this.#arcTo[k] = to
      for (let q = from; q < to; q++) this.#onArc[q] = 1
    }
    const lastX = px[m] ?? 0
    const lastY = py[m] ?? 0
    if (this.count === 1) this.#out(((px[0] ?? 0) + lastX) / 2, ((py[0] ?? 0) + lastY) / 2)
    this.#out(lastX, lastY)
    this.#arcFrom[m] = -1
    this.#arcTo[m] = -1
  }

  offset(d: Float64Array): void {
    const n = this.#points
    const count = this.count
    this.laneCount = 0
    if (count < 2) return
    const sections = this.#sections
    let varied = false
    for (let k = 1; k < n - 1 && !varied; k++) {
      const before = sections[k - 1] ?? 0
      const after = sections[k] ?? 0
      if (before !== after && (d[before] ?? 0) !== (d[after] ?? 0)) varied = true
    }
    if (!varied) {
      this.#offsetMerged(this.xs, this.ys, this.#along, null, count, d, 0)
      return
    }
    if (count > this.#along.length) {
      this.#along = grown(this.#along, count)
      this.#lengths = grown(this.#lengths, count)
    }
    const along = this.#along
    const lengths = this.#lengths
    along[0] = 0
    for (let k = 1; k < count; k++) {
      const length = Math.hypot(
        (this.xs[k] ?? 0) - (this.xs[k - 1] ?? 0),
        (this.ys[k] ?? 0) - (this.ys[k - 1] ?? 0),
      )
      lengths[k - 1] = length
      along[k] = (along[k - 1] ?? 0) + length
    }
    const total = along[count - 1] ?? 0
    let junctions = 0
    for (let k = 1; k < n - 1; k++) {
      if ((sections[k - 1] ?? 0) === (sections[k] ?? 0)) continue
      if (junctions + 1 > this.#centers.length) {
        this.#centers = grown(this.#centers, junctions + 1)
        this.#arcs = grown(this.#arcs, junctions + 1)
        this.#before = grown(this.#before, junctions + 1)
        this.#after = grown(this.#after, junctions + 1)
      }
      const from = this.#arcFrom[k] ?? 0
      const to = this.#arcTo[k] ?? 0
      this.#centers[junctions] = ((along[from] ?? 0) + (along[to] ?? 0)) / 2
      this.#arcs[junctions] = (along[to] ?? 0) - (along[from] ?? 0)
      this.#before[junctions] = d[sections[k - 1] ?? 0] ?? 0
      this.#after[junctions] = d[sections[k] ?? 0] ?? 0
      junctions++
    }
    this.#window = grown(this.#window, junctions * 2)
    const window = this.#window
    let samples = 0
    for (let j = 0; j < junctions; j++) {
      const center = this.#centers[j] ?? 0
      const da = this.#before[j] ?? 0
      const db = this.#after[j] ?? 0
      if (da === db) {
        window[j * 2] = center
        window[j * 2 + 1] = center
        continue
      }
      const previous = j > 0 ? (this.#centers[j - 1] ?? 0) : 0
      const next = j < junctions - 1 ? (this.#centers[j + 1] ?? 0) : total
      const half = Math.max(this.#arcs[j] ?? 0, 2 * Math.abs(db - da)) / 2
      const left = Math.min(half, windowShare * (center - previous))
      const right = Math.min(half, windowShare * (next - center))
      const w0 = center - left
      const w1 = center + right
      window[j * 2] = w0
      window[j * 2 + 1] = w1
      this.#samples = grown(this.#samples, samples + windowSteps + 1)
      for (let i = 0; i <= windowSteps; i++) {
        this.#samples[samples++] = w0 + ((w1 - w0) * i) / windowSteps
      }
    }
    this.#merge(count, along, samples)
    this.#offsetMerged(this.#mx, this.#my, this.#ms, this.#ml, this.#merged, d, junctions)
  }

  land(start: Outline, end: Outline): void {
    const count = this.laneCount
    if (count < 2) return
    if (start.shape === triangleShape) this.#land(start, 0, 1)
    if (end.shape === triangleShape) this.#land(end, count - 1, count - 2)
  }

  #land(outline: Outline, at: number, toward: number): void {
    const lane = this.lane
    const x = lane[at * 2] ?? 0
    const y = lane[at * 2 + 1] ?? 0
    const dx = (lane[toward * 2] ?? 0) - x
    const dy = (lane[toward * 2 + 1] ?? 0) - y
    const length = Math.hypot(dx, dy)
    if (length < tiny) return
    const reach = exit(outline, x, y, dx / length, dy / length, length) || outline.trim
    const share = Math.min(reach / length, landShare)
    lane[at * 2] = x + dx * share
    lane[at * 2 + 1] = y + dy * share
  }

  laneInner(shift = 0): readonly [number, number][] {
    const list = this.#list
    const pool = this.#pool
    list.length = 0
    for (let k = 0; k < this.laneCount; k++) {
      let point = pool[k]
      if (!point) {
        point = [0, 0]
        pool.push(point)
      }
      point[0] = (this.lane[k * 2] ?? 0) - shift
      point[1] = this.lane[k * 2 + 1] ?? 0
      list.push(point)
    }
    return list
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

  #merge(count: number, along: Float64Array, samples: number): void {
    const room = count + samples
    this.#mx = grown(this.#mx, room)
    this.#my = grown(this.#my, room)
    this.#ms = grown(this.#ms, room)
    this.#ml = grown(this.#ml, room)
    const mx = this.#mx
    const my = this.#my
    const ms = this.#ms
    const ml = this.#ml
    const lengths = this.#lengths
    const xs = this.xs
    const ys = this.ys
    let w = 0
    let next = 0
    mx[0] = xs[0] ?? 0
    my[0] = ys[0] ?? 0
    ms[0] = 0
    w = 1
    for (let k = 1; k < count; k++) {
      const s0 = along[k - 1] ?? 0
      const s1 = along[k] ?? 0
      while (next < samples && (this.#samples[next] ?? 0) <= s0 + tiny) next++
      let split = false
      if (this.#onArc[k - 1] !== 1 && s1 - s0 > tiny) {
        while (next < samples && (this.#samples[next] ?? 0) < s1 - tiny) {
          const s = this.#samples[next++] ?? 0
          const t = (s - s0) / (s1 - s0)
          mx[w] = (xs[k - 1] ?? 0) + ((xs[k] ?? 0) - (xs[k - 1] ?? 0)) * t
          my[w] = (ys[k - 1] ?? 0) + ((ys[k] ?? 0) - (ys[k - 1] ?? 0)) * t
          ms[w] = s
          ml[w - 1] = Number.NaN
          split = true
          w++
        }
      }
      mx[w] = xs[k] ?? 0
      my[w] = ys[k] ?? 0
      ms[w] = s1
      ml[w - 1] = split ? Number.NaN : (lengths[k - 1] ?? Number.NaN)
      w++
    }
    this.#merged = w
  }

  #offsetMerged(
    xs: Float64Array,
    ys: Float64Array,
    along: Float64Array,
    lengths: Float64Array | null,
    count: number,
    d: Float64Array,
    junctions: number,
  ): void {
    this.lane = grown(this.lane, count * 4)
    const window = this.#window
    this.#kept = 0
    let junction = 0
    const before = this.#before
    const after = this.#after
    const centers = this.#centers
    const closing = junctions > 0 ? (after[junctions - 1] ?? 0) : (d[this.#sections[0] ?? 0] ?? 0)
    let previousX = 0
    let previousY = 0
    let previousLength = 0
    for (let k = 0; k < count; k++) {
      const s = along[k] ?? 0
      while (junction < junctions && s > (window[junction * 2 + 1] ?? 0)) junction++
      let offset: number
      if (junction >= junctions) {
        offset = closing
      } else {
        const w0 = window[junction * 2] ?? 0
        const w1 = window[junction * 2 + 1] ?? 0
        const da = before[junction] ?? 0
        const db = after[junction] ?? 0
        if (s < w0 || w1 <= w0) {
          offset = s < (centers[junction] ?? 0) ? da : db
        } else {
          offset = da + (db - da) * smooth((s - w0) / (w1 - w0))
        }
      }
      const x = xs[k] ?? 0
      const y = ys[k] ?? 0
      const last = k === count - 1
      let bx: number
      let by: number
      let lb: number
      if (last) {
        bx = previousX
        by = previousY
        lb = previousLength
      } else {
        bx = (xs[k + 1] ?? 0) - x
        by = (ys[k + 1] ?? 0) - y
        const known = lengths ? (lengths[k] as number) : Number.NaN
        lb = Number.isNaN(known) ? Math.hypot(bx, by) : known
      }
      let ax = k > 0 ? previousX : bx
      let ay = k > 0 ? previousY : by
      const la = k > 0 ? previousLength : lb
      previousX = bx
      previousY = by
      previousLength = lb
      if (la < 1e-9 || lb < 1e-9) {
        this.#keep(x, y, la < 1e-9 ? bx : ax, la < 1e-9 ? by : ay, last)
        continue
      }
      ax /= la
      ay /= la
      bx /= lb
      by /= lb
      const tx = ax + bx
      const ty = ay + by
      const n1x = -ay
      const n1y = ax
      const n2x = -by
      const n2y = bx
      let nx = n1x + n2x
      let ny = n1y + n2y
      const ln = Math.hypot(nx, ny)
      if (ln < 1e-9) {
        this.#keep(x + n1x * offset, y + n1y * offset, ax, ay, last)
        continue
      }
      nx /= ln
      ny /= ln
      const dot = nx * n1x + ny * n1y
      const ratio = dot > 1e-9 ? 1 / dot : mitreLimit + 1
      if (ratio > mitreLimit) {
        this.#keep(x + n1x * offset, y + n1y * offset, tx, ty, false)
        this.#keep(x + n2x * offset, y + n2y * offset, tx, ty, last)
      } else {
        this.#keep(x + nx * offset * ratio, y + ny * offset * ratio, tx, ty, last)
      }
    }
    this.laneCount = this.#kept
  }

  #keep(x: number, y: number, tx: number, ty: number, last: boolean): void {
    const out = this.lane
    let w = this.#kept
    if (w > 0 && (x - this.#keptX) * tx + (y - this.#keptY) * ty <= 0) {
      if (!last) return
      while (w > 1) {
        const bx = out[(w - 1) * 2] ?? 0
        const by = out[(w - 1) * 2 + 1] ?? 0
        if ((x - bx) * tx + (y - by) * ty > 0) break
        w--
      }
    }
    out[w * 2] = x
    out[w * 2 + 1] = y
    this.#kept = w + 1
    this.#keptX = x
    this.#keptY = y
  }

  #reserve(length: number): void {
    this.xs = grown(this.xs, length)
    this.ys = grown(this.ys, length)
    this.#onArc = grownInt(this.#onArc, length)
  }

  #out(x: number, y: number): void {
    const n = this.count
    if (n > 0 && Math.abs((this.xs[n - 1] ?? 0) - x) < tiny) {
      if (Math.abs((this.ys[n - 1] ?? 0) - y) < tiny) return
    }
    this.xs[n] = x
    this.ys[n] = y
    this.#onArc[n] = 0
    this.count = n + 1
  }
}
