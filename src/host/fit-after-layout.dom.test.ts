import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom, settleFrames } from '../testing/dom'
import { stackedLayers } from '../tilt'
import type { Layout, Point } from '../types'
import type { FitOptions } from './graph-instance'
import { createGraphHost } from './mount-graph'

interface Item {
  readonly id: string
  readonly parent?: string
}

interface Case {
  readonly grouped: boolean
  readonly pitch: number
  readonly fit?: FitOptions
  readonly via?: readonly Point[]
}

const places: Readonly<Record<string, readonly [number, number]>> = {
  a: [0, 0],
  b: [300, 0],
  c: [150, 500],
  d: [150, -500],
  high: [900, 100],
}

const placing: Layout = {
  name: 'placing',
  options: {},
  start(graph, listener) {
    const xy = Float32Array.from(graph.xy)
    for (let index = 0; index < graph.capacity; index++) {
      const place = places[String(graph.keys[index])]
      if (graph.movable[index] === 1 && place) xy.set(place, index * 2)
    }
    listener.end(xy)
    return { pin: () => {}, stop: () => {} }
  },
}

const start = { a: { x: 0, y: 0 }, b: { x: 20, y: 0 }, c: { x: 0, y: 20 }, d: { x: 20, y: 20 } }

let dom: FakeDom

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  dom.restore()
})

function mount(grouped: boolean, pitch: number, via?: readonly Point[]) {
  const container = document.createElement('div')
  document.body.append(container)
  const items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]
  const inside = (item: Item) => (item.id < 'c' ? { ...item, parent: 'group' } : item)
  const low = grouped ? [{ id: 'group' }, ...items.map(inside)] : items
  return createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [
          edges([{ id: 'ab', from: 'a', to: 'b' }], {
            source: 'from',
            target: 'to',
            waypoints: () => via ?? null,
          }),
          nodes<Item>(low, {
            layer: 'low',
            size: () => 20,
            parent: 'parent',
            container: { padding: 80 },
          }),
          nodes<Item>([{ id: 'high' }], { layer: 'top', size: () => 20 }),
        ],
        tilt: stackedLayers(),
        view: { padding: 0 },
      }),
      ariaLabel: 'graph',
      initialPositions: Object.entries({ ...start, high: { x: 10, y: 10 } }),
      initialView: { x: 0, y: 0, zoom: 1, yaw: pitch === 0 ? 0 : 0.4, pitch },
    },
    fakeRenderer,
  )
}

const members = { nodes: ['a', 'b'] }
const top = { nodes: ['high'], maxZoom: 100 }

describe('the view after a layout that lands at once', () => {
  it.each<[string, Case]>([
    ['tilted, every node', { grouped: false, pitch: 0.7 }],
    ['tilted, nodes of the low layer', { grouped: false, pitch: 0.7, fit: members }],
    ['tilted, a node of the top layer', { grouped: false, pitch: 0.7, fit: top }],
    ['tilted, every node with an unfolded group', { grouped: true, pitch: 0.7 }],
    ['tilted, members of an unfolded group', { grouped: true, pitch: 0.7, fit: members }],
    [
      'tilted, every node with an edge through a far point',
      { grouped: false, pitch: 0.7, via: [{ x: -900, y: 40 }] },
    ],
    [
      'tilted, an edge through a far point',
      { grouped: false, pitch: 0.7, fit: { edges: ['ab'] }, via: [{ x: -900, y: 40 }] },
    ],
    ['flat, every node with an unfolded group', { grouped: true, pitch: 0 }],
    ['flat, an unfolded group', { grouped: true, pitch: 0, fit: { nodes: ['group'] } }],
    ['flat, members of an unfolded group', { grouped: true, pitch: 0, fit: members }],
  ])('is the one of a fit: %s', async (_, { grouped, pitch, fit, via }) => {
    const graph = mount(grouped, pitch, via)
    const settle = () => settleFrames(graph, () => dom.flushFrames())
    await settle()
    const run = graph.layout.run(placing, { fit: fit ?? true, duration: 100 })
    await settle()
    expect(await run).toBe(true)
    const arrived = graph.view.get()
    graph.view.fit({ ...fit, duration: 0 })
    dom.flushFrames()
    const fitted = graph.view.get()
    expect(arrived.zoom).not.toBe(1)
    expect(arrived.zoom / fitted.zoom).toBeCloseTo(1, 4)
    expect(arrived.x).toBeCloseTo(fitted.x, 2)
    expect(arrived.y).toBeCloseTo(fitted.y, 2)
  })
})
