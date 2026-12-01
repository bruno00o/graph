import { emptyPoints, Merger, type Points, reservePoints } from './merge'
import { spatialOrder } from './spatial-order'

export interface HierarchyInput {
  readonly nodes: number
  readonly x: Float64Array
  readonly y: Float64Array
  readonly placed: Int32Array
  readonly zooms: Float64Array
  readonly radius: number
  readonly source: Int32Array
  readonly target: Int32Array
  readonly directed: boolean
}

export interface Hierarchy {
  readonly nodeLevel: Int32Array
  readonly groups: number
  readonly groupLow: Int32Array
  readonly groupHigh: Int32Array
  readonly groupWeight: Int32Array
  readonly groupX: Float64Array
  readonly groupY: Float64Array
  readonly start: Int32Array
  readonly leaves: Int32Array
  readonly links: number
  readonly linkA: Int32Array
  readonly linkB: Int32Array
  readonly linkCount: Int32Array
  readonly linkLow: Int32Array
  readonly linkHigh: Int32Array
  readonly incident: Int32Array
  readonly incidentStart: Int32Array
}

function grown(array: Int32Array, length: number): Int32Array {
  if (array.length >= length) return array
  const next = new Int32Array(Math.max(length, array.length * 2))
  next.set(array)
  return next
}

class PairTable {
  #slots: Int32Array = new Int32Array(1024).fill(-1)
  #mask = 1023
  size = 0
  a: Int32Array = new Int32Array(256)
  b: Int32Array = new Int32Array(256)
  count: Int32Array = new Int32Array(256)
  low: Int32Array = new Int32Array(256)
  high: Int32Array = new Int32Array(256)

  #slot(a: number, b: number): number {
    const hash = Math.imul(a, 0x9e3779b1) ^ Math.imul(b + 0x632be5ab, 0x85ebca77)
    return (hash ^ (hash >>> 16)) & this.#mask
  }

  #grow(): void {
    const capacity = (this.#mask + 1) * 2
    this.#slots = new Int32Array(capacity).fill(-1)
    this.#mask = capacity - 1
    for (let entry = 0; entry < this.size; entry++) {
      let slot = this.#slot(this.a[entry] ?? 0, this.b[entry] ?? 0)
      while ((this.#slots[slot] ?? -1) >= 0) slot = (slot + 1) & this.#mask
      this.#slots[slot] = entry
    }
  }

  meet(a: number, b: number, level: number): void {
    let slot = this.#slot(a, b)
    while (true) {
      const entry = this.#slots[slot] ?? -1
      if (entry < 0) break
      if (this.a[entry] === a && this.b[entry] === b) {
        if (this.high[entry] === level) this.count[entry] = (this.count[entry] ?? 0) + 1
        else this.low[entry] = level
        return
      }
      slot = (slot + 1) & this.#mask
    }
    const entry = this.size++
    if (entry >= this.a.length) {
      this.a = grown(this.a, entry + 1)
      this.b = grown(this.b, entry + 1)
      this.count = grown(this.count, entry + 1)
      this.low = grown(this.low, entry + 1)
      this.high = grown(this.high, entry + 1)
    }
    this.a[entry] = a
    this.b[entry] = b
    this.count[entry] = 1
    this.low[entry] = level
    this.high[entry] = level
    this.#slots[slot] = entry
    if (this.size * 2 > this.#mask + 1) this.#grow()
  }
}

function incidence(
  nodes: number,
  source: Int32Array,
  target: Int32Array,
): { start: Int32Array; list: Int32Array } {
  const start = new Int32Array(nodes + 1)
  const edges = source.length
  for (let edge = 0; edge < edges; edge++) {
    const from = source[edge] ?? -1
    const to = target[edge] ?? -1
    if (from < 0 || to < 0 || from === to) continue
    start[from + 1] = (start[from + 1] ?? 0) + 1
    start[to + 1] = (start[to + 1] ?? 0) + 1
  }
  for (let node = 0; node < nodes; node++) {
    start[node + 1] = (start[node + 1] ?? 0) + (start[node] ?? 0)
  }
  const list = new Int32Array(start[nodes] ?? 0)
  const fill = start.slice(0, nodes)
  for (let edge = 0; edge < edges; edge++) {
    const from = source[edge] ?? -1
    const to = target[edge] ?? -1
    if (from < 0 || to < 0 || from === to) continue
    const atFrom = fill[from] ?? 0
    list[atFrom] = edge
    fill[from] = atFrom + 1
    const atTo = fill[to] ?? 0
    list[atTo] = edge
    fill[to] = atTo + 1
  }
  return { start, list }
}

export function buildHierarchy(input: HierarchyInput): Hierarchy {
  const { nodes, zooms, radius, source, target, directed } = input
  const placed = spatialOrder(input.placed, input.x, input.y)
  const levels = zooms.length - 1
  const capacity = Math.max(1, placed.length)
  const nodeLevel = new Int32Array(nodes)
  const groupLow = new Int32Array(capacity)
  const groupHigh = new Int32Array(capacity)
  const groupWeight = new Int32Array(capacity)
  const groupX = new Float64Array(capacity)
  const groupY = new Float64Array(capacity)
  const parent = new Int32Array(nodes + capacity).fill(-1)
  const { start: incidentStart, list: incident } = incidence(nodes, source, target)
  const pairs = new PairTable()
  const edgeState = new Uint8Array(source.length)
  const active = new Int32Array(source.length)
  let activeCount = 0
  let groups = 0

  let reps: Points = emptyPoints()
  let next: Points = emptyPoints()
  reservePoints(reps, placed.length)
  let repElement = new Int32Array(placed.length)
  let nextElement = new Int32Array(placed.length)
  const nodeRep = new Int32Array(nodes).fill(-1)
  for (let at = 0; at < placed.length; at++) {
    const node = placed[at] ?? 0
    reps.x[at] = input.x[node] ?? 0
    reps.y[at] = input.y[node] ?? 0
    reps.weight[at] = 1
    repElement[at] = node
    nodeRep[node] = at
  }
  reps.count = placed.length
  const merger = new Merger()
  const of = new Int32Array(placed.length)
  const children = new Int32Array(placed.length)
  const first = new Int32Array(placed.length)
  const grouped: number[] = []

  for (let level = levels - 1; level >= 0; level--) {
    const before = reps.count
    const made = merger.merge(reps, radius / (zooms[level] ?? 1), of, next)
    if (made === before) {
      for (let rep = 0; rep < before; rep++) {
        const element = repElement[rep] ?? 0
        if (element >= nodes) groupLow[element - nodes] = level
      }
    } else {
      children.fill(0, 0, made)
      for (let rep = 0; rep < before; rep++) {
        const group = of[rep] ?? 0
        if (children[group] === 0) first[group] = rep
        children[group] = (children[group] ?? 0) + 1
      }
      for (let group = 0; group < made; group++) {
        if (children[group] === 1) {
          const element = repElement[first[group] ?? 0] ?? 0
          if (element >= nodes) groupLow[element - nodes] = level
          nextElement[group] = element
          continue
        }
        const id = groups++
        groupLow[id] = level
        groupHigh[id] = level
        groupWeight[id] = next.weight[group] ?? 0
        groupX[id] = next.x[group] ?? 0
        groupY[id] = next.y[group] ?? 0
        nextElement[group] = nodes + id
      }
      grouped.length = 0
      for (let rep = 0; rep < before; rep++) {
        const group = of[rep] ?? 0
        if ((children[group] ?? 0) < 2) continue
        const element = repElement[rep] ?? 0
        parent[element] = nextElement[group] ?? -1
        if (element < nodes) {
          nodeLevel[element] = level + 1
          grouped.push(element)
        }
      }
      for (let at = 0; at < placed.length; at++) {
        const node = placed[at] ?? 0
        nodeRep[node] = of[nodeRep[node] ?? 0] ?? 0
      }
      const swap = reps
      reps = next
      next = swap
      const swapElements = repElement
      repElement = nextElement
      nextElement = swapElements
      for (const node of grouped) {
        const end = incidentStart[node + 1] ?? 0
        for (let at = incidentStart[node] ?? 0; at < end; at++) {
          const edge = incident[at] ?? 0
          if (edgeState[edge] !== 0) continue
          edgeState[edge] = 1
          active[activeCount++] = edge
        }
      }
    }
    let at = 0
    while (at < activeCount) {
      const edge = active[at] ?? 0
      const from = source[edge] ?? 0
      const to = target[edge] ?? 0
      const fromRep = nodeRep[from] ?? -1
      const toRep = nodeRep[to] ?? -1
      let a = fromRep >= 0 ? (repElement[fromRep] ?? 0) : from
      let b = toRep >= 0 ? (repElement[toRep] ?? 0) : to
      if (a === b) {
        edgeState[edge] = 2
        active[at] = active[--activeCount] ?? 0
        continue
      }
      if (!directed && a > b) {
        const swap = a
        a = b
        b = swap
      }
      pairs.meet(a, b, level)
      at++
    }
  }

  const total = nodes + groups
  const childStart = new Int32Array(groups + 1)
  for (let element = 0; element < total; element++) {
    const owner = parent[element] ?? -1
    if (owner >= 0) childStart[owner - nodes + 1] = (childStart[owner - nodes + 1] ?? 0) + 1
  }
  for (let group = 0; group < groups; group++) {
    childStart[group + 1] = (childStart[group + 1] ?? 0) + (childStart[group] ?? 0)
  }
  const childList = new Int32Array(childStart[groups] ?? 0)
  const fill = childStart.slice(0, groups)
  for (let element = 0; element < total; element++) {
    const owner = parent[element] ?? -1
    if (owner < 0) continue
    const group = owner - nodes
    childList[fill[group] ?? 0] = element
    fill[group] = (fill[group] ?? 0) + 1
  }
  const start = new Int32Array(total)
  const sizeOf = (element: number): number =>
    element < nodes ? 1 : (groupWeight[element - nodes] ?? 0)
  let cursor = 0
  for (let element = 0; element < total; element++) {
    if ((parent[element] ?? -1) >= 0) continue
    start[element] = cursor
    cursor += sizeOf(element)
  }
  for (let group = groups - 1; group >= 0; group--) {
    let offset = start[nodes + group] ?? 0
    const end = childStart[group + 1] ?? 0
    for (let at = childStart[group] ?? 0; at < end; at++) {
      const child = childList[at] ?? 0
      start[child] = offset
      offset += sizeOf(child)
    }
  }
  const leaves = new Int32Array(nodes)
  for (let node = 0; node < nodes; node++) leaves[start[node] ?? 0] = node

  return {
    nodeLevel,
    groups,
    groupLow,
    groupHigh,
    groupWeight,
    groupX,
    groupY,
    start,
    leaves,
    links: pairs.size,
    linkA: pairs.a,
    linkB: pairs.b,
    linkCount: pairs.count,
    linkLow: pairs.low,
    linkHigh: pairs.high,
    incident,
    incidentStart,
  }
}
