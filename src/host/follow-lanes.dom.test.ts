import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { followState } from '../core/follow'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom, settleFrames } from '../testing/dom'
import type { Key, Mark } from '../types'
import { createGraphHost, type GraphInstance } from './mount-graph'
import type { RenderInput } from './renderer'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
}

interface Link {
  readonly id: Key
  readonly from: string
  readonly to: string
  readonly over?: readonly Key[]
  readonly rank?: number
}

const items: Item[] = [
  { id: 'a', x: 0, y: 0 },
  { id: 'b', x: 400, y: 0 },
  { id: 'c', x: 400, y: 300 },
]

const e1: Link = { id: 'e1', from: 'a', to: 'b' }
const e2: Link = { id: 'e2', from: 'b', to: 'c' }

let dom: FakeDom
let input: RenderInput | null = null
let made: Mark[] = []

interface Second {
  readonly links: readonly Link[]
  readonly lane: { gap: number } | null
}

function definition(links: readonly Link[], rank = false, second: Second | null = null) {
  const marks = [
    edges<Link>(links, {
      source: 'from',
      target: 'to',
      follow: 'over',
      followLane: rank ? { gap: 8, rank: 'rank' } : { gap: 8 },
      width: 2,
    }),
    ...(second
      ? [
          edges<Link>(second.links, {
            source: 'from',
            target: 'to',
            follow: 'over',
            ...(second.lane ? { followLane: second.lane } : {}),
            width: 2,
          }),
        ]
      : []),
    nodes<Item>(items, { x: 'x', y: 'y', size: 6 }),
  ]
  made.push(...marks)
  return defineGraph({ marks })
}

async function mount(
  links: readonly Link[],
  rank = false,
  view: { x: number; y: number; zoom: number } | undefined = { x: 200, y: 150, zoom: 4 },
  second: Second | null = null,
): Promise<GraphInstance> {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: definition(links, rank, second),
      ariaLabel: 'graphe',
      ...(view ? { initialView: view } : {}),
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

function toSegment(px: number, py: number, a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const length = dx * dx + dy * dy
  const t =
    length > 0 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / length)) : 0
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy)
}

function screenPath(graph: GraphInstance, index: number): [number, number][] {
  return pathOf(index).map((point) => {
    const { x, y } = graph.view.toScreen({ x: point[0], y: point[1] })
    return [x, y]
  })
}

function sampled(points: readonly [number, number][]): [number, number][] {
  const out: [number, number][] = []
  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1] as [number, number]
    const b = points[k] as [number, number]
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])))
    for (let step = 0; step <= steps; step++) {
      const t = step / steps
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
    }
  }
  return out
}

function screenGaps(graph: GraphInstance, from: number, to: number): number[] {
  const base = screenPath(graph, from)
  return sampled(screenPath(graph, to)).map(([px, py]) => {
    let best = Number.POSITIVE_INFINITY
    for (let k = 1; k < base.length; k++) {
      best = Math.min(
        best,
        toSegment(px, py, base[k - 1] as [number, number], base[k] as [number, number]),
      )
    }
    return best
  })
}

function yAt(index: number, x: number, start: [number, number] = [0, 0]): number {
  const points = [start, ...pathOf(index)]
  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1] as [number, number]
    const b = points[k] as [number, number]
    if (a[0] === b[0] || x < Math.min(a[0], b[0]) || x > Math.max(a[0], b[0])) continue
    return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])
  }
  return Number.NaN
}

function expectGap(graph: GraphInstance, from: number, to: number, pixels: number): void {
  const gaps = screenGaps(graph, from, to)
  expect(gaps.length).toBeGreaterThan(0)
  for (const gap of gaps) expect(Math.abs(gap - pixels)).toBeLessThanOrEqual(1)
}

beforeEach(() => {
  dom = installDom()
  input = null
  made = []
})

afterEach(() => {
  dom.restore()
})

describe('lanes of followed edges', () => {
  it('centers two unranked lanes on the carriers', async () => {
    const f1: Link = { id: 'f1', from: 'a', to: 'c', over: ['e1', 'e2'] }
    const f2: Link = { id: 'f2', from: 'a', to: 'c', over: ['e1', 'e2'] }
    const graph = await mount([e1, e2, f1, f2])
    expectGap(graph, 2, 3, 8)
    const sides = [2, 3].map((index) => Math.sign(yAt(index, 200)))
    expect(sides[0]).not.toBe(0)
    expect(sides[0]).toBe(-(sides[1] ?? 0))
    graph.destroy()
  })

  it('keeps the middle of three unranked lanes on the carriers', async () => {
    const links: Link[] = [1, 2, 3].map((n) => ({
      id: `f${n}`,
      from: 'a',
      to: 'c',
      over: ['e1', 'e2'],
    }))
    const graph = await mount([e1, e2, ...links])
    expectGap(graph, 2, 3, 8)
    expectGap(graph, 4, 3, 8)
    expectGap(graph, 2, 4, 16)
    graph.destroy()
  })

  it('orders lanes by rank and packs them around the carriers', async () => {
    const graph = await mount(
      [
        e1,
        e2,
        { id: 'f1', from: 'a', to: 'c', over: ['e1', 'e2'], rank: 5 },
        { id: 'f2', from: 'a', to: 'c', over: ['e1', 'e2'], rank: 9 },
      ],
      true,
    )
    expectGap(graph, 2, 3, 8)
    expect(yAt(2, 200)).toBeCloseTo(-1, 3)
    expect(yAt(3, 200)).toBeCloseTo(1, 3)
    graph.destroy()
  })

  it('puts the higher rank on the other side when the ranks are swapped', async () => {
    const graph = await mount(
      [
        e1,
        e2,
        { id: 'f1', from: 'a', to: 'c', over: ['e1', 'e2'], rank: 9 },
        { id: 'f2', from: 'a', to: 'c', over: ['e1', 'e2'], rank: 5 },
      ],
      true,
    )
    expect(yAt(2, 200)).toBeCloseTo(1, 3)
    expect(yAt(3, 200)).toBeCloseTo(-1, 3)
    graph.destroy()
  })

  it('separates two edges that run the same carriers in opposite directions', async () => {
    const graph = await mount([
      e1,
      e2,
      { id: 'f1', from: 'a', to: 'c', over: ['e1', 'e2'] },
      { id: 'f2', from: 'c', to: 'a', over: ['e2', 'e1'] },
    ])
    expectGap(graph, 2, 3, 8)
    expect(yAt(2, 200)).toBeCloseTo(-1, 3)
    expect(yAt(3, 200, [400, 300])).toBeCloseTo(1, 3)
    graph.destroy()
  })

  it('keeps a lane parallel to its carrier along the whole first segment', async () => {
    const graph = await mount([
      e1,
      e2,
      { id: 'f1', from: 'a', to: 'c', over: ['e1', 'e2'] },
      { id: 'f2', from: 'a', to: 'c', over: ['e1', 'e2'] },
    ])
    for (const index of [2, 3]) {
      let parallel = 0
      for (let x = 0; x < 384; x++) {
        if (Math.abs(Math.abs(yAt(index, x)) - 1) < 0.05) parallel++
      }
      expect(parallel).toBeGreaterThanOrEqual(0.9 * 384)
    }
    graph.destroy()
  })

  it('draws a followed edge without a lane on the carriers and out of the count', async () => {
    const graph = await mount(
      [
        e1,
        e2,
        { id: 'f1', from: 'a', to: 'c', over: ['e1', 'e2'] },
        { id: 'f2', from: 'a', to: 'c', over: ['e1', 'e2'] },
      ],
      false,
      undefined,
      { links: [{ id: 'p', from: 'a', to: 'c', over: ['e1', 'e2'] }], lane: null },
    )
    expectGap(graph, 2, 3, 8)
    for (const x of [50, 150, 250, 350]) expect(yAt(4, x)).toBeCloseTo(0, 6)
    graph.destroy()
  })

  it('spaces neighbors of different gaps by the average of their gaps', async () => {
    const graph = await mount(
      [e1, e2, { id: 'f1', from: 'a', to: 'c', over: ['e1', 'e2'] }],
      false,
      undefined,
      { links: [{ id: 'f2', from: 'a', to: 'c', over: ['e1', 'e2'] }], lane: { gap: 16 } },
    )
    expectGap(graph, 2, 3, 12)
    graph.destroy()
  })

  it('puts an unranked edge at rank 0 and keeps arrival order for equal ranks', async () => {
    const graph = await mount(
      [
        e1,
        e2,
        { id: 'f1', from: 'a', to: 'c', over: ['e1', 'e2'], rank: 2 },
        { id: 'f2', from: 'a', to: 'c', over: ['e1', 'e2'] },
      ],
      true,
    )
    expect(input?.bundles?.isFixed(3)).toBe(true)
    expectGap(graph, 2, 3, 8)
    graph.destroy()
  })

  it('moves the remaining lanes over when an edge leaves their group', async () => {
    const f1: Link = { id: 'f1', from: 'a', to: 'c', over: ['e1', 'e2'] }
    const f2: Link = { id: 'f2', from: 'a', to: 'c', over: ['e1', 'e2'] }
    const f3: Link = { id: 'f3', from: 'a', to: 'c', over: ['e1', 'e2'] }
    const graph = await mount([e1, e2, f1, f2, f3])
    expectGap(graph, 2, 3, 8)
    expectGap(graph, 2, 4, 16)
    graph.update({ definition: definition([e1, e2, f2, f3]) })
    await settleFrames(graph, dom.flushFrames)
    expect(input?.bundles?.isFixed(2)).toBe(false)
    expectGap(graph, 4, 3, 8)
    graph.destroy()
  })

  it('keeps the gap in screen pixels as the view zooms in and out', async () => {
    const graph = await mount(
      [
        e1,
        e2,
        { id: 'f1', from: 'a', to: 'c', over: ['e1', 'e2'], rank: 0 },
        { id: 'f2', from: 'a', to: 'c', over: ['e1', 'e2'], rank: 2 },
      ],
      true,
    )
    expectGap(graph, 2, 3, 8)
    graph.view.set({ x: 200, y: 150, zoom: 16 })
    await settleFrames(graph, dom.flushFrames)
    expectGap(graph, 2, 3, 8)
    graph.view.set({ x: 200, y: 150, zoom: 1 })
    await settleFrames(graph, dom.flushFrames)
    expectGap(graph, 2, 3, 8)
    graph.destroy()
  })

  it('waits for a quarter of a zoom step before it moves the lanes', async () => {
    const graph = await mount(
      [
        e1,
        e2,
        { id: 'f1', from: 'a', to: 'c', over: ['e1', 'e2'], rank: 0 },
        { id: 'f2', from: 'a', to: 'c', over: ['e1', 'e2'], rank: 2 },
      ],
      true,
    )
    const before = pathOf(3)
    graph.view.set({ x: 200, y: 150, zoom: 4.8 })
    await settleFrames(graph, dom.flushFrames)
    expect(pathOf(3)).toEqual(before)
    graph.view.set({ x: 200, y: 150, zoom: 5.1 })
    await settleFrames(graph, dom.flushFrames)
    expect(pathOf(3)).not.toEqual(before)
    expectGap(graph, 2, 3, 8)
    graph.destroy()
  })

  it('draws the gap at the zoom of the first fit', async () => {
    const graph = await mount(
      [
        e1,
        e2,
        { id: 'f1', from: 'a', to: 'c', over: ['e1', 'e2'], rank: 0 },
        { id: 'f2', from: 'a', to: 'c', over: ['e1', 'e2'], rank: 2 },
      ],
      true,
      undefined,
    )
    graph.view.fit({ duration: 0 })
    await settleFrames(graph, dom.flushFrames)
    expectGap(graph, 2, 3, 8)
    graph.destroy()
  })

  it('tells a number key from the same key as a string', async () => {
    const graph = await mount([
      { id: 1, from: 'a', to: 'b' },
      { id: 2, from: 'b', to: 'c' },
      { id: '1', from: 'a', to: 'b' },
      { id: '2', from: 'b', to: 'c' },
      { id: 'f1', from: 'a', to: 'c', over: [1, 2] },
      { id: 'f2', from: 'a', to: 'c', over: ['1', '2'] },
    ])
    expect(input?.bundles?.isFixed(4)).toBe(true)
    expect(input?.bundles?.isFixed(5)).toBe(true)
    expect(pathOf(5)).toEqual(pathOf(4))
    graph.destroy()
  })

  it('forgets the marks of past definitions', async () => {
    const maps = new Set<Map<unknown, unknown>>()
    const set = Map.prototype.set
    const spy = vi.spyOn(Map.prototype, 'set').mockImplementation(function (
      this: Map<unknown, unknown>,
      key: unknown,
      value: unknown,
    ) {
      if (made.includes(key as Mark)) maps.add(this)
      return set.call(this, key, value)
    })
    const links = [e1, e2, { id: 'f', from: 'a', to: 'c', over: ['e1', 'e2'] } as Link]
    const graph = await mount(links)
    for (let k = 0; k < 50; k++) {
      graph.update({ definition: definition(links) })
      await settleFrames(graph, dom.flushFrames)
    }
    spy.mockRestore()
    expect(maps.size).toBeGreaterThan(0)
    for (const map of maps) expect(map.size).toBeLessThanOrEqual(2)
    graph.destroy()
  })
})
