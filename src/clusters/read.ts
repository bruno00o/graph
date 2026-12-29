import { edgeKept, nodeKept, type Sight } from '../core/visibility'
import type { GraphInternals } from '../host/internals'
import type { Key } from '../types'

export interface Reading {
  readonly keys: Key[]
  readonly index: Int32Array
  readonly x: Float64Array
  readonly y: Float64Array
  readonly weight: Float64Array | null
  readonly edgeKeys: Key[]
  readonly source: Int32Array
  readonly target: Int32Array
  readonly ownerKeys: Key[]
  readonly ownerPoint: Int32Array
  readonly innerStart: Int32Array | null
  readonly innerKeys: Key[]
  readonly inner: Int32Array
  readonly innerWeight: Float64Array
}

export interface ReadPlan {
  readonly followed: Uint8Array
  readonly stacked: Uint8Array
  readonly edgeSlot: number
  readonly stacks: boolean
  readonly filter: ReadFilter | null
}

export interface ReadFilter {
  readonly sight: Sight
  keeps(key: Key): boolean
}

export interface GroupReads {
  children(key: Key): readonly Key[]
  parent(key: Key): Key | undefined
}

export function sightKey(internals: GraphInternals, stacks: () => boolean): string {
  const { time, layers, hide } = internals.sight()
  if (time === null && layers === null && hide === null) return ''
  const { nodes, edges } = internals.scene
  const others = hide !== null && (hide.otherNodes | hide.otherEdges) !== 0
  const window =
    time === null
      ? ''
      : stacks()
        ? time.serial
        : `${nodes.time.step(time)}:${edges.time.step(time)}`
  const masks = others ? `${hide.masks.nodeMaskVersion}:${hide.masks.edgeMaskVersion}` : ''
  return `${window},${layers?.serial ?? ''},${hide?.serial ?? ''},${masks}`
}

export type Steps<T> = Generator<undefined, T, unknown>

const chunk = 8192
const keyChunk = 1024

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

function* sameWeights(left: Float64Array | null, right: Float64Array | null): Steps<boolean> {
  if (left === null || right === null) return left === right
  return yield* sameNumbers(left, right)
}

export function* sameReading(left: Reading, right: Reading): Steps<boolean> {
  return (
    (yield* sameKeys(left.keys, right.keys)) &&
    (yield* sameNumbers(left.index, right.index)) &&
    (yield* sameNumbers(left.x, right.x)) &&
    (yield* sameNumbers(left.y, right.y)) &&
    (yield* sameWeights(left.weight, right.weight)) &&
    (yield* sameKeys(left.edgeKeys, right.edgeKeys)) &&
    (yield* sameNumbers(left.source, right.source)) &&
    (yield* sameNumbers(left.target, right.target)) &&
    (yield* sameKeys(left.ownerKeys, right.ownerKeys)) &&
    (yield* sameNumbers(left.ownerPoint, right.ownerPoint)) &&
    (yield* sameNumbers(left.innerWeight, right.innerWeight))
  )
}

function countOf(datum: unknown): number {
  const count =
    typeof datum === 'object' && datum !== null ? (datum as { count?: unknown }).count : undefined
  return typeof count === 'number' && count >= 1 && Number.isFinite(count) ? Math.floor(count) : 1
}

function* readKept(
  internals: GraphInternals,
  plan: ReadPlan,
  filter: ReadFilter,
  capacity: number,
): Steps<Map<number, number>> {
  const kept = new Map<number, number>()
  let read = 0
  for (let at = 0; at < capacity; at++) {
    const { nodes } = internals.scene
    if (nodes.alive[at] === 1 && plan.stacked[nodes.slot[at] ?? 0] === 1) {
      const datum = internals.datum('nodes', at) as { readonly keys?: readonly Key[] } | undefined
      const keys = datum?.keys ?? []
      let count = 0
      for (const key of keys) {
        if (filter.keeps(key)) count++
        if (++read % keyChunk === 0) yield
      }
      kept.set(at, count)
    }
    if ((at & (chunk - 1)) === chunk - 1) yield
  }
  return kept
}

function massOf(
  internals: GraphInternals,
  plan: ReadPlan,
  kept: ReadonlyMap<number, number> | null,
  at: number,
): number {
  const { nodes } = internals.scene
  const { filter } = plan
  const stacked = plan.stacked[nodes.slot[at] ?? 0] === 1
  if (filter !== null && nodes.container[at] === 0 && !nodeKept(nodes, at, filter.sight)) return 0
  if (!stacked) return 1
  return kept === null ? countOf(internals.datum('nodes', at)) : (kept.get(at) ?? 0)
}

function depthOf(groups: GroupReads, key: Key, limit: number): number {
  let depth = 0
  let at: Key | undefined = groups.parent(key)
  while (at !== undefined && depth < limit) {
    depth++
    at = groups.parent(at)
  }
  return depth
}

interface Piles {
  readonly owner: Int32Array
  readonly members: Map<number, number[]>
}

function* readPiles(
  internals: GraphInternals,
  plan: ReadPlan,
  groups: GroupReads,
  capacity: number,
): Steps<Piles> {
  const owner = new Int32Array(capacity).fill(-1)
  const members = new Map<number, number[]>()
  const found: number[] = []
  for (let begin = 0; begin < capacity; begin += chunk) {
    const { nodes } = internals.scene
    const end = Math.min(capacity, begin + chunk, nodes.capacity)
    for (let at = begin; at < end; at++) {
      if (nodes.alive[at] !== 1 || nodes.container[at] === 0) continue
      if (plan.stacked[nodes.slot[at] ?? 0] === 1 && nodes.keys[at] !== undefined) found.push(at)
    }
    yield
  }
  if (found.length === 0) return { owner, members }
  const keys = internals.scene.nodes.keys
  const depth = new Map<number, number>()
  for (const at of found) depth.set(at, depthOf(groups, keys[at] as Key, capacity))
  found.sort((left, right) => (depth.get(left) ?? 0) - (depth.get(right) ?? 0) || left - right)
  let walked = 0
  for (const pile of found) {
    if ((owner[pile] ?? -1) >= 0) continue
    const list: number[] = []
    const stack: Key[] = [keys[pile] as Key]
    while (stack.length > 0) {
      const parent = stack.pop() as Key
      for (const child of groups.children(parent)) {
        const at = internals.indexOf('nodes', child)
        const { nodes } = internals.scene
        if (at < 0 || nodes.alive[at] !== 1 || (owner[at] ?? -1) >= 0 || at === pile) continue
        owner[at] = pile
        list.push(at)
        if (nodes.container[at] !== 0) stack.push(child)
        if (++walked % chunk === 0) yield
      }
    }
    members.set(pile, list)
  }
  return { owner, members }
}

export function* readScene(
  internals: GraphInternals,
  plan: ReadPlan,
  groups: GroupReads,
): Steps<Reading> {
  const capacity = internals.scene.nodes.capacity
  const piles = plan.stacks ? yield* readPiles(internals, plan, groups, capacity) : null
  const { filter } = plan
  const kept =
    filter !== null && plan.stacks ? yield* readKept(internals, plan, filter, capacity) : null
  const owner = piles?.owner ?? null
  const leafOf = new Int32Array(capacity).fill(-1)
  const index = new Int32Array(capacity)
  const x = new Float64Array(capacity)
  const y = new Float64Array(capacity)
  const weight = plan.stacks ? new Float64Array(capacity) : null
  const keys: Key[] = []
  const pilePoints: number[] = []
  let heavy = false
  for (let begin = 0; begin < capacity; begin += chunk) {
    const { nodes } = internals.scene
    const positions = internals.positions
    const end = Math.min(capacity, begin + chunk, nodes.capacity)
    for (let at = begin; at < end; at++) {
      if (nodes.alive[at] !== 1 || plan.followed[nodes.slot[at] ?? 0] !== 1) continue
      const stacked = plan.stacked[nodes.slot[at] ?? 0] === 1
      if (nodes.container[at] !== 0 && !stacked) continue
      if (owner !== null && (owner[at] ?? -1) >= 0) continue
      const key = nodes.keys[at]
      if (key === undefined) continue
      const mass = stacked || filter !== null ? massOf(internals, plan, kept, at) : 1
      if (mass === 0) continue
      const leaf = keys.length
      leafOf[at] = leaf
      keys.push(key)
      index[leaf] = at
      if (weight !== null) {
        weight[leaf] = mass
        if (mass !== 1) heavy = true
      }
      if (nodes.container[at] !== 0) {
        pilePoints.push(leaf)
        let sumX = 0
        let sumY = 0
        let placed = 0
        for (const member of piles?.members.get(at) ?? []) {
          if (nodes.container[member] !== 0 || positions.placed[member] !== 1) continue
          const part = massOf(internals, plan, kept, member)
          sumX += internals.baseX(member) * part
          sumY += internals.baseY(member) * part
          placed += part
        }
        x[leaf] = placed > 0 ? sumX / placed : Number.NaN
        y[leaf] = placed > 0 ? sumY / placed : Number.NaN
        continue
      }
      const placed = positions.placed[at] === 1
      x[leaf] = placed ? internals.baseX(at) : Number.NaN
      y[leaf] = placed ? internals.baseY(at) : Number.NaN
    }
    yield
  }
  const count = keys.length
  const ownerKeys: Key[] = []
  const ownerPoints: number[] = []
  const innerKeys: Key[] = []
  const inner: number[] = []
  const innerWeight: number[] = []
  let innerStart: Int32Array | null = null
  if (piles !== null && pilePoints.length > 0) {
    innerStart = new Int32Array(count + 1)
    const sceneKeys = internals.scene.nodes.keys
    const container = internals.scene.nodes.container
    let next = 0
    for (const leaf of pilePoints) {
      for (let point = next; point <= leaf; point++) innerStart[point] = inner.length
      next = leaf + 1
      const pile = index[leaf] ?? 0
      for (const member of piles.members.get(pile) ?? []) {
        const key = sceneKeys[member]
        if (key === undefined) continue
        leafOf[member] = leaf
        ownerKeys.push(key)
        ownerPoints.push(leaf)
        if (container[member] !== 0) continue
        innerKeys.push(key)
        inner.push(member)
        innerWeight.push(massOf(internals, plan, kept, member))
      }
    }
    for (let point = next; point <= count; point++) innerStart[point] = inner.length
    yield
  }
  const edgeKeys: Key[] = []
  let source = new Int32Array(0)
  let target = new Int32Array(0)
  const edgeSlot = plan.edgeSlot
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
        if (filter !== null && !edgeKept(internals.scene.nodes, edges, at, filter.sight)) continue
        const edge = edgeKeys.length
        edgeKeys.push(key)
        source[edge] = from
        target[edge] = to
      }
      yield
    }
  }
  return {
    keys,
    index: index.slice(0, count),
    x: x.slice(0, count),
    y: y.slice(0, count),
    weight: weight !== null && heavy ? weight.slice(0, count) : null,
    edgeKeys,
    source: source.slice(0, edgeKeys.length),
    target: target.slice(0, edgeKeys.length),
    ownerKeys,
    ownerPoint: Int32Array.from(ownerPoints),
    innerStart,
    innerKeys,
    inner: Int32Array.from(inner),
    innerWeight: Float64Array.from(innerWeight),
  }
}
