import { describe, expect, it } from 'vitest'
import { groupedGraph, smallestGap, spread } from '../testing/groups'
import type { Key, Layout, LayoutGraph } from '../types'
import { grid, layers, placed, radial, rings } from './index'

interface Shape {
  readonly points: readonly (readonly [number, number])[]
  readonly edges?: readonly number[]
  readonly fixed?: readonly number[]
  readonly data?: readonly unknown[]
}

function graphOf({ points, edges = [], fixed = [], data = [] }: Shape): LayoutGraph {
  const capacity = points.length
  const keys: Key[] = points.map((_, index) => `n${index}`)
  return {
    capacity,
    alive: new Uint8Array(capacity).fill(1),
    movable: Uint8Array.from(points, (_, index) => (fixed.includes(index) ? 0 : 1)),
    xy: Float32Array.from(points.flat()),
    radius: new Float32Array(capacity).fill(5),
    edges: Uint32Array.from(edges),
    keys,
    datum: (index) => data[index],
  }
}

function run(layout: Layout, graph: LayoutGraph): Promise<Float32Array> {
  return new Promise((resolve) => layout.start(graph, { progress: () => {}, end: resolve }))
}

function point(xy: Float32Array, index: number): [number, number] {
  return [xy[index * 2] ?? Number.NaN, xy[index * 2 + 1] ?? Number.NaN]
}

const origin = (count: number) => Array.from({ length: count }, () => [0, 0] as const)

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

function hierarchy(count: number, extra: number, seed: number): number[] {
  const next = random(seed)
  const edges: number[] = []
  for (let node = 1; node < count; node++) {
    edges.push(Math.floor(next() * node), node)
  }
  for (let k = 0; k < extra; k++) {
    const a = Math.floor(next() * count)
    const b = Math.floor(next() * count)
    if (a !== b) edges.push(Math.min(a, b), Math.max(a, b))
  }
  return edges
}

describe('grid', () => {
  it('lines nodes up in rows around their centroid and leaves fixed nodes alone', async () => {
    const graph = graphOf({ points: [...origin(5), [500, 500]], fixed: [5] })
    const xy = await run(grid(), graph)
    expect(point(xy, 0)[0]).toBeCloseTo(-27.2, 3)
    expect(point(xy, 0)[1]).toBeCloseTo(-13.6, 3)
    expect(point(xy, 2)[0]).toBeCloseTo(40.8, 3)
    expect(point(xy, 2)[1]).toBeCloseTo(-13.6, 3)
    expect(point(xy, 3)[0]).toBeCloseTo(-27.2, 3)
    expect(point(xy, 3)[1]).toBeCloseTo(20.4, 3)
    expect(point(xy, 5)).toEqual([500, 500])
  })

  it('sizes columns to the widest box and rows to the tallest', async () => {
    const graph = {
      ...graphOf({ points: origin(4) }),
      extents: Float32Array.from([40, 10, 10, 10, 30, 10, 10, 10]),
    }
    const xy = await run(grid({ spacing: 8 }), graph)
    expect(point(xy, 1)[0] - point(xy, 0)[0]).toBe(88)
    expect(point(xy, 2)[1] - point(xy, 0)[1]).toBe(28)
    const loose = await run(grid(), graph)
    expect(point(loose, 1)[0] - point(loose, 0)[0]).toBe(104)
  })

  it('follows the order and the number of columns', async () => {
    const graph = graphOf({ points: origin(3), data: [{ rank: 3 }, { rank: 1 }, { rank: 2 }] })
    const layout = grid<{ rank: number }>({
      columns: 1,
      spacing: 0,
      order: (a, b) => a.rank - b.rank,
    })
    const xy = await run(layout, graph)
    expect([point(xy, 1), point(xy, 2), point(xy, 0)]).toEqual([
      [0, -10],
      [0, 0],
      [0, 10],
    ])
  })

  it('takes one gap between rows and another between columns', async () => {
    const graph = graphOf({ points: origin(4) })
    const xy = await run(grid({ columns: 2, spacing: { rows: 30, columns: 4 } }), graph)
    expect(point(xy, 1)[0] - point(xy, 0)[0]).toBe(14)
    expect(point(xy, 2)[1] - point(xy, 0)[1]).toBe(40)
    const half = await run(grid({ columns: 2, spacing: { columns: 4 } }), graph)
    expect(point(half, 2)[1] - point(half, 0)[1]).toBe(34)
    const boxes = {
      ...graph,
      extents: Float32Array.from([40, 10, 10, 10, 30, 10, 10, 10]),
    }
    const wide = await run(grid({ columns: 2, spacing: { rows: 2, columns: 8 } }), boxes)
    expect(point(wide, 1)[0] - point(wide, 0)[0]).toBe(88)
    expect(point(wide, 2)[1] - point(wide, 0)[1]).toBe(22)
  })

  it('spaces places by the gap between the borders of the largest nodes', async () => {
    const graph = graphOf({ points: origin(2) })
    const gap = await run(grid({ columns: 2, spacing: 6 }), graph)
    expect(point(gap, 1)[0] - point(gap, 0)[0]).toBe(16)
    const fallback = await run(grid({ columns: 2, spacing: -1 }), graph)
    expect(point(fallback, 1)[0] - point(fallback, 0)[0]).toBe(34)
  })

  it('counts a columns that is not finite as the default', async () => {
    const graph = graphOf({ points: origin(9) })
    const expected = await run(grid(), graph)
    for (const columns of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const xy = await run(grid({ columns }), graph)
      expect(Array.from(xy)).toEqual(Array.from(expected))
    }
    const single = await run(grid({ columns: 0 }), graph)
    expect(point(single, 1)[0]).toBe(point(single, 0)[0])
  })

  it('describes itself as a layout that redoes every node when nodes arrive', () => {
    const layout = grid({ columns: 4 })
    expect(layout.name).toBe('grid')
    expect(layout.incremental).toBe(false)
    expect(layout.options).toEqual({ columns: 4 })
  })

  it('reports nothing once stopped', async () => {
    let ended = false
    const run = grid().start(graphOf({ points: origin(2) }), {
      progress: () => {},
      end: () => {
        ended = true
      },
    })
    run.stop()
    await Promise.resolve()
    expect(ended).toBe(false)
  })

  it('keeps the nodes of a crowded ring apart all the way around', async () => {
    let tightest = Number.POSITIVE_INFINITY
    for (let seed = 1; seed <= 60; seed++) {
      const graph = graphOf({ points: origin(200), edges: hierarchy(200, 0, seed) })
      const xy = await run(radial({ root: 'n0' }), graph)
      const [cx, cy] = point(xy, 0)
      const rings = new Map<number, number[]>()
      for (let index = 1; index < 200; index++) {
        const [x, y] = point(xy, index)
        const radius = Math.round(Math.hypot(x - cx, y - cy))
        rings.set(radius, [...(rings.get(radius) ?? []), Math.atan2(y - cy, x - cx)])
      }
      for (const [radius, angles] of rings) {
        angles.sort((a, b) => a - b)
        angles.forEach((angle, at) => {
          const next = angles[at + 1] ?? (angles[0] ?? 0) + 2 * Math.PI
          tightest = Math.min(tightest, (next - angle) * radius)
        })
      }
    }
    expect(tightest).toBeGreaterThan(33.5)
  })

  it('stays in place when it runs again on the nodes it just placed', async () => {
    const edges = hierarchy(200, 120, 3)
    const points = Array.from({ length: 200 }, () => [40, -25] as const)
    const graph = graphOf({ points, edges })
    const first = await run(grid(), graph)
    const second = await run(grid(), { ...graph, xy: first })
    let drift = 0
    for (let at = 0; at < first.length; at++) {
      drift = Math.max(drift, Math.abs((second[at] ?? 0) - (first[at] ?? 0)))
    }
    expect(drift).toBeLessThan(1e-2)
  })
})

describe('rings', () => {
  it('puts the busiest node in the middle and fills rings outward', async () => {
    const points = origin(8)
    const edges = [3, 0, 3, 1, 3, 2]
    const xy = await run(rings({ spacing: 0 }), graphOf({ points, edges }))
    expect(point(xy, 3)).toEqual([0, 0])
    for (const index of [0, 1, 2, 4, 5, 6]) {
      const [x, y] = point(xy, index)
      expect(Math.hypot(x, y)).toBeCloseTo(10, 4)
    }
    const [x, y] = point(xy, 7)
    expect(Math.hypot(x, y)).toBeCloseTo(20, 4)
  })

  it('rings a fixed center without moving it', async () => {
    const graph = graphOf({
      points: [
        [100, 0],
        [0, 0],
        [0, 0],
      ],
      fixed: [0],
    })
    const xy = await run(rings({ center: 'n0', spacing: 0 }), graph)
    expect(point(xy, 0)).toEqual([100, 0])
    for (const index of [1, 2]) {
      const [x, y] = point(xy, index)
      expect(Math.hypot(x - 100, y)).toBeCloseTo(10, 4)
    }
  })
})

describe('rings by rank', () => {
  interface Row {
    readonly tier?: number | string | null | undefined
  }

  const rows = (tiers: readonly unknown[]): Row[] => tiers.map((tier) => ({ tier }) as Row)
  const distance = (xy: Float32Array, index: number, from: [number, number] = [0, 0]) => {
    const [x, y] = point(xy, index)
    return Math.hypot(x - from[0], y - from[1])
  }

  it('gives each distinct value one ring, the smallest in the middle', async () => {
    const data = rows([3, 1, 2, 1, 3, 3, 2, 1, 1, 2])
    const xy = await run(
      rings<Row>({ rank: 'tier', spacing: 0 }),
      graphOf({ points: origin(data.length), data }),
    )
    const radii = new Map<number, number[]>()
    data.forEach((row, index) => {
      const list = radii.get(row.tier as number) ?? []
      list.push(distance(xy, index))
      radii.set(row.tier as number, list)
    })
    for (const list of radii.values()) {
      for (const radius of list) expect(radius).toBeCloseTo(list[0] ?? 0, 3)
    }
    const first = radii.get(1)?.[0] ?? 0
    const second = radii.get(2)?.[0] ?? 0
    const third = radii.get(3)?.[0] ?? 0
    expect(first).toBeGreaterThan(0)
    expect(second).toBeGreaterThanOrEqual(first + 10 - 1e-3)
    expect(third).toBeGreaterThanOrEqual(second + 10 - 1e-3)
  })

  it('spreads a ring evenly starting at the top, in order', async () => {
    const data = rows([1, 1, 1, 1])
    const xy = await run(
      rings<Row>({ rank: 'tier', spacing: 0 }),
      graphOf({ points: origin(4), data }),
    )
    const radius = distance(xy, 0)
    expect(point(xy, 0)[0]).toBeCloseTo(0, 3)
    expect(point(xy, 0)[1]).toBeCloseTo(-radius, 3)
    expect(point(xy, 1)[0]).toBeCloseTo(radius, 3)
    expect(point(xy, 2)[1]).toBeCloseTo(radius, 3)
    expect(point(xy, 3)[0]).toBeCloseTo(-radius, 3)
  })

  it('puts a lone node of the first ring in the middle', async () => {
    const data = rows([1, 2, 2, 2])
    const xy = await run(
      rings<Row>({ rank: 'tier', spacing: 0 }),
      graphOf({ points: origin(4), data }),
    )
    expect(point(xy, 0)).toEqual([0, 0])
    for (const index of [1, 2, 3]) expect(distance(xy, index)).toBeGreaterThan(9.9)
  })

  it('gives a first ring of several nodes a radius', async () => {
    const data = rows([1, 1, 2])
    const xy = await run(
      rings<Row>({ rank: 'tier', spacing: 0 }),
      graphOf({ points: origin(3), data }),
    )
    expect(distance(xy, 0)).toBeCloseTo(5, 3)
    expect(distance(xy, 1)).toBeCloseTo(distance(xy, 0), 3)
  })

  it('orders the rings of strings by ranks, then the others', async () => {
    const data = rows(['c', 'a', 'b', 'd', 5, 2])
    const xy = await run(
      rings<Row>({ rank: 'tier', ranks: ['b', 'a', 'missing'], spacing: 0 }),
      graphOf({ points: origin(data.length), data }),
    )
    const radius = (index: number) => distance(xy, index)
    expect(radius(2)).toBe(0)
    expect(radius(1)).toBeGreaterThan(radius(2))
    expect(radius(5)).toBeGreaterThan(radius(1))
    expect(radius(4)).toBeGreaterThan(radius(5))
    expect(radius(0)).toBeGreaterThan(radius(4))
    expect(radius(3)).toBeGreaterThan(radius(0))
  })

  it('puts nodes without a rank on one outer ring', async () => {
    const data = rows([1, 2, undefined, null, Number.NaN, Number.POSITIVE_INFINITY, {}, true])
    const xy = await run(
      rings<Row>({ rank: 'tier', spacing: 0 }),
      graphOf({ points: origin(data.length), data }),
    )
    const outer = distance(xy, 2)
    for (const index of [3, 4, 5, 6, 7]) expect(distance(xy, index)).toBeCloseTo(outer, 3)
    expect(outer).toBeGreaterThan(distance(xy, 1))
    expect(distance(xy, 1)).toBeGreaterThan(distance(xy, 0))
  })

  it('grows a crowded ring so its nodes keep their gap', async () => {
    const count = 40
    const data = rows([1, 1, ...Array.from({ length: count }, () => 2)])
    const graph = graphOf({ points: origin(count + 2), data })
    const xy = await run(rings<Row>({ rank: 'tier', spacing: 6 }), graph)
    const radius = distance(xy, 2)
    expect(radius).toBeGreaterThanOrEqual(distance(xy, 0) + 10 + 6 - 1e-3)
    let nearest = Number.POSITIVE_INFINITY
    for (let a = 2; a < count + 2; a++) {
      for (let b = a + 1; b < count + 2; b++) {
        const [ax, ay] = point(xy, a)
        const [bx, by] = point(xy, b)
        nearest = Math.min(nearest, Math.hypot(ax - bx, ay - by))
      }
    }
    expect(nearest).toBeGreaterThanOrEqual(10 + 6 - 1e-3)
  })

  it('keeps the center in the middle, out of its ring', async () => {
    const data = rows([1, 1, 2])
    const xy = await run(
      rings<Row>({ rank: 'tier', center: 'n1', spacing: 0 }),
      graphOf({
        points: [
          [10, 0],
          [0, 0],
          [20, 0],
        ],
        data,
      }),
    )
    const middle = point(xy, 1)
    expect(middle[0]).toBeCloseTo(10, 3)
    expect(middle[1]).toBeCloseTo(0, 3)
    expect(distance(xy, 0, middle)).toBeGreaterThanOrEqual(10 - 1e-3)
    expect(distance(xy, 2, middle)).toBeGreaterThan(distance(xy, 0, middle))
  })

  it('rings a fixed center without moving it', async () => {
    const data = rows([1, 1, 1, 2])
    const xy = await run(
      rings<Row>({ rank: 'tier', center: 'n0', spacing: 0 }),
      graphOf({
        points: [[100, 0], ...origin(3)],
        fixed: [0],
        data,
      }),
    )
    expect(point(xy, 0)).toEqual([100, 0])
    expect(distance(xy, 1, [100, 0])).toBeGreaterThanOrEqual(10 - 1e-3)
    expect(distance(xy, 3, [100, 0])).toBeGreaterThan(distance(xy, 1, [100, 0]))
  })

  it('reads the rank from a function', async () => {
    const data = [{ n: 1 }, { n: 2 }]
    const xy = await run(
      rings<{ n: number }>({ rank: (item) => -item.n, spacing: 0 }),
      graphOf({ points: origin(2), data }),
    )
    expect(point(xy, 1)).toEqual([0, 0])
    expect(distance(xy, 0)).toBeGreaterThanOrEqual(10 - 1e-3)
  })

  it('refuses a rank that is neither a field nor a function', () => {
    expect(() => rings({ rank: 3 as never })).toThrow(TypeError)
  })
})

describe('radial', () => {
  it('places nodes on rings by their distance from the root, children beside their parent', async () => {
    const graph = graphOf({ points: origin(4), edges: [0, 1, 1, 2] })
    const xy = await run(radial({ root: 'n0', spacing: 0 }), graph)
    const [ax, ay] = point(xy, 0)
    const [bx, by] = point(xy, 1)
    const [cx, cy] = point(xy, 2)
    const [dx, dy] = point(xy, 3)
    expect(Math.hypot(bx - ax, by - ay)).toBeCloseTo(10, 4)
    expect(Math.hypot(cx - ax, cy - ay)).toBeCloseTo(20, 4)
    expect(Math.atan2(cy - ay, cx - ax)).toBeCloseTo(Math.atan2(by - ay, bx - ax), 4)
    expect(Math.hypot(dx - ax, dy - ay)).toBeCloseTo(30, 4)
  })

  it('takes its roots from any list of keys, and a string as one key', async () => {
    const graph = graphOf({ points: origin(4), edges: [0, 1, 2, 3] })
    const fromSet = await run(radial({ root: new Set(['n0', 'n2']), spacing: 0 }), graph)
    const fromArray = await run(radial({ root: ['n0', 'n2'], spacing: 0 }), graph)
    expect(fromSet).toEqual(fromArray)
    expect(fromSet).not.toEqual(await run(radial({ spacing: 0 }), graph))
    const single = await run(radial({ root: 'n2', spacing: 0 }), graph)
    const listed = await run(radial({ root: ['n2'], spacing: 0 }), graph)
    expect(single).toEqual(listed)
  })

  it('starts from the busiest moving node', async () => {
    const graph = graphOf({ points: origin(4), edges: [2, 0, 2, 1, 2, 3] })
    const xy = await run(radial({ spacing: 0 }), graph)
    expect(point(xy, 2)[0]).toBeCloseTo(0, 3)
    expect(point(xy, 2)[1]).toBeCloseTo(0, 3)
  })

  it('centers on a fixed root and walks only through moving nodes', async () => {
    const graph = graphOf({
      points: [
        [0, 0],
        [50, 50],
        [0, 0],
        [0, 0],
        [-80, 0],
      ],
      edges: [1, 0, 1, 2, 1, 3, 4, 0],
      fixed: [1, 4],
    })
    const xy = await run(radial({ root: 'n1', spacing: 0 }), graph)
    expect(point(xy, 1)).toEqual([50, 50])
    expect(point(xy, 4)).toEqual([-80, 0])
    for (const index of [0, 2, 3]) {
      const [x, y] = point(xy, index)
      expect(Math.hypot(x - 50, y - 50)).toBeCloseTo(10, 4)
    }
  })

  it('stays in place when it runs again on the nodes it just placed', async () => {
    const edges = hierarchy(200, 120, 3)
    const points = Array.from({ length: 200 }, () => [40, -25] as const)
    const graph = graphOf({ points, edges })
    const first = await run(radial(), graph)
    const second = await run(radial(), { ...graph, xy: first })
    let drift = 0
    for (let at = 0; at < first.length; at++) {
      drift = Math.max(drift, Math.abs((second[at] ?? 0) - (first[at] ?? 0)))
    }
    expect(drift).toBeLessThan(1e-2)
  })
})

describe('placed', () => {
  it('moves free nodes to the positions given by key and leaves the others', async () => {
    const graph = graphOf({
      points: [
        [1, 1],
        [2, 2],
        [3, 3],
        [4, 4],
      ],
      fixed: [3],
    })
    const xy = await run(
      placed([
        ['n0', { x: 10, y: 20 }],
        ['n1', { x: Number.POSITIVE_INFINITY, y: 0 }],
        ['n3', { x: 9, y: 9 }],
      ]),
      graph,
    )
    expect([point(xy, 0), point(xy, 1), point(xy, 2), point(xy, 3)]).toEqual([
      [10, 20],
      [2, 2],
      [3, 3],
      [4, 4],
    ])
  })

  it('reads positions from the items, and compares by the positions it was given', async () => {
    const graph = graphOf({ points: origin(3), data: [{ at: 1 }, { at: 2 }, {}] })
    const layout = placed<{ at?: number }>((item) =>
      item.at === undefined ? null : { x: item.at, y: -item.at },
    )
    const xy = await run(layout, graph)
    expect([point(xy, 0), point(xy, 1), point(xy, 2)]).toEqual([
      [1, -1],
      [2, -2],
      [0, 0],
    ])
    const map = new Map([['n0', { x: 1, y: 1 }]])
    expect(placed(map).options).toEqual({ positions: map })
    expect(placed(map).name).toBe('placed')
    expect(placed(map).incremental).toBe(false)
  })
})

describe('layout options', () => {
  it('types orders, centers and roots', () => {
    grid<{ rank: number }>({ order: (a, b) => a.rank - b.rank, columns: 3 })
    // @ts-expect-error
    grid({ order: 'name' })
    rings({ center: 'a', order: 'degree', spacing: 40 })
    radial({ root: ['a', 1] })
    radial({ root: new Set<Key>(['a', 1]) })
    // @ts-expect-error
    radial({ root: {} })
  })
})

describe('instant layouts with groups', () => {
  it('lays each group out as a block and keeps the containers apart', async () => {
    const ranked = rings({ rank: (item: unknown) => (item === undefined ? 1 : 0) })
    for (const layout of [grid(), rings(), ranked, radial()]) {
      const { graph, members } = groupedGraph()
      const xy = await run(layout, graph)
      expect(smallestGap(graph, xy)).toBeGreaterThan(8)
      const group = members[3] ?? []
      expect(spread(xy, group)).toBeLessThan(spread(xy, members[0] ?? []))
    }
  })

  it('keeps the containers of a layered layout apart', async () => {
    const { graph } = groupedGraph()
    const xy = await run(layers(), graph)
    expect(smallestGap(graph, xy)).toBeGreaterThan(8)
  })

  it('leaves fixed members and the slots of the containers in place', async () => {
    const { graph } = groupedGraph()
    graph.movable[6] = 0
    const xy = await run(grid(), graph)
    expect(point(xy, 6)).toEqual(point(graph.xy, 6))
    expect(point(xy, 0)).toEqual(point(graph.xy, 0))
  })
})
