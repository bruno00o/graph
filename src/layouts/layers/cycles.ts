import { adjacency, degree } from './adjacency'

export function acyclicRanks(
  count: number,
  from: Int32Array,
  to: Int32Array,
  roots: Int32Array,
  lasts: Int32Array = new Int32Array(0),
  weights: Float64Array | null = null,
): Int32Array {
  const edgeCount = from.length
  const ids = Int32Array.from({ length: edgeCount }, (_, at) => at)
  const out = adjacency(count, from, ids)
  const into = adjacency(count, to, ids)
  const outDegree = new Int32Array(count)
  const inDegree = new Int32Array(count)
  const outWeight = weights ? new Float64Array(count) : null
  const inWeight = weights ? new Float64Array(count) : null
  for (let node = 0; node < count; node++) {
    outDegree[node] = degree(out, node)
    inDegree[node] = degree(into, node)
    if (outWeight && inWeight && weights) {
      for (let at = out.start[node] ?? 0; at < (out.start[node + 1] ?? 0); at++) {
        outWeight[node] = (outWeight[node] ?? 0) + (weights[out.items[at] ?? 0] ?? 1)
      }
      for (let at = into.start[node] ?? 0; at < (into.start[node + 1] ?? 0); at++) {
        inWeight[node] = (inWeight[node] ?? 0) + (weights[into.items[at] ?? 0] ?? 1)
      }
    }
  }
  const offset = edgeCount + 2
  const head = new Int32Array(2 * edgeCount + 3).fill(-1)
  const next = new Int32Array(count)
  const previous = new Int32Array(count)
  const bin = new Int32Array(count)
  const removed = new Uint8Array(count)
  let top = 1
  const link = (node: number) => {
    const outs = outDegree[node] ?? 0
    const ins = inDegree[node] ?? 0
    const b = outs === 0 ? 0 : ins === 0 ? 1 : outs - ins + offset
    const first = head[b] ?? -1
    bin[node] = b
    previous[node] = -1
    next[node] = first
    if (first >= 0) previous[first] = node
    head[b] = node
    if (b > top) top = b
  }
  const unlink = (node: number) => {
    const before = previous[node] ?? -1
    const after = next[node] ?? -1
    if (before >= 0) next[before] = after
    else head[bin[node] ?? 0] = after
    if (after >= 0) previous[after] = before
  }
  const remove = (node: number) => {
    unlink(node)
    removed[node] = 1
    for (let at = out.start[node] ?? 0; at < (out.start[node + 1] ?? 0); at++) {
      const edge = out.items[at] ?? 0
      const target = to[edge] ?? 0
      if (removed[target] === 1) continue
      if (inWeight) inWeight[target] = (inWeight[target] ?? 0) - (weights?.[edge] ?? 1)
      unlink(target)
      inDegree[target] = (inDegree[target] ?? 0) - 1
      link(target)
    }
    for (let at = into.start[node] ?? 0; at < (into.start[node + 1] ?? 0); at++) {
      const edge = into.items[at] ?? 0
      const source = from[edge] ?? 0
      if (removed[source] === 1) continue
      if (outWeight) outWeight[source] = (outWeight[source] ?? 0) - (weights?.[edge] ?? 1)
      unlink(source)
      outDegree[source] = (outDegree[source] ?? 0) - 1
      link(source)
    }
  }
  for (let node = count - 1; node >= 0; node--) link(node)
  const rank = new Int32Array(count)
  let front = 0
  let back = count - 1
  for (const root of roots) {
    if (removed[root] === 1) continue
    remove(root)
    rank[root] = front++
  }
  for (const node of lasts) {
    if (removed[node] === 1) continue
    remove(node)
    rank[node] = back--
  }
  while (front <= back) {
    const sink = head[0] ?? -1
    if (sink >= 0) {
      remove(sink)
      rank[sink] = back--
      continue
    }
    let node = head[1] ?? -1
    if (node < 0) {
      while (top > 1 && (head[top] ?? -1) < 0) top--
      if (weights && outWeight && inWeight) {
        let best = Number.NEGATIVE_INFINITY
        let scanned = 0
        node = -1
        for (let at = head[top] ?? -1; at >= 0 && scanned < 16; at = next[at] ?? -1) {
          const score = (outWeight[at] ?? 0) - (inWeight[at] ?? 0)
          if (score > best) {
            best = score
            node = at
          }
          scanned++
        }
      } else {
        node = head[top] ?? 0
      }
    }
    remove(node)
    rank[node] = front++
  }
  return rank
}
