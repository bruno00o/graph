import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { panBy } from '../core/view'
import { defineGraph } from '../define-graph'
import { nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { stackedLayers } from '../tilt'
import type { View } from '../types'
import { createGraphHost, type GraphInstance } from './mount-graph'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
}

const items: Item[] = [
  { id: 'a', x: 0, y: 0 },
  { id: 'b', x: 100, y: 50 },
]

const tilted: View = { x: 0, y: 0, zoom: 1, yaw: 0.3, pitch: 0.5 }

let dom: FakeDom

function mount(view: View): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [nodes<Item>(items, { x: 'x', y: 'y' })],
        tilt: stackedLayers(),
      }),
      ariaLabel: 'graph',
      initialView: view,
    },
    fakeRenderer,
  )
  dom.flushFrames()
  return graph
}

function press(graph: GraphInstance, key: string, init: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  graph.element.dispatchEvent(event)
  dom.flushFrames()
  return event.defaultPrevented
}

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  dom.restore()
})

describe('keyboard under tilt', () => {
  it('pans with Shift and arrows without changing yaw or pitch', () => {
    const graph = mount(tilted)
    const step = Math.min(800, 600) * 0.1
    expect(press(graph, 'ArrowRight', { shiftKey: true })).toBe(true)
    expect(graph.view.get()).toEqual(panBy(tilted, -step, 0))
    expect(graph.view.get().yaw).toBe(0.3)
    expect(graph.view.get().pitch).toBe(0.5)
    expect(press(graph, 'ArrowDown', { shiftKey: true })).toBe(true)
    const panned = panBy(panBy(tilted, -step, 0), 0, -step)
    expect(graph.view.get()).toEqual(panned)
    expect(graph.view.get().yaw).toBe(0.3)
    expect(graph.view.get().pitch).toBe(0.5)
    graph.destroy()
  })

  it('zooms with + and - without changing yaw or pitch', () => {
    const graph = mount(tilted)
    const center = graph.view.toWorld({ x: 400, y: 300 })
    expect(press(graph, '+')).toBe(true)
    const zoomed = graph.view.get()
    expect(zoomed.zoom).toBeCloseTo(1.5)
    expect(zoomed.yaw).toBe(0.3)
    expect(zoomed.pitch).toBe(0.5)
    const after = graph.view.toWorld({ x: 400, y: 300 })
    expect(after.x).toBeCloseTo(center.x)
    expect(after.y).toBeCloseTo(center.y)
    expect(press(graph, '-')).toBe(true)
    expect(graph.view.get().zoom).toBeCloseTo(1)
    expect(graph.view.get().yaw).toBe(0.3)
    expect(graph.view.get().pitch).toBe(0.5)
    graph.destroy()
  })

  it('fits with 0 without changing yaw or pitch', () => {
    const graph = mount(tilted)
    expect(press(graph, '0')).toBe(true)
    const fitted = graph.view.get()
    expect(fitted.yaw).toBe(0.3)
    expect(fitted.pitch).toBe(0.5)
    expect(fitted.zoom).toBeGreaterThan(0)
    graph.destroy()
  })

  it('keeps the exact flat keyboard arithmetic when the view is flat', () => {
    const graph = mount({ x: 0, y: 0, zoom: 1 })
    const step = Math.min(800, 600) * 0.1
    expect(press(graph, 'ArrowRight', { shiftKey: true })).toBe(true)
    expect(graph.view.get()).toEqual({ x: step, y: 0, zoom: 1 })
    graph.destroy()
  })
})
