import { afterEach, describe, expect, it, vi } from 'vitest'
import { raw } from '../core/raw'
import { defineGraph } from '../define-graph'
import { createGraph } from '../headless'
import type { GraphCore } from '../host/graph-instance'
import { internalsOf } from '../host/internals'
import { grid, indentedTree, layers, radial, tree } from '../layouts'
import { force } from '../layouts/force'
import { edges, nodes } from '../marks'
import type { Key, Layout, LiveSource } from '../types'
import { createZoomClusters, type FollowedZoomClusters, zoomClusters } from './index'

interface Item {
  readonly id: string
  readonly x?: number
  readonly y?: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

function sample(count: number, seed = 1): { items: Item[]; links: Link[] } {
  const next = random(seed)
  const items: Item[] = Array.from({ length: count }, (_, at) => ({ id: `n${at}` }))
  const links: Link[] = []
  for (let at = 1; at < count; at++) {
    const community = Math.floor(at / 12) * 12
    const to = community + Math.floor(next() * Math.min(12, at - community + 1))
    if (to !== at) links.push({ id: `l${at}`, from: `n${at}`, to: `n${to}` })
    if (at % 12 === 0) links.push({ id: `c${at}`, from: `n${at}`, to: `n${at - 12}` })
  }
  return { items, links }
}

function definitionOf(
  clusters: FollowedZoomClusters<Item>,
  items: readonly Item[],
  links: readonly Link[],
  layout: Layout | null,
) {
  return defineGraph({
    marks: [
      edges(clusters.edges, {
        name: 'merged',
        source: 'source',
        target: 'target',
        width: raw((edge) => Math.min(6, edge.count)),
        minZoom: (edge) => edge.minZoom,
        maxZoom: (edge) => edge.maxZoom,
      }),
      edges(links, { name: 'links', source: 'from', target: 'to' }),
      nodes(clusters.nodes, {
        name: 'groups',
        x: 'x',
        y: 'y',
        units: 'screen',
        size: raw((group) => 12 + group.count),
        minZoom: (group) => group.minZoom,
        maxZoom: (group) => group.maxZoom,
      }),
      nodes(items, { name: 'items', x: 'x', y: 'y', minZoom: clusters.minZoom }),
    ],
    layout: layout === null ? null : clusters.layout(layout),
  })
}

const opened: GraphCore[] = []

function open(definition: Parameters<typeof createGraph>[0]['definition']): GraphCore {
  const graph = createGraph({ definition }) as unknown as GraphCore
  opened.push(graph)
  return graph
}

afterEach(() => {
  for (const graph of opened.splice(0)) graph.destroy()
})

function batches<T>(source: LiveSource<T>): { readonly count: () => number } {
  let count = 0
  source.subscribeChanges(() => {
    count++
  })
  return { count: () => count }
}

function current<T>(source: LiveSource<T>): Map<Key, T> {
  const items = new Map<Key, T>()
  source
    .subscribeChanges(
      (changes) => {
        for (const change of changes) items.set(change.key, change.value)
      },
      { includeInitialState: true },
    )
    .unsubscribe()
  return items
}

function positionsOf(
  graph: GraphCore,
  items: readonly Item[],
): Map<string, { x: number; y: number }> {
  const all = graph.positions.snapshot()
  const out = new Map<string, { x: number; y: number }>()
  for (const item of items) {
    const point = all.get(item.id)
    if (point) out.set(item.id, point)
  }
  return out
}

describe('createZoomClusters', () => {
  it('makes no group before the graph first rests', async () => {
    const { items, links } = sample(120)
    const clusters = createZoomClusters<Item>()
    const graph = open(definitionOf(clusters, items, links, force()))
    clusters.follow(graph, { nodes: 'items', edges: 'links' })
    expect(current(clusters.nodes).size).toBe(0)
    expect(clusters.minZoomOf('n1')).toBeNull()
    await clusters.settled()
    expect(current(clusters.nodes).size).toBeGreaterThan(0)
  })

  it('groups as zoomClusters does on the positions where the graph rests', async () => {
    const { items, links } = sample(240)
    const clusters = createZoomClusters<Item>({ radius: 50 })
    const graph = open(definitionOf(clusters, items, links, force()))
    clusters.follow(graph, { nodes: 'items', edges: 'links' })
    await clusters.settled()
    const placed = positionsOf(graph, items)
    const expected = zoomClusters(items, links, {
      source: 'from',
      target: 'to',
      radius: 50,
      x: (item) => placed.get(item.id)?.x,
      y: (item) => placed.get(item.id)?.y,
    })
    const groups = current(clusters.nodes)
    expect([...groups.keys()].sort()).toEqual(expected.nodes.map((group) => group.key).sort())
    for (const group of expected.nodes) {
      const found = groups.get(group.key)
      expect(found?.members).toEqual(group.members)
      expect([found?.x, found?.y, found?.minZoom, found?.maxZoom]).toEqual([
        group.x,
        group.y,
        group.minZoom,
        group.maxZoom,
      ])
    }
    const merged = [...current(clusters.edges).values()].map((edge) =>
      JSON.stringify([
        edge.source,
        edge.target,
        edge.count,
        edge.members,
        edge.minZoom,
        edge.maxZoom,
      ]),
    )
    expect(merged.sort()).toEqual(
      expected.edges
        .map((edge) =>
          JSON.stringify([
            edge.source,
            edge.target,
            edge.count,
            edge.members,
            edge.minZoom,
            edge.maxZoom,
          ]),
        )
        .sort(),
    )
    for (const item of items) expect(clusters.minZoomOf(item.id)).toBe(expected.minZoomOf(item.id))
    expect(clusters.minZoom(items[3] as Item)).toBe(expected.minZoomOf('n3'))
    expect(clusters.levels).toEqual(expected.levels)
    expect(clusters.finestZoom).toBe(expected.finestZoom)
  })

  it('keeps the groups and merged edges out of the layout', async () => {
    const { items, links } = sample(240, 7)
    const clusters = createZoomClusters<Item>({ radius: 80 })
    const wrapped = open(definitionOf(clusters, items, links, force()))
    clusters.follow(wrapped, { nodes: 'items', edges: 'links' })
    await clusters.settled()
    const plain = open(
      defineGraph({
        marks: [edges(links, { source: 'from', target: 'to' }), nodes(items, {})],
        layout: force(),
      }),
    )
    await plain.settled()
    expect(positionsOf(plain, items)).toEqual(positionsOf(wrapped, items))
    const bare = createZoomClusters<Item>({ radius: 80 })
    const pulled = open(
      defineGraph({
        marks: definitionOf(bare, items, links, null).marks,
        layout: force(),
      }),
    )
    bare.follow(pulled, { nodes: 'items', edges: 'links' })
    await bare.settled()
    await Promise.all([wrapped.layout.run(), plain.layout.run(), pulled.layout.run()])
    await Promise.all([wrapped.settled(), plain.settled(), pulled.settled()])
    expect(positionsOf(plain, items)).toEqual(positionsOf(wrapped, items))
    expect(positionsOf(plain, items)).not.toEqual(positionsOf(pulled, items))
  })

  it.each([
    ['force', () => force()],
    ['layers', () => layers()],
    ['grid', () => grid()],
    ['radial', () => radial()],
    ['tree', () => tree()],
    ['indentedTree', () => indentedTree()],
  ])('computes once per change with %s, without a loop', async (_name, layout) => {
    const { items, links } = sample(160, 3)
    const clusters = createZoomClusters<Item>()
    const graph = open(definitionOf(clusters, items, links, layout()))
    clusters.follow(graph, { nodes: 'items', edges: 'links' })
    await clusters.settled()
    const pushes = batches(clusters.nodes)
    let runs = 0
    graph.on('layoutstart', () => {
      runs++
    })
    await clusters.settled()
    await graph.settled()
    expect(pushes.count()).toBe(0)
    expect(runs).toBe(0)
    await graph.layout.run()
    await clusters.settled()
    await new Promise((resolve) => setTimeout(resolve, 300))
    await clusters.settled()
    expect(pushes.count()).toBeLessThanOrEqual(1)
    expect(runs).toBeLessThanOrEqual(3)
  })

  it('reads again only the groups, merged edges and nodes that change', async () => {
    const { items, links } = sample(300, 5)
    const clusters = createZoomClusters<Item>()
    const graph = open(definitionOf(clusters, items, links, force()))
    clusters.follow(graph, { nodes: 'items', edges: 'links' })
    await clusters.settled()
    const groupsBefore = current(clusters.nodes)
    const edgesBefore = current(clusters.edges)
    const refresh = vi.spyOn(graph, 'refresh')
    const moved = graph.positions.get('n77')
    if (!moved) throw new Error('n77 is not placed')
    graph.positions.set([['n77', { x: moved.x + 30, y: moved.y }]])
    await clusters.settled()
    const groupsAfter = current(clusters.nodes)
    const edgesAfter = current(clusters.edges)
    let sameGroups = 0
    for (const [key, group] of groupsAfter) if (groupsBefore.get(key) === group) sameGroups++
    let sameEdges = 0
    for (const [key, edge] of edgesAfter) if (edgesBefore.get(key) === edge) sameEdges++
    expect(sameGroups / groupsAfter.size).toBeGreaterThan(0.8)
    expect(sameEdges / edgesAfter.size).toBeGreaterThan(0.8)
    const refreshed = refresh.mock.calls.flatMap((call) => [...((call[0].nodes ?? []) as Key[])])
    expect(refreshed.length).toBeLessThan(items.length / 10)
  })

  it('keeps the members of a merged edge it hands back again', async () => {
    const { items, links } = sample(200, 11)
    const clusters = createZoomClusters<Item>()
    let shown = links
    const graph = open(definitionOf(clusters, items, shown, null))
    clusters.follow(graph, { nodes: 'items', edges: 'links' })
    const placed = items.map((item, at) => ({
      ...item,
      x: (at % 20) * 30,
      y: Math.floor(at / 20) * 30,
    }))
    graph.update({ definition: definitionOf(clusters, placed, shown, null) })
    await clusters.settled()
    shown = links.filter((_, at) => at % 7 !== 0)
    graph.update({ definition: definitionOf(clusters, placed, shown, null) })
    await clusters.settled()
    const expected = zoomClusters(placed, shown, { source: 'from', target: 'to' })
    const byEnds = new Map(
      expected.edges.map((edge) => [JSON.stringify([edge.source, edge.target]), edge.members]),
    )
    for (const edge of current(clusters.edges).values()) {
      expect(edge.members).toEqual(byEnds.get(JSON.stringify([edge.source, edge.target])))
    }
  })

  it('follows the nodes that arrive and leave', async () => {
    const { items, links } = sample(150, 2)
    const clusters = createZoomClusters<Item>()
    const graph = open(definitionOf(clusters, items, links, force()))
    clusters.follow(graph, { nodes: 'items', edges: 'links' })
    await clusters.settled()
    const more = [...items, { id: 'extra', x: 0, y: 0 }]
    graph.update({ definition: definitionOf(clusters, more, links, force()) })
    await clusters.settled()
    const members = [...current(clusters.nodes).values()].flatMap((group) => group.members)
    expect(members).toContain('extra')
    graph.update({ definition: definitionOf(clusters, items.slice(10), links, force()) })
    await clusters.settled()
    const after = [...current(clusters.nodes).values()].flatMap((group) => group.members)
    expect(after).not.toContain('n3')
    expect(clusters.minZoomOf('n3')).toBeNull()
  })

  it('moves the groups with the mean of their members while nodes move', async () => {
    const { items, links } = sample(240, 9)
    const clusters = createZoomClusters<Item>()
    const graph = open(definitionOf(clusters, items, links, force()))
    clusters.follow(graph, { nodes: 'items', edges: 'links' })
    await clusters.settled()
    const groups = [...current(clusters.nodes).values()]
    const internals = internalsOf(graph, 'test')
    let checked = 0
    let worst = 0
    const unwatch = internals.watch({
      frame() {
        if (!graph.store.state.layout.running) return
        for (const group of groups) {
          const at = graph.positions.get(group.key)
          if (!at) continue
          let x = 0
          let y = 0
          for (const member of group.members) {
            const point = graph.positions.get(member) as { x: number; y: number }
            x += point.x
            y += point.y
          }
          worst = Math.max(worst, Math.hypot(at.x - x / group.count, at.y - y / group.count))
          checked++
        }
      },
      destroy() {},
    })
    await graph.layout.run()
    unwatch()
    expect(checked).toBeGreaterThan(0)
    expect(worst).toBeLessThan(1e-2)
  })

  it('stops following', async () => {
    const { items, links } = sample(100, 4)
    const clusters = createZoomClusters<Item>()
    const graph = open(definitionOf(clusters, items, links, force()))
    const { stop } = clusters.follow(graph, { nodes: 'items', edges: 'links' })
    await clusters.settled()
    const pushes = batches(clusters.nodes)
    stop()
    stop()
    graph.positions.set([['n5', { x: 9999, y: 9999 }]])
    await graph.settled()
    await clusters.settled()
    expect(pushes.count()).toBe(0)
    expect(() => clusters.follow(graph, { nodes: 'items' })).not.toThrow()
  })

  it('stops with the graph and keeps its last groups', async () => {
    const { items, links } = sample(100, 6)
    const clusters = createZoomClusters<Item>()
    const graph = open(definitionOf(clusters, items, links, force()))
    clusters.follow(graph, { nodes: 'items', edges: 'links' })
    await clusters.settled()
    const size = current(clusters.nodes).size
    graph.destroy()
    await expect(clusters.settled()).resolves.toBeUndefined()
    expect(current(clusters.nodes).size).toBe(size)
    const other = open(definitionOf(clusters, items, links, null))
    expect(() => clusters.follow(other, { nodes: 'items' })).not.toThrow()
  })

  it('throws for a second graph and for an unknown mark', () => {
    const { items, links } = sample(20)
    const clusters = createZoomClusters<Item>()
    const graph = open(definitionOf(clusters, items, links, null))
    expect(() => clusters.follow(graph, { nodes: 'nope' })).toThrow(TypeError)
    expect(() => clusters.follow(graph, { nodes: 'items', edges: 'nope' })).toThrow(TypeError)
    clusters.follow(graph, { nodes: 'items' })
    expect(() => clusters.follow(graph, { nodes: 'items' })).toThrow(TypeError)
  })

  it('types the names of the marks it follows', () => {
    const { items, links } = sample(20)
    const clusters = createZoomClusters<Item>()
    const graph = createGraph({ definition: definitionOf(clusters, items, links, null) })
    opened.push(graph as unknown as GraphCore)
    // @ts-expect-error
    expect(() => clusters.follow(graph, { nodes: 'nope' })).toThrow(TypeError)
    // @ts-expect-error
    expect(() => clusters.follow(graph, { nodes: 'items', edges: 'groups' })).toThrow(TypeError)
    expect(() => clusters.follow(graph, { nodes: 'items', edges: 'links' })).not.toThrow()
  })

  it('checks its options', () => {
    expect(() => createZoomClusters({ radius: 0 })).toThrow(RangeError)
    expect(() => createZoomClusters({ coarsestZoom: 4, finestZoom: 2 })).toThrow(RangeError)
    expect(() => createZoomClusters({ crossFade: 1 as unknown as boolean })).toThrow(TypeError)
  })

  it('settles at once when it follows no graph', async () => {
    await expect(createZoomClusters().settled()).resolves.toBeUndefined()
  })

  it('returns the same wrapped layout for the same layout', () => {
    const clusters = createZoomClusters()
    expect(clusters.layout(force())).toBe(clusters.layout(force()))
    expect(clusters.layout(force({ edgeLength: 90 }))).not.toBe(clusters.layout(force()))
    expect(clusters.layout(layers())).not.toBe(clusters.layout(grid()))
  })
})
