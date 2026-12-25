import { describe, expect, it } from 'vitest'
import { createGraphModel } from '../core/graph-model'
import { atlasFontSize, placementDirections } from '../core/label-metrics'
import { secondaryWeight, type TextWidth } from '../core/label-width'
import { placedShare, shapeExtent } from '../core/node-shape'
import { Positions, placeNodes } from '../core/positions'
import { createScene } from '../core/scene'
import { StateBuffers } from '../core/state-buffers'
import { fitBounds, viewProjection } from '../core/view'
import { defineGraph } from '../define-graph'
import { type ExportFrame, screenExtent } from '../export/frame'
import { type Box, labelBox, selectLabels } from '../export/labels'
import { nodes } from '../marks'
import { resolvedOf } from '../resolved-definition'
import type { LabelPlacement, NodeOptions, NodeShape, View } from '../types'
import type { LineLayout } from '../webgl/glyph-atlas'
import type { TextMeasure } from '../webgl/label-layer'
import { nodeBounds } from './framing'
import { fitWithLabels } from './label-room'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly size: number
  readonly label: string | null
  readonly second: string | null
  readonly shape: NodeShape
  readonly placement: LabelPlacement
  readonly plate: string | null
  readonly font: number
  readonly outline: number
  readonly least: number
}

const viewport = { width: 800, height: 600 }
const limits = { minZoom: 1e-3, maxZoom: 64 }
const padding = { top: 20, right: 30, bottom: 40, left: 10 }
const sight = { zoom: 1, time: null, layers: null, hide: null }

const width: TextWidth = (text, weight) => text.length * (weight === secondaryWeight ? 0.5 : 0.6)
const measure: TextMeasure = {
  height: 256,
  generation: 0,
  line: (text, weight): LineLayout => ({
    width: width(text, weight, null) * atlasFontSize,
    glyphs: [],
  }),
  fit: (text) => text,
}

const base: Item = {
  id: 'a',
  x: 0,
  y: 0,
  size: 10,
  label: null,
  second: null,
  shape: 'circle',
  placement: 'bottom',
  plate: null,
  font: 12,
  outline: 0,
  least: 0,
}

function setup(items: readonly Item[], options: Partial<NodeOptions<Item>> = {}) {
  const definition = defineGraph({
    marks: [
      nodes(items, {
        x: 'x',
        y: 'y',
        size: (item) => item.size,
        shape: (item) => item.shape,
        outline: (item) => (item.outline > 0 ? '#000' : null),
        outlineWidth: (item) => item.outline,
        label: {
          text: 'label',
          secondary: 'second',
          placement: (item) => item.placement,
          background: (item) => item.plate,
          size: (item) => item.font,
          minScreenSize: (item) => item.least,
        },
        ...options,
      }),
    ],
    scales: { size: (value) => value },
  })
  const model = createGraphModel()
  const scene = createScene(width)
  model.setMarks(definition.marks)
  scene.setDefinition(resolvedOf(definition))
  const changes = model.flush()
  scene.apply(model, changes)
  const positions = new Positions()
  placeNodes(model, positions, changes)
  const states = new StateBuffers()
  states.reserve(scene.nodes.capacity, scene.edges.capacity)
  const box = nodeBounds(scene.nodes, null, positions, null, positions)
  if (!box) throw new Error('no nodes')
  const plain = fitBounds(box, viewport, padding, limits)
  let measured = 0
  const fitted = fitWithLabels(
    {
      nodes: scene.nodes,
      indices: null,
      at: positions,
      container: () => box,
      sight,
      width: (text, weight, font) => {
        measured++
        return width(text, weight, font)
      },
    },
    box,
    viewport,
    padding,
    limits,
  )
  return {
    source: { nodes: scene.nodes, edges: scene.edges, positions, states },
    plain,
    fitted,
    measured,
  }
}

function drawn({ source }: Pick<ReturnType<typeof setup>, 'source'>, view: View): Box {
  const frame: ExportFrame = { view, ...viewport } as ExportFrame
  const projection = viewProjection(view, viewport)
  const out: Box = {
    left: Number.POSITIVE_INFINITY,
    top: Number.POSITIVE_INFINITY,
    right: Number.NEGATIVE_INFINITY,
    bottom: Number.NEGATIVE_INFINITY,
  }
  const grow = (left: number, top: number, right: number, bottom: number) => {
    out.left = Math.min(out.left, left)
    out.top = Math.min(out.top, top)
    out.right = Math.max(out.right, right)
    out.bottom = Math.max(out.bottom, bottom)
  }
  const { nodes: columns, positions } = source
  const at = (index: number) =>
    projection.screen({ x: positions.x(index), y: positions.y(index) }, { x: 0, y: 0 })
  for (let index = 0; index < columns.capacity; index++) {
    if (columns.alive[index] !== 1) continue
    const point = at(index)
    const { side, top, bottom } = shapeExtent(columns.shape[index])
    const across = screenExtent(columns, null, index, view.zoom, 0) * side
    const along = screenExtent(columns, null, index, view.zoom, 1)
    grow(point.x - across, point.y - along * top, point.x + across, point.y + along * bottom)
  }
  const local: Box = { left: 0, top: 0, right: 0, bottom: 0 }
  selectLabels(source, frame, 'all', measure, {
    node: (index, label) => {
      const scale = label.pixels / atlasFontSize
      const [dx, dy] = placementDirections[label.placement] ?? [0, 1]
      const reach =
        label.placement === 4
          ? 0
          : screenExtent(columns, null, index, view.zoom, dx !== 0 ? 0 : 1) *
              placedShare(columns.shape[index], label.placement) +
            (columns.outlineWidth[index] ?? 0) +
            3
      const point = at(index)
      const x = point.x + dx * reach
      const y = point.y + dy * reach
      labelBox({ ...label }, local)
      const halo = label.plate ? 0 : 1.6
      grow(
        x + (local.left + halo) * scale,
        y + (local.top + halo) * scale,
        x + (local.right - halo) * scale,
        y + (local.bottom - halo) * scale,
      )
    },
    edge: () => {},
    shape: () => {},
    hull: () => {},
  })
  return out
}

function generator(seed: number) {
  let state = seed
  return () => {
    state = (state * 1_103_515_245 + 12_345) & 0x7fffffff
    return state / 0x7fffffff
  }
}

function pick<T>(random: () => number, values: readonly [T, ...T[]]): T {
  return values[Math.floor(random() * values.length)] ?? values[0]
}

function sample(seed: number): { items: Item[]; options: Partial<NodeOptions<Item>> } {
  const random = generator(seed)
  const spread = pick(random, [20, 200, 2_000, 20_000])
  const count = 1 + Math.floor(random() * 40)
  const text = (most: number) => 'n'.repeat(1 + Math.floor(random() * most))
  const plated = random() < 0.3
  const items = Array.from(
    { length: count },
    (_, id): Item => ({
      id: `${id}`,
      x: (random() - 0.5) * spread * pick(random, [1, 1, 3]),
      y: (random() - 0.5) * spread,
      size: 4 + random() * 20,
      label: random() < 0.9 ? (random() < 0.2 ? `${text(9)}\n${text(12)}` : text(18)) : null,
      second: random() < 0.3 ? text(20) : null,
      shape: pick(random, ['circle', 'square', 'diamond', 'triangle', 'box']),
      placement: pick(random, ['bottom', 'top', 'left', 'right', 'center']),
      plate: plated && random() < 0.6 ? '#fff' : null,
      font: pick(random, [0, 10, 12, 16]) || 12,
      outline: random() < 0.2 ? 3 : 0,
      least: 0,
    }),
  )
  const units: 'world' | 'screen' = random() < 0.5 ? 'world' : 'screen'
  const scaled = units === 'screen' && random() < 0.3
  return { items, options: scaled ? { units, sizeScale: { growth: 1.3 } } : { units } }
}

describe('fitWithLabels', () => {
  it('holds every drawn label inside the padding, and no more than it needs', () => {
    let shrunk = 0
    for (let seed = 1; seed <= 400; seed++) {
      const { items, options } = sample(seed)
      const made = setup(items, options)
      const { plain, fitted } = made
      expect(fitted.zoom).toBeLessThanOrEqual(plain.zoom * (1 + 1e-9))
      if (fitted.zoom <= plain.zoom * 0.2501) continue
      const box = drawn(made, fitted)
      const free = {
        left: box.left - padding.left,
        top: box.top - padding.top,
        right: viewport.width - padding.right - box.right,
        bottom: viewport.height - padding.bottom - box.bottom,
      }
      const slack = Math.min(free.left, free.top, free.right, free.bottom)
      expect(slack, `seed ${seed}`).toBeGreaterThan(-0.05)
      expect(Math.abs(free.left - free.right), `seed ${seed}`).toBeLessThan(0.1)
      expect(Math.abs(free.top - free.bottom), `seed ${seed}`).toBeLessThan(0.1)
      if (fitted.zoom < plain.zoom * 0.999) {
        shrunk++
        expect(slack, `seed ${seed}`).toBeLessThan(options.sizeScale ? 8 : 0.05)
      }
    }
    expect(shrunk).toBeGreaterThan(200)
  })

  it('changes nothing for nodes in world units without labels', () => {
    const items = [base, { ...base, id: 'b', x: 300, y: 80 }]
    const { plain, fitted } = setup(items)
    expect(fitted.zoom).toBeCloseTo(plain.zoom, 9)
    expect(fitted.x).toBeCloseTo(plain.x, 9)
    expect(fitted.y).toBeCloseTo(plain.y, 9)
  })

  it('leaves out a label larger than the view and keeps a quarter of the zoom', () => {
    const wide = { ...base, label: 'n'.repeat(400) }
    const far = { ...base, id: 'b', x: 300 }
    const alone = setup([wide, far], { units: 'screen' })
    const without = setup([base, far], { units: 'screen' })
    expect(alone.fitted).toEqual(without.fitted)

    const left: Item = { ...base, label: 'n'.repeat(70), placement: 'left' }
    const right: Item = { ...far, label: 'n'.repeat(70), placement: 'right' }
    const crowded = setup([left, right], { units: 'screen' })
    expect(crowded.fitted.zoom).toBeCloseTo(crowded.plain.zoom / 4, 9)
  })

  it('leaves out a label that its node is too small to show', () => {
    const items: Item[] = [
      { ...base, label: 'n'.repeat(20), placement: 'left', least: 1_000 },
      { ...base, id: 'b', x: 300, label: 'n'.repeat(20), placement: 'right', least: 1_000 },
    ]
    const hidden = setup(items)
    expect(hidden.fitted.zoom).toBeCloseTo(hidden.plain.zoom, 9)
    const shown = setup(items.map((item) => ({ ...item, least: 0 })))
    expect(shown.fitted.zoom).toBeLessThan(shown.plain.zoom * 0.8)
  })

  it('measures only the labels near the border', () => {
    const items = Array.from(
      { length: 10_000 },
      (_, id): Item => ({
        ...base,
        id: `${id}`,
        x: (id % 100) * 40,
        y: Math.floor(id / 100) * 40,
        label: `node ${id}`,
      }),
    )
    expect(setup(items, { units: 'screen' }).measured).toBeLessThan(2_000)
  })
})
