import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom, settleFrames } from '../testing/dom'
import { createGraphHost, type GraphInstance } from './mount-graph'
import type { RenderInput } from './renderer'

const counts = vi.hoisted(() => ({ shape: 0 }))

vi.mock('./follow-chain', async (importOriginal) => {
  const module = await importOriginal<typeof import('./follow-chain')>()
  class CountedChain extends module.FollowChain {
    override shape(...args: Parameters<InstanceType<typeof module.FollowChain>['shape']>): void {
      counts.shape++
      super.shape(...args)
    }
  }
  return { ...module, FollowChain: CountedChain }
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
let watch: ((next: RenderInput) => void) | null = null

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
        watch?.(next)
      },
    }),
  )
  await vi.waitFor(() => {
    dom.flushFrames()
    expect(counts.shape).toBeGreaterThan(0)
  })
  await settleFrames(graph, dom.flushFrames)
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
  watch = null
  counts.shape = 0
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
    expect(counts.shape).toBe(2)
    counts.shape = 0
    graph.positions.set([['b', { x: 400, y: 100 }]])
    await settleFrames(graph, dom.flushFrames)
    expect(counts.shape).toBe(1)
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
    expect(counts.shape).toBe(3)
    counts.shape = 0
    graph.positions.set([['b', { x: 400, y: 100 }]])
    await settleFrames(graph, dom.flushFrames)
    expect(counts.shape).toBe(2)
    expect(pointNear(2, 200, 50, 1)).toBe(true)
    expect(pointNear(3, 200, 50, 1)).toBe(true)
    expect(pointNear(4, 200, 300, 1)).toBe(true)
    graph.destroy()
  })

  it('recomputes only the chains a data flush touches', async () => {
    const carriers: Link[] = [
      { id: 'e1', from: 'a', to: 'b' },
      { id: 'e2', from: 'c', to: 'd' },
    ]
    const followed: Link[] = [
      { id: 'f1', from: 'a', to: 'b', over: ['e1'] },
      { id: 'f2', from: 'c', to: 'd', over: ['e2'] },
    ]
    const graph = await mount([...carriers, ...followed])
    const define = (nodeItems: readonly Item[], links: readonly Link[]) =>
      defineGraph({
        transitions: { positions: 0 },
        marks: [
          edges<Link>(carriers, { source: 'from', target: 'to' }),
          edges<Link>(links, { source: 'from', target: 'to', follow: 'over', width: 2 }),
          nodes<Item>(nodeItems, { x: 'x', y: 'y', size: 6 }),
        ],
      })
    graph.update({ definition: define(items, followed) })
    await settleFrames(graph, dom.flushFrames)
    counts.shape = 0
    const moved = items.map((item) => (item.id === 'b' ? { ...item, y: 100 } : item))
    graph.update({ definition: define(moved, followed) })
    await settleFrames(graph, dom.flushFrames)
    expect(counts.shape).toBe(1)
    expect(pointNear(2, 200, 50, 1)).toBe(true)
    expect(pointNear(3, 200, 300, 1)).toBe(true)
    counts.shape = 0
    const touched = moved.map((item) => (item.id === 'c' ? { ...item } : item))
    graph.update({ definition: define(touched, followed) })
    await settleFrames(graph, dom.flushFrames)
    expect(counts.shape).toBe(1)
    expect(pointNear(3, 200, 300, 1)).toBe(true)
    counts.shape = 0
    graph.update({
      definition: define(touched, [followed[0] as Link, { ...(followed[1] as Link) }]),
    })
    await settleFrames(graph, dom.flushFrames)
    expect(counts.shape).toBe(1)
    expect(pointNear(2, 200, 50, 1)).toBe(true)
    expect(pointNear(3, 200, 300, 1)).toBe(true)
    graph.destroy()
  })

  it('redraws the chain in the same flush the scene erases it', async () => {
    const graph = await mount([
      { id: 'e1', from: 'a', to: 'b' },
      { id: 'f1', from: 'a', to: 'b', over: ['e1'] },
    ])
    const sent: number[] = []
    const fixed = () => input?.bundles?.fixed?.count[1] ?? 0
    expect(fixed()).toBeGreaterThan(0)
    watch = (next) => {
      sent.push(next.bundles?.fixed?.count[1] ?? 0)
    }
    counts.shape = 0
    graph.update({
      definition: defineGraph({
        transitions: { positions: 0 },
        marks: [
          edges<Link>([{ id: 'e1', from: 'a', to: 'b' }], { source: 'from', target: 'to' }),
          edges<Link>([{ id: 'f1', from: 'a', to: 'b', over: ['e1'] }], {
            source: 'from',
            target: 'to',
            follow: 'over',
            width: 3,
          }),
          nodes<Item>(items, { x: 'x', y: 'y', size: 6 }),
        ],
      }),
    })
    await settleFrames(graph, dom.flushFrames)
    dom.flushFrames()
    expect(counts.shape).toBe(1)
    expect(sent.length).toBeGreaterThan(0)
    expect(sent.every((count) => count > 0)).toBe(true)
    graph.destroy()
  })
})
