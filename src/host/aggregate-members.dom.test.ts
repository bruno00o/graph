import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGraphAgent } from '../agent'
import type { AgentEdge } from '../agent/types'
import { defineGraph } from '../define-graph'
import { historyFrom } from '../history'
import { createLegend } from '../legend'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type {
  AggregateEdge,
  AggregateMembers,
  EdgeMergeOptions,
  StateStyles,
  TimeValue,
  TimeWindow,
} from '../types'
import { internalsOf } from './internals'
import { createGraphHost, type GraphInstance } from './mount-graph'

type Item = { id: string; x: number; y: number; group?: string }
type Link = {
  id: string
  from: string
  to: string
  time: TimeValue | TimeValue[] | undefined
  kind?: string
}

const items: Item[] = [
  { id: 'a', x: 0, y: 0 },
  { id: 'b', x: 100, y: 0 },
]

const links: Link[] = [
  { id: 'e1', from: 'a', to: 'b', time: { start: 0, end: 10 }, kind: 'k1' },
  { id: 'e2', from: 'b', to: 'a', time: { start: 20, end: 30 }, kind: 'k2' },
  { id: 'e3', from: 'a', to: 'b', time: { start: 40, end: 50 }, kind: 'k3' },
]

let dom: FakeDom

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  vi.restoreAllMocks()
  dom.restore()
})

interface Setup {
  readonly members?: AggregateMembers
  readonly merge?: boolean | EdgeMergeOptions<Link>
  readonly time?: TimeWindow | null
  readonly data?: readonly Link[]
  readonly states?: StateStyles<string>
  readonly fade?: number
  readonly label?: boolean
}

function mount(setup: Setup = {}): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const definition = defineGraph({
    marks: [
      nodes(items, { x: 'x', y: 'y' }),
      edges(setup.data ?? links, {
        source: 'from',
        target: 'to',
        time: 'time',
        color: 'kind',
        merge: setup.merge ?? { min: 2, directed: false },
        aggregateMembers: setup.members ?? 'window',
        ...(setup.label === false
          ? {}
          : { aggregate: { label: (a: AggregateEdge<Link>) => `${a.count} links` } }),
      }),
    ],
    ...(setup.states ? { states: setup.states } : {}),
    ...(setup.fade ? { time: { fade: setup.fade } } : {}),
  })
  const graph = createGraphHost(
    container,
    {
      definition,
      ariaLabel: 'graph',
      ...(setup.time === undefined ? {} : { initialTime: setup.time }),
    },
    () => fakeRenderer(),
  ) as unknown as GraphInstance
  dom.flushFrames()
  return graph
}

function aggregateOf(graph: GraphInstance, key = 'e1'): AggregateEdge | null {
  graph.count()
  const internals = internalsOf(graph, 'test')
  const index = internals.indexOf('edges', key)
  return index < 0 ? null : (internals.datum('edges', index) as AggregateEdge | null)
}

describe('aggregateMembers', () => {
  it('holds only the merged edges of the time window', () => {
    const graph = mount({ time: { start: 0, end: 5 } })
    const aggregate = aggregateOf(graph)
    expect(aggregate?.count).toBe(1)
    expect(aggregate?.keys).toEqual(['e1'])
    expect(aggregate?.forward.keys).toEqual(['e1'])
    expect(aggregate?.backward.count).toBe(0)
    expect(graph.shown().edges).toEqual(['e1'])
    expect(graph.isShown({ kind: 'edge', key: 'e3' })).toBe(false)
    graph.time.set({ start: 5, end: 25 })
    expect(aggregateOf(graph)?.keys).toEqual(['e1', 'e2'])
    expect(aggregateOf(graph)?.backward.keys).toEqual(['e2'])
    expect(graph.shown().edges).toEqual(['e1', 'e2'])
    graph.time.set(null)
    expect(aggregateOf(graph)?.keys).toEqual(['e1', 'e2', 'e3'])
    graph.destroy()
  })

  it('keeps every merged edge by default', () => {
    const graph = mount({ members: 'all', time: { start: 0, end: 5 } })
    expect(aggregateOf(graph)?.keys).toEqual(['e1', 'e2', 'e3'])
    expect(graph.shown().edges).toEqual(['e1', 'e2', 'e3'])
    graph.destroy()
  })

  it('hides an aggregated edge with no edge in the window', () => {
    const graph = mount({ time: { start: 12, end: 15 } })
    expect(graph.count().shown.edges).toBe(0)
    expect(graph.shown().edges).toEqual([])
    expect(aggregateOf(graph)?.count).toBe(0)
    graph.time.set({ start: 25, end: 26 })
    expect(graph.count().shown.edges).toBe(1)
    expect(graph.shown().edges).toEqual(['e2'])
    graph.destroy()
  })

  it('keeps the id of the aggregated edge', () => {
    const graph = mount({ time: { start: 0, end: 5 } })
    const id = aggregateOf(graph)?.id
    graph.time.set({ start: 45, end: 46 })
    expect(aggregateOf(graph)?.keys).toEqual(['e3'])
    expect(aggregateOf(graph)?.id).toBe(id)
    graph.destroy()
  })

  it('counts every merged edge for min', () => {
    const graph = mount({ merge: { min: 3, directed: false }, time: { start: 0, end: 5 } })
    expect(aggregateOf(graph)?.keys).toEqual(['e1'])
    graph.destroy()
  })

  it('selects the merged edges of the window on a click', () => {
    const graph = mount({ time: { start: 0, end: 25 } })
    const target = graph.pick(graph.view.toScreen({ x: 50, y: 0 }))
    expect(target?.kind).toBe('edge')
    if (target?.kind === 'edge') expect(target.aggregate?.keys).toEqual(['e1', 'e2'])
    graph.destroy()
  })

  it('lights an aggregated edge from the states of its edges in the window', () => {
    const graph = mount({
      time: { start: 0, end: 5 },
      states: { gone: { hide: true } },
    })
    graph.states.set('gone', { edges: ['e3'] })
    dom.flushFrames()
    expect(graph.shown().edges).toEqual(['e1'])
    graph.states.set('gone', { edges: ['e1'] })
    dom.flushFrames()
    expect(graph.shown().edges).toEqual([])
    graph.time.set({ start: 0, end: 45 })
    dom.flushFrames()
    expect(graph.shown().edges).toEqual(['e1', 'e2', 'e3'])
    graph.destroy()
  })

  it('counts the members of the window in the legend', () => {
    const graph = mount({ time: { start: 0, end: 5 } })
    const legend = createLegend(graph)
    expect(legend.keys('c:string:k1').edges).toEqual(['e1'])
    legend.destroy()
    graph.destroy()
  })

  it('labels a single edge in the window and styles by the first one shown', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      {
        definition: defineGraph({
          marks: [
            nodes(items, { x: 'x', y: 'y' }),
            edges(links, {
              source: 'from',
              target: 'to',
              time: 'time',
              label: 'id',
              arrow: 'target',
              merge: { directed: false },
              aggregateMembers: 'window',
            }),
          ],
        }),
        ariaLabel: 'graph',
        initialTime: { start: 0, end: 25 },
      },
      () => fakeRenderer(),
    ) as unknown as GraphInstance
    dom.flushFrames()
    const internals = internalsOf(graph, 'test')
    const carrier = internals.indexOf('edges', 'e1')
    expect(internals.scene.edges.label[carrier]).toBe(null)
    graph.time.set({ start: 21, end: 22 })
    dom.flushFrames()
    expect(internals.scene.edges.label[carrier]).toBe('e2')
    graph.destroy()
  })

  it('draws halves only while both directions hold an edge of the window', () => {
    const graph = mount({
      merge: { directed: false, halves: true },
      time: { start: 0, end: 25 },
    })
    const internals = internalsOf(graph, 'test')
    const carrier = internals.indexOf('edges', 'e1')
    expect(internals.edgeMembers(carrier, 'source')).toEqual(['e2'])
    expect(internals.edgeMembers(carrier, 'target')).toEqual(['e1'])
    graph.time.set({ start: 40, end: 45 })
    dom.flushFrames()
    expect(internals.edgeMembers(carrier, 'target')).toEqual(['e3'])
    expect(internals.edgeMembers(carrier, 'source')).toEqual(['e3'])
    graph.destroy()
  })

  it('follows a point window and a fade', () => {
    const graph = mount({ time: { start: 45, end: 45 }, fade: 2 })
    expect(aggregateOf(graph)?.keys).toEqual(['e3'])
    graph.time.set({ start: 9, end: 21 })
    expect(aggregateOf(graph)?.keys).toEqual(['e1', 'e2'])
    graph.destroy()
  })

  it('follows several periods of one edge', () => {
    const graph = mount({
      data: [
        {
          id: 'p1',
          from: 'a',
          to: 'b',
          time: [
            { start: 0, end: 5 },
            { start: 20, end: 25 },
          ],
        },
        { id: 'p2', from: 'a', to: 'b', time: { start: 10, end: 15 } },
      ],
      time: { start: 6, end: 9 },
    })
    expect(graph.count().shown.edges).toBe(0)
    graph.time.set({ start: 21, end: 22 })
    expect(aggregateOf(graph, 'p1')?.keys).toEqual(['p1'])
    graph.time.set({ start: 12, end: 22 })
    expect(aggregateOf(graph, 'p1')?.keys).toEqual(['p1', 'p2'])
    graph.destroy()
  })

  it('holds edges toward a folded group by their own time', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      {
        definition: defineGraph({
          marks: [
            nodes<Item>(
              [
                { id: 'a', x: 0, y: 0 },
                { id: 'g', x: 100, y: 0 },
                { id: 'b', x: 100, y: 10, group: 'g' },
                { id: 'c', x: 100, y: -10, group: 'g' },
              ],
              { x: 'x', y: 'y', parent: (item) => item.group ?? null },
            ),
            edges(
              [
                { id: 'f1', from: 'a', to: 'b', time: { start: 0, end: 10 } },
                { id: 'f2', from: 'a', to: 'c', time: { start: 20, end: 30 } },
              ],
              { source: 'from', target: 'to', time: 'time', aggregateMembers: 'window' },
            ),
          ],
        }),
        ariaLabel: 'graph',
        initialFolded: ['g'],
        initialTime: { start: 21, end: 22 },
      },
      () => fakeRenderer(),
    ) as unknown as GraphInstance
    dom.flushFrames()
    expect(aggregateOf(graph, 'f1')?.keys).toEqual(['f2'])
    expect(graph.shown().edges).toEqual(['f2'])
    graph.destroy()
  })

  it('reads the presence of a history', () => {
    const journal = historyFrom([
      { key: 'h1', time: 10, values: {}, present: false },
      { key: 'h2', time: 10, values: {}, present: true },
    ])
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      {
        definition: defineGraph({
          marks: [
            nodes(items, { x: 'x', y: 'y' }),
            edges(
              [
                { id: 'h1', from: 'a', to: 'b' },
                { id: 'h2', from: 'a', to: 'b' },
              ],
              {
                source: 'from',
                target: 'to',
                merge: true,
                history: journal,
                aggregateMembers: 'window',
              },
            ),
          ],
        }),
        ariaLabel: 'graph',
        initialTime: { start: 0, end: 5 },
      },
      () => fakeRenderer(),
    ) as unknown as GraphInstance
    dom.flushFrames()
    expect(aggregateOf(graph, 'h1')?.keys).toEqual(['h1'])
    graph.time.set({ start: 15, end: 20 })
    expect(aggregateOf(graph, 'h1')?.keys).toEqual(['h2'])
    graph.destroy()
  })

  it('lists the edges of the window in the agent bridge', () => {
    const graph = mount({ time: { start: 5, end: 45 } })
    const agent = createGraphAgent(graph)
    const shot = agent.snapshot()
    const edge = shot.elements.find((each) => 'kind' in each && each.kind === 'edge') as AgentEdge
    expect(edge.merged).toBe(3)
    graph.time.set({ start: 21, end: 22 })
    dom.flushFrames()
    const next = agent.snapshot().elements.find((each) => 'kind' in each && each.kind === 'edge') as
      | AgentEdge
      | undefined
    expect(next?.key).toBe('e2')
    expect(next?.merged).toBeUndefined()
    agent.destroy()
    graph.destroy()
  })

  it('types the option', () => {
    expect(edges(links, { source: 'from', target: 'to', aggregateMembers: 'all' })).toBeTruthy()
    // @ts-expect-error
    edges(links, { source: 'from', target: 'to', aggregateMembers: 'shown' })
    // @ts-expect-error
    edges(links, { source: 'from', target: 'to', aggregate: { aggregateMembers: 'window' } })
  })
})
