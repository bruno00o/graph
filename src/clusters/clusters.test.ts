import { describe, expect, it } from 'vitest'
import { geoToWorld } from '../core/geo'
import type { Key } from '../types'
import { type ClusterEdge, type ClusterNode, type ZoomClusters, zoomClusters } from './index'

interface Item {
  readonly id: Key
  readonly x?: number
  readonly y?: number
}

interface Link {
  readonly id: string
  readonly from: Key
  readonly to: Key
}

function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

function sample(seed: number): { items: Item[]; links: Link[] } {
  const next = random(seed)
  const items: Item[] = []
  const centers = 2 + Math.floor(next() * 5)
  const count = 40 + Math.floor(next() * 260)
  for (let index = 0; index < count; index++) {
    const roll = next()
    if (roll < 0.04) {
      items.push({ id: index })
      continue
    }
    if (roll < 0.1 && items.length > 0) {
      const other = items[Math.floor(next() * items.length)] as Item
      items.push({ id: `n${index}`, x: other.x ?? 0, y: other.y ?? 0 })
      continue
    }
    const center = Math.floor(next() * centers)
    const spread = 10 ** (next() * 3)
    items.push({
      id: index % 3 === 0 ? index : `n${index}`,
      x: center * 900 + (next() - 0.5) * spread,
      y: (center % 2) * 700 + (next() - 0.5) * spread,
    })
  }
  const links: Link[] = []
  const edges = Math.floor(count * (0.5 + next() * 2))
  for (let index = 0; index < edges; index++) {
    const a = items[Math.floor(next() * items.length)] as Item
    const b = next() < 0.02 ? { id: 'missing' } : (items[Math.floor(next() * items.length)] as Item)
    links.push({ id: `e${index}`, from: a.id, to: b.id })
  }
  return { items, links }
}

function shownAt(min: number | null, max: number, zoom: number): boolean {
  return (min === null || zoom > min) && zoom < max
}

function placed(item: Item): boolean {
  return Number.isFinite(item.x) && Number.isFinite(item.y)
}

function probeZooms(result: ZoomClusters, next: () => number): number[] {
  const { levels, finestZoom } = result
  const zooms: number[] = []
  for (let level = 0; level < levels.length; level++) {
    const start = levels[level] as number
    const end = (levels[level + 1] ?? finestZoom) as number
    zooms.push(start * (end / start) ** (0.05 + next() * 0.9))
  }
  if (levels.length > 0) {
    zooms.push((levels[0] as number) / 3, (finestZoom as number) * 3)
  }
  return zooms
}

interface Check {
  represented: number
  close: number
  counts: number
  ranges: number
  members: number
}

function check(
  items: readonly Item[],
  links: readonly Link[],
  result: ZoomClusters,
  radius: number,
  directed: boolean,
  next: () => number,
  faults: Check,
): void {
  const byKey = new Map(items.map((item) => [item.id, item]))
  const linkOf = new Map<Key, Link>()
  for (const link of links) if (!linkOf.has(link.id)) linkOf.set(link.id, link)
  const groupsOf = new Map<Key, ClusterNode[]>()
  for (const group of result.nodes) {
    for (const member of group.members) {
      const list = groupsOf.get(member) ?? []
      list.push(group)
      groupsOf.set(member, list)
    }
  }
  for (const item of items) {
    const spans: [number, number][] = [[result.minZoomOf(item.id) ?? 0, Number.POSITIVE_INFINITY]]
    for (const group of groupsOf.get(item.id) ?? []) spans.push([group.minZoom ?? 0, group.maxZoom])
    spans.sort((a, b) => a[0] - b[0])
    let reach = 0
    for (const [start, end] of spans) {
      if (start !== reach || !(end > start)) faults.ranges++
      reach = end
    }
    if (reach !== Number.POSITIVE_INFINITY) faults.ranges++
    if (!placed(item) && spans.length > 1) faults.ranges++
  }
  for (const zoom of probeZooms(result, next)) {
    const rep = new Map<Key, Key>()
    const points: { x: number; y: number }[] = []
    for (const item of items) {
      if (!placed(item)) {
        rep.set(item.id, item.id)
        continue
      }
      let found = 0
      if (shownAt(result.minZoomOf(item.id), Number.POSITIVE_INFINITY, zoom)) {
        found++
        rep.set(item.id, item.id)
        points.push({ x: item.x as number, y: item.y as number })
      }
      for (const group of groupsOf.get(item.id) ?? []) {
        if (!shownAt(group.minZoom, group.maxZoom, zoom)) continue
        found++
        rep.set(item.id, group.key)
      }
      if (found !== 1) faults.represented++
    }
    for (const group of result.nodes) {
      if (shownAt(group.minZoom, group.maxZoom, zoom)) points.push(group)
    }
    const levels = result.levels
    if (
      levels.length > 0 &&
      zoom >= (levels[0] as number) &&
      zoom < (result.finestZoom as number)
    ) {
      for (let a = 0; a < points.length; a++) {
        for (let b = a + 1; b < points.length; b++) {
          const pa = points[a] as { x: number; y: number }
          const pb = points[b] as { x: number; y: number }
          if (Math.hypot(pa.x - pb.x, pa.y - pb.y) * zoom <= radius) faults.close++
        }
      }
    }
    const pairOf = (a: Key, b: Key): string =>
      directed || String(a) < String(b) ? JSON.stringify([a, b]) : JSON.stringify([b, a])
    const expected = new Map<string, number>()
    const seen = new Set<string>()
    for (const link of links) {
      if (seen.has(link.id)) continue
      seen.add(link.id)
      if (!byKey.has(link.from) || !byKey.has(link.to)) continue
      const a = rep.get(link.from) as Key
      const b = rep.get(link.to) as Key
      if (a === b) continue
      const pair = pairOf(a, b)
      expected.set(pair, (expected.get(pair) ?? 0) + 1)
    }
    const actual = new Map<string, number>()
    for (const link of links) {
      if (!byKey.has(link.from) || !byKey.has(link.to) || link.from === link.to) continue
      if (rep.get(link.from) !== link.from || rep.get(link.to) !== link.to) continue
      const pair = pairOf(link.from, link.to)
      actual.set(pair, (actual.get(pair) ?? 0) + 1)
    }
    for (const edge of result.edges) {
      if (!shownAt(edge.minZoom, edge.maxZoom, zoom)) continue
      const pair = pairOf(edge.source, edge.target)
      actual.set(pair, (actual.get(pair) ?? 0) + edge.count)
      if (edge.members.length !== edge.count) faults.members++
      for (const member of edge.members) {
        const link = linkOf.get(member) as Link
        const own = pairOf(rep.get(link.from) as Key, rep.get(link.to) as Key)
        if (own !== pair) faults.members++
      }
    }
    for (const [pair, count] of expected) if (actual.get(pair) !== count) faults.counts++
    for (const [pair, count] of actual) if (expected.get(pair) !== count) faults.counts++
  }
}

describe('zoomClusters', () => {
  it('represents every node once, keeps elements apart and counts every edge', () => {
    const faults: Check = { represented: 0, close: 0, counts: 0, ranges: 0, members: 0 }
    let groups = 0
    for (let seed = 1; seed <= 60; seed++) {
      const { items, links } = sample(seed)
      const next = random(seed * 7)
      const radius = 20 + next() * 80
      const directed = seed % 3 === 0
      const result = zoomClusters(items, links, {
        source: 'from',
        target: 'to',
        radius,
        directed,
        crossFade: false,
      })
      groups += result.nodes.length
      check(items, links, result, radius, directed, next, faults)
    }
    expect(groups).toBeGreaterThan(100)
    expect(faults).toEqual({ represented: 0, close: 0, counts: 0, ranges: 0, members: 0 })
  })

  it('gives the same result from one run to the next', () => {
    const { items, links } = sample(5)
    const shape = (result: ZoomClusters): string =>
      JSON.stringify({
        nodes: result.nodes.map((group) => [group.key, group.x, group.y, group.members]),
        edges: result.edges.map((edge) => [edge.key, edge.count, edge.members]),
        levels: result.levels,
      })
    const first = shape(zoomClusters(items, links, { source: 'from', target: 'to' }))
    expect(shape(zoomClusters(items, links, { source: 'from', target: 'to' }))).toBe(first)
  })

  it('returns nothing for an empty graph and a single node', () => {
    for (const items of [[], [{ id: 'a', x: 1, y: 2 }]]) {
      const result = zoomClusters(items)
      expect(result.nodes).toEqual([])
      expect(result.edges).toEqual([])
      expect(result.levels).toEqual([])
      expect(result.finestZoom).toBeNull()
      expect(result.minZoomOf('a')).toBeNull()
    }
  })

  it('groups nodes at the same place until the finest level', () => {
    const items: Item[] = [
      ...Array.from({ length: 5 }, (_, index) => ({ id: `s${index}`, x: 10, y: 10 })),
      { id: 'near', x: 13, y: 10 },
      { id: 'far', x: 4000, y: 10 },
    ]
    const result = zoomClusters(items, { crossFade: false })
    const stack = result.nodes.find((group) => group.count === 5) as ClusterNode
    expect(stack.members).toEqual(['s0', 's1', 's2', 's3', 's4'])
    expect(stack.maxZoom).toBe(result.finestZoom)
    expect(result.minZoomOf('s3')).toBe(result.finestZoom)
    expect(result.minZoomOf('near')).toBe(stack.minZoom)
    expect(result.minZoomOf('far')).not.toBeNull()
    expect(stack.x).toBe(10)
  })

  it('groups nodes at the same place up to a given finestZoom', () => {
    const items = Array.from({ length: 3 }, (_, index) => ({ id: index, x: 0, y: 0 }))
    const result = zoomClusters(items, { coarsestZoom: 1, finestZoom: 16, crossFade: false })
    expect(result.levels).toEqual([1, 2, 4, 8])
    expect(result.nodes).toHaveLength(1)
    expect(result.nodes[0]).toMatchObject({ count: 3, minZoom: null, maxZoom: 16 })
  })

  it('keeps the two directions apart on demand', () => {
    const items: Item[] = [
      { id: 'a1', x: 0, y: 0 },
      { id: 'a2', x: 2, y: 0 },
      { id: 'b1', x: 1000, y: 0 },
      { id: 'b2', x: 1002, y: 0 },
    ]
    const links: Link[] = [
      { id: 'e1', from: 'a1', to: 'b1' },
      { id: 'e2', from: 'a2', to: 'b2' },
      { id: 'e3', from: 'b1', to: 'a2' },
    ]
    const options = { source: 'from', target: 'to', coarsestZoom: 0.05, finestZoom: 1 } as const
    const merged = (directed: boolean): ClusterEdge[] =>
      zoomClusters(items, links, { ...options, directed }).edges.filter(
        (edge) => edge.minZoom !== null && edge.count > 0,
      )
    const together = merged(false)
    expect(together).toHaveLength(1)
    expect(together[0]?.members).toEqual(['e1', 'e2', 'e3'])
    const apart = merged(true)
    expect(apart.map((edge) => edge.members)).toEqual([['e1', 'e2'], ['e3']])
    expect(apart[0]?.source).toBe(apart[1]?.target)
  })

  it('does not group across the antimeridian', () => {
    const places = [
      { id: 'west', longitude: 179.9, latitude: 10 },
      { id: 'east', longitude: -179.9, latitude: 10 },
      { id: 'near', longitude: 179.8, latitude: 10 },
    ]
    const result = zoomClusters(places, {
      longitude: 'longitude',
      latitude: 'latitude',
      coarsestZoom: 1,
      finestZoom: 1024,
    })
    for (const group of result.nodes) {
      expect(group.members.includes('west') && group.members.includes('east')).toBe(false)
    }
    const pair = result.nodes.find((group) => group.members.includes('west')) as ClusterNode
    expect(pair.members).toEqual(['west', 'near'])
    const west = geoToWorld({ longitude: 179.9, latitude: 10 })
    const near = geoToWorld({ longitude: 179.8, latitude: 10 })
    expect(pair.x).toBeCloseTo((west.x + near.x) / 2, 9)
    expect(pair.longitude).toBeCloseTo(179.85, 9)
    expect(pair.latitude).toBeCloseTo(10, 9)
  })

  it('never meets a key of the data', () => {
    const { items, links } = sample(11)
    const result = zoomClusters(items, links, { source: 'from', target: 'to' })
    const keys = new Set<Key>(items.map((item) => item.id))
    expect(result.nodes.some((group) => keys.has(group.key))).toBe(false)
    const edgeKeys = new Set<Key>(links.map((link) => link.id))
    expect(result.edges.some((edge) => edgeKeys.has(edge.key))).toBe(false)
    expect(new Set(result.nodes.map((group) => group.key)).size).toBe(result.nodes.length)
    expect(new Set(result.edges.map((edge) => edge.key)).size).toBe(result.edges.length)
  })

  it('widens the ranges to cross-fade by default', () => {
    const { items } = sample(3)
    const plain = zoomClusters(items, { crossFade: false })
    const crossed = zoomClusters(items)
    expect(zoomClusters(items, { crossFade: true }).nodes).toEqual(crossed.nodes)
    const fade = 2 ** 0.25
    plain.nodes.forEach((group, index) => {
      const other = crossed.nodes[index] as ClusterNode
      expect(other.maxZoom).toBeCloseTo(group.maxZoom * fade, 12)
      expect(other.minZoom).toBe(group.minZoom === null ? null : group.minZoom / fade)
    })
    expect(crossed.levels).toEqual(plain.levels)
  })

  it('refuses invalid options', () => {
    expect(() => zoomClusters([], { radius: 0 })).toThrow(RangeError)
    expect(() => zoomClusters([], { coarsestZoom: Number.NaN })).toThrow(RangeError)
    expect(() => zoomClusters([], { coarsestZoom: 4, finestZoom: 2 })).toThrow(RangeError)
    // @ts-expect-error
    expect(() => zoomClusters([], { crossFade: 'yes' })).toThrow(TypeError)
  })

  it('reads the options from the items', () => {
    const links: Link[] = []
    // @ts-expect-error
    zoomClusters([{ id: 'a', x: 1, y: 1 }], links, { source: 'missing', target: 'to' })
  })
})
