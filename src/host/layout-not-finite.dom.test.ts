import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { chains } from '../layouts/chains'
import { enableScopes } from '../layouts/scopes'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom, settleFrames } from '../testing/dom'
import type { Key, Layout, LayoutGraph, Point } from '../types'
import { createGraphHost, type GraphInstance } from './mount-graph'

interface Item {
  readonly id: string
  readonly parent?: string
}

type Place = (key: Key | undefined, index: number) => readonly [number, number] | undefined

const bad: readonly [string, readonly [number, number]][] = [
  ['NaN', [Number.NaN, 5]],
  ['infinity', [5, Number.POSITIVE_INFINITY]],
  ['too large for 32 bits', [-1e39, 5]],
]

let dom: FakeDom
let warnings: string[] = []

beforeAll(() => {
  enableScopes()
})

beforeEach(() => {
  dom = installDom()
  warnings = []
  vi.spyOn(console, 'warn').mockImplementation((message: string) => {
    warnings.push(message)
  })
})

afterEach(() => {
  dom.restore()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function placedBy(graph: LayoutGraph, place: Place): Float32Array {
  const xy = Float64Array.from(graph.xy)
  for (let index = 0; index < graph.capacity; index++) {
    if (graph.movable[index] !== 1) continue
    const point = place(graph.keys[index], index)
    if (point) xy.set(point, index * 2)
  }
  return xy as unknown as Float32Array
}

function custom(place: Place, progress?: Place): Layout {
  return {
    name: 'custom',
    options: { place, progress },
    start(graph, listener) {
      queueMicrotask(() => {
        if (progress) {
          listener.progress(placedBy(graph, progress), 0.25)
          listener.progress(placedBy(graph, progress), 0.5)
        }
        listener.end(placedBy(graph, place))
      })
      return { pin: () => {}, stop: () => {} }
    },
  }
}

function mount(definition: ReturnType<typeof defineGraph>, folded?: Key[]): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    { definition, ariaLabel: 'Sample graph', ...(folded ? { initialFolded: folded } : {}) },
    fakeRenderer,
  )
  dom.flushFrames()
  return graph
}

function plain(layout: Layout | null = null, duration = 0): GraphInstance {
  return mount(
    defineGraph({
      marks: [nodes<Item>([{ id: 'a' }, { id: 'b' }, { id: 'c' }])],
      layout,
      transitions: { layout: duration },
    }),
  )
}

function settle(graph: GraphInstance): Promise<void> {
  return settleFrames(graph, dom.flushFrames)
}

function expectFinite(graph: GraphInstance): void {
  const view = graph.view.get()
  expect([view.x, view.y, view.zoom].every(Number.isFinite)).toBe(true)
  for (const { x, y } of graph.positions.snapshot().values()) {
    expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true)
  }
}

describe('a layout that gives a node a position that is not finite', () => {
  it.each(
    bad.flatMap(([name, point]) => [0, 50].map((duration) => [name, duration, point] as const)),
  )('leaves that node where it is and moves the others: %s, %i ms', async (_, duration, point) => {
    const graph = plain()
    const before = graph.positions.get('b')
    const layout = custom((key, index) => (key === 'b' ? point : [index * 100, 40]))
    const done = graph.layout.run(layout, { duration, fit: true })
    await settle(graph)
    expect(await done).toBe(true)
    dom.flushFrames()
    expect(graph.positions.get('b')).toEqual(before)
    expect(graph.positions.get('a')).toEqual({ x: 0, y: 40 })
    expect(graph.positions.get('c')).toEqual({ x: 200, y: 40 })
    expectFinite(graph)
    expect(warnings).toEqual([expect.stringContaining('"custom"')])
    graph.destroy()
  })

  it('keeps the view finite on the first automatic run', async () => {
    const graph = plain(custom((key, index) => (key === 'b' ? [Number.NaN, 0] : [index * 100, 40])))
    await settle(graph)
    dom.flushFrames()
    expectFinite(graph)
    expect(graph.positions.get('c')).toEqual({ x: 200, y: 40 })
    graph.destroy()
  })

  it('leaves the node where the last good progress put it', async () => {
    const graph = plain()
    let steps = 0
    const progress: Place = (key, index) => {
      if (key !== 'b') return [index * 10, 1]
      return steps++ === 0 ? [7, 8] : [Number.NaN, 9]
    }
    const place: Place = (key, index) => (key === 'b' ? [Number.NaN, 0] : [index * 100, 40])
    expect(await graph.layout.run(custom(place, progress))).toBe(true)
    expect(graph.positions.get('b')).toEqual({ x: 7, y: 8 })
    expect(graph.positions.get('c')).toEqual({ x: 200, y: 40 })
    expect(warnings).toHaveLength(1)
    graph.destroy()
  })

  it.each([undefined, 'ignored'] as const)(
    'computes its present position, others: %s',
    async (others) => {
      const graph = plain()
      const before = graph.positions.get('b') as Point
      const layout = custom((key, index) => (key === 'b' ? [Number.NaN, 0] : [index * 100, 40]))
      const computed = await graph.layout.compute(layout, { keys: ['b', 'c'], others })
      expect(computed.get('b')).toEqual(before)
      expect(computed.get('c')?.y).toBe(40)
      expect(warnings).toHaveLength(1)
      graph.destroy()
    },
  )
})

describe('a layout of a group that gives a position that is not finite', () => {
  const items: Item[] = [
    { id: 'g' },
    { id: 'a', parent: 'g' },
    { id: 'b', parent: 'g' },
    { id: 'c', parent: 'g' },
    { id: 'd' },
  ]
  const grouped = (inner: Layout | null, top: Layout | null, folded = false) =>
    mount(
      defineGraph({
        marks: [
          nodes<Item>(items, {
            parent: 'parent',
            ...(inner ? { container: { layout: inner } } : {}),
          }),
        ],
        layout: null,
        transitions: { layout: 0 },
        ...(top ? { layout: top } : {}),
      }),
      folded ? ['g'] : undefined,
    )

  it('keeps the group and the graph around it finite', async () => {
    const inner = custom((key, index) => (key === 'b' ? [Number.NaN, 0] : [index * 100, 0]))
    const graph = grouped(inner, null)
    await settle(graph)
    expect(await graph.layout.run()).toBe(true)
    dom.flushFrames()
    expectFinite(graph)
    const [a, c] = [graph.positions.get('a') as Point, graph.positions.get('c') as Point]
    expect(c.x - a.x).toBeCloseTo(200, 0)
    expect(warnings.length).toBeGreaterThan(0)
    graph.destroy()
  })

  it.each([
    ['not finite', Number.NaN],
    ['at the limit of 32 bits', 3.4028e38],
  ])('leaves a group in place when its members cannot follow it: %s', async (_, x) => {
    const inner = custom((_key, index) => [index * 1e35, 0])
    const top = custom((key) => (key === 'g' ? [x, 0] : [50, 50]))
    const graph = grouped(inner, top)
    await settle(graph)
    await graph.layout.run()
    dom.flushFrames()
    expectFinite(graph)
    graph.destroy()
  })

  it('keeps the members of a folded group finite when it moves near the limit', async () => {
    const graph = grouped(null, null)
    graph.positions.set([
      ['a', { x: 1e38, y: 0 }],
      ['b', { x: -3e38, y: 0 }],
      ['c', { x: 0, y: 0 }],
    ])
    graph.groups.fold(['g'])
    dom.flushFrames()
    const layout = custom((key) => (key === 'g' ? [3.4e38, 0] : [0, 0]))
    await graph.layout.run(layout)
    graph.groups.unfold(['g'])
    dom.flushFrames()
    expectFinite(graph)
    graph.groups.fold(['g'])
    dom.flushFrames()
    graph.positions.set([['g', { x: -3.4e38, y: 0 }]], { duration: 20 })
    await settle(graph)
    graph.groups.unfold(['g'])
    dom.flushFrames()
    expectFinite(graph)
    graph.destroy()
  })
})

it('reports only the members a folded group could carry', () => {
  const graph = mount(
    defineGraph({
      marks: [
        nodes<Item>([{ id: 'g' }, { id: 'a', parent: 'g' }, { id: 'b', parent: 'g' }], {
          parent: 'parent',
        }),
      ],
      layout: null,
    }),
  )
  graph.groups.fold(['g'])
  dom.flushFrames()
  graph.positions.set([['g', { x: 0, y: 0 }]])
  graph.positions.set([['a', { x: 1e38, y: 0 }]])
  const before = graph.positions.get('a') as Point
  const reports: ReadonlyMap<Key, Point>[] = []
  graph.on('positionchange', ({ positions }) => reports.push(positions))
  graph.positions.set([['g', { x: 3.4e38, y: 0 }]])
  expect(graph.positions.get('a')).toEqual(before)
  expect(reports.map((moved) => [...moved.keys()])).toEqual([['b']])
  graph.destroy()
})

it('keeps the nodes around a heart whose layout loses one of its exits', async () => {
  const heart = custom((key, index) => (key === 'x' ? [Number.NaN, 0] : [index * 100, 0]))
  const links = [
    ['x', 'y'],
    ['y', 'z'],
    ['z', 'x'],
    ['x', 'm'],
    ['m', 'y'],
  ].map(([from, to]) => ({ id: `${from}${to}`, from: from as string, to: to as string }))
  const graph = mount(
    defineGraph({
      marks: [
        nodes<Item>(['x', 'y', 'z', 'm'].map((id) => ({ id }))),
        edges(links, { source: 'from', target: 'to' }),
      ],
      layout: null,
      transitions: { layout: 0 },
    }),
  )
  const before = graph.positions.snapshot()
  await graph.layout.run(chains({ exits: ['x', 'y', 'z'], heart }))
  expectFinite(graph)
  expect(graph.positions.get('m')).not.toEqual(before.get('m'))
  graph.destroy()
})
