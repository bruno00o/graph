import { containerShape, type EdgeColumns, type NodeColumns } from '../core/columns'
import type { EdgePaths } from '../core/edge-paths'
import type { GraphModel } from '../core/graph-model'
import type { Hierarchy } from '../core/hierarchy'
import { halfWidthOf, shapeExtent } from '../core/node-shape'
import { type PositionReader, Positions } from '../core/positions'
import type { Projection } from '../core/projection'
import { isDrawn } from '../core/shape-engine'
import type { ShapeStore } from '../core/shape-store'
import type { TiltWaypointBox } from '../core/tilt-engine'
import type { Bounds } from '../core/view'
import type { Key } from '../types'
import { ContainerBoxes } from './containers'
import type { FitKeys } from './view-control'

export function nodeBounds(
  nodes: NodeColumns,
  containers: ContainerBoxes | null,
  positions: Positions,
  indices: Iterable<number> | null,
  reader: PositionReader,
): Bounds | null {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  const include = (index: number) => {
    if (nodes.alive[index] !== 1) return
    if (nodes.shape[index] === containerShape) {
      if (!containers) return
      const box = containers.bounds(index, positions)
      minX = Math.min(minX, box.minX)
      minY = Math.min(minY, box.minY)
      maxX = Math.max(maxX, box.maxX)
      maxY = Math.max(maxY, box.maxY)
      return
    }
    const radius = nodes.screenUnits[index] === 1 ? 0 : (nodes.size[index] ?? 0) / 2
    const wide = nodes.screenUnits[index] === 1 ? 0 : halfWidthOf(nodes, index)
    const x = reader.x(index)
    const y = reader.y(index)
    const { side, top, bottom } = shapeExtent(nodes.shape[index])
    minX = Math.min(minX, x - wide * side)
    minY = Math.min(minY, y - radius * top)
    maxX = Math.max(maxX, x + wide * side)
    maxY = Math.max(maxY, y + radius * bottom)
  }
  if (indices) {
    for (const index of indices) include(index)
  } else {
    for (let index = 0; index < nodes.capacity; index++) include(index)
  }
  return maxX < minX ? null : { minX, minY, maxX, maxY }
}

export function fitIndices(
  keys: FitKeys | null,
  model: GraphModel,
  projection: Projection,
  edges: EdgeColumns,
  representatives = true,
): number[] | null {
  if (!keys) return null
  const hierarchy = projection.hierarchy
  const indices: number[] = []
  const add = (index: number) => {
    if (index >= 0) {
      indices.push(projection.active && representatives ? hierarchy.representative(index) : index)
    }
  }
  for (const key of keys.nodes) add(model.node(key)?.index ?? -1)
  for (const key of keys.edges) {
    const index = projection.edgeIndexOf(key)
    if (index >= 0 && edges.alive[index] === 1) {
      add(edges.source[index] ?? -1)
      add(edges.target[index] ?? -1)
      continue
    }
    const ends = model.endpoints(key)
    if (!ends) continue
    add(model.node(ends.source)?.index ?? -1)
    add(model.node(ends.target)?.index ?? -1)
  }
  return indices
}

export function withWaypoints(
  box: Bounds | null,
  keys: FitKeys | null,
  projection: Projection,
  edges: EdgeColumns,
  paths: EdgePaths,
  reader: PositionReader,
  tilted = false,
): Bounds | null {
  const fixed = paths.fixed
  if (!fixed || fixed.edges === 0 || (keys && keys.edges.length === 0)) return box
  let minX = box?.minX ?? Number.POSITIVE_INFINITY
  let minY = box?.minY ?? Number.POSITIVE_INFINITY
  let maxX = box?.maxX ?? Number.NEGATIVE_INFINITY
  let maxY = box?.maxY ?? Number.NEGATIVE_INFINITY
  const area = new Float64Array(4)
  const include = (index: number) => {
    if (index < 0 || edges.alive[index] !== 1 || (tilted && paths.crosses(index))) return
    const from = reader.x(edges.source[index] ?? 0)
    const to = reader.x(edges.target[index] ?? 0)
    if (!paths.fixedBounds(index, from, to, area)) return
    minX = Math.min(minX, area[0] ?? 0)
    minY = Math.min(minY, area[1] ?? 0)
    maxX = Math.max(maxX, area[2] ?? 0)
    maxY = Math.max(maxY, area[3] ?? 0)
  }
  if (keys) {
    for (const key of keys.edges) include(projection.edgeIndexOf(key))
  } else {
    const last = Math.min(edges.capacity, fixed.capacity)
    for (let index = 0; index < last; index++) {
      if ((fixed.count[index] ?? 0) > 0) include(index)
    }
  }
  return maxX < minX ? box : { minX, minY, maxX, maxY }
}

export function waypointBoxes(
  nodes: NodeColumns,
  edges: EdgeColumns,
  paths: EdgePaths,
  reader: PositionReader,
  tilted: boolean,
): TiltWaypointBox[] | null {
  const fixed = paths.fixed
  if (!fixed || fixed.edges === 0) return null
  const boxes: TiltWaypointBox[] = []
  const area = new Float64Array(4)
  const last = Math.min(edges.capacity, fixed.capacity)
  for (let index = 0; index < last; index++) {
    if (edges.alive[index] !== 1 || (fixed.count[index] ?? 0) === 0) continue
    if (tilted && paths.crosses(index)) continue
    const source = edges.source[index] ?? 0
    const target = edges.target[index] ?? 0
    if (!paths.fixedBounds(index, reader.x(source), reader.x(target), area)) continue
    boxes.push({
      source: nodes.slot[source] ?? -1,
      target: nodes.slot[target] ?? -1,
      bounds: {
        minX: area[0] ?? 0,
        minY: area[1] ?? 0,
        maxX: area[2] ?? 0,
        maxY: area[3] ?? 0,
      },
    })
  }
  return boxes.length > 0 ? boxes : null
}

export function withShapes(
  box: Bounds | null,
  keys: FitKeys | null,
  shapes: ShapeStore,
  indexOf: (key: Key) => number,
  reader: Pick<PositionReader, 'x' | 'y'>,
): Bounds | null {
  if (!shapes.any || (keys && keys.shapes.length === 0)) return box
  let minX = box?.minX ?? Number.POSITIVE_INFINITY
  let minY = box?.minY ?? Number.POSITIVE_INFINITY
  let maxX = box?.maxX ?? Number.NEGATIVE_INFINITY
  let maxY = box?.maxY ?? Number.NEGATIVE_INFINITY
  const pins = shapes.pinNode
  const include = (index: number) => {
    const geometry = index >= 0 && shapes.alive[index] === 1 ? shapes.geometry[index] : null
    if (!isDrawn(geometry)) return
    const node = pins?.[index] ?? -1
    if (node < -1) return
    const x = node >= 0 ? reader.x(node) : 0
    const y = node >= 0 ? reader.y(node) : 0
    minX = Math.min(minX, geometry.minX + x)
    minY = Math.min(minY, geometry.minY + y)
    maxX = Math.max(maxX, geometry.maxX + x)
    maxY = Math.max(maxY, geometry.maxY + y)
  }
  if (keys) {
    for (const key of keys.shapes) include(indexOf(key))
  } else {
    for (let index = 0; index < shapes.capacity; index++) include(index)
  }
  return maxX < minX ? box : { minX, minY, maxX, maxY }
}

export function movedReader(
  settled: PositionReader,
  indices: readonly number[],
  to: readonly number[],
): Pick<PositionReader, 'x' | 'y'> {
  const at = new Map<number, number>()
  indices.forEach((index, i) => {
    at.set(index, i)
  })
  return {
    x: (index) => {
      const i = at.get(index)
      return i === undefined ? settled.x(index) : (to[i * 2] ?? 0)
    },
    y: (index) => {
      const i = at.get(index)
      return i === undefined ? settled.y(index) : (to[i * 2 + 1] ?? 0)
    },
  }
}

export function containersAfter(
  nodes: NodeColumns,
  hierarchy: Hierarchy,
  containers: ReadonlySet<number>,
  reader: Pick<PositionReader, 'x' | 'y'>,
  zoom: number,
): (index: number) => Bounds {
  const positions = new Positions()
  let boxes: ContainerBoxes | null = null
  const measure = (): ContainerBoxes => {
    for (let index = 0; index < nodes.capacity; index++) {
      if (nodes.alive[index] === 1) positions.set(index, reader.x(index), reader.y(index))
    }
    const measured = new ContainerBoxes()
    measured.sync(containers, 0, hierarchy, nodes, positions, 0, zoom)
    return measured
  }
  return (index) => {
    boxes ??= measure()
    return boxes.bounds(index, positions)
  }
}

export function boundsAfter(
  nodes: NodeColumns,
  hierarchy: Hierarchy,
  containers: ReadonlySet<number>,
  reader: () => PositionReader,
  indices: readonly number[],
  to: readonly number[],
  framed: readonly number[] | null,
  zoom: number,
): Bounds | null {
  const moving = new Uint8Array(nodes.capacity)
  for (const index of indices) moving[index] = 1
  let chosen: Uint8Array | null = null
  if (framed) {
    const marked = new Uint8Array(nodes.capacity)
    const mark = (index: number) => {
      marked[index] = 1
    }
    for (const index of framed) {
      mark(index)
      if (nodes.shape[index] === containerShape) hierarchy.forEachDescendant(index, mark)
    }
    chosen = marked
  }
  const settled = reader()
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  const include = (index: number, x: number, y: number) => {
    if (nodes.shape[index] === containerShape || (chosen && chosen[index] !== 1)) return
    const { side, top, bottom } = shapeExtent(nodes.shape[index])
    const radius = nodes.screenUnits[index] === 1 ? 0 : (nodes.size[index] ?? 0) / 2
    let wide = nodes.screenUnits[index] === 1 ? 0 : halfWidthOf(nodes, index) * side
    let above = radius * top
    let below = radius * bottom
    for (let at = hierarchy.parent[index] ?? -1; at >= 0; at = hierarchy.parent[at] ?? -1) {
      if (nodes.shape[at] !== containerShape) continue
      wide += nodes.padding[at] ?? 0
      above += nodes.padding[at] ?? 0
      below += nodes.padding[at] ?? 0
    }
    minX = Math.min(minX, x - wide)
    minY = Math.min(minY, y - above)
    maxX = Math.max(maxX, x + wide)
    maxY = Math.max(maxY, y + below)
  }
  for (let index = 0; index < nodes.capacity; index++) {
    if (nodes.alive[index] === 1 && moving[index] !== 1)
      include(index, settled.x(index), settled.y(index))
  }
  indices.forEach((index, i) => {
    include(index, to[i * 2] ?? 0, to[i * 2 + 1] ?? 0)
  })
  if (containers.size > 0) {
    const moved = movedReader(settled, indices, to)
    const boxAfter = containersAfter(nodes, hierarchy, containers, moved, zoom)
    for (const index of containers) {
      if (nodes.alive[index] !== 1 || (chosen && chosen[index] !== 1)) continue
      const box = boxAfter(index)
      minX = Math.min(minX, box.minX)
      minY = Math.min(minY, box.minY)
      maxX = Math.max(maxX, box.maxX)
      maxY = Math.max(maxY, box.maxY)
    }
  }
  return maxX < minX ? null : { minX, minY, maxX, maxY }
}
