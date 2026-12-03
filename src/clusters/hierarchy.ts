import { emptyPoints, Merger, type Points, reservePoints } from './merge'
import { spatialOrder } from './spatial-order'

export interface HierarchyInput {
  readonly nodes: number
  readonly x: Float64Array
  readonly y: Float64Array
  readonly weight: Float64Array | null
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
  readonly groupSize: Int32Array
  readonly groupWeight: Float64Array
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

export class HierarchyBuild {
  readonly #nodes: number
  readonly #zooms: Float64Array
  readonly #radius: number
  readonly #source: Int32Array
  readonly #target: Int32Array
  readonly #directed: boolean
  readonly #placed: Int32Array
  readonly #nodeLevel: Int32Array
  readonly #groupLow: Int32Array
  readonly #groupHigh: Int32Array
  readonly #groupSize: Int32Array
  readonly #groupWeight: Float64Array
  readonly #groupX: Float64Array
  readonly #groupY: Float64Array
  readonly #parent: Int32Array
  readonly #incident: Int32Array
  readonly #incidentStart: Int32Array
  readonly #pairs = new PairTable()
  readonly #edgeState: Uint8Array
  readonly #active: Int32Array
  readonly #nodeRep: Int32Array
  readonly #merger = new Merger()
  readonly #of: Int32Array
  readonly #children: Int32Array
  readonly #first: Int32Array
  readonly #grouped: number[] = []
  #activeCount = 0
  #groups = 0
  #level: number
  #reps: Points = emptyPoints()
  #next: Points = emptyPoints()
  #repElement: Int32Array
  #nextElement: Int32Array

  constructor(input: HierarchyInput) {
    const { nodes, zooms, radius, source, target, directed } = input
    this.#nodes = nodes
    this.#zooms = zooms
    this.#radius = radius
    this.#source = source
    this.#target = target
    this.#directed = directed
    const placed = spatialOrder(input.placed, input.x, input.y)
    this.#placed = placed
    this.#level = zooms.length - 2
    const capacity = Math.max(1, placed.length)
    this.#nodeLevel = new Int32Array(nodes)
    this.#groupLow = new Int32Array(capacity)
    this.#groupHigh = new Int32Array(capacity)
    this.#groupSize = new Int32Array(capacity)
    this.#groupWeight = new Float64Array(capacity)
    this.#groupX = new Float64Array(capacity)
    this.#groupY = new Float64Array(capacity)
    this.#parent = new Int32Array(nodes + capacity).fill(-1)
    const { start, list } = incidence(nodes, source, target)
    this.#incidentStart = start
    this.#incident = list
    this.#edgeState = new Uint8Array(source.length)
    this.#active = new Int32Array(source.length)
    const reps = this.#reps
    reservePoints(reps, placed.length)
    const repElement = new Int32Array(placed.length)
    this.#repElement = repElement
    this.#nextElement = new Int32Array(placed.length)
    const nodeRep = new Int32Array(nodes).fill(-1)
    this.#nodeRep = nodeRep
    const weight = input.weight
    for (let at = 0; at < placed.length; at++) {
      const node = placed[at] ?? 0
      reps.x[at] = input.x[node] ?? 0
      reps.y[at] = input.y[node] ?? 0
      reps.weight[at] = weight === null ? 1 : (weight[node] ?? 1)
      repElement[at] = node
      nodeRep[node] = at
    }
    reps.count = placed.length
    this.#of = new Int32Array(placed.length)
    this.#children = new Int32Array(placed.length)
    this.#first = new Int32Array(placed.length)
  }

  step(): boolean {
    const level = this.#level
    if (level < 0) return true
    this.#level = level - 1
    const nodes = this.#nodes
    const placed = this.#placed
    const groupLow = this.#groupLow
    const of = this.#of
    const children = this.#children
    const first = this.#first
    const nodeRep = this.#nodeRep
    const incidentStart = this.#incidentStart
    const incident = this.#incident
    const edgeState = this.#edgeState
    const active = this.#active
    const source = this.#source
    const target = this.#target
    const directed = this.#directed
    const grouped = this.#grouped
    const reps = this.#reps
    const next = this.#next
    const repElement = this.#repElement
    const nextElement = this.#nextElement
    const groupSize = this.#groupSize
    let activeCount = this.#activeCount
    const before = reps.count
    const made = this.#merger.merge(reps, this.#radius / (this.#zooms[level] ?? 1), of, next)
    let currentElement = repElement
    if (made === before) {
      for (let rep = 0; rep < before; rep++) {
        const element = repElement[rep] ?? 0
        if (element >= nodes) groupLow[element - nodes] = level
      }
    } else {
      const parent = this.#parent
      const nodeLevel = this.#nodeLevel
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
        const id = this.#groups++
        groupLow[id] = level
        this.#groupHigh[id] = level
        this.#groupWeight[id] = next.weight[group] ?? 0
        groupSize[id] = 0
        this.#groupX[id] = next.x[group] ?? 0
        this.#groupY[id] = next.y[group] ?? 0
        nextElement[group] = nodes + id
      }
      grouped.length = 0
      for (let rep = 0; rep < before; rep++) {
        const group = of[rep] ?? 0
        if ((children[group] ?? 0) < 2) continue
        const element = repElement[rep] ?? 0
        const owner = (nextElement[group] ?? 0) - nodes
        parent[element] = nodes + owner
        groupSize[owner] =
          (groupSize[owner] ?? 0) + (element < nodes ? 1 : (groupSize[element - nodes] ?? 0))
        if (element < nodes) {
          nodeLevel[element] = level + 1
          grouped.push(element)
        }
      }
      for (let at = 0; at < placed.length; at++) {
        const node = placed[at] ?? 0
        nodeRep[node] = of[nodeRep[node] ?? 0] ?? 0
      }
      this.#reps = next
      this.#next = reps
      this.#repElement = nextElement
      this.#nextElement = repElement
      currentElement = nextElement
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
    const pairs = this.#pairs
    let at = 0
    while (at < activeCount) {
      const edge = active[at] ?? 0
      const from = source[edge] ?? 0
      const to = target[edge] ?? 0
      const fromRep = nodeRep[from] ?? -1
      const toRep = nodeRep[to] ?? -1
      let a = fromRep >= 0 ? (currentElement[fromRep] ?? 0) : from
      let b = toRep >= 0 ? (currentElement[toRep] ?? 0) : to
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
    this.#activeCount = activeCount
    return this.#level < 0
  }

  result(): Hierarchy {
    const nodes = this.#nodes
    const groups = this.#groups
    const parent = this.#parent
    const groupSize = this.#groupSize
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
      element < nodes ? 1 : (groupSize[element - nodes] ?? 0)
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
    const pairs = this.#pairs
    return {
      nodeLevel: this.#nodeLevel,
      groups,
      groupLow: this.#groupLow,
      groupHigh: this.#groupHigh,
      groupSize,
      groupWeight: this.#groupWeight,
      groupX: this.#groupX,
      groupY: this.#groupY,
      start,
      leaves,
      links: pairs.size,
      linkA: pairs.a,
      linkB: pairs.b,
      linkCount: pairs.count,
      linkLow: pairs.low,
      linkHigh: pairs.high,
      incident: this.#incident,
      incidentStart: this.#incidentStart,
    }
  }
}

export function buildHierarchy(input: HierarchyInput): Hierarchy {
  const build = new HierarchyBuild(input)
  while (!build.step()) {}
  return build.result()
}
