import { afterEach, describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { createGraph } from '../headless'
import type { GraphCore } from '../host/graph-instance'
import { edges, groups, nodes } from '../marks'
import { subgraphOf } from './index'

interface Item {
  readonly id: string
  readonly site?: string
  readonly time?: number
  readonly x: number
  readonly y: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

const opened: GraphCore[] = []

afterEach(() => {
  for (const graph of opened.splice(0)) graph.destroy()
})

function open(items: readonly Item[], links: readonly Link[]) {
  const graph = createGraph({
    definition: defineGraph({
      marks: [
        edges(links, { source: 'from', target: 'to' }),
        groups(items, { name: 'sites', by: 'site', min: 2, layer: 'grp' }),
        nodes(items, { x: 'x', y: 'y', layer: 'mem' }),
      ],
      states: { gone: { hide: true } },
      layout: null,
    }),
  })
  opened.push(graph as unknown as GraphCore)
  graph.count()
  return graph
}

const items: Item[] = [
  { id: 'm', x: 0, y: 0 },
  { id: 'g1', site: 'G', x: 10, y: 0 },
  { id: 'g2', site: 'G', x: 20, y: 0 },
]

const links: Link[] = [{ id: 'm-g1', from: 'm', to: 'g1' }]

describe('subgraphOf and the visibility of an outside stand', () => {
  it('keeps a folded group standing outside while its layer shows', () => {
    const graph = open(items, links)
    const g = graph.groups.keyOf('sites', 'G')
    expect(graph.groups.isFolded(g)).toBe(true)
    const sub = subgraphOf(graph, ['m'])
    expect(sub.nodes.map((node) => [node.key, node.outside, node.count, node.links])).toEqual([
      ['m', false, 1, 0],
      [g, true, 2, 1],
    ])
    expect(sub.edges.map((edge) => [edge.source, edge.target, edge.count])).toEqual([['m', g, 1]])
  })

  it('leaves out an outside folded group whose layer is hidden', () => {
    const graph = open(items, links)
    const g = graph.groups.keyOf('sites', 'G')
    graph.layers.hide(['grp'])
    expect(graph.count().shown.nodes).toBe(1)
    const sub = subgraphOf(graph, ['m'])
    expect(sub.nodes.map((node) => node.key)).toEqual(['m'])
    expect(sub.edges).toEqual([])
    expect(sub.more).toBe(0)
    const all = subgraphOf(graph, ['m'], { filtered: false })
    expect(all.nodes.map((node) => node.key)).toEqual(['m', g])
    expect(all.edges.map((edge) => edge.target)).toEqual([g])
  })

  it('leaves out an outside folded group hidden by a state with hide', () => {
    const graph = open(items, links)
    const g = graph.groups.keyOf('sites', 'G')
    graph.states.set('gone', { nodes: [g] })
    expect(graph.count().shown.nodes).toBe(1)
    const sub = subgraphOf(graph, ['m'])
    expect(sub.nodes.map((node) => node.key)).toEqual(['m'])
    expect(sub.edges).toEqual([])
  })

  it('leaves out a key from outsideOf outside the time window', () => {
    const graph = createGraph({
      definition: defineGraph({
        marks: [
          edges([...links, { id: 'm-h', from: 'm', to: 'h' }], { source: 'from', target: 'to' }),
          groups(items, { name: 'sites', by: 'site', min: 2, layer: 'grp' }),
          nodes(items, { x: 'x', y: 'y' }),
          nodes([{ id: 'h', x: 30, y: 0, time: 0 }], { x: 'x', y: 'y', time: 'time' }),
        ],
        layout: null,
      }),
    })
    opened.push(graph as unknown as GraphCore)
    graph.count()
    graph.time.set({ start: 1000, end: 2000 })
    expect(graph.count().shown.nodes).toBe(2)
    const sub = subgraphOf(graph, ['m'], { outsideOf: () => 'h' })
    expect(sub.nodes.map((node) => node.key)).toEqual(['m'])
    expect(sub.edges).toEqual([])
    const all = subgraphOf(graph, ['m'], { outsideOf: () => 'h', filtered: false })
    expect(all.nodes.map((node) => node.key)).toEqual(['m', 'h'])
  })

  it('leaves out a key from outsideOf that the graph keeps from drawing', () => {
    const graph = createGraph({
      definition: defineGraph({
        marks: [
          edges([...links, { id: 'm-h', from: 'm', to: 'h' }], { source: 'from', target: 'to' }),
          groups(items, { name: 'sites', by: 'site', min: 2, layer: 'grp' }),
          nodes(items, { x: 'x', y: 'y' }),
          nodes([{ id: 'h', x: 30, y: 0 }], { x: 'x', y: 'y', layer: 'far' }),
        ],
        layout: null,
      }),
    })
    opened.push(graph as unknown as GraphCore)
    graph.count()
    graph.layers.hide(['far'])
    expect(graph.count().shown.nodes).toBe(2)
    const sub = subgraphOf(graph, ['m'], { outsideOf: () => 'h' })
    expect(sub.nodes.map((node) => node.key)).toEqual(['m'])
    expect(sub.edges).toEqual([])
  })

  it('leaves out a node hidden by a state declared after a partial state', () => {
    const items = [
      { id: 'm', x: 0, y: 0 },
      { id: 'n', x: 10, y: 0 },
    ]
    const links = [{ id: 'm-n', from: 'm', to: 'n' }]
    const graph = createGraph({
      definition: defineGraph({
        marks: [edges(links, { source: 'from', target: 'to' }), nodes(items, { x: 'x', y: 'y' })],
        states: { down: { edges: { partial: { opacity: 0.5 } } }, gone: { hide: true } },
        layout: null,
      }),
    })
    graph.states.set('gone', { nodes: ['n'] })
    expect(graph.count().shown.nodes).toBe(1)
    expect(subgraphOf(graph, ['m']).nodes.map((node) => node.key)).toEqual(['m'])
    graph.states.set('gone', { nodes: [] })
    expect(subgraphOf(graph, ['m']).nodes.map((node) => node.key)).toEqual(['m', 'n'])
    graph.destroy()
  })
})
