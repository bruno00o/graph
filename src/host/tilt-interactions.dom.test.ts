import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  registerTiltEngine,
  type TiltGestureContext,
  type TiltLayout,
  tiltEngineOf,
} from '../core/tilt-engine'
import { viewProjection } from '../core/view'
import { defineGraph } from '../define-graph'
import { edges, groups, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { stackedLayers } from '../tilt'
import type { InteractionOptions, Point, View } from '../types'
import { internalsOf } from './internals'
import { createGraphHost, type GraphInstance, type RendererFactory } from './mount-graph'
import type { PointerTool } from './pointer-tool'
import type { RenderFrame } from './renderer'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
}

const viewport = { width: 800, height: 600 }
const pitch = 0.5
const height = 120
const flat: View = { x: 0, y: 0, zoom: 1 }
const tilted: View = { x: 0, y: 0, zoom: 1, yaw: 0, pitch }

let dom: FakeDom

function mount(definition: ReturnType<typeof defineGraph>, view: View): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    { definition, ariaLabel: 'graph', initialView: view },
    fakeRenderer,
  )
  dom.flushFrames()
  return graph
}

function layered(interaction: InteractionOptions = {}) {
  return defineGraph({
    marks: [
      nodes<Item>([{ id: 'ground', x: 0, y: 0 }], { x: 'x', y: 'y' }),
      nodes<Item>([{ id: 'raised', x: 0, y: 0 }], { x: 'x', y: 'y', layer: 'high' }),
    ],
    tilt: stackedLayers({ heights: { high: height }, maxPitch: pitch }),
    interaction,
  })
}

function press(graph: GraphInstance, key: string, init: KeyboardEventInit = {}): void {
  graph.element.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
  )
  dom.flushFrames()
}

function pointer(graph: GraphInstance, type: string, point: Point, shiftKey = true): void {
  const canvas = graph.element.querySelector('canvas')
  if (!canvas) throw new Error('no canvas')
  canvas.dispatchEvent(
    new PointerEvent(type, {
      clientX: point.x,
      clientY: point.y,
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      shiftKey,
      bubbles: true,
    }),
  )
}

function screen(view: View, point: Point, z = 0): Point {
  return viewProjection(view, viewport).screen(point, { x: 0, y: 0 }, z)
}

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  dom.restore()
})

describe('tilt interactions', () => {
  it('moves directional focus in screen space after yaw', () => {
    const definition = defineGraph({
      marks: [
        nodes<Item>(
          [
            { id: 'origin', x: 0, y: 0 },
            { id: 'world', x: 100, y: 0 },
            { id: 'screen', x: 0, y: -100 },
          ],
          { x: 'x', y: 'y' },
        ),
      ],
      tilt: stackedLayers(),
    })
    const graph = mount(definition, { ...flat, yaw: Math.PI / 2 })
    graph.focus.set({ kind: 'node', key: 'origin' })
    press(graph, 'ArrowRight')
    expect(graph.focus.get()?.key).toBe('screen')
    graph.destroy()

    const flatGraph = mount(definition, flat)
    flatGraph.focus.set({ kind: 'node', key: 'origin' })
    press(flatGraph, 'ArrowRight')
    expect(flatGraph.focus.get()?.key).toBe('world')
    flatGraph.destroy()
  })

  it('keeps a focused raised node anchored during keyboard zoom', () => {
    const graph = mount(layered(), tilted)
    graph.focus.set({ kind: 'node', key: 'raised' })
    dom.flushFrames()
    const before = screen(graph.view.get(), { x: 0, y: 0 }, height)
    press(graph, '+')
    const after = screen(graph.view.get(), { x: 0, y: 0 }, height)
    expect(graph.view.get().zoom).toBeCloseTo(1.5)
    expect(after.x).toBeCloseTo(before.x, 8)
    expect(after.y).toBeCloseTo(before.y, 8)
    graph.destroy()
  })

  it('fits whole planes and keeps selective fits at their own heights', () => {
    const whole = mount(layered(), { ...tilted, zoom: 8 })
    whole.view.fit({ duration: 0 })
    dom.flushFrames()
    const wholeView = whole.view.get()
    expect(wholeView.zoom).toBeLessThan(8)
    for (const z of [0, height]) {
      const point = screen(wholeView, { x: 0, y: 0 }, z)
      expect(point.x).toBeGreaterThanOrEqual(32)
      expect(point.x).toBeLessThanOrEqual(768)
      expect(point.y).toBeGreaterThanOrEqual(32)
      expect(point.y).toBeLessThanOrEqual(568)
    }
    whole.destroy()

    const selective = mount(layered(), tilted)
    selective.view.fit({ nodes: ['ground'], duration: 0 })
    dom.flushFrames()
    expect(selective.view.get().zoom).toBeGreaterThan(wholeView.zoom)
    const ground = screen(selective.view.get(), { x: 0, y: 0 })
    expect(ground.x).toBeCloseTo(400, 8)
    expect(ground.y).toBeCloseTo(300, 8)
    selective.destroy()

    const raised = mount(layered(), tilted)
    raised.view.fit({ nodes: ['raised'], duration: 0 })
    dom.flushFrames()
    const point = screen(raised.view.get(), { x: 0, y: 0 }, height)
    expect(point.x).toBeCloseTo(400, 8)
    expect(point.y).toBeCloseTo(300, 8)
    raised.destroy()
  })

  it('frames waypoint bends in whole and selective fits under tilt', () => {
    interface Link {
      readonly id: string
      readonly from: string
      readonly to: string
      readonly via: readonly (readonly [number, number])[]
    }
    const links: Link[] = [{ id: 'ab', from: 'a', to: 'b', via: [[100, 400]] }]
    const definition = defineGraph({
      marks: [
        edges<Link>(links, { source: 'from', target: 'to', waypoints: (link) => link.via }),
        nodes<Item>(
          [
            { id: 'a', x: 0, y: 0 },
            { id: 'b', x: 200, y: 0 },
          ],
          { x: 'x', y: 'y' },
        ),
      ],
      tilt: stackedLayers({ maxPitch: pitch }),
    })
    const inside = (point: Point) => {
      expect(point.x).toBeGreaterThanOrEqual(32)
      expect(point.x).toBeLessThanOrEqual(768)
      expect(point.y).toBeGreaterThanOrEqual(32)
      expect(point.y).toBeLessThanOrEqual(568)
    }
    const whole = mount(definition, { ...tilted, zoom: 8 })
    whole.view.fit({ duration: 0 })
    dom.flushFrames()
    inside(screen(whole.view.get(), { x: 100, y: 400 }, 0))
    whole.destroy()

    const selective = mount(definition, { ...tilted, zoom: 8 })
    selective.view.fit({ edges: ['ab'], duration: 0 })
    dom.flushFrames()
    inside(screen(selective.view.get(), { x: 100, y: 400 }, 0))
    selective.destroy()
  })

  it('leaves hidden group boxes out of whole and selective fits', () => {
    const data = [
      { id: 'a', zone: 'one', x: -100, y: 0 },
      { id: 'b', zone: 'one', x: 100, y: 0 },
      { id: 'c', zone: 'two', x: 0, y: 200 },
    ]
    const view: View = { ...tilted, yaw: 0.4 }
    const plain = mount(
      defineGraph({
        marks: [nodes(data, { x: 'x', y: 'y', layer: 'high' })],
        tilt: stackedLayers({ gap: 100, planes: false }),
        layout: null,
      }),
      view,
    )
    const grouped = mount(
      defineGraph({
        marks: [
          nodes(data, { x: 'x', y: 'y', layer: 'high' }),
          groups(data, { by: 'zone', folded: false }),
        ],
        tilt: stackedLayers({ gap: 100, planes: false }),
        layout: null,
      }),
      view,
    )
    plain.view.fit({ duration: 0 })
    grouped.view.fit({ duration: 0 })
    dom.flushFrames()
    for (const key of ['x', 'y', 'zoom'] as const) {
      expect(grouped.view.get()[key]).toBeCloseTo(plain.view.get()[key], 10)
    }
    plain.view.fit({ nodes: ['a'], duration: 0 })
    grouped.view.fit({ nodes: ['a'], duration: 0 })
    dom.flushFrames()
    for (const key of ['x', 'y', 'zoom'] as const) {
      expect(grouped.view.get()[key]).toBeCloseTo(plain.view.get()[key], 10)
    }
    expect(grouped.view.get()).toMatchObject({ yaw: 0.4, pitch })
    plain.destroy()
    grouped.destroy()
  })

  it('keeps zero angle fields out of a flat fit', () => {
    const graph = mount(layered(), { ...flat, yaw: 0, pitch: 0 })
    graph.view.fit({ duration: 0 })
    dom.flushFrames()
    expect(Object.keys(graph.view.get()).sort()).toEqual(['x', 'y', 'zoom'])
    graph.destroy()
  })

  it('selects lasso nodes at their projected heights', () => {
    const graph = mount(layered({ lasso: { modifier: null } }), tilted)
    const raised = screen(tilted, { x: 0, y: 0 }, height)
    const start = { x: raised.x - 70, y: raised.y - 60 }
    pointer(graph, 'pointerdown', start, false)
    pointer(graph, 'pointermove', { x: raised.x + 70, y: raised.y - 60 }, false)
    pointer(graph, 'pointermove', { x: raised.x + 70, y: raised.y + 35 }, false)
    pointer(graph, 'pointermove', { x: raised.x - 70, y: raised.y + 35 }, false)
    pointer(graph, 'pointerup', { x: raised.x - 70, y: raised.y + 34 }, false)
    dom.flushFrames()
    expect(graph.selection.get().nodes).toEqual(['raised'])
    graph.destroy()
  })

  it('keeps auto-pan off during a screen-space lasso', () => {
    const graph = mount(layered({ lasso: { modifier: null } }), tilted)
    pointer(graph, 'pointerdown', { x: 100, y: 100 }, false)
    pointer(graph, 'pointermove', { x: 5, y: 100 }, false)
    dom.flushFrames()
    expect(graph.view.get()).toEqual(tilted)
    pointer(graph, 'pointerup', { x: 5, y: 100 }, false)
    graph.destroy()
  })

  it('keeps auto-pan for a node drag under tilt', () => {
    const graph = mount(layered(), tilted)
    const raised = screen(tilted, { x: 0, y: 0 }, height)
    pointer(graph, 'pointerdown', raised)
    pointer(graph, 'pointermove', { x: 795, y: raised.y })
    dom.flushFrames()
    expect(graph.view.get().x).not.toBe(tilted.x)
    pointer(graph, 'pointerup', { x: 795, y: raised.y })
    graph.destroy()
  })

  it('dispatches an engine gesture and yields to a user tool', () => {
    const factory = tiltEngineOf(stackedLayers({ heights: { high: height }, maxPitch: pitch }))
    if (!factory) throw new Error('no tilt engine')
    const calls: string[] = []
    let forced: TiltLayout | null = null
    const tilt = registerTiltEngine({
      create(marks) {
        const engine = factory.create(marks)
        return Object.freeze({
          ...engine,
          gesture(context: TiltGestureContext): PointerTool {
            return {
              down(pointer) {
                calls.push('down')
                forced = context.layout(true)
                return pointer.event.shiftKey
              },
              move() {
                calls.push('move')
              },
              up() {
                calls.push('up')
                return false
              },
              cursor: () => null,
              key(event) {
                calls.push(`key ${event.key}`)
                forced = context.layout(true)
                return event.key === 'PageUp'
              },
            }
          },
        })
      },
    })
    const graph = mount(
      defineGraph({
        marks: [nodes<Item>([{ id: 'ground', x: 0, y: 0 }], { x: 'x', y: 'y', layer: 'high' })],
        tilt,
      }),
      flat,
    )
    press(graph, 'PageUp')
    expect(forced).not.toBeNull()
    expect(calls).toEqual(['key PageUp'])
    pointer(graph, 'pointerdown', { x: 100, y: 100 })
    pointer(graph, 'pointermove', { x: 120, y: 120 })
    pointer(graph, 'pointerup', { x: 120, y: 120 })
    expect(calls).toEqual(['key PageUp', 'down', 'move', 'up'])
    expect(graph.view.get()).toEqual(flat)
    const user: PointerTool = {
      down: () => {
        calls.push('user down')
        return true
      },
      move: () => {},
      up: () => {
        calls.push('user up')
        return false
      },
      cursor: () => null,
      key: (event) => {
        calls.push(`user key ${event.key}`)
        return event.key === 'PageUp'
      },
    }
    expect(internalsOf(graph, 'test').tool(user)).toBe(true)
    press(graph, 'PageUp')
    pointer(graph, 'pointerdown', { x: 100, y: 100 })
    pointer(graph, 'pointerup', { x: 100, y: 100 })
    expect(calls.slice(-3)).toEqual(['user key PageUp', 'user down', 'user up'])
    graph.destroy()
  })

  it('recreates the renderer when the tilt engine changes, including while suspended', () => {
    const made: { engine: unknown; destroyed: boolean; frames: RenderFrame[] }[] = []
    const factory: RendererFactory = (_canvas, _invalidate, engine) => {
      const record = { engine, destroyed: false, frames: [] as RenderFrame[] }
      made.push(record)
      return {
        ...fakeRenderer(),
        render(frame) {
          record.frames.push(frame)
          return -1
        },
        destroy() {
          record.destroyed = true
        },
      }
    }
    const initial = defineGraph({
      marks: [nodes<Item>([{ id: 'ground', x: 0, y: 0 }], { x: 'x', y: 'y' })],
      tilt: false,
    })
    const container = document.createElement('div')
    document.body.append(container)
    const graph: GraphInstance = createGraphHost(
      container,
      { definition: initial, ariaLabel: 'graph', initialView: flat },
      factory,
    )
    dom.flushFrames()
    expect(made).toHaveLength(1)
    expect(made[0]?.engine).toBeNull()
    graph.update({ definition: layered() })
    dom.flushFrames()
    expect(made).toHaveLength(2)
    expect(made[0]?.destroyed).toBe(true)
    expect(made[1]?.engine).not.toBeNull()
    graph.view.set(tilted)
    dom.flushFrames()
    expect(made[1]?.frames.length).toBeGreaterThan(0)
    expect(made[1]?.frames.at(-1)?.tilt).toBeTruthy()
    graph.view.set(flat)
    dom.flushFrames()
    graph.suspend()
    graph.update({ definition: initial })
    expect(made).toHaveLength(2)
    graph.resume()
    dom.flushFrames()
    expect(made).toHaveLength(3)
    expect(made[2]?.engine).toBeNull()
    graph.destroy()
  })
})
