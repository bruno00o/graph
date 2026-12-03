import { afterEach, describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { createGraph } from '../headless'
import type { GraphCore } from '../host/graph-instance'
import { edges, groups, nodes } from '../marks'
import type { Key } from '../types'
import { readSubgraph } from './index'

interface Spot {
  readonly id: string
  readonly site?: string
  readonly parent?: string
  readonly x: number
  readonly y: number
  readonly kind?: string
  readonly time?: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly time?: number
}

const spots: Spot[] = [
  { id: 'a0', site: 'A', x: 0, y: 0 },
  { id: 'a1', site: 'A', x: 0, y: 0 },
  { id: 'a2', site: 'A', x: 0, y: 0, time: 50 },
  { id: 'b0', site: 'B', x: 100, y: 0 },
  { id: 'b1', site: 'B', x: 100, y: 0 },
  { id: 'c', x: 0, y: 100, kind: 'far' },
  { id: 'd', x: 0, y: -100 },
]

const links: Link[] = [
  { id: 'a0-a1', from: 'a0', to: 'a1' },
  { id: 'a1-a2', from: 'a1', to: 'a2' },
  { id: 'a0-b0', from: 'a0', to: 'b0' },
  { id: 'b1-a1', from: 'b1', to: 'a1' },
  { id: 'a2-c', from: 'a2', to: 'c', time: 50 },
  { id: 'a0-c', from: 'a0', to: 'c' },
  { id: 'a1-c', from: 'a1', to: 'c' },
  { id: 'a0-d', from: 'a0', to: 'd' },
  { id: 'b0-c', from: 'b0', to: 'c' },
]

const opened: GraphCore[] = []

afterEach(() => {
  for (const graph of opened.splice(0)) graph.destroy()
})

function open(data: readonly Spot[] = spots, list: readonly Link[] = links) {
  const graph = createGraph({
    definition: defineGraph({
      marks: [
        edges(list, { name: 'links', source: 'from', target: 'to', time: 'time' }),
        groups(data, { name: 'sites', by: 'site', min: 2 }),
        nodes(
          data.filter((spot) => spot.kind !== 'far'),
          { name: 'spots', x: 'x', y: 'y', time: 'time', layer: 'near' },
        ),
        nodes(
          data.filter((spot) => spot.kind === 'far'),
          { name: 'far', x: 'x', y: 'y', layer: 'far' },
        ),
      ],
      states: { gone: { hide: true } },
      layout: null,
    }),
  })
  opened.push(graph as unknown as GraphCore)
  return graph
}

const keysOf = (list: readonly { readonly key: Key }[]) => list.map((item) => item.key)

describe('readSubgraph', () => {
  it('reads the members of a folded group, their edges, and the groups and nodes around them', () => {
    const graph = open()
    const a = graph.groups.keyOf('sites', 'A')
    const b = graph.groups.keyOf('sites', 'B')
    expect(graph.count().nodes).toBe(9)
    expect(graph.groups.isFolded(a)).toBe(true)
    const sub = readSubgraph(graph, [a])
    expect(keysOf(sub.nodes)).toEqual(['a0', 'a1', 'a2', 'c', b, 'd'])
    expect(sub.nodes.map((node) => [node.outside, node.count, node.links])).toEqual([
      [false, 1, 0],
      [false, 1, 0],
      [false, 1, 0],
      [true, 1, 3],
      [true, 2, 2],
      [true, 1, 1],
    ])
    expect(sub.nodes[0]?.datum).toBe(spots[0])
    expect(sub.nodes[4]?.datum).toMatchObject({ key: b, count: 2 })
    expect(sub.more).toBe(0)
    const inner = sub.edges.filter((edge) => edge.count === 1 && edge.keys[0] === edge.key)
    expect(keysOf(inner)).toEqual(['a0-a1', 'a1-a2'])
    const outer = sub.edges.filter((edge) => !inner.includes(edge))
    expect(outer.map((edge) => [edge.source, edge.target, edge.keys])).toEqual([
      ['a0', b, ['a0-b0']],
      ['a0', 'c', ['a0-c']],
      ['a0', 'd', ['a0-d']],
      ['a1', b, ['b1-a1']],
      ['a1', 'c', ['a1-c']],
      ['a2', 'c', ['a2-c']],
    ])
    for (const edge of outer) {
      expect(String(edge.key).startsWith('\uE002')).toBe(true)
      expect(links.some((link) => link.id === edge.key)).toBe(false)
    }
  })

  it('keeps each outside node of the data, or none', () => {
    const graph = open()
    const a = graph.groups.keyOf('sites', 'A')
    const nodesOnly = readSubgraph(graph, [a], { outside: 'nodes' })
    expect(keysOf(nodesOnly.nodes)).toEqual(['a0', 'a1', 'a2', 'c', 'b0', 'd', 'b1'])
    const none = readSubgraph(graph, [a], { outside: 'none' })
    expect(keysOf(none.nodes)).toEqual(['a0', 'a1', 'a2'])
    expect(keysOf(none.edges)).toEqual(['a0-a1', 'a1-a2'])
  })

  it('reads data keys and unfolded groups the same way, and ignores unknown keys', () => {
    const graph = open()
    const a = graph.groups.keyOf('sites', 'A')
    graph.groups.unfold([a])
    expect(keysOf(readSubgraph(graph, [a, 'nope']).nodes)).toEqual(
      keysOf(readSubgraph(graph, ['a0', 'a1', 'a2', 'a1']).nodes),
    )
    expect(readSubgraph(graph, ['nope'])).toEqual({ nodes: [], edges: [], more: 0 })
  })

  it('keeps the outside nodes with the most links first, up to the limit', () => {
    const graph = open()
    const a = graph.groups.keyOf('sites', 'A')
    const b = graph.groups.keyOf('sites', 'B')
    const sub = readSubgraph(graph, [a], { limit: 2 })
    expect(keysOf(sub.nodes)).toEqual(['a0', 'a1', 'a2', 'c', b])
    expect(sub.more).toBe(1)
    expect(sub.edges.some((edge) => edge.target === 'd')).toBe(false)
    expect(readSubgraph(graph, [a], { limit: 0 }).more).toBe(3)
    expect(readSubgraph(graph, [a], { limit: Number.POSITIVE_INFINITY }).more).toBe(0)
    expect(() => readSubgraph(graph, [a], { limit: -1 })).toThrow(RangeError)
    expect(() => readSubgraph(graph, [a], { limit: Number.NaN })).toThrow(RangeError)
    expect(() => readSubgraph(graph, [a], { outside: 'all' as never })).toThrow(TypeError)
  })

  it('maps outside nodes through outsideOf, and counts what a key stands for', () => {
    const graph = open()
    const a = graph.groups.keyOf('sites', 'A')
    const zone = (key: Key) => (key === 'c' || key === 'd' ? 'zone' : undefined)
    const sub = readSubgraph(graph, [a], { outsideOf: zone })
    const b = graph.groups.keyOf('sites', 'B')
    expect(sub.nodes.filter((node) => node.outside).map((node) => [node.key, node.count])).toEqual([
      ['zone', 2],
      [b, 2],
    ])
    expect(sub.nodes.find((node) => node.key === 'zone')?.datum).toBeUndefined()
    expect(sub.edges.filter((edge) => edge.target === 'zone').map((edge) => edge.count)).toEqual([
      2, 1, 1,
    ])
  })

  it('leaves out what the time window, hidden layers and hiding states keep from drawing', () => {
    const graph = open()
    const a = graph.groups.keyOf('sites', 'A')
    graph.time.set({ start: 0, end: 10 })
    let sub = readSubgraph(graph, [a])
    expect(keysOf(sub.nodes)).toEqual(['a0', 'a1', graph.groups.keyOf('sites', 'B'), 'c', 'd'])
    expect(sub.edges.some((edge) => edge.keys.includes('a2-c'))).toBe(false)
    expect(keysOf(readSubgraph(graph, [a], { visible: false }).nodes)).toContain('a2')
    graph.time.set(null)
    graph.layers.hide(['far'])
    sub = readSubgraph(graph, [a])
    expect(keysOf(sub.nodes)).not.toContain('c')
    graph.layers.show()
    graph.states.set('gone', { nodes: ['a1'], edges: ['a0-d'] })
    sub = readSubgraph(graph, [a])
    expect(keysOf(sub.nodes)).toEqual(['a0', 'a2', 'c', graph.groups.keyOf('sites', 'B')])
    expect(keysOf(sub.edges)).not.toContain('a0-a1')
    expect(readSubgraph(graph, [a], { visible: false }).nodes).toHaveLength(6)
  })

  it('goes down nested groups of the data and stands outside nodes for their outermost fold', () => {
    const nested: Spot[] = [
      { id: 'top', x: 0, y: 0 },
      { id: 'mid', parent: 'top', x: 0, y: 0 },
      { id: 'm0', parent: 'mid', x: 0, y: 0 },
      { id: 'm1', parent: 'mid', x: 0, y: 0 },
      { id: 't0', parent: 'top', x: 0, y: 0 },
      { id: 'out', parent: 'box', x: 10, y: 0 },
      { id: 'box', parent: 'shelf', x: 10, y: 0 },
      { id: 'shelf', x: 10, y: 0 },
    ]
    const list: Link[] = [
      { id: 'm0-m1', from: 'm0', to: 'm1' },
      { id: 'm1-t0', from: 'm1', to: 't0' },
      { id: 't0-out', from: 't0', to: 'out' },
    ]
    const graph = createGraph({
      definition: defineGraph({
        marks: [
          edges(list, { source: 'from', target: 'to' }),
          nodes(nested, { x: 'x', y: 'y', parent: 'parent' }),
        ],
        layout: null,
      }),
      initialFolded: ['top', 'mid', 'box', 'shelf'],
    })
    opened.push(graph as unknown as GraphCore)
    const sub = readSubgraph(graph, ['top'])
    expect(keysOf(sub.nodes)).toEqual(['m0', 'm1', 't0', 'shelf'])
    expect(sub.nodes[3]?.count).toBe(1)
    expect(sub.edges).toHaveLength(3)
    graph.groups.unfold(['shelf'])
    expect(keysOf(readSubgraph(graph, ['top']).nodes)).toEqual(['m0', 'm1', 't0', 'box'])
  })

  it('returns nothing for a destroyed graph', () => {
    const graph = open()
    const a = graph.groups.keyOf('sites', 'A')
    graph.destroy()
    expect(readSubgraph(graph, [a])).toEqual({ nodes: [], edges: [], more: 0 })
  })
})
