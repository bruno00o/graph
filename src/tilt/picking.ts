import { containerShape } from '../core/columns'
import {
  type Cubic,
  distanceToCubic,
  loopCurve,
  loopMinimum,
  loopReach,
  sampleCubic,
} from '../core/edge-curve'
import type { EdgePaths } from '../core/edge-paths'
import {
  loopShift,
  maxShapeReach,
  minimumNodeRadius,
  nodeDistance,
  nodeTrim,
  nodeUnit,
  trimsByAngle,
  worldLength,
} from '../core/node-shape'
import type { PickHit, PickIndex, PickSource } from '../core/pick-index'
import type { TiltPick } from '../core/tilt-engine'
import { edgeHalfHidden, edgeShown, nodeShown, type Sight } from '../core/visibility'
import type { EdgeEnd } from '../types'
import { tiltNodeHeight } from './layout'

export type PickTilt = TiltPick

interface TiltCandidate {
  readonly kind: 'node' | 'edge'
  readonly index: number
  readonly plane: number
  readonly raised: boolean
  readonly order: number
  readonly distance: number
}

const minimumPickRadius = 2
const shapeSlack = 0.5
const pickSegments = 16
const indexSegments = 8

function pickable(source: PickSource, index: number): boolean {
  return source.nodes.alive[index] === 1 && source.nodes.shape[index] !== containerShape
}

function straightened(source: PickSource, index: number): boolean {
  return (source.paths?.count(index) ?? 0) > 1 || source.edges.geodesic[index] === 1
}

function distanceToPolyline(points: Float64Array, count: number, x: number, y: number): number {
  let best = Number.POSITIVE_INFINITY
  for (let k = 0; k + 1 < count; k++) {
    const ax = points[k * 2] ?? 0
    const ay = points[k * 2 + 1] ?? 0
    const dx = (points[k * 2 + 2] ?? 0) - ax
    const dy = (points[k * 2 + 3] ?? 0) - ay
    const squared = dx * dx + dy * dy
    const t = squared > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / squared)) : 0
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t))
  }
  return best
}

let polylineScratch: Float64Array = new Float64Array(0)

function scratchLine(paths: EdgePaths): Float64Array {
  const longest = paths.longest * 2
  if (polylineScratch.length < longest) polylineScratch = new Float64Array(longest)
  return polylineScratch
}

interface EdgeClasses {
  readonly bents: number[]
  readonly fixed: number[]
  readonly crossing: number[]
  readonly straightened: number[]
}

interface ClassesEntry {
  readonly sceneVersion: number
  readonly pathsVersion: number
  readonly classes: EdgeClasses
}

const classesCache = new WeakMap<PickIndex, ClassesEntry>()

function classifyEdges(source: PickSource): EdgeClasses {
  const { edges } = source
  const bents: number[] = []
  const fixed: number[] = []
  const crossing: number[] = []
  const straight: number[] = []
  for (let index = 0; index < edges.capacity; index++) {
    if (edges.alive[index] !== 1) continue
    if (edges.source[index] === edges.target[index]) continue
    if (source.paths?.isFixed(index)) (source.paths.crosses(index) ? crossing : fixed).push(index)
    else if ((edges.bend[index] ?? 0) !== 0) bents.push(index)
    else if (straightened(source, index)) straight.push(index)
  }
  return { bents, fixed, crossing, straightened: straight }
}

function edgeClasses(index: PickIndex, source: PickSource, tilt: TiltPick): EdgeClasses {
  const { sceneVersion, pathsVersion } = tilt
  if (sceneVersion === undefined || pathsVersion === undefined) return classifyEdges(source)
  const cached = classesCache.get(index)
  if (cached && cached.sceneVersion === sceneVersion && cached.pathsVersion === pathsVersion) {
    return cached.classes
  }
  const classes = classifyEdges(source)
  classesCache.set(index, { sceneVersion, pathsVersion, classes })
  return classes
}

function preferred(
  candidate: TiltCandidate,
  current: TiltCandidate | null,
  stacked: boolean,
): boolean {
  if (!current) return true
  if (candidate.raised !== current.raised) return candidate.raised
  if (stacked && candidate.plane !== current.plane) return candidate.plane > current.plane
  if (candidate.kind !== current.kind) return candidate.kind === 'node'
  if (candidate.kind === 'node') return candidate.order > current.order
  if (candidate.distance !== current.distance) return candidate.distance < current.distance
  return candidate.order > current.order
}

function trimPx(
  source: PickSource,
  index: number,
  zoom: number,
  dirx: number,
  diry: number,
  length: number,
): number {
  if (trimsByAngle(source.nodes, index) && length > 0) {
    return nodeTrim(source.nodes, index, zoom, dirx, diry)
  }
  const size = (source.nodes.size[index] ?? 0) / 2
  return Math.max(worldLength(source.nodes, index, size, zoom) * zoom, minimumNodeRadius)
}

function radiusPx(
  source: PickSource,
  index: number,
  zoom: number,
  dirx: number,
  diry: number,
  length: number,
): number {
  if (trimsByAngle(source.nodes, index)) {
    return Math.max(trimPx(source, index, zoom, dirx, diry, length), minimumPickRadius)
  }
  const size = (source.nodes.size[index] ?? 0) / 2
  return Math.max(worldLength(source.nodes, index, size, zoom) * zoom, minimumPickRadius)
}

function parallelPx(source: PickSource, index: number, tilt: TiltPick): Cubic {
  const { edges, positions, nodes } = source
  const { layout, projection } = tilt
  const from = edges.source[index] ?? 0
  const to = edges.target[index] ?? 0
  const a = projection.screen(
    { x: positions.x(from), y: positions.y(from) },
    { x: 0, y: 0 },
    tiltNodeHeight(layout, nodes.slot[from] ?? -1),
  )
  const d = projection.screen(
    { x: positions.x(to), y: positions.y(to) },
    { x: 0, y: 0 },
    tiltNodeHeight(layout, nodes.slot[to] ?? -1),
  )
  const dx = d.x - a.x
  const dy = d.y - a.y
  const length = Math.hypot(dx, dy)
  const sidex = length > 0 ? -dy / length : 0
  const sidey = length > 0 ? dx / length : 1
  const offset = 2 * (edges.bend[index] ?? 0) * length
  const controlx = (a.x + d.x) / 2 + sidex * offset
  const controll = (a.y + d.y) / 2 + sidey * offset
  return {
    ax: a.x,
    ay: a.y,
    bx: a.x + ((controlx - a.x) * 2) / 3,
    by: a.y + ((controll - a.y) * 2) / 3,
    cx: d.x + ((controlx - d.x) * 2) / 3,
    cy: d.y + ((controll - d.y) * 2) / 3,
    dx: d.x,
    dy: d.y,
  }
}

function loopPx(source: PickSource, index: number, tilt: TiltPick, zoom: number): Cubic {
  const node = source.edges.source[index] ?? 0
  const center = tilt.projection.screen(
    { x: source.positions.x(node), y: source.positions.y(node) },
    { x: 0, y: 0 },
    tiltNodeHeight(tilt.layout, source.nodes.slot[node] ?? -1),
  )
  const size = (source.nodes.size[node] ?? 0) / 2
  const radius = Math.max(size * nodeUnit(source.nodes, node, zoom), minimumNodeRadius)
  const reach = loopReach(radius, source.edges.bend[index] ?? 0, loopMinimum)
  const shift = loopShift(source.nodes, node, zoom)
  return loopCurve(center.x + shift, center.y, reach)
}

function endOfTilted(
  source: PickSource,
  index: number,
  x: number,
  y: number,
  tilt: TiltPick,
  zoom: number,
): EdgeEnd | null {
  const { edges, positions, nodes } = source
  const split = edges.ends?.split[index] ?? Number.NaN
  if (Number.isNaN(split)) return null
  const { layout, projection } = tilt
  const from = edges.source[index] ?? 0
  const to = edges.target[index] ?? 0
  const a = projection.screen(
    { x: positions.x(from), y: positions.y(from) },
    { x: 0, y: 0 },
    tiltNodeHeight(layout, nodes.slot[from] ?? -1),
  )
  const d = projection.screen(
    { x: positions.x(to), y: positions.y(to) },
    { x: 0, y: 0 },
    tiltNodeHeight(layout, nodes.slot[to] ?? -1),
  )
  const chordX = d.x - a.x
  const chordY = d.y - a.y
  const chord = Math.hypot(chordX, chordY)
  const dirx = chord > 0 ? chordX / chord : 0
  const diry = chord > 0 ? chordY / chord : 0
  const start = trimPx(source, from, zoom, dirx, diry, chord)
  const finish = trimPx(source, to, zoom, -dirx, -diry, chord)
  const points =
    from === to
      ? sampleCubic(loopPx(source, index, tilt, zoom), pickSegments)
      : (edges.bend[index] ?? 0) !== 0
        ? sampleCubic(parallelPx(source, index, tilt), indexSegments)
        : null
  let along = 0
  let total = 0
  if (!points) {
    total = chord
    along = total > 0 ? ((x - a.x) * chordX + (y - a.y) * chordY) / total : 0
  } else {
    let best = Number.POSITIVE_INFINITY
    for (let at = 0; at + 3 < points.length; at += 2) {
      const ax = points[at] ?? 0
      const ay = points[at + 1] ?? 0
      const dx = (points[at + 2] ?? 0) - ax
      const dy = (points[at + 3] ?? 0) - ay
      const length = Math.hypot(dx, dy)
      const t =
        length > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length ** 2)) : 0
      const distance = Math.hypot(x - ax - dx * t, y - ay - dy * t)
      if (distance < best) {
        best = distance
        along = total + length * t
      }
      total += length
    }
  }
  const visible = total - start - finish
  const share = visible > 0 ? (along - start) / visible : 0.5
  return share < split ? 'source' : 'target'
}

export function pickTilted(
  index: PickIndex,
  source: PickSource,
  x: number,
  y: number,
  sight: Sight,
  tolerance: number,
  tilt: TiltPick,
): PickHit | null {
  const { nodes, edges, positions } = source
  const { layout, projection } = tilt
  const zoom = sight.zoom
  const raised = source.raised
  const stacked = projection.e !== 0
  const rowY = Math.hypot(projection.c, projection.d)
  const tanPitch = Math.abs(projection.e) / rowY
  const heightOf = (at: number): number => tiltNodeHeight(layout, nodes.slot[at] ?? -1)
  const planeSet = new Set<number>([0])
  layout.layerHeights.forEach((height) => {
    if (Number.isFinite(height)) planeSet.add(height)
  })
  layout.nodeHeights.forEach((height) => {
    if (Number.isFinite(height)) planeSet.add(height)
  })
  const planes = [...planeSet].sort((a, b) => b - a)
  const lowest = planes[planes.length - 1] ?? 0
  const screenReach = Math.max(
    index.screenRadius * nodes.sizeScales.most(zoom),
    minimumNodeRadius * maxShapeReach,
  )
  const nodeReach =
    (index.worldRadius * zoom +
      screenReach +
      index.outline * Math.SQRT2 +
      minimumPickRadius +
      shapeSlack) /
    rowY
  const edgeReach = (index.edgeHalfWidth + tolerance) / rowY
  const point = { x, y }
  const deprojected = { x: 0, y: 0 }
  const from = { x: 0, y: 0 }
  const pa = { x: 0, y: 0 }
  const pb = { x: 0, y: 0 }
  const halves = edges.ends && edges.ends.halvesCount > 0 ? edges.ends.halves : null
  const best: { current: TiltCandidate | null } = { current: null }
  const consider = (candidate: TiltCandidate): void => {
    if (preferred(candidate, best.current, stacked)) best.current = candidate
  }
  const considerEdge = (edge: number, plane: number, distance: number): void => {
    const width = edges.floors.drawn(edges.width[edge] ?? 0, edges.slot[edge] ?? 0, sight.zoom)
    if (distance > width / 2 + tolerance) return
    let end: EdgeEnd | null = null
    if (halves?.[edge] === 1) {
      end = endOfTilted(source, edge, x, y, tilt, zoom)
      if (end && edgeHalfHidden(edge, end, sight)) return
    }
    consider({
      kind: 'edge',
      index: edge,
      plane,
      raised: raised?.('edges', edge, end) ?? false,
      order: source.order('edges', edge, end),
      distance,
    })
  }
  const chord = (s: number, t: number, zs: number, zt: number): number => {
    from.x = positions.x(s)
    from.y = positions.y(s)
    projection.screen(from, pa, zs)
    from.x = positions.x(t)
    from.y = positions.y(t)
    projection.screen(from, pb, zt)
    const dx = pb.x - pa.x
    const dy = pb.y - pa.y
    const length = Math.hypot(dx, dy)
    if (length === 0) return -1
    const dirx = dx / length
    const diry = dy / length
    const along = (x - pa.x) * dirx + (y - pa.y) * diry
    if (
      along < radiusPx(source, s, zoom, dirx, diry, length) ||
      along > length - radiusPx(source, t, zoom, -dirx, -diry, length)
    ) {
      return -1
    }
    return Math.abs((x - pa.x) * diry - (y - pa.y) * dirx)
  }
  for (const z of planes) {
    projection.world(point, deprojected, z)
    const wx = deprojected.x
    const wy = deprojected.y
    index.aroundNodes(wx, wy, nodeReach, (node) => {
      if (heightOf(node) !== z || !pickable(source, node) || !nodeShown(nodes, node, sight)) {
        return
      }
      from.x = positions.x(node)
      from.y = positions.y(node)
      projection.screen(from, pa, z)
      const dx = x - pa.x
      const dy = y - pa.y
      const hit =
        Math.hypot(dx, dy) <= minimumPickRadius ||
        nodeDistance(nodes, node, dx, dy, nodeUnit(nodes, node, zoom)) <=
          Math.max(nodes.outlineWidth[node] ?? 0, 0) + shapeSlack
      if (!hit) return
      consider({
        kind: 'node',
        index: node,
        plane: z,
        raised: raised?.('nodes', node) ?? false,
        order: source.order('nodes', node),
        distance: 0,
      })
    })
    const reach = edgeReach + (z - lowest) * tanPitch
    const visit = (edge: number): void => {
      if (edges.alive[edge] !== 1 || !edgeShown(nodes, edges, edge, sight)) return
      const s = edges.source[edge] ?? 0
      const t = edges.target[edge] ?? 0
      if (s === t) return
      const zs = heightOf(s)
      const zt = heightOf(t)
      const plane = Math.max(zs, zt)
      if (plane !== z) return
      if (straightened(source, edge)) return
      if ((edges.bend[edge] ?? 0) !== 0) return
      const distance = chord(s, t, zs, zt)
      if (distance < 0) return
      considerEdge(edge, plane, distance)
    }
    index.aroundEdges(wx, wy, reach, visit)
  }
  const loop = (edge: number): void => {
    if (edges.alive[edge] !== 1 || !edgeShown(nodes, edges, edge, sight)) return
    considerEdge(
      edge,
      heightOf(edges.source[edge] ?? 0),
      distanceToCubic(loopPx(source, edge, tilt, zoom), x, y, pickSegments),
    )
  }
  index.visitLoops(loop)
  const bent = (edge: number): void => {
    if (edges.alive[edge] !== 1 || !edgeShown(nodes, edges, edge, sight)) return
    const s = edges.source[edge] ?? 0
    const t = edges.target[edge] ?? 0
    if (s === t) return
    const zs = heightOf(s)
    const zt = heightOf(t)
    considerEdge(
      edge,
      Math.max(zs, zt),
      distanceToCubic(parallelPx(source, edge, tilt), x, y, pickSegments),
    )
  }
  const straight = (edge: number): void => {
    if (edges.alive[edge] !== 1 || !edgeShown(nodes, edges, edge, sight)) return
    const s = edges.source[edge] ?? 0
    const t = edges.target[edge] ?? 0
    if (s === t) return
    const zs = heightOf(s)
    const zt = heightOf(t)
    const distance = chord(s, t, zs, zt)
    if (distance < 0) return
    considerEdge(edge, Math.max(zs, zt), distance)
  }
  const fixed = (edge: number): void => {
    if (edges.alive[edge] !== 1 || !edgeShown(nodes, edges, edge, sight)) return
    const s = edges.source[edge] ?? 0
    const t = edges.target[edge] ?? 0
    if (s === t) return
    const paths = source.paths
    if (!paths) return
    const zs = heightOf(s)
    const zt = heightOf(t)
    const plane = Math.max(zs, zt)
    const line = scratchLine(paths)
    const count = paths.polyline(edge, edges, positions, 1, line)
    for (let k = 0; k < count; k++) {
      from.x = line[k * 2] ?? 0
      from.y = line[k * 2 + 1] ?? 0
      projection.screen(from, pa, k === 0 ? zs : k === count - 1 ? zt : plane)
      line[k * 2] = pa.x
      line[k * 2 + 1] = pa.y
    }
    considerEdge(edge, plane, distanceToPolyline(line, count, x, y))
  }
  const classes = edgeClasses(index, source, tilt)
  for (const edge of classes.bents) bent(edge)
  for (const edge of classes.fixed) fixed(edge)
  for (const edge of classes.crossing) stacked ? straight(edge) : fixed(edge)
  for (const edge of classes.straightened) straight(edge)
  const found = best.current
  if (!found) return null
  if (found.kind === 'node') return { kind: 'node', index: found.index }
  return {
    kind: 'edge',
    index: found.index,
    end: endOfTilted(source, found.index, x, y, tilt, zoom),
  }
}
