import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { ViewLimitOptions } from '../types'
import { createGraphHost, type GraphInstance } from './mount-graph'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
}

const items: Item[] = [
  { id: 'a', x: -100, y: 0 },
  { id: 'b', x: 100, y: 0 },
  { id: 'c', x: 0, y: 50 },
]

let dom: FakeDom

function mount(view: ViewLimitOptions): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [nodes<Item>(items, { x: 'x', y: 'y' })],
        layout: null,
        view: { padding: 0, ...view },
      }),
      ariaLabel: 'graphe',
    },
    fakeRenderer,
  )
  dom.flushFrames()
  return graph
}

function resize(width: number, height: number): void {
  dom.resize(width, height)
  dom.flushFrames()
}

beforeEach(() => {
  dom = installDom(800, 600)
})

afterEach(() => {
  dom.restore()
})

describe('fitOnResize', () => {
  it('fits the view again when the element changes size, until the view moves', () => {
    const graph = mount({ fitOnResize: true })
    const first = graph.view.get().zoom
    resize(400, 300)
    expect(graph.view.get().zoom).toBeCloseTo(first / 2)
    graph.view.zoomBy(2)
    dom.flushFrames()
    const moved = graph.view.get()
    resize(800, 600)
    expect(graph.view.get()).toEqual(moved)
    graph.view.fit({ nodes: ['a', 'c'] })
    dom.flushFrames()
    const framed = graph.view.get()
    resize(1600, 1200)
    expect(graph.view.get().zoom).toBeCloseTo(framed.zoom * 2)
    expect(graph.view.get().x).toBeCloseTo(framed.x)
    graph.destroy()
  })

  it('keeps the view on resize by default', () => {
    const graph = mount({})
    const before = graph.view.get()
    resize(400, 300)
    expect(graph.view.get()).toEqual(before)
    graph.destroy()
  })

  it('keeps the view of a graph that mounts with a view', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      {
        definition: defineGraph({
          marks: [nodes<Item>(items, { x: 'x', y: 'y' })],
          layout: null,
          view: { fitOnResize: true },
        }),
        ariaLabel: 'graphe',
        initialView: { x: 0, y: 0, zoom: 1 },
      },
      fakeRenderer,
    )
    dom.flushFrames()
    resize(400, 300)
    expect(graph.view.get()).toEqual({ x: 0, y: 0, zoom: 1 })
    graph.destroy()
  })
})
