import { describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { createGraph } from '../headless'
import { edges, nodes } from '../marks'
import { communities, components, cores, nodeRank } from './index'

interface Item {
  readonly id: string
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

const items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]

const links: Link[] = [
  { id: 'ab', from: 'a', to: 'b' },
  { id: 'bc', from: 'b', to: 'c' },
  { id: 'ca', from: 'c', to: 'a' },
]

describe('the measures of a graph without a page', () => {
  it('runs on a createGraph graph, and empties after destroy', () => {
    const graph = createGraph({
      definition: defineGraph({
        marks: [edges<Link>(links, { source: 'from', target: 'to' }), nodes<Item>(items)],
      }),
    })
    const found = components(graph)
    expect(found.groups).toEqual([['a', 'b', 'c'], ['d']])
    expect(found.of('c')).toBe(0)
    expect(components(graph)).toBe(found)
    const k = cores(graph)
    expect([k.of('a'), k.max]).toEqual([2, 2])
    expect(cores(graph)).toBe(k)
    const rank = nodeRank(graph)
    expect(rank.top(1)).toEqual(['a'])
    expect(rank.converged).toBe(true)
    expect(nodeRank(graph)).toBe(rank)
    const dense = communities(graph)
    expect([dense.groups, dense.of('d')]).toEqual([[['a', 'b', 'c'], ['d']], 1])
    expect(communities(graph)).toBe(dense)
    graph.destroy()
    expect(components(graph).count).toBe(0)
    expect(communities(graph).count).toBe(0)
    expect(cores(graph).max).toBe(0)
    expect(nodeRank(graph).of('a')).toBe(0)
  })
})
