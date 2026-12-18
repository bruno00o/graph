import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TiltGestureContext } from '../core/tilt-engine'
import { defaultZoomLimits, viewProjection } from '../core/view'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { shapes } from '../shapes'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { stackedLayers } from '../tilt'
import { createTiltGesture } from '../tilt/gesture'
import { automaticTiltGap } from '../tilt/layout'
import { resolveTiltOptions } from '../tilt/options'
import type { Point, View } from '../types'
import type { GraphViewEvent } from './events'
import { nodeBounds } from './framing'
import { internalsOf } from './internals'
import { createGraphHost, type GraphInstance, type RendererFactory } from './mount-graph'
import type { RenderFrame } from './renderer'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

const viewport = { width: 800, height: 600 }
const flat: View = { x: 0, y: 0, zoom: 1 }
const keyPitch = Math.PI / 18
const keyYaw = Math.PI / 12
const ground: Item[] = [
  { id: 'a', x: -100, y: -50 },
  { id: 'b', x: 300, y: 150 },
]
const raised: Item[] = [
  { id: 'c', x: -100, y: -50 },
  { id: 'd', x: 300, y: 150 },
]
const links: Link[] = [
  { id: 'ab', from: 'a', to: 'b' },
  { id: 'cd', from: 'c', to: 'd' },
  { id: 'ac', from: 'a', to: 'c' },
]
const reduced = {
  matches: false,
  addEventListener: () => {},
  removeEventListener: () => {},
}

function definition(maxPitch?: number, keyboard = true) {
  return defineGraph({
    marks: [
      edges<Link>(links, { source: 'from', target: 'to' }),
      nodes<Item>(ground, { x: 'x', y: 'y' }),
      nodes<Item>(raised, { x: 'x', y: 'y', layer: 'high' }),
    ],
    layout: null,
    interaction: { keyboard },
    tilt: stackedLayers({ gap: 120, heights: { high: 120 }, maxPitch }),
  })
}

function shapeDefinition() {
  return defineGraph({
    marks: [
      shapes([{ id: 'zone', geometry: { x: -400, y: -300, width: 100, height: 100 } }]),
      nodes<Item>(ground, { x: 'x', y: 'y' }),
      nodes<Item>(raised, { x: 'x', y: 'y', layer: 'high' }),
    ],
    layout: null,
    tilt: stackedLayers({ gap: 120, heights: { high: 120 }, maxPitch: 1 }),
  })
}

function farDefinition(far: Item[], planes = true) {
  return defineGraph({
    marks: [
      nodes<Item>(ground, { x: 'x', y: 'y' }),
      nodes<Item>(far, { x: 'x', y: 'y', layer: 'high' }),
    ],
    layout: null,
    tilt: stackedLayers({ heights: { high: 120 }, maxPitch: 1, planes }),
  })
}

interface MountOptions {
  readonly definition?: ReturnType<typeof defineGraph>
  readonly view?: View
  readonly controlled?: boolean
  readonly onViewChange?: (event: GraphViewEvent) => void
  readonly renderer?: RendererFactory
}

let dom: FakeDom

function mount(options: MountOptions = {}): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const view = options.view ?? flat
  const graph = createGraphHost(
    container,
    {
      definition: options.definition ?? definition(1),
      ariaLabel: 'graph',
      ...(options.controlled
        ? { view, onViewChange: options.onViewChange ?? (() => {}) }
        : { initialView: view }),
    },
    options.renderer ?? fakeRenderer,
  )
  dom.flushFrames()
  return graph
}

function pointer(
  graph: GraphInstance,
  type: string,
  point: Point,
  init: PointerEventInit = {},
): void {
  const canvas = graph.element.querySelector('canvas')
  if (!canvas) throw new Error('no canvas')
  canvas.dispatchEvent(
    new PointerEvent(type, {
      clientX: point.x,
      clientY: point.y,
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      bubbles: true,
      ...init,
    }),
  )
}

function shiftDrag(graph: GraphInstance, from: Point, to: Point): void {
  pointer(graph, 'pointerdown', from, { shiftKey: true })
  pointer(graph, 'pointermove', to, { shiftKey: true })
  pointer(graph, 'pointerup', to, { shiftKey: true })
}

function touch(graph: GraphInstance, type: string, id: number, point: Point): void {
  pointer(graph, type, point, {
    pointerId: id,
    pointerType: 'touch',
    isPrimary: id === 1,
    shiftKey: true,
  })
}

function press(graph: GraphInstance, key: string, init: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  graph.element.dispatchEvent(event)
  dom.flushFrames()
  return event.defaultPrevented
}

beforeEach(() => {
  reduced.matches = false
  vi.stubGlobal('matchMedia', () => reduced)
  dom = installDom()
})

afterEach(() => {
  vi.restoreAllMocks()
  dom.restore()
})

describe('tilt gesture', () => {
  it('scales rendered heights with pitch and caps them at maxPitch', () => {
    let frame: RenderFrame | null = null
    const renderer: RendererFactory = () => ({
      ...fakeRenderer(),
      render(input) {
        frame = input
        return -1
      },
    })
    const graph = mount({ renderer })
    const height = (): number | null => {
      const current = frame
      if (!current?.tilt) return null
      const internals = internalsOf(graph, 'test')
      const index = internals.indexOf('nodes', 'c')
      const slot = internals.scene.nodes.slot[index] ?? -1
      return current.tilt.layout.nodeHeights[slot] ?? null
    }
    graph.view.set({ ...flat, yaw: 0.4, pitch: 0.5 })
    dom.flushFrames()
    expect(height()).toBeCloseTo(60)
    graph.view.set({ ...flat, yaw: 0.4, pitch: 1 })
    dom.flushFrames()
    expect(height()).toBeCloseTo(120)
    graph.view.set({ ...flat, yaw: 0.4, pitch: 1.4 })
    dom.flushFrames()
    expect(height()).toBeCloseTo(120)
    graph.view.set({ ...flat, yaw: 0.4 })
    dom.flushFrames()
    expect(height()).toBe(0)
    graph.destroy()
  })

  it('uses 240 pixels and 0.006 rad per pixel from empty space', () => {
    const graph = mount()
    pointer(graph, 'pointerdown', { x: 40, y: 520 }, { shiftKey: true })
    pointer(graph, 'pointermove', { x: 140, y: 280 }, { shiftKey: true })
    expect(graph.view.get().pitch).toBeCloseTo(1)
    expect(graph.view.get().yaw).toBeCloseTo(0.6)
    pointer(graph, 'pointerup', { x: 140, y: 280 }, { shiftKey: true })
    graph.destroy()

    const defaultGraph = mount({ definition: definition() })
    shiftDrag(defaultGraph, { x: 40, y: 520 }, { x: 40, y: 280 })
    expect(defaultGraph.view.get().pitch).toBeCloseTo((62 * Math.PI) / 180)
    expect(defaultGraph.view.get().yaw).toBeUndefined()
    defaultGraph.destroy()
  })

  it('does not start from a node, an edge or a shape', () => {
    const nodeGraph = mount()
    const position = nodeGraph.positions.get('a')
    if (!position) throw new Error('no node position')
    const node = nodeGraph.view.toScreen(position)
    expect(nodeGraph.pick(node)?.kind).toBe('node')
    shiftDrag(nodeGraph, node, { x: node.x, y: node.y - 120 })
    expect(nodeGraph.view.get().pitch).toBeUndefined()
    expect(nodeGraph.view.get().yaw).toBeUndefined()
    nodeGraph.destroy()

    const edgeGraph = mount()
    const a = edgeGraph.positions.get('a')
    const b = edgeGraph.positions.get('b')
    if (!a || !b) throw new Error('no edge positions')
    const sa = edgeGraph.view.toScreen(a)
    const sb = edgeGraph.view.toScreen(b)
    const edge = { x: (sa.x + sb.x) / 2, y: (sa.y + sb.y) / 2 }
    expect(edgeGraph.pick(edge)?.kind).toBe('edge')
    shiftDrag(edgeGraph, edge, { x: edge.x, y: edge.y - 120 })
    expect(edgeGraph.view.get().pitch).toBeUndefined()
    expect(edgeGraph.view.get().yaw).toBeUndefined()
    edgeGraph.destroy()

    const shapeGraph = mount({ definition: shapeDefinition() })
    const shape = { x: 50, y: 50 }
    expect(shapeGraph.pick(shape)?.kind).toBe('shape')
    shiftDrag(shapeGraph, shape, { x: 50, y: 170 })
    expect(shapeGraph.view.get().pitch).toBeUndefined()
    expect(shapeGraph.view.get().yaw).toBeUndefined()
    shapeGraph.destroy()
  })

  it('rotates around the displayed stack center at mid-height', () => {
    const view: View = { x: 0, y: 0, zoom: 1, yaw: 0.2, pitch: 0.5 }
    const graph = mount({ view })
    const center = { x: 100, y: 50 }
    const height = 30
    const before = viewProjection(view, viewport).screen(center, { x: 0, y: 0 }, height)
    expect(Math.hypot(before.x - 400, before.y - 300)).toBeGreaterThan(20)
    pointer(graph, 'pointerdown', { x: 40, y: 520 }, { shiftKey: true })
    pointer(graph, 'pointermove', { x: 90, y: 520 }, { shiftKey: true })
    const moved = graph.view.get()
    expect(moved.yaw).toBeCloseTo(0.5)
    expect(moved.pitch).toBe(0.5)
    const after = viewProjection(moved, viewport).screen(center, { x: 0, y: 0 }, height)
    expect(after.x).toBeCloseTo(before.x, 8)
    expect(after.y).toBeCloseTo(before.y, 8)
    pointer(graph, 'pointerup', { x: 90, y: 520 }, { shiftKey: true })
    graph.destroy()
  })

  it('excludes hidden layers from the rotation center', () => {
    const far: Item[] = [
      { id: 'c', x: -1000, y: -1000 },
      { id: 'd', x: 1000, y: 1000 },
    ]
    const graph = mount({
      definition: farDefinition(far),
      view: { x: 0, y: 0, zoom: 0.2, yaw: 0.2, pitch: 0.5 },
    })
    graph.layers.hide(['high'])
    dom.flushFrames()
    const center = { x: 100, y: 50 }
    const before = viewProjection(graph.view.get(), viewport).screen(center, { x: 0, y: 0 })
    pointer(graph, 'pointerdown', { x: 40, y: 520 }, { shiftKey: true })
    pointer(graph, 'pointermove', { x: 90, y: 520 }, { shiftKey: true })
    const after = viewProjection(graph.view.get(), viewport).screen(center, { x: 0, y: 0 })
    expect(after.x).toBeCloseTo(before.x, 8)
    expect(after.y).toBeCloseTo(before.y, 8)
    pointer(graph, 'pointerup', { x: 90, y: 520 }, { shiftKey: true })
    graph.destroy()
  })

  it('keeps every drawn plane in frame when hidden layers extend the bounds', () => {
    const far: Item[] = [
      { id: 'c', x: -1000, y: -1000 },
      { id: 'd', x: 1000, y: 1000 },
    ]
    const graph = mount({
      definition: farDefinition(far),
      view: { x: 0, y: 0, zoom: 1, yaw: 0.2, pitch: 0.5 },
    })
    graph.layers.hide(['high'])
    dom.flushFrames()
    pointer(graph, 'pointerdown', { x: 40, y: 520 }, { shiftKey: true })
    pointer(graph, 'pointermove', { x: 540, y: 520 }, { shiftKey: true })
    dom.flushFrames()
    const view = graph.view.get()
    const internals = internalsOf(graph, 'test')
    const base = nodeBounds(
      internals.scene.nodes,
      null,
      internals.positions,
      null,
      internals.positions,
    )
    if (!base) throw new Error('no bounds')
    const margin = Math.max(8, automaticTiltGap(base) / 8)
    const bounds = {
      minX: base.minX - margin,
      minY: base.minY - margin,
      maxX: base.maxX + margin,
      maxY: base.maxY + margin,
    }
    const scale = Math.min(1, view.pitch ?? 0)
    const projection = viewProjection(view, viewport)
    for (const x of [bounds.minX, bounds.maxX]) {
      for (const y of [bounds.minY, bounds.maxY]) {
        for (const height of [0, 120 * scale]) {
          const point = projection.screen({ x, y }, { x: 0, y: 0 }, height)
          expect(point.x).toBeGreaterThanOrEqual(32 - 1e-7)
          expect(point.x).toBeLessThanOrEqual(viewport.width - 32 + 1e-7)
          expect(point.y).toBeGreaterThanOrEqual(32 - 1e-7)
          expect(point.y).toBeLessThanOrEqual(viewport.height - 32 + 1e-7)
        }
      }
    }
    pointer(graph, 'pointerup', { x: 540, y: 520 }, { shiftKey: true })
    graph.destroy()
  })

  it('ignores disabled planes when framing hidden layers', () => {
    const far: Item[] = [
      { id: 'c', x: -1000, y: -1000 },
      { id: 'd', x: 1000, y: 1000 },
    ]
    const graph = mount({
      definition: farDefinition(far, false),
      view: { x: 0, y: 0, zoom: 1, yaw: 0.2, pitch: 0.5 },
    })
    graph.layers.hide(['high'])
    dom.flushFrames()
    pointer(graph, 'pointerdown', { x: 40, y: 520 }, { shiftKey: true })
    pointer(graph, 'pointermove', { x: 90, y: 520 }, { shiftKey: true })
    expect(graph.view.get().zoom).toBe(1)
    expect(graph.view.get().yaw).toBeCloseTo(0.5)
    pointer(graph, 'pointerup', { x: 90, y: 520 }, { shiftKey: true })
    graph.destroy()
  })

  it('recenters without zooming in when the pivot anchor is off screen', () => {
    const graph = mount({ view: { x: 2000, y: 1500, zoom: 0.2, pitch: 0.8 } })
    pointer(graph, 'pointerdown', { x: 40, y: 520 }, { shiftKey: true })
    pointer(graph, 'pointermove', { x: 140, y: 520 }, { shiftKey: true })
    dom.flushFrames()
    const view = graph.view.get()
    expect(view.zoom).toBe(0.2)
    const scale = Math.min(1, view.pitch ?? 0)
    const projection = viewProjection(view, viewport)
    for (const item of [...ground, ...raised]) {
      const height = item.id === 'c' || item.id === 'd' ? 120 * scale : 0
      const point = projection.screen(item, { x: 0, y: 0 }, height)
      expect(point.x).toBeGreaterThanOrEqual(32 - 1e-7)
      expect(point.x).toBeLessThanOrEqual(viewport.width - 32 + 1e-7)
      expect(point.y).toBeGreaterThanOrEqual(32 - 1e-7)
      expect(point.y).toBeLessThanOrEqual(viewport.height - 32 + 1e-7)
    }
    pointer(graph, 'pointerup', { x: 140, y: 520 }, { shiftKey: true })
    graph.destroy()
  })

  it('keeps the displayed nodes in frame through a half turn', () => {
    const graph = mount({ view: { ...flat, pitch: 0.8 } })
    graph.view.fit({ duration: 0 })
    dom.flushFrames()
    pointer(graph, 'pointerdown', { x: 40, y: 520 }, { shiftKey: true })
    for (const x of [140, 240, 340, 440, 540]) {
      pointer(graph, 'pointermove', { x, y: 520 }, { shiftKey: true })
      dom.flushFrames()
      const view = graph.view.get()
      const scale = Math.min(1, view.pitch ?? 0)
      for (const item of [...ground, ...raised]) {
        const height = item.id === 'c' || item.id === 'd' ? 120 * scale : 0
        const point = viewProjection(view, viewport).screen(item, { x: 0, y: 0 }, height)
        expect(point.x).toBeGreaterThanOrEqual(32 - 1e-7)
        expect(point.x).toBeLessThanOrEqual(viewport.width - 32 + 1e-7)
        expect(point.y).toBeGreaterThanOrEqual(32 - 1e-7)
        expect(point.y).toBeLessThanOrEqual(viewport.height - 32 + 1e-7)
      }
    }
    pointer(graph, 'pointerup', { x: 540, y: 520 }, { shiftKey: true })
    graph.destroy()
  })

  it('glides below 0.03 rad to an exact flat view on release', () => {
    const graph = mount()
    pointer(graph, 'pointerdown', { x: 40, y: 520 }, { shiftKey: true })
    pointer(graph, 'pointermove', { x: 60, y: 515 }, { shiftKey: true })
    expect(graph.view.get().pitch).toBeCloseTo(5 / 240)
    expect(graph.view.get().yaw).toBeCloseTo(0.12)
    pointer(graph, 'pointerup', { x: 60, y: 515 }, { shiftKey: true })
    expect(graph.view.get().pitch).toBeCloseTo(5 / 240)
    expect(dom.pendingFrames()).toBeGreaterThan(0)
    dom.flushFrames()
    expect(Object.keys(graph.view.get()).sort()).toEqual(['x', 'y', 'zoom'])
    expect(graph.view.get().zoom).toBe(1)
    graph.destroy()
  })

  it('handles pitch keys, Shift rotation and Home', () => {
    const graph = mount()
    expect(press(graph, 'PageUp')).toBe(true)
    expect(graph.view.get().pitch).toBeCloseTo(keyPitch)
    expect(press(graph, 'PageUp')).toBe(true)
    expect(graph.view.get().pitch).toBeCloseTo(2 * keyPitch)
    expect(press(graph, 'PageUp', { shiftKey: true })).toBe(true)
    expect(graph.view.get().yaw).toBeCloseTo(keyYaw)
    expect(graph.view.get().pitch).toBeCloseTo(2 * keyPitch)
    expect(press(graph, 'PageDown')).toBe(true)
    expect(graph.view.get().pitch).toBeCloseTo(keyPitch)
    expect(press(graph, 'Home')).toBe(true)
    expect(Object.keys(graph.view.get()).sort()).toEqual(['x', 'y', 'zoom'])
    graph.destroy()
  })

  it('leaves tilt keys alone when keyboard interaction is off', () => {
    const graph = mount({ definition: definition(1, false) })
    expect(press(graph, 'PageUp')).toBe(false)
    expect(press(graph, 'PageUp', { shiftKey: true })).toBe(false)
    expect(press(graph, 'Home')).toBe(false)
    expect(graph.view.get()).toEqual(flat)
    graph.destroy()
  })

  it('jumps directly with reduced motion', () => {
    reduced.matches = true
    const graph = mount()
    pointer(graph, 'pointerdown', { x: 40, y: 520 }, { shiftKey: true })
    pointer(graph, 'pointermove', { x: 60, y: 515 }, { shiftKey: true })
    pointer(graph, 'pointerup', { x: 60, y: 515 }, { shiftKey: true })
    expect(Object.keys(graph.view.get()).sort()).toEqual(['x', 'y', 'zoom'])
    graph.element.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'PageUp', bubbles: true, cancelable: true }),
    )
    expect(graph.view.get().pitch).toBeCloseTo(keyPitch)
    graph.destroy()
  })

  it('sends every controlled pointer step as a user request', () => {
    const requests: GraphViewEvent[] = []
    const graph = mount({
      controlled: true,
      onViewChange: (event) => requests.push(event),
    })
    requests.length = 0
    pointer(graph, 'pointerdown', { x: 40, y: 520 }, { shiftKey: true })
    pointer(graph, 'pointermove', { x: 40, y: 400 }, { shiftKey: true })
    dom.flushFrames()
    pointer(graph, 'pointermove', { x: 40, y: 280 }, { shiftKey: true })
    dom.flushFrames()
    pointer(graph, 'pointerup', { x: 40, y: 280 }, { shiftKey: true })
    expect(requests).toHaveLength(2)
    expect(requests.map((event) => event.origin)).toEqual(['user', 'user'])
    expect(requests[0]?.view.pitch).toBeCloseTo(0.5)
    expect(requests[1]?.view.pitch).toBeCloseTo(1)
    expect(graph.view.get()).toEqual(flat)
    graph.destroy()
  })

  it('leaves touch to the existing pan and pinch gestures', () => {
    const graph = mount()
    touch(graph, 'pointerdown', 1, { x: 300, y: 200 })
    touch(graph, 'pointerdown', 2, { x: 500, y: 200 })
    touch(graph, 'pointermove', 2, { x: 600, y: 200 })
    expect(graph.view.get().zoom).toBeCloseTo(1.5)
    expect(graph.view.get().pitch).toBeUndefined()
    expect(graph.view.get().yaw).toBeUndefined()
    touch(graph, 'pointerup', 1, { x: 300, y: 200 })
    touch(graph, 'pointerup', 2, { x: 600, y: 200 })
    graph.destroy()
  })

  it('does not handle the gesture or keys without the tilt engine', () => {
    const graph = mount({
      definition: defineGraph({
        marks: [nodes<Item>(ground, { x: 'x', y: 'y' })],
        layout: null,
        tilt: false,
      }),
    })
    expect(press(graph, 'PageUp')).toBe(false)
    expect(press(graph, 'Home')).toBe(false)
    shiftDrag(graph, { x: 40, y: 520 }, { x: 80, y: 400 })
    expect(graph.view.get().pitch).toBeUndefined()
    expect(graph.view.get().yaw).toBeUndefined()
    expect(graph.view.get().x).not.toBe(0)
    graph.destroy()
  })

  it('rejects the Shift lasso conflict and accepts a modifier-free lasso', () => {
    for (const lasso of [true, { modifier: 'Shift' }] as const) {
      expect(() =>
        defineGraph({ marks: [], tilt: stackedLayers(), interaction: { lasso } }),
      ).toThrow(/Shift\+drag/)
    }
    expect(() =>
      defineGraph({
        marks: [],
        tilt: stackedLayers(),
        interaction: { lasso: { modifier: null } },
      }),
    ).not.toThrow()
  })

  it('ignores tilt keys when the surface has no tilt layout', () => {
    let animated = false
    const context: TiltGestureContext = {
      view: () => flat,
      viewport: () => viewport,
      limits: () => defaultZoomLimits,
      keyboardEnabled: () => true,
      layout: () => null,
      center: () => null,
      commit: () => false,
      animate: () => {
        animated = true
      },
    }
    const gesture = createTiltGesture(context, resolveTiltOptions({ maxPitch: 1 }, null))
    expect(gesture.key(new KeyboardEvent('keydown', { key: 'PageUp' }))).toBe(false)
    expect(animated).toBe(false)
  })

  it('validates maxPitch and accepts zero', () => {
    for (const maxPitch of [-0.1, Math.PI / 2, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => stackedLayers({ maxPitch })).toThrow(RangeError)
    }
    expect(() => stackedLayers({ maxPitch: 0 })).not.toThrow()
    const graph = mount({ definition: definition(0) })
    shiftDrag(graph, { x: 40, y: 520 }, { x: 40, y: 280 })
    dom.flushFrames()
    expect(Object.keys(graph.view.get()).sort()).toEqual(['x', 'y', 'zoom'])
    expect(Number.isFinite(graph.view.get().x)).toBe(true)
    expect(Number.isFinite(graph.view.get().y)).toBe(true)
    graph.destroy()
  })
})
