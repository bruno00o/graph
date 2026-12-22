import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Layout, LayoutGraph } from '../types'
import { chains } from './chains'
import { geo, grid, layers, placed, radial, rings } from './index'

interface Row {
  readonly id: string
  readonly info: { readonly v: number } | null
}

const values = [5, null, 3, 1, null, 4, 2, 0]
const links: [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 0],
]

const row = (id: string, value: number | null): Row => ({
  id,
  info: value === null ? null : { v: value },
})

const v = (item: Row): number => (item.info as { v: number }).v
const absent = (item: Row): number | undefined => item.info?.v
const byValue = () => (a: Row, b: Row) => v(a) - v(b)
const unreadLast = (a: Row, b: Row) => (absent(a) ?? 100) - (absent(b) ?? 100)

function sample(given: Partial<LayoutGraph> = {}): LayoutGraph {
  const capacity = given.capacity ?? values.length
  const items = Array.from({ length: capacity }, (_, at) => row(`n${at}`, values[at] ?? null))
  const lines = links.map((_, at) => row(`e${at}`, values[at] ?? null))
  return {
    capacity,
    alive: new Uint8Array(capacity).fill(1),
    movable: new Uint8Array(capacity).fill(1),
    xy: Float32Array.from({ length: capacity * 2 }, (_, at) => (at * 37) % 200),
    radius: new Float32Array(capacity).fill(8),
    edges: Uint32Array.from(links.flat()),
    keys: items.map((item) => item.id),
    datum: (index) => items[index],
    edgeDatum: (edge) => lines[edge],
    ...given,
  }
}

function grouped(): LayoutGraph {
  const inside = [0, 2]
  const at = values.length
  const parent = new Int32Array(at + 1).fill(-1)
  for (const index of inside) parent[index] = at
  return sample({
    capacity: at + 1,
    alive: Uint8Array.from({ length: at + 1 }, (_, index) => (index < at ? 1 : 0)),
    keys: Array.from({ length: at + 1 }, (_, index) => `n${index}`),
    datum: (index) => row(`n${index}`, index < at ? index : 9),
    groups: {
      order: Uint32Array.of(at),
      parent,
      padding: new Float32Array(at + 1).fill(8),
      circle: new Uint8Array(at + 1),
    },
  })
}

function place(layout: Layout<never>, graph: LayoutGraph): Promise<Float32Array> {
  return new Promise((resolve, reject) => {
    layout.start(graph as never, { progress: () => {}, end: resolve, fail: reject })
  })
}

let errors: unknown[] = []

beforeEach(() => {
  errors = []
  vi.spyOn(console, 'error').mockImplementation((error: unknown) => {
    errors.push(error)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const cases: [string, () => Layout<Row>, () => Layout<Row>][] = [
  ['order of grid', () => grid({ order: byValue() }), () => grid({ order: unreadLast })],
  ['order of rings', () => rings({ order: byValue() }), () => rings({ order: unreadLast })],
  [
    'rank of rings',
    () => rings<Row>({ rank: (item) => v(item) }),
    () => rings<Row>({ rank: absent as typeof v }),
  ],
  [
    'rank of layers',
    () => layers<Row>({ rank: (item) => v(item) }),
    () => layers<Row>({ rank: absent as typeof v }),
  ],
  ...(['edgeSpan', 'edgeWeight'] as const).map((name): (typeof cases)[number] => [
    `${name} of layers`,
    () => layers<Row, Row>({ [name]: (item: Row) => v(item) }),
    () => layers<Row, Row>({ [name]: absent }),
  ]),
  [
    'edgeRanked of layers',
    () => layers<Row, Row>({ edgeRanked: (item) => v(item) > 2 }),
    () => layers<Row, Row>({ edgeRanked: (item) => item.info === null || v(item) > 2 }),
  ],
  ...(['longitude', 'latitude'] as const).map((name): (typeof cases)[number] => [
    `${name} of geo`,
    () => geo<Row>({ longitude: () => 1, latitude: () => 1, [name]: (item: Row) => v(item) }),
    () => geo<Row>({ longitude: () => 1, latitude: () => 1, [name]: absent }),
  ]),
  [
    'order of geo',
    () => geo<Row>({ longitude: () => 1, latitude: () => 1, order: byValue() }),
    () => geo<Row>({ longitude: () => 1, latitude: () => 1, order: unreadLast }),
  ],
  [
    'function of placed',
    () => placed<Row>((item) => ({ x: v(item) * 100, y: 0 })),
    () => placed<Row>((item) => (item.info ? { x: v(item) * 100, y: 0 } : null)),
  ],
  [
    'exits of chains',
    () => chains<Row>({ exits: (item) => v(item) > 2 }),
    () => chains<Row>({ exits: (item) => item.info !== null && v(item) > 2 }),
  ],
]

describe('a layout option that throws on an item', () => {
  it.each(cases)('counts as absent for that item: %s', async (_, throwing, reading) => {
    const expected = await place(reading(), sample())
    expect(errors).toEqual([])
    const graph = sample()
    const layout = throwing()
    expect(await place(layout, graph)).toEqual(expected)
    expect(expected).not.toEqual(graph.xy)
    expect(errors).toEqual([expect.any(TypeError)])
    await place(layout, graph)
    expect(errors).toHaveLength(1)
  })

  it('reads a field whose getter throws the same way', async () => {
    const items = values.map((value, at) =>
      value === null
        ? {
            get rank(): number {
              throw new Error(`rank ${at}`)
            },
          }
        : { rank: value },
    )
    const known = values.map((value) => (value === null ? {} : { rank: value }))
    const graph = (data: readonly object[]) => sample({ datum: (index) => data[index] })
    for (const create of [() => rings({ rank: 'rank' }), () => layers({ rank: 'rank' })]) {
      errors = []
      const expected = await place(create(), graph(known))
      expect(await place(create(), graph(items))).toEqual(expected)
      expect(errors).toEqual([new Error('rank 1')])
    }
  })

  it('keeps every node when the order fails on a pair and on neither item alone', async () => {
    const order = (a: Row, b: Row) => {
      if (a !== b && (a.info === null || b.info === null)) throw new Error('pair')
      return 0
    }
    const xy = await place(grid<Row>({ order, columns: 1 }), sample())
    const rows = new Set(Array.from({ length: values.length }, (_, at) => xy[at * 2 + 1]))
    expect(rows.size).toBe(values.length)
    expect(errors).toHaveLength(1)
  })

  it.each([
    ['grid', () => grid<Row>({ order: byValue() })],
    ['rings', () => rings<Row>({ rank: (item) => v(item) })],
    ['chains', () => chains<Row>({ exits: (item) => v(item) > 2 })],
  ])('stays silent for the nodes outside a group, which have no item: %s', async (_, create) => {
    const graph = grouped()
    const xy = await place(create(), graph)
    expect(xy).not.toEqual(graph.xy)
    expect(xy.every(Number.isFinite)).toBe(true)
    expect(errors).toEqual([])
  })

  it('still fails when the layout itself throws', async () => {
    const graph = sample()
    Object.defineProperty(graph, 'radius', {
      get() {
        throw new Error('broken graph')
      },
    })
    await expect(place(radial(), graph)).rejects.toThrow('broken graph')
    expect(errors).toEqual([])
  })
})
