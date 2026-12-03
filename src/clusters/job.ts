import { type Hierarchy, HierarchyBuild } from './hierarchy'
import { ZoomSearch } from './zooms'

export interface PreviousClusters {
  readonly count: number
  readonly zooms: Float64Array
  readonly nodeLevel: Int32Array
  readonly start: Int32Array
  readonly leaves: Int32Array
  readonly groups: number
  readonly groupLow: Int32Array
  readonly groupHigh: Int32Array
  readonly groupSize: Int32Array
  readonly groupWeight: Float64Array
  readonly groupX: Float64Array
  readonly groupY: Float64Array
  readonly links: number
  readonly linkA: Int32Array
  readonly linkB: Int32Array
  readonly linkCount: Int32Array
  readonly linkLow: Int32Array
  readonly linkHigh: Int32Array
  readonly source: Int32Array
  readonly target: Int32Array
}

export interface ClusterJob {
  readonly x: Float64Array
  readonly y: Float64Array
  readonly weight: Float64Array | null
  readonly source: Int32Array
  readonly target: Int32Array
  readonly radius: number
  readonly minZoom: number | undefined
  readonly maxZoom: number | undefined
  readonly directed: boolean
  readonly low: number
  readonly high: number
  readonly previous: PreviousClusters | null
  readonly nodeOf: Int32Array | null
  readonly edgeOf: Int32Array | null
  readonly fresh: boolean
}

export interface ClusterResult {
  readonly zooms: Float64Array
  readonly hierarchy: Hierarchy
  readonly levelZoom: Float64Array
  readonly groupPrev: Int32Array
  readonly groupKeep: Uint8Array
  readonly linkPrev: Int32Array
  readonly linkKeep: Uint8Array
  readonly goneGroups: Int32Array
  readonly goneLinks: Int32Array
  readonly changed: Int32Array
}

const none = -1

class PairIndex {
  readonly #slots: Int32Array
  readonly #mask: number
  readonly #a: Int32Array
  readonly #b: Int32Array

  constructor(a: Int32Array, b: Int32Array, size: number) {
    let capacity = 16
    while (capacity < size * 2) capacity *= 2
    this.#slots = new Int32Array(capacity).fill(none)
    this.#mask = capacity - 1
    this.#a = a
    this.#b = b
    for (let entry = 0; entry < size; entry++) {
      let slot = this.#slot(a[entry] ?? 0, b[entry] ?? 0)
      while ((this.#slots[slot] ?? none) >= 0) slot = (slot + 1) & this.#mask
      this.#slots[slot] = entry
    }
  }

  #slot(a: number, b: number): number {
    const hash = Math.imul(a, 0x9e3779b1) ^ Math.imul(b + 0x632be5ab, 0x85ebca77)
    return (hash ^ (hash >>> 16)) & this.#mask
  }

  find(a: number, b: number): number {
    let slot = this.#slot(a, b)
    while (true) {
      const entry = this.#slots[slot] ?? none
      if (entry < 0) return none
      if (this.#a[entry] === a && this.#b[entry] === b) return entry
      slot = (slot + 1) & this.#mask
    }
  }
}

function lowOf(zooms: Float64Array, level: number, low: number): number {
  return level <= 0 ? Number.NaN : (zooms[level] ?? 0) * low
}

function highOf(zooms: Float64Array, level: number, high: number): number {
  return (zooms[level + 1] ?? 0) * high
}

function sameZoom(left: number, right: number): boolean {
  return left === right || (Number.isNaN(left) && Number.isNaN(right))
}

function sameInts(left: Int32Array, right: Int32Array): boolean {
  if (left.length !== right.length) return false
  for (let at = 0; at < left.length; at++) if (left[at] !== right[at]) return false
  return true
}

function touchedNodes(
  job: ClusterJob,
  previous: PreviousClusters,
  count: number,
): Uint8Array | null {
  const { source, target, nodeOf, edgeOf } = job
  if (
    nodeOf === null &&
    edgeOf === null &&
    sameInts(source, previous.source) &&
    sameInts(target, previous.target)
  ) {
    return null
  }
  const newOf = new Int32Array(previous.count).fill(none)
  for (let node = 0; node < count; node++) {
    const old = nodeOf === null ? node : (nodeOf[node] ?? none)
    if (old >= 0) newOf[old] = node
  }
  const mapped = (node: number): number => (nodeOf === null ? node : (nodeOf[node] ?? none))
  const touched = new Uint8Array(count)
  const touch = (old: number): void => {
    const node = newOf[old] ?? none
    if (node >= 0) touched[node] = 1
  }
  const used = new Uint8Array(previous.source.length)
  let any = false
  for (let edge = 0; edge < source.length; edge++) {
    const from = source[edge] ?? 0
    const to = target[edge] ?? 0
    const old = edgeOf === null ? edge : (edgeOf[edge] ?? none)
    if (old >= 0) {
      used[old] = 1
      const oldFrom = previous.source[old] ?? 0
      const oldTo = previous.target[old] ?? 0
      if (mapped(from) === oldFrom && mapped(to) === oldTo) continue
      touch(oldFrom)
      touch(oldTo)
    }
    touched[from] = 1
    touched[to] = 1
    any = true
  }
  for (let old = 0; old < used.length; old++) {
    if (used[old] === 1) continue
    touch(previous.source[old] ?? 0)
    touch(previous.target[old] ?? 0)
    any = true
  }
  return any ? touched : null
}

export function matchClusters(
  job: ClusterJob,
  zooms: Float64Array,
  hierarchy: Hierarchy,
  count: number,
): ClusterResult {
  const { previous, nodeOf, low, high } = job
  const groups = hierarchy.groups
  const links = hierarchy.links
  const levelZoom = new Float64Array(count)
  for (let node = 0; node < count; node++) {
    levelZoom[node] = lowOf(zooms, hierarchy.nodeLevel[node] ?? 0, low)
  }
  const groupPrev = new Int32Array(groups).fill(none)
  const groupKeep = new Uint8Array(groups)
  const linkPrev = new Int32Array(links).fill(none)
  const linkKeep = new Uint8Array(links)
  if (previous === null) {
    const changed: number[] = []
    for (let node = 0; node < count; node++) {
      if (!Number.isNaN(levelZoom[node] ?? Number.NaN)) changed.push(node)
    }
    return {
      zooms,
      hierarchy,
      levelZoom,
      groupPrev,
      groupKeep,
      linkPrev,
      linkKeep,
      goneGroups: new Int32Array(0),
      goneLinks: new Int32Array(0),
      changed: Int32Array.from(changed),
    }
  }
  const mapped = (node: number): number => (nodeOf === null ? node : (nodeOf[node] ?? none))
  const prevCount = previous.count
  const prevZooms = previous.zooms
  const touched = job.fresh ? null : touchedNodes(job, previous, count)
  const { start, leaves, groupSize, groupWeight, groupHigh, groupLow, groupX, groupY } = hierarchy
  let before: Int32Array | null = null
  if (touched !== null) {
    before = new Int32Array(count + 1)
    for (let at = 0; at < count; at++) {
      before[at + 1] = (before[at] ?? 0) + (touched[leaves[at] ?? 0] ?? 0)
    }
  }
  const firsts = new Int32Array(previous.groups)
  for (let group = 0; group < previous.groups; group++) {
    firsts[group] = previous.leaves[previous.start[prevCount + group] ?? 0] ?? 0
  }
  const groupIndex = new PairIndex(previous.groupHigh, firsts, previous.groups)
  const matchedGroups = new Uint8Array(previous.groups)
  const steady = new Uint8Array(groups)
  for (let group = 0; group < groups; group++) {
    const from = start[count + group] ?? 0
    const size = groupSize[group] ?? 0
    const top = groupHigh[group] ?? 0
    const first = mapped(leaves[from] ?? 0)
    const old = first >= 0 ? groupIndex.find(top, first) : none
    groupPrev[group] = old
    if (old < 0) continue
    matchedGroups[old] = 1
    if ((previous.groupSize[old] ?? 0) !== size) continue
    const oldFrom = previous.start[prevCount + old] ?? 0
    let same = true
    for (let at = 0; at < size; at++) {
      if ((previous.leaves[oldFrom + at] ?? 0) !== mapped(leaves[from + at] ?? 0)) {
        same = false
        break
      }
    }
    if (!same) continue
    if (before === null || (before[from + size] ?? 0) === (before[from] ?? 0)) steady[group] = 1
    if (
      previous.groupWeight[old] === groupWeight[group] &&
      previous.groupX[old] === groupX[group] &&
      previous.groupY[old] === groupY[group] &&
      sameZoom(
        lowOf(prevZooms, previous.groupLow[old] ?? 0, low),
        lowOf(zooms, groupLow[group] ?? 0, low),
      ) &&
      highOf(prevZooms, previous.groupHigh[old] ?? 0, high) === highOf(zooms, top, high)
    ) {
      groupKeep[group] = 1
    }
  }
  const element = (at: number): number => {
    if (at < count) return mapped(at)
    const old = groupPrev[at - count] ?? none
    return old < 0 ? none : prevCount + old
  }
  const clean = (at: number): boolean =>
    at >= count ? steady[at - count] === 1 : touched === null || touched[at] !== 1
  const linkIndex = new PairIndex(previous.linkA, previous.linkB, previous.links)
  const matchedLinks = new Uint8Array(previous.links)
  const { linkA, linkB, linkCount, linkLow, linkHigh } = hierarchy
  for (let link = 0; link < links; link++) {
    const a = linkA[link] ?? 0
    const b = linkB[link] ?? 0
    const oldA = element(a)
    const oldB = element(b)
    const old = oldA >= 0 && oldB >= 0 ? linkIndex.find(oldA, oldB) : none
    linkPrev[link] = old
    if (old < 0) continue
    matchedLinks[old] = 1
    if (
      previous.linkCount[old] === linkCount[link] &&
      sameZoom(
        lowOf(prevZooms, previous.linkLow[old] ?? 0, low),
        lowOf(zooms, linkLow[link] ?? 0, low),
      ) &&
      highOf(prevZooms, previous.linkHigh[old] ?? 0, high) ===
        highOf(zooms, linkHigh[link] ?? 0, high) &&
      clean(a) &&
      clean(b)
    ) {
      linkKeep[link] = 1
    }
  }
  const goneGroups: number[] = []
  for (let group = 0; group < previous.groups; group++) {
    if (matchedGroups[group] !== 1) goneGroups.push(group)
  }
  const goneLinks: number[] = []
  for (let link = 0; link < previous.links; link++) {
    if (matchedLinks[link] !== 1) goneLinks.push(link)
  }
  const changed: number[] = []
  for (let node = 0; node < count; node++) {
    const old = mapped(node)
    const was = old >= 0 ? lowOf(prevZooms, previous.nodeLevel[old] ?? 0, low) : Number.NaN
    if (!sameZoom(was, levelZoom[node] ?? Number.NaN)) changed.push(node)
  }
  return {
    zooms,
    hierarchy,
    levelZoom,
    groupPrev,
    groupKeep,
    linkPrev,
    linkKeep,
    goneGroups: Int32Array.from(goneGroups),
    goneLinks: Int32Array.from(goneLinks),
    changed: Int32Array.from(changed),
  }
}

function trimmed(hierarchy: Hierarchy): Hierarchy {
  const { groups, links } = hierarchy
  return {
    ...hierarchy,
    groupLow: hierarchy.groupLow.slice(0, groups),
    groupHigh: hierarchy.groupHigh.slice(0, groups),
    groupSize: hierarchy.groupSize.slice(0, groups),
    groupWeight: hierarchy.groupWeight.slice(0, groups),
    groupX: hierarchy.groupX.slice(0, groups),
    groupY: hierarchy.groupY.slice(0, groups),
    linkA: hierarchy.linkA.slice(0, links),
    linkB: hierarchy.linkB.slice(0, links),
    linkCount: hierarchy.linkCount.slice(0, links),
    linkLow: hierarchy.linkLow.slice(0, links),
    linkHigh: hierarchy.linkHigh.slice(0, links),
  }
}

export class ClusterTask {
  readonly #job: ClusterJob
  readonly #count: number
  readonly #placed: Int32Array
  readonly #search: ZoomSearch
  #zooms: Float64Array | null = null
  #build: HierarchyBuild | null = null
  #hierarchy: Hierarchy | null = null
  #result: ClusterResult | null = null

  constructor(job: ClusterJob) {
    this.#job = job
    const { x, y } = job
    const count = x.length
    this.#count = count
    let placedCount = 0
    for (let node = 0; node < count; node++) {
      if (!Number.isNaN(x[node] ?? Number.NaN) && !Number.isNaN(y[node] ?? Number.NaN)) {
        placedCount++
      }
    }
    const placed = new Int32Array(placedCount)
    let at = 0
    for (let node = 0; node < count; node++) {
      if (!Number.isNaN(x[node] ?? Number.NaN) && !Number.isNaN(y[node] ?? Number.NaN)) {
        placed[at++] = node
      }
    }
    this.#placed = placed
    this.#search = new ZoomSearch(placed, x, y, job.radius, {
      minZoom: job.minZoom,
      maxZoom: job.maxZoom,
    })
  }

  step(): boolean {
    if (this.#result) return true
    const job = this.#job
    if (this.#zooms === null) {
      if (this.#search.step()) this.#zooms = this.#search.result()
      return false
    }
    const zooms = this.#zooms
    if (this.#build === null && this.#hierarchy === null) {
      const levels = Math.max(0, zooms.length - 1)
      this.#build = new HierarchyBuild({
        nodes: this.#count,
        x: job.x,
        y: job.y,
        weight: job.weight,
        placed: levels > 0 ? this.#placed : new Int32Array(0),
        zooms,
        radius: job.radius,
        source: job.source,
        target: job.target,
        directed: job.directed,
      })
      return false
    }
    if (this.#build !== null) {
      if (this.#build.step()) {
        this.#hierarchy = trimmed(this.#build.result())
        this.#build = null
      }
      return false
    }
    this.#result = matchClusters(job, zooms, this.#hierarchy as Hierarchy, this.#count)
    return true
  }

  result(): ClusterResult {
    return this.#result as ClusterResult
  }
}

export function runClusters(job: ClusterJob): ClusterResult {
  const task = new ClusterTask(job)
  while (!task.step()) {}
  return task.result()
}

export function resultTransfers(result: ClusterResult): Transferable[] {
  const { hierarchy } = result
  return [
    result.zooms.buffer,
    result.levelZoom.buffer,
    result.groupPrev.buffer,
    result.groupKeep.buffer,
    result.linkPrev.buffer,
    result.linkKeep.buffer,
    result.goneGroups.buffer,
    result.goneLinks.buffer,
    result.changed.buffer,
    hierarchy.nodeLevel.buffer,
    hierarchy.groupLow.buffer,
    hierarchy.groupHigh.buffer,
    hierarchy.groupSize.buffer,
    hierarchy.groupWeight.buffer,
    hierarchy.groupX.buffer,
    hierarchy.groupY.buffer,
    hierarchy.start.buffer,
    hierarchy.leaves.buffer,
    hierarchy.linkA.buffer,
    hierarchy.linkB.buffer,
    hierarchy.linkCount.buffer,
    hierarchy.linkLow.buffer,
    hierarchy.linkHigh.buffer,
    hierarchy.incident.buffer,
    hierarchy.incidentStart.buffer,
  ]
}
