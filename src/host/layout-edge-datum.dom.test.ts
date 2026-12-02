import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { AggregateEdge, Layout, LayoutGraph, LayoutListener } from '../types'
import { createGraphHost, type GraphInstance } from './mount-graph'

interface Item {
  readonly id: string
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly kind: string
}

const items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
const links: Link[] = [
  { id: 'ab1', from: 'a', to: 'b', kind: 'x' },
  { id: 'ab2', from: 'a', to: 'b', kind: 'x' },
  { id: 'bc', from: 'b', to: 'c', kind: 'y' },
]

function fakeLayout() {
  const runs: LayoutGraph[] = []
  const layout: Layout = {
    name: 'fake',
    options: {},
    start(graph, _listener: LayoutListener) {
      runs.push(graph)
      return { pin: () => {}, stop: () => {} }
    },
  }
  return { layout, runs }
}

let dom: FakeDom

function mount(layout: Layout): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [
          edges<Link>(links, {
            source: 'from',
            target: 'to',
            merge: { by: 'kind' },
          }),
          nodes<Item>(items, {}),
        ],
        layout,
      }),
      ariaLabel: 'graph',
    },
    fakeRenderer,
  )
  dom.flushFrames()
  return graph
}

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  dom.restore()
})

describe('edge items in the layout graph', () => {
  it('gives a merged edge its AggregateEdge and a plain edge its own item', () => {
    const { layout, runs } = fakeLayout()
    const graph = mount(layout)
    const layoutGraph = runs[0]
    if (!layoutGraph) throw new Error('no layout run')
    const seen: unknown[] = []
    for (let edge = 0; edge < layoutGraph.edges.length / 2; edge++) {
      seen.push(layoutGraph.edgeDatum?.(edge))
    }
    const merged = seen.find(
      (datum): datum is AggregateEdge<Link> =>
        typeof datum === 'object' &&
        datum !== null &&
        'count' in datum &&
        (datum as AggregateEdge<Link>).count === 2,
    )
    expect(merged).toBeDefined()
    expect(merged?.source).toBe('a')
    expect(merged?.target).toBe('b')
    expect(merged?.keys).toEqual(['ab1', 'ab2'])
    const plain = seen.find(
      (datum) => typeof datum === 'object' && datum !== null && 'kind' in datum,
    )
    expect(plain).toEqual({ id: 'bc', from: 'b', to: 'c', kind: 'y' })
    graph.destroy()
  })
})
