import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { followState } from '../core/follow'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom, settleFrames } from '../testing/dom'
import { createGraphHost, type GraphInstance } from './mount-graph'
import type { RenderInput } from './renderer'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly over?: readonly string[]
  readonly via?: readonly (readonly [number, number])[]
  readonly rank?: number
}

const items: Item[] = [
  { id: 'a', x: 0, y: 0 },
  { id: 'b', x: 400, y: 0 },
  { id: 'c', x: 400, y: 300 },
]

const chain: Link[] = [
  { id: 'e1', from: 'a', to: 'b' },
  { id: 'e2', from: 'b', to: 'c' },
  { id: 'f', from: 'a', to: 'c', over: ['e1', 'e2'] },
]

let dom: FakeDom
let input: RenderInput | null = null

async function mount(
  links: readonly Link[],
  carried = false,
  lane = false,
): Promise<GraphInstance> {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: carried
          ? [
              edges<Link>(links.slice(0, -1), {
                source: 'from',
                target: 'to',
                waypoints: 'via',
                width: 2,
              }),
              edges<Link>(links.slice(-1), {
                source: 'from',
                target: 'to',
                follow: 'over',
                width: 2,
              }),
              nodes<Item>(items, { x: 'x', y: 'y', size: 6 }),
            ]
          : [
              edges<Link>(links, {
                source: 'from',
                target: 'to',
                follow: 'over',
                followLane: lane ? { gap: 8, rank: 'rank' } : undefined,
                width: 2,
              }),
              nodes<Item>(items, { x: 'x', y: 'y', size: 6 }),
            ],
      }),
      ariaLabel: 'graphe',
      initialView: { x: 200, y: 150, zoom: 4 },
    },
    () => ({
      ...fakeRenderer(),
      sync: (next) => {
        input = next
      },
    }),
  )
  await vi.waitFor(() => {
    dom.flushFrames()
    expect(followState.create).not.toBeNull()
  })
  await settleFrames(graph, dom.flushFrames)
  return graph
}

function screenOf(graph: GraphInstance, x: number, y: number) {
  return graph.view.toScreen({ x, y })
}

function maxYOf(index: number): number {
  const fixed = input?.bundles?.fixed
  const count = fixed?.count[index] ?? 0
  const first = fixed?.start[index] ?? 0
  let maxY = Number.NEGATIVE_INFINITY
  for (let k = 0; k < count; k++) {
    maxY = Math.max(maxY, fixed?.points[(first + k) * 2 + 1] ?? 0)
  }
  return maxY
}

function pathOf(index: number): [number, number][] {
  const fixed = input?.bundles?.fixed
  const count = fixed?.count[index] ?? 0
  const first = fixed?.start[index] ?? 0
  const points: [number, number][] = []
  for (let k = 0; k < count; k++) {
    points.push([fixed?.points[(first + k) * 2] ?? 0, fixed?.points[(first + k) * 2 + 1] ?? 0])
  }
  return points
}

function yAt(index: number, x: number): number {
  const points: [number, number][] = [[0, 0], ...pathOf(index)]
  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1] as [number, number]
    const b = points[k] as [number, number]
    if (a[0] === b[0] || x < Math.min(a[0], b[0]) || x > Math.max(a[0], b[0])) continue
    return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])
  }
  return Number.NaN
}

function backtracks(index: number): number {
  const points = pathOf(index)
  let count = 0
  for (let k = 1; k < points.length; k++) {
    const [x0, y0] = points[k - 1] as [number, number]
    const [x1, y1] = points[k] as [number, number]
    if (x1 < x0 - 1e-6 || y1 < y0 - 1e-6) count++
  }
  return count
}

function nearest(index: number, x: number, y: number): number {
  let best = -1
  let distance = Number.POSITIVE_INFINITY
  pathOf(index).forEach(([px, py], at) => {
    const d = Math.hypot(px - x, py - y)
    if (d < distance) {
      distance = d
      best = at
    }
  })
  return distance < 20 ? best : -1
}

function plainDefinition(links: readonly Link[], follow: boolean) {
  return defineGraph({
    marks: [
      edges<Link>(
        links,
        follow
          ? { source: 'from', target: 'to', follow: 'over', width: 2 }
          : { source: 'from', target: 'to', width: 2 },
      ),
      nodes<Item>(items, { x: 'x', y: 'y', size: 6 }),
    ],
  })
}

beforeEach(() => {
  dom = installDom()
  input = null
})

afterEach(() => {
  dom.restore()
})

describe('followed edges in the host', () => {
  it('draws the chain of its carriers and picks along it, not along the chords', async () => {
    const graph = await mount(chain)
    expect(input?.bundles?.isFixed(2)).toBe(true)
    expect(input?.bundles?.isFixed(0)).toBe(false)
    expect(input?.bundles?.isFixed(1)).toBe(false)
    expect(graph.pick(screenOf(graph, 395.3, 4.7))?.key).toBe('f')
    expect(graph.pick(screenOf(graph, 392, 0))?.key).toBe('e1')
    expect(graph.pick(screenOf(graph, 200, 150))).toBeNull()
  })

  it('keeps the chain on its carriers as they move', async () => {
    const graph = await mount(chain)
    expect(maxYOf(2)).toBeLessThan(30)
    graph.positions.set([['b', { x: 400, y: 100 }]])
    await settleFrames(graph, dom.flushFrames)
    expect(maxYOf(2)).toBeGreaterThan(90)
    expect(graph.pick(screenOf(graph, 396.1, 103.1))?.key).toBe('f')
  })

  it('chains the waypoints of its carriers', async () => {
    const graph = await mount(
      [
        { id: 'e1', from: 'a', to: 'b', via: [[200, 900]] },
        { id: 'e2', from: 'a', to: 'b' },
        { id: 'f', from: 'a', to: 'b', over: ['e1'] },
      ],
      true,
    )
    expect(input?.bundles?.isFixed(2)).toBe(true)
    expect(maxYOf(2)).toBeGreaterThan(880)
    graph.view.fit({ edges: ['f'], padding: 0, duration: 0 })
    await settleFrames(graph, dom.flushFrames)
    expect(graph.view.toWorld({ x: 0, y: 600 }).y).toBeGreaterThanOrEqual(880)
    graph.view.fit({ edges: ['e2'], padding: 0, duration: 0 })
    await settleFrames(graph, dom.flushFrames)
    expect(graph.view.toWorld({ x: 0, y: 600 }).y).toBeLessThan(880)
  })

  it('spreads followed edges that share carriers into parallel lanes', async () => {
    const graph = await mount(
      [
        { id: 'e1', from: 'a', to: 'b' },
        { id: 'e2', from: 'b', to: 'c' },
        { id: 'f1', from: 'a', to: 'c', over: ['e1', 'e2'], rank: 0 },
        { id: 'f2', from: 'a', to: 'c', over: ['e1', 'e2'], rank: 2 },
      ],
      false,
      true,
    )
    expect(input?.bundles?.isFixed(2)).toBe(true)
    expect(input?.bundles?.isFixed(3)).toBe(true)
    expect(yAt(2, 193.5)).toBeCloseTo(-1, 3)
    expect(yAt(3, 193.5)).toBeCloseTo(1, 3)
    expect(graph.pick(screenOf(graph, 193.5, 1))?.key).toBe('f2')
  })

  it('centers unranked lanes in arrival order', async () => {
    await mount(
      [
        { id: 'e1', from: 'a', to: 'b' },
        { id: 'e2', from: 'b', to: 'c' },
        { id: 'f1', from: 'a', to: 'c', over: ['e1', 'e2'] },
        { id: 'f2', from: 'a', to: 'c', over: ['e1', 'e2'] },
      ],
      false,
      true,
    )
    expect(yAt(2, 193.5)).toBeCloseTo(-1, 3)
    expect(yAt(3, 193.5)).toBeCloseTo(1, 3)
  })

  it('sends no fixed paths without a follow list', async () => {
    await mount([
      { id: 'e1', from: 'a', to: 'b' },
      { id: 'f', from: 'a', to: 'c' },
    ])
    expect(input?.bundles?.any).toBe(false)
    expect(input?.bundles?.fixed).toBeNull()
  })

  it('reports a missing carrier key in issues until the key arrives, then again if it leaves', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const followed = (links: Link[]) =>
      defineGraph({
        marks: [
          edges<Link>(
            links.filter((link) => link.id !== 'f'),
            {
              source: 'from',
              target: 'to',
              waypoints: 'via',
            },
          ),
          edges<Link>(
            links.filter((link) => link.id === 'f'),
            {
              source: 'from',
              target: 'to',
              follow: 'over',
              width: 2,
            },
          ),
          nodes<Item>(items, { x: 'x', y: 'y', size: 6 }),
        ],
      })
    const maxYAll = () => {
      const fixed = input?.bundles?.fixed
      if (!fixed) return Number.NEGATIVE_INFINITY
      let highest = Number.NEGATIVE_INFINITY
      for (let index = 0; index < fixed.count.length; index++) {
        highest = Math.max(highest, maxYOf(index))
      }
      return highest
    }
    const graph = createGraphHost(
      container,
      {
        definition: followed([
          { id: 'e1', from: 'a', to: 'b' },
          { id: 'f', from: 'a', to: 'c', over: ['e1', 'later'] },
        ]),
        ariaLabel: 'graphe',
        initialView: { x: 200, y: 150, zoom: 4 },
      },
      () => ({
        ...fakeRenderer(),
        sync: (next) => {
          input = next
        },
      }),
    )
    await vi.waitFor(() => {
      dom.flushFrames()
      expect(graph.issues()).toEqual([
        { type: 'missing-carrier', kind: 'edges', key: 'f', carrier: 'later' },
      ])
    })
    expect(maxYAll()).toBeLessThan(880)
    graph.update({
      definition: followed([
        { id: 'e1', from: 'a', to: 'b' },
        { id: 'later', from: 'b', to: 'c', via: [[200, 900]] },
        { id: 'f', from: 'a', to: 'c', over: ['e1', 'later'] },
      ]),
    })
    await settleFrames(graph, dom.flushFrames)
    expect(graph.issues()).toEqual([])
    expect(maxYAll()).toBeGreaterThan(880)
    graph.update({
      definition: followed([
        { id: 'e1', from: 'a', to: 'b' },
        { id: 'f', from: 'a', to: 'c', over: ['e1', 'later'] },
      ]),
    })
    await settleFrames(graph, dom.flushFrames)
    expect(graph.issues()).toEqual([
      { type: 'missing-carrier', kind: 'edges', key: 'f', carrier: 'later' },
    ])
    expect(maxYAll()).toBeLessThan(880)
    graph.destroy()
  })

  it('walks a carrier listed against the chain from its far end', async () => {
    await mount([
      { id: 'e1', from: 'a', to: 'b' },
      { id: 'e2', from: 'c', to: 'b' },
      { id: 'f', from: 'a', to: 'c', over: ['e1', 'e2'] },
    ])
    expect(pathOf(2).length).toBeGreaterThan(2)
    expect(backtracks(2)).toBe(0)
    expect(maxYOf(2)).toBeGreaterThan(10)
    expect(maxYOf(2)).toBeLessThan(30)
  })

  it('walks a first carrier that ends at the source of the followed edge', async () => {
    await mount([
      { id: 'e1', from: 'b', to: 'a' },
      { id: 'e2', from: 'b', to: 'c' },
      { id: 'f', from: 'a', to: 'c', over: ['e1', 'e2'] },
    ])
    expect(pathOf(2).length).toBeGreaterThan(2)
    expect(backtracks(2)).toBe(0)
    expect(maxYOf(2)).toBeGreaterThan(10)
    expect(maxYOf(2)).toBeLessThan(30)
  })

  it('enters a carrier that misses the chain by its nearest end', async () => {
    await mount([
      { id: 'e1', from: 'a', to: 'b' },
      { id: 'e2', from: 'c', to: 'b' },
      { id: 'f', from: 'a', to: 'c', over: ['e2'] },
    ])
    expect(backtracks(2)).toBe(0)
    expect(maxYOf(2)).toBeLessThan(30)
  })

  it('walks the waypoints of a reversed carrier in reverse', async () => {
    await mount(
      [
        {
          id: 'e1',
          from: 'b',
          to: 'a',
          via: [
            [300, 900],
            [100, 500],
          ],
        },
        { id: 'e2', from: 'a', to: 'b' },
        { id: 'f', from: 'a', to: 'b', over: ['e1'] },
      ],
      true,
    )
    const low = nearest(2, 100, 500)
    const high = nearest(2, 300, 900)
    expect(low).toBeGreaterThanOrEqual(0)
    expect(high).toBeGreaterThan(low)
  })

  it('stops following once an update drops follow from the mark', async () => {
    const graph = await mount(chain)
    expect(input?.bundles?.isFixed(2)).toBe(true)
    graph.update({ definition: plainDefinition(chain, false) })
    await settleFrames(graph, dom.flushFrames)
    expect(input?.bundles?.isFixed(2)).toBe(false)
    expect(input?.bundles?.fixed?.count[2] ?? 0).toBe(0)
    graph.update({ definition: plainDefinition(chain, true) })
    await settleFrames(graph, dom.flushFrames)
    expect(input?.bundles?.isFixed(2)).toBe(true)
    expect(maxYOf(2)).toBeGreaterThan(10)
    graph.destroy()
  })

  it('stops following an edge that moves to a mark without follow', async () => {
    const links: Link[] = [
      { id: 'e1', from: 'a', to: 'b' },
      { id: 'e2', from: 'b', to: 'c' },
    ]
    const followed: Link = { id: 'f', from: 'a', to: 'c', over: ['e1', 'e2'] }
    const define = (moved: boolean) =>
      defineGraph({
        marks: [
          edges<Link>(moved ? [...links, followed] : links, { source: 'from', target: 'to' }),
          edges<Link>(moved ? [] : [followed], {
            source: 'from',
            target: 'to',
            follow: 'over',
            width: 2,
          }),
          nodes<Item>(items, { x: 'x', y: 'y', size: 6 }),
        ],
      })
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      { definition: define(false), ariaLabel: 'graphe', initialView: { x: 200, y: 150, zoom: 4 } },
      () => ({
        ...fakeRenderer(),
        sync: (next) => {
          input = next
        },
      }),
    )
    await vi.waitFor(() => {
      dom.flushFrames()
      expect(followState.create).not.toBeNull()
      expect(maxYOf(2)).toBeGreaterThan(10)
    })
    graph.update({ definition: define(true) })
    await settleFrames(graph, dom.flushFrames)
    dom.flushFrames()
    const index = graph.count().edges - 1
    expect(index).toBe(2)
    expect(input?.bundles?.isFixed(2)).toBe(false)
    expect(input?.bundles?.fixed?.count[2] ?? 0).toBe(0)
    graph.destroy()
  })

  it('starts following when an update adds follow to a graph that never had it', async () => {
    const warm = await mount(chain)
    warm.destroy()
    const graph = await mount([
      { id: 'e1', from: 'a', to: 'b' },
      { id: 'e2', from: 'b', to: 'c' },
      { id: 'f', from: 'a', to: 'c' },
    ])
    expect(input?.bundles?.any).toBe(false)
    graph.update({ definition: plainDefinition(chain, true) })
    await settleFrames(graph, dom.flushFrames)
    expect(input?.bundles?.isFixed(2)).toBe(true)
    expect(maxYOf(2)).toBeGreaterThan(10)
    graph.destroy()
  })
})
