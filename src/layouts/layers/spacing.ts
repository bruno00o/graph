import { closing, member, type Nesting, opening } from './nesting'
import type { Layered } from './structure'

export class Spacing {
  readonly #layered: Layered
  readonly #nest: Nesting
  readonly #separation: Float64Array
  readonly #variable: Int32Array
  readonly #from: Int32Array
  readonly #to: Int32Array
  readonly #gap: Float64Array
  readonly #right: Float64Array
  readonly #left: Float64Array
  #count = 0

  constructor(layered: Layered, nest: Nesting, separation: Float64Array) {
    const { count, slots, order } = layered
    this.#layered = layered
    this.#nest = nest
    this.#separation = separation
    const variable = new Int32Array(count)
    for (let node = 0; node < count; node++) {
      const above = nest.above[node] ?? -1
      variable[node] = above >= 0 ? (variable[above] ?? 0) : node
    }
    this.#variable = variable
    this.#right = new Float64Array(count)
    this.#left = new Float64Array(count)
    const start = new Int32Array(count + 1)
    const degree = new Int32Array(count)
    let total = 0
    const pairs = (visit: (a: number, b: number, gap: number) => void) => {
      for (let slot = 0; slot + 1 < slots.length; slot++) {
        for (let at = slots[slot] ?? 0; at + 1 < (slots[slot + 1] ?? 0); at++) {
          const node = order[at] ?? 0
          visit(variable[node] ?? 0, variable[order[at + 1] ?? 0] ?? 0, this.#separation[node] ?? 0)
        }
      }
    }
    pairs((a, b) => {
      start[a + 1] = (start[a + 1] ?? 0) + 1
      degree[b] = (degree[b] ?? 0) + 1
      total++
    })
    for (let node = 0; node < count; node++) {
      start[node + 1] = (start[node + 1] ?? 0) + (start[node] ?? 0)
    }
    const fill = start.slice(0, count)
    const target = new Int32Array(total)
    const reach = new Float64Array(total)
    pairs((a, b, gap) => {
      const at = fill[a] ?? 0
      target[at] = b
      reach[at] = gap
      fill[a] = at + 1
    })
    this.#from = new Int32Array(total)
    this.#to = new Int32Array(total)
    this.#gap = new Float64Array(total)
    const queue = new Int32Array(count)
    let tail = 0
    for (let node = 0; node < count; node++) {
      if (variable[node] === node && degree[node] === 0) queue[tail++] = node
    }
    for (let head = 0; head < tail; head++) {
      const a = queue[head] ?? 0
      for (let k = start[a] ?? 0; k < (start[a + 1] ?? 0); k++) {
        const b = target[k] ?? 0
        this.#from[this.#count] = a
        this.#to[this.#count] = b
        this.#gap[this.#count++] = reach[k] ?? 0
        degree[b] = (degree[b] ?? 0) - 1
        if (degree[b] === 0) queue[tail++] = b
      }
    }
  }

  apply(wish: Float64Array, x: Float64Array, bias = 0.5): void {
    const right = this.#right
    const left = this.#left
    const from = this.#from
    const to = this.#to
    const gap = this.#gap
    right.set(wish)
    left.set(wish)
    for (let k = 0; k < this.#count; k++) {
      const b = to[k] ?? 0
      right[b] = Math.max(right[b] ?? 0, (right[from[k] ?? 0] ?? 0) + (gap[k] ?? 0))
    }
    for (let k = this.#count - 1; k >= 0; k--) {
      const a = from[k] ?? 0
      left[a] = Math.min(left[a] ?? 0, (left[to[k] ?? 0] ?? 0) - (gap[k] ?? 0))
    }
    for (let node = 0; node < x.length; node++) {
      const v = this.#variable[node] ?? 0
      x[node] = (right[v] ?? 0) * bias + (left[v] ?? 0) * (1 - bias)
    }
  }

  wrap(x: Float64Array): void {
    const { count, real } = this.#layered
    const { side, clusters } = this.#nest
    for (let node = real; node < count; node++) {
      if (side[node] === opening) x[node] = Number.POSITIVE_INFINITY
      else if (side[node] === closing) x[node] = Number.NEGATIVE_INFINITY
    }
    let deepest = 0
    for (const depth of clusters.depth) deepest = Math.max(deepest, depth)
    const variable = this.#variable
    for (let level = 0; level <= deepest; level++) {
      const wish = x.slice()
      this.tighten(x, wish)
      for (let node = real; node < count; node++) x[node] = wish[variable[node] ?? 0] ?? 0
    }
  }

  tighten(x: Float64Array, wish: Float64Array): void {
    const { slots, order, count, real } = this.#layered
    const { side } = this.#nest
    const variable = this.#variable
    for (let node = real; node < count; node++) {
      if (side[node] === opening) wish[node] = Number.POSITIVE_INFINITY
      else if (side[node] === closing) wish[node] = Number.NEGATIVE_INFINITY
    }
    for (let slot = 0; slot + 1 < slots.length; slot++) {
      for (let at = slots[slot] ?? 0; at + 1 < (slots[slot + 1] ?? 0); at++) {
        const a = order[at] ?? 0
        const b = order[at + 1] ?? 0
        const gap = this.#separation[a] ?? 0
        if (side[a] === opening && side[b] !== closing) {
          const border = variable[a] ?? 0
          wish[border] = Math.min(wish[border] ?? 0, (x[b] ?? 0) - gap)
        }
        if (side[b] === closing && side[a] !== opening) {
          const border = variable[b] ?? 0
          wish[border] = Math.max(wish[border] ?? 0, (x[a] ?? 0) + gap)
        }
      }
    }
    for (let node = real; node < count; node++) {
      if (side[node] !== member && !Number.isFinite(wish[node] ?? 0)) wish[node] = x[node] ?? 0
    }
  }
}
