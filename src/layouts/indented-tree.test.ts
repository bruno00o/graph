import { describe, expect, it } from 'vitest'
import { groupedGraph, smallestGap } from '../testing/groups'
import type { Key, Layout, LayoutGraph } from '../types'
import { indentedTree } from './index'

interface Shape {
  readonly count: number
  readonly edges: readonly number[]
  readonly half?: ((index: number) => readonly [number, number]) | undefined
  readonly fixed?: Readonly<Record<number, readonly [number, number]>>
}

function graphOf({ count, edges, half, fixed = {} }: Shape): LayoutGraph {
  const xy = new Float32Array(count * 2)
  const movable = new Uint8Array(count).fill(1)
  for (const [index, place] of Object.entries(fixed)) {
    movable[Number(index)] = 0
    xy.set(place, Number(index) * 2)
  }
  const extents = half
    ? Float32Array.from(Array.from({ length: count }, (_, index) => half(index)).flat())
    : null
  return {
    capacity: count,
    alive: new Uint8Array(count).fill(1),
    movable,
    xy,
    radius: Float32Array.from({ length: count }, (_, index) =>
      half ? Math.hypot(...half(index)) : 5,
    ),
    ...(extents ? { extents } : {}),
    edges: Uint32Array.from(edges),
    keys: Array.from({ length: count }, (_, index) => `n${index}`),
    datum: () => undefined,
  }
}

function run(layout: Layout, graph: LayoutGraph): Promise<Float32Array> {
  return new Promise((resolve, reject) =>
    layout.start(graph, { progress: () => {}, end: resolve, fail: reject }),
  )
}

function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const at = (xy: Float32Array, index: number): [number, number] => [
  Math.round((xy[index * 2] ?? Number.NaN) * 1000) / 1000 + 0,
  Math.round((xy[index * 2 + 1] ?? Number.NaN) * 1000) / 1000 + 0,
]

const places = (xy: Float32Array, root: number, nodes: readonly number[]) =>
  nodes.map((node) => {
    const [x, y] = at(xy, node)
    const [rootX, rootY] = at(xy, root)
    return [Math.round((x - rootX) * 100) / 100 + 0, Math.round((y - rootY) * 100) / 100 + 0]
  })

const gaps = { indent: 30, nodeSpacing: 10 }

describe('indentedTree', () => {
  it('gives each node a row, its branch right under it, in the order of the edges', async () => {
    const graph = graphOf({ count: 7, edges: [0, 3, 0, 1, 1, 5, 1, 2, 3, 4, 3, 6] })
    const xy = await run(indentedTree(gaps), graph)
    expect(places(xy, 0, [3, 4, 6, 1, 5, 2])).toEqual([
      [30, 20],
      [60, 40],
      [60, 60],
      [30, 80],
      [60, 100],
      [60, 120],
    ])
  })

  it('lines up the left borders of the nodes of a level, whatever their size', async () => {
    const half = (index: number): readonly [number, number] => [10 + index * 8, 5 + index]
    const graph = graphOf({ count: 4, edges: [0, 1, 0, 2, 2, 3], half })
    const xy = await run(indentedTree(gaps), graph)
    const left = (index: number) => at(xy, index)[0] - half(index)[0]
    const top = (index: number) => at(xy, index)[1] - half(index)[1]
    const bottom = (index: number) => at(xy, index)[1] + half(index)[1]
    expect([1, 2, 3].map((index) => left(index) - left(0))).toEqual([30, 30, 60])
    expect([1, 2, 3].map((index) => top(index) - bottom(index - 1))).toEqual([10, 10, 10])
  })

  it('counts a spacing that is not a positive number as the default', async () => {
    const graph = graphOf({ count: 3, edges: [0, 1, 0, 2] })
    const usual = await run(indentedTree(), graph)
    expect(places(usual, 0, [1, 2])).toEqual([
      [26, 24],
      [26, 48],
    ])
    for (const wrong of [Number.NaN, -4, Number.POSITIVE_INFINITY]) {
      expect(await run(indentedTree({ indent: wrong, nodeSpacing: wrong }), graph)).toEqual(usual)
    }
    const tall = graphOf({ count: 2, edges: [0, 1], half: () => [40, 11] })
    expect(places(await run(indentedTree(), tall), 0, [1])).toEqual([[38, 30]])
    expect(places(await run(indentedTree({ indent: 0, nodeSpacing: 0 }), tall), 0, [1])).toEqual([
      [0, 22],
    ])
  })

  it('stacks several trees, the given roots first', async () => {
    const graph = graphOf({ count: 6, edges: [0, 1, 2, 3, 4, 5] })
    const rows = (xy: Float32Array) =>
      [0, 1, 2, 3, 4, 5].sort((a, b) => (xy[a * 2 + 1] ?? 0) - (xy[b * 2 + 1] ?? 0))
    expect(rows(await run(indentedTree(gaps), graph))).toEqual([0, 1, 2, 3, 4, 5])
    const xy = await run(indentedTree({ ...gaps, root: ['n5', 'n2'] }), graph)
    expect(rows(xy)).toEqual([5, 4, 2, 3, 0, 1])
    expect(places(xy, 5, [4, 2, 0])).toEqual([
      [30, 20],
      [0, 40],
      [0, 80],
    ])
  })

  it('hangs from a fixed root, and leaves the other fixed nodes alone', async () => {
    const graph = graphOf({
      count: 5,
      edges: [0, 1, 0, 2, 0, 4, 4, 3],
      fixed: { 0: [300, 200], 4: [-50, -60] },
    })
    const xy = await run(indentedTree({ ...gaps, root: 'n0' }), graph)
    expect([0, 1, 2, 4].map((index) => at(xy, index))).toEqual([
      [300, 200],
      [330, 220],
      [330, 240],
      [-50, -60],
    ])
  })

  it('moves the rows under the nodes that arrive by just what they take', async () => {
    const parents = Array.from({ length: 40 }, (_, node) =>
      node === 0 ? -1 : Math.floor((node - 1) / 3),
    )
    const edges = parents.flatMap((parent, node) => (parent < 0 ? [] : [parent, node]))
    const before = await run(indentedTree(gaps), graphOf({ count: 40, edges }))
    const moves = new Set<number>()
    for (const parent of [0, 2, 5, 12, 39]) {
      const placed = new Float32Array(41 * 2).fill(Number.NaN)
      placed.set(before)
      const grown = graphOf({ count: 41, edges: [...edges, parent, 40] })
      const xy = await run(indentedTree(gaps), { ...grown, placed })
      let still = 0
      for (let node = 0; node < 40; node++) {
        const [x, y] = at(xy, node)
        const [oldX, oldY] = at(before, node)
        expect(x).toBe(oldX)
        moves.add(Math.abs(y - oldY))
        if (y === oldY) still++
      }
      expect(still).toBeGreaterThanOrEqual(20)
    }
    expect([...moves].sort((a, b) => a - b)).toEqual([0, 20])
  })

  it('gives every node of a random graph a row of its own', async () => {
    let overlaps = 0
    let inverted = 0
    for (let seed = 1; seed <= 200; seed++) {
      const next = random(seed)
      const count = 1 + Math.floor(next() * 60)
      const edges: number[] = []
      for (let k = 0; k < count * (0.4 + next()); k++) {
        const a = Math.floor(next() * count)
        const b = Math.floor(next() * count)
        if (a !== b) edges.push(a, b)
      }
      const sizes = Array.from({ length: count }, (): [number, number] => [
        3 + next() * 30,
        3 + next() * 12,
      ])
      const graph = graphOf({ count, edges, half: (index) => sizes[index] ?? [0, 0] })
      const xy = await run(indentedTree(gaps), graph)
      const order = sizes.map((_, node) => node)
      order.sort((a, b) => (xy[a * 2 + 1] ?? 0) - (xy[b * 2 + 1] ?? 0))
      let level = 0
      const lefts = order.map((node) => (xy[node * 2] ?? 0) - (sizes[node]?.[0] ?? 0))
      const origin = Math.min(...lefts)
      order.forEach((node, row) => {
        const above = order[row - 1]
        if (above === undefined) return
        const gap =
          (xy[node * 2 + 1] ?? 0) -
          (xy[above * 2 + 1] ?? 0) -
          (sizes[node]?.[1] ?? 0) -
          (sizes[above]?.[1] ?? 0)
        if (Math.abs(gap - 10) > 1e-2) overlaps++
        const own = Math.round(((lefts[row] ?? 0) - origin) / 30)
        if (own > level + 1) inverted++
        level = own
      })
    }
    expect({ overlaps, inverted }).toEqual({ overlaps: 0, inverted: 0 })
  })

  it('lays out a very deep tree', async () => {
    const count = 50_000
    const edges = Array.from({ length: count - 1 }, (_, node) => [node, node + 1]).flat()
    const xy = await run(indentedTree({ indent: 1, nodeSpacing: 1 }), graphOf({ count, edges }))
    expect(places(xy, 0, [count - 1])).toEqual([[count - 1, (count - 1) * 11]])
  })

  it('keeps the containers of unfolded groups apart', async () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { graph } = groupedGraph(seed)
      graph.groups?.circle.fill(seed % 2)
      expect(smallestGap(graph, await run(indentedTree(), graph))).toBeGreaterThan(15.9)
    }
  })

  it('keeps the rows of wide boxes around an unfolded group, sized by its boxes', async () => {
    const base = graphOf({
      count: 8,
      edges: [0, 1, 1, 2, 1, 3, 0, 4, 4, 5, 0, 6],
      half: (index) => [30 + index * 4, 11],
    })
    const parent = new Int32Array(8).fill(-1)
    parent[4] = parent[5] = 7
    base.alive[7] = base.movable[7] = 0
    const graph: LayoutGraph = {
      ...base,
      groups: {
        order: Uint32Array.of(7),
        parent,
        padding: new Float32Array(8).fill(12),
        circle: new Uint8Array(8),
      },
    }
    const xy = await run(indentedTree(gaps), graph)
    const left = (index: number) => at(xy, index)[0] - 30 - index * 4
    const row = (index: number) => at(xy, index)[1] - at(xy, 0)[1]
    expect([1, 2, 3, 4, 5, 6].map((index) => left(index) - left(0))).toEqual([
      30, 60, 60, 42, 72, 30,
    ])
    expect([1, 2, 3, 4, 5, 6].map(row)).toEqual([32, 64, 96, 146, 178, 228])
  })

  it('leaves room for a round group that holds a round group', async () => {
    const base = graphOf({ count: 7, edges: [0, 1, 1, 2, 1, 3, 0, 4] })
    const parent = new Int32Array(7).fill(-1)
    parent[1] = parent[2] = parent[3] = 6
    parent[6] = 5
    for (const group of [5, 6]) base.alive[group] = base.movable[group] = 0
    const graph: LayoutGraph = {
      ...base,
      groups: {
        order: Uint32Array.of(5, 6),
        parent,
        padding: new Float32Array(7).fill(10),
        circle: new Uint8Array(7).fill(1),
      },
    }
    const xy = await run(indentedTree(gaps), graph)
    const reach = 5 + 10 + 10 + Math.hypot(15, 20)
    const [, top] = at(xy, 0)
    const middle = (at(xy, 1)[1] + at(xy, 3)[1]) / 2
    expect(middle - top).toBeCloseTo(5 + 16 + reach, 2)
    expect(at(xy, 4)[1] - middle).toBeCloseTo(reach + 16 + 5, 2)
  })

  it('compares its options as given and never turns', () => {
    expect(indentedTree({ root: undefined }).options).toStrictEqual(indentedTree().options)
    expect(indentedTree()).toMatchObject({
      name: 'indentedTree',
      incremental: false,
      turns: 'none',
    })
    indentedTree({ root: new Set<Key>(['a', 1]) })
    // @ts-expect-error
    indentedTree({ direction: 'left' })
  })
})
