import { createCollection, localOnlyCollectionOptions } from '@tanstack/db'
import { describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { createPathFinder } from '../paths'
import type { Key, PathFinder } from '../types'
import { communities, components, cores, nodeRank } from './index'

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

function num(key: Key): number {
  return Number(String(key).slice(1))
}

function usable(link: Link): boolean {
  return typeof link.w === 'number' && Number.isFinite(link.w) && link.w >= 0
}

function outEdges(links: readonly Link[], count: number, weighted: boolean): number[][] {
  const out: number[][] = Array.from({ length: count }, () => [])
  for (const link of links) {
    const a = num(link.from)
    const b = num(link.to)
    if (a < 0 || a >= count || b < 0 || b >= count) continue
    if (weighted && !usable(link)) continue
    out[a]?.push(b)
  }
  return out
}

function groupsOf(members: number[][]): string {
  return members
    .map((group) => [...group].sort((a, b) => a - b))
    .sort((a, b) => b.length - a.length || (a[0] ?? 0) - (b[0] ?? 0))
    .map((group) => group.join('.'))
    .join(' ')
}

function weakOracle(count: number, links: readonly Link[]): string {
  const adj: number[][] = Array.from({ length: count }, () => [])
  for (const link of links) {
    const a = num(link.from)
    const b = num(link.to)
    if (a < 0 || a >= count || b < 0 || b >= count || a === b) continue
    adj[a]?.push(b)
    adj[b]?.push(a)
  }
  const seen = new Array<boolean>(count).fill(false)
  const groups: number[][] = []
  for (let start = 0; start < count; start++) {
    if (seen[start]) continue
    seen[start] = true
    const group: number[] = []
    const queue = [start]
    for (let head = 0; head < queue.length; head++) {
      const u = queue[head] as number
      group.push(u)
      for (const v of adj[u] ?? []) {
        if (seen[v]) continue
        seen[v] = true
        queue.push(v)
      }
    }
    groups.push(group)
  }
  return groupsOf(groups)
}

function reachFrom(count: number, out: readonly number[][], start: number): boolean[] {
  const seen = new Array<boolean>(count).fill(false)
  seen[start] = true
  const queue = [start]
  for (let head = 0; head < queue.length; head++) {
    for (const v of out[queue[head] as number] ?? []) {
      if (seen[v]) continue
      seen[v] = true
      queue.push(v)
    }
  }
  return seen
}

function strongOracle(count: number, links: readonly Link[]): string {
  const out = outEdges(links, count, false)
  const reach: boolean[][] = []
  for (let u = 0; u < count; u++) reach.push(reachFrom(count, out, u))
  const taken = new Array<boolean>(count).fill(false)
  const groups: number[][] = []
  for (let s = 0; s < count; s++) {
    if (taken[s]) continue
    const group: number[] = []
    for (let v = 0; v < count; v++) {
      if (!taken[v] && reach[s]?.[v] && reach[v]?.[s]) {
        taken[v] = true
        group.push(v)
      }
    }
    groups.push(group)
  }
  return groupsOf(groups)
}

function degreeWithin(count: number, links: readonly Link[], alive: boolean[]): number[] {
  const deg = new Array<number>(count).fill(0)
  for (const link of links) {
    const a = num(link.from)
    const b = num(link.to)
    if (a < 0 || a >= count || b < 0 || b >= count || a === b) continue
    if (!alive[a] || !alive[b]) continue
    deg[a] = (deg[a] ?? 0) + 1
    deg[b] = (deg[b] ?? 0) + 1
  }
  return deg
}

function coresOracle(count: number, links: readonly Link[]): number[] {
  const core = new Array<number>(count).fill(0)
  for (let k = 1; k <= count; k++) {
    const alive = new Array<boolean>(count).fill(true)
    for (;;) {
      const deg = degreeWithin(count, links, alive)
      let cut = false
      for (let v = 0; v < count; v++) {
        if (alive[v] && (deg[v] ?? 0) < k) {
          alive[v] = false
          cut = true
        }
      }
      if (!cut) break
    }
    for (let v = 0; v < count; v++) if (alive[v]) core[v] = k
  }
  return core
}

function rankOracle(
  count: number,
  links: readonly Link[],
  direction: 'forward' | 'backward' | 'both',
  weighted: boolean,
  damping: number,
): Float64Array {
  const exits: { to: number; w: number }[][] = Array.from({ length: count }, () => [])
  const weight = (link: Link): number => (weighted ? (link.w as number) : 1)
  for (const link of links) {
    const a = num(link.from)
    const b = num(link.to)
    if (a < 0 || a >= count || b < 0 || b >= count) continue
    if (weighted && !usable(link)) continue
    if (direction !== 'backward') exits[a]?.push({ to: b, w: weight(link) })
    if (direction === 'backward' || (direction === 'both' && a !== b)) {
      exits[b]?.push({ to: a, w: weight(link) })
    }
  }
  const rank = new Float64Array(count)
  const next = new Float64Array(count)
  if (count === 0) return rank
  rank.fill(1 / count)
  for (let step = 0; step < 100000; step++) {
    next.fill(0)
    let dangling = 0
    for (let u = 0; u < count; u++) {
      const value = rank[u] ?? 0
      if (value === 0) continue
      const list = exits[u] ?? []
      let total = 0
      for (const exit of list) total += exit.w
      if (total === 0) {
        dangling += value
        continue
      }
      for (const exit of list) {
        next[exit.to] = (next[exit.to] ?? 0) + (value * exit.w) / total
      }
    }
    const carry = (damping * dangling + (1 - damping)) / count
    let diff = 0
    for (let v = 0; v < count; v++) {
      const value = damping * (next[v] ?? 0) + carry
      diff += Math.abs(value - (rank[v] ?? 0))
      next[v] = value
    }
    rank.set(next)
    if (diff <= 1e-12) break
  }
  return rank
}

function compareGroups(found: readonly (readonly Key[])[], oracle: string): boolean {
  return groupsOf(found.map((group) => group.map((key) => num(key)))) === oracle
}

describe('components, cores and node rank on random graphs', () => {
  it('finds the same weak components as a breadth-first search', () => {
    let mismatches = 0
    let first = ''
    for (let run = 0; run < 300; run++) {
      const next = random(9000 + run)
      const count = 1 + Math.floor(next() * 14)
      const items: Item[] = Array.from({ length: count }, (_, at) => ({ id: `n${at}` }))
      const links: Link[] = []
      const edgeCount = Math.floor(next() * count * 2)
      for (let at = 0; at < edgeCount; at++) {
        const a = Math.floor(next() * count)
        const missing = next() < 0.1
        const b = missing ? count + at : Math.floor(next() * count)
        links.push({ id: `e${at}`, from: `n${a}`, to: `n${b}` })
      }
      const paths = finder(items, links)
      const found = components(paths)
      const oracle = weakOracle(count, links)
      if (!compareGroups(found.groups, oracle) || found.count !== found.groups.length) {
        mismatches++
        if (first === '') first = `run ${run}: ${found.groups} vs ${oracle}`
      }
      for (let v = 0; v < count; v++) {
        if (found.of(`n${v}`) < 0 || found.of(`n${v}`) >= found.count) {
          mismatches++
          if (first === '') first = `run ${run}: of n${v} out of range`
        }
      }
      paths.destroy()
    }
    expect([mismatches, first]).toEqual([0, ''])
  })

  it('finds the same strongly connected components as a reachability matrix', () => {
    let mismatches = 0
    let first = ''
    for (let run = 0; run < 300; run++) {
      const next = random(40000 + run)
      const count = 1 + Math.floor(next() * 14)
      const items: Item[] = Array.from({ length: count }, (_, at) => ({ id: `n${at}` }))
      const links: Link[] = []
      const edgeCount = Math.floor(next() * count * 2)
      for (let at = 0; at < edgeCount; at++) {
        const a = Math.floor(next() * count)
        const missing = next() < 0.1
        const b = missing ? count + at : Math.floor(next() * count)
        links.push({ id: `e${at}`, from: `n${a}`, to: `n${b}` })
      }
      const paths = finder(items, links)
      const found = components(paths, { direction: 'forward' })
      const oracle = strongOracle(count, links)
      if (!compareGroups(found.groups, oracle) || found.count !== found.groups.length) {
        mismatches++
        if (first === '') first = `run ${run}: ${found.groups} vs ${oracle}`
      }
      paths.destroy()
    }
    expect([mismatches, first]).toEqual([0, ''])
  })

  it('finds the same core numbers as a naive peeling', () => {
    let mismatches = 0
    let first = ''
    for (let run = 0; run < 300; run++) {
      const next = random(70000 + run)
      const count = 1 + Math.floor(next() * 14)
      const items: Item[] = Array.from({ length: count }, (_, at) => ({ id: `n${at}` }))
      const links: Link[] = []
      const edgeCount = Math.floor(next() * count * 2)
      for (let at = 0; at < edgeCount; at++) {
        const a = Math.floor(next() * count)
        const missing = next() < 0.1
        const b = missing ? count + at : Math.floor(next() * count)
        links.push({ id: `e${at}`, from: `n${a}`, to: `n${b}` })
      }
      const paths = finder(items, links)
      const found = cores(paths)
      const oracle = coresOracle(count, links)
      for (let v = 0; v < count; v++) {
        if (found.of(`n${v}`) !== (oracle[v] ?? 0)) {
          mismatches++
          if (first === '') first = `run ${run}: n${v} ${found.of(`n${v}`)} vs ${oracle[v]}`
        }
      }
      const max = Math.max(...oracle)
      if (found.max !== max) {
        mismatches++
        if (first === '') first = `run ${run}: max ${found.max} vs ${max}`
      }
      for (const k of [1, 2, 3]) {
        const expected = oracle.filter((value) => value >= k).length
        if (found.keys(k).length !== expected) {
          mismatches++
          if (first === '') first = `run ${run}: keys(${k}) ${found.keys(k).length} vs ${expected}`
        }
      }
      paths.destroy()
    }
    expect([mismatches, first]).toEqual([0, ''])
  })

  it('matches a dense power iteration for the node rank', () => {
    let mismatches = 0
    let first = ''
    const directions = ['forward', 'backward', 'both'] as const
    for (let run = 0; run < 200; run++) {
      const next = random(120000 + run)
      const count = 1 + Math.floor(next() * 14)
      const items: Item[] = Array.from({ length: count }, (_, at) => ({ id: `n${at}` }))
      const links: Link[] = []
      const edgeCount = Math.floor(next() * count * 2)
      const weighted = next() < 0.5
      for (let at = 0; at < edgeCount; at++) {
        const a = Math.floor(next() * count)
        const missing = next() < 0.1
        const b = missing ? count + at : Math.floor(next() * count)
        const roll = next()
        const w = !weighted
          ? undefined
          : roll < 0.15
            ? null
            : roll < 0.25
              ? Number.POSITIVE_INFINITY
              : Math.round(next() * 30) / 10
        links.push({ id: `e${at}`, from: `n${a}`, to: `n${b}`, w })
      }
      const paths = finder(items, links)
      const direction = directions[run % 3] as 'forward' | 'backward' | 'both'
      const found = nodeRank(paths, {
        direction,
        weight: weighted ? 'w' : undefined,
        tolerance: 1e-12,
        maxIterations: 100000,
      })
      const oracle = rankOracle(count, links, direction, weighted, 0.85)
      let total = 0
      for (let v = 0; v < count; v++) {
        const value = found.of(`n${v}`)
        total += value
        if (Math.abs(value - (oracle[v] ?? 0)) > 1e-6) {
          mismatches++
          if (first === '') first = `run ${run}: n${v} ${value} vs ${oracle[v]}`
        }
      }
      if (Math.abs(total - 1) > 1e-6) {
        mismatches++
        if (first === '') first = `run ${run}: sum ${total}`
      }
      if (!found.converged) {
        mismatches++
        if (first === '') first = `run ${run}: not converged`
      }
      paths.destroy()
    }
    expect([mismatches, first]).toEqual([0, ''])
  })
})

describe('components, cores and node rank on explicit graphs', () => {
  it('empties on a graph without nodes', () => {
    const paths = finder([], [])
    const found = components(paths)
    expect([found.count, found.groups, found.of('n0')]).toEqual([0, [], -1])
    const k = cores(paths)
    expect([k.max, k.of('n0'), k.keys(0), k.keys(1)]).toEqual([0, -1, [], []])
    const rank = nodeRank(paths)
    expect([rank.of('n0'), rank.top(3), rank.iterations, rank.converged]).toEqual([0, [], 0, true])
    paths.destroy()
  })

  it('handles a single node', () => {
    const paths = finder([{ id: 'a' }], [])
    expect(components(paths).groups).toEqual([['a']])
    expect(cores(paths).max).toBe(0)
    expect(cores(paths).keys(0)).toEqual(['a'])
    expect(cores(paths).keys(1)).toEqual([])
    const rank = nodeRank(paths)
    expect([rank.of('a'), rank.top(1), rank.iterations, rank.converged]).toEqual([
      1,
      ['a'],
      1,
      true,
    ])
    paths.destroy()
  })

  it('walks a chain of 500 000 nodes without running out of stack', () => {
    const count = 500000
    const items: Item[] = Array.from({ length: count }, (_, at) => ({ id: `n${at}` }))
    const links: Link[] = []
    for (let at = 0; at + 1 < count; at++)
      links.push({ id: `e${at}`, from: `n${at}`, to: `n${at + 1}` })
    const paths = finder(items, links)
    expect(components(paths).count).toBe(1)
    expect(components(paths, { direction: 'forward' }).count).toBe(count)
    expect(cores(paths).max).toBe(1)
    expect(cores(paths).keys(2)).toEqual([])
    const rank = nodeRank(paths, { maxIterations: 5 })
    expect(rank.iterations).toBe(5)
    expect(rank.of('n0')).toBeGreaterThan(0)
    paths.destroy()
  })

  it('ignores loops and counts parallel edges twice', () => {
    const paths = finder(
      [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
      [
        { id: 'loop', from: 'a', to: 'a' },
        { id: 'ab1', from: 'a', to: 'b' },
        { id: 'ab2', from: 'a', to: 'b' },
        { id: 'bc', from: 'b', to: 'c' },
      ],
    )
    const found = cores(paths)
    expect([found.of('a'), found.of('b'), found.of('c'), found.max]).toEqual([2, 2, 1, 2])
    expect(found.keys(2)).toEqual(['a', 'b'])
    const alone = finder([{ id: 'a' }], [{ id: 'loop', from: 'a', to: 'a' }])
    expect(cores(alone).max).toBe(0)
    expect(cores(alone).of('a')).toBe(0)
    paths.destroy()
    alone.destroy()
  })

  it('leaves out pending edges', () => {
    const paths = finder(
      [{ id: 'a' }, { id: 'b' }],
      [
        { id: 'ax', from: 'a', to: 'x' },
        { id: 'ab', from: 'a', to: 'b' },
      ],
    )
    expect(components(paths).count).toBe(1)
    const only = finder([{ id: 'a' }], [{ id: 'ax', from: 'a', to: 'x' }])
    expect(components(only).count).toBe(1)
    expect(cores(only).max).toBe(0)
    paths.destroy()
    only.destroy()
  })

  it('splits strongly connected components from a cycle and a tail', () => {
    const paths = finder(
      [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
      [
        { id: 'ab', from: 'a', to: 'b' },
        { id: 'bc', from: 'b', to: 'c' },
        { id: 'ca', from: 'c', to: 'a' },
        { id: 'da', from: 'd', to: 'a' },
      ],
    )
    const found = components(paths, { direction: 'forward' })
    expect(found.count).toBe(2)
    expect(found.groups).toEqual([['a', 'b', 'c'], ['d']])
    expect(found.of('d')).toBe(1)
    expect(found.of('b')).toBe(0)
    expect(components(paths).count).toBe(1)
    paths.destroy()
  })

  it('keeps to the nodes and edges the options keep', () => {
    const paths = finder(
      [{ id: 'a' }, { id: 'b', off: true }, { id: 'c' }],
      [
        { id: 'ab', from: 'a', to: 'b' },
        { id: 'ac', from: 'a', to: 'c' },
      ],
    )
    const found = components(paths, { nodes: (item) => !item.off })
    expect(found.groups).toEqual([['a', 'c']])
    expect(found.of('b')).toBe(-1)
    const edgesOnly = components(paths, { edges: (_link, key) => key !== 'ac' })
    expect(edgesOnly.groups).toEqual([['a', 'b'], ['c']])
    const rank = nodeRank(paths, { nodes: (item) => !item.off })
    expect(rank.of('b')).toBe(0)
    expect(rank.of('a')).toBeGreaterThan(0)
    paths.destroy()
  })

  it('flows the rank backward and both ways', () => {
    const paths = finder([{ id: 'a' }, { id: 'b' }], [{ id: 'ab', from: 'a', to: 'b' }])
    expect(nodeRank(paths).top(1)).toEqual(['b'])
    expect(nodeRank(paths, { direction: 'backward' }).top(1)).toEqual(['a'])
    const both = nodeRank(paths, { direction: 'both' })
    expect(Math.abs(both.of('a') - both.of('b'))).toBeLessThan(1e-9)
    paths.destroy()
  })

  it('spreads the rank of nodes without an exit over every node', () => {
    const paths = finder(
      [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
      [{ id: 'ab', from: 'a', to: 'b' }],
    )
    const rank = nodeRank(paths)
    let total = 0
    for (const key of ['a', 'b', 'c']) total += rank.of(key)
    expect(total).toBeCloseTo(1, 9)
    expect(rank.of('b')).toBeGreaterThan(rank.of('a'))
    expect(rank.of('c')).toBeGreaterThan(0)
    expect(rank.converged).toBe(true)
    paths.destroy()
  })

  it('weighs edges and leaves out edges without a usable weight', () => {
    const paths = finder(
      [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
      [
        { id: 'ab', from: 'a', to: 'b', w: 3 },
        { id: 'ac', from: 'a', to: 'c', w: 1 },
        { id: 'ax', from: 'a', to: 'b' },
      ],
    )
    const rank = nodeRank(paths, { weight: 'w' })
    expect(rank.of('b')).toBeGreaterThan(rank.of('c'))
    expect(rank.of('b') + rank.of('c') + rank.of('a')).toBeCloseTo(1, 9)
    expect(rank.converged).toBe(true)
    paths.destroy()
  })

  it('throws on a negative weight', () => {
    const paths = finder([{ id: 'a' }, { id: 'b' }], [{ id: 'ab', from: 'a', to: 'b', w: -1 }])
    expect(() => nodeRank(paths, { weight: 'w' })).toThrow(RangeError)
    paths.destroy()
  })

  it('never reads a node that took the place of a removed one in an older result', () => {
    const collection = createCollection(
      localOnlyCollectionOptions<Item>({
        getKey: (each) => each.id,
        initialData: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
      }),
    )
    const paths = createPathFinder({
      marks: [
        nodes(collection),
        edges<Link>([{ id: 'ab', from: 'a', to: 'b' }], { source: 'from', target: 'to' }),
      ],
    })
    const found = components(paths)
    const k = cores(paths)
    const rank = nodeRank(paths)
    collection.delete('c')
    components(paths)
    collection.insert({ id: 'd' })
    components(paths)
    expect([found.of('d'), k.of('d'), rank.of('d')]).toEqual([-1, -1, 0])
    expect(found.of('a')).toBe(0)
    paths.destroy()
  })

  it('returns the same frozen object while nothing changes, and a new one after an update', () => {
    const collection = createCollection(
      localOnlyCollectionOptions<Link>({
        getKey: (each) => each.id,
        initialData: [{ id: 'ab', from: 'a', to: 'b' }],
      }),
    )
    const paths = createPathFinder({
      marks: [
        nodes<Item>([{ id: 'a' }, { id: 'b' }, { id: 'c' }]),
        edges(collection, { source: 'from', target: 'to' }),
      ],
    })
    const found = components(paths)
    expect(found.groups).toEqual([['a', 'b'], ['c']])
    expect(components(paths)).toBe(found)
    expect(Object.isFrozen(found)).toBe(true)
    expect(Object.isFrozen(found.groups)).toBe(true)
    expect(Object.isFrozen(found.groups[0])).toBe(true)
    const k = cores(paths)
    expect(cores(paths)).toBe(k)
    const rank = nodeRank(paths)
    expect(nodeRank(paths)).toBe(rank)
    collection.insert({ id: 'bc', from: 'b', to: 'c' })
    expect(components(paths).groups).toEqual([['a', 'b', 'c']])
    expect(components(paths)).not.toBe(found)
    expect(cores(paths).keys(1)).toEqual(['a', 'b', 'c'])
    expect(cores(paths)).not.toBe(k)
    expect(nodeRank(paths)).not.toBe(rank)
    paths.destroy()
  })

  it('keeps answering what it measured after a removal and after destroy', () => {
    const collection = createCollection(
      localOnlyCollectionOptions<Item>({
        getKey: (each) => each.id,
        initialData: [{ id: 'z' }, { id: 'a' }, { id: 'b' }, { id: 'c' }],
      }),
    )
    const paths = createPathFinder({
      marks: [
        nodes(collection),
        edges<Link>([{ id: 'ab', from: 'a', to: 'b' }], { source: 'from', target: 'to' }),
      ],
    })
    const results = [
      components(paths),
      communities(paths),
      cores(paths),
      nodeRank(paths),
      components(paths, { nodes: (_item, key) => key !== 'c' }),
    ]
    const read = () =>
      results.map((result) => ['a', 'b', 'c', 'z', 'zz'].map((key) => result.of(key)))
    const measured = read()
    expect(measured[0]).toEqual([0, 0, 1, 2, -1])
    expect(measured[4]).toEqual([0, 0, -1, 1, -1])
    collection.delete('z')
    collection.insert({ id: 'zz' })
    components(paths)
    expect(read()).toEqual(measured)
    paths.destroy()
    expect(read()).toEqual(measured)
  })

  it('answers after destroy even when it was never read before', () => {
    const paths = finder([{ id: 'a' }, { id: 'b' }], [{ id: 'ab', from: 'a', to: 'b' }])
    const results = [components(paths), communities(paths), cores(paths), nodeRank(paths)]
    paths.destroy()
    expect(results.slice(0, 3).map((result) => result.of('b'))).toEqual([0, 0, 1])
    expect(results[3]?.of('b')).toBeGreaterThan(0.5)
  })

  it('empties on a destroyed finder, with one shared frozen result', () => {
    const paths = finder([{ id: 'a' }, { id: 'b' }], [{ id: 'ab', from: 'a', to: 'b' }])
    const before = components(paths)
    const beforeCores = cores(paths)
    const beforeRank = nodeRank(paths)
    paths.destroy()
    expect(before.groups).toEqual([['a', 'b']])
    expect(beforeCores.keys(1)).toEqual(['a', 'b'])
    expect(beforeRank.top(2)).toEqual(['b', 'a'])
    const found = components(paths)
    expect(found.count).toBe(0)
    expect(found.of('a')).toBe(-1)
    expect(Object.isFrozen(found)).toBe(true)
    expect(components(paths)).toBe(found)
    const k = cores(paths)
    expect([k.max, k.of('a'), k.keys(0)]).toEqual([0, -1, []])
    expect(cores(paths)).toBe(k)
    const rank = nodeRank(paths)
    expect([rank.of('a'), rank.top(2), rank.iterations, rank.converged]).toEqual([0, [], 0, true])
    expect(nodeRank(paths)).toBe(rank)
  })

  it('never throws on keys that are not keys', () => {
    const paths = finder([{ id: 'a' }], [])
    const found = components(paths)
    const k = cores(paths)
    const rank = nodeRank(paths)
    for (const key of [undefined, null, NaN, {}, true, Symbol('s')]) {
      expect(found.of(key as unknown as Key)).toBe(-1)
      expect(k.of(key as unknown as Key)).toBe(-1)
      expect(rank.of(key as unknown as Key)).toBe(0)
    }
    expect(found.of('zz')).toBe(-1)
    expect(k.of('zz')).toBe(-1)
    expect(rank.of('zz')).toBe(0)
    paths.destroy()
  })

  it('refuses a bad target, direction, damping, tolerance and maxIterations', () => {
    const paths = finder([{ id: 'a' }], [])
    const stranger = { id: 'stranger' } as unknown as PathFinder
    expect(() => components(stranger)).toThrow(TypeError)
    expect(() => cores(stranger)).toThrow(TypeError)
    expect(() => nodeRank(stranger)).toThrow(TypeError)
    const bad = 'backward' as 'both'
    expect(() => components(paths, { direction: bad })).toThrow(TypeError)
    const badRank = 'downstream' as 'forward'
    expect(() => nodeRank(paths, { direction: badRank })).toThrow(TypeError)
    expect(() => nodeRank(paths, { damping: 1 })).toThrow(RangeError)
    expect(() => nodeRank(paths, { damping: 0 })).toThrow(RangeError)
    expect(() => nodeRank(paths, { damping: Number.NaN })).toThrow(RangeError)
    expect(() => nodeRank(paths, { tolerance: -1 })).toThrow(RangeError)
    expect(() => nodeRank(paths, { maxIterations: 1.5 })).toThrow(RangeError)
    expect(() => nodeRank(paths, { maxIterations: -1 })).toThrow(RangeError)
    expect(nodeRank(paths, { damping: 0.5, tolerance: 0, maxIterations: 0 }).iterations).toBe(0)
    paths.destroy()
  })

  it('orders groups by size, then by order of arrival', () => {
    const paths = finder(
      [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }, { id: 'e' }],
      [
        { id: 'de', from: 'd', to: 'e' },
        { id: 'ab', from: 'a', to: 'b' },
      ],
    )
    expect(components(paths).groups).toEqual([['a', 'b'], ['d', 'e'], ['c']])
    paths.destroy()
  })

  it('refuses an unknown direction at compile time', () => {
    const paths = finder([{ id: 'a' }], [])
    // @ts-expect-error
    expect(() => components(paths, { direction: 'sideways' })).toThrow(TypeError)
    // @ts-expect-error
    expect(() => nodeRank(paths, { direction: 'sideways' })).toThrow(TypeError)
    paths.destroy()
  })
})
