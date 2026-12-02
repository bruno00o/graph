import { type Adjacency, components } from './adjacency'
import { type Clusters, nestingGraph } from './nesting'
import { simplex } from './simplex'

const maxIterations = 20

export function layerNodes(
  count: number,
  successors: Adjacency,
  topological: Int32Array,
  component: Int32Array,
  pinned: Uint8Array,
  lasted: Uint8Array = new Uint8Array(0),
  lengths: Int32Array | null = null,
  weights: Float64Array | null = null,
): Int32Array {
  const layer = simplex(
    count,
    successors,
    topological,
    maxIterations * count + 100,
    lengths,
    weights,
  )
  const top = new Int32Array(count).fill(Number.MAX_SAFE_INTEGER)
  for (let node = 0; node < count; node++) {
    const c = component[node] ?? 0
    top[c] = Math.min(top[c] ?? 0, layer[node] ?? 0)
  }
  const high = new Int32Array(count).fill(Number.MIN_SAFE_INTEGER)
  for (let node = 0; node < count; node++) {
    const c = component[node] ?? 0
    const value = pinned[node] === 1 ? 0 : (layer[node] ?? 0) - (top[c] ?? 0)
    layer[node] = value
    high[c] = Math.max(high[c] ?? 0, value)
  }
  for (let node = 0; node < count; node++) {
    if (lasted[node] === 1) layer[node] = high[component[node] ?? 0] ?? 0
  }
  return layer
}

export function nestedLayers(
  real: number,
  successors: Adjacency,
  topological: Int32Array,
  pinned: Uint8Array,
  clusters: Clusters,
  lasted: Uint8Array = new Uint8Array(0),
  lengths: Int32Array | null = null,
  weights: Float64Array | null = null,
): { layer: Int32Array; component: Int32Array } {
  const nested = nestingGraph(real, successors, topological, clusters, lengths, weights)
  const { count } = nested
  const ranked = simplex(
    count,
    nested.successors,
    nested.topological,
    maxIterations * count + 100,
    nested.lengths,
    nested.weights,
  )
  const part = components(count, nested.successors)
  const top = new Int32Array(count).fill(0x7fffffff)
  for (let node = 0; node < real; node++) {
    const c = part[node] ?? 0
    top[c] = Math.min(top[c] ?? 0, ranked[node] ?? 0)
  }
  const layer = new Int32Array(real)
  const high = new Int32Array(count).fill(Number.MIN_SAFE_INTEGER)
  for (let node = 0; node < real; node++) {
    const c = part[node] ?? 0
    const value = pinned[node] === 1 ? 0 : (ranked[node] ?? 0) - (top[c] ?? 0)
    layer[node] = value
    high[c] = Math.max(high[c] ?? 0, value)
  }
  for (let node = 0; node < real; node++) {
    if (lasted[node] === 1) layer[node] = high[part[node] ?? 0] ?? 0
  }
  return { layer, component: part.slice(0, real) }
}
