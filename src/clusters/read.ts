import type { GraphInternals } from '../host/internals'
import type { Key } from '../types'

export interface Reading {
  readonly keys: Key[]
  readonly index: Int32Array
  readonly x: Float64Array
  readonly y: Float64Array
  readonly edgeKeys: Key[]
  readonly source: Int32Array
  readonly target: Int32Array
}

export type Steps<T> = Generator<undefined, T, unknown>

const chunk = 8192

function* sameNumbers(
  left: Float64Array | Int32Array,
  right: Float64Array | Int32Array,
): Steps<boolean> {
  if (left.length !== right.length) return false
  for (let at = 0; at < left.length; at++) {
    const a = left[at] ?? 0
    const b = right[at] ?? 0
    if (a !== b && !(Number.isNaN(a) && Number.isNaN(b))) return false
    if ((at & (chunk - 1)) === chunk - 1) yield
  }
  return true
}

export function* sameKeys(left: readonly Key[], right: readonly Key[]): Steps<boolean> {
  if (left.length !== right.length) return false
  for (let at = 0; at < left.length; at++) {
    if (left[at] !== right[at]) return false
    if ((at & (chunk - 1)) === chunk - 1) yield
  }
  return true
}

export function* sameReading(left: Reading, right: Reading): Steps<boolean> {
  return (
    (yield* sameKeys(left.keys, right.keys)) &&
    (yield* sameNumbers(left.index, right.index)) &&
    (yield* sameNumbers(left.x, right.x)) &&
    (yield* sameNumbers(left.y, right.y)) &&
    (yield* sameKeys(left.edgeKeys, right.edgeKeys)) &&
    (yield* sameNumbers(left.source, right.source)) &&
    (yield* sameNumbers(left.target, right.target))
  )
}

export function* readScene(
  internals: GraphInternals,
  nodeSlot: number,
  edgeSlot: number,
): Steps<Reading> {
  const capacity = internals.scene.nodes.capacity
  const leafOf = new Int32Array(capacity).fill(-1)
  const index = new Int32Array(capacity)
  const x = new Float64Array(capacity)
  const y = new Float64Array(capacity)
  const keys: Key[] = []
  for (let begin = 0; begin < capacity; begin += chunk) {
    const { nodes } = internals.scene
    const positions = internals.positions
    const end = Math.min(capacity, begin + chunk, nodes.capacity)
    for (let at = begin; at < end; at++) {
      if (nodes.alive[at] !== 1 || nodes.slot[at] !== nodeSlot || nodes.container[at] === 1) {
        continue
      }
      const key = nodes.keys[at]
      if (key === undefined) continue
      const leaf = keys.length
      leafOf[at] = leaf
      keys.push(key)
      index[leaf] = at
      const placed = positions.placed[at] === 1
      x[leaf] = placed ? internals.baseX(at) : Number.NaN
      y[leaf] = placed ? internals.baseY(at) : Number.NaN
    }
    yield
  }
  const edgeKeys: Key[] = []
  let source = new Int32Array(0)
  let target = new Int32Array(0)
  if (edgeSlot >= 0) {
    const edgeCapacity = internals.scene.edges.capacity
    source = new Int32Array(edgeCapacity)
    target = new Int32Array(edgeCapacity)
    for (let begin = 0; begin < edgeCapacity; begin += chunk) {
      const { edges } = internals.scene
      const end = Math.min(edgeCapacity, begin + chunk, edges.capacity)
      for (let at = begin; at < end; at++) {
        if (edges.alive[at] !== 1 || edges.slot[at] !== edgeSlot) continue
        const key = edges.keys[at]
        const from = leafOf[edges.source[at] ?? 0] ?? -1
        const to = leafOf[edges.target[at] ?? 0] ?? -1
        if (key === undefined || from < 0 || to < 0) continue
        const edge = edgeKeys.length
        edgeKeys.push(key)
        source[edge] = from
        target[edge] = to
      }
      yield
    }
  }
  const count = keys.length
  return {
    keys,
    index: index.slice(0, count),
    x: x.slice(0, count),
    y: y.slice(0, count),
    edgeKeys,
    source: source.slice(0, edgeKeys.length),
    target: target.slice(0, edgeKeys.length),
  }
}
