import { describe, expect, it } from 'vitest'
import { containerShape, triangleShape } from '../core/columns'
import {
  type Cubic,
  distanceToCubic,
  loopCurve,
  loopMinimum,
  loopReach,
  pointOnCubic,
  sampleCubic,
} from '../core/edge-curve'
import { EdgePaths } from '../core/edge-paths'
import { EdgeWaypoints } from '../core/edge-waypoints'
import { createGraphModel } from '../core/graph-model'
import {
  loopShift,
  minimumNodeRadius,
  nodeDistance,
  nodeTrim,
  nodeUnit,
  triangleTrim,
  trimsAsBox,
  worldLength,
} from '../core/node-shape'
import { type PickHit, PickIndex, type PickSource } from '../core/pick-index'
import { Positions, placeNodes } from '../core/positions'
import { createScene } from '../core/scene'
import { type TiltEngine, tiltEngineOf } from '../core/tilt-engine'
import { viewProjection } from '../core/view'
import { edgeHalfHidden, edgeShown, nodeShown, type Sight, sightOf } from '../core/visibility'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { resolvedOf } from '../resolved-definition'
import type { EdgeEnd, Key, Point, View } from '../types'
import { stackedLayers } from './index'
import { resolveTiltLayout, tiltNodeHeight } from './layout'
import { type ResolvedTiltOptions, resolveTiltOptions } from './options'
import type { PickTilt } from './picking'

type Item = { id: string; x: number; y: number; size: number }
type Link = { id: string; from: string; to: string }
type Scene = ReturnType<typeof createScene>
type Model = ReturnType<typeof createGraphModel>

const viewport = { width: 800, height: 600 }
const minimumPickRadius = 2
const shapeSlack = 0.5
const pickSegments = 16
const indexSegments = 8
const tolerance = 4

const engine: TiltEngine = (() => {
  const factory = tiltEngineOf(stackedLayers())
  if (!factory) throw new Error('stackedLayers() did not register a tilt engine')
  return factory.create([])
})()

interface Rig {
  readonly source: PickSource
  readonly index: PickIndex
  readonly scene: Scene
  readonly model: Model
  readonly positions: Positions
}

interface SetupOptions {
  readonly order?: (kind: 'nodes' | 'edges', index: number, end?: EdgeEnd | null) => number
  readonly raisedNodes?: readonly string[]
  readonly raisedEdges?: readonly string[]
  readonly ends?: boolean
  readonly geodesic?: readonly string[]
  readonly routed?: Readonly<Record<string, readonly (readonly [number, number])[]>>
  readonly waypoints?: Readonly<Record<string, readonly (readonly [number, number])[]>>
}

function fabricatePaths(
  scene: Scene,
  model: Model,
  routed: Readonly<Record<string, readonly (readonly [number, number])[]>>,
  waypoints?: Readonly<Record<string, readonly (readonly [number, number])[]>>,
): EdgePaths {
  const paths = new EdgePaths()
  paths.capacity = scene.edges.capacity
  paths.info = new Uint32Array(scene.edges.capacity * 4)
  const data: number[] = []
  let start = 0
  for (const [id, offsets] of Object.entries(routed)) {
    const index = model.edge(id)?.index ?? -1
    if (index < 0) continue
    const count = offsets.length + 2
    paths.info[index * 4] = start
    paths.info[index * 4 + 1] = count
    for (let k = 0; k < count; k++) {
      const offset = k === 0 || k === count - 1 ? ([0, 0] as const) : offsets[k - 1]
      const dx = offset?.[0] ?? 0
      const dy = offset?.[1] ?? 0
      data.push(dx, dy, dx, dy)
    }
    start += count
  }
  paths.data = new Float32Array(data)
  if (waypoints) {
    const fixed = new EdgeWaypoints()
    for (const [id, points] of Object.entries(waypoints)) {
      const index = model.edge(id)?.index ?? -1
      if (index < 0) continue
      fixed.set(index, points)
    }
    paths.fixed = fixed
  }
  return paths
}

function setup(layers: Record<string, Item[]>, links: Link[], options: SetupOptions = {}): Rig {
  const model = createGraphModel()
  const scene = createScene()
  const positions = new Positions()
  const geodesic = options.geodesic
  const definition = defineGraph({
    marks: [
      edges<Link>(links, {
        source: 'from',
        target: 'to',
        ...(options.ends ? { ends: { split: () => 0.5 } } : {}),
        ...(geodesic ? { geodesic: (link: Link) => geodesic.includes(link.id) } : {}),
      }),
      ...Object.entries(layers).map(([layer, items]) =>
        nodes<Item>(items, { x: 'x', y: 'y', size: 'size', layer }),
      ),
    ],
    scales: { size: (value: number) => value },
  })
  model.setMarks(definition.marks)
  scene.setDefinition(resolvedOf(definition))
  const changes = model.flush()
  scene.apply(model, changes)
  placeNodes(model, positions, changes)
  const raisedNodes = new Set(
    (options.raisedNodes ?? []).map((key) => model.node(key)?.index ?? -1),
  )
  const raisedEdges = new Set(
    (options.raisedEdges ?? []).map((key) => model.edge(key)?.index ?? -1),
  )
  const source: PickSource = {
    nodes: scene.nodes,
    edges: scene.edges,
    positions,
    order: options.order ?? ((_kind, index) => index),
    raised: (kind, index) => (kind === 'nodes' ? raisedNodes : raisedEdges).has(index),
    paths:
      options.routed || options.waypoints
        ? fabricatePaths(scene, model, options.routed ?? {}, options.waypoints)
        : null,
  }
  const index = new PickIndex()
  index.build(source)
  return { source, index, scene, model, positions }
}

function tiltOptions(heights: Record<string, number>, gap = 40): ResolvedTiltOptions {
  return resolveTiltOptions({ gap, heights }, null)
}

function keyOf(rig: Rig, hit: PickHit | null): Key | null {
  if (!hit) return null
  return hit.kind === 'node'
    ? (rig.scene.nodes.keys[hit.index] ?? null)
    : (rig.scene.edges.keys[hit.index] ?? null)
}

interface Candidate {
  readonly kind: 'node' | 'edge'
  readonly index: number
  readonly plane: number
  readonly raised: boolean
  readonly order: number
  readonly distance: number
}

function naivePreferred(
  candidate: Candidate,
  current: Candidate | null,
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

function naiveTrimPx(
  source: PickSource,
  index: number,
  zoom: number,
  dirx: number,
  diry: number,
  length: number,
): number {
  if (trimsAsBox(source.nodes, index) && length > 0) {
    return nodeTrim(source.nodes, index, zoom, dirx, diry)
  }
  const size = (source.nodes.size[index] ?? 0) / 2
  return Math.max(worldLength(source.nodes, index, size, zoom) * zoom, minimumNodeRadius)
}

function naiveRadiusPx(
  source: PickSource,
  index: number,
  zoom: number,
  dirx: number,
  diry: number,
  length: number,
): number {
  if (trimsAsBox(source.nodes, index)) {
    return Math.max(naiveTrimPx(source, index, zoom, dirx, diry, length), minimumPickRadius)
  }
  const size = (source.nodes.size[index] ?? 0) / 2
  return Math.max(worldLength(source.nodes, index, size, zoom) * zoom, minimumPickRadius)
}

function naiveParallel(source: PickSource, index: number, tilt: PickTilt): Cubic {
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

function naiveLoop(source: PickSource, index: number, tilt: PickTilt, zoom: number): Cubic {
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

function naiveFixed(
  source: PickSource,
  index: number,
  x: number,
  y: number,
  tilt: PickTilt,
): number {
  const { edges, positions, nodes, paths } = source
  if (!paths) return Number.POSITIVE_INFINITY
  const { layout, projection } = tilt
  const s = edges.source[index] ?? 0
  const t = edges.target[index] ?? 0
  const zs = tiltNodeHeight(layout, nodes.slot[s] ?? -1)
  const zt = tiltNodeHeight(layout, nodes.slot[t] ?? -1)
  const plane = Math.max(zs, zt)
  const line = new Float64Array(paths.longest * 2)
  const count = paths.polyline(index, edges, positions, 1, line)
  const projected: number[] = []
  for (let k = 0; k < count; k++) {
    const height = k === 0 ? zs : k === count - 1 ? zt : plane
    const at = projection.screen(
      { x: line[k * 2] ?? 0, y: line[k * 2 + 1] ?? 0 },
      { x: 0, y: 0 },
      height,
    )
    projected.push(at.x, at.y)
  }
  let best = Number.POSITIVE_INFINITY
  for (let k = 0; k + 3 < projected.length; k += 2) {
    const ax = projected[k] ?? 0
    const ay = projected[k + 1] ?? 0
    const dx = (projected[k + 2] ?? 0) - ax
    const dy = (projected[k + 3] ?? 0) - ay
    const squared = dx * dx + dy * dy
    const share =
      squared > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / squared)) : 0
    best = Math.min(best, Math.hypot(x - ax - dx * share, y - ay - dy * share))
  }
  return best
}

function naiveEndOf(
  source: PickSource,
  index: number,
  x: number,
  y: number,
  tilt: PickTilt,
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
  const start = naiveTrimPx(source, from, zoom, dirx, diry, chord)
  const finish = naiveTrimPx(source, to, zoom, dirx, diry, chord)
  const points =
    from === to
      ? sampleCubic(naiveLoop(source, index, tilt, zoom), pickSegments)
      : (edges.bend[index] ?? 0) !== 0
        ? sampleCubic(naiveParallel(source, index, tilt), indexSegments)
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

function naivePick(
  source: PickSource,
  x: number,
  y: number,
  sight: Sight,
  tilt: PickTilt,
): PickHit | null {
  const { nodes, edges, positions } = source
  const { layout, projection } = tilt
  const zoom = sight.zoom
  const raised = source.raised
  const heightOf = (index: number): number => tiltNodeHeight(layout, nodes.slot[index] ?? -1)
  const halves = edges.ends && edges.ends.halvesCount > 0 ? edges.ends.halves : null
  const best: { current: Candidate | null } = { current: null }
  const consider = (candidate: Candidate): void => {
    if (naivePreferred(candidate, best.current, projection.e !== 0)) best.current = candidate
  }
  for (let index = 0; index < nodes.capacity; index++) {
    if (nodes.alive[index] !== 1 || nodes.shape[index] === containerShape) continue
    if (!nodeShown(nodes, index, sight)) continue
    const z = heightOf(index)
    const center = projection.screen(
      { x: positions.x(index), y: positions.y(index) },
      { x: 0, y: 0 },
      z,
    )
    const dx = x - center.x
    const dy = y - center.y
    const hit =
      Math.hypot(dx, dy) <= minimumPickRadius ||
      nodeDistance(nodes, index, dx, dy, nodeUnit(nodes, index, zoom)) <=
        Math.max(nodes.outlineWidth[index] ?? 0, 0) + shapeSlack
    if (!hit) continue
    consider({
      kind: 'node',
      index,
      plane: z,
      raised: raised?.('nodes', index) ?? false,
      order: source.order('nodes', index),
      distance: 0,
    })
  }
  for (let index = 0; index < edges.capacity; index++) {
    if (edges.alive[index] !== 1 || !edgeShown(nodes, edges, index, sight)) continue
    const s = edges.source[index] ?? 0
    const t = edges.target[index] ?? 0
    const zs = heightOf(s)
    const zt = heightOf(t)
    const plane = Math.max(zs, zt)
    let distance: number
    if (s === t) {
      distance = distanceToCubic(naiveLoop(source, index, tilt, zoom), x, y, pickSegments)
    } else if (source.paths?.isFixed(index)) {
      distance = naiveFixed(source, index, x, y, tilt)
    } else if ((edges.bend[index] ?? 0) !== 0) {
      distance = distanceToCubic(naiveParallel(source, index, tilt), x, y, pickSegments)
    } else {
      const a = projection.screen({ x: positions.x(s), y: positions.y(s) }, { x: 0, y: 0 }, zs)
      const d = projection.screen({ x: positions.x(t), y: positions.y(t) }, { x: 0, y: 0 }, zt)
      const dx = d.x - a.x
      const dy = d.y - a.y
      const length = Math.hypot(dx, dy)
      if (length === 0) continue
      const dirx = dx / length
      const diry = dy / length
      const along = (x - a.x) * dirx + (y - a.y) * diry
      if (
        along < naiveRadiusPx(source, s, zoom, dirx, diry, length) ||
        along > length - naiveRadiusPx(source, t, zoom, dirx, diry, length)
      ) {
        continue
      }
      distance = Math.abs((x - a.x) * diry - (y - a.y) * dirx)
    }
    const width = edges.floors.drawn(edges.width[index] ?? 0, edges.slot[index] ?? 0, sight.zoom)
    if (distance > width / 2 + tolerance) continue
    let end: EdgeEnd | null = null
    if (halves?.[index] === 1) {
      end = naiveEndOf(source, index, x, y, tilt, zoom)
      if (end && edgeHalfHidden(index, end, sight)) continue
    }
    consider({
      kind: 'edge',
      index,
      plane,
      raised: raised?.('edges', index, end) ?? false,
      order: source.order('edges', index, end),
      distance,
    })
  }
  const found = best.current
  if (!found) return null
  if (found.kind === 'node') return { kind: 'node', index: found.index }
  return {
    kind: 'edge',
    index: found.index,
    end: naiveEndOf(source, found.index, x, y, tilt, zoom),
  }
}

describe('pickTilted', () => {
  const pitch = 0.6
  const view: View = { x: 100, y: 0, zoom: 1, yaw: 0, pitch }
  const projection = viewProjection(view, viewport)
  const heights = { low: 0, high: 100 }

  function directed(options: SetupOptions = {}): Rig {
    return setup(
      {
        low: [
          { id: 'a', x: 0, y: 0, size: 10 },
          { id: 'b', x: 200, y: 0, size: 10 },
          { id: 'e', x: 50, y: 0, size: 10 },
        ],
        high: [
          { id: 'c', x: 0, y: 0, size: 10 },
          { id: 'd', x: 200, y: 0, size: 10 },
          { id: 'f', x: 50, y: 100 * Math.tan(pitch), size: 10 },
        ],
      },
      [
        { id: 'ab', from: 'a', to: 'b' },
        { id: 'ba', from: 'b', to: 'a' },
        { id: 'cd', from: 'c', to: 'd' },
        { id: 'ad', from: 'a', to: 'd' },
        { id: 'cc', from: 'c', to: 'c' },
      ],
      options,
    )
  }

  function tiltOf(rig: Rig): PickTilt {
    return {
      layout: resolveTiltLayout(engine, tiltOptions(heights), rig.scene.markLayers, {
        bounds: null,
      }),
      projection,
    }
  }

  const sight = sightOf(1)

  it('picks a node at its mark slot height, not at the ground', () => {
    const rig = directed()
    const tilt = tiltOf(rig)
    const high = projection.screen({ x: 0, y: 0 }, { x: 0, y: 0 }, 100)
    const ground = projection.screen({ x: 0, y: 0 }, { x: 0, y: 0 }, 0)
    expect(
      keyOf(rig, engine.pick(rig.index, rig.source, high.x, high.y, sight, tolerance, tilt)),
    ).toBe('c')
    expect(
      keyOf(rig, engine.pick(rig.index, rig.source, ground.x, ground.y, sight, tolerance, tilt)),
    ).toBe('a')
  })

  it('prefers the higher plane when two nodes share a screen point', () => {
    const rig = directed({
      order: (kind, index) => (kind === 'nodes' && rig.scene.nodes.keys[index] === 'e' ? 100 : 0),
    })
    const tilt = tiltOf(rig)
    const at = projection.screen({ x: 50, y: 0 }, { x: 0, y: 0 }, 0)
    const hit = engine.pick(rig.index, rig.source, at.x, at.y, sight, tolerance, tilt)
    expect(keyOf(rig, hit)).toBe('f')
    expect(keyOf(rig, naivePick(rig.source, at.x, at.y, sight, tilt))).toBe('f')
  })

  it('uses mark order instead of height when pitch is zero', () => {
    const rig = directed({
      order: (kind, index) => (kind === 'nodes' && rig.scene.nodes.keys[index] === 'a' ? 100 : 0),
    })
    const yawView: View = { x: 100, y: 0, zoom: 1, yaw: 0.4, pitch: 0 }
    const yawProjection = viewProjection(yawView, viewport)
    const tilt = { ...tiltOf(rig), projection: yawProjection }
    const at = yawProjection.screen({ x: 0, y: 0 }, { x: 0, y: 0 }, 0)
    expect(keyOf(rig, engine.pick(rig.index, rig.source, at.x, at.y, sight, tolerance, tilt))).toBe(
      'a',
    )
    expect(keyOf(rig, naivePick(rig.source, at.x, at.y, sight, tilt))).toBe('a')
  })

  it('prefers a raised node across planes', () => {
    const rig = directed({ raisedNodes: ['e'] })
    const tilt = tiltOf(rig)
    const at = projection.screen({ x: 50, y: 0 }, { x: 0, y: 0 }, 0)
    expect(keyOf(rig, engine.pick(rig.index, rig.source, at.x, at.y, sight, tolerance, tilt))).toBe(
      'e',
    )
  })

  it('tests an inter-plane edge in screen pixels with the exact tolerance in every direction', () => {
    const rig = directed()
    const tilt = tiltOf(rig)
    const index = rig.model.edge('ad')?.index ?? -1
    const a = projection.screen({ x: 0, y: 0 }, { x: 0, y: 0 }, 0)
    const d = projection.screen({ x: 200, y: 0 }, { x: 0, y: 0 }, 100)
    const mid = { x: (a.x + d.x) / 2, y: (a.y + d.y) / 2 }
    const width = rig.scene.edges.floors.drawn(
      rig.scene.edges.width[index] ?? 0,
      rig.scene.edges.slot[index] ?? 0,
      1,
    )
    const threshold = width / 2 + tolerance
    const dx = d.x - a.x
    const dy = d.y - a.y
    const length = Math.hypot(dx, dy)
    const normal = { x: -dy / length, y: dx / length }
    const pick = (x: number, y: number) =>
      keyOf(rig, engine.pick(rig.index, rig.source, x, y, sight, tolerance, tilt))
    expect(pick(mid.x, mid.y)).toBe('ad')
    const directions = [
      { x: 1, y: 0 },
      { x: -1, y: 0 },
      { x: 0, y: 1 },
      { x: 0, y: -1 },
      normal,
      { x: -normal.x, y: -normal.y },
      { x: Math.SQRT1_2, y: Math.SQRT1_2 },
      { x: -Math.SQRT1_2, y: Math.SQRT1_2 },
    ]
    for (const direction of directions) {
      const sine = Math.abs(direction.x * normal.x + direction.y * normal.y)
      const boundary = threshold / sine
      const inside = pick(
        mid.x + direction.x * (boundary - 0.5),
        mid.y + direction.y * (boundary - 0.5),
      )
      const outside = pick(
        mid.x + direction.x * (boundary + 0.5),
        mid.y + direction.y * (boundary + 0.5),
      )
      expect(inside).toBe('ad')
      expect(outside).toBeNull()
    }
  })

  it('trims an inter-plane edge at its endpoint nodes along the screen chord', () => {
    const rig = directed()
    const tilt = tiltOf(rig)
    const a = projection.screen({ x: 0, y: 0 }, { x: 0, y: 0 }, 0)
    const d = projection.screen({ x: 200, y: 0 }, { x: 0, y: 0 }, 100)
    const dx = d.x - a.x
    const dy = d.y - a.y
    const length = Math.hypot(dx, dy)
    const dirx = dx / length
    const diry = dy / length
    const source = rig.model.node('a')?.index ?? -1
    const start = naiveRadiusPx(rig.source, source, 1, dirx, diry, length)
    const pick = (along: number) =>
      keyOf(
        rig,
        engine.pick(
          rig.index,
          rig.source,
          a.x + dirx * along,
          a.y + diry * along,
          sight,
          tolerance,
          tilt,
        ),
      )
    expect(pick(start + 1)).toBe('ad')
    expect(pick(start - 1)).toBe('a')
  })

  it('stops an inter-plane edge at the sides of upright triangles', () => {
    const rig = setup(
      { low: [{ id: 'a', x: 0, y: 0, size: 40 }], high: [{ id: 'd', x: 200, y: 0, size: 60 }] },
      [{ id: 'ad', from: 'a', to: 'd' }],
    )
    rig.scene.nodes.shape.fill(triangleShape)
    rig.index.build(rig.source)
    const tilt = tiltOf(rig)
    const a = projection.screen({ x: 0, y: 0 }, { x: 0, y: 0 }, 0)
    const d = projection.screen({ x: 200, y: 0 }, { x: 0, y: 0 }, 100)
    const length = Math.hypot(d.x - a.x, d.y - a.y)
    const ux = (d.x - a.x) / length
    const uy = (d.y - a.y) / length
    const pick = (x: number, y: number) =>
      keyOf(rig, engine.pick(rig.index, rig.source, x, y, sight, tolerance, tilt))
    const start = triangleTrim(ux, uy, 20)
    const end = triangleTrim(-ux, -uy, 30)
    expect(Math.abs(end / 30 - start / 20)).toBeGreaterThan(0.05)
    expect(pick(a.x + ux * (start + 1), a.y + uy * (start + 1))).toBe('ad')
    expect(pick(a.x + ux * (start - 1), a.y + uy * (start - 1))).toBe('a')
    expect(pick(d.x - ux * (end + 1), d.y - uy * (end + 1))).toBe('ad')
    expect(pick(d.x - ux * (end - 1), d.y - uy * (end - 1))).toBe('d')
  })

  it('picks a bent edge along its screen curve', () => {
    const rig = directed()
    const tilt = tiltOf(rig)
    const index = rig.model.edge('ab')?.index ?? -1
    const curve = naiveParallel(rig.source, index, tilt)
    const mid = pointOnCubic(curve, 0.5)
    const hit = engine.pick(rig.index, rig.source, mid.x, mid.y, sight, tolerance, tilt)
    expect(hit?.kind).toBe('edge')
    expect(keyOf(rig, hit)).toBe(keyOf(rig, naivePick(rig.source, mid.x, mid.y, sight, tilt)))
    expect(['ab', 'ba']).toContain(keyOf(rig, hit))
  })

  it('picks a loop around its node at the node height', () => {
    const rig = directed()
    const tilt = tiltOf(rig)
    const index = rig.model.edge('cc')?.index ?? -1
    const curve = naiveLoop(rig.source, index, tilt, 1)
    const apex = pointOnCubic(curve, 0.5)
    const hit = engine.pick(rig.index, rig.source, apex.x, apex.y, sight, tolerance, tilt)
    expect(keyOf(rig, hit)).toBe('cc')
    expect(keyOf(rig, hit)).toBe(keyOf(rig, naivePick(rig.source, apex.x, apex.y, sight, tilt)))
  })

  it('reports the end of an inter-plane edge along its screen geometry', () => {
    const rig = directed({ ends: true })
    const tilt = tiltOf(rig)
    const a = projection.screen({ x: 0, y: 0 }, { x: 0, y: 0 }, 0)
    const d = projection.screen({ x: 200, y: 0 }, { x: 0, y: 0 }, 100)
    const dx = d.x - a.x
    const dy = d.y - a.y
    const length = Math.hypot(dx, dy)
    const dirx = dx / length
    const diry = dy / length
    const source = rig.model.node('a')?.index ?? -1
    const target = rig.model.node('d')?.index ?? -1
    const start = naiveRadiusPx(rig.source, source, 1, dirx, diry, length)
    const finish = naiveRadiusPx(rig.source, target, 1, dirx, diry, length)
    const visible = length - start - finish
    const end = (share: number) => {
      const along = start + visible * share
      const hit = engine.pick(
        rig.index,
        rig.source,
        a.x + dirx * along,
        a.y + diry * along,
        sight,
        tolerance,
        tilt,
      )
      return hit?.kind === 'edge' ? hit.end : null
    }
    expect(end(0.25)).toBe('source')
    expect(end(0.75)).toBe('target')
  })

  it('picks a routed edge along its straightened chord, not along its path', () => {
    const rig = setup(
      {
        low: [
          { id: 'a', x: 0, y: 0, size: 10 },
          { id: 'b', x: 200, y: 0, size: 10 },
        ],
      },
      [{ id: 'ab', from: 'a', to: 'b' }],
      { routed: { ab: [[0, 120]] } },
    )
    const tilt = tiltOf(rig)
    const a = projection.screen({ x: 0, y: 0 }, { x: 0, y: 0 }, 0)
    const b = projection.screen({ x: 200, y: 0 }, { x: 0, y: 0 }, 0)
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    const hit = engine.pick(rig.index, rig.source, mid.x, mid.y, sight, tolerance, tilt)
    expect(keyOf(rig, hit)).toBe('ab')
    expect(keyOf(rig, hit)).toBe(keyOf(rig, naivePick(rig.source, mid.x, mid.y, sight, tilt)))
    const deviated = projection.screen({ x: 100, y: 120 }, { x: 0, y: 0 }, 0)
    expect(
      engine.pick(rig.index, rig.source, deviated.x, deviated.y, sight, tolerance, tilt),
    ).toBeNull()
  })

  it('picks a geodesic edge along its straightened chord under tilt', () => {
    const rig = setup(
      {
        low: [
          { id: 'a', x: 0, y: 0, size: 10 },
          { id: 'b', x: 200, y: 0, size: 10 },
        ],
      },
      [{ id: 'ab', from: 'a', to: 'b' }],
      { geodesic: ['ab'] },
    )
    const tilt = tiltOf(rig)
    const a = projection.screen({ x: 0, y: 0 }, { x: 0, y: 0 }, 0)
    const b = projection.screen({ x: 200, y: 0 }, { x: 0, y: 0 }, 0)
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    const hit = engine.pick(rig.index, rig.source, mid.x, mid.y, sight, tolerance, tilt)
    expect(keyOf(rig, hit)).toBe('ab')
    expect(keyOf(rig, hit)).toBe(keyOf(rig, naivePick(rig.source, mid.x, mid.y, sight, tilt)))
  })

  it('picks along the current geodesic flag after each refresh', () => {
    const rig = setup(
      {
        low: [
          { id: 'a', x: 0, y: 0, size: 10 },
          { id: 'b', x: 200, y: 0, size: 10 },
        ],
      },
      [{ id: 'ab', from: 'a', to: 'b' }],
    )
    const tilt = tiltOf(rig)
    const edge = rig.model.edge('ab')?.index ?? -1
    const a = projection.screen({ x: 0, y: 0 }, { x: 0, y: 0 }, 0)
    const b = projection.screen({ x: 200, y: 0 }, { x: 0, y: 0 }, 0)
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    const expectAb = () => {
      const hit = engine.pick(rig.index, rig.source, mid.x, mid.y, sight, tolerance, tilt)
      expect(keyOf(rig, hit)).toBe('ab')
      expect(keyOf(rig, hit)).toBe(keyOf(rig, naivePick(rig.source, mid.x, mid.y, sight, tilt)))
    }
    expectAb()
    rig.scene.edges.geodesic[edge] = 1
    rig.index.refresh(rig.source)
    expectAb()
    rig.scene.edges.geodesic[edge] = 0
    rig.index.refresh(rig.source)
    expectAb()
  })

  it('reuses the cached classification until the scene or paths version changes', () => {
    const rig = setup(
      {
        low: [
          { id: 'a', x: 0, y: 0, size: 10 },
          { id: 'b', x: 200, y: 0, size: 10 },
        ],
      },
      [{ id: 'ab', from: 'a', to: 'b' }],
    )
    const tilt = tiltOf(rig)
    const edge = rig.model.edge('ab')?.index ?? -1
    const node = rig.model.node('b')?.index ?? -1
    const mid = (x: number): Point => {
      const a = projection.screen({ x: 0, y: 0 }, { x: 0, y: 0 }, 0)
      const b = projection.screen({ x, y: 0 }, { x: 0, y: 0 }, 0)
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    }
    const pick = (sceneVersion: number, pathsVersion: number, at: Point) =>
      keyOf(
        rig,
        engine.pick(rig.index, rig.source, at.x, at.y, sight, tolerance, {
          ...tilt,
          sceneVersion,
          pathsVersion,
        }),
      )
    expect(pick(1, 1, mid(200))).toBe('ab')
    rig.scene.edges.geodesic[edge] = 1
    rig.index.refresh(rig.source)
    expect(pick(1, 1, mid(200))).toBeNull()
    expect(pick(2, 1, mid(200))).toBe('ab')
    expect(pick(2, 2, mid(200))).toBe('ab')
    rig.positions.set(node, 300, 0)
    rig.index.refresh(rig.source)
    expect(pick(2, 2, mid(300))).toBe('ab')
  })

  it('picks an inter-plane routed edge along its straightened chord', () => {
    const rig = setup(
      {
        low: [{ id: 'a', x: 0, y: 0, size: 10 }],
        high: [{ id: 'f', x: 200, y: 0, size: 10 }],
      },
      [{ id: 'af', from: 'a', to: 'f' }],
      { routed: { af: [[0, 80]] } },
    )
    const tilt = tiltOf(rig)
    const a = projection.screen({ x: 0, y: 0 }, { x: 0, y: 0 }, 0)
    const f = projection.screen({ x: 200, y: 0 }, { x: 0, y: 0 }, 100)
    const mid = { x: (a.x + f.x) / 2, y: (a.y + f.y) / 2 }
    const hit = engine.pick(rig.index, rig.source, mid.x, mid.y, sight, tolerance, tilt)
    expect(keyOf(rig, hit)).toBe('af')
    expect(keyOf(rig, hit)).toBe(keyOf(rig, naivePick(rig.source, mid.x, mid.y, sight, tilt)))
  })

  it('picks a waypoint edge along its projected bends, not along its chord', () => {
    const rig = setup(
      {
        low: [
          { id: 'a', x: 0, y: 0, size: 10 },
          { id: 'b', x: 200, y: 0, size: 10 },
        ],
      },
      [{ id: 'ab', from: 'a', to: 'b' }],
      { waypoints: { ab: [[100, 120]] } },
    )
    const tilt = tiltOf(rig)
    const bend = projection.screen({ x: 100, y: 120 }, { x: 0, y: 0 }, 0)
    const hit = engine.pick(rig.index, rig.source, bend.x, bend.y, sight, tolerance, tilt)
    expect(keyOf(rig, hit)).toBe('ab')
    expect(keyOf(rig, hit)).toBe(keyOf(rig, naivePick(rig.source, bend.x, bend.y, sight, tilt)))
    const a = projection.screen({ x: 0, y: 0 }, { x: 0, y: 0 }, 0)
    const b = projection.screen({ x: 200, y: 0 }, { x: 0, y: 0 }, 0)
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    expect(engine.pick(rig.index, rig.source, mid.x, mid.y, sight, tolerance, tilt)).toBeNull()
    expect(keyOf(rig, naivePick(rig.source, mid.x, mid.y, sight, tilt))).toBeNull()
  })

  it('picks an inter-plane waypoint edge with its interior stations on the higher plane', () => {
    const rig = setup(
      {
        low: [{ id: 'a', x: 0, y: 0, size: 10 }],
        high: [{ id: 'f', x: 200, y: 0, size: 10 }],
      },
      [{ id: 'af', from: 'a', to: 'f' }],
      { waypoints: { af: [[100, 60]] } },
    )
    const tilt = tiltOf(rig)
    const bend = projection.screen({ x: 100, y: 60 }, { x: 0, y: 0 }, 100)
    const hit = engine.pick(rig.index, rig.source, bend.x, bend.y, sight, tolerance, tilt)
    expect(keyOf(rig, hit)).toBe('af')
    expect(keyOf(rig, hit)).toBe(keyOf(rig, naivePick(rig.source, bend.x, bend.y, sight, tilt)))
    const grounded = projection.screen({ x: 100, y: 60 }, { x: 0, y: 0 }, 0)
    expect(
      engine.pick(rig.index, rig.source, grounded.x, grounded.y, sight, tolerance, tilt),
    ).toBeNull()
    const a = projection.screen({ x: 0, y: 0 }, { x: 0, y: 0 }, 0)
    const f = projection.screen({ x: 200, y: 0 }, { x: 0, y: 0 }, 100)
    const mid = { x: (a.x + f.x) / 2, y: (a.y + f.y) / 2 }
    expect(engine.pick(rig.index, rig.source, mid.x, mid.y, sight, tolerance, tilt)).toBeNull()
  })

  it('picks a routed bent edge along its screen curve under tilt', () => {
    const rig = setup(
      {
        low: [
          { id: 'a', x: 0, y: 0, size: 10 },
          { id: 'b', x: 200, y: 0, size: 10 },
        ],
      },
      [
        { id: 'ab', from: 'a', to: 'b' },
        { id: 'ba', from: 'b', to: 'a' },
      ],
      { routed: { ab: [[0, 60]], ba: [[0, -60]] } },
    )
    const tilt = tiltOf(rig)
    const index = rig.model.edge('ab')?.index ?? -1
    const curve = naiveParallel(rig.source, index, tilt)
    const mid = pointOnCubic(curve, 0.5)
    const hit = engine.pick(rig.index, rig.source, mid.x, mid.y, sight, tolerance, tilt)
    expect(hit?.kind).toBe('edge')
    expect(['ab', 'ba']).toContain(keyOf(rig, hit))
    expect(keyOf(rig, hit)).toBe(keyOf(rig, naivePick(rig.source, mid.x, mid.y, sight, tilt)))
  })

  it('picks a geodesic loop around its node at the node height', () => {
    const rig = setup(
      { low: [{ id: 'a', x: 0, y: 0, size: 10 }] },
      [{ id: 'aa', from: 'a', to: 'a' }],
      { geodesic: ['aa'] },
    )
    const tilt = tiltOf(rig)
    const index = rig.model.edge('aa')?.index ?? -1
    const curve = naiveLoop(rig.source, index, tilt, 1)
    const apex = pointOnCubic(curve, 0.5)
    const hit = engine.pick(rig.index, rig.source, apex.x, apex.y, sight, tolerance, tilt)
    expect(keyOf(rig, hit)).toBe('aa')
    expect(keyOf(rig, hit)).toBe(keyOf(rig, naivePick(rig.source, apex.x, apex.y, sight, tilt)))
  })

  it('matches the naive search when every height is equal under a pitched view', () => {
    const rig = directed()
    const tilt: PickTilt = {
      layout: resolveTiltLayout(engine, tiltOptions({ low: 30, high: 30 }), rig.scene.markLayers, {
        bounds: null,
      }),
      projection,
    }
    let state = 0x1234567
    const next = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0
      return state / 4294967296
    }
    for (let probe = 0; probe < 200; probe++) {
      const x = next() * viewport.width
      const y = next() * viewport.height
      expect(engine.pick(rig.index, rig.source, x, y, sight, tolerance, tilt)).toEqual(
        naivePick(rig.source, x, y, sight, tilt),
      )
    }
  })
})

describe('pickTilted fuzz against a naive screen-space search', () => {
  it('matches over random yaw, pitch, heights, zooms and probes', () => {
    let seed = 0x9e3779b9
    const next = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    }
    const range = (min: number, max: number) => min + next() * (max - min)
    const layers: Record<string, Item[]> = { low: [], mid: [], high: [] }
    for (const name of Object.keys(layers)) {
      for (let at = 0; at < 12; at++) {
        layers[name]?.push({
          id: `${name}-${at}`,
          x: range(0, 400),
          y: range(0, 400),
          size: range(6, 20),
        })
      }
    }
    const ids = Object.values(layers).flatMap((items) => items.map((item) => item.id))
    const links: Link[] = []
    for (let at = 0; at < 60; at++) {
      links.push({
        id: `e${at}`,
        from: ids[Math.floor(next() * ids.length)] ?? 'low-0',
        to: ids[Math.floor(next() * ids.length)] ?? 'low-0',
      })
    }
    links.push({ id: 'loop-low', from: 'low-0', to: 'low-0' })
    links.push({ id: 'loop-high', from: 'high-0', to: 'high-0' })
    links.push({ id: 'par-a', from: 'low-1', to: 'high-1' })
    links.push({ id: 'par-b', from: 'high-1', to: 'low-1' })
    links.push({ id: 'par-c', from: 'mid-2', to: 'mid-2' })
    const geodesic = links.filter((_, at) => at % 7 === 3).map((link) => link.id)
    const routed: Record<string, readonly (readonly [number, number])[]> = {}
    links.forEach((link, at) => {
      if (at % 5 === 2 && link.from !== link.to && !geodesic.includes(link.id)) {
        routed[link.id] = [
          [range(-60, 60), range(-60, 60)],
          [range(-60, 60), range(-60, 60)],
        ]
      }
    })
    const itemOf = (id: string) =>
      Object.values(layers)
        .flat()
        .find((item) => item.id === id)
    const waypoints: Record<string, readonly (readonly [number, number])[]> = {}
    links.forEach((link, at) => {
      if (at % 5 === 3 && link.from !== link.to && !geodesic.includes(link.id)) {
        const from = itemOf(link.from)
        const to = itemOf(link.to)
        if (!from || !to) return
        const mx = (from.x + to.x) / 2
        const my = (from.y + to.y) / 2
        waypoints[link.id] = [
          [mx + range(-60, 60), my + range(-60, 60)],
          [mx + range(-60, 60), my + range(-60, 60)],
        ]
      }
    })
    const rig = setup(layers, links, {
      raisedNodes: ['low-3', 'high-4'],
      raisedEdges: ['e5', 'par-a'],
      geodesic,
      routed,
      waypoints,
    })
    const { source, scene, positions } = rig
    const aliveNodes: number[] = []
    for (let index = 0; index < scene.nodes.capacity; index++) {
      if (scene.nodes.alive[index] === 1 && scene.nodes.shape[index] !== containerShape) {
        aliveNodes.push(index)
      }
    }
    const aliveEdges: number[] = []
    for (let index = 0; index < scene.edges.capacity; index++) {
      if (scene.edges.alive[index] === 1) aliveEdges.push(index)
    }
    for (let iteration = 0; iteration < 150; iteration++) {
      const heights: Record<string, number> = {
        low: range(-80, 160),
        mid: range(-80, 160),
        high: range(-80, 160),
      }
      const layout = resolveTiltLayout(
        engine,
        resolveTiltOptions({ gap: range(10, 60), heights }, null),
        scene.markLayers,
        { bounds: null },
      )
      const view: View = {
        x: range(-100, 500),
        y: range(-100, 500),
        zoom: Math.exp(range(Math.log(0.25), Math.log(6))),
        yaw: range(-Math.PI, Math.PI),
        pitch: range(0.02, 1.5),
      }
      const tilt: PickTilt = { layout, projection: viewProjection(view, viewport) }
      const sight = sightOf(view.zoom)
      const heightOf = (index: number): number =>
        tiltNodeHeight(layout, scene.nodes.slot[index] ?? -1)
      for (let probe = 0; probe < 24; probe++) {
        let x: number
        let y: number
        const kind = probe % 3
        if (kind === 0) {
          x = range(0, viewport.width)
          y = range(0, viewport.height)
        } else if (kind === 1) {
          const index = aliveNodes[Math.floor(next() * aliveNodes.length)] ?? 0
          const center = tilt.projection.screen(
            { x: positions.x(index), y: positions.y(index) },
            { x: 0, y: 0 },
            heightOf(index),
          )
          x = center.x + range(-25, 25)
          y = center.y + range(-25, 25)
        } else {
          const index = aliveEdges[Math.floor(next() * aliveEdges.length)] ?? 0
          const s = scene.edges.source[index] ?? 0
          const t = scene.edges.target[index] ?? 0
          let point: { x: number; y: number }
          if (s === t) {
            point = pointOnCubic(naiveLoop(source, index, tilt, view.zoom), range(0.1, 0.9))
          } else if (source.paths?.isFixed(index)) {
            const line = new Float64Array(source.paths.longest * 2)
            const count = source.paths.polyline(index, scene.edges, positions, 1, line)
            const k = 1 + Math.floor(next() * Math.max(1, count - 2))
            const zs = heightOf(s)
            const zt = heightOf(t)
            point = tilt.projection.screen(
              { x: line[k * 2] ?? 0, y: line[k * 2 + 1] ?? 0 },
              { x: 0, y: 0 },
              k === count - 1 ? zt : Math.max(zs, zt),
            )
          } else if ((scene.edges.bend[index] ?? 0) !== 0) {
            point = pointOnCubic(naiveParallel(source, index, tilt), range(0.1, 0.9))
          } else {
            const a = tilt.projection.screen(
              { x: positions.x(s), y: positions.y(s) },
              { x: 0, y: 0 },
              heightOf(s),
            )
            const d = tilt.projection.screen(
              { x: positions.x(t), y: positions.y(t) },
              { x: 0, y: 0 },
              heightOf(t),
            )
            const share = range(0.1, 0.9)
            point = { x: a.x + (d.x - a.x) * share, y: a.y + (d.y - a.y) * share }
          }
          x = point.x + range(-20, 20)
          y = point.y + range(-20, 20)
        }
        const message = `iteration ${iteration} probe ${probe} at ${x},${y}`
        expect(engine.pick(rig.index, source, x, y, sight, tolerance, tilt), message).toEqual(
          naivePick(source, x, y, sight, tilt),
        )
      }
    }
  })
})
