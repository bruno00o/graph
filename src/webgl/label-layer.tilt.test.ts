import { describe, expect, it } from 'vitest'
import { containerShape, EdgeColumns, NodeColumns, noColor } from '../core/columns'
import { createGraphModel } from '../core/graph-model'
import { Outline } from '../core/hull-geometry'
import { HullLabel, type HullShape } from '../core/hull-layer'
import { Positions } from '../core/positions'
import { createScene } from '../core/scene'
import type { ShapeLabelFrame } from '../core/shape-engine'
import { type TiltEngine, type TiltLayout, type TiltPlane, tiltEngineOf } from '../core/tilt-engine'
import { viewProjection } from '../core/view'
import { defineGraph } from '../define-graph'
import { nodes } from '../marks'
import { resolvedOf } from '../resolved-definition'
import { shapes } from '../shapes'
import { stackedLayers } from '../tilt'
import type { GraphDefinition, ShapeGeometry, View } from '../types'
import type { Glyph, GlyphAtlas, LineLayout } from './glyph-atlas'
import {
  type EdgeAnchor,
  edgeAnchor,
  endAnchor,
  type GlyphBuffer,
  glyphStride,
  type LabelFrame,
  LabelLayer,
  type LabelSink,
  sortBySize,
} from './label-layer'

const glyph: Glyph = { x: 0, y: 0, width: 10, height: 20, left: 0, top: 4, advance: 9, scale: 1 }
const atlas = {
  height: 256,
  generation: 0,
  line: (text: string): LineLayout => ({ width: text.length * 12, glyphs: [{ glyph, x: 0 }] }),
} as unknown as GlyphAtlas

const flat: View = { x: 0, y: 0, zoom: 1 }
const pitched: View = { x: 0, y: 0, zoom: 1, yaw: 0, pitch: Math.PI / 4 }

const engine: TiltEngine = (() => {
  const factory = tiltEngineOf(stackedLayers())
  if (!factory) throw new Error('stackedLayers() did not register a tilt engine')
  return factory.create([])
})()

function tiltOf(slotHeights: readonly number[]): TiltLayout {
  const nodeHeights = new Float32Array(128)
  slotHeights.forEach((height, slot) => {
    nodeHeights[slot] = height
  })
  return {
    engine,
    gap: 40,
    bounds: null,
    layerHeights: new Float32Array(0),
    nodeHeights,
    planes: null,
  }
}

function columns(
  entries: readonly {
    size: number
    label: string | null
    slot?: number
    shape?: number
    placement?: number
  }[],
) {
  const nodes = new NodeColumns()
  nodes.reserve(entries.length - 1)
  entries.forEach((entry, index) => {
    nodes.alive[index] = 1
    nodes.size[index] = entry.size
    nodes.label[index] = entry.label
    if (entry.slot !== undefined) nodes.slot[index] = entry.slot
    if (entry.shape !== undefined) nodes.shape[index] = entry.shape
    if (entry.placement !== undefined) nodes.labelPlacement[index] = entry.placement
  })
  return nodes
}

function links(entries: readonly { from: number; to: number; label: string | null }[]) {
  const edges = new EdgeColumns()
  edges.reserve(entries.length - 1)
  entries.forEach((entry, index) => {
    edges.alive[index] = 1
    edges.source[index] = entry.from
    edges.target[index] = entry.to
    edges.width[index] = 1
    edges.label[index] = entry.label
  })
  return edges
}

function frameOf(
  nodes: NodeColumns,
  positions: Positions,
  extra: Partial<LabelFrame> = {},
): LabelFrame {
  const order = new Uint32Array(nodes.capacity)
  const sorted = sortBySize(nodes, order)
  return {
    nodes,
    positions,
    view: flat,
    width: 800,
    height: 600,
    nodeMask: new Uint32Array(nodes.capacity),
    labelFlags: new Int8Array(64).fill(-1),
    highlighted: [],
    order,
    orderLength: sorted.length,
    screenLabels: sorted.screenLabels,
    largestLabel: sorted.largest,
    edges: new EdgeColumns(),
    edgeMask: new Uint32Array(0),
    edgeLabelFlags: new Int8Array(64).fill(-1),
    highlightedEdges: [],
    edgeOrder: new Uint32Array(0),
    edgeOrderLength: 0,
    largestEdgeLabel: 0,
    ...extra,
  }
}

function capture() {
  const placed: number[] = []
  const refused: [string, number, string][] = []
  const sink: LabelSink = {
    node: (index) => placed.push(index),
    edge: () => {},
    refuse: (kind, index, reason) => refused.push([kind, index, reason]),
  }
  return { placed, refused, sink }
}

function owners(buffer: GlyphBuffer): number[] {
  const words = new Uint32Array(buffer.data)
  return Array.from({ length: buffer.count }, (_, at) => words[at * (glyphStride / 4)] ?? -1)
}

describe('tilt edge anchors', () => {
  function interPlane(sourceSlot: number, targetSlot: number, slotHeights: readonly number[]) {
    const nodes = columns([
      { size: 20, label: null, slot: sourceSlot },
      { size: 20, label: null, slot: targetSlot },
    ])
    const positions = new Positions()
    positions.set(0, -100, 0)
    positions.set(1, 100, 0)
    const edges = links([{ from: 0, to: 1, label: 'x' }])
    return {
      nodes,
      edges,
      positions,
      view: pitched,
      width: 800,
      height: 600,
      tilt: tiltOf(slotHeights),
    }
  }

  it('anchors an inter-plane edge between the projected heights of its endpoints', () => {
    const frame = interPlane(0, 1, [0, 80])
    const anchor: EdgeAnchor = { x: 0, y: 0, ax: 0, ay: 0, room: 0 }
    expect(edgeAnchor(frame, viewProjection(pitched, frame), 0, anchor)).toBe(true)
    expect(anchor.x).toBeCloseTo(400, 6)
    expect(anchor.y).toBeCloseTo(300 - 20 * Math.SQRT2, 6)
    expect(anchor.room).toBeCloseTo(Math.hypot(200, 40 * Math.SQRT2) - 20, 6)
  })

  it('projects each endpoint at its own height', () => {
    const frame = interPlane(2, 1, [0, 80, 40])
    const anchor: EdgeAnchor = { x: 0, y: 0, ax: 0, ay: 0, room: 0 }
    expect(edgeAnchor(frame, viewProjection(pitched, frame), 0, anchor)).toBe(true)
    expect(anchor.x).toBeCloseTo(400, 6)
    expect(anchor.y).toBeCloseTo(300 - 30 * Math.SQRT2, 6)
    expect(anchor.room).toBeCloseTo(Math.hypot(200, 20 * Math.SQRT2) - 20, 6)
  })

  it('keeps the flat anchor when the view is flat', () => {
    const frame = { ...interPlane(0, 1, [0, 80]), view: flat, tilt: null }
    const anchor: EdgeAnchor = { x: 0, y: 0, ax: 0, ay: 0, room: 0 }
    expect(edgeAnchor(frame, viewProjection(flat, frame), 0, anchor)).toBe(true)
    expect(anchor.x).toBeCloseTo(400, 6)
    expect(anchor.y).toBeCloseTo(300, 6)
    expect(anchor.room).toBeCloseTo(180, 6)
  })

  it('anchors an end label at the height of its own endpoint', () => {
    const frame = interPlane(1, 0, [0, 80])
    const anchor: EdgeAnchor = { x: 0, y: 0, ax: 0, ay: 0, room: 0 }
    expect(endAnchor(frame, viewProjection(pitched, frame), 0, true, 30, anchor)).toBe(true)
    const span = Math.hypot(200, 40 * Math.SQRT2)
    expect(anchor.x).toBeCloseTo(300 + (200 / span) * 30, 6)
    expect(anchor.y).toBeCloseTo(300 - 40 * Math.SQRT2 + ((40 * Math.SQRT2) / span) * 30, 6)
  })
})

describe('tilt label occupancy', () => {
  it('claims screen cells at the tilted positions of node labels', () => {
    const nodes = columns([
      { size: 30, label: 'a', slot: 0 },
      { size: 20, label: 'b', slot: 1 },
      { size: 10, label: 'c', slot: 0 },
    ])
    const positions = new Positions()
    positions.set(0, 0, 0)
    positions.set(1, 0, 0)
    positions.set(2, 0, -80)
    const tilt = tiltOf([0, 80])

    const tilted = capture()
    const layer = new LabelLayer()
    layer.select(frameOf(nodes, positions, { view: pitched, tilt, sink: tilted.sink }), atlas)
    expect(tilted.placed).toEqual([0, 1])
    expect(tilted.refused).toEqual([['node', 2, 'overlap']])
    expect(owners(layer.main)).toEqual([0, 1])

    const flatRun = capture()
    new LabelLayer().select(
      frameOf(nodes, positions, { view: flat, tilt: null, sink: flatRun.sink }),
      atlas,
    )
    expect(flatRun.placed).toEqual([0, 2])
    expect(flatRun.refused).toEqual([['node', 1, 'overlap']])
  })

  it('places a label projected on-screen from outside the flat world bounds', () => {
    const nodes = columns([{ size: 20, label: 'high', slot: 2, placement: 1 }])
    const positions = new Positions()
    positions.set(0, 0, 800)
    const run = capture()
    new LabelLayer().select(
      frameOf(nodes, positions, { view: pitched, tilt: tiltOf([0, 0, 400]), sink: run.sink }),
      atlas,
    )
    expect(run.placed).toEqual([0])
    expect(run.refused).toEqual([])
  })
})

describe('tilt masked labels', () => {
  it('emits no container label and claims no screen cells under tilt', () => {
    const nodes = columns([
      { size: 40, label: 'box', shape: containerShape },
      { size: 20, label: 'n' },
    ])
    const positions = new Positions()
    positions.set(0, 0, 0)
    positions.set(1, 0, 30)

    const tilted = capture()
    const layer = new LabelLayer()
    layer.select(
      frameOf(nodes, positions, { view: pitched, tilt: tiltOf([0]), sink: tilted.sink }),
      atlas,
    )
    expect(tilted.placed).toEqual([1])
    expect(tilted.refused).toEqual([])
    expect(owners(layer.main)).toEqual([1])

    const flatRun = capture()
    new LabelLayer().select(
      frameOf(nodes, positions, { view: flat, tilt: null, sink: flatRun.sink }),
      atlas,
    )
    expect(flatRun.placed).toEqual([0])
    expect(flatRun.refused).toEqual([['node', 1, 'overlap']])
  })

  interface Zone {
    readonly id: string
    readonly geometry: ShapeGeometry
    readonly name: string
    readonly node?: string
  }

  const square = { x: -100, y: -100, width: 200, height: 200 }

  function shapeStore() {
    const model = createGraphModel()
    const scene = createScene()
    const definition = defineGraph({
      marks: [
        nodes([]),
        shapes([{ id: 'zone', geometry: square, name: 'zone' }] as Zone[], {
          node: 'node',
          label: { text: 'name', size: 40 },
        }),
      ],
    }) as GraphDefinition
    model.setMarks(definition.marks)
    scene.setDefinition(resolvedOf(definition))
    scene.apply(model, model.flush())
    return scene.shapes
  }

  it('emits no shape label and claims no screen cells under tilt', () => {
    const store = shapeStore()
    const shapeFrame: ShapeLabelFrame = {
      store,
      mask: new Uint32Array([0b10]),
      flags: new Int8Array(64).fill(-1),
      highlighted: [0],
      raise: 0b111,
      others: 0,
      always: [],
    }
    const labeled = columns([{ size: 16, label: 'node' }])
    const positions = new Positions()
    positions.set(0, 0, -20)

    const tilted = capture()
    const layer = new LabelLayer()
    layer.select(
      frameOf(labeled, positions, {
        view: pitched,
        tilt: tiltOf([0]),
        shapes: shapeFrame,
        sink: tilted.sink,
      }),
      atlas,
    )
    expect(layer.shapeMain.count).toBe(0)
    expect(layer.shapeHighlight.count).toBe(0)
    expect(layer.shapeLabels).toBe(0)
    expect(tilted.placed).toEqual([0])
    expect(tilted.refused).toEqual([])

    const flatLayer = new LabelLayer()
    flatLayer.select(
      frameOf(labeled, positions, { view: flat, tilt: null, shapes: shapeFrame }),
      atlas,
    )
    expect(flatLayer.shapeHighlight.count).toBe(1)
    expect(flatLayer.main.count).toBe(0)
  })

  function hullOf(id: number, text: string, x: number, y: number): HullShape {
    const outline = new Outline()
    outline.push(x, y, 0, -1, 0)
    const label = new HullLabel(id)
    label.text = text
    label.x = x
    label.y = y
    label.extent = 200
    label.count = 1
    label.background = noColor
    return { outline, fill: 0, stroke: 0, strokeWidth: 2, padding: 16, label }
  }

  it('emits no hull label and claims no screen cells under tilt', () => {
    const nodes = columns([{ size: 10, label: 'n' }])
    const positions = new Positions()
    positions.set(0, 0, -40)

    const tilted = capture()
    const layer = new LabelLayer()
    layer.select(
      frameOf(nodes, positions, {
        view: pitched,
        tilt: tiltOf([0]),
        hulls: [hullOf(3, 'Hull', 0, 0)],
        sink: tilted.sink,
      }),
      atlas,
    )
    expect(layer.hullMain.count).toBe(0)
    expect(layer.hullLabels).toBe(0)
    expect(tilted.placed).toEqual([0])
    expect(tilted.refused).toEqual([])

    const flatRun = capture()
    const flatLayer = new LabelLayer()
    flatLayer.select(
      frameOf(nodes, positions, {
        view: flat,
        tilt: null,
        hulls: [hullOf(3, 'Hull', 0, 0)],
        sink: flatRun.sink,
      }),
      atlas,
    )
    expect(owners(flatLayer.hullMain)).toEqual([3])
    expect(flatRun.placed).toEqual([])
    expect(flatRun.refused).toEqual([['node', 0, 'overlap']])
  })
})

describe('tilt intermediate node masking', () => {
  function crossing(middleY: number) {
    const nodes = columns([
      { size: 30, label: null, slot: 0 },
      { size: 30, label: null, slot: 1 },
      { size: 30, label: null, slot: 2 },
    ])
    const positions = new Positions()
    positions.set(0, -100, 0)
    positions.set(1, 0, middleY)
    positions.set(2, 100, 0)
    const edges = links([{ from: 0, to: 2, label: 'L8' }])
    return { nodes, positions, edges }
  }

  function selectCrossing(middleY: number, view: View, tilt: TiltLayout | null) {
    const { nodes, positions, edges } = crossing(middleY)
    const run = capture()
    const layer = new LabelLayer()
    layer.select(
      frameOf(nodes, positions, {
        view,
        tilt,
        edges,
        edgeMask: new Uint32Array(1),
        edgeLabelFlags: new Int8Array(64).fill(-1),
        edgeOrder: new Uint32Array([0]),
        edgeOrderLength: 1,
        largestEdgeLabel: 11,
        sink: run.sink,
      }),
      atlas,
    )
    return { layer, run }
  }

  it('masks an inter-plane label on an intermediate node but keeps the flat placement', () => {
    const tilted = selectCrossing(0, pitched, tiltOf([0, 80, 160]))
    expect(owners(tilted.layer.edgeMain)).toEqual([])
    expect(tilted.run.refused).toEqual([['edge', 0, 'overlap']])

    const flatRun = selectCrossing(0, flat, null)
    expect(owners(flatRun.layer.edgeMain)).toEqual([0])
    expect(flatRun.run.refused).toEqual([])

    const flatOption = selectCrossing(0, flat, tiltOf([0, 80, 160]))
    expect(owners(flatOption.layer.edgeMain)).toEqual([0])
    expect(flatOption.run.refused).toEqual([])
  })

  it('keeps the placement when yaw has no pitch', () => {
    const yawOnly: View = { ...flat, yaw: Math.PI / 4 }
    const rotated = selectCrossing(0, yawOnly, tiltOf([0, 80, 160]))
    expect(owners(rotated.layer.edgeMain)).toEqual([0])
    expect(rotated.run.refused).toEqual([])
  })

  it('keeps an inter-plane label away from intermediate nodes', () => {
    const tilted = selectCrossing(100, pitched, tiltOf([0, 80, 160]))
    expect(owners(tilted.layer.edgeMain)).toEqual([0])
    expect(tilted.run.refused).toEqual([])
  })
})

describe('tilt plane labels', () => {
  function tiltedPlanes(
    planes: readonly TiltPlane[],
    bounds = { minX: -100, minY: -50, maxX: 100, maxY: 50 },
  ): TiltLayout {
    return { ...tiltOf([0]), bounds, planes }
  }

  const floor: TiltPlane = {
    height: 80,
    name: 'a',
    hidden: false,
    fill: 'red',
    stroke: 'blue',
    label: 'Floor',
  }

  it('emits a plane label with its corner anchor at the plane height', () => {
    const nodes = columns([{ size: 10, label: null }])
    const positions = new Positions()
    positions.set(0, 0, 0)
    const layer = new LabelLayer()
    layer.select(frameOf(nodes, positions, { view: pitched, tilt: tiltedPlanes([floor]) }), atlas)
    expect(layer.planeLabels).toBe(1)
    expect(owners(layer.planeMain)).toEqual([0])
    expect(Array.from(layer.planeAnchors.subarray(0, 6))).toEqual([-100, -50, 80, 1, 1, 0])
  })

  it('emits one label per named plane and none for the others', () => {
    const nodes = columns([{ size: 10, label: null }])
    const positions = new Positions()
    positions.set(0, 0, 0)
    const layer = new LabelLayer()
    layer.select(
      frameOf(nodes, positions, {
        view: pitched,
        tilt: tiltedPlanes([
          floor,
          { ...floor, height: 160, name: 'b', label: null },
          { ...floor, height: 240, name: 'c', label: 'Roof' },
        ]),
      }),
      atlas,
    )
    expect(layer.planeLabels).toBe(2)
    expect(owners(layer.planeMain)).toEqual([0, 2])
    expect(Array.from(layer.planeAnchors.subarray(0, 12))).toEqual([
      -100, -50, 80, 1, 1, 0, -100, -50, 240, 1, 1, 0,
    ])
  })

  it('emits no plane label on a flat view, without pitch or for a hidden layer', () => {
    const nodes = columns([{ size: 10, label: null }])
    const positions = new Positions()
    positions.set(0, 0, 0)
    const flatLayer = new LabelLayer()
    flatLayer.select(frameOf(nodes, positions, { view: flat, tilt: tiltedPlanes([floor]) }), atlas)
    expect(flatLayer.planeLabels).toBe(0)
    expect(flatLayer.planeMain.count).toBe(0)
    const yawOnly: View = { ...flat, yaw: Math.PI / 4 }
    const yawLayer = new LabelLayer()
    yawLayer.select(
      frameOf(nodes, positions, { view: yawOnly, tilt: tiltedPlanes([floor]) }),
      atlas,
    )
    expect(yawLayer.planeLabels).toBe(0)
    const hiddenLayer = new LabelLayer()
    hiddenLayer.select(
      frameOf(nodes, positions, {
        view: pitched,
        tilt: tiltedPlanes([{ ...floor, hidden: true }]),
      }),
      atlas,
    )
    expect(hiddenLayer.planeLabels).toBe(0)
    expect(hiddenLayer.planeMain.count).toBe(0)
  })

  it('claims the corner cells before the node labels', () => {
    const nodes = columns([{ size: 10, label: 'n', slot: 0, placement: 1 }])
    const positions = new Positions()
    positions.set(0, -100, -50)
    const run = capture()
    const layer = new LabelLayer()
    layer.select(
      frameOf(nodes, positions, {
        view: pitched,
        tilt: { ...tiltedPlanes([floor]), nodeHeights: new Float32Array([80]) },
        sink: run.sink,
      }),
      atlas,
    )
    expect(layer.planeLabels).toBe(1)
    expect(run.placed).toEqual([])
    expect(run.refused).toEqual([['node', 0, 'overlap']])
  })
})
