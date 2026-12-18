import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { createGraphHost, type GraphInstance } from './mount-graph'
import type { RenderInput } from './renderer'

const counts = vi.hoisted(() => ({ shapeRoute: 0 }))

vi.mock('../core/route-shape', async (importOriginal) => {
  const module = await importOriginal<typeof import('../core/route-shape')>()
  return {
    ...module,
    shapeRoute: (...args: Parameters<typeof module.shapeRoute>) => {
      counts.shapeRoute++
      return module.shapeRoute(...args)
    },
  }
})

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
}

const items: Item[] = [
  { id: 'a', x: 0, y: 0 },
  { id: 'b', x: 400, y: 0 },
  { id: 'c', x: 0, y: 300 },
  { id: 'd', x: 400, y: 300 },
]

let dom: FakeDom
let input: RenderInput | null = null

async function mount(links: readonly Link[]): Promise<GraphInstance> {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: defineGraph({
        transitions: { positions: 0 },
        marks: [
          edges<Link>(
            links.filter((link) => !link.over),
            { source: 'from', target: 'to' },
          ),
          edges<Link>(
            links.filter((link) => link.over),
            {
              source: 'from',
              target: 'to',
              follow: 'over',
              width: 2,
            },
          ),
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
    expect(counts.shapeRoute).toBeGreaterThan(0)
  })
  dom.flushFrames()
  return graph
}

function pointNear(index: number, x: number, y: number, tolerance: number): boolean {
  const fixed = input?.bundles?.fixed
  const count = fixed?.count[index] ?? 0
  const first = fixed?.start[index] ?? 0
  for (let k = 0; k < count; k++) {
    const px = fixed?.points[(first + k) * 2] ?? 0
    const py = fixed?.points[(first + k) * 2 + 1] ?? 0
    if (Math.abs(px - x) <= tolerance && Math.abs(py - y) <= tolerance) return true
  }
  return false
}

beforeEach(() => {
  dom = installDom()
  input = null
  counts.shapeRoute = 0
})

afterEach(() => {
  dom.restore()
})

describe('incremental follow recompute', () => {
  it('recomputes only the chains whose carriers moved', async () => {
    const graph = await mount([
      { id: 'e1', from: 'a', to: 'b' },
      { id: 'e2', from: 'c', to: 'd' },
      { id: 'f1', from: 'a', to: 'b', over: ['e1'] },
      { id: 'f2', from: 'c', to: 'd', over: ['e2'] },
    ])
    expect(counts.shapeRoute).toBe(2)
    counts.shapeRoute = 0
    graph.positions.set([['b', { x: 400, y: 100 }]])
    dom.flushFrames()
    expect(counts.shapeRoute).toBe(1)
    expect(pointNear(2, 200, 50, 1)).toBe(true)
    expect(pointNear(3, 200, 300, 1)).toBe(true)
    graph.destroy()
  })

  it('propagates the dirt through cascades in depth order', async () => {
    const graph = await mount([
      { id: 'e1', from: 'a', to: 'b' },
      { id: 'e2', from: 'c', to: 'd' },
      { id: 'f1', from: 'a', to: 'b', over: ['e1'] },
      { id: 'g', from: 'a', to: 'b', over: ['f1'] },
      { id: 'f2', from: 'c', to: 'd', over: ['e2'] },
    ])
    expect(counts.shapeRoute).toBe(3)
    counts.shapeRoute = 0
    graph.positions.set([['b', { x: 400, y: 100 }]])
    dom.flushFrames()
    expect(counts.shapeRoute).toBe(2)
    expect(pointNear(2, 200, 50, 1)).toBe(true)
    expect(pointNear(3, 200, 50, 1)).toBe(true)
    expect(pointNear(4, 200, 300, 1)).toBe(true)
    graph.destroy()
  })

  it('recomputes everything when a data flush forces it', async () => {
    const graph = await mount([
      { id: 'e1', from: 'a', to: 'b' },
      { id: 'e2', from: 'c', to: 'd' },
      { id: 'f1', from: 'a', to: 'b', over: ['e1'] },
      { id: 'f2', from: 'c', to: 'd', over: ['e2'] },
    ])
    counts.shapeRoute = 0
    graph.update({
      definition: defineGraph({
        transitions: { positions: 0 },
        marks: [
          edges<Link>(
            [
              { id: 'e1', from: 'a', to: 'b' },
              { id: 'e2', from: 'c', to: 'd' },
            ],
            { source: 'from', target: 'to' },
          ),
          edges<Link>(
            [
              { id: 'f1', from: 'a', to: 'b', over: ['e1'] },
              { id: 'f2', from: 'c', to: 'd', over: ['e2'] },
            ],
            { source: 'from', target: 'to', follow: 'over', width: 2 },
          ),
          nodes<Item>(
            items.map((item) => (item.id === 'b' ? { ...item, y: 100 } : item)),
            { x: 'x', y: 'y', size: 6 },
          ),
        ],
      }),
    })
    dom.flushFrames()
    expect(counts.shapeRoute).toBe(2)
    graph.destroy()
  })
})
