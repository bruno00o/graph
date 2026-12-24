import type { Working } from './graph'

export interface Division {
  readonly of: Int32Array
  readonly count: number
  readonly modularity: number
}

interface Network {
  readonly count: number
  readonly head: Int32Array
  readonly to: Int32Array
  readonly weight: Float64Array | null
  readonly degree: Float64Array
  readonly total: number
}

const passes = 3
const slack = 1e-10

function seededRandom(): () => number {
  let state = 0x9e3779b9
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
}

function shuffled(count: number, random: () => number): Int32Array {
  const order = new Int32Array(count)
  for (let i = 0; i < count; i++) order[i] = i
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const kept = order[i] ?? 0
    order[i] = order[j] ?? 0
    order[j] = kept
  }
  return order
}

function networkOf({ count, head, to, weight }: Working): Network {
  const degree = new Float64Array(count)
  let total = 0
  for (let v = 0; v < count; v++) {
    let sum = 0
    for (let a = head[v] ?? 0; a < (head[v + 1] ?? 0); a++) sum += weight ? (weight[a] ?? 0) : 1
    degree[v] = sum
    total += sum
  }
  return { count, head, to, weight, degree, total }
}

function renumber(part: Int32Array): number {
  const next = new Int32Array(part.length).fill(-1)
  let count = 0
  for (let v = 0; v < part.length; v++) {
    const c = part[v] ?? 0
    if ((next[c] ?? -1) < 0) next[c] = count++
    part[v] = next[c] ?? 0
  }
  return count
}

function moveNodes(net: Network, part: Int32Array, resolution: number, random: () => number) {
  const { count, head, to, weight, degree, total } = net
  const factor = total > 0 ? resolution / total : 0
  const sum = new Float64Array(count)
  const size = new Int32Array(count)
  for (let v = 0; v < count; v++) {
    const c = part[v] ?? 0
    sum[c] = (sum[c] ?? 0) + (degree[v] ?? 0)
    size[c] = (size[c] ?? 0) + 1
  }
  const empty: number[] = []
  for (let c = count - 1; c >= 0; c--) if (size[c] === 0) empty.push(c)
  const queue = shuffled(count, random)
  const queued = new Uint8Array(count).fill(1)
  const links = new Float64Array(count)
  const seen = new Int32Array(count)
  let first = 0
  let waiting = count
  let moved = false
  while (waiting > 0) {
    const v = queue[first] ?? 0
    first = first + 1 === count ? 0 : first + 1
    waiting--
    queued[v] = 0
    const start = head[v] ?? 0
    const end = head[v + 1] ?? 0
    let found = 0
    for (let a = start; a < end; a++) {
      const c = part[to[a] ?? 0] ?? 0
      if (links[c] === 0) seen[found++] = c
      links[c] = (links[c] ?? 0) + (weight ? (weight[a] ?? 0) : 1)
    }
    const from = part[v] ?? 0
    const k = degree[v] ?? 0
    const margin = k * slack
    sum[from] = (sum[from] ?? 0) - k
    size[from] = (size[from] ?? 0) - 1
    let best = from
    let gain = (links[from] ?? 0) - k * (sum[from] ?? 0) * factor
    for (let i = 0; i < found; i++) {
      const c = seen[i] ?? 0
      const value = (links[c] ?? 0) - k * (sum[c] ?? 0) * factor
      links[c] = 0
      if (value > gain + margin) {
        gain = value
        best = c
      }
    }
    if ((found === 0 || gain < -margin) && size[from] !== 0) best = empty.pop() ?? from
    sum[best] = (sum[best] ?? 0) + k
    size[best] = (size[best] ?? 0) + 1
    if (best === from) continue
    if (size[from] === 0) empty.push(from)
    part[v] = best
    moved = true
    for (let a = start; a < end; a++) {
      const u = to[a] ?? 0
      if (part[u] === best || queued[u] === 1) continue
      queued[u] = 1
      queue[(first + waiting) % count] = u
      waiting++
    }
  }
  return moved
}

function refine(
  net: Network,
  part: Int32Array,
  resolution: number,
  random: () => number,
): Int32Array {
  const { count, head, to, weight, degree, total } = net
  const factor = total > 0 ? resolution / total : 0
  const whole = new Float64Array(count)
  for (let v = 0; v < count; v++) {
    const c = part[v] ?? 0
    whole[c] = (whole[c] ?? 0) + (degree[v] ?? 0)
  }
  const fine = new Int32Array(count)
  const sum = degree.slice()
  const alone = new Uint8Array(count).fill(1)
  const outward = new Float64Array(count)
  for (let v = 0; v < count; v++) {
    fine[v] = v
    let inside = 0
    for (let a = head[v] ?? 0; a < (head[v + 1] ?? 0); a++) {
      if (part[to[a] ?? 0] === part[v]) inside += weight ? (weight[a] ?? 0) : 1
    }
    outward[v] = inside
  }
  const wellJoined = (c: number, all: number): boolean => {
    const own = sum[c] ?? 0
    return (outward[c] ?? 0) >= own * (all - own) * factor - own * slack
  }
  const links = new Float64Array(count)
  const seen = new Int32Array(count)
  for (const v of shuffled(count, random)) {
    const all = whole[part[v] ?? 0] ?? 0
    if (alone[v] !== 1 || !wellJoined(v, all)) continue
    let found = 0
    for (let a = head[v] ?? 0; a < (head[v + 1] ?? 0); a++) {
      const u = to[a] ?? 0
      if (part[u] !== part[v]) continue
      const c = fine[u] ?? 0
      if (links[c] === 0) seen[found++] = c
      links[c] = (links[c] ?? 0) + (weight ? (weight[a] ?? 0) : 1)
    }
    const k = degree[v] ?? 0
    let best = -1
    let gain = 0
    let joined = 0
    for (let i = 0; i < found; i++) {
      const c = seen[i] ?? 0
      const link = links[c] ?? 0
      links[c] = 0
      const value = link - k * (sum[c] ?? 0) * factor
      if (value > gain && wellJoined(c, all)) {
        gain = value
        best = c
        joined = link
      }
    }
    if (best < 0) continue
    fine[v] = best
    alone[best] = 0
    sum[best] = (sum[best] ?? 0) + k
    outward[best] = (outward[best] ?? 0) + (outward[v] ?? 0) - 2 * joined
  }
  return fine
}

function gather(net: Network, part: Int32Array, count: number): Network {
  const start = new Int32Array(count + 1)
  for (let v = 0; v < net.count; v++) {
    const at = (part[v] ?? 0) + 1
    start[at] = (start[at] ?? 0) + 1
  }
  for (let c = 0; c < count; c++) start[c + 1] = (start[c + 1] ?? 0) + (start[c] ?? 0)
  const members = new Int32Array(net.count)
  const cursor = start.slice(0, count)
  for (let v = 0; v < net.count; v++) {
    const c = part[v] ?? 0
    const at = cursor[c] ?? 0
    members[at] = v
    cursor[c] = at + 1
  }
  const head = new Int32Array(count + 1)
  const to = new Int32Array(net.to.length)
  const weight = new Float64Array(net.to.length)
  const degree = new Float64Array(count)
  const links = new Float64Array(count)
  let size = 0
  for (let c = 0; c < count; c++) {
    const from = size
    for (let i = start[c] ?? 0; i < (start[c + 1] ?? 0); i++) {
      const v = members[i] ?? 0
      degree[c] = (degree[c] ?? 0) + (net.degree[v] ?? 0)
      for (let a = net.head[v] ?? 0; a < (net.head[v + 1] ?? 0); a++) {
        const d = part[net.to[a] ?? 0] ?? 0
        if (d === c) continue
        if (links[d] === 0) to[size++] = d
        links[d] = (links[d] ?? 0) + (net.weight ? (net.weight[a] ?? 0) : 1)
      }
    }
    for (let a = from; a < size; a++) {
      const d = to[a] ?? 0
      weight[a] = links[d] ?? 0
      links[d] = 0
    }
    head[c + 1] = size
  }
  return {
    count,
    head,
    to: to.subarray(0, size),
    weight: weight.subarray(0, size),
    degree,
    total: net.total,
  }
}

function modularityOf(net: Network, part: Int32Array, resolution: number): number {
  const { count, head, to, weight, degree, total } = net
  if (total === 0) return 0
  const sum = new Float64Array(count)
  let inside = 0
  for (let v = 0; v < count; v++) {
    const c = part[v] ?? 0
    sum[c] = (sum[c] ?? 0) + (degree[v] ?? 0)
    for (let a = head[v] ?? 0; a < (head[v + 1] ?? 0); a++) {
      if (part[to[a] ?? 0] === c) inside += weight ? (weight[a] ?? 0) : 1
    }
  }
  let expected = 0
  for (const each of sum) expected += (each / total) ** 2
  return inside / total - resolution * expected
}

export function denseCommunities(
  working: Working,
  resolution: number,
  start: Int32Array | null,
): Division {
  const base = networkOf(working)
  const random = seededRandom()
  const result = start?.slice() ?? Int32Array.from({ length: base.count }, (_, v) => v)
  for (let pass = 0; pass < passes; pass++) {
    let net = base
    let part = result.slice()
    renumber(part)
    const at = Int32Array.from({ length: base.count }, (_, v) => v)
    let moved = false
    for (;;) {
      if (moveNodes(net, part, resolution, random)) moved = true
      const count = renumber(part)
      for (let v = 0; v < base.count; v++) result[v] = part[at[v] ?? 0] ?? 0
      if (count === net.count) break
      const fine = refine(net, part, resolution, random)
      const fineCount = renumber(fine)
      if (fineCount === net.count) break
      const next = new Int32Array(fineCount)
      for (let v = 0; v < net.count; v++) next[fine[v] ?? 0] = part[v] ?? 0
      for (let v = 0; v < base.count; v++) at[v] = fine[at[v] ?? 0] ?? 0
      net = gather(net, fine, fineCount)
      part = next
    }
    if (!moved) break
  }
  const count = renumber(result)
  return { of: result, count, modularity: modularityOf(base, result, resolution) }
}
