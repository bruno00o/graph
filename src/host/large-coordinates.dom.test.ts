import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EdgeWaypoints } from '../core/edge-waypoints'
import { defineGraph } from '../define-graph'
import { geo, placed } from '../layouts'
import { nodes } from '../marks'
import { emptyShape, readShape } from '../shapes/read'
import { type FakeDom, fakeRenderer, installDom, settleFrames } from '../testing/dom'
import type { Key, Layout, Point } from '../types'
import { createGraphHost } from './mount-graph'

interface Item {
  id: string
  x?: number
  y?: number
  longitude?: number
  latitude?: number
}

let dom: FakeDom

beforeEach(() => {
  dom = installDom()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  dom.restore()
})

const xy = { x: (item: Item) => item.x, y: (item: Item) => item.y }

function definitionOf(items: Item[], layout: Layout | null = null) {
  return defineGraph({ marks: [nodes(items, xy)], layout })
}

function mount(
  definition: ReturnType<typeof definitionOf>,
  initialPositions?: Iterable<readonly [Key, Point]>,
) {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    { definition, ariaLabel: 'Sample graph', initialPositions },
    fakeRenderer,
  )
  dom.flushFrames()
  const expectFinite = () => {
    dom.flushFrames()
    graph.view.fit()
    dom.flushFrames()
    const { x, y, zoom } = graph.view.get()
    expect([x, y, zoom].every(Number.isFinite)).toBe(true)
    for (const [, point] of graph.positions.snapshot()) {
      expect(Number.isFinite(point.x) && Number.isFinite(point.y)).toBe(true)
    }
  }
  return { graph, expectFinite }
}

const origin: Item = { id: 'c', x: 0, y: 0 }

describe('a coordinate too large to draw', () => {
  it.each([1e39, -1e39, 1e200, Number.MAX_VALUE])(
    'counts as no position in the data: %d',
    (large) => {
      const { graph, expectFinite } = mount(definitionOf([{ id: 'a', x: large, y: 0 }, origin]))
      expectFinite()
      graph.update({ definition: definitionOf([{ id: 'a', x: 100, y: 0 }, origin]) })
      expectFinite()
      expect(graph.positions.get('a')).toEqual({ x: 100, y: 0 })
      expect(graph.view.get()).toMatchObject({ x: 50, y: 0 })
      graph.update({ definition: definitionOf([{ id: 'a', x: 100, y: large }, origin]) })
      expectFinite()
      expect(graph.positions.get('a')).toEqual({ x: 100, y: 0 })
    },
  )

  it('keeps the largest coordinates that can be drawn', () => {
    const { graph, expectFinite } = mount(definitionOf([{ id: 'a', x: 3e38, y: 0 }, origin]))
    expectFinite()
    expect(graph.positions.get('a')?.x).toBe(Math.fround(3e38))
  })

  it('counts as no position for a longitude that overflows once projected', () => {
    const items: Item[] = [{ id: 'a', longitude: 3e38, latitude: 0 }]
    const { expectFinite } = mount(
      defineGraph({
        marks: [
          nodes(items, { longitude: (item) => item.longitude, latitude: (item) => item.latitude }),
        ],
        layout: null,
      }) as ReturnType<typeof definitionOf>,
    )
    expectFinite()
  })

  it('is skipped by positions.set', () => {
    const { graph, expectFinite } = mount(definitionOf([{ id: 'a' }, origin]))
    const before = graph.positions.get('a')
    graph.positions.set([
      ['a', { x: 1e39, y: 0 }],
      ['c', { x: 5, y: 5 }],
    ])
    expectFinite()
    expect(graph.positions.get('a')).toEqual(before)
    expect(graph.positions.get('c')).toEqual({ x: 5, y: 5 })
  })

  it('is skipped by initialPositions', () => {
    const { expectFinite } = mount(definitionOf([{ id: 'a' }, { id: 'c' }]), [
      ['a', { x: 1e39, y: 0 }],
    ])
    expectFinite()
  })

  it('leaves the node where it is in the placed layout', async () => {
    const { graph, expectFinite } = mount(definitionOf([{ id: 'a' }, { id: 'c' }]))
    const before = graph.positions.get('a')
    const run = graph.layout.run(placed<Item>(() => ({ x: 1e39, y: 0 })) as Layout)
    await settleFrames(graph, () => dom.flushFrames())
    await run
    expect(graph.positions.get('a')).toEqual(before)
    expectFinite()
  })

  it('counts as no coordinates in the geo layout', async () => {
    const placesOf = async (longitude: number) => {
      const { graph, expectFinite } = mount(definitionOf([{ id: 'a' }, { id: 'c' }]))
      const layout = geo<Item>({
        longitude: (item) => (item.id === 'a' ? longitude : 2),
        latitude: () => 48,
      })
      const run = graph.layout.run(layout as Layout)
      await settleFrames(graph, () => dom.flushFrames())
      await run
      expectFinite()
      return [...graph.positions.snapshot()]
    }
    const without = await placesOf(Number.NaN)
    expect(await placesOf(3e38)).toEqual(without)
    expect(await placesOf(1e39)).toEqual(without)
  })

  it('is skipped among waypoints', () => {
    const waypoints = new EdgeWaypoints()
    waypoints.set(0, [
      { x: 1e39, y: 0 },
      { x: 1, y: 2 },
      { longitude: 3e38, latitude: 0 },
    ])
    expect(waypoints.count[0]).toBe(1)
  })

  it.each([
    ['circle', { type: 'circle', center: { x: 1e39, y: 0 }, radius: 5 }],
    ['wide circle', { type: 'circle', center: { x: 3e38, y: 0 }, radius: 3e38 }],
    ['rectangle', { type: 'rectangle', x: 0, y: 1e39, width: 5, height: 5 }],
    ['wide rectangle', { type: 'rectangle', x: 3e38, y: 0, width: 3e38, height: 5 }],
  ] as const)('leaves a %s empty', (_, geometry) => {
    expect(readShape(geometry)).toEqual(emptyShape())
  })
})
