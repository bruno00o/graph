import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { followState } from '../core/follow'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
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

async function mount(links: readonly Link[], carried = false): Promise<GraphInstance> {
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
              edges<Link>(links, { source: 'from', target: 'to', follow: 'over', width: 2 }),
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
  dom.flushFrames()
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
    dom.flushFrames()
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
    dom.flushFrames()
    expect(graph.view.toWorld({ x: 0, y: 600 }).y).toBeGreaterThanOrEqual(880)
    graph.view.fit({ edges: ['e2'], padding: 0, duration: 0 })
    dom.flushFrames()
    expect(graph.view.toWorld({ x: 0, y: 600 }).y).toBeLessThan(880)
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
    dom.flushFrames()
    expect(graph.issues()).toEqual([])
    expect(maxYAll()).toBeGreaterThan(880)
    graph.update({
      definition: followed([
        { id: 'e1', from: 'a', to: 'b' },
        { id: 'f', from: 'a', to: 'c', over: ['e1', 'later'] },
      ]),
    })
    dom.flushFrames()
    expect(graph.issues()).toEqual([
      { type: 'missing-carrier', kind: 'edges', key: 'f', carrier: 'later' },
    ])
    expect(maxYAll()).toBeLessThan(880)
    graph.destroy()
  })
})
