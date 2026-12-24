import { createCollection, localOnlyCollectionOptions } from '@tanstack/db'
import { describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { createPathFinder } from '../paths'
import type { Key, PathFinder } from '../types'
import { type CommunitiesOptions, communities, type GraphCommunities } from './index'

interface Item {
  readonly id: string
  readonly off?: boolean
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly w?: number | null | undefined
}

function finder(items: readonly Item[], links: readonly Link[]) {
  return createPathFinder(
    defineGraph({
      marks: [nodes<Item>(items), edges<Link>(links, { source: 'from', target: 'to' })],
    }),
  )
}

function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

function itemsOf(count: number): Item[] {
  return Array.from({ length: count }, (_, at) => ({ id: `n${at}` }))
}

function linked(pairs: readonly (readonly [number, number, number?])[]): Link[] {
  return pairs.map(([a, b, w], at) => ({ id: `e${at}`, from: `n${a}`, to: `n${b}`, w }))
}

function num(key: Key): number {
  return Number(String(key).slice(1))
}

function matrixOf(count: number, links: readonly Link[], weighted: boolean): number[][] {
  const matrix = Array.from({ length: count }, () => new Array<number>(count).fill(0))
  for (const link of links) {
    const a = num(link.from)
    const b = num(link.to)
    if (a === b || a >= count || b >= count) continue
    const w = weighted ? link.w : 1
    if (typeof w !== 'number' || !Number.isFinite(w)) continue
    for (const [u, v] of [
      [a, b],
      [b, a],
    ] as const) {
      const row = matrix[u] as number[]
      row[v] = (row[v] ?? 0) + w
    }
  }
  return matrix
}

function modularity(matrix: number[][], partOf: readonly number[], resolution: number): number {
  const degree = matrix.map((row) => row.reduce((sum, w) => sum + w, 0))
  const total = degree.reduce((sum, k) => sum + k, 0)
  if (total === 0) return 0
  let value = 0
  for (let u = 0; u < matrix.length; u++) {
    for (let v = 0; v < matrix.length; v++) {
      if (partOf[u] !== partOf[v]) continue
      const expected = ((degree[u] ?? 0) * (degree[v] ?? 0)) / total
      value += ((matrix[u]?.[v] ?? 0) - resolution * expected) / total
    }
  }
  return value
}

function bestModularity(matrix: number[][], resolution: number): number {
  const partOf = new Array<number>(matrix.length).fill(0)
  let best = Number.NEGATIVE_INFINITY
  const divide = (at: number, used: number): void => {
    if (at === matrix.length) {
      best = Math.max(best, modularity(matrix, partOf, resolution))
      return
    }
    for (let c = 0; c <= used; c++) {
      partOf[at] = c
      divide(at + 1, Math.max(used, c + 1))
    }
  }
  divide(0, 0)
  return best
}

function joined(matrix: number[][], group: readonly number[]): boolean {
  const seen = new Set(group.slice(0, 1))
  for (const u of seen) for (const v of group) if ((matrix[u]?.[v] ?? 0) > 0) seen.add(v)
  return seen.size === group.length
}

function randomLinks(count: number, edgeCount: number, next: () => number, weighted: boolean) {
  const clusters = 1 + Math.floor(count / 6)
  return linked(
    Array.from({ length: edgeCount }, () => {
      const a = Math.floor(next() * count)
      const near = (a % clusters) + clusters * Math.floor((next() * count) / clusters)
      const b = next() < 0.7 && near < count ? near : Math.floor(next() * count)
      const w = Math.round(next() * 40) / 10
      return weighted ? ([a, b, w] as const) : ([a, b] as const)
    }),
  )
}

function problems(
  count: number,
  matrix: number[][],
  found: GraphCommunities,
  resolution: number,
): string {
  const partOf = Array.from({ length: count }, (_, at) => found.of(`n${at}`))
  const listed = found.groups.flat()
  if (found.count !== found.groups.length) return 'count'
  if (listed.length !== count || new Set(listed).size !== count) return 'groups miss nodes'
  if (found.groups.some((group) => group.length === 0)) return 'empty group'
  if (found.groups.some((group, at) => group.some((key) => found.of(key) !== at))) return 'of'
  if (Math.abs(found.modularity - modularity(matrix, partOf, resolution)) > 1e-9) {
    return `modularity ${found.modularity} vs ${modularity(matrix, partOf, resolution)}`
  }
  if (!found.groups.every((group) => joined(matrix, group.map(num)))) return 'split community'
  return ''
}

const twoTriangles = [
  [0, 1],
  [1, 2],
  [2, 0],
  [3, 4],
  [4, 5],
  [5, 3],
  [2, 3],
] as const

const club =
  '1-2 1-3 2-3 1-4 2-4 3-4 1-5 1-6 1-7 5-7 6-7 1-8 2-8 3-8 4-8 1-9 3-9 3-10 1-11 5-11 6-11 1-12 1-13 4-13 1-14 2-14 3-14 4-14 6-17 7-17 1-18 2-18 1-20 2-20 1-22 2-22 24-26 25-26 3-28 24-28 25-28 3-29 24-30 27-30 2-31 9-31 1-32 25-32 26-32 29-32 3-33 9-33 15-33 16-33 19-33 21-33 23-33 24-33 30-33 31-33 32-33 9-34 10-34 14-34 15-34 16-34 19-34 20-34 21-34 23-34 24-34 27-34 28-34 29-34 30-34 31-34 32-34 33-34'

describe('communities on random graphs', () => {
  it('comes close to the best division of every small graph, and never above it', () => {
    let failures = 0
    let first = ''
    let missed = 0
    let exact = 0
    for (let run = 0; run < 150; run++) {
      const next = random(300000 + run)
      const count = 2 + Math.floor(next() * 6)
      const weighted = run % 2 === 1
      const resolution = [1, 1, 0.5, 2][run % 4] as number
      const links = randomLinks(count, 1 + Math.floor(next() * count * 2), next, weighted)
      const paths = finder(itemsOf(count), links)
      const found = communities(paths, { resolution, weight: weighted ? 'w' : undefined })
      const matrix = matrixOf(count, links, weighted)
      const best = bestModularity(matrix, resolution)
      const problem = problems(count, matrix, found, resolution)
      paths.destroy()
      if (problem !== '' || found.modularity > best + 1e-9) {
        failures++
        if (first === '') first = `run ${run}: ${problem} ${found.modularity} vs ${best}`
      }
      missed = Math.max(missed, best - found.modularity)
      if (best - found.modularity < 1e-9) exact++
    }
    expect([failures, first]).toEqual([0, ''])
    expect(missed).toBeLessThan(0.05)
    expect(exact).toBeGreaterThan(140)
  })

  it('keeps every community in one piece, from scratch or from an earlier result', () => {
    let failures = 0
    let first = ''
    for (let run = 0; run < 300; run++) {
      const next = random(500000 + run)
      const count = 10 + Math.floor(next() * 70)
      const weighted = run % 2 === 1
      const resolution = [1, 0.3, 3][run % 3] as number
      const options = { resolution, weight: weighted ? ('w' as const) : undefined }
      const links = randomLinks(count, Math.floor(next() * count * 3), next, weighted)
      const paths = finder(itemsOf(count), links)
      const found = communities(paths, options)
      const fewer = links.filter(() => next() < 0.8)
      const later = finder(itemsOf(count), fewer)
      const kept = communities(later, { ...options, previous: found })
      const problem =
        problems(count, matrixOf(count, links, weighted), found, resolution) ||
        problems(count, matrixOf(count, fewer, weighted), kept, resolution)
      paths.destroy()
      later.destroy()
      if (problem === '') continue
      failures++
      if (first === '') first = `run ${run}: ${problem}`
    }
    expect([failures, first]).toEqual([0, ''])
  })

  it('finds planted communities again', () => {
    const next = random(77)
    const links: (readonly [number, number])[] = []
    for (let a = 0; a < 200; a++) {
      for (let each = 0; each < 6; each++) {
        const inside = (a % 10) + 10 * Math.floor(next() * 20)
        links.push([a, next() < 0.9 ? inside : Math.floor(next() * 200)])
      }
    }
    const paths = finder(itemsOf(200), linked(links))
    const found = communities(paths)
    expect(found.groups.map((group) => new Set(group.map((key) => num(key) % 10)).size)).toEqual(
      new Array(10).fill(1),
    )
    paths.destroy()
  })
})

describe('communities on explicit graphs', () => {
  it('splits two triangles joined by one edge', () => {
    const paths = finder(itemsOf(6), linked(twoTriangles))
    const found = communities(paths)
    expect(found.count).toBe(2)
    expect(found.groups).toEqual([
      ['n0', 'n1', 'n2'],
      ['n3', 'n4', 'n5'],
    ])
    expect([found.of('n1'), found.of('n5'), found.of('zz')]).toEqual([0, 1, -1])
    expect(found.modularity).toBeCloseTo(6 / 7 - 0.5, 12)
    paths.destroy()
  })

  it('reaches the best known division of the karate club graph', () => {
    const paths = finder(
      Array.from({ length: 34 }, (_, at) => ({ id: `n${at + 1}` })),
      club.split(' ').map((pair) => {
        const [from, to] = pair.split('-')
        return { id: pair, from: `n${from}`, to: `n${to}` }
      }),
    )
    const found = communities(paths)
    expect(found.count).toBe(4)
    expect(found.modularity).toBeCloseTo(0.4198, 4)
    paths.destroy()
  })

  it('leaves a node without an edge alone, and empties on a graph without nodes', () => {
    const alone = finder(itemsOf(3), linked([[1, 2]]))
    expect(communities(alone).groups).toEqual([['n1', 'n2'], ['n0']])
    const bare = finder(itemsOf(2), [])
    expect([communities(bare).groups, communities(bare).modularity]).toEqual([[['n0'], ['n1']], 0])
    const empty = finder([], [])
    const found = communities(empty)
    expect([found.count, found.groups, found.modularity, found.of('n0')]).toEqual([0, [], 0, -1])
    for (const paths of [alone, bare, empty]) paths.destroy()
  })

  it('ignores the direction and the loops, and adds up parallel edges', () => {
    const plain = finder(itemsOf(6), linked(twoTriangles))
    const turned = finder(
      itemsOf(6),
      linked([
        ...twoTriangles.map(([a, b], at) => (at % 2 ? ([b, a] as const) : ([a, b] as const))),
        [0, 0],
      ]),
    )
    expect(communities(turned).groups).toEqual(communities(plain).groups)
    expect(communities(turned).modularity).toBe(communities(plain).modularity)
    const path = [
      [0, 1],
      [1, 2],
      [2, 3],
    ] as const
    const doubled = finder(itemsOf(4), linked([...path, [1, 2], [1, 2], [1, 2]]))
    const weighted = finder(
      itemsOf(4),
      linked([
        [0, 1, 1],
        [1, 2, 4],
        [2, 3, 1],
      ]),
    )
    expect(communities(doubled).groups).toEqual(communities(weighted, { weight: 'w' }).groups)
    expect(communities(doubled).modularity).toBe(communities(weighted, { weight: 'w' }).modularity)
    for (const paths of [plain, turned, doubled, weighted]) paths.destroy()
  })

  it('weighs edges, and leaves out those that weigh nothing or have no usable weight', () => {
    const paths = finder(itemsOf(4), [
      ...linked([
        [0, 1, 1],
        [1, 2, 9],
        [2, 3, 1],
        [3, 0, 9],
      ]),
      { id: 'none', from: 'n0', to: 'n1', w: null },
      { id: 'endless', from: 'n0', to: 'n1', w: Number.POSITIVE_INFINITY },
      { id: 'zero', from: 'n0', to: 'n2', w: 0 },
    ])
    const found = communities(paths, { weight: 'w' })
    expect(found.groups).toEqual([
      ['n0', 'n3'],
      ['n1', 'n2'],
    ])
    expect(communities(paths, { weight: (link) => link.w }).groups).toEqual(found.groups)
    const nothing = finder(itemsOf(2), linked([[0, 1, 0]]))
    expect(communities(nothing, { weight: 'w' }).count).toBe(2)
    paths.destroy()
    nothing.destroy()
  })

  it('does not depend on the unit of the weights', () => {
    const next = random(5)
    const links = randomLinks(60, 150, next, true)
    const base = finder(itemsOf(60), links)
    const found = communities(base, { weight: 'w' })
    base.destroy()
    for (const unit of [2 ** -60, 2 ** 60]) {
      const paths = finder(itemsOf(60), links)
      const scaled = communities(paths, { weight: (link) => (link.w ?? 0) * unit })
      expect(scaled.groups).toEqual(found.groups)
      expect(scaled.modularity).toBeCloseTo(found.modularity, 12)
      paths.destroy()
    }
  })

  it('gives more communities at a higher resolution', () => {
    const next = random(12)
    const paths = finder(itemsOf(120), randomLinks(120, 400, next, false))
    const counts = [0.2, 1, 5].map((resolution) => communities(paths, { resolution }).count)
    expect(counts[0]).toBeLessThan(counts[1] as number)
    expect(counts[1]).toBeLessThan(counts[2] as number)
    paths.destroy()
  })

  it('keeps to the nodes and edges the options keep', () => {
    const items = itemsOf(6).map((item) => ({ ...item, off: item.id === 'n5' }))
    const paths = finder(items, linked(twoTriangles))
    const found = communities(paths, { nodes: (item) => !item.off })
    expect(found.groups).toEqual([
      ['n0', 'n1', 'n2'],
      ['n3', 'n4'],
    ])
    expect(found.of('n5')).toBe(-1)
    expect(communities(paths, { edges: (_link, key) => key === 'e6' }).groups[0]).toEqual([
      'n2',
      'n3',
    ])
    paths.destroy()
  })

  it('handles a chain of 200 000 nodes', () => {
    const count = 200000
    const links = Array.from({ length: count - 1 }, (_, at) => [at, at + 1] as const)
    const paths = finder(itemsOf(count), linked(links))
    const found = communities(paths)
    expect(found.modularity).toBeGreaterThan(0.98)
    expect(found.count).toBeLessThan(count / 10)
    paths.destroy()
  })

  it('refuses a bad target, weight and resolution', () => {
    const paths = finder(itemsOf(2), linked([[0, 1, -1]]))
    expect(() => communities({} as unknown as PathFinder)).toThrow(TypeError)
    expect(() => communities(paths, { weight: 'w' })).toThrow('communities: an edge weight')
    for (const resolution of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => communities(paths, { resolution })).toThrow(RangeError)
    }
    paths.destroy()
  })
})

describe('communities from an earlier result', () => {
  const separate = (sizes: readonly number[]) => {
    const pairs: (readonly [number, number])[] = []
    let at = 0
    for (const size of sizes) {
      for (let a = 0; a < size; a++) {
        for (let b = a + 1; b < size; b++) pairs.push([at + a, at + b])
      }
      at += size
    }
    return finder(itemsOf(at), linked(pairs))
  }

  it('keeps the index of each community when their sizes change order', () => {
    const before = finder(
      ['a1', 'a2', 'a3', 'b1', 'b2'].map((id) => ({ id })),
      [
        { id: '1', from: 'a1', to: 'a2' },
        { id: '2', from: 'a2', to: 'a3' },
        { id: '3', from: 'b1', to: 'b2' },
      ],
    )
    const after = finder(
      ['a1', 'a2', 'a3', 'b1', 'b2', 'b3', 'b4', 'c1', 'c2'].map((id) => ({ id })),
      [
        { id: '1', from: 'a1', to: 'a2' },
        { id: '2', from: 'a2', to: 'a3' },
        { id: '3', from: 'b1', to: 'b2' },
        { id: '4', from: 'b1', to: 'b3' },
        { id: '5', from: 'b1', to: 'b4' },
        { id: '6', from: 'c1', to: 'c2' },
      ],
    )
    const previous = communities(before)
    before.destroy()
    expect(communities(after).of('b1')).toBe(0)
    const found = communities(after, { previous })
    expect(found.groups).toEqual([
      ['a1', 'a2', 'a3'],
      ['b1', 'b2', 'b3', 'b4'],
      ['c1', 'c2'],
    ])
    expect(['a1', 'b3', 'c2'].map((key) => found.of(key))).toEqual([0, 1, 2])
    after.destroy()
  })

  it('leaves no empty place when communities are gone', () => {
    const before = separate([5, 4, 3, 2])
    const previous = communities(before)
    expect(previous.groups.map((group) => group.length)).toEqual([5, 4, 3, 2])
    const found = communities(before, {
      previous,
      nodes: (_item, key) => num(key) >= 5 && (num(key) < 9 || num(key) >= 12),
    })
    expect(found.groups).toEqual([
      ['n12', 'n13'],
      ['n5', 'n6', 'n7', 'n8'],
    ])
    before.destroy()
  })

  it('moves fewer nodes than a fresh call after a small change', () => {
    const next = random(21)
    const links = randomLinks(600, 1500, next, false)
    const first = finder(itemsOf(600), links.slice(15))
    const previous = communities(first)
    const later = finder(itemsOf(600), links)
    const moved = (found: GraphCommunities) =>
      itemsOf(600).filter(({ id }) => found.of(id) !== previous.of(id)).length
    const kept = communities(later, { previous })
    const fresh = communities(later)
    expect(moved(kept)).toBeLessThan(moved(fresh) / 2)
    expect(kept.modularity).toBeGreaterThan(fresh.modularity - 0.01)
    first.destroy()
    later.destroy()
  })
})

describe('the result of communities', () => {
  it('is one frozen object while nothing changes, also when it is given back', () => {
    const collection = createCollection(
      localOnlyCollectionOptions<Link>({
        getKey: (each) => each.id,
        initialData: linked(twoTriangles),
      }),
    )
    const paths = createPathFinder({
      marks: [nodes<Item>(itemsOf(7)), edges(collection, { source: 'from', target: 'to' })],
    })
    const read = (options?: CommunitiesOptions) => communities(paths, options)
    const found = read()
    expect(read()).toBe(found)
    expect(read({ previous: found })).toBe(found)
    expect(read({ resolution: 1 })).not.toBe(found)
    expect([found, found.groups, found.groups[0]].every(Object.isFrozen)).toBe(true)
    collection.insert({ id: 'last', from: 'n5', to: 'n6' })
    const later = read({ previous: found })
    expect(later).not.toBe(found)
    expect(later.of('n6')).toBe(1)
    expect(read({ previous: found })).toBe(later)
    expect(read({ previous: later })).toBe(later)
    expect(read()).not.toBe(later)
    paths.destroy()
    const none = communities(paths)
    expect([none.count, none.modularity, none.of('n0'), Object.isFrozen(none)]).toEqual([
      0,
      0,
      -1,
      true,
    ])
    expect(communities(paths)).toBe(none)
    expect(found.groups[0]).toEqual(['n0', 'n1', 'n2'])
  })

  it('is the same on two graphs with the same data', () => {
    const links = randomLinks(300, 900, random(8), false)
    const one = finder(itemsOf(300), links)
    const two = finder(itemsOf(300), links)
    expect(communities(two).groups).toEqual(communities(one).groups)
    one.destroy()
    two.destroy()
  })
})
