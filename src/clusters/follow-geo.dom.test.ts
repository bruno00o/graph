import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { geoToWorld, worldToGeo } from '../core/geo'
import { defineGraph } from '../define-graph'
import { mountMapGraph } from '../map'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { fakeMap } from '../testing/map'
import type { Key, LiveSource, Point } from '../types'
import { type ClusterNode, createZoomClusters, type FollowedZoomClusters } from './index'

vi.mock('../webgl/renderer', () => ({
  createWebglRenderer: () => fakeRenderer(),
  createSharedRenderer: () => fakeRenderer(),
}))

interface Place {
  readonly id: string
  readonly longitude: number
  readonly latitude: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

const places: Place[] = [
  { id: 'a1', longitude: 2.3, latitude: 48.8 },
  { id: 'a2', longitude: 2.31, latitude: 48.81 },
  { id: 'a3', longitude: 2.32, latitude: 48.79 },
  { id: 'b1', longitude: 4.3, latitude: 48.85 },
  { id: 'b2', longitude: 4.31, latitude: 48.86 },
  { id: 'c', longitude: 10.0, latitude: 45.0 },
]

const links: Link[] = [
  { id: 'a1a2', from: 'a1', to: 'a2' },
  { id: 'a2a3', from: 'a2', to: 'a3' },
  { id: 'a1b1', from: 'a1', to: 'b1' },
  { id: 'b1c', from: 'b1', to: 'c' },
]

function definitionOf(clusters: FollowedZoomClusters<Place>) {
  return defineGraph({
    marks: [
      edges(clusters.edges, {
        name: 'merged',
        source: 'source',
        target: 'target',
        minZoom: (edge) => edge.minZoom,
        maxZoom: (edge) => edge.maxZoom,
      }),
      edges(links, { name: 'links', source: 'from', target: 'to' }),
      nodes(clusters.nodes, {
        name: 'groups',
        longitude: 'longitude',
        latitude: 'latitude',
        size: 24,
        minZoom: (group) => group.minZoom,
        maxZoom: (group) => group.maxZoom,
      }),
      nodes(places, {
        name: 'places',
        longitude: 'longitude',
        latitude: 'latitude',
        size: 8,
        minZoom: clusters.minZoom,
      }),
    ],
    layout: null,
  })
}

let dom: FakeDom

beforeEach(() => {
  dom = installDom()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})

afterEach(() => {
  vi.useRealTimers()
  dom.restore()
})

function pump(): void {
  for (let round = 0; round < 8; round++) {
    dom.flushFrames()
    vi.advanceTimersByTime(250)
  }
}

function current<T>(source: LiveSource<T>): Map<Key, T> {
  const found = new Map<Key, T>()
  source
    .subscribeChanges(
      (changes) => {
        for (const change of changes) found.set(change.key, change.value)
      },
      { includeInitialState: true },
    )
    .unsubscribe()
  return found
}

function pointer(target: EventTarget, type: string, at: Point): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      clientX: at.x,
      clientY: at.y,
      button: 0,
      pointerId: 1,
      bubbles: true,
    }),
  )
}

function screenOf(graph: ReturnType<typeof mountMapGraph>, key: Key): Point {
  const position = graph.positions.get(key)
  if (!position) throw new Error(`no position for ${String(key)}`)
  return graph.view.toScreen(position)
}

function mount(): {
  graph: ReturnType<typeof mountMapGraph>
  clusters: FollowedZoomClusters<Place>
  canvas: HTMLCanvasElement
  render: () => void
} {
  const clusters = createZoomClusters<Place>({ radius: 60, crossFade: false })
  const { map, canvas, render } = fakeMap()
  const graph = mountMapGraph(map, {
    definition: definitionOf(clusters),
    ariaLabel: 'map',
  })
  clusters.follow(graph, { nodes: 'places', edges: 'links' })
  render()
  pump()
  return { graph, clusters, canvas, render }
}

describe('createZoomClusters on a map', () => {
  it('gives every followed group a longitude and a latitude matching its drawn position', () => {
    const { graph, clusters } = mount()
    const groups = current(clusters.nodes)
    expect(groups.size).toBeGreaterThan(0)
    for (const [key, group] of groups) {
      expect(typeof group.longitude).toBe('number')
      expect(typeof group.latitude).toBe('number')
      expect(Number.isFinite(group.longitude)).toBe(true)
      expect(Number.isFinite(group.latitude)).toBe(true)
      const drawn = graph.positions.get(key) as Point
      const placed = geoToWorld({
        longitude: group.longitude as number,
        latitude: group.latitude as number,
      })
      expect(drawn.x).toBeCloseTo(placed.x, 3)
      expect(drawn.y).toBeCloseTo(placed.y, 3)
    }
    graph.destroy()
  })

  it('keeps the longitude and latitude of a group at its place written each frame during a drag', () => {
    const { graph, clusters, canvas, render } = mount()
    graph.view.set({ ...graph.view.get(), zoom: 64 })
    pump()
    render()
    const groups = current(clusters.nodes)
    const holder = [...groups.entries()].find(([, group]) =>
      (group as ClusterNode).members.includes('a1'),
    )
    expect(holder).toBeDefined()
    const key = holder?.[0] as Key
    const start = screenOf(graph, 'a1')
    pointer(canvas, 'pointerdown', start)
    for (let step = 1; step <= 4; step++) {
      pointer(canvas, 'pointermove', { x: start.x - step * 40, y: start.y - step * 30 })
      pump()
      render()
    }
    const group = current(clusters.nodes).get(key) as ClusterNode
    const drawn = graph.positions.get(key) as Point
    const placed = worldToGeo(drawn)
    expect(group.longitude).toBeCloseTo(placed.longitude, 4)
    expect(group.latitude).toBeCloseTo(placed.latitude, 4)
    pointer(canvas, 'pointerup', { x: start.x - 160, y: start.y - 120 })
    pump()
    render()
    graph.destroy()
  })
})
