import { describe, expect, it } from 'vitest'
import {
  arrowCodes,
  boxShape,
  containerShape,
  EdgeColumns,
  NodeColumns,
  noColor,
  triangleShape,
} from '../core/columns'
import { loopMinimum, loopReach } from '../core/edge-curve'
import { geoToWorld } from '../core/geo'
import { globeScale } from '../core/globe'
import { createGraphModel } from '../core/graph-model'
import { Outline } from '../core/hull-geometry'
import { HullLabel, type HullShape } from '../core/hull-layer'
import { Positions } from '../core/positions'
import { createScene } from '../core/scene'
import type { ShapeLabelFrame } from '../core/shape-engine'
import type { ShapeStore } from '../core/shape-store'
import { viewProjection } from '../core/view'
import { defineGraph } from '../define-graph'
import { nodes } from '../marks'
import { resolvedOf } from '../resolved-definition'
import { shapes } from '../shapes'
import { globeCamera } from '../testing/globe'
import type { GraphDefinition, ShapeGeometry, ShapeLabelOptions, View } from '../types'
import type { Glyph, GlyphAtlas, LineLayout } from './glyph-atlas'
import { hullGlyph, worldGlyph } from './glyph-attributes'
import {
  type EdgeAnchor,
  edgeAnchor,
  endAnchor,
  GlyphBuffer,
  glyphStride,
  LabelLayer,
  LabelPlan,
  labelLevel,
  sortBySize,
  sortDescending,
  sortEdgesByWidth,
} from './label-layer'

const prepared = (frame: {
  readonly view: View
  readonly width: number
  readonly height: number
}) => viewProjection(frame.view, frame)

function columns(entries: readonly { size: number; label: string | null; alive?: boolean }[]) {
  const nodes = new NodeColumns()
  nodes.reserve(entries.length - 1)
  entries.forEach((entry, index) => {
    nodes.alive[index] = entry.alive === false ? 0 : 1
    nodes.size[index] = entry.size
    nodes.label[index] = entry.label
  })
  return nodes
}

const noEdges = {
  edges: new EdgeColumns(),
  edgeMask: new Uint32Array(0),
  edgeLabelFlags: new Int8Array(32).fill(-1),
  highlightedEdges: [],
  edgeOrder: new Uint32Array(0),
  edgeOrderLength: 0,
  largestEdgeLabel: 0,
}

function links(
  entries: readonly { from: number; to: number; label: string | null; width?: number }[],
) {
  const edges = new EdgeColumns()
  edges.reserve(entries.length - 1)
  entries.forEach((entry, index) => {
    edges.alive[index] = 1
    edges.source[index] = entry.from
    edges.target[index] = entry.to
    edges.width[index] = entry.width ?? 1
    edges.label[index] = entry.label
  })
  return edges
}

describe('labelLevel', () => {
  it('shows labels when no state decides', () => {
    expect(labelLevel(0, new Int8Array(64).fill(-1))).toBe(1)
    expect(labelLevel(0b100, new Int8Array(64).fill(-1))).toBe(1)
  })

  it('lets the lowest active bit with a label flag decide', () => {
    const flags = new Int8Array(64).fill(-1)
    flags[2] = 0
    flags[5] = 1
    expect(labelLevel(1 << 2, flags)).toBe(0)
    expect(labelLevel((1 << 2) | (1 << 5), flags)).toBe(0)
    expect(labelLevel((1 << 5) | 1, flags)).toBe(1)
  })

  it('handles the highest bit', () => {
    const flags = new Int8Array(64).fill(-1)
    flags[31] = 0
    expect(labelLevel(0x80000000, flags)).toBe(0)
  })

  it('reads the others row of an active state for a non-member', () => {
    const flags = new Int8Array(64).fill(-1)
    flags[3] = 2
    flags[32 + 3] = 0
    flags[32 + 4] = 1
    expect(labelLevel(1 << 3, flags, 1 << 3)).toBe(2)
    expect(labelLevel(0, flags, 1 << 3)).toBe(0)
    expect(labelLevel(0, flags, 0)).toBe(1)
    expect(labelLevel(1 << 4, flags, (1 << 3) | (1 << 4))).toBe(0)
  })

  it('keeps the always of a later state under an earlier one that shows the label', () => {
    const flags = new Int8Array(64).fill(-1)
    flags[0] = 1
    flags[2] = 2
    flags[4] = 0
    flags[5] = 2
    expect(labelLevel(0b101, flags)).toBe(2)
    expect(labelLevel(0b1, flags)).toBe(1)
    expect(labelLevel((1 << 4) | (1 << 5), flags)).toBe(0)
    expect(labelLevel(1 | (1 << 4) | (1 << 5), flags)).toBe(1)
    flags[32 + 3] = 2
    expect(labelLevel(1, flags, 1 << 3)).toBe(2)
  })

  it('gives the others of the selection and of the hover up to the focused element', () => {
    const flags = new Int8Array(64).fill(-1)
    flags[2] = 2
    flags[32] = 0
    flags[33] = 0
    flags[32 + 4] = 0
    expect(labelLevel(0b100, flags, 0b11)).toBe(2)
    expect(labelLevel(0, flags, 0b11)).toBe(0)
    flags[2] = -1
    expect(labelLevel(0b100, flags, 0b11)).toBe(1)
    expect(labelLevel(0b100, flags, 1 << 4)).toBe(0)
  })
})

describe('sortBySize', () => {
  it('orders living labelled nodes from largest to smallest', () => {
    const nodes = columns([
      { size: 8, label: 'a' },
      { size: 32, label: 'b' },
      { size: 16, label: null },
      { size: 64, label: 'd', alive: false },
      { size: 20, label: 'e' },
    ])
    const order = new Uint32Array(nodes.capacity)
    const { length, screenLabels } = sortBySize(nodes, order)
    expect(Array.from(order.subarray(0, length))).toEqual([1, 4, 0])
    expect(screenLabels).toBe(false)
  })
})

describe('GlyphBuffer', () => {
  it('packs one record per glyph and grows', () => {
    const glyph: Glyph = {
      x: 512,
      y: 128,
      width: 10,
      height: 20,
      left: 0,
      top: 4,
      advance: 9,
      scale: 1,
    }
    const line: LineLayout = {
      width: 9 * 300,
      glyphs: Array.from({ length: 300 }, (_, index) => ({ glyph, x: index * 9 })),
    }
    const buffer = new GlyphBuffer()
    buffer.push(7, 1, line, 256)
    expect(buffer.count).toBe(300)
    expect(buffer.data.byteLength).toBeGreaterThanOrEqual(300 * glyphStride)
    const at = 299 * (glyphStride / 4)
    const u32 = new Uint32Array(buffer.data)
    const f32 = new Float32Array(buffer.data)
    const u16 = new Uint16Array(buffer.data)
    expect(u32[at]).toBe(7)
    expect(u32[at + 1]).toBe(1)
    expect(f32[at + 2]).toBe(299 * 9)
    expect(f32[at + 3]).toBe(4)
    expect(Array.from(u16.subarray(at * 2 + 12, at * 2 + 16))).toEqual([
      32768,
      32768,
      Math.round((522 / 1024) * 65535),
      Math.round((148 / 256) * 65535),
    ])
    buffer.clear()
    expect(buffer.count).toBe(0)
  })

  it('forces only hovered and focused labels, other highlighted labels avoid overlaps', () => {
    const glyph: Glyph = {
      x: 0,
      y: 0,
      width: 10,
      height: 20,
      left: 0,
      top: 4,
      advance: 9,
      scale: 1,
    }
    const atlas = {
      height: 256,
      line: (text: string): LineLayout => ({ width: 90, glyphs: [{ glyph, x: text.length }] }),
    } as unknown as GlyphAtlas
    const nodes = columns([
      { size: 16, label: 'selected' },
      { size: 16, label: 'hovered' },
      { size: 16, label: 'also' },
      { size: 16, label: 'apart' },
    ])
    nodes.keys.push('a', 'b', 'c', 'd')
    const positions = new Positions()
    positions.set(0, 0, 0)
    positions.set(1, 0, 0)
    positions.set(2, 0, 0)
    positions.set(3, 0, 200)
    const layer = new LabelLayer()
    layer.select(
      {
        nodes,
        positions,
        view: { x: 0, y: 0, zoom: 1 },
        width: 800,
        height: 600,
        nodeMask: new Uint32Array([0b01, 0b10, 0b01, 0b01]),
        labelFlags: new Int8Array(32).fill(-1),
        highlighted: [0, 1, 2, 3],
        order: new Uint32Array(0),
        orderLength: 0,
        screenLabels: false,
        largestLabel: 12,
        ...noEdges,
      },
      atlas,
    )
    const placed = new Uint32Array(layer.highlight.data)
    const owners = Array.from(
      { length: layer.highlight.count },
      (_, at) => placed[at * (glyphStride / 4)],
    )
    expect(owners).toEqual([1, 3])
  })

  it('places the labels of a raised free state before larger labels', () => {
    const glyph: Glyph = {
      x: 0,
      y: 0,
      width: 10,
      height: 20,
      left: 0,
      top: 4,
      advance: 9,
      scale: 1,
    }
    const atlas = {
      height: 256,
      line: (): LineLayout => ({ width: 90, glyphs: [{ glyph, x: 0 }] }),
    } as unknown as GlyphAtlas
    const nodes = columns([
      { size: 40, label: 'large' },
      { size: 16, label: 'raised' },
    ])
    nodes.keys.push('a', 'b')
    const positions = new Positions()
    positions.set(0, 0, 0)
    positions.set(1, 0, 0)
    const owners = (raise: number) => {
      const layer = new LabelLayer()
      layer.select(
        {
          nodes,
          positions,
          view: { x: 0, y: 0, zoom: 1 },
          width: 800,
          height: 600,
          nodeMask: new Uint32Array([0, 0b1000]),
          labelFlags: new Int8Array(32).fill(-1),
          highlighted: raise & 0b1000 ? [1] : [],
          raise,
          order: new Uint32Array([0, 1]),
          orderLength: 2,
          screenLabels: false,
          largestLabel: 12,
          ...noEdges,
        },
        atlas,
      )
      const read = (glyphs: GlyphBuffer) => {
        const words = new Uint32Array(glyphs.data)
        return Array.from({ length: glyphs.count }, (_, at) => words[at * (glyphStride / 4)])
      }
      return { main: read(layer.main), highlight: read(layer.highlight) }
    }
    expect(owners(0b111)).toEqual({ main: [0], highlight: [] })
    expect(owners(0b1111)).toEqual({ main: [], highlight: [1] })
  })

  it('pushes a plate before a labelled node glyphs and keeps the padded box free', () => {
    const glyph: Glyph = {
      x: 0,
      y: 0,
      width: 10,
      height: 20,
      left: 0,
      top: 4,
      advance: 9,
      scale: 1,
    }
    const atlas = {
      height: 256,
      line: (): LineLayout => ({ width: 48, glyphs: [{ glyph, x: 0 }] }),
    } as unknown as GlyphAtlas
    const nodes = columns([
      { size: 16, label: 'plated' },
      { size: 16, label: 'beside' },
    ])
    nodes.keys.push('a', 'b')
    nodes.labelBackground[0] = 5
    nodes.outlineWidth[0] = 4
    expect(nodes.labelBackground[1]).toBe(noColor)
    const positions = new Positions()
    positions.set(0, 0, 0)
    positions.set(1, 30, 0)
    const layer = new LabelLayer()
    const order = new Uint32Array([0, 1])
    layer.select(
      {
        nodes,
        positions,
        view: { x: 0, y: 0, zoom: 1 },
        width: 800,
        height: 600,
        nodeMask: new Uint32Array(2),
        labelFlags: new Int8Array(32).fill(-1),
        highlighted: [],
        order,
        orderLength: 2,
        screenLabels: false,
        largestLabel: 12,
        ...noEdges,
      },
      atlas,
    )
    const u32 = new Uint32Array(layer.main.data)
    const f32 = new Float32Array(layer.main.data)
    expect(layer.main.count).toBe(2)
    expect(u32[1]).toBe(3 | 4)
    expect(u32[8]).toBe(5)
    expect(Array.from(f32.subarray(2, 6))).toEqual([0, 18, expect.closeTo(34.8, 4), 18])
    expect(u32[glyphStride / 4 + 1]).toBe(4)
    expect(u32[glyphStride / 4 + 8]).toBe(noColor)
  })
})

describe('edge labels', () => {
  const glyph: Glyph = { x: 0, y: 0, width: 10, height: 20, left: 0, top: 4, advance: 9, scale: 1 }
  const atlas = {
    height: 256,
    line: (text: string): LineLayout => ({ width: text.length * 12, glyphs: [{ glyph, x: 0 }] }),
  } as unknown as GlyphAtlas
  const view = { x: 0, y: 0, zoom: 1 }

  function frameOf(
    nodes: NodeColumns,
    positions: Positions,
    edges: EdgeColumns,
    extra: { edgeMask?: Uint32Array; highlightedEdges?: number[] } = {},
  ) {
    const order = new Uint32Array(edges.capacity)
    const sorted = sortEdgesByWidth(edges, order)
    return {
      nodes,
      positions,
      view,
      width: 800,
      height: 600,
      nodeMask: new Uint32Array(nodes.capacity),
      labelFlags: new Int8Array(32).fill(-1),
      highlighted: [],
      order: new Uint32Array(0),
      orderLength: 0,
      screenLabels: false,
      largestLabel: 12,
      edges,
      edgeMask: extra.edgeMask ?? new Uint32Array(edges.capacity),
      edgeLabelFlags: new Int8Array(32).fill(-1),
      highlightedEdges: extra.highlightedEdges ?? [],
      edgeOrder: order,
      edgeOrderLength: sorted.length,
      largestEdgeLabel: sorted.largest,
    }
  }

  it('anchors a label between the node borders and keeps it upright', () => {
    const nodes = columns([
      { size: 40, label: null },
      { size: 20, label: null },
    ])
    const positions = new Positions()
    positions.set(0, 100, 0)
    positions.set(1, -100, 0)
    const edges = links([{ from: 0, to: 1, label: 'x' }])
    const frame = { nodes, edges, positions, view, width: 800, height: 600 }
    const anchor: EdgeAnchor = { x: 0, y: 0, ax: 0, ay: 0, room: 0 }
    expect(edgeAnchor(frame, prepared(frame), 0, anchor)).toBe(true)
    expect(anchor.x).toBeCloseTo(400 - 5)
    expect(anchor.y).toBeCloseTo(300)
    expect([anchor.ax, anchor.ay]).toEqual([1, -0])
    expect(anchor.room).toBeCloseTo(170)
  })

  it('anchors a label between the borders of the containers an edge ends on', () => {
    const nodes = columns([
      { size: 40, label: null },
      { size: 20, label: null },
    ])
    nodes.shape[0] = containerShape
    nodes.containerBoxes = new Float32Array([60, 30, 8, 0])
    const positions = new Positions()
    positions.set(0, 100, 0)
    positions.set(1, -100, 0)
    const edges = links([{ from: 0, to: 1, label: 'x' }])
    const frame = { nodes, edges, positions, view, width: 800, height: 600 }
    const anchor: EdgeAnchor = { x: 0, y: 0, ax: 0, ay: 0, room: 0 }
    edgeAnchor(frame, prepared(frame), 0, anchor)
    expect(anchor.x).toBeCloseTo(400 - 25)
    expect(anchor.room).toBeCloseTo(130)
  })

  it('follows the bend of a parallel edge and the top of a loop', () => {
    const nodes = columns([
      { size: 20, label: null },
      { size: 20, label: null },
    ])
    const positions = new Positions()
    positions.set(0, 0, 0)
    positions.set(1, 200, 0)
    const edges = links([
      { from: 0, to: 1, label: 'x' },
      { from: 0, to: 0, label: 'y' },
    ])
    edges.bend[0] = 0.1
    edges.bend[1] = 1
    const frame = { nodes, edges, positions, view, width: 800, height: 600 }
    const anchor: EdgeAnchor = { x: 0, y: 0, ax: 0, ay: 0, room: 0 }
    edgeAnchor(frame, prepared(frame), 0, anchor)
    expect(anchor.x).toBeCloseTo(500)
    expect(anchor.y).toBeCloseTo(320)
    edgeAnchor(frame, prepared(frame), 1, anchor)
    const reach = loopReach(10, 1, loopMinimum)
    expect(anchor.x).toBeCloseTo(400 + reach * Math.SQRT1_2)
    expect(anchor.y).toBeCloseTo(300 - reach * Math.SQRT1_2)
    expect(anchor.room).toBe(Number.POSITIVE_INFINITY)
  })

  it('places edge labels that fit, with their plate, and skips overlaps and short edges', () => {
    const nodes = columns([
      { size: 10, label: null },
      { size: 10, label: null },
      { size: 10, label: null },
      { size: 10, label: null },
    ])
    const positions = new Positions()
    positions.set(0, -150, 0)
    positions.set(1, 150, 0)
    positions.set(2, -150, 2)
    positions.set(3, 150, 2)
    const edges = links([
      { from: 0, to: 1, label: 'wide', width: 3 },
      { from: 2, to: 3, label: 'under', width: 1 },
      { from: 0, to: 2, label: 'short', width: 5 },
    ])
    edges.labelBackground[0] = 6
    const layer = new LabelLayer()
    layer.select(frameOf(nodes, positions, edges), atlas)
    const u32 = new Uint32Array(layer.edgeMain.data)
    expect(layer.edgeMain.count).toBe(2)
    expect(u32[0]).toBe(0)
    expect(u32[1]).toBe(3 | 8 | 4)
    expect(u32[8]).toBe(6)
    expect(u32[glyphStride / 4 + 1]).toBe(8 | 4)
  })

  it('forces the hovered edge label into the highlight pass', () => {
    const nodes = columns([
      { size: 10, label: 'over' },
      { size: 10, label: null },
    ])
    const positions = new Positions()
    positions.set(0, 0, -16)
    positions.set(1, 200, 0)
    const edges = links([{ from: 1, to: 0, label: 'hovered' }])
    const layer = new LabelLayer()
    layer.select(
      frameOf(nodes, positions, edges, {
        edgeMask: new Uint32Array([0b10]),
        highlightedEdges: [0],
      }),
      atlas,
    )
    expect(layer.edgeMain.count).toBe(0)
    expect(layer.edgeHighlight.count).toBe(1)
  })

  it('shows an always edge label below the threshold', () => {
    const nodes = columns([
      { size: 10, label: null },
      { size: 10, label: null },
    ])
    const positions = new Positions()
    positions.set(0, -1000, 0)
    positions.set(1, 1000, 0)
    const edges = links([{ from: 0, to: 1, label: 'far' }])
    const edgeLabelFlags = new Int8Array(64).fill(-1)
    edgeLabelFlags[3] = 2
    const layer = new LabelLayer()
    const frame = {
      ...frameOf(nodes, positions, edges, { edgeMask: new Uint32Array([0b1000]) }),
      view: { x: 0, y: 0, zoom: 0.25 },
      edgeLabelFlags,
    }
    layer.select(frame, atlas)
    expect(layer.edgeMain.count).toBe(0)
    layer.select({ ...frame, alwaysEdges: [0] }, atlas)
    expect(layer.edgeMain.count).toBe(1)
  })
})

describe('end labels', () => {
  const glyph: Glyph = { x: 0, y: 0, width: 10, height: 20, left: 0, top: 4, advance: 9, scale: 1 }
  const atlas = {
    height: 256,
    line: (text: string): LineLayout => ({ width: text.length * 12, glyphs: [{ glyph, x: 0 }] }),
  } as unknown as GlyphAtlas
  const view = { x: 0, y: 0, zoom: 1 }

  function pair(from: number, to: number) {
    const nodes = columns([
      { size: 20, label: null },
      { size: 20, label: null },
    ])
    const positions = new Positions()
    positions.set(0, -100, 0)
    positions.set(1, 100, 0)
    const edges = links([{ from, to, label: null }])
    return { nodes, edges, positions, view, width: 800, height: 600 }
  }

  it('anchors each end label at its distance from the node, upright', () => {
    const frame = pair(0, 1)
    const anchor: EdgeAnchor = { x: 0, y: 0, ax: 0, ay: 0, room: 0 }
    expect(endAnchor(frame, prepared(frame), 0, true, 30, anchor)).toBe(true)
    expect([anchor.x, anchor.y, anchor.ax, anchor.ay]).toEqual([330, 300, 1, 0])
    expect(endAnchor(frame, prepared(frame), 0, false, 30, anchor)).toBe(true)
    expect([anchor.x, anchor.y]).toEqual([470, 300])
    const reversed = pair(1, 0)
    expect(endAnchor(reversed, prepared(reversed), 0, true, 30, anchor)).toBe(true)
    expect([anchor.x, anchor.ax, anchor.ay]).toEqual([470, 1, -0])
  })

  it('follows a parallel curve and gives up beyond the top of a loop', () => {
    const frame = pair(0, 1)
    frame.edges.bend[0] = 0.1
    const anchor: EdgeAnchor = { x: 0, y: 0, ax: 0, ay: 0, room: 0 }
    expect(endAnchor(frame, prepared(frame), 0, true, 30, anchor)).toBe(true)
    expect(Math.hypot(anchor.x - 300, anchor.y - 300)).toBeCloseTo(30, 1)
    expect(anchor.y).toBeGreaterThan(300)
    const loop = pair(0, 0)
    const reach = loopReach(10, 0, loopMinimum)
    expect(endAnchor(loop, prepared(loop), 0, true, reach - 5, anchor)).toBe(true)
    expect(endAnchor(loop, prepared(loop), 0, true, reach + 5, anchor)).toBe(false)
  })

  it('places end labels after the middle one, with their end and line width in the glyph kind', () => {
    const frame = pair(0, 1)
    const ends = frame.edges.useEnds()
    ends.setLabel(0, 'in')
    ends.setLabel(1, 'out')
    ends.width[0] = 2
    ends.width[1] = 4
    frame.edges.arrow[0] = arrowCodes.target
    const order = new Uint32Array(1)
    const sorted = sortEdgesByWidth(frame.edges, order)
    expect(sorted.length).toBe(1)
    const layer = new LabelLayer()
    layer.select(
      {
        ...frame,
        nodeMask: new Uint32Array(2),
        labelFlags: new Int8Array(32).fill(-1),
        highlighted: [],
        order: new Uint32Array(0),
        orderLength: 0,
        screenLabels: false,
        largestLabel: 12,
        edgeMask: new Uint32Array(1),
        edgeLabelFlags: new Int8Array(32).fill(-1),
        highlightedEdges: [],
        edgeOrder: order,
        edgeOrderLength: sorted.length,
        largestEdgeLabel: sorted.largest,
      },
      atlas,
    )
    const u32 = new Uint32Array(layer.edgeMain.data)
    const stride = glyphStride / 4
    expect(layer.edgeMain.count).toBe(2)
    expect(u32[1]).toBe(8 | (1 << 4) | (12 << 8) | (32 << 20))
    expect(u32[stride + 1]).toBe((8 | (2 << 4) | (18 << 8) | (64 << 20)) >>> 0)
  })
})

describe('sortEdgesByWidth', () => {
  it('orders living labelled edges from widest to thinnest', () => {
    const edges = links([
      { from: 0, to: 1, label: 'a', width: 1 },
      { from: 0, to: 1, label: null, width: 9 },
      { from: 0, to: 1, label: 'c', width: 4 },
      { from: 0, to: 1, label: 'd', width: 4 },
    ])
    const order = new Uint32Array(edges.capacity)
    edges.labelSize[3] = 20
    const { length, largest } = sortEdgesByWidth(edges, order)
    expect(Array.from(order.subarray(0, length))).toEqual([2, 3, 0])
    expect(largest).toBe(20)
  })
})

describe('sortDescending', () => {
  it('orders like a stable sort from largest to smallest', () => {
    let seed = 7
    const next = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    }
    const values = Float32Array.from({ length: 5000 }, (_, index) =>
      index % 7 === 0 ? 0 : index % 5 === 0 ? 12.5 : next() * 1000,
    )
    const order = Uint32Array.from({ length: 4000 }, (_, index) => index * 1.25)
    const expected = Array.from(order).sort((a, b) => (values[b] ?? 0) - (values[a] ?? 0))
    sortDescending(order, order.length, values)
    expect(Array.from(order)).toEqual(expected)
  })
})

describe('label styles', () => {
  const glyph: Glyph = { x: 0, y: 0, width: 10, height: 20, left: 0, top: 4, advance: 9, scale: 1 }
  const fitted: string[] = []
  const atlas = {
    height: 256,
    line: (text: string): LineLayout => ({ width: text.length * 10, glyphs: [{ glyph, x: 0 }] }),
    fit: (text: string, _weight: number, _font: string | null, width: number) => {
      fitted.push(`${text}:${width}`)
      return text.slice(0, 3)
    },
  } as unknown as GlyphAtlas

  function frameOf(nodes: NodeColumns, positions: Positions, zoom = 1) {
    const order = new Uint32Array(nodes.capacity)
    const sorted = sortBySize(nodes, order)
    return {
      nodes,
      positions,
      view: { x: 0, y: 0, zoom },
      width: 800,
      height: 600,
      nodeMask: new Uint32Array(nodes.capacity),
      labelFlags: new Int8Array(32).fill(-1),
      highlighted: [],
      order,
      orderLength: sorted.length,
      screenLabels: sorted.screenLabels,
      largestLabel: sorted.largest,
      ...noEdges,
    }
  }

  function records(buffer: GlyphBuffer) {
    const u32 = new Uint32Array(buffer.data)
    const f32 = new Float32Array(buffer.data)
    return Array.from({ length: buffer.count }, (_, at) => {
      const base = at * (glyphStride / 4)
      return {
        owner: u32[base],
        kind: u32[base + 1],
        x: f32[base + 2],
        y: f32[base + 3],
        color: u32[base + 8],
        size: f32[base + 9],
      }
    })
  }

  it('stacks explicit lines and aligns them to the placement', () => {
    const nodes = columns([{ size: 20, label: 'ab\nabcd' }])
    nodes.keys.push('a')
    nodes.labelPlacement[0] = 2
    nodes.labelSize[0] = 18
    nodes.labelColor[0] = 7
    const positions = new Positions()
    positions.set(0, 0, 0)
    const layer = new LabelLayer()
    layer.select(frameOf(nodes, positions), atlas)
    const [first, second] = records(layer.main)
    expect(first).toEqual({ owner: 0, kind: 2 << 4, x: 10, y: 4 - 30, color: 7, size: 18 })
    expect(second).toEqual({ owner: 0, kind: 2 << 4, x: 20, y: 4, color: 7, size: 18 })
  })

  function planned(nodes: NodeColumns, positions: Positions, zoom = 1) {
    const frame = frameOf(nodes, positions, zoom)
    const plan = new LabelPlan()
    sortBySize(nodes, frame.order, plan)
    return { ...frame, plan }
  }

  function owners(frame: Parameters<LabelLayer['select']>[0]) {
    const layer = new LabelLayer()
    layer.select(frame, atlas)
    return records(layer.main).map((record) => record.owner)
  }

  it('places the labels of ordinary nodes from its plan, largest first, where they fit', () => {
    const nodes = columns([
      { size: 20, label: 'under' },
      { size: 30, label: 'over' },
      { size: 10, label: 'apart' },
      { size: 40, label: 'outside' },
      { size: 50, label: null },
    ])
    nodes.keys.push('a', 'b', 'c', 'd', 'e')
    const positions = new Positions()
    positions.set(0, 4, 0)
    positions.set(1, 0, 0)
    positions.set(2, 200, 100)
    positions.set(3, 3000, 0)
    positions.set(4, -200, -100)
    expect(owners(planned(nodes, positions))).toEqual([1, 2])
    expect(owners(frameOf(nodes, positions))).toEqual([1, 2])
  })

  it('places the labels of ordinary nodes from its plan on the globe', () => {
    const front = geoToWorld({ longitude: -70, latitude: -20 })
    const back = geoToWorld({ longitude: 110, latitude: 20 })
    const nodes = columns([
      { size: 20, label: 'front' },
      { size: 20, label: 'back' },
    ])
    nodes.keys.push('a', 'b')
    const positions = new Positions()
    positions.set(0, front.x, front.y)
    positions.set(1, back.x, back.y)
    const globe = globeCamera({
      longitude: -70,
      latitude: -20,
      zoom: 3,
      width: 800,
      height: 600,
    })
    const view = { x: front.x, y: front.y, zoom: 8 }
    expect(owners({ ...planned(nodes, positions), view, globe })).toEqual([0])
  })

  it('keeps the title of an open group while a side of its box is on screen', () => {
    const nodes = columns([
      { size: 0, label: 'group' },
      { size: 20, label: 'item' },
    ])
    nodes.keys.push('a', 'b')
    nodes.shape[0] = containerShape
    const positions = new Positions()
    positions.set(1, 0, 0)
    const shown = (x: number, y: number, placement: number, zoom = 1) => {
      nodes.labelPlacement[0] = placement
      positions.set(0, x, y)
      const boxes = new Float32Array([1000, 1700, 0, 0, 0, 0, 0, 0])
      const plain = owners({ ...frameOf(nodes, positions, zoom), boxes })
      expect(owners({ ...planned(nodes, positions, zoom), boxes })).toEqual(plain)
      return plain.includes(0)
    }
    expect(shown(0, 1500, 1)).toBe(true)
    expect(shown(0, -1500, 0)).toBe(true)
    expect(shown(-800, 0, 2)).toBe(true)
    expect(shown(800, 0, 3)).toBe(true)
    expect(shown(0, 1650, 1, 4)).toBe(true)
    expect(shown(0, 1300, 1)).toBe(false)
    expect(shown(0, 2500, 1)).toBe(false)
    expect(shown(2500, 1500, 1)).toBe(false)
  })

  describe('of a large node whose center is far off screen', () => {
    const below = 0
    const above = 1
    const right = 2
    const left = 3
    const middle = 4

    function shown(
      [x, y]: readonly [number, number],
      placement: number,
      given: {
        readonly shape?: number
        readonly width?: number
        readonly zoom?: number
        readonly screen?: boolean
      } = {},
    ) {
      const nodes = columns([
        { size: 2000, label: 'large' },
        { size: 20, label: 'item' },
      ])
      nodes.keys.push('a', 'b')
      nodes.shape[0] = given.shape ?? 0
      nodes.width[0] = given.width ?? 0
      nodes.screenUnits[0] = given.screen ? 1 : 0
      nodes.labelPlacement[0] = placement
      const positions = new Positions()
      positions.set(0, x, y)
      positions.set(1, 0, 0)
      const plain = owners(frameOf(nodes, positions, given.zoom))
      expect(owners(planned(nodes, positions, given.zoom))).toEqual(plain)
      const always = { nodeMask: new Uint32Array([0b10, 0]), highlighted: [0] }
      const layer = new LabelLayer()
      layer.select({ ...frameOf(nodes, positions, given.zoom), ...always }, atlas)
      expect(layer.highlight.count > 0).toBe(plain.includes(0))
      return plain.includes(0)
    }

    it('shows the label beside the side of the node that is on screen', () => {
      expect(shown([0, -1200], below)).toBe(true)
      expect(shown([0, 1200], above)).toBe(true)
      expect(shown([-1200, 0], right)).toBe(true)
      expect(shown([1200, 0], left)).toBe(true)
      expect(shown([0, -900], below, { zoom: 0.9 })).toBe(true)
    })

    it('shows it beside a wide box and under a triangle', () => {
      const box = { shape: boxShape, width: 6000 }
      expect(shown([-3200, 0], right, box)).toBe(true)
      expect(shown([3200, 0], left, box)).toBe(true)
      expect(shown([0, -1200], below, box)).toBe(true)
      expect(shown([-6400, 0], right, { ...box, screen: true, zoom: 0.5 })).toBe(true)
      expect(shown([0, -600], below, { shape: triangleShape })).toBe(true)
    })

    it('shows it on the globe', () => {
      const at = geoToWorld({ longitude: -45, latitude: 0 })
      const nodes = columns([{ size: 0, label: 'large' }])
      nodes.keys.push('a')
      nodes.labelPlacement[0] = right
      const positions = new Positions()
      positions.set(0, at.x, at.y)
      const camera = { longitude: 0, latitude: 0, zoom: 4, width: 800, height: 600 }
      const globe = globeCamera(camera)
      const view = { x: 0, y: at.y, zoom: 16 }
      const ownersAt = (radius: number) => {
        nodes.size[0] = (2 * radius) / globeScale(globe, at.y)
        const plain = owners({ ...frameOf(nodes, positions), view, globe })
        expect(owners({ ...planned(nodes, positions), view, globe })).toEqual(plain)
        return plain
      }
      expect(ownersAt(20)).toEqual([])
      expect(ownersAt(800)).toEqual([0])
    })

    it('leaves it out where its own place is off screen', () => {
      expect(shown([0, -1200], above)).toBe(false)
      expect(shown([0, 1200], below)).toBe(false)
      expect(shown([0, -1200], middle)).toBe(false)
      expect(shown([1200, 0], right)).toBe(false)
      expect(shown([-1200, -1200], below)).toBe(false)
      expect(shown([0, -2400], below)).toBe(false)
    })
  })

  it('cuts long lines to the maximum width in atlas units', () => {
    fitted.length = 0
    const nodes = columns([{ size: 20, label: 'abcdef' }])
    nodes.keys.push('a')
    nodes.labelMaxWidth[0] = 60
    nodes.labelSize[0] = 12
    const positions = new Positions()
    positions.set(0, 0, 0)
    new LabelLayer().select(frameOf(nodes, positions), atlas)
    expect(fitted).toEqual(['abcdef:120'])
  })

  it('hides a label while its node is smaller than the threshold on screen, unless hovered', () => {
    const nodes = columns([{ size: 20, label: 'small' }])
    nodes.keys.push('a')
    nodes.labelMinScreenSize[0] = 30
    const positions = new Positions()
    positions.set(0, 0, 0)
    const layer = new LabelLayer()
    layer.select(frameOf(nodes, positions), atlas)
    expect(layer.main.count).toBe(0)
    layer.select(frameOf(nodes, positions, 1.6), atlas)
    expect(layer.main.count).toBe(1)
    layer.select(
      { ...frameOf(nodes, positions), nodeMask: new Uint32Array([0b10]), highlighted: [0] },
      atlas,
    )
    expect(layer.highlight.count).toBe(1)
  })

  it('keeps large labels when zoomed out past the default size', () => {
    const nodes = columns([{ size: 20, label: 'big' }])
    nodes.keys.push('a')
    nodes.labelSize[0] = 24
    const positions = new Positions()
    positions.set(0, 0, 0)
    const layer = new LabelLayer()
    layer.select(frameOf(nodes, positions, 0.5), atlas)
    expect(layer.main.count).toBe(1)
    nodes.labelSize[0] = 0
    layer.select(frameOf(nodes, positions, 0.5), atlas)
    expect(layer.main.count).toBe(0)
  })

  it('shows an always label below the threshold, at 8 pixels, before the others', () => {
    const nodes = columns([
      { size: 40, label: 'large' },
      { size: 20, label: 'always' },
    ])
    nodes.keys.push('a', 'b')
    nodes.labelMinScreenSize[1] = 30
    const positions = new Positions()
    positions.set(0, 0, 0)
    positions.set(1, 0, 0)
    const labelFlags = new Int8Array(64).fill(-1)
    labelFlags[3] = 2
    const placed: number[] = []
    const layer = new LabelLayer()
    const frame = {
      ...frameOf(nodes, positions, 0.25),
      nodeMask: new Uint32Array([0, 0b1000]),
      labelFlags,
      always: [1],
      sink: {
        node: (_index: number, label: { pixels: number }) => placed.push(label.pixels),
        edge: () => {},
      },
    }
    layer.select(frame, atlas)
    expect(records(layer.main).map((record) => record.owner)).toEqual([1])
    expect(placed).toEqual([8])
    layer.select({ ...frame, view: { x: 0, y: 0, zoom: 1 } }, atlas)
    expect(records(layer.main).map((record) => record.owner)).toEqual([1])
    layer.select({ ...frame, always: [], nodeMask: new Uint32Array([0, 0]) }, atlas)
    expect(layer.main.count).toBe(0)
  })

  it('lifts the threshold for the others of an active state', () => {
    const nodes = columns([
      { size: 20, label: 'member' },
      { size: 20, label: 'other' },
    ])
    nodes.keys.push('a', 'b')
    const positions = new Positions()
    positions.set(0, -200, 0)
    positions.set(1, 200, 0)
    const labelFlags = new Int8Array(64).fill(-1)
    labelFlags[32 + 3] = 2
    labelFlags[3] = 0
    const layer = new LabelLayer()
    layer.select(
      {
        ...frameOf(nodes, positions, 0.25),
        nodeMask: new Uint32Array([0b1000, 0]),
        labelFlags,
        others: 0b1000,
      },
      atlas,
    )
    expect(records(layer.main).map((record) => record.owner)).toEqual([1])
  })
})

describe('shape labels', () => {
  const glyph: Glyph = { x: 0, y: 0, width: 10, height: 20, left: 0, top: 4, advance: 9, scale: 1 }
  const atlas = {
    height: 256,
    generation: 0,
    line: (text: string): LineLayout => ({ width: text.length * 12, glyphs: [{ glyph, x: 0 }] }),
  } as unknown as GlyphAtlas

  interface Zone {
    readonly id: string
    readonly geometry: ShapeGeometry
    readonly name: string
    readonly node?: string
  }

  function sceneOf(
    zones: readonly Zone[],
    size = 40,
    nodeKeys: readonly string[] = [],
    label: Omit<ShapeLabelOptions<Zone>, 'text'> = {},
  ) {
    const model = createGraphModel()
    const scene = createScene()
    const definition = defineGraph({
      marks: [
        nodes(nodeKeys.map((id) => ({ id }))),
        shapes(zones, { node: 'node', label: { text: 'name', size, ...label } }),
      ],
    }) as GraphDefinition
    model.setMarks(definition.marks)
    scene.setDefinition(resolvedOf(definition))
    scene.apply(model, model.flush())
    return scene
  }

  function frameOf(
    nodes: NodeColumns,
    positions: Positions,
    store: ShapeStore,
    shapeFrame: Partial<ShapeLabelFrame> = {},
    zoom = 1,
  ) {
    const order = new Uint32Array(nodes.capacity)
    const sorted = sortBySize(nodes, order)
    return {
      nodes,
      positions,
      view: { x: 0, y: 0, zoom },
      width: 800,
      height: 600,
      nodeMask: new Uint32Array(nodes.capacity),
      labelFlags: new Int8Array(64).fill(-1),
      highlighted: [],
      order,
      orderLength: sorted.length,
      screenLabels: false,
      largestLabel: sorted.largest,
      ...noEdges,
      shapes: {
        store,
        mask: new Uint32Array(store.capacity),
        flags: new Int8Array(64).fill(-1),
        highlighted: [],
        raise: 0b111,
        others: 0,
        always: [],
        ...shapeFrame,
      },
    }
  }

  const square = { x: -100, y: -100, width: 200, height: 200 }

  it('gives way to node labels, and takes the place left free', () => {
    const { shapes: store } = sceneOf([{ id: 'zone', geometry: square, name: 'zone' }])
    const positions = new Positions()
    positions.set(0, 0, -20)
    const labeled = columns([{ size: 16, label: 'node' }])
    const layer = new LabelLayer()
    layer.select(frameOf(labeled, positions, store), atlas)
    expect(layer.main.count).toBe(1)
    expect(layer.shapeMain.count).toBe(0)
    layer.select(frameOf(columns([{ size: 16, label: null }]), positions, store), atlas)
    expect(layer.shapeMain.count).toBe(1)
    expect(layer.shapeLabels).toBe(1)
    const owner = new Uint32Array(layer.shapeMain.data)
    expect(owner[1]).toBe(4 << 4)
  })

  it('places the label of the larger shape first', () => {
    const { shapes: store } = sceneOf([
      { id: 'small', geometry: { x: -40, y: -40, width: 80, height: 80 }, name: 'small' },
      { id: 'large', geometry: square, name: 'large' },
    ])
    const layer = new LabelLayer()
    layer.select(frameOf(columns([{ size: 16, label: null }]), new Positions(), store), atlas)
    expect(layer.shapeMain.count).toBe(1)
    const owner = new Uint32Array(layer.shapeMain.data)[0]
    expect(store.keys[owner ?? -1]).toBe('large')
  })

  it('forces a hovered shape label over node labels, and follows the label levels of states', () => {
    const { shapes: store } = sceneOf([{ id: 'zone', geometry: square, name: 'zone' }])
    const positions = new Positions()
    positions.set(0, 0, -20)
    const labeled = columns([{ size: 16, label: 'node' }])
    const layer = new LabelLayer()
    layer.select(
      frameOf(labeled, positions, store, { mask: new Uint32Array([0b10]), highlighted: [0] }),
      atlas,
    )
    expect(layer.shapeHighlight.count).toBe(1)
    expect(layer.main.count).toBe(0)
    const flags = new Int8Array(64).fill(-1)
    flags[3] = 0
    const empty = columns([{ size: 16, label: null }])
    layer.select(
      frameOf(empty, positions, store, { mask: new Uint32Array([0b1000]), flags }),
      atlas,
    )
    expect(layer.shapeMain.count).toBe(0)
    flags[3] = 2
    const far = { mask: new Uint32Array([0b1000]), flags }
    layer.select(frameOf(empty, positions, store, far, 0.1), atlas)
    expect(layer.shapeMain.count).toBe(0)
    layer.select(frameOf(empty, positions, store, { ...far, always: [0] }, 0.1), atlas)
    expect(layer.shapeMain.count).toBe(1)
  })

  function placed(frame: Parameters<LabelLayer['select']>[0]) {
    const labels: { text: string[]; pixels: number }[] = []
    const layer = new LabelLayer()
    layer.select(
      {
        ...frame,
        sink: {
          node: () => {},
          edge: () => {},
          shape: (_, label) =>
            labels.push({
              text: label.block.lines.map((line) => line.text),
              pixels: label.pixels,
            }),
        },
      },
      atlas,
    )
    return { layer, labels }
  }

  it('wraps a label at the spaces to the width of its box, again when the zoom changes it', () => {
    const narrow = { x: -30, y: -100, width: 60, height: 200 }
    const zone = { id: 'zone', geometry: narrow, name: 'one two three four\nfive' }
    const scene = sceneOf([zone], 12, [], { wrap: true })
    const empty = columns([{ size: 16, label: null }])
    const near = placed(frameOf(empty, new Positions(), scene.shapes))
    expect(near.labels[0]?.text).toEqual(['one two', 'three', 'four', 'five'])
    const far = placed(frameOf(empty, new Positions(), scene.shapes, {}, 2))
    expect(far.labels[0]?.text).toEqual(['one two three four', 'five'])
  })

  it('breaks a word wider than the box between its characters', () => {
    const narrow = { x: -15, y: -100, width: 30, height: 200 }
    const scene = sceneOf([{ id: 'zone', geometry: narrow, name: 'abcdefgh' }], 12, [], {
      wrap: true,
    })
    const { labels } = placed(
      frameOf(columns([{ size: 16, label: null }]), new Positions(), scene.shapes),
    )
    expect(labels[0]?.text).toEqual(['abc', 'def', 'gh'])
  })

  it('draws a world label at its size times the zoom, and hides it under 8 pixels', () => {
    const scene = sceneOf([{ id: 'zone', geometry: square, name: 'zone' }], 10, [], {
      scale: 'world',
    })
    const empty = columns([{ size: 16, label: null }])
    const near = placed(frameOf(empty, new Positions(), scene.shapes, {}, 2))
    expect(near.labels[0]?.pixels).toBe(20)
    const glyph = new Uint32Array(near.layer.shapeMain.data)
    expect((glyph[1] ?? 0) & worldGlyph).toBe(worldGlyph)
    expect(new Float32Array(near.layer.shapeMain.data)[9]).toBe(10)
    expect(placed(frameOf(empty, new Positions(), scene.shapes, {}, 0.5)).labels).toEqual([])
    const screen = sceneOf([{ id: 'zone', geometry: square, name: 'zone' }], 10)
    const fixed = placed(frameOf(empty, new Positions(), screen.shapes, {}, 2))
    expect(fixed.labels[0]?.pixels).toBe(10)
    expect((new Uint32Array(fixed.layer.shapeMain.data)[1] ?? 0) & worldGlyph).toBe(0)
  })

  it('reads the world size of a shape in degrees in meters', () => {
    const zone: Zone = {
      id: 'zone',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 59.99],
            [0.02, 59.99],
            [0.02, 60.01],
            [0, 60.01],
            [0, 59.99],
          ],
        ],
      },
      name: 'zone',
    }
    const scene = sceneOf([zone], 100, [], { scale: 'world' })
    const middle = geoToWorld({ longitude: 0.01, latitude: 60 })
    const perMeter = 512 / (2 * Math.PI * 6_371_008.8 * Math.cos(Math.PI / 3))
    const frame = frameOf(columns([{ size: 16, label: null }]), new Positions(), scene.shapes)
    const { layer } = placed({ ...frame, view: { x: middle.x, y: middle.y, zoom: 2 ** 14 } })
    const size = new Float32Array(layer.shapeMain.data)[9] ?? 0
    expect(size / (100 * perMeter)).toBeCloseTo(1, 3)
  })

  it('never lets a label placed always give way, and moves the next labels out of its place', () => {
    const scene = sceneOf([{ id: 'zone', geometry: square, name: 'zone' }], 40, [], {
      place: 'always',
    })
    const positions = new Positions()
    positions.set(0, 0, -20)
    const layer = new LabelLayer()
    layer.select(frameOf(columns([{ size: 16, label: 'node' }]), positions, scene.shapes), atlas)
    expect(layer.shapeMain.count).toBe(1)
    expect(layer.main.count).toBe(0)
  })

  it('anchors the label of a pinned shape where its node is, and skips a waiting one', () => {
    const scene = sceneOf(
      [
        { id: 'pinned', geometry: { x: -10, y: -10, width: 20, height: 20 }, name: 'p', node: 'a' },
        { id: 'waiting', geometry: square, name: 'w', node: 'missing' },
      ],
      12,
      ['a'],
    )
    const positions = new Positions()
    positions.set(0, 300, 100)
    const anchors: [number, number][] = []
    const layer = new LabelLayer()
    layer.select(
      {
        ...frameOf(scene.nodes, positions, scene.shapes),
        sink: { node: () => {}, edge: () => {}, shape: (_, __, x, y) => anchors.push([x, y]) },
      },
      atlas,
    )
    expect(anchors).toEqual([[700, 400]])
  })

  it('anchors the label of a pinned shape at its node on the globe, never on the far side', () => {
    const scene = sceneOf(
      [
        { id: 'front', geometry: { x: -1, y: -1, width: 2, height: 2 }, name: 'f', node: 'a' },
        { id: 'back', geometry: { x: -1, y: -1, width: 2, height: 2 }, name: 'b', node: 'b' },
      ],
      12,
      ['a', 'b'],
    )
    const front = geoToWorld({ longitude: -70, latitude: -20 })
    const back = geoToWorld({ longitude: 110, latitude: 20 })
    const positions = new Positions()
    positions.set(0, front.x, front.y)
    positions.set(1, back.x, back.y)
    const shot = { longitude: -70, latitude: -20, zoom: 3, width: 800, height: 600 }
    const anchors: [number, number][] = []
    const layer = new LabelLayer()
    layer.select(
      {
        ...frameOf(scene.nodes, positions, scene.shapes),
        view: { x: front.x, y: front.y, zoom: 8 },
        globe: globeCamera(shot),
        sink: { node: () => {}, edge: () => {}, shape: (_, __, x, y) => anchors.push([x, y]) },
      },
      atlas,
    )
    expect(anchors).toHaveLength(1)
    expect(anchors[0]?.[0]).toBeCloseTo(400)
    expect(anchors[0]?.[1]).toBeCloseTo(300)
  })
})

describe('hull labels', () => {
  const glyph: Glyph = { x: 0, y: 0, width: 10, height: 20, left: 0, top: 4, advance: 9, scale: 1 }
  const atlas = {
    height: 256,
    line: (text: string): LineLayout => ({ width: text.length * 24, glyphs: [{ glyph, x: 0 }] }),
  } as unknown as GlyphAtlas

  function hullOf(
    id: number,
    text: string,
    x: number,
    y: number,
    options: { extent?: number; count?: number; background?: number } = {},
  ): HullShape {
    const outline = new Outline()
    outline.push(x, y, 0, -1, 0)
    const label = new HullLabel(id)
    label.text = text
    label.x = x
    label.y = y
    label.extent = options.extent ?? 200
    label.count = options.count ?? 1
    label.background = options.background ?? noColor
    return { outline, fill: 0, stroke: 0, strokeWidth: 2, padding: 16, label }
  }

  function frameOf(nodes: NodeColumns, positions: Positions, hulls: HullShape[], zoom = 1) {
    const order = new Uint32Array(nodes.capacity)
    const sorted = sortBySize(nodes, order)
    return {
      nodes,
      positions,
      view: { x: 0, y: 0, zoom },
      width: 800,
      height: 600,
      nodeMask: new Uint32Array(nodes.capacity),
      labelFlags: new Int8Array(32).fill(-1),
      highlighted: [],
      order,
      orderLength: sorted.length,
      screenLabels: sorted.screenLabels,
      largestLabel: sorted.largest,
      hulls,
      ...noEdges,
    }
  }

  function owners(buffer: GlyphBuffer): number[] {
    const words = new Uint32Array(buffer.data)
    return Array.from({ length: buffer.count }, (_, at) => words[at * (glyphStride / 4)] ?? -1)
  }

  it('sits centered above the top of the hull, past its padding and outline', () => {
    const placed: { x: number; y: number; top: number; pixels: number }[] = []
    const layer = new LabelLayer()
    const nodes = columns([{ size: 10, label: null }])
    layer.select(
      {
        ...frameOf(nodes, new Positions(), [hullOf(7, 'Name', 100, 50)]),
        sink: {
          node: () => {},
          edge: () => {},
          hull: (_, label, x, y) => placed.push({ x, y, top: label.top, pixels: label.pixels }),
        },
      },
      atlas,
    )
    expect(placed).toEqual([{ x: 500, y: 350 - 16 - 1 - 3, top: -30, pixels: 12 }])
    expect(owners(layer.hullMain)).toEqual([7])
    const kind = new Uint32Array(layer.hullMain.data)[1] ?? 0
    expect(kind & hullGlyph).toBe(hullGlyph)
    expect(layer.hullLabels).toBe(1)
    expect(layer.main.count + layer.edgeMain.count).toBe(0)
  })

  it('comes after hovered labels and before the other node labels', () => {
    const nodes = columns([
      { size: 10, label: 'node' },
      { size: 10, label: 'hover' },
    ])
    const positions = new Positions()
    positions.set(0, 0, -40)
    positions.set(1, 0, -40)
    const layer = new LabelLayer()
    const frame = frameOf(nodes, positions, [hullOf(3, 'Hull', 0, 0)])
    layer.select(frame, atlas)
    expect(owners(layer.hullMain)).toEqual([3])
    expect(owners(layer.main)).toEqual([])
    layer.select({ ...frame, nodeMask: new Uint32Array([0, 0b10]), highlighted: [1] }, atlas)
    expect(owners(layer.highlight)).toEqual([1])
    expect(owners(layer.hullMain)).toEqual([])
  })

  it('places the hull with the most members first', () => {
    const layer = new LabelLayer()
    const nodes = columns([{ size: 10, label: null }])
    const hulls = [hullOf(1, 'Small', 0, 0, { count: 2 }), hullOf(2, 'Large', 0, 0, { count: 9 })]
    layer.select(frameOf(nodes, new Positions(), hulls), atlas)
    expect(owners(layer.hullMain)).toEqual([2])
  })

  it('keeps its size while the hull is wider than the text, then shrinks and hides with it', () => {
    const nodes = columns([{ size: 10, label: null }])
    const pixels = (extent: number, zoom: number) => {
      const seen: number[] = []
      new LabelLayer().select(
        {
          ...frameOf(nodes, new Positions(), [hullOf(1, 'Long name', 0, 0, { extent })], zoom),
          sink: { node: () => {}, edge: () => {}, hull: (_, label) => seen.push(label.pixels) },
        },
        atlas,
      )
      return seen
    }
    expect(pixels(400, 0.3)).toEqual([12])
    expect(pixels(400, 0.1)).toEqual([expect.closeTo((12 * (40 + 32)) / 108, 6)])
    expect(pixels(40, 0.05)).toEqual([])
  })

  it('pushes a plate before its glyphs', () => {
    const layer = new LabelLayer()
    const nodes = columns([{ size: 10, label: null }])
    layer.select(frameOf(nodes, new Positions(), [hullOf(4, 'A', 0, 0, { background: 5 })]), atlas)
    const words = new Uint32Array(layer.hullMain.data)
    expect(layer.hullMain.count).toBe(2)
    expect((words[1] ?? 0) & 3).toBe(3)
    expect(words[8]).toBe(5)
  })

  it('stays on the side of the globe that faces the camera', () => {
    const front = geoToWorld({ longitude: -70, latitude: -20 })
    const back = geoToWorld({ longitude: 110, latitude: 20 })
    const seen: number[] = []
    const nodes = columns([{ size: 10, label: null }])
    new LabelLayer().select(
      {
        ...frameOf(nodes, new Positions(), [
          hullOf(1, 'Front', front.x, front.y),
          hullOf(2, 'Back', back.x, back.y),
        ]),
        view: { x: front.x, y: front.y, zoom: 8 },
        globe: globeCamera({ longitude: -70, latitude: -20, zoom: 3, width: 800, height: 600 }),
        sink: { node: () => {}, edge: () => {}, hull: (shape) => seen.push(shape.label?.id ?? 0) },
      },
      atlas,
    )
    expect(seen).toEqual([1])
  })
})
