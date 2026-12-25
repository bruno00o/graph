import { describe, expect, it } from 'vitest'
import { groupedGraph, smallestGap } from '../testing/groups'
import type { Key, Layout, LayoutGraph } from '../types'
import { type TreeDirection, type TreeOptions, tree } from './index'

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

const from = (xy: Float32Array, root: number, index: number): [number, number] => {
  const [x, y] = at(xy, index)
  const [rootX, rootY] = at(xy, root)
  return [Math.round((x - rootX) * 100) / 100 + 0, Math.round((y - rootY) * 100) / 100 + 0]
}

const gaps = { layerSpacing: 40, nodeSpacing: 10 }

describe('tree', () => {
  it('centers each parent over its children, in the order of their edges', async () => {
    const graph = graphOf({ count: 7, edges: [0, 3, 0, 1, 1, 5, 1, 2, 3, 4, 3, 6] })
    const xy = await run(tree(gaps), graph)
    expect([1, 2, 3, 4, 5, 6].map((index) => from(xy, 0, index))).toEqual([
      [20, 50],
      [30, 100],
      [-20, 50],
      [-30, 100],
      [10, 100],
      [-10, 100],
    ])
  })

  it('grows in the four directions', async () => {
    const places: Record<TreeDirection, unknown> = {
      down: [
        [-10, 50],
        [10, 50],
      ],
      up: [
        [-10, -50],
        [10, -50],
      ],
      right: [
        [50, -10],
        [50, 10],
      ],
      left: [
        [-50, -10],
        [-50, 10],
      ],
    }
    for (const direction of Object.keys(places) as TreeDirection[]) {
      const xy = await run(tree({ ...gaps, direction }), graphOf({ count: 3, edges: [0, 1, 0, 2] }))
      expect([from(xy, 0, 1), from(xy, 0, 2)], direction).toEqual(places[direction])
    }
  })

  it('tucks a small branch beside a deep one and spreads what sits between', async () => {
    const graph = graphOf({
      count: 11,
      edges: [0, 1, 0, 2, 0, 3, 1, 4, 1, 5, 1, 6, 3, 7, 3, 8, 3, 9, 3, 10],
    })
    const xy = await run(tree(gaps), graph)
    const [first] = from(xy, 0, 1)
    const [middle] = from(xy, 0, 2)
    const [last] = from(xy, 0, 3)
    expect(last - first).toBeCloseTo(70, 3)
    expect(middle - first).toBeCloseTo(35, 3)
  })

  it('takes the width and the height of boxes, aligned on the side of their parent', async () => {
    const half = (index: number): readonly [number, number] => (index === 1 ? [30, 5] : [10, 5])
    const shape = { count: 3, edges: [0, 1, 0, 2], half }
    const down = await run(tree(gaps), graphOf(shape))
    expect(from(down, 1, 2)).toEqual([50, 0])
    const right = await run(tree({ ...gaps, direction: 'right' }), graphOf(shape))
    expect([from(right, 0, 1), from(right, 0, 2)]).toEqual([
      [80, -10],
      [60, 10],
    ])
  })

  it('keeps every parent centered and every node apart on random trees', async () => {
    let overlaps = 0
    let decentered = 0
    let disordered = 0
    for (let seed = 1; seed <= 400; seed++) {
      const next = random(seed)
      const count = 2 + Math.floor(next() * 90)
      const lean = 0.4 + next() * 1.2
      const parents = Array.from({ length: count }, (_, node) =>
        node === 0 ? -1 : Math.floor(next() ** lean * node),
      )
      const sizes = parents.map((): [number, number] => [3 + next() * 40, 3 + next() * 10])
      const graph = graphOf({
        count,
        edges: parents.flatMap((parent, node) => (parent < 0 ? [] : [parent, node])),
        half: (index) => sizes[index] ?? [0, 0],
      })
      const xy = await run(tree({ ...gaps, root: 'n0' }), graph)
      const level = parents.map(() => 0)
      const rows: number[][] = []
      parents.forEach((parent, node) => {
        level[node] = parent < 0 ? 0 : (level[parent] ?? 0) + 1
        const depth = level[node] ?? 0
        rows[depth] = [...(rows[depth] ?? []), node]
      })
      const x = (node: number) => xy[node * 2] ?? 0
      for (const row of rows) {
        const sorted = [...row].sort((a, b) => x(a) - x(b))
        for (let k = 1; k < sorted.length; k++) {
          const [a, b] = [sorted[k - 1] ?? 0, sorted[k] ?? 0]
          const gap = x(b) - x(a) - (sizes[a]?.[0] ?? 0) - (sizes[b]?.[0] ?? 0)
          if (gap < 10 - 1e-2) overlaps++
          if (x(parents[a] ?? 0) > x(parents[b] ?? 0) + 1e-2) disordered++
        }
      }
      for (let node = 0; node < count; node++) {
        const children = parents.flatMap((parent, child) => (parent === node ? [child] : []))
        const [first, last] = [children[0], children.at(-1)]
        if (first === undefined || last === undefined) continue
        if (Math.abs(x(node) - (x(first) + x(last)) / 2) > 1e-2) decentered++
        for (let k = 1; k < children.length; k++) {
          if (x(children[k] ?? 0) <= x(children[k - 1] ?? 0)) disordered++
        }
      }
    }
    expect({ overlaps, decentered, disordered }).toEqual({
      overlaps: 0,
      decentered: 0,
      disordered: 0,
    })
  })

  it('stays in place when it runs again on the nodes it just placed', async () => {
    const graph = graphOf({ count: 6, edges: [0, 1, 0, 2, 2, 3, 2, 4, 2, 5] })
    const once = await run(tree(), graph)
    const twice = await run(tree(), { ...graph, xy: once })
    const moved = twice.filter((value, index) => Math.abs(value - (once[index] ?? 0)) > 1e-3)
    expect(moved).toHaveLength(0)
  })

  it('counts a spacing that is not a positive number as the default', async () => {
    const graph = graphOf({ count: 3, edges: [0, 1, 0, 2] })
    const usual = await run(tree(), graph)
    expect(from(usual, 1, 2)).toEqual([20, 0])
    expect(from(usual, 0, 1)).toEqual([-10, 44])
    for (const wrong of [Number.NaN, -4, Number.POSITIVE_INFINITY]) {
      expect(await run(tree({ layerSpacing: wrong, nodeSpacing: wrong }), graph)).toEqual(usual)
    }
    const touching = await run(tree({ layerSpacing: 0, nodeSpacing: 0 }), graph)
    expect([from(touching, 1, 2), from(touching, 0, 1)]).toEqual([
      [10, 0],
      [-5, 10],
    ])
  })
})

describe('the root of a tree', () => {
  const top = (xy: Float32Array, count: number) => {
    const heights = Array.from({ length: count }, (_, index) => at(xy, index)[1])
    return heights.indexOf(Math.min(...heights))
  }

  it('is the only node without a parent, whichever way the edges point', async () => {
    const pairs = [2, 0, 2, 1, 0, 3, 0, 4, 1, 5]
    expect(top(await run(tree(), graphOf({ count: 6, edges: pairs })), 6)).toBe(2)
    const turned = pairs.map((_, k) => pairs[k % 2 === 0 ? k + 1 : k - 1] ?? 0)
    expect(top(await run(tree(), graphOf({ count: 6, edges: turned })), 6)).toBe(2)
  })

  it('is the busiest node when the edges tell nothing', async () => {
    expect(
      top(await run(tree(), graphOf({ count: 5, edges: [0, 1, 1, 2, 3, 2, 2, 4, 4, 1] })), 5),
    ).toBe(1)
  })

  it('is the given one, and other parts of the graph keep their own', async () => {
    const graph = graphOf({ count: 6, edges: [0, 1, 1, 2, 3, 4, 3, 5] })
    const xy = await run(tree({ ...gaps, root: 'n1' }), graph)
    expect([from(xy, 1, 0), from(xy, 1, 2)]).toEqual([
      [-10, 50],
      [10, 50],
    ])
    expect([from(xy, 3, 4), from(xy, 3, 5)]).toEqual([
      [-10, 50],
      [10, 50],
    ])
  })

  it('takes any list of keys, each with its own tree', async () => {
    const graph = graphOf({ count: 5, edges: [0, 1, 1, 2, 2, 3, 3, 4] })
    const listed = await run(tree({ ...gaps, root: ['n4', 'n0'] }), graph)
    expect([from(listed, 0, 1), from(listed, 4, 3)]).toEqual([
      [0, 50],
      [0, 50],
    ])
    expect(await run(tree({ ...gaps, root: new Set<Key>(['n4', 'n0', 'n4']) }), graph)).toEqual(
      listed,
    )
    expect(await run(tree({ ...gaps, root: 'missing' }), graph)).toEqual(
      await run(tree(gaps), graph),
    )
  })

  it('keeps its place when it is fixed, and its tree hangs from it', async () => {
    const graph = graphOf({
      count: 7,
      edges: [0, 1, 0, 2, 3, 4, 5, 6],
      fixed: { 0: [300, 200], 3: [-500, 40] },
    })
    const xy = await run(tree({ ...gaps, root: ['n0', 'n3'] }), graph)
    expect([0, 1, 2, 3, 4].map((index) => at(xy, index))).toEqual([
      [300, 200],
      [290, 250],
      [310, 250],
      [-500, 40],
      [-500, 90],
    ])
    expect(from(xy, 5, 6)).toEqual([0, 50])
  })

  it('does not draw nodes to a fixed root they do not touch', async () => {
    const graph = graphOf({
      count: 5,
      edges: [0, 1, 1, 2, 2, 3, 2, 4],
      fixed: { 0: [0, 0], 1: [0, 50] },
    })
    for (const index of [2, 3, 4]) graph.xy.set([800, 600], index * 2)
    const xy = await run(tree({ ...gaps, root: 'n0' }), graph)
    expect([2, 3, 4].map((index) => at(xy, index)[0])).toEqual([800, 790, 810])
    expect((at(xy, 2)[1] + at(xy, 3)[1] + at(xy, 4)[1]) / 3).toBeCloseTo(600, 2)
  })

  it('leaves out the edges of the other fixed nodes', async () => {
    const graph = graphOf({ count: 4, edges: [0, 1, 1, 2, 0, 3], fixed: { 1: [900, 900] } })
    const xy = await run(tree(gaps), graph)
    expect(at(xy, 1)).toEqual([900, 900])
    expect(from(xy, 0, 3)).toEqual([0, 50])
    expect(at(xy, 2)[1]).toBeLessThan(400)
  })
})

describe('a tree of a graph that is not one', () => {
  it('hangs each node from the first that reaches it', async () => {
    const graph = graphOf({ count: 5, edges: [0, 1, 0, 2, 1, 3, 2, 3, 3, 4, 4, 0] })
    const xy = await run(tree({ ...gaps, root: 'n0' }), graph)
    expect([1, 2, 4, 3].map((index) => from(xy, 0, index))).toEqual([
      [-20, 50],
      [0, 50],
      [20, 50],
      [-20, 100],
    ])
  })

  it('places every node apart on random graphs, fixed ones left alone', async () => {
    let overlaps = 0
    let strays = 0
    for (let seed = 1; seed <= 300; seed++) {
      const next = random(seed + 9_000)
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
      const fixed: Record<number, readonly [number, number]> = {}
      for (let k = 0; k < count; k++) if (next() < 0.05) fixed[k] = [next() * 900, next() * 900]
      const graph = graphOf({ count, edges, fixed, half: (index) => sizes[index] ?? [0, 0] })
      const direction = (['down', 'up', 'left', 'right'] as const)[seed % 4]
      const xy = await run(tree({ ...gaps, direction, bothSides: seed % 3 === 0 }), graph)
      for (let a = 0; a < count; a++) {
        if (!Number.isFinite(xy[a * 2]) || !Number.isFinite(xy[a * 2 + 1])) strays++
        if (graph.movable[a] === 0) {
          if (xy[a * 2] !== graph.xy[a * 2] || xy[a * 2 + 1] !== graph.xy[a * 2 + 1]) strays++
          continue
        }
        for (let b = a + 1; b < count; b++) {
          if (graph.movable[b] === 0) continue
          const dx = Math.abs((xy[a * 2] ?? 0) - (xy[b * 2] ?? 0))
          const dy = Math.abs((xy[a * 2 + 1] ?? 0) - (xy[b * 2 + 1] ?? 0))
          const wide = (sizes[a]?.[0] ?? 0) + (sizes[b]?.[0] ?? 0)
          const tall = (sizes[a]?.[1] ?? 0) + (sizes[b]?.[1] ?? 0)
          if (dx < wide + 10 - 1e-2 && dy < tall + 10 - 1e-2) overlaps++
        }
      }
    }
    expect({ overlaps, strays }).toEqual({ overlaps: 0, strays: 0 })
  })
})

describe('a tree on both sides', () => {
  const mind = (options: TreeOptions = {}) =>
    tree({ ...gaps, direction: 'right', bothSides: true, ...options })
  const edges = [0, 1, 0, 2, 0, 3, 0, 4, 1, 5, 1, 6, 1, 7, 4, 8, 4, 9]
  const sides = (xy: Float32Array, nodes: readonly number[], axis = 0) =>
    nodes.map((node) => Math.sign(from(xy, 0, node)[axis] ?? 0))

  it('puts the first branches ahead and the others behind, for about the same room', async () => {
    const xy = await run(mind(), graphOf({ count: 10, edges }))
    expect(sides(xy, [1, 2, 3, 4, 5, 6, 7, 8, 9])).toEqual([1, 1, -1, -1, 1, 1, 1, -1, -1])
    expect([1, 2, 3, 4].map((node) => Math.abs(from(xy, 0, node)[0]))).toEqual([50, 50, 50, 50])
    expect(from(xy, 0, 1)[1]).toBe(-from(xy, 0, 2)[1])
    expect(from(xy, 0, 3)[1]).toBe(-from(xy, 0, 4)[1])
    expect(from(xy, 0, 3)[1]).toBeLessThan(0)
  })

  it('follows the direction', async () => {
    const graph = graphOf({ count: 10, edges })
    expect(sides(await run(mind({ direction: 'left' }), graph), [1, 2, 3, 4])).toEqual([
      -1, -1, 1, 1,
    ])
    expect(sides(await run(mind({ direction: 'down' }), graph), [1, 2, 3, 4], 1)).toEqual([
      1, 1, -1, -1,
    ])
    expect(sides(await run(mind({ direction: 'up' }), graph), [1, 2, 3, 4], 1)).toEqual([
      -1, -1, 1, 1,
    ])
  })

  it('keeps a single branch ahead', async () => {
    const xy = await run(mind(), graphOf({ count: 3, edges: [0, 1, 1, 2] }))
    expect([from(xy, 0, 1), from(xy, 0, 2)]).toEqual([
      [50, 0],
      [100, 0],
    ])
  })

  it('keeps each branch on its side when nodes arrive, new ones on the lighter side', async () => {
    const before = await run(mind(), graphOf({ count: 10, edges }))
    const count = 17
    const placed = new Float32Array(count * 2).fill(Number.NaN)
    placed.set(before)
    const grown = [...edges, 4, 10, 4, 11, 4, 12, 4, 13, 4, 14, 0, 15, 0, 16]
    const graph = graphOf({ count, edges: grown })
    const fresh = await run(mind(), graph)
    expect(sides(fresh, [2, 3])).toEqual([1, 1])
    for (const direction of ['right', 'left', 'down', 'up'] as const) {
      const axis = direction === 'right' || direction === 'left' ? 0 : 1
      const start = await run(mind({ direction }), graphOf({ count: 10, edges }))
      placed.fill(Number.NaN)
      placed.set(start)
      const kept = await run(mind({ direction }), { ...graph, placed })
      expect(sides(kept, [1, 2, 3, 4], axis)).toEqual(sides(start, [1, 2, 3, 4], axis))
      expect(sides(kept, [15, 16], axis)).toEqual(sides(start, [1, 1], axis))
    }
  })
})

describe('a tree that nodes join', () => {
  it('stays as close as it can to where it was', async () => {
    const parents = Array.from({ length: 121 }, (_, node) =>
      node === 0 ? -1 : Math.floor((node - 1) / 3),
    )
    const edges = parents.flatMap((parent, node) => (parent < 0 ? [] : [parent, node]))
    const before = await run(tree(gaps), graphOf({ count: 121, edges }))
    const placed = new Float32Array(122 * 2).fill(Number.NaN)
    placed.set(before)
    const grown = graphOf({ count: 122, edges: [...edges, 120, 121] })
    const still = (xy: Float32Array) =>
      parents.filter(
        (_, node) =>
          Math.hypot(
            (xy[node * 2] ?? 0) - (before[node * 2] ?? 0),
            (xy[node * 2 + 1] ?? 0) - (before[node * 2 + 1] ?? 0),
          ) < 0.01,
      ).length
    expect(still(await run(tree(gaps), { ...grown, placed }))).toBe(121)
    const wider = graphOf({ count: 124, edges: [...edges, 40, 121, 40, 122, 40, 123] })
    const kept = new Float32Array(124 * 2).fill(Number.NaN)
    kept.set(before)
    expect(still(await run(tree(gaps), { ...wider, placed: kept }))).toBeGreaterThan(70)
    expect(still(await run(tree(gaps), wider))).toBe(0)
  })
})

describe('a tree of groups', () => {
  it('gives each unfolded group the place of one node, its own tree inside', async () => {
    const base = graphOf({ count: 8, edges: [0, 3, 0, 4, 3, 5, 3, 6, 4, 7] })
    const parent = new Int32Array(8).fill(-1)
    parent[3] = parent[5] = parent[6] = 1
    parent[4] = parent[7] = 2
    base.alive[1] = base.alive[2] = 0
    base.movable[1] = base.movable[2] = 0
    const graph: LayoutGraph = {
      ...base,
      groups: {
        order: Uint32Array.from([1, 2]),
        parent,
        padding: new Float32Array(8).fill(10),
        circle: new Uint8Array(8),
      },
    }
    const xy = await run(tree(gaps), graph)
    expect(from(xy, 3, 5)).toEqual([-10, 50])
    expect(from(xy, 3, 6)).toEqual([10, 50])
    expect(from(xy, 4, 7)).toEqual([0, 50])
    expect(at(xy, 3)[1]).toBe(at(xy, 4)[1])
    expect(at(xy, 3)[1] - at(xy, 0)[1]).toBeCloseTo(5 + 40 + 10 + 5, 2)
    expect(at(xy, 4)[0] - at(xy, 3)[0]).toBeCloseTo(15 + 10 + 16 + 10 + 5, 2)
    expect(at(xy, 0)[0] * 2).toBeCloseTo(at(xy, 3)[0] + at(xy, 4)[0], 1)
  })

  it('lines up wide boxes beside an unfolded group', async () => {
    const base = graphOf({
      count: 6,
      edges: [0, 1, 0, 2, 0, 3, 3, 4],
      half: () => [40, 11],
    })
    const parent = new Int32Array(6).fill(-1)
    parent[3] = parent[4] = 5
    base.alive[5] = base.movable[5] = 0
    const graph: LayoutGraph = {
      ...base,
      groups: {
        order: Uint32Array.of(5),
        parent,
        padding: new Float32Array(6).fill(10),
        circle: new Uint8Array(6),
      },
    }
    const xy = await run(tree({ ...gaps, direction: 'right' }), graph)
    expect(from(xy, 1, 2)).toEqual([0, 32])
    expect(from(xy, 2, 3)).toEqual([10, 11 + 16 + 10 + 11])
    expect(from(xy, 3, 4)).toEqual([120, 0])
  })

  it('takes a root inside a group', async () => {
    const base = graphOf({ count: 5, edges: [1, 2, 2, 3, 3, 4] })
    const parent = new Int32Array(5).fill(-1)
    parent[3] = 0
    base.alive[0] = 0
    base.movable[0] = 0
    const graph: LayoutGraph = {
      ...base,
      groups: {
        order: Uint32Array.from([0]),
        parent,
        padding: new Float32Array(5).fill(10),
        circle: new Uint8Array(5),
      },
    }
    const xy = await run(tree({ ...gaps, root: 'n3' }), graph)
    expect(at(xy, 2)[1]).toBe(at(xy, 4)[1])
    expect(at(xy, 2)[1]).toBeGreaterThan(at(xy, 3)[1])
    expect(at(xy, 1)[1]).toBeGreaterThan(at(xy, 2)[1])
  })

  it('keeps containers apart, round ones too', async () => {
    for (let seed = 1; seed <= 20; seed++) {
      for (const round of [0, 1]) {
        const { graph } = groupedGraph(seed)
        graph.groups?.circle.fill(round)
        for (const bothSides of [false, true]) {
          const xy = await run(tree({ bothSides }), graph)
          expect(smallestGap(graph, xy)).toBeGreaterThan(15.9)
        }
      }
    }
  })
})

describe('the options of a tree', () => {
  it('compare as given, and nothing turns the drawing inside a group', () => {
    expect(tree({ direction: undefined, root: undefined }).options).toStrictEqual(tree().options)
    expect(tree()).toMatchObject({ name: 'tree', incremental: false, turns: 'none' })
  })

  it('types directions and roots', () => {
    tree({ direction: 'left', root: ['a', 1], bothSides: true })
    tree({ root: new Set<Key>(['a', 1]) })
    // @ts-expect-error
    tree({ direction: 'sideways' })
    // @ts-expect-error
    tree({ root: {} })
  })
})
