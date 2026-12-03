import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { createGraphHost, type GraphInstance } from '../host/mount-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { Key, LiveSource, Point } from '../types'
import { type ClusterNode, createZoomClusters, type FollowedZoomClusters } from './index'

vi.mock('../webgl/renderer', () => ({
  createWebglRenderer: () => fakeRenderer(),
  createSharedRenderer: () => fakeRenderer(),
}))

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

const items: Item[] = [
  { id: 'a1', x: 0, y: 0 },
  { id: 'a2', x: 12, y: 0 },
  { id: 'a3', x: 0, y: 12 },
  { id: 'b1', x: 1000, y: 0 },
  { id: 'b2', x: 1012, y: 0 },
  { id: 'c', x: 500, y: 800 },
]

const links: Link[] = [
  { id: 'a1a2', from: 'a1', to: 'a2' },
  { id: 'a1b1', from: 'a1', to: 'b1' },
  { id: 'b1c', from: 'b1', to: 'c' },
]

function definitionOf(clusters: FollowedZoomClusters<Item>) {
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
        x: 'x',
        y: 'y',
        units: 'screen',
        size: 24,
        minZoom: (group) => group.minZoom,
        maxZoom: (group) => group.maxZoom,
      }),
      nodes(items, { name: 'items', x: 'x', y: 'y', size: 8, minZoom: clusters.minZoom }),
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

function mount(): {
  graph: GraphInstance
  clusters: FollowedZoomClusters<Item>
  canvas: HTMLCanvasElement
} {
  const clusters = createZoomClusters<Item>({ radius: 60, crossFade: false })
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    { definition: definitionOf(clusters), ariaLabel: 'graph' },
    () => fakeRenderer(),
  )
  clusters.follow(graph, { nodes: 'items', edges: 'links' })
  pump()
  return { graph, clusters, canvas: graph.element.querySelector('canvas') as HTMLCanvasElement }
}

function screenOf(graph: GraphInstance, key: Key): Point {
  const position = graph.positions.get(key)
  if (!position) throw new Error(`no position for ${String(key)}`)
  return graph.view.toScreen(position)
}

describe('createZoomClusters with drags', () => {
  it('computes nothing during a drag, and once at the drop', () => {
    const { graph, clusters, canvas } = mount()
    graph.view.set({ x: 500, y: 400, zoom: 2 })
    pump()
    let pushes = 0
    clusters.nodes.subscribeChanges(() => {
      pushes++
    })
    const start = screenOf(graph, 'c')
    expect(graph.pick(start)?.key).toBe('c')
    pointer(canvas, 'pointerdown', start)
    for (let step = 1; step <= 4; step++) {
      pointer(canvas, 'pointermove', { x: start.x - step * 60, y: start.y - step * 80 })
      pump()
    }
    expect(pushes).toBe(0)
    pointer(canvas, 'pointerup', { x: start.x - 240, y: start.y - 320 })
    pump()
    expect(pushes).toBe(1)
    pump()
    expect(pushes).toBe(1)
    graph.destroy()
  })

  it('moves the members of a dropped group along', () => {
    const { graph, clusters, canvas } = mount()
    const groups = [...current(clusters.nodes).values()] as ClusterNode[]
    const west = groups.find((group) => group.members.includes('a1') && group.count === 3)
    if (!west) throw new Error('no group of the three a nodes')
    graph.view.set({ x: west.x, y: west.y, zoom: (west.minZoom ?? 0) * 1.5 || 0.01 })
    pump()
    const start = screenOf(graph, west.key)
    expect(graph.pick(start)?.key).toBe(west.key)
    const zoom = graph.view.get().zoom
    const before = new Map(west.members.map((key) => [key, graph.positions.get(key) as Point]))
    pointer(canvas, 'pointerdown', start)
    pointer(canvas, 'pointermove', { x: start.x + 30, y: start.y })
    pump()
    expect(screenOf(graph, west.key).x).toBeCloseTo(start.x + 30, 3)
    pointer(canvas, 'pointermove', { x: start.x + 60, y: start.y })
    pointer(canvas, 'pointerup', { x: start.x + 60, y: start.y })
    pump()
    for (const [key, point] of before) {
      expect(graph.positions.get(key)?.x).toBeCloseTo(point.x + 60 / zoom, 3)
      expect(graph.positions.get(key)?.y).toBeCloseTo(point.y, 3)
    }
    const moved = [...current(clusters.nodes).values()].find(
      (group) => group.members.includes('a1') && group.count === 3,
    )
    if (!moved) throw new Error('the three a nodes are no group any more')
    expect(moved.x).toBeCloseTo(west.x + 60 / zoom, 3)
    expect(screenOf(graph, moved.key).x).toBeCloseTo(start.x + 60, 2)
    graph.destroy()
  })
})
