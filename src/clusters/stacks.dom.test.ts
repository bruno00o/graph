import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { createGraphHost, type GraphInstance } from '../host/mount-graph'
import { groups, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { Key, LiveSource, Point } from '../types'
import { type ClusterNode, createZoomClusters, type FollowedZoomClusters } from './index'

vi.mock('../webgl/renderer', () => ({
  createWebglRenderer: () => fakeRenderer(),
  createSharedRenderer: () => fakeRenderer(),
}))

interface Spot {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly site?: string
}

const spots: Spot[] = [
  { id: 'a0', x: 0, y: 0, site: 'A' },
  { id: 'a1', x: 0, y: 0, site: 'A' },
  { id: 'a2', x: 0, y: 0, site: 'A' },
  { id: 'b', x: 12, y: 0 },
  { id: 'c', x: 1000, y: 0 },
]

function definitionOf(clusters: FollowedZoomClusters<Spot>) {
  return defineGraph({
    marks: [
      nodes(clusters.nodes, {
        name: 'zones',
        x: 'x',
        y: 'y',
        units: 'screen',
        size: 24,
        minZoom: (group) => group.minZoom,
        maxZoom: (group) => group.maxZoom,
      }),
      groups(spots, { by: 'site', name: 'sites', min: 2, minZoom: clusters.minZoom }),
      nodes(spots, { name: 'spots', x: 'x', y: 'y', size: 8, minZoom: clusters.minZoom }),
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

function screenOf(graph: GraphInstance, key: Key): Point {
  const position = graph.positions.get(key)
  if (!position) throw new Error(`no position for ${String(key)}`)
  return graph.view.toScreen(position)
}

describe('createZoomClusters over groups() with drags', () => {
  it('moves the members of an unfolded group inside a dropped group along', () => {
    const clusters = createZoomClusters<Spot>({ radius: 60, crossFade: false })
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      { definition: definitionOf(clusters), ariaLabel: 'graph' },
      () => fakeRenderer(),
    )
    clusters.follow(graph, { nodes: ['spots', 'sites'] })
    pump()
    const pile = graph.groups.keyOf('sites', 'A')
    graph.groups.unfold([pile])
    pump()
    const west = [...current(clusters.nodes).values()].find(
      (group: ClusterNode) => group.members.includes(pile) && group.count === 4,
    )
    if (!west) throw new Error('no group of the stack and b')
    graph.view.set({ x: west.x, y: west.y, zoom: (west.minZoom ?? 0) * 1.5 || 0.01 })
    pump()
    const start = screenOf(graph, west.key)
    expect(graph.pick(start)?.key).toBe(west.key)
    const zoom = graph.view.get().zoom
    const keys = ['a0', 'a1', 'a2', 'b']
    const before = new Map(keys.map((key) => [key, graph.positions.get(key) as Point]))
    pointer(container.querySelector('canvas') as HTMLCanvasElement, 'pointerdown', start)
    const canvas = container.querySelector('canvas') as HTMLCanvasElement
    pointer(canvas, 'pointermove', { x: start.x + 30, y: start.y })
    pump()
    pointer(canvas, 'pointermove', { x: start.x + 60, y: start.y })
    pointer(canvas, 'pointerup', { x: start.x + 60, y: start.y })
    pump()
    for (const [key, point] of before) {
      expect(graph.positions.get(key)?.x).toBeCloseTo(point.x + 60 / zoom, 3)
      expect(graph.positions.get(key)?.y).toBeCloseTo(point.y, 3)
    }
    const moved = [...current(clusters.nodes).values()].find(
      (group) => group.members.includes(pile) && group.count === 4,
    )
    expect(moved?.x).toBeCloseTo(west.x + 60 / zoom, 3)
    graph.destroy()
  })
})
