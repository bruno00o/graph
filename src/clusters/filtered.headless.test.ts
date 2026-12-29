import { afterEach, describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { createGraph } from '../headless'
import type { GraphCore } from '../host/graph-instance'
import { force } from '../layouts/force'
import { edges, groups, nodes } from '../marks'
import type { Key, LiveSource } from '../types'
import { createZoomClusters, type FollowedZoomClusters, zoomClusters } from './index'

interface Spot {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly site?: string
  readonly from?: number
  readonly to?: number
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
  links: readonly Link[],
) {
  const plain = spots.filter((spot) => !spot.id.startsWith('z'))
  const extra = spots.filter((spot) => spot.id.startsWith('z'))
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
        minZoom: (group) => group.minZoom,
        maxZoom: (group) => group.maxZoom,
      }),
      groups(plain, { by: 'site', name: 'sites', min: 2, minZoom: clusters.minZoom }),
      nodes(plain, {
        name: 'spots',
        x: 'x',
        y: 'y',
        minZoom: clusters.minZoom,
        time: (spot) => (spot.from === undefined ? null : [spot.from, spot.to ?? spot.from]),
      }),
      nodes(extra, { name: 'extra', x: 'x', y: 'y', layer: 'extra', minZoom: clusters.minZoom }),
    ],
    states: { off: { hide: true }, only: { others: { hide: true } } },
    layout: null,
  })
}

function open(
  clusters: FollowedZoomClusters<Spot>,
  spots: readonly Spot[],
  links: readonly Link[] = [],
) {
  const graph = createGraph({ definition: definitionOf(clusters, spots, links) })
  opened.push(graph as unknown as GraphCore)
  clusters.follow(graph, { nodes: ['spots', 'sites', 'extra'], edges: 'links' })
  return graph
}

function current<T>(source: LiveSource<T>): T[] {
  const found = new Map<Key, T>()
  source
    .subscribeChanges(
      (changes) => {
        for (const change of changes) found.set(change.key, change.value)
      },
      { includeInitialState: true },
    )
    .unsubscribe()
  return [...found.values()]
}

function resultOf(clusters: FollowedZoomClusters<Spot>, spots: readonly Spot[]) {
  const groups = current(clusters.nodes)
  const members = new Map(groups.map((group) => [group.key, [...group.members].sort().join()]))
  const name = (key: Key) => members.get(key as string) ?? key
  return {
    groups: groups
      .map((group) =>
        JSON.stringify([
          group.count,
          members.get(group.key),
          group.x.toFixed(6),
          group.y.toFixed(6),
          group.minZoom,
          group.maxZoom,
        ]),
      )
      .sort(),
    merged: current(clusters.edges)
      .map((edge) =>
        JSON.stringify([name(edge.source), name(edge.target), edge.count, edge.minZoom]),
      )
      .sort(),
    zooms: spots.map((spot) => [spot.id, clusters.minZoomOf(spot.id)]),
  }
}

async function resultWithout(
  spots: readonly Spot[],
  links: readonly Link[],
  hidden: readonly string[],
) {
  const kept = spots.filter((spot) => !hidden.includes(spot.id))
  const clusters = createZoomClusters<Spot>({ radius: 40 })
  open(
    clusters,
    kept,
    links.filter((link) => !hidden.includes(link.from) && !hidden.includes(link.to)),
  )
  await clusters.settled()
  const result = resultOf(clusters, kept)
  const zooms = new Map(result.zooms as [string, number | null][])
  return { ...result, zooms: spots.map((spot) => [spot.id, zooms.get(spot.id) ?? null]) }
}

function counts(clusters: FollowedZoomClusters<Spot>): number[] {
  return current(clusters.nodes)
    .map((group) => group.count)
    .sort((a, b) => a - b)
}

const row: Spot[] = [
  { id: 'a', x: 0, y: 0 },
  { id: 'b', x: 20, y: 0 },
  { id: 'c', x: 60, y: 0 },
  { id: 'd', x: 500, y: 0 },
  { id: 'z1', x: 520, y: 0 },
]

const rowLinks: Link[] = [
  { id: 'ab', from: 'a', to: 'b' },
  { id: 'bd', from: 'b', to: 'd' },
  { id: 'cd', from: 'c', to: 'd' },
  { id: 'cz', from: 'c', to: 'z1' },
]

const piles: Spot[] = [
  { id: 'a0', x: 0, y: 0, site: 'A' },
  { id: 'a1', x: 6, y: 0, site: 'A' },
  { id: 'a2', x: 0, y: 12, site: 'A' },
  { id: 'b0', x: 40, y: 0, site: 'B' },
  { id: 'b1', x: 40, y: 0, site: 'B' },
  { id: 'c', x: 400, y: 0 },
  { id: 'd', x: 430, y: 0 },
]

const pileLinks: Link[] = [
  { id: 'l0', from: 'a0', to: 'c' },
  { id: 'l1', from: 'b0', to: 'c' },
  { id: 'l2', from: 'a2', to: 'd' },
]

describe('createZoomClusters with filtered', () => {
  it('counts the hidden nodes without the option', async () => {
    const clusters = createZoomClusters<Spot>({ radius: 40 })
    const graph = open(clusters, row, rowLinks)
    await clusters.settled()
    const before = resultOf(clusters, row)
    graph.states.set('off', { nodes: ['b'] })
    await clusters.settled()
    expect(resultOf(clusters, row)).toEqual(before)
    expect(counts(clusters).at(-1)).toBe(5)
    const late = createZoomClusters<Spot>({ radius: 40 })
    open(late, row, rowLinks).states.set('off', { nodes: ['b'] })
    await late.settled()
    expect(resultOf(late, row)).toEqual(before)
  })

  it('gives the same groups as without the option while nothing is hidden', async () => {
    const plain = createZoomClusters<Spot>({ radius: 40 })
    open(plain, piles, pileLinks)
    await plain.settled()
    const clusters = createZoomClusters<Spot>({ radius: 40, filtered: true })
    open(clusters, piles, pileLinks)
    await clusters.settled()
    expect(resultOf(clusters, piles)).toEqual(resultOf(plain, piles))
  })

  it('leaves out the nodes of a state with hide and their edges, then takes them back', async () => {
    const clusters = createZoomClusters<Spot>({ radius: 40, filtered: true })
    const graph = open(clusters, row, rowLinks)
    await clusters.settled()
    const before = resultOf(clusters, row)
    expect(counts(clusters).at(-1)).toBe(5)
    graph.states.set('off', { nodes: ['b'] })
    await clusters.settled()
    expect(resultOf(clusters, row)).toEqual(await resultWithout(row, rowLinks, ['b']))
    expect(counts(clusters).at(-1)).toBe(4)
    graph.states.clear('off')
    await clusters.settled()
    expect(resultOf(clusters, row)).toEqual(before)
  })

  it('starts from the nodes already hidden', async () => {
    const clusters = createZoomClusters<Spot>({ radius: 40, filtered: true })
    const graph = open(clusters, row, rowLinks)
    graph.states.set('off', { nodes: ['a', 'd'] })
    await clusters.settled()
    expect(resultOf(clusters, row)).toEqual(await resultWithout(row, rowLinks, ['a', 'd']))
  })

  it('leaves out a hidden edge and keeps its ends', async () => {
    const clusters = createZoomClusters<Spot>({ radius: 40, filtered: true })
    const graph = open(clusters, row, rowLinks)
    graph.states.set('off', { edges: ['bd'] })
    await clusters.settled()
    expect(resultOf(clusters, row)).toEqual(
      await resultWithout(
        row,
        rowLinks.filter((link) => link.id !== 'bd'),
        [],
      ),
    )
  })

  it('follows a state that hides the other nodes, one more member at a time', async () => {
    const clusters = createZoomClusters<Spot>({ radius: 40, filtered: true })
    const graph = open(clusters, row)
    graph.states.set('only', { nodes: ['a', 'd'] })
    await clusters.settled()
    expect(counts(clusters)).toEqual([2])
    graph.states.add('only', { nodes: ['b'] })
    await clusters.settled()
    expect(counts(clusters)).toEqual([2, 3])
  })

  it('has no group once every node is hidden', async () => {
    const clusters = createZoomClusters<Spot>({ radius: 40, filtered: true })
    const graph = open(clusters, row, rowLinks)
    await clusters.settled()
    graph.states.set('off', { nodes: row.map((spot) => spot.id) })
    await clusters.settled()
    expect(resultOf(clusters, row)).toEqual({
      groups: [],
      merged: [],
      zooms: row.map((spot) => [spot.id, null]),
    })
  })

  it('draws a node shown again alone when no group takes it back', async () => {
    const spots: Spot[] = [
      { id: 'a', x: 0, y: 0 },
      { id: 'b', x: 10, y: 0 },
    ]
    const clusters = createZoomClusters<Spot>({ radius: 40, filtered: true })
    const graph = open(clusters, spots)
    await clusters.settled()
    const zoom = (clusters.minZoomOf('b') ?? 0) / 4
    const shownAt = async (): Promise<readonly Key[]> => {
      for (let pass = 0; pass < 2; pass++) {
        graph.view.set({ x: 0, y: 0, zoom })
        await new Promise((resolve) => setTimeout(resolve, 40))
      }
      return graph.shown().nodes.filter((key) => key === 'a' || key === 'b')
    }
    expect(await shownAt()).toEqual([])
    graph.states.set('off', { nodes: ['b'] })
    await clusters.settled()
    expect(await shownAt()).toEqual(['a'])
    graph.states.set('off', { nodes: ['a'] })
    await clusters.settled()
    expect(await shownAt()).toEqual(['b'])
  })

  it('leaves out the nodes of a hidden layer', async () => {
    const clusters = createZoomClusters<Spot>({ radius: 40, filtered: true })
    const graph = open(clusters, row, rowLinks)
    graph.layers.hide(['extra'])
    await clusters.settled()
    expect(resultOf(clusters, row)).toEqual(await resultWithout(row, rowLinks, ['z1']))
    graph.layers.show(['extra'])
    await clusters.settled()
    expect(counts(clusters).at(-1)).toBe(5)
  })

  it('leaves out the nodes out of the time window, those of a folded stack too', async () => {
    const spots = piles.map((spot, at) => ({ ...spot, from: at * 10, to: at * 10 + 5 }))
    const clusters = createZoomClusters<Spot>({ radius: 40, filtered: true })
    const graph = open(clusters, spots)
    graph.time.set({ start: 0, end: 100 })
    await clusters.settled()
    expect(counts(clusters).at(-1)).toBe(7)
    graph.time.set({ start: 10, end: 100 })
    await clusters.settled()
    expect(counts(clusters).at(-1)).toBe(6)
    graph.time.set({ start: 20, end: 52 })
    await clusters.settled()
    expect(counts(clusters).at(-1)).toBe(4)
    graph.time.set(null)
    await clusters.settled()
    expect(counts(clusters).at(-1)).toBe(7)
  })

  it('weighs a stack by its nodes left, folded or not', async () => {
    const clusters = createZoomClusters<Spot>({ radius: 40, filtered: true })
    const graph = open(clusters, piles, pileLinks)
    graph.states.set('off', { nodes: ['a1', 'b0'] })
    await clusters.settled()
    const pileA = graph.groups.keyOf('sites', 'A')
    const pileB = graph.groups.keyOf('sites', 'B')
    expect(counts(clusters).at(-1)).toBe(5)
    expect(clusters.minZoomOf('a1')).toBe(clusters.minZoomOf(pileA))
    graph.groups.unfold([pileA, pileB])
    await clusters.settled()
    expect(counts(clusters).at(-1)).toBe(5)
    const whole = current(clusters.nodes).find((group) => group.count === 5)
    expect(whole?.x).toBeCloseTo((0 + 0 + 40 + 400 + 430) / 5, 4)
    expect(whole?.y).toBeCloseTo(12 / 5, 4)
    expect(whole?.members).toContain(pileA)
    expect(clusters.minZoomOf('a1')).toBe(clusters.minZoomOf(pileA))
  })

  it('leaves out a stack whose nodes are all hidden', async () => {
    const clusters = createZoomClusters<Spot>({ radius: 40, filtered: true })
    const graph = open(clusters, piles, pileLinks)
    const pileA = graph.groups.keyOf('sites', 'A')
    await clusters.settled()
    expect(clusters.minZoomOf(pileA)).not.toBeNull()
    graph.states.set('off', { nodes: ['a0', 'a1', 'a2'] })
    for (const unfolded of [false, true]) {
      if (unfolded) graph.groups.unfold([pileA])
      await clusters.settled()
      expect(clusters.minZoomOf(pileA)).toBeNull()
      expect(clusters.minZoomOf('a0')).toBeNull()
      expect(resultOf(clusters, piles)).toEqual(
        await resultWithout(piles, pileLinks, ['a0', 'a1', 'a2']),
      )
    }
  })

  it('leaves out a folded stack that is hidden itself, and counts its nodes once unfolded', async () => {
    const clusters = createZoomClusters<Spot>({ radius: 40, filtered: true })
    const graph = open(clusters, piles, pileLinks)
    const pileA = graph.groups.keyOf('sites', 'A')
    graph.states.set('off', { nodes: [pileA] })
    await clusters.settled()
    expect(counts(clusters).at(-1)).toBe(4)
    graph.groups.unfold([pileA])
    await clusters.settled()
    expect(counts(clusters).at(-1)).toBe(7)
  })

  it('computes nothing for a change that hides nothing it follows', async () => {
    const clusters = createZoomClusters<Spot>({ radius: 40, filtered: true })
    const graph = open(clusters, row, rowLinks)
    await clusters.settled()
    let pushes = 0
    clusters.nodes.subscribeChanges(() => {
      pushes++
    })
    graph.selection.set({ nodes: ['a'] })
    graph.states.set('off', { nodes: [current(clusters.nodes)[0]?.key as Key] })
    await clusters.settled()
    expect(pushes).toBe(0)
  })

  it('groups as zoomClusters does on the nodes left by a layout', async () => {
    const spots = Array.from({ length: 80 }, (_, at) => ({ id: `n${at}` }))
    const links = spots.slice(1).map((spot, at) => ({
      id: `l${at}`,
      from: spot.id,
      to: `n${Math.floor(at / 3)}`,
    }))
    const clusters = createZoomClusters<{ readonly id: string }>({ radius: 50, filtered: true })
    const graph = createGraph({
      definition: defineGraph({
        marks: [
          edges(clusters.edges, { name: 'merged', source: 'source', target: 'target' }),
          edges(links, { name: 'links', source: 'from', target: 'to' }),
          nodes(clusters.nodes, { name: 'zones', x: 'x', y: 'y' }),
          nodes(spots, { name: 'spots', minZoom: clusters.minZoom }),
        ],
        states: { off: { hide: true } },
        layout: clusters.layout(force()),
      }),
    })
    opened.push(graph as unknown as GraphCore)
    clusters.follow(graph, { nodes: 'spots', edges: 'links' })
    const hidden = new Set(spots.filter((_, at) => at % 3 === 0).map((spot) => spot.id))
    await clusters.settled()
    graph.states.set('off', { nodes: [...hidden] })
    await clusters.settled()
    const kept = spots.filter((spot) => !hidden.has(spot.id))
    const expected = zoomClusters(
      kept,
      links.filter((link) => !hidden.has(link.from) && !hidden.has(link.to)),
      {
        source: 'from',
        target: 'to',
        radius: 50,
        x: (spot) => graph.positions.get(spot.id)?.x,
        y: (spot) => graph.positions.get(spot.id)?.y,
      },
    )
    const describeGroups = (found: readonly { count: number; members: readonly Key[] }[]) =>
      found.map((group) => `${group.count}:${[...group.members].sort().join()}`).sort()
    expect(describeGroups(current(clusters.nodes))).toEqual(describeGroups(expected.nodes))
    expect(current(clusters.edges).length).toBe(expected.edges.length)
    for (const spot of kept) {
      expect(clusters.minZoomOf(spot.id)).toBe(expected.minZoomOf(spot.id))
    }
  })

  it('refuses a filtered that is not a boolean', () => {
    expect(() => createZoomClusters({ filtered: { hide: true } as never })).toThrow(
      'createZoomClusters: filtered must be a boolean',
    )
  })
})
