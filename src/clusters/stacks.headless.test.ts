import { afterEach, describe, expect, it } from 'vitest'
import { groupKey } from '../core/group-index'
import { raw } from '../core/raw'
import { defineGraph } from '../define-graph'
import { createGraph } from '../headless'
import type { GraphCore } from '../host/graph-instance'
import { edges, groups, nodes } from '../marks'
import type { Key, LiveSource } from '../types'
import {
  type ClusterNode,
  createZoomClusters,
  type FollowedZoomClusters,
  zoomClusters,
} from './index'

interface Spot {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly site?: string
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

function definitionOf(
  clusters: FollowedZoomClusters<Spot>,
  spots: readonly Spot[],
  links: readonly Link[] = [],
  shape: 'rectangle' | 'circle' = 'rectangle',
) {
  return defineGraph({
    marks: [
      edges(clusters.edges, {
        name: 'merged',
        source: 'source',
        target: 'target',
        minZoom: (edge) => edge.minZoom,
        maxZoom: (edge) => edge.maxZoom,
      }),
      edges(links, { name: 'links', source: 'from', target: 'to' }),
      nodes(clusters.nodes, {
        name: 'zones',
        x: 'x',
        y: 'y',
        size: raw(() => 10),
        minZoom: (group) => group.minZoom,
        maxZoom: (group) => group.maxZoom,
      }),
      groups(spots, {
        by: 'site',
        name: 'sites',
        min: 2,
        minZoom: clusters.minZoom,
        container: { shape },
      }),
      nodes(spots, {
        name: 'spots',
        x: 'x',
        y: 'y',
        size: raw(() => 6),
        minZoom: clusters.minZoom,
      }),
    ],
    layout: null,
  })
}

function open(definition: ReturnType<typeof definitionOf>): GraphCore {
  const graph = createGraph({ definition }) as unknown as GraphCore
  opened.push(graph)
  return graph
}

function current<T>(source: LiveSource<T>): Map<Key, T> {
  const found = new Map<Key, T>()
  source
    .subscribeChanges(
      (changes) => {
        for (const change of changes) found.set(change.key, change.value)
      },
      { includeInitialState: true },
    )
    .unsubscribe()
  return found
}

function stacked(): Spot[] {
  return [
    ...Array.from({ length: 3 }, (_, at) => ({ id: `a${at}`, x: 0, y: 0, site: 'A' })),
    { id: 'c0', x: 30, y: 0 },
    { id: 'c1', x: 400, y: 0 },
  ]
}

function zones(clusters: FollowedZoomClusters<Spot>): string[] {
  return [...current(clusters.nodes).values()]
    .map((group: ClusterNode) =>
      JSON.stringify([group.count, [...group.members].sort(), group.x, group.y, group.minZoom]),
    )
    .sort()
}

async function shownAt(graph: GraphCore, zoom: number): Promise<readonly Key[]> {
  for (let pass = 0; pass < 2; pass++) {
    graph.view.set({ x: 0, y: 0, zoom })
    await new Promise((resolve) => setTimeout(resolve, 40))
  }
  return graph.shown().nodes
}

describe('createZoomClusters over groups()', () => {
  it('weighs a folded group by its members and shows its members as one element', async () => {
    const clusters = createZoomClusters<Spot>({ radius: 40 })
    const graph = open(definitionOf(clusters, stacked()))
    const pileA = graph.groups.keyOf('sites', 'A')
    clusters.follow(graph, { nodes: ['spots', 'sites'] })
    await clusters.settled()
    const found = [...current(clusters.nodes).values()]
      .map((group) => JSON.stringify([group.count, [...group.members].sort(), group.x, group.y]))
      .sort()
    expect(found).toEqual([
      JSON.stringify([4, ['c0', pileA].sort(), 7.5, 0]),
      JSON.stringify([5, ['c0', 'c1', pileA].sort(), 86, 0]),
    ])
    const groupDatum = graph.datumOf({ kind: 'node', key: pileA })
    expect(clusters.minZoom(groupDatum as never)).toBe(clusters.minZoomOf(pileA))
    expect(clusters.minZoomOf('a1')).toBe(clusters.minZoomOf(pileA))
    expect(clusters.minZoom({ id: 'a1', x: 0, y: 0, site: 'A' })).toBe(clusters.minZoomOf(pileA))
    expect(clusters.minZoomOf(pileA)).toBe(clusters.minZoomOf('c0'))
  })

  it('keeps an unfolded group as one element at its place, its members hidden with it', async () => {
    const clusters = createZoomClusters<Spot>({ radius: 40 })
    const graph = open(definitionOf(clusters, stacked()))
    const pileA = graph.groups.keyOf('sites', 'A')
    clusters.follow(graph, { nodes: ['spots', 'sites'] })
    await clusters.settled()
    const folded = zones(clusters)
    const objects = [...current(clusters.nodes).values()]
    const zoom = clusters.minZoomOf(pileA) ?? 0
    graph.groups.unfold([pileA])
    await clusters.settled()
    expect(zones(clusters)).toEqual(folded)
    expect([...current(clusters.nodes).values()]).toEqual(objects)
    for (const key of ['a0', 'a1', 'a2']) expect(clusters.minZoomOf(key)).toBe(zoom)
    expect(await shownAt(graph, zoom / 1.5)).not.toContain('a0')
    const near = await shownAt(graph, zoom * 2)
    for (const key of ['a0', 'a1', 'a2', pileA]) expect(near).toContain(key)
  })

  it('keeps an unfolded round group as one element, its members not counted again', async () => {
    const clusters = createZoomClusters<Spot>({ radius: 40 })
    const spots = [
      ...Array.from({ length: 6 }, (_, at) => ({ id: `a${at}`, x: 0, y: 0, site: 'A' })),
      { id: 'far', x: 500, y: 0 },
    ]
    const graph = open(definitionOf(clusters, spots, [], 'circle'))
    const pileA = graph.groups.keyOf('sites', 'A')
    clusters.follow(graph, { nodes: ['spots', 'sites'] })
    await clusters.settled()
    const folded = zones(clusters)
    expect(folded).toEqual([JSON.stringify([7, ['far', pileA].sort(), 500 / 7, 0, null])])
    graph.groups.unfold([pileA])
    await clusters.settled()
    expect(zones(clusters)).toEqual(folded)
    for (const key of ['a0', 'a5']) expect(clusters.minZoomOf(key)).toBe(clusters.minZoomOf(pileA))
  })

  it('moves a member that leaves its group to a point of its own', async () => {
    const clusters = createZoomClusters<Spot>({ radius: 40 })
    const spots = stacked()
    const graph = open(definitionOf(clusters, spots))
    const pileA = graph.groups.keyOf('sites', 'A')
    clusters.follow(graph, { nodes: ['spots', 'sites'] })
    await clusters.settled()
    graph.groups.unfold([pileA])
    await clusters.settled()
    const moved = spots.map((spot) => (spot.id === 'a2' ? { id: 'a2', x: 400, y: 40 } : spot))
    graph.update({ definition: definitionOf(clusters, moved) })
    await clusters.settled()
    const found = [...current(clusters.nodes).values()]
    const withA2 = found.filter((group) => group.members.includes('a2'))
    expect(withA2.length).toBeGreaterThan(0)
    expect(withA2.every((group) => group.members.includes('c1'))).toBe(true)
    const smallest = withA2.reduce((best, group) => (group.count < best.count ? group : best))
    expect([...smallest.members].sort()).toEqual(['a2', 'c1'])
    expect(found.find((group) => group.count === 5)?.members).toContain(pileA)
    expect(clusters.minZoomOf('a2')).toBe(clusters.minZoomOf('c1'))
    expect(clusters.minZoomOf('a0')).toBe(clusters.minZoomOf(pileA))
    const zoom = clusters.minZoomOf('a2') ?? 0
    expect(await shownAt(graph, zoom * 1.5)).toContain('a2')
  })

  it('counts the nodes of a group that grows behind its fold', async () => {
    const clusters = createZoomClusters<Spot>({ radius: 40 })
    const spots = stacked()
    const graph = open(definitionOf(clusters, spots))
    const pileA = graph.groups.keyOf('sites', 'A')
    clusters.follow(graph, { nodes: ['spots', 'sites'] })
    await clusters.settled()
    const grown = [...spots, { id: 'a3', x: 0, y: 0, site: 'A' }]
    graph.update({ definition: definitionOf(clusters, grown) })
    await clusters.settled()
    const counts = [...current(clusters.nodes).values()].map((group) => group.count).sort()
    expect(counts).toEqual([5, 6])
    expect(clusters.minZoomOf('a3')).toBe(clusters.minZoomOf(pileA))
  })

  it('merges the edges of hidden members with those of their group', async () => {
    const clusters = createZoomClusters<Spot>({ radius: 40 })
    const spots: Spot[] = [
      ...stacked(),
      { id: 'b0', x: 1000, y: 0, site: 'B' },
      { id: 'b1', x: 1000, y: 0, site: 'B' },
    ]
    const links: Link[] = [
      { id: 'l0', from: 'a0', to: 'b0' },
      { id: 'l1', from: 'a1', to: 'b1' },
      { id: 'l2', from: 'c0', to: 'b1' },
    ]
    const graph = open(definitionOf(clusters, spots, links))
    const pileA = graph.groups.keyOf('sites', 'A')
    const pileB = graph.groups.keyOf('sites', 'B')
    clusters.follow(graph, { nodes: ['spots', 'sites'], edges: 'links' })
    await clusters.settled()
    const merged = [...current(clusters.edges).values()]
    expect(merged.length).toBeGreaterThan(0)
    for (const edge of merged) {
      expect([edge.source, edge.target]).not.toContain('a0')
      expect([edge.source, edge.target]).not.toContain('b0')
    }
    expect(merged.some((edge) => [edge.source, edge.target].includes(pileB))).toBe(true)
    graph.groups.unfold([pileA, pileB])
    await clusters.settled()
    for (const edge of current(clusters.edges).values()) {
      expect([edge.source, edge.target]).not.toContain('a0')
      expect([edge.source, edge.target]).not.toContain('b1')
    }
  })

  it('follows two plain marks as one', async () => {
    const left: Spot[] = Array.from({ length: 30 }, (_, at) => ({
      id: `l${at}`,
      x: (at % 6) * 25,
      y: Math.floor(at / 6) * 25,
    }))
    const right: Spot[] = Array.from({ length: 30 }, (_, at) => ({
      id: `r${at}`,
      x: 600 + (at % 6) * 25,
      y: Math.floor(at / 6) * 25,
    }))
    const clusters = createZoomClusters<Spot>({ radius: 40 })
    const graph = createGraph({
      definition: defineGraph({
        marks: [
          nodes(clusters.nodes, { name: 'zones', x: 'x', y: 'y' }),
          nodes(left, { name: 'left', x: 'x', y: 'y', minZoom: clusters.minZoom }),
          nodes(right, { name: 'right', x: 'x', y: 'y', minZoom: clusters.minZoom }),
        ],
        layout: null,
      }),
    })
    opened.push(graph as unknown as GraphCore)
    clusters.follow(graph, { nodes: ['left', 'right'] })
    await clusters.settled()
    const expected = zoomClusters([...left, ...right], { radius: 40 })
    const describe = (group: ClusterNode): string =>
      JSON.stringify([group.key, group.members, group.x, group.y])
    expect([...current(clusters.nodes).values()].map(describe).sort()).toEqual(
      expected.nodes.map(describe).sort(),
    )
    for (const spot of [...left, ...right]) {
      expect(clusters.minZoomOf(spot.id)).toBe(expected.minZoomOf(spot.id))
    }
  })

  it('weighs the groups of a single followed mark of groups()', async () => {
    const spots: Spot[] = [
      ...Array.from({ length: 3 }, (_, at) => ({ id: `a${at}`, x: 0, y: 0, site: 'A' })),
      ...Array.from({ length: 2 }, (_, at) => ({ id: `b${at}`, x: 30, y: 0, site: 'B' })),
    ]
    const clusters = createZoomClusters<Spot>({ radius: 40 })
    const graph = open(definitionOf(clusters, spots))
    clusters.follow(graph, { nodes: 'sites' })
    await clusters.settled()
    const [group] = [...current(clusters.nodes).values()]
    expect([group?.count, group?.x, group?.y, group?.members.length]).toEqual([5, 12, 0, 2])
  })

  it('follows groups of groups() inside other groups of groups()', async () => {
    const spots: Spot[] = [
      ...Array.from({ length: 3 }, (_, at) => ({ id: `a${at}`, x: 0, y: 0, site: 'A' })),
      ...Array.from({ length: 2 }, (_, at) => ({ id: `b${at}`, x: 20, y: 0, site: 'B' })),
      { id: 'c', x: 50, y: 0 },
      { id: 'd', x: 900, y: 0 },
    ]
    const region = groupKey('regions', 'R', undefined)
    const clusters = createZoomClusters<Spot>({ radius: 40 })
    const inRegion = (spot: Spot): string | undefined =>
      spot.site === undefined ? undefined : region
    const graph = open(
      defineGraph({
        marks: [
          nodes(clusters.nodes, { name: 'zones', x: 'x', y: 'y' }),
          groups(spots, {
            by: 'site',
            name: 'sites',
            min: 2,
            parent: inRegion,
            minZoom: clusters.minZoom,
          }),
          groups(spots, {
            by: (spot) => (spot.site === undefined ? undefined : 'R'),
            name: 'regions',
            min: 2,
            minZoom: clusters.minZoom,
          }),
          nodes(spots, { name: 'spots', x: 'x', y: 'y', minZoom: clusters.minZoom }),
        ],
        layout: null,
      }) as never,
    )
    clusters.follow(graph, { nodes: ['spots', 'sites', 'regions'] })
    await clusters.settled()
    const describe = (): string[] =>
      [...current(clusters.nodes).values()]
        .map((group) => JSON.stringify([group.count, group.x, group.y]))
        .sort()
    const place = graph.positions.get(region)?.x ?? Number.NaN
    expect(describe()).toContain(JSON.stringify([6, (place * 5 + 50) / 6, 0]))
    graph.groups.unfold([region])
    await clusters.settled()
    const unfolded = describe()
    expect(unfolded).toContain(JSON.stringify([6, (8 * 5 + 50) / 6, 0]))
    const zoom = clusters.minZoomOf(region)
    const siteA = graph.groups.keyOf('sites', 'A', region)
    graph.groups.unfold([siteA])
    await clusters.settled()
    expect(describe()).toEqual(unfolded)
    for (const key of ['a0', 'b1', siteA]) expect(clusters.minZoomOf(key)).toBe(zoom)
  })

  it('refuses an empty list and an unknown name in a list', () => {
    const clusters = createZoomClusters<Spot>()
    const graph = createGraph({ definition: definitionOf(clusters, stacked()) })
    opened.push(graph as unknown as GraphCore)
    expect(() => clusters.follow(graph, { nodes: [] })).toThrow(TypeError)
    // @ts-expect-error
    expect(() => clusters.follow(graph, { nodes: ['spots', 'nope'] })).toThrow(TypeError)
    expect(() => clusters.follow(graph, { nodes: ['spots', 'sites'] })).not.toThrow()
  })
})
