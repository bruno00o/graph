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
import { worldUnit } from '../core/node-shape'
import type { PositionReader } from '../core/positions'
import type { Key, LayoutGraph, LayoutGroups, LayoutWork } from '../types'

const circle = 2

function labelSpace(
  nodes: NodeColumns,
  order: readonly number[],
  measure: TextWidth,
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
    space ??= new Float32Array(nodes.capacity * 4)
    const side =
      placement === placementCodes.top
        ? 0
        : placement === placementCodes.right
          ? 1
          : placement === placementCodes.bottom
            ? 2
            : 3
    space[index * 4 + side] =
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
): LayoutGroups | undefined {
  const { indices, hierarchy, measure } = containers
  if (indices.size === 0) return undefined
  const capacity = alive.length
  const parent = new Int32Array(capacity).fill(-1)
  const holder = (index: number): number => {
    const above = hierarchy.parent[index] ?? -1
    return above >= 0 && indices.has(above) ? above : -1
  }
  for (let index = 0; index < capacity; index++) {
    if (alive[index] === 1 || indices.has(index)) parent[index] = holder(index)
  }
  const order: number[] = []
  for (const index of indices) if (parent[index] === -1) order.push(index)
  for (let at = 0; at < order.length; at++) {
    const index = order[at] ?? 0
    for (
      let child = hierarchy.firstChild[index] ?? -1;
      child >= 0;
      child = hierarchy.nextSibling[child] ?? -1
    ) {
      if (indices.has(child)) order.push(child)
    }
  }
  const padding = new Float32Array(capacity)
  const round = new Uint8Array(capacity)
  for (const index of order) {
    padding[index] = nodes.padding[index] ?? 0
    round[index] = nodes.container[index] === circle ? 1 : 0
  }
  const space = labelSpace(nodes, order, measure)
  return {
    order: Uint32Array.from(order),
    parent,
    padding,
    circle: round,
    ...(space ? { labelSpace: space } : {}),
  }
}

function extentsOf(
  nodes: NodeColumns,
  alive: Uint8Array,
  capacity: number,
  zoom: number,
): Float32Array {
  const extents = new Float32Array(capacity * 2)
  for (let index = 0; index < capacity; index++) {
    if (alive[index] !== 1) continue
    const unit = worldUnit(nodes, index, zoom)
    const halfHeight = ((nodes.size[index] ?? 0) / 2) * unit
    extents[index * 2] =
      nodes.shape[index] === boxShape ? ((nodes.width[index] ?? 0) / 2) * unit : halfHeight
    extents[index * 2 + 1] = halfHeight
  }
  return extents
}

function heldContainers(alive: Uint8Array, containers: LayoutContainers): LayoutContainers {
  const { indices, hierarchy, measure } = containers
  const held = new Set<number>()
  for (let index = 0; index < alive.length; index++) {
    if (alive[index] !== 1) continue
    for (let above = hierarchy.parent[index] ?? -1; above >= 0 && !held.has(above); ) {
      if (indices.has(above)) held.add(above)
      above = hierarchy.parent[above] ?? -1
    }
  }
  return { indices: held, hierarchy, measure }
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
  const mobile = new Uint8Array(capacity)
  const xy = new Float32Array(capacity * 2)
  const radius = new Float32Array(capacity)
  let extents: Float32Array | null = null
  for (let index = 0; index < capacity; index++) {
    if (alive[index] !== 1) continue
    xy[index * 2] = positions.x(index)
    xy[index * 2 + 1] = positions.y(index)
    const unit = worldUnit(nodes, index, zoom)
    const halfHeight = ((nodes.size[index] ?? 0) / 2) * unit
    if (nodes.shape[index] === boxShape) {
      const halfWidth = ((nodes.width[index] ?? 0) / 2) * unit
      extents ??= extentsOf(nodes, alive, capacity, zoom)
      radius[index] = Math.hypot(halfWidth, halfHeight)
    } else {
      radius[index] = halfHeight
    }
    const tracked = !Number.isNaN(positions.source[index * 2] ?? Number.NaN)
    if (!tracked && movable(index)) mobile[index] = 1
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
    const source = edges.source[index] ?? 0
    const target = edges.target[index] ?? 0
    pairs[at] = source
    pairs[at + 1] = target
    if (origin) origin[at / 2] = index
    at += 2
  }
  const keys = nodes.keys.slice(0, capacity)
  const held = containers && scope ? heldContainers(alive, containers) : containers
  const groups = held ? groupsOf(nodes, alive, held) : undefined
  return withFinitePositions({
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
    datum: (index) => {
      const key = keys[index]
      return key === undefined || present[index] !== 1 ? undefined : datum(key)
    },
    ...(origin && edgeDatum ? { edgeDatum: (edge: number) => edgeDatum(origin[edge] ?? 0) } : {}),
  })
}
