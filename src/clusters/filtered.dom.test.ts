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
  { id: 'a2', x: 0, y: 30, site: 'A' },
  { id: 'b', x: 12, y: 0 },
  { id: 'e', x: 12, y: 6 },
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
    states: { off: { hide: true } },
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

function mount() {
  const clusters = createZoomClusters<Spot>({ radius: 60, crossFade: false, filtered: true })
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    { definition: definitionOf(clusters), ariaLabel: 'graph' },
    () => fakeRenderer(),
  )
  clusters.follow(graph, { nodes: ['spots', 'sites'] })
  const pile = graph.groups.keyOf('sites', 'A')
  pump()
  graph.groups.unfold([pile])
  pump()
  expect(graph.groups.isFolded(pile)).toBe(false)
  return { graph, clusters, pile, canvas: container.querySelector('canvas') as HTMLCanvasElement }
}

function westOf(clusters: FollowedZoomClusters<Spot>, pile: Key, count: number): ClusterNode {
  const west = [...current(clusters.nodes).values()].find(
    (group) => group.members.includes(pile) && group.count === count,
  )
  if (!west) throw new Error(`no group of ${count} nodes around the stack`)
  return west
}

describe('createZoomClusters with filtered on a page', () => {
  it('computes the groups again once a state hides or shows nodes', () => {
    const { graph, clusters, pile } = mount()
    expect(westOf(clusters, pile, 5).members).toContain('b')
    graph.states.set('off', { nodes: ['a1'] })
    pump()
    expect(westOf(clusters, pile, 4).x).toBeCloseTo(6, 5)
    graph.states.clear('off')
    pump()
    expect(westOf(clusters, pile, 5).x).toBeCloseTo(4.8, 5)
    graph.destroy()
  })

  it('waits for the drop when a state hides nodes during a drag', () => {
    const { graph, clusters, canvas } = mount()
    graph.view.set({ x: 1000, y: 0, zoom: 2 })
    pump()
    let pushes = 0
    clusters.nodes.subscribeChanges(() => {
      pushes++
    })
    const start = screenOf(graph, 'c')
    expect(graph.pick(start)?.key).toBe('c')
    pointer(canvas, 'pointerdown', start)
    pointer(canvas, 'pointermove', { x: start.x + 30, y: start.y })
    graph.states.set('off', { nodes: ['a1'] })
    pump()
    expect(pushes).toBe(0)
    pointer(canvas, 'pointerup', { x: start.x + 30, y: start.y })
    pump()
    expect(pushes).toBe(1)
    graph.destroy()
  })

  it('drops a group without the hidden nodes, except those of its stacks', () => {
    const { graph, clusters, pile, canvas } = mount()
    graph.states.set('off', { nodes: ['a1', 'e'] })
    pump()
    const west = westOf(clusters, pile, 3)
    graph.view.set({ x: west.x, y: west.y, zoom: (west.minZoom ?? 0) * 1.5 || 0.01 })
    pump()
    const start = screenOf(graph, west.key)
    expect(graph.pick(start)?.key).toBe(west.key)
    const zoom = graph.view.get().zoom
    const before = new Map(['a0', 'a1', 'a2', 'b'].map((key) => [key, graph.positions.get(key)]))
    const left = graph.positions.get('e')
    pointer(canvas, 'pointerdown', start)
    pointer(canvas, 'pointermove', { x: start.x + 60, y: start.y })
    pointer(canvas, 'pointerup', { x: start.x + 60, y: start.y })
    pump()
    for (const [key, point] of before) {
      expect(graph.positions.get(key)?.x).toBeCloseTo((point?.x ?? 0) + 60 / zoom, 3)
    }
    expect(graph.positions.get('e')).toEqual(left)
    graph.destroy()
  })

  it('follows the member shown when another one takes its place', () => {
    const { graph, clusters, pile, canvas } = mount()
    graph.states.set('off', { nodes: ['a0'] })
    pump()
    graph.states.set('off', { nodes: ['a1'] })
    pump()
    const west = westOf(clusters, pile, 4)
    const zoom = (clusters.minZoomOf(pile) ?? 0) * 1.5
    graph.view.set({ x: 0, y: 0, zoom })
    pump()
    const from = graph.positions.get(west.key)?.x ?? 0
    const start = screenOf(graph, 'a0')
    expect(graph.pick(start)?.key).toBe('a0')
    pointer(canvas, 'pointerdown', start)
    pointer(canvas, 'pointermove', { x: start.x + 40 * zoom, y: start.y })
    pump()
    expect(graph.positions.get('a0')?.x).toBeCloseTo(40, 3)
    expect(graph.positions.get(west.key)?.x).toBeCloseTo(from + 10, 3)
    pointer(canvas, 'pointerup', { x: start.x + 40 * zoom, y: start.y })
    graph.destroy()
  })
})
