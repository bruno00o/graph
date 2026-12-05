import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { createGraphHost } from '../host/mount-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { type ClusterEdge, type ClusterNode, zoomClusters } from './index'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

const items: Item[] = [
  { id: 'a1', x: 0, y: 0 },
  { id: 'a2', x: 10, y: 0 },
  { id: 'a3', x: 0, y: 10 },
  { id: 'b1', x: 1000, y: 0 },
  { id: 'b2', x: 1010, y: 0 },
  { id: 'c', x: 500, y: 800 },
]

const links: Link[] = [
  { id: 'a1a2', from: 'a1', to: 'a2' },
  { id: 'a1b1', from: 'a1', to: 'b1' },
  { id: 'a3b2', from: 'a3', to: 'b2' },
  { id: 'b1c', from: 'b1', to: 'c' },
]

let dom: FakeDom

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  dom.restore()
})

describe('zoomClusters with a graph', () => {
  it('shows the groups from afar and the nodes up close', () => {
    const clusters = zoomClusters(items, links, {
      source: 'from',
      target: 'to',
      radius: 60,
      coarsestZoom: 1 / 64,
      finestZoom: 32,
      crossFade: false,
    })
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      {
        ariaLabel: 'graph',
        definition: defineGraph({
          marks: [
            edges<ClusterEdge>(clusters.edges, {
              name: 'merged',
              key: 'key',
              source: 'source',
              target: 'target',
              minZoom: (edge) => edge.minZoom,
              maxZoom: (edge) => edge.maxZoom,
            }),
            edges<Link>(links, { source: 'from', target: 'to' }),
            nodes<ClusterNode>(clusters.nodes, {
              name: 'groups',
              key: 'key',
              x: 'x',
              y: 'y',
              minZoom: (group) => group.minZoom,
              maxZoom: (group) => group.maxZoom,
            }),
            nodes<Item>(items, { x: 'x', y: 'y', minZoom: (item) => clusters.minZoomOf(item.id) }),
          ],
        }),
      },
      fakeRenderer,
    )
    dom.flushFrames()
    const at = (zoom: number) => {
      graph.view.set({ x: 500, y: 400, zoom }, { duration: 0 })
      dom.flushFrames()
      return graph.shown()
    }
    const near = at(64)
    expect([...near.nodes].sort()).toEqual(['a1', 'a2', 'a3', 'b1', 'b2', 'c'])
    expect([...near.edges].sort()).toEqual(['a1a2', 'a1b1', 'a3b2', 'b1c'])

    const middle = at(0.7)
    const groupA = clusters.nodes.find((group) => group.members.includes('a1')) as ClusterNode
    const groupB = clusters.nodes.find((group) => group.members.includes('b1')) as ClusterNode
    expect(groupA.members).toEqual(['a1', 'a2', 'a3'])
    expect(groupB.members).toEqual(['b1', 'b2'])
    expect([...middle.nodes].sort()).toEqual([groupA.key, groupB.key, 'c'].sort())
    const merged = clusters.edges.filter((edge) => middle.edges.includes(edge.key))
    expect(middle.edges).toHaveLength(merged.length)
    expect(merged.map((edge) => [edge.count, [...edge.members].sort()])).toEqual(
      expect.arrayContaining([
        [2, ['a1b1', 'a3b2']],
        [1, ['b1c']],
      ]),
    )
    expect(merged).toHaveLength(2)
    graph.view.fit({ nodes: groupA.members, duration: 0 })
    dom.flushFrames()
    expect(graph.store.get().view.zoom).toBeGreaterThan(groupA.maxZoom)

    const far = at(1 / 128)
    expect(far.nodes).toHaveLength(1)
    expect(far.edges).toHaveLength(0)
    graph.destroy()
  })
})
