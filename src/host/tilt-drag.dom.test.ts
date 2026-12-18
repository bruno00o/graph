import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { toWorld, viewProjection } from '../core/view'
import { defineGraph } from '../define-graph'
import { nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { stackedLayers } from '../tilt'
import type { Point, View } from '../types'
import { createGraphHost, type GraphInstance } from './mount-graph'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
}

const pitch = 0.5
const height = 120

const ground: Item[] = [{ id: 'm', x: 50, y: 0 }]
const elevated: Item[] = [{ id: 'g', x: 0, y: 0 }]

let dom: FakeDom

function mount(view: View): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [
          nodes<Item>(ground, { x: 'x', y: 'y' }),
          nodes<Item>(elevated, { x: 'x', y: 'y', layer: 'high' }),
        ],
        tilt: stackedLayers({ heights: { high: height }, maxPitch: pitch }),
      }),
      ariaLabel: 'graph',
      initialView: view,
    },
    fakeRenderer,
  )
  dom.flushFrames()
  return graph
}

function pointer(graph: GraphInstance, type: string, point: Point) {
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
    }),
  )
}

function positionOf(graph: GraphInstance, key: string) {
  const position = graph.positions.get(key)
  if (!position) throw new Error(`no position for ${key}`)
  return position
}

const grab = { x: 400, y: 300 - height * Math.sin(pitch) }

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  dom.restore()
})

describe('node drag under tilt', () => {
  it('intersects the plane of the grabbed node and moves every dragged node by the same delta', () => {
    const graph = mount({ x: 0, y: 0, zoom: 1, yaw: 0, pitch })
    graph.selection.set({ nodes: ['g', 'm'] })
    pointer(graph, 'pointerdown', grab)
    pointer(graph, 'pointermove', { x: grab.x + 30, y: grab.y + 40 })
    pointer(graph, 'pointerup', { x: grab.x + 30, y: grab.y + 40 })
    const moved = 40 / Math.cos(pitch)
    expect(positionOf(graph, 'g').x).toBeCloseTo(30)
    expect(positionOf(graph, 'g').y).toBeCloseTo(moved)
    expect(positionOf(graph, 'm').x).toBeCloseTo(80)
    expect(positionOf(graph, 'm').y).toBeCloseTo(moved)
    graph.destroy()
  })

  it('follows the plane intersection of the grabbed node under yaw and pitch', () => {
    const view: View = { x: 0, y: 0, zoom: 1, yaw: 0.3, pitch }
    const graph = mount(view)
    graph.selection.set({ nodes: ['g', 'm'] })
    const beforeG = positionOf(graph, 'g')
    const beforeM = positionOf(graph, 'm')
    const to = { x: grab.x + 60, y: grab.y + 20 }
    pointer(graph, 'pointerdown', grab)
    pointer(graph, 'pointermove', to)
    pointer(graph, 'pointerup', to)
    const projection = viewProjection(view, { width: 800, height: 600 })
    const from = toWorld(projection, grab, { x: 0, y: 0 }, height)
    const world = toWorld(projection, to, { x: 0, y: 0 }, height)
    const afterG = positionOf(graph, 'g')
    const afterM = positionOf(graph, 'm')
    expect(afterG.x - beforeG.x).toBeCloseTo(world.x - from.x)
    expect(afterG.y - beforeG.y).toBeCloseTo(world.y - from.y)
    expect(afterM.x - beforeM.x).toBeCloseTo(world.x - from.x)
    expect(afterM.y - beforeM.y).toBeCloseTo(world.y - from.y)
    graph.destroy()
  })

  it('keeps the exact flat arithmetic when the view is flat', () => {
    const graph = mount({ x: 0, y: 0, zoom: 1 })
    graph.selection.set({ nodes: ['g', 'm'] })
    pointer(graph, 'pointerdown', { x: 400, y: 300 })
    pointer(graph, 'pointermove', { x: 430, y: 340 })
    pointer(graph, 'pointerup', { x: 430, y: 340 })
    expect(positionOf(graph, 'g').x).toBeCloseTo(30)
    expect(positionOf(graph, 'g').y).toBeCloseTo(40)
    expect(positionOf(graph, 'm').x).toBeCloseTo(80)
    expect(positionOf(graph, 'm').y).toBeCloseTo(40)
    expect(graph.view.get()).toEqual({ x: 0, y: 0, zoom: 1 })
    graph.destroy()
  })
})
