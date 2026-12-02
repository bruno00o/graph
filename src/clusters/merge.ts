import { CellGrid } from './grid'

export interface Points {
  count: number
  x: Float64Array
  y: Float64Array
  weight: Float64Array
}

function grownFloats(array: Float64Array, length: number): Float64Array {
  return array.length >= length ? array : new Float64Array(Math.max(length, array.length * 2))
}

function grownInts(array: Int32Array, length: number): Int32Array {
  return array.length >= length ? array : new Int32Array(Math.max(length, array.length * 2))
}

export function emptyPoints(): Points {
  return {
    count: 0,
    x: new Float64Array(0),
    y: new Float64Array(0),
    weight: new Float64Array(0),
  }
}

export function reservePoints(points: Points, length: number): void {
  points.x = grownFloats(points.x, length)
  points.y = grownFloats(points.y, length)
  points.weight = grownFloats(points.weight, length)
}

function copyPoints(from: Points, to: Points): void {
  const count = from.count
  reservePoints(to, count)
  to.x.set(from.x.subarray(0, count))
  to.y.set(from.y.subarray(0, count))
  to.weight.set(from.weight.subarray(0, count))
  to.count = count
}

export class Merger {
  readonly #grid = new CellGrid()
  #order: Int32Array = new Int32Array(0)
  #buckets: Int32Array = new Int32Array(0)
  #size: Int32Array = new Int32Array(0)
  #pass: Int32Array = new Int32Array(0)
  #from: Points = emptyPoints()
  #to: Points = emptyPoints()

  #seeds(points: Points): Int32Array {
    const { count, weight } = points
    this.#order = grownInts(this.#order, count)
    const order = this.#order
    let heaviest = 0
    let lightest = Number.POSITIVE_INFINITY
    for (let index = 0; index < count; index++) {
      const value = weight[index] ?? 0
      if (value > heaviest) heaviest = value
      if (value < lightest) lightest = value
    }
    if (heaviest === lightest) {
      for (let index = 0; index < count; index++) order[index] = index
      return order
    }
    const span = heaviest - lightest + 2
    this.#buckets = grownInts(this.#buckets, span)
    const buckets = this.#buckets
    buckets.fill(0, 0, span)
    for (let index = 0; index < count; index++) {
      const bucket = heaviest - (weight[index] ?? 0) + 1
      buckets[bucket] = (buckets[bucket] ?? 0) + 1
    }
    for (let bucket = 1; bucket < span; bucket++) {
      buckets[bucket] = (buckets[bucket] ?? 0) + (buckets[bucket - 1] ?? 0)
    }
    for (let index = 0; index < count; index++) {
      const bucket = heaviest - (weight[index] ?? 0)
      const at = buckets[bucket] ?? 0
      order[at] = index
      buckets[bucket] = at + 1
    }
    return order
  }

  #fill(points: Points, reach: number): void {
    const { count, x, y } = points
    const grid = this.#grid
    grid.reset(count)
    for (let index = 0; index < count; index++) {
      grid.add(Math.floor((x[index] ?? 0) / reach), Math.floor((y[index] ?? 0) / reach), index)
    }
  }

  #once(points: Points, reach: number, of: Int32Array, out: Points): number {
    const { count, x, y, weight } = points
    const grid = this.#grid
    this.#fill(points, reach)
    of.fill(-1, 0, count)
    const order = this.#seeds(points)
    reservePoints(out, count)
    this.#size = grownInts(this.#size, count)
    const size = this.#size
    const { head, next } = grid
    const limit = reach * reach
    let made = 0
    for (let at = 0; at < count; at++) {
      const seed = order[at] ?? 0
      if ((of[seed] ?? 0) >= 0) continue
      const id = made++
      const sx = x[seed] ?? 0
      const sy = y[seed] ?? 0
      of[seed] = id
      let members = 1
      let total = weight[seed] ?? 0
      let sumX = sx * total
      let sumY = sy * total
      const lowX = Math.floor((sx - reach) / reach)
      const highX = Math.floor((sx + reach) / reach)
      const lowY = Math.floor((sy - reach) / reach)
      const highY = Math.floor((sy + reach) / reach)
      for (let cy = lowY; cy <= highY; cy++) {
        for (let cx = lowX; cx <= highX; cx++) {
          const slot = grid.find(cx, cy)
          if (slot < 0) continue
          let previous = -1
          let point = head[slot] ?? -1
          while (point >= 0) {
            const following = next[point] ?? -1
            let taken = (of[point] ?? 0) >= 0
            if (!taken) {
              const px = x[point] ?? 0
              const py = y[point] ?? 0
              const ox = px - sx
              const oy = py - sy
              if (ox * ox + oy * oy <= limit) {
                of[point] = id
                const mass = weight[point] ?? 0
                members++
                total += mass
                sumX += px * mass
                sumY += py * mass
                taken = true
              }
            }
            if (taken) {
              if (previous < 0) head[slot] = following
              else next[previous] = following
            } else {
              previous = point
            }
            point = following
          }
        }
      }
      size[id] = members
      out.weight[id] = total
      out.x[id] = sumX / total
      out.y[id] = sumY / total
    }
    out.count = made
    return made
  }

  #close(points: Points, reach: number): boolean {
    const { count, x, y } = points
    const size = this.#size
    const grid = this.#grid
    this.#fill(points, reach)
    const { head, next } = grid
    const limit = reach * reach
    for (let index = 0; index < count; index++) {
      if ((size[index] ?? 0) < 2) continue
      const sx = x[index] ?? 0
      const sy = y[index] ?? 0
      const lowX = Math.floor((sx - reach) / reach)
      const highX = Math.floor((sx + reach) / reach)
      const lowY = Math.floor((sy - reach) / reach)
      const highY = Math.floor((sy + reach) / reach)
      for (let cy = lowY; cy <= highY; cy++) {
        for (let cx = lowX; cx <= highX; cx++) {
          const slot = grid.find(cx, cy)
          if (slot < 0) continue
          let point = head[slot] ?? -1
          while (point >= 0) {
            if (point !== index) {
              const ox = (x[point] ?? 0) - sx
              const oy = (y[point] ?? 0) - sy
              if (ox * ox + oy * oy <= limit) return true
            }
            point = next[point] ?? -1
          }
        }
      }
    }
    return false
  }

  merge(points: Points, reach: number, of: Int32Array, out: Points): number {
    let made = this.#once(points, reach, of, out)
    if (made === points.count || !this.#close(out, reach)) return made
    const from = this.#from
    const to = this.#to
    copyPoints(out, from)
    while (true) {
      const before = from.count
      this.#pass = grownInts(this.#pass, before)
      made = this.#once(from, reach, this.#pass, to)
      for (let index = 0; index < points.count; index++) {
        of[index] = this.#pass[of[index] ?? 0] ?? 0
      }
      copyPoints(to, from)
      if (made === before || !this.#close(from, reach)) break
    }
    copyPoints(from, out)
    return made
  }
}
