import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { zoomClusters } from '../clusters'
import { defineGraph } from '../define-graph'
import { nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { Key, Point } from '../types'
import { createGraphHost, type GraphInstance } from './mount-graph'

vi.mock('../webgl/renderer', () => ({
  createWebglRenderer: () => fakeRenderer(),
  createSharedRenderer: () => fakeRenderer(),
}))

interface Place {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly kept?: boolean
}

const places: Place[] = [
  ...Array.from({ length: 4 }, (_, at) => ({ id: `s${at}`, x: 100, y: 100 })),
  { id: 'far', x: 4000, y: 100 },
]

let dom: FakeDom

beforeEach(() => {
  dom = installDom()
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
})

afterEach(() => {
  vi.restoreAllMocks()
  dom.restore()
})

function mount(definition: ReturnType<typeof defineGraph>, zoom: number): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(container, { definition, ariaLabel: 'graph' }, () =>
    fakeRenderer(),
  ) as unknown as GraphInstance
  graph.view.set({ x: 100, y: 100, zoom })
  dom.flushFrames()
  return graph
}

function at(graph: GraphInstance, key: Key): Point {
  const position = graph.positions.get(key)
  if (!position) throw new Error(`no position for ${String(key)}`)
  return position
}

function clustered(groupSpread: boolean | undefined) {
  const clusters = zoomClusters(places, { x: 'x', y: 'y', finestZoom: 4 })
  const definition = defineGraph({
    marks: [
      nodes(clusters.nodes, {
        name: 'groups',
        key: 'key',
        x: 'x',
        y: 'y',
        size: 16,
        units: 'screen',
        minZoom: (group) => group.minZoom,
        maxZoom: (group) => group.maxZoom,
        ...(groupSpread === undefined ? {} : { spread: groupSpread }),
      }),
      nodes(places, {
        name: 'places',
        x: 'x',
        y: 'y',
        size: 10,
        units: 'screen',
        minZoom: (place) => clusters.minZoomOf(place.id),
      }),
    ],
    layout: null,
    spread: true,
    view: { autoFit: 'never', maxZoom: 1e6 },
  })
  const stacked = [...clusters.nodes]
    .filter((group) => group.x === 100 && group.y === 100)
    .map((group) => group.key)
  return { definition, stacked }
}

function leafMean(graph: GraphInstance): Point {
  const points = ['s0', 's1', 's2', 's3'].map((key) => at(graph, key))
  return {
    x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
    y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
  }
}

describe('nodes that opt out of spread', () => {
  it('leaves a hole in the ring when a group of zoomClusters sits on its leaves', () => {
    const { definition, stacked } = clustered(undefined)
    expect(stacked.length).toBeGreaterThan(0)
    const graph = mount(definition, 64)
    const group = at(graph, stacked[0] as Key)
    expect(group.x !== 100 || group.y !== 100).toBe(true)
    const mean = leafMean(graph)
    expect(Math.hypot(mean.x - 100, mean.y - 100)).toBeGreaterThan(1e-3)
    graph.destroy()
  })

  it('keeps the group in place and closes the ring of the leaves with spread false', () => {
    const { definition, stacked } = clustered(false)
    const graph = mount(definition, 64)
    for (const key of stacked) expect(at(graph, key)).toEqual({ x: 100, y: 100 })
    const mean = leafMean(graph)
    expect(mean.x).toBeCloseTo(100, 6)
    expect(mean.y).toBeCloseTo(100, 6)
    const radii = ['s0', 's1', 's2', 's3'].map((key) => {
      const point = at(graph, key)
      return Math.hypot(point.x - 100, point.y - 100)
    })
    for (const radius of radii) {
      expect(radius).toBeGreaterThan(0)
      expect(radius).toBeCloseTo(radii[0] as number, 6)
    }
    graph.destroy()
  })

  it('reads spread per node, as a function of the datum', () => {
    const list: Place[] = [
      { id: 'a', x: 0, y: 0 },
      { id: 'b', x: 0, y: 0 },
      { id: 'c', x: 0, y: 0, kept: true },
    ]
    const graph = mount(
      defineGraph({
        marks: [
          nodes(list, {
            x: 'x',
            y: 'y',
            size: 10,
            units: 'screen',
            spread: (place) => place.kept !== true,
          }),
        ],
        layout: null,
        spread: true,
        view: { autoFit: 'never' },
      }),
      1,
    )
    expect(at(graph, 'c')).toEqual({ x: 0, y: 0 })
    const a = at(graph, 'a')
    const b = at(graph, 'b')
    expect(a).not.toEqual({ x: 0, y: 0 })
    expect(a.x + b.x).toBeCloseTo(0, 6)
    expect(a.y + b.y).toBeCloseTo(0, 6)
    graph.destroy()
  })

  it('follows a mark that changes its spread', () => {
    const list: Place[] = [
      { id: 'a', x: 0, y: 0 },
      { id: 'b', x: 0, y: 0 },
      { id: 'c', x: 0, y: 0 },
    ]
    const definitionOf = (spread: boolean) =>
      defineGraph({
        marks: [nodes(list, { x: 'x', y: 'y', size: 10, units: 'screen', spread })],
        layout: null,
        spread: true,
        view: { autoFit: 'never' },
      })
    const graph = mount(definitionOf(true), 1)
    expect(at(graph, 'a')).not.toEqual({ x: 0, y: 0 })
    graph.update({ definition: definitionOf(false) })
    dom.flushFrames()
    for (const key of ['a', 'b', 'c']) expect(at(graph, key)).toEqual({ x: 0, y: 0 })
    graph.update({ definition: definitionOf(true) })
    dom.flushFrames()
    expect(at(graph, 'a')).not.toEqual({ x: 0, y: 0 })
    graph.destroy()
  })

  it('keeps a child out of the spread of its container', () => {
    const list = [
      { id: 'box', x: 0, y: 0 },
      { id: 'a', x: 0, y: 0, parent: 'box' },
      { id: 'b', x: 0, y: 0, parent: 'box' },
      { id: 'c', x: 0, y: 0, parent: 'box', kept: true },
    ]
    const graph = mount(
      defineGraph({
        marks: [
          nodes(list, {
            x: 'x',
            y: 'y',
            size: 10,
            units: 'screen',
            parent: (item) => ('parent' in item ? item.parent : null),
            spread: (item) => !('kept' in item),
          }),
        ],
        layout: null,
        view: { autoFit: 'never' },
      }),
      1,
    )
    expect(at(graph, 'c')).toEqual({ x: 0, y: 0 })
    const a = at(graph, 'a')
    const b = at(graph, 'b')
    expect(a).not.toEqual({ x: 0, y: 0 })
    expect(a.x + b.x).toBeCloseTo(0, 6)
    graph.destroy()
  })
})
