import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { viewProjection } from '../core/view'
import { defineGraph } from '../define-graph'
import { nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { stackedLayers } from '../tilt'
import type { Point, View } from '../types'
import type { GraphViewEvent } from './events'
import { createGraphHost, type GraphInstance } from './mount-graph'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
}

const flat: View = { x: 0, y: 0, zoom: 1 }
const ground: Item[] = [
  { id: 'a', x: -100, y: -50 },
  { id: 'b', x: 300, y: 150 },
]
const raised: Item[] = [
  { id: 'c', x: -100, y: -50 },
  { id: 'd', x: 300, y: 150 },
]
const reduced = {
  matches: false,
  addEventListener: () => {},
  removeEventListener: () => {},
}

function definition() {
  return defineGraph({
    marks: [
      nodes<Item>(ground, { x: 'x', y: 'y' }),
      nodes<Item>(raised, { x: 'x', y: 'y', layer: 'high' }),
    ],
    layout: null,
    tilt: stackedLayers({ gap: 120, heights: { high: 120 }, maxPitch: 1 }),
  })
}

interface MountOptions {
  readonly definition?: ReturnType<typeof defineGraph>
  readonly view?: View
  readonly controlled?: boolean
  readonly onViewChange?: (event: GraphViewEvent) => void
}

let dom: FakeDom

function mount(options: MountOptions = {}): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const view = options.view ?? flat
  const graph = createGraphHost(
    container,
    {
      definition: options.definition ?? definition(),
      ariaLabel: 'graph',
      ...(options.controlled
        ? { view, onViewChange: options.onViewChange ?? (() => {}) }
        : { initialView: view }),
    },
    fakeRenderer,
  )
  dom.flushFrames()
  return graph
}

function pointer(graph: GraphInstance, type: string, id: number, point: Point): void {
  const canvas = graph.element.querySelector('canvas')
  if (!canvas) throw new Error('no canvas')
  canvas.dispatchEvent(
    new PointerEvent(type, {
      clientX: point.x,
      clientY: point.y,
      button: 0,
      pointerId: id,
      pointerType: 'touch',
      isPrimary: id === 1,
      bubbles: true,
    }),
  )
}

function place(graph: GraphInstance, first: Point, second: Point): void {
  pointer(graph, 'pointerdown', 1, first)
  pointer(graph, 'pointerdown', 2, second)
}

function drag(graph: GraphInstance, first: Point, second: Point): void {
  pointer(graph, 'pointermove', 1, first)
  pointer(graph, 'pointermove', 2, second)
}

function release(graph: GraphInstance): void {
  pointer(graph, 'pointerup', 1, { x: 0, y: 0 })
  pointer(graph, 'pointerup', 2, { x: 0, y: 0 })
}

function rotate(center: Point, offset: Point, angle: number): Point {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  return {
    x: center.x + offset.x * cos - offset.y * sin,
    y: center.y + offset.x * sin + offset.y * cos,
  }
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

describe('two-finger tilt', () => {
  it('leaves the pinch alone without the tilt engine', () => {
    const graph = mount({
      definition: defineGraph({
        marks: [nodes<Item>(ground, { x: 'x', y: 'y' })],
        layout: null,
        tilt: false,
      }),
    })
    place(graph, { x: 300, y: 300 }, { x: 500, y: 300 })
    drag(graph, { x: 300, y: 300 }, { x: 600, y: 300 })
    expect(graph.view.get().zoom).toBeCloseTo(1.5)
    expect(graph.view.get().pitch).toBeUndefined()
    expect(graph.view.get().yaw).toBeUndefined()
    release(graph)
    graph.destroy()
  })

  it('tilts with the vertical travel of the centroid at the Shift-drag rate', () => {
    const graph = mount()
    place(graph, { x: 300, y: 400 }, { x: 500, y: 400 })
    drag(graph, { x: 300, y: 280 }, { x: 500, y: 280 })
    expect(graph.view.get().pitch).toBeCloseTo(0.5)
    expect(graph.view.get().yaw).toBeUndefined()
    expect(graph.view.get().zoom).toBeCloseTo(1)
    drag(graph, { x: 300, y: 160 }, { x: 500, y: 160 })
    expect(graph.view.get().pitch).toBeCloseTo(1)
    drag(graph, { x: 300, y: 520 }, { x: 500, y: 520 })
    expect(graph.view.get().pitch ?? 0).toBe(0)
    release(graph)
    graph.destroy()
  })

  it('turns the view around the displayed stack center when the fingers rotate', () => {
    const graph = mount({ view: { x: 0, y: 0, zoom: 1, pitch: 0.5 } })
    const viewport = { width: 800, height: 600 }
    const center = { x: 400, y: 300 }
    const before = viewProjection(graph.view.get(), viewport).screen(
      { x: 100, y: 50 },
      { x: 0, y: 0 },
      30,
    )
    place(graph, { x: 300, y: 300 }, { x: 500, y: 300 })
    const angle = Math.PI / 6
    drag(graph, rotate(center, { x: -100, y: 0 }, angle), rotate(center, { x: 100, y: 0 }, angle))
    const moved = graph.view.get()
    expect(moved.yaw).toBeCloseTo(angle)
    expect(moved.pitch).toBeCloseTo(0.5)
    expect(moved.zoom).toBeCloseTo(1)
    const after = viewProjection(moved, viewport).screen({ x: 100, y: 50 }, { x: 0, y: 0 }, 30)
    expect(after.x).toBeCloseTo(before.x, 6)
    expect(after.y).toBeCloseTo(before.y, 6)
    release(graph)
    graph.destroy()
  })

  it('moves the view with the horizontal travel of the centroid', () => {
    const graph = mount()
    place(graph, { x: 300, y: 300 }, { x: 500, y: 300 })
    drag(graph, { x: 325, y: 300 }, { x: 525, y: 300 })
    expect(graph.view.get().x).toBeCloseTo(-25)
    expect(graph.view.get().y).toBeCloseTo(0)
    expect(graph.view.get().zoom).toBeCloseTo(1)
    expect(graph.view.get().pitch).toBeUndefined()
    expect(graph.view.get().yaw).toBeUndefined()
    release(graph)
    graph.destroy()
  })

  it('waits for a dominant component before tilting or turning', () => {
    const graph = mount()
    const center = { x: 400, y: 308 }
    place(graph, { x: 300, y: 300 }, { x: 500, y: 300 })
    drag(graph, { x: 300, y: 308 }, { x: 500, y: 308 })
    expect(graph.view.get().pitch).toBeUndefined()
    drag(
      graph,
      rotate(center, { x: -100, y: 0 }, (2 * Math.PI) / 180),
      rotate(center, { x: 100, y: 0 }, (2 * Math.PI) / 180),
    )
    const view = graph.view.get()
    expect(view.pitch).toBeUndefined()
    expect(view.yaw).toBeUndefined()
    expect(view.zoom).toBeCloseTo(1)
    drag(
      graph,
      rotate(center, { x: -100, y: 0 }, (5 * Math.PI) / 180),
      rotate(center, { x: 100, y: 0 }, (5 * Math.PI) / 180),
    )
    expect(graph.view.get().yaw).toBeCloseTo((5 * Math.PI) / 180, 6)
    release(graph)
    graph.destroy()
  })

  it('glides to an exact flat view below 0.03 rad on full release', () => {
    const graph = mount()
    place(graph, { x: 300, y: 400 }, { x: 500, y: 400 })
    drag(graph, { x: 300, y: 380 }, { x: 500, y: 380 })
    drag(graph, { x: 300, y: 395 }, { x: 500, y: 395 })
    expect(graph.view.get().pitch).toBeCloseTo(5 / 240)
    pointer(graph, 'pointerup', 1, { x: 300, y: 395 })
    pointer(graph, 'pointerup', 2, { x: 500, y: 395 })
    expect(dom.pendingFrames()).toBeGreaterThan(0)
    dom.flushFrames()
    expect(Object.keys(graph.view.get()).sort()).toEqual(['x', 'y', 'zoom'])
    expect(graph.view.get().zoom).toBeCloseTo(1)
    graph.destroy()
  })

  it('keeps the tilted view when one finger stays down', () => {
    const graph = mount()
    place(graph, { x: 300, y: 400 }, { x: 500, y: 400 })
    drag(graph, { x: 300, y: 160 }, { x: 500, y: 160 })
    expect(graph.view.get().pitch).toBeCloseTo(1)
    pointer(graph, 'pointerup', 1, { x: 300, y: 160 })
    expect(graph.view.get().pitch).toBeCloseTo(1)
    pointer(graph, 'pointerup', 2, { x: 500, y: 160 })
    expect(graph.view.get().pitch).toBeCloseTo(1)
    graph.destroy()
  })

  it('restores the starting view on cancel', () => {
    const graph = mount()
    place(graph, { x: 300, y: 400 }, { x: 500, y: 400 })
    drag(graph, { x: 300, y: 160 }, { x: 500, y: 160 })
    expect(graph.view.get().pitch).toBeCloseTo(1)
    pointer(graph, 'pointercancel', 2, { x: 500, y: 160 })
    expect(graph.view.get()).toEqual(flat)
    graph.destroy()
  })

  it('jumps directly to flat with reduced motion', () => {
    reduced.matches = true
    const graph = mount()
    place(graph, { x: 300, y: 400 }, { x: 500, y: 400 })
    drag(graph, { x: 300, y: 360 }, { x: 500, y: 360 })
    drag(graph, { x: 300, y: 397 }, { x: 500, y: 397 })
    expect(graph.view.get().pitch).toBeCloseTo(3 / 240)
    pointer(graph, 'pointerup', 1, { x: 300, y: 397 })
    pointer(graph, 'pointerup', 2, { x: 500, y: 397 })
    expect(Object.keys(graph.view.get()).sort()).toEqual(['x', 'y', 'zoom'])
    graph.destroy()
  })

  it('sends every pinch step as a user request when the view is controlled', () => {
    const requests: GraphViewEvent[] = []
    const graph = mount({
      controlled: true,
      onViewChange: (event) => requests.push(event),
    })
    requests.length = 0
    place(graph, { x: 300, y: 400 }, { x: 500, y: 400 })
    drag(graph, { x: 300, y: 280 }, { x: 500, y: 280 })
    dom.flushFrames()
    drag(graph, { x: 300, y: 160 }, { x: 500, y: 160 })
    dom.flushFrames()
    pointer(graph, 'pointerup', 1, { x: 300, y: 160 })
    pointer(graph, 'pointerup', 2, { x: 500, y: 160 })
    expect(requests.length).toBeGreaterThanOrEqual(2)
    expect(requests.every((event) => event.origin === 'user')).toBe(true)
    expect(requests.at(-1)?.view.pitch).toBeCloseTo(1)
    expect(graph.view.get()).toEqual(flat)
    graph.destroy()
  })
})
