import {
  boxShape,
  containerShape,
  type EdgeColumns,
  type NodeColumns,
  noColor,
  placementCodes,
} from '../core/columns'
import { withFinitePositions } from '../core/finite-positions'
import type { Hierarchy } from '../core/hierarchy'
import {
  atlasFontSize,
  labelGap,
  lineHeight,
  nodeLabelSize,
  plateDrop,
  platePadX,
  secondaryFactor,
} from '../core/label-metrics'
import { labelWidth, primaryWeight, type TextWidth } from '../core/label-width'
import { type SlotIndexed, slotIndices } from '../core/layout-slots'
import { shapeExtent, worldUnit } from '../core/node-shape'
import type { PositionReader } from '../core/positions'
import type { Key, LayoutGraph, LayoutGroups, LayoutWork } from '../types'

const circle = 2

function labelSpace(
  nodes: NodeColumns,
  order: readonly number[],
  measure: TextWidth,
  slots: number,
  at: (index: number) => number,
): Float32Array | undefined {
  let space: Float32Array | undefined
  for (const index of order) {
    const label = nodes.label[index]
    const placement = nodes.labelPlacement[index] ?? placementCodes.top
    if (!label || placement === placementCodes.center) continue
    const size = nodes.labelSize[index] || nodeLabelSize
    const lines = label.split('\n')
    const secondary = nodes.secondary[index]?.split('\n') ?? []
    const gap = labelGap + (nodes.outlineWidth[index] ?? 0)
    const plated = (nodes.labelBackground[index] ?? noColor) !== noColor
    const drop = plated ? (plateDrop * size) / atlasFontSize : 0
    const height = (lines.length + secondary.length * secondaryFactor) * lineHeight * size
    space ??= new Float32Array(slots * 4)
    const side =
      placement === placementCodes.top
        ? 0
        : placement === placementCodes.right
          ? 1
          : placement === placementCodes.bottom
            ? 2
            : 3
    space[at(index) * 4 + side] =
      gap +
      (side % 2 === 0
        ? height + drop
        : labelWidth(
            measure,
            label,
            nodes.secondary[index] ?? null,
            nodes.labelWeight[index] || primaryWeight,
            nodes.labelFont[index] ?? null,
            nodes.labelMaxWidth[index] ?? 0,
            size,
          ) + (plated ? 2 * platePadX * size : 0))
  }
  return space
}

export interface LayoutContainers {
  readonly indices: ReadonlySet<number>
  readonly hierarchy: Hierarchy
  readonly measure: TextWidth
}

function groupsOf(
  nodes: NodeColumns,
  alive: Uint8Array,
  containers: LayoutContainers,
  members: readonly number[] | null = null,
  local: ReadonlyMap<number, number> | null = null,
): LayoutGroups | undefined {
  const { indices, hierarchy, measure } = containers
  if (indices.size === 0) return undefined
  const size = alive.length
  const at = local ? (index: number) => local.get(index) ?? 0 : (index: number) => index
  const parent = new Int32Array(size).fill(-1)
  const holder = (index: number): number => {
    const above = hierarchy.parent[index] ?? -1
    return above >= 0 && indices.has(above) ? above : -1
  }
  for (let slot = 0; slot < size; slot++) {
    const index = members ? (members[slot] ?? 0) : slot
    if (alive[slot] !== 1 && !indices.has(index)) continue
    const above = holder(index)
    parent[slot] = above < 0 ? -1 : at(above)
  }
  const order: number[] = []
  for (const index of indices) if (holder(index) === -1) order.push(index)
  for (let next = 0; next < order.length; next++) {
    const index = order[next] ?? 0
    for (
      let child = hierarchy.firstChild[index] ?? -1;
      child >= 0;
      child = hierarchy.nextSibling[child] ?? -1
    ) {
      if (indices.has(child)) order.push(child)
    }
  }
  const padding = new Float32Array(size)
  const round = new Uint8Array(size)
  for (const index of order) {
    padding[at(index)] = nodes.padding[index] ?? 0
    round[at(index)] = nodes.container[index] === circle ? 1 : 0
  }
  const space = labelSpace(nodes, order, measure, size, at)
  return {
    order: Uint32Array.from(order, at),
    parent,
    padding,
    circle: round,
    ...(space ? { labelSpace: space } : {}),
  }
}

function extentsOf(
  nodes: NodeColumns,
  alive: Uint8Array,
  zoom: number,
  members: readonly number[] | null,
): Float32Array {
  const extents = new Float32Array(alive.length * 2)
  for (let slot = 0; slot < alive.length; slot++) {
    if (alive[slot] !== 1) continue
    const index = members ? (members[slot] ?? 0) : slot
    const unit = worldUnit(nodes, index, zoom)
    const halfHeight = ((nodes.size[index] ?? 0) / 2) * unit
    const { side, top } = shapeExtent(nodes.shape[index])
    extents[slot * 2] =
      nodes.shape[index] === boxShape ? ((nodes.width[index] ?? 0) / 2) * unit : halfHeight * side
    extents[slot * 2 + 1] = halfHeight * top
  }
  return extents
}

function hold(held: Set<number>, index: number, containers: LayoutContainers): void {
  const { indices, hierarchy } = containers
  for (let above = hierarchy.parent[index] ?? -1; above >= 0 && !held.has(above); ) {
    if (indices.has(above)) held.add(above)
    above = hierarchy.parent[above] ?? -1
  }
}

interface NodeReads {
  readonly nodes: NodeColumns
  readonly positions: PositionReader
  readonly zoom: number
  readonly movable: (index: number) => boolean
  readonly datum: (key: Key) => unknown
  readonly work: LayoutWork | undefined
}

function assemble(
  reads: NodeReads,
  present: Uint8Array,
  alive: Uint8Array,
  members: readonly number[] | null,
  groups: LayoutGroups | undefined,
  pairs: Uint32Array,
  origin: Uint32Array | null,
  edgeDatum: ((index: number) => unknown) | undefined,
): LayoutGraph {
  const { nodes, positions, zoom, movable, datum, work } = reads
  const capacity = alive.length
  const mobile = new Uint8Array(capacity)
  const xy = new Float32Array(capacity * 2)
  const radius = new Float32Array(capacity)
  let extents: Float32Array | null = null
  for (let slot = 0; slot < capacity; slot++) {
    if (alive[slot] !== 1) continue
    const index = members ? (members[slot] ?? 0) : slot
    xy[slot * 2] = positions.x(index)
    xy[slot * 2 + 1] = positions.y(index)
    const unit = worldUnit(nodes, index, zoom)
    const halfHeight = ((nodes.size[index] ?? 0) / 2) * unit
    if (nodes.shape[index] === boxShape) {
      const halfWidth = ((nodes.width[index] ?? 0) / 2) * unit
      extents ??= extentsOf(nodes, alive, zoom, members)
      radius[slot] = Math.hypot(halfWidth, halfHeight)
    } else {
      radius[slot] = halfHeight * shapeExtent(nodes.shape[index]).top
    }
    const tracked = !Number.isNaN(positions.source[index * 2] ?? Number.NaN)
    if (!tracked && movable(index)) mobile[slot] = 1
  }
  const keys = members ? members.map((index) => nodes.keys[index]) : nodes.keys.slice(0, capacity)
  const graph: LayoutGraph & SlotIndexed = {
    capacity,
    alive,
    movable: mobile,
    xy,
    radius,
    ...(extents ? { extents } : {}),
    edges: pairs,
    ...(groups ? { groups } : {}),
    keys,
    ...(work ? { work } : {}),
    datum: (slot) => {
      const key = keys[slot]
      return key === undefined || present[slot] !== 1 ? undefined : datum(key)
    },
    ...(origin && edgeDatum ? { edgeDatum: (edge: number) => edgeDatum(origin[edge] ?? 0) } : {}),
    ...(members ? { [slotIndices]: Uint32Array.from(members) } : {}),
  }
  return withFinitePositions(graph)
}

export function layoutGraph(
  nodes: NodeColumns,
  edges: EdgeColumns,
  positions: PositionReader,
  zoom: number,
  movable: (index: number) => boolean,
  datum: (key: Key) => unknown,
  edgeDatum?: (index: number) => unknown,
  containers?: LayoutContainers,
  scope?: (index: number) => boolean,
  work?: LayoutWork,
): LayoutGraph {
  const capacity = nodes.capacity
  const present = nodes.alive.slice(0, capacity)
  const alive = present.slice()
  for (let index = 0; index < capacity; index++) {
    if (nodes.shape[index] === containerShape || (scope && !scope(index))) alive[index] = 0
  }
  const linked = (index: number): boolean => {
    if (edges.alive[index] !== 1) return false
    const source = edges.source[index] ?? 0
    const target = edges.target[index] ?? 0
    return source !== target && alive[source] === 1 && alive[target] === 1
  }
  let count = 0
  for (let index = 0; index < edges.capacity; index++) {
    if (linked(index)) count++
  }
  const pairs = new Uint32Array(count * 2)
  const origin = edgeDatum ? new Uint32Array(count) : null
  let at = 0
  for (let index = 0; index < edges.capacity; index++) {
    if (!linked(index)) continue
    pairs[at] = edges.source[index] ?? 0
    pairs[at + 1] = edges.target[index] ?? 0
    if (origin) origin[at / 2] = index
    at += 2
  }
  let held = containers
  if (containers && scope) {
    const indices = new Set<number>()
    for (let index = 0; index < capacity; index++) {
      if (alive[index] === 1) hold(indices, index, containers)
    }
    held = { ...containers, indices }
  }
  const groups = held ? groupsOf(nodes, alive, held) : undefined
  const reads = { nodes, positions, zoom, movable, datum, work }
  return assemble(reads, present, alive, null, groups, pairs, origin, edgeDatum)
}

export interface KeyedScope {
  readonly indices: Iterable<number>
  outgoing(index: number, visit: (edge: number) => void): void
}

export function keyedLayoutGraph(
  nodes: NodeColumns,
  edges: EdgeColumns,
  positions: PositionReader,
  zoom: number,
  movable: (index: number) => boolean,
  datum: (key: Key) => unknown,
  scope: KeyedScope,
  edgeDatum?: (index: number) => unknown,
  containers?: LayoutContainers,
  work?: LayoutWork,
): LayoutGraph {
  const inside: number[] = []
  for (const index of scope.indices) {
    if (nodes.alive[index] === 1 && nodes.shape[index] !== containerShape) inside.push(index)
  }
  inside.sort((a, b) => a - b)
  const indices = new Set<number>()
  if (containers) for (const index of inside) hold(indices, index, containers)
  const members = indices.size > 0 ? [...inside, ...indices].sort((a, b) => a - b) : inside
  const local = new Map<number, number>()
  for (let slot = 0; slot < members.length; slot++) local.set(members[slot] ?? 0, slot)
  const present = Uint8Array.from(members, (index) => nodes.alive[index] ?? 0)
  const alive = new Uint8Array(members.length)
  for (const index of inside) alive[local.get(index) ?? 0] = 1
  const found: number[] = []
  for (const index of inside) {
    scope.outgoing(index, (edge) => {
      if (edges.alive[edge] !== 1 || edges.source[edge] !== index) return
      const target = edges.target[edge] ?? index
      if (target !== index && alive[local.get(target) ?? -1] === 1) found.push(edge)
    })
  }
  found.sort((a, b) => a - b)
  const pairs: number[] = []
  const origins: number[] = []
  for (let at = 0; at < found.length; at++) {
    const edge = found[at] ?? 0
    if (at > 0 && found[at - 1] === edge) continue
    pairs.push(local.get(edges.source[edge] ?? 0) ?? 0, local.get(edges.target[edge] ?? 0) ?? 0)
    origins.push(edge)
  }
  const groups =
    containers && indices.size > 0
      ? groupsOf(nodes, alive, { ...containers, indices }, members, local)
      : undefined
  const reads = { nodes, positions, zoom, movable, datum, work }
  const origin = edgeDatum ? Uint32Array.from(origins) : null
  const edgePairs = Uint32Array.from(pairs)
  return assemble(reads, present, alive, members, groups, edgePairs, origin, edgeDatum)
}
