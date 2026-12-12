import { describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { createGraph } from '../headless'
import { edges, nodes } from '../marks'
import type { Key, Layout, LayoutGraph } from '../types'

interface Item {
  readonly id: string
  readonly parent?: string
  readonly x?: number
  readonly y?: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

function capture(seen: LayoutGraph[]): Layout {
  return {
    name: 'capture',
    options: {},
    start(graph, listener) {
      seen.push(graph)
      const xy = Float32Array.from(graph.xy)
      for (let index = 0; index < graph.capacity; index++) {
        if (graph.movable[index] !== 1) continue
        xy[index * 2] = index * 10
        xy[index * 2 + 1] = -index
      }
      queueMicrotask(() => listener.end(xy))
      return { pin: () => {}, stop: () => {} }
    },
  }
}

function chain(count: number): { items: Item[]; links: Link[] } {
  const items = Array.from({ length: count }, (_, at) => ({ id: `n${at}` }))
  const links = Array.from({ length: count - 1 }, (_, at) => ({
    id: `l${at}`,
    from: `n${at}`,
    to: `n${at + 1}`,
  }))
  return { items, links }
}

function graphOf(items: readonly Item[], links: readonly Link[]) {
  return createGraph({
    definition: defineGraph({
      marks: [
        nodes<Item>(items, { parent: (item) => item.parent ?? null, x: 'x', y: 'y' }),
        edges<Link>(links, { source: 'from', target: 'to' }),
      ],
      layout: null,
    }),
  })
}

function pairs(graph: LayoutGraph): string[] {
  const out: string[] = []
  for (let at = 0; at < graph.edges.length; at += 2) {
    out.push(
      `${String(graph.keys[graph.edges[at] ?? 0])}-${String(graph.keys[graph.edges[at + 1] ?? 0])}`,
    )
  }
  return out
}

describe('layout.compute with keys and others ignored', () => {
  it('hands the layout a graph as large as the keys, in the order of the graph', async () => {
    const { items, links } = chain(1000)
    const graph = graphOf(items, links)
    await graph.settled()
    const seen: LayoutGraph[] = []
    const keys: Key[] = ['n12', 'n10', 'n11', 'n500', 'missing']
    const result = await graph.layout.compute(capture(seen), { keys, others: 'ignored' })
    const given = seen[0] as LayoutGraph
    expect(given.capacity).toBe(4)
    expect(given.keys).toEqual(['n10', 'n11', 'n12', 'n500'])
    expect([...given.alive]).toEqual([1, 1, 1, 1])
    expect(pairs(given)).toEqual(['n10-n11', 'n11-n12'])
    expect(given.datum(3)).toEqual({ id: 'n500' })
    expect(given.edgeDatum?.(1)).toEqual({ id: 'l11', from: 'n11', to: 'n12' })
    expect([...result]).toEqual([
      ['n10', { x: 0, y: -0 }],
      ['n11', { x: 10, y: -1 }],
      ['n12', { x: 20, y: -2 }],
      ['n500', { x: 30, y: -3 }],
    ])
    graph.destroy()
  })

  it('keeps nodes placed by their data still, as before', async () => {
    const items: Item[] = [{ id: 'a' }, { id: 'b', x: 5, y: 6 }, { id: 'c' }]
    const graph = graphOf(items, [])
    await graph.settled()
    const seen: LayoutGraph[] = []
    const result = await graph.layout.compute(capture(seen), {
      keys: ['a', 'b', 'c'],
      others: 'ignored',
    })
    expect([...(seen[0]?.movable ?? [])]).toEqual([1, 0, 1])
    expect([...result.keys()]).toEqual(['a', 'c'])
    graph.destroy()
  })

  it('carries the unfolded groups that hold the keys, renumbered', async () => {
    const items: Item[] = [
      { id: 'top' },
      { id: 'inner', parent: 'top' },
      { id: 'a', parent: 'inner' },
      { id: 'b', parent: 'inner' },
      { id: 'other' },
      { id: 'c', parent: 'other' },
      { id: 'd', parent: 'other' },
    ]
    const links: Link[] = [
      { id: 'ab', from: 'a', to: 'b' },
      { id: 'bc', from: 'b', to: 'c' },
    ]
    const graph = graphOf(items, links)
    await graph.settled()
    const seen: LayoutGraph[] = []
    await graph.layout.compute(capture(seen), { keys: ['b', 'a'], others: 'ignored' })
    const given = seen[0] as LayoutGraph
    expect(given.keys).toEqual(['top', 'inner', 'a', 'b'])
    expect([...given.alive]).toEqual([0, 0, 1, 1])
    expect(pairs(given)).toEqual(['a-b'])
    const groups = given.groups
    expect([...(groups?.order ?? [])].map((index) => given.keys[index])).toEqual(['top', 'inner'])
    expect([...(groups?.parent ?? [])]).toEqual([-1, 0, 1, 1])
    graph.destroy()
  })

  it('hands the whole graph to the layout with others as anchors, or without keys', async () => {
    const { items, links } = chain(50)
    const graph = graphOf(items, links)
    await graph.settled()
    const seen: LayoutGraph[] = []
    await graph.layout.compute(capture(seen), { keys: ['n1', 'n2'] })
    await graph.layout.compute(capture(seen))
    const count = (flags: Uint8Array) => flags.reduce((sum, flag) => sum + flag, 0)
    expect(seen.map((given) => count(given.alive))).toEqual([50, 50])
    expect(seen.map((given) => count(given.movable))).toEqual([2, 50])
    graph.destroy()
  })
})
