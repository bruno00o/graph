import { describe, expect, it, vi } from 'vitest'
import type { BundlePaths, RouteGraph } from '../types'
import { type ElbowRoutingOptions, elbowRouting } from './index'

interface Box {
  readonly x: number
  readonly y: number
  readonly half?: readonly [number, number]
  readonly port?: number
}

function route(
  boxes: readonly Box[],
  ends: readonly number[],
  options?: ElbowRoutingOptions,
): [number, number][][] {
  const count = ends.length / 2
  const graph = {
    edges: Uint32Array.from({ length: count }, (_, edge) => edge),
    ends: Uint32Array.from(ends),
    xy: Float32Array.from(boxes.flatMap(({ x, y }) => [x, y])),
    extents: Float32Array.from(boxes.flatMap(({ half }) => half ?? [5, 5])),
    parents: new Int32Array(boxes.length).fill(-1),
    ...(boxes.some(({ port }) => port)
      ? { ports: Float32Array.from(boxes.flatMap(({ port = 0 }) => [port, port])) }
      : {}),
    datum: () => undefined,
  } as unknown as RouteGraph
  const end = vi.fn<(paths: BundlePaths) => void>()
  elbowRouting(options).start(graph, { end })
  const [paths] = end.mock.calls.flat()
  if (!paths) throw new Error('no paths')
  expect(end).toHaveBeenCalledTimes(1)
  const { offsets, points } = paths
  expect(points).toHaveLength((offsets[count] ?? 0) * 2)
  return Array.from({ length: count }, (_, edge) => {
    const path: [number, number][] = []
    for (let k = offsets[edge] ?? 0; k < (offsets[edge + 1] ?? 0); k++) {
      path.push([points[k * 2] ?? Number.NaN, points[k * 2 + 1] ?? Number.NaN])
    }
    return path
  })
}

describe('elbowRouting', () => {
  it('goes down from the parent, then into the side of the child', () => {
    const boxes = [
      { x: 0, y: 0 },
      { x: 30, y: 20 },
      { x: 30, y: 60 },
    ]
    expect(route(boxes, [0, 1, 0, 2])).toEqual([
      [
        [0, 0],
        [0, 20],
        [30, 20],
      ],
      [
        [0, 0],
        [0, 60],
        [30, 60],
      ],
    ])
  })

  it('puts the trunk of a wide box halfway to where its children start', () => {
    const boxes: Box[] = [
      { x: 60, y: 0, half: [60, 11] },
      { x: 56, y: 30, half: [30, 11] },
      { x: 90, y: 60, half: [64, 11] },
    ]
    expect(route(boxes, [0, 1, 0, 2])).toEqual([
      [
        [13, 0],
        [13, 30],
        [56, 30],
      ],
      [
        [13, 0],
        [13, 60],
        [90, 60],
      ],
    ])
  })

  it('turns the path around when edges point from child to parent', () => {
    const boxes = [
      { x: 0, y: 0 },
      { x: 30, y: 20 },
    ]
    expect(route(boxes, [1, 0], { trunk: 'target' })).toEqual([
      [
        [30, 20],
        [0, 20],
        [0, 0],
      ],
    ])
  })

  it('stays inside a parent that does not fill its box', () => {
    const boxes: Box[] = [
      { x: 0, y: 0, half: [40, 40], port: 12 },
      { x: 0, y: 80, half: [20, 5] },
    ]
    expect(route(boxes, [0, 1])[0]?.[0]).toEqual([-12, 0])
  })

  it('follows children dragged out of their row', () => {
    const wide = [40, 10] as const
    const parent: Box = { x: 0, y: 0, half: wide }
    const to = (x: number, y: number) => route([parent, { x, y, half: wide }], [0, 1])[0]
    expect(to(-100, 60)).toEqual([
      [0, 0],
      [0, 60],
      [-100, 60],
    ])
    expect(to(100, -60)).toEqual([
      [0, 0],
      [0, -60],
      [100, -60],
    ])
    expect(to(-10, 60)).toEqual([
      [0, 0],
      [0, 60],
    ])
    expect(to(200, 6)).toEqual([
      [0, 6],
      [200, 6],
    ])
    expect(to(60, 6)).toEqual([
      [0, 0],
      [60, 6],
    ])
  })

  it('reports nothing for a graph without edges to route', () => {
    expect(route([{ x: 0, y: 0 }], [])).toEqual([])
  })

  it('resolves its options, and refuses an unknown trunk', () => {
    const { name, options, radius, maxEdges } = elbowRouting()
    expect({ name, options, radius, maxEdges }).toEqual({
      name: 'elbow',
      options: { trunk: 'source' },
      radius: 6,
      maxEdges: 50_000,
    })
    expect(elbowRouting({ radius: -2, maxEdges: Number.NaN })).toMatchObject({
      radius: 0,
      maxEdges: 50_000,
    })
    expect(elbowRouting({ radius: Number.NaN, maxEdges: -1 })).toMatchObject({
      radius: 6,
      maxEdges: 0,
    })
    expect(elbowRouting({ maxEdges: Number.POSITIVE_INFINITY }).maxEdges).toBeGreaterThan(1e9)
    // @ts-expect-error
    expect(() => elbowRouting({ trunk: 'both' })).toThrow(TypeError)
  })
})
