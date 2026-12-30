import { linkStride } from '../core/graph-model'
import type { PathSource } from '../core/path-registry'

export interface Working {
  readonly count: number
  readonly head: Int32Array
  readonly to: Int32Array
  readonly edgeId: Int32Array
  readonly weight: Float64Array | null
  readonly nodeIndexOf: Int32Array
}

function grownIndices(array: Int32Array, length: number): Int32Array {
  if (array.length >= length) return array
  const next = new Int32Array(Math.max(64, array.length * 2, length))
  next.set(array)
  return next
}

function grownFloats(array: Float64Array, length: number): Float64Array {
  if (array.length >= length) return array
  const next = new Float64Array(Math.max(64, array.length * 2, length))
  next.set(array)
  return next
}

export function buildWorking(
  source: PathSource,
  visible: boolean,
  nodeOk: ((index: number) => boolean) | null,
  edgeOk: ((id: number) => boolean) | null,
  weight: ((id: number) => number) | null,
  direction: -1 | 0 | 1,
  loops: boolean,
): Working {
  const { model } = source
  const adjacency = model.adjacency()
  const { endNode, nodeEnd, links } = adjacency
  const groups = visible ? source.groups() : null
  const shown = visible ? source.shown() : null
  const pos = new Int32Array(nodeEnd.length).fill(-1)
  let nodeIndexOf: Int32Array = new Int32Array(0)
  let count = 0
  for (const record of model.nodes()) {
    const at = groups ? groups.representative(record.index) : record.index
    if (at < 0 || (pos[at] ?? -1) >= 0) continue
    if (shown && !shown.node(at)) continue
    if (nodeOk && !nodeOk(at)) continue
    nodeIndexOf = grownIndices(nodeIndexOf, count + 1)
    pos[at] = count
    nodeIndexOf[count++] = at
  }
  let from: Int32Array = new Int32Array(0)
  let to: Int32Array = new Int32Array(0)
  let edgeId: Int32Array = new Int32Array(0)
  let arcWeight: Float64Array | null = null
  let size = 0
  const push = (u: number, v: number, id: number, value: number): void => {
    from = grownIndices(from, size + 1)
    to = grownIndices(to, size + 1)
    edgeId = grownIndices(edgeId, size + 1)
    if (weight) arcWeight = grownFloats(arcWeight ?? new Float64Array(0), size + 1)
    from[size] = u
    to[size] = v
    edgeId[size] = id
    if (arcWeight) arcWeight[size] = value
    size++
  }
  const edgeCount = links.length / linkStride
  for (let id = 0; id < edgeCount; id++) {
    const at = id * linkStride
    const s = links[at] ?? -1
    const t = links[at + 1] ?? -1
    if (s < 0 || t < 0) continue
    if (edgeOk && !edgeOk(id)) continue
    let value = 1
    if (weight) {
      value = weight(id)
      if (!(value >= 0)) continue
    }
    let u = endNode[s] ?? -1
    let v = endNode[t] ?? -1
    if (u < 0 || v < 0) continue
    if (groups) {
      const loop = s === t && groups.representative(u) === u
      u = groups.representative(u)
      v = groups.representative(v)
      if (u < 0 || v < 0 || (u === v && !loop)) continue
    }
    if (s === t && !loops) continue
    const a = pos[u] ?? -1
    const b = pos[v] ?? -1
    if (a < 0 || b < 0) continue
    if (direction === 1) push(a, b, id, value)
    else if (direction === -1) push(b, a, id, value)
    else {
      push(a, b, id, value)
      if (b !== a) push(b, a, id, value)
    }
  }
  const head = new Int32Array(count + 1)
  for (let i = 0; i < size; i++) {
    const at = (from[i] ?? 0) + 1
    head[at] = (head[at] ?? 0) + 1
  }
  for (let i = 1; i <= count; i++) head[i] = (head[i] ?? 0) + (head[i - 1] ?? 0)
  const targets = new Int32Array(size)
  const edges = new Int32Array(size)
  const weights = weight ? new Float64Array(size) : null
  const cursor = head.slice(0, count)
  for (let i = 0; i < size; i++) {
    const u = from[i] ?? 0
    const at = cursor[u] ?? 0
    cursor[u] = at + 1
    targets[at] = to[i] ?? 0
    edges[at] = edgeId[i] ?? -1
    if (weights) weights[at] = arcWeight?.[i] ?? 1
  }
  return {
    count,
    head,
    to: targets,
    edgeId: edges,
    weight: weights,
    nodeIndexOf: nodeIndexOf.subarray(0, count),
  }
}
