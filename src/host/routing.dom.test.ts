import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BridgeFinder } from '../core/bridges'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { stackedLayers } from '../tilt'
import type { BridgeOptions, BundleListener, BundlePaths, EdgeRouting, RouteGraph } from '../types'
import { createGraphHost, type GraphInstance } from './mount-graph'
import type { RenderInput } from './renderer'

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

interface FakeRun {
  readonly graph: RouteGraph
  readonly listener: BundleListener
  stopped: boolean
}

function fakeRouting(radius = 0, maxEdges = 1000) {
  const runs: FakeRun[] = []
  const routing: EdgeRouting = {
    name: 'fake',
    options: {},
    radius,
    maxEdges,
    start(graph, listener) {
      const run: FakeRun = { graph, listener, stopped: false }
      runs.push(run)
      return {
        stop: () => {
          run.stopped = true
        },
      }
    },
  }
  return { routing, runs }
}

function elbows(graph: RouteGraph): BundlePaths {
  const offsets = new Uint32Array(graph.edges.length + 1)
  const points: number[] = []
  graph.edges.forEach((_, at) => {
    const source = graph.ends[at * 2] ?? 0
    const target = graph.ends[at * 2 + 1] ?? 0
    const ax = graph.xy[source * 2] ?? 0
    const ay = graph.xy[source * 2 + 1] ?? 0
    const bx = graph.xy[target * 2] ?? 0
    const by = graph.xy[target * 2 + 1] ?? 0
    points.push(ax, ay, ax, by, bx, by)
    offsets[at + 1] = (offsets[at] ?? 0) + 3
  })
  return { offsets, points: new Float32Array(points) }
}

const items: Item[] = [
  { id: 'a', x: 0, y: 0 },
  { id: 'b', x: 400, y: 300 },
  { id: 'c', x: -200, y: 150 },
  { id: 'd', x: 300, y: 150 },
]

const links: Link[] = [
  { id: 'ab', from: 'a', to: 'b' },
  { id: 'aa', from: 'a', to: 'a' },
]

const twins: Link[] = [...links, { id: 'ab2', from: 'a', to: 'b' }]

const others: Link[] = [{ id: 'cd', from: 'c', to: 'd' }]

interface Options {
  readonly routing?: EdgeRouting | null
  readonly bridges?: BridgeOptions | boolean | null
  readonly skip?: string
  readonly layered?: boolean
  readonly merged?: boolean
  readonly far?: boolean
  readonly tilt?: boolean
  readonly items?: readonly Item[]
  readonly color?: string
  readonly size?: number
  readonly shape?: 'circle' | 'box'
  readonly units?: 'screen'
}

function definition(options: Options) {
  return defineGraph({
    marks: [
      edges(options.merged ? twins : links, {
        source: 'from',
        target: 'to',
        route: (link) => link.id !== options.skip,
        merge: options.merged ?? false,
        ...(options.layered ? { layer: 'main' as const } : {}),
      }),
      edges(others, {
        source: 'from',
        target: 'to',
        route: (link) => link.id !== options.skip,
        ...(options.far ? { minZoom: () => 2 } : {}),
        ...(options.layered ? { layer: 'other' as const } : {}),
      }),
      nodes<Item>(options.items ?? items, {
        x: 'x',
        y: 'y',
        size: () => options.size ?? 20,
        color: () => options.color ?? '#336699',
        shape: () => options.shape ?? 'circle',
        width: () => 20,
        units: options.units ?? 'world',
      }),
    ],
    states: { off: { hide: true } },
    routing: options.routing ?? null,
    bridges: options.bridges ?? null,
    tilt: options.tilt ? stackedLayers() : null,
  })
}

let dom: FakeDom
let input: RenderInput | null = null

function mount(options: Options): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: definition(options),
      ariaLabel: 'graphe',
      initialView: { x: 100, y: 150, zoom: 1 },
    },
    () => ({
      ...fakeRenderer(),
      sync: (next) => {
        input = next
      },
    }),
  )
  dom.flushFrames()
  return graph
}

function settle(): void {
  vi.advanceTimersByTime(200)
  dom.flushFrames()
}

function routed(runs: readonly FakeRun[]): FakeRun {
  const run = runs.at(-1)
  if (!run) throw new Error('no run')
  run.listener.end(elbows(run.graph))
  dom.flushFrames()
  return run
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  dom = installDom()
  input = null
})

afterEach(() => {
  dom.restore()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('edge routing in the host', () => {
  it('routes once nodes stand still, without loops, and draws the routes', () => {
    const { routing, runs } = fakeRouting()
    const graph = mount({ routing })
    expect(runs).toHaveLength(0)
    settle()
    const run = runs[0]
    if (!run) throw new Error('no run')
    expect(Array.from(run.graph.edges).map((index) => run.graph.keys[index])).toEqual(['ab', 'cd'])
    expect(run.graph.extents[0]).toBeCloseTo(10)
    expect(run.graph.parents[0]).toBe(-1)
    expect(graph.store.get().routing.running).toBe(true)
    expect(graph.store.get().bundling.running).toBe(false)
    routed(runs)
    expect(graph.store.get().routing.running).toBe(false)
    expect(input?.bundles?.bundled).toBe(2)
    expect(input?.bundles?.lanes).toBe(false)
    expect(input?.bundles?.measured).toBe(true)
  })

  it('leaves out the edges with route false', () => {
    const { routing, runs } = fakeRouting()
    mount({ routing, skip: 'cd' })
    settle()
    const run = runs[0]
    expect(Array.from(run?.graph.edges ?? []).map((index) => run?.graph.keys[index])).toEqual([
      'ab',
    ])
  })

  it('picks a routed edge along its route', () => {
    const { routing, runs } = fakeRouting()
    const graph = mount({ routing })
    const point = graph.view.toScreen({ x: 0, y: 250 })
    expect(graph.pick(point)).toBeNull()
    settle()
    routed(runs)
    expect(graph.pick(point)?.key).toBe('ab')
  })

  it('resolves run once the routes are drawn, and reroutes after a move', async () => {
    const { routing, runs } = fakeRouting()
    const graph = mount({ routing })
    const done = graph.routing.run()
    routed(runs)
    await expect(done).resolves.toBe(true)
    await expect(graph.bundling.run()).resolves.toBe(false)
    graph.positions.set([['b', { x: 500, y: 300 }]])
    dom.flushFrames()
    expect(input?.bundles?.bundled).toBe(2)
    settle()
    expect(runs).toHaveLength(2)
    expect(runs[1]?.graph.xy[2]).toBe(500)
  })

  it('redraws a new radius without routing again', () => {
    const first = fakeRouting(0)
    const graph = mount({ routing: first.routing })
    settle()
    routed(first.runs)
    const rounder = fakeRouting(8)
    graph.update({ definition: definition({ routing: rounder.routing }) })
    settle()
    expect(rounder.runs).toHaveLength(0)
    expect(input?.bundles?.bundled).toBe(2)
  })

  it('keeps edges straight above maxEdges', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { routing, runs } = fakeRouting(0, 1)
    const graph = mount({ routing })
    await expect(graph.routing.run()).resolves.toBe(false)
    expect(runs).toHaveLength(0)
  })

  it('routes merged parallel edges once', () => {
    const { routing, runs } = fakeRouting()
    mount({ routing, merged: true })
    settle()
    const run = runs.at(-1)
    expect(run?.graph.edges).toHaveLength(2)
  })

  it('routes neither hidden edges nor around hidden nodes, and routes again when they show', () => {
    const { routing, runs } = fakeRouting()
    const graph = mount({ routing, far: true })
    graph.states.set('off', { nodes: ['d'] })
    settle()
    const run = runs.at(-1)
    expect(Array.from(run?.graph.edges ?? []).map((index) => run?.graph.keys[index])).toEqual([
      'ab',
    ])
    expect(run?.graph.extents[3 * 2]).toBe(0)
    graph.states.set('off', {})
    dom.flushFrames()
    settle()
    expect(runs.at(-1)?.graph.extents[3 * 2]).toBeCloseTo(10)
    expect(runs.at(-1)?.graph.edges).toHaveLength(1)
    routed(runs)
    graph.view.set({ x: 100, y: 150, zoom: 3 })
    dom.flushFrames()
    settle()
    expect(runs.at(-1)?.graph.edges).toHaveLength(2)
  })

  it('routes only the edges of shown layers', () => {
    const { routing, runs } = fakeRouting()
    const graph = mount({ routing, layered: true })
    graph.layers.hide(['other'])
    settle()
    const run = runs.at(-1)
    expect(Array.from(run?.graph.edges ?? []).map((index) => run?.graph.keys[index])).toEqual([
      'ab',
    ])
  })
})

describe('edge routing while the graph changes', () => {
  beforeEach(() => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  })

  function slowRouting(duration: number) {
    const starts: RouteGraph[] = []
    let ends = 0
    const routing: EdgeRouting = {
      name: 'slow',
      options: {},
      radius: 0,
      maxEdges: 1000,
      start(graph, listener) {
        starts.push(graph)
        const timer = setTimeout(() => {
          ends++
          listener.end(elbows(graph))
        }, duration)
        return { stop: () => clearTimeout(timer) }
      },
    }
    return { routing, starts, ends: () => ends }
  }

  function moved(x: number): Item[] {
    return items.map((item) => (item.id === 'b' ? { ...item, x } : item))
  }

  function advance(ms: number): void {
    vi.advanceTimersByTime(ms)
    dom.runFrames(performance.now())
  }

  it('does not route again when only the look of nodes changes', () => {
    const { routing, runs } = fakeRouting()
    const graph = mount({ routing })
    settle()
    routed(runs)
    graph.update({ definition: definition({ routing, color: '#cc3300' }) })
    dom.flushFrames()
    settle()
    expect(runs).toHaveLength(1)
    expect(input?.bundles?.bundled).toBe(2)
    expect(graph.store.get().routing.running).toBe(false)
  })

  it('keeps a run in progress when only the look of nodes changes', () => {
    const { routing, runs } = fakeRouting()
    const graph = mount({ routing })
    settle()
    graph.update({ definition: definition({ routing, color: '#cc3300' }) })
    dom.flushFrames()
    settle()
    expect(runs).toHaveLength(1)
    expect(runs[0]?.stopped).toBe(false)
  })

  it('routes again when a node changes size, shape or place', () => {
    const { routing, runs } = fakeRouting()
    const graph = mount({ routing })
    settle()
    routed(runs)
    const changes: Options[] = [
      { routing, size: 30 },
      { routing, size: 30, shape: 'box' },
      { routing, size: 30, shape: 'box', items: moved(500) },
    ]
    changes.forEach((options, at) => {
      graph.update({ definition: definition(options) })
      dom.flushFrames()
      settle()
      expect(runs).toHaveLength(at + 2)
      routed(runs)
    })
  })

  it('routes again an edge taken out of the routing and put back at once', () => {
    const { routing, runs } = fakeRouting()
    const graph = mount({ routing })
    settle()
    routed(runs)
    graph.update({ definition: definition({ routing, skip: 'cd' }) })
    dom.flushFrames()
    graph.update({ definition: definition({ routing }) })
    dom.flushFrames()
    settle()
    expect(runs).toHaveLength(2)
    routed(runs)
    expect(input?.bundles?.bundled).toBe(2)
  })

  it('routes an edge left out and put back while a run was ending', () => {
    const { routing, runs } = fakeRouting()
    const graph = mount({ routing })
    settle()
    graph.update({ definition: definition({ routing, skip: 'cd' }) })
    dom.flushFrames()
    routed(runs)
    expect(input?.bundles?.bundled).toBe(1)
    graph.update({ definition: definition({ routing }) })
    dom.flushFrames()
    settle()
    expect(runs).toHaveLength(2)
    routed(runs)
    expect(input?.bundles?.bundled).toBe(2)
  })

  it('routes again when an item its routing read changes', () => {
    const reads: unknown[] = []
    const fake = fakeRouting()
    const routing: EdgeRouting = {
      ...fake.routing,
      start(graph, listener) {
        reads.push(graph.datum(graph.edges[0] ?? 0))
        return fake.routing.start(graph, listener)
      },
    }
    const at = (link: Link, color: string) =>
      defineGraph({
        marks: [
          edges([link], { source: 'from', target: 'to' }),
          nodes<Item>(items, { x: 'x', y: 'y', color: () => color }),
        ],
        routing,
      })
    const link = { id: 'ab', from: 'a', to: 'b' }
    const graph = mount({ routing })
    graph.update({ definition: at(link, '#111111') })
    dom.flushFrames()
    settle()
    routed(fake.runs)
    const before = reads.length
    graph.update({ definition: at(link, '#222222') })
    dom.flushFrames()
    settle()
    expect(reads).toHaveLength(before)
    const next = { ...link }
    graph.update({ definition: at(next, '#333333') })
    dom.flushFrames()
    settle()
    expect(reads).toHaveLength(before + 1)
    expect(reads.at(-1)).toBe(next)
  })

  it.each([
    ['sizes', (step: number): Options => ({ size: 20 + step })],
    ['positions', (step: number): Options => ({ items: moved(400 + step) })],
  ])('finishes routes while %s change faster than it computes', (_, change) => {
    const { routing, starts, ends } = slowRouting(600)
    const graph = mount({ routing })
    let step = 0
    for (; step < 12; step++) {
      graph.update({ definition: definition({ ...change(step + 1), routing }) })
      for (let at = 0; at < 20; at++) advance(20)
    }
    expect(ends()).toBeGreaterThanOrEqual(3)
    expect(input?.bundles?.bundled).toBe(2)
    for (let at = 0; at < 100; at++) advance(20)
    const count = starts.length
    expect(graph.store.get().routing.running).toBe(false)
    expect(starts.at(-1)?.extents[2]).toBeCloseTo((change(step).size ?? 20) / 2)
    expect(starts.at(-1)?.xy[2]).toBe(change(step).items?.[1]?.x ?? 400)
    for (let at = 0; at < 100; at++) advance(20)
    expect(starts).toHaveLength(count)
  })

  it('routes nodes that never stand still', () => {
    const { routing, starts, ends } = slowRouting(50)
    const graph = mount({ routing })
    for (let step = 1; step <= 60; step++) {
      graph.update({ definition: definition({ routing, items: moved(400 + step) }) })
      for (let at = 0; at < 5; at++) advance(10)
    }
    expect(ends()).toBeGreaterThanOrEqual(2)
    for (let at = 0; at < 100; at++) advance(20)
    expect(starts.at(-1)?.xy[2]).toBe(460)
  })

  it('waits for the end of a layout however long it takes', () => {
    const { routing, starts } = slowRouting(50)
    const loose = items.map(({ id }) => ({ id }))
    const graph = mount({ routing, items: loose })
    settle()
    advance(100)
    const count = starts.length
    void graph.layout.run({
      name: 'endless',
      options: {},
      start: () => ({ pin: () => {}, stop: () => {} }),
    })
    graph.update({ definition: definition({ routing, items: loose, size: 30 }) })
    for (let at = 0; at < 150; at++) advance(20)
    expect(starts).toHaveLength(count)
    graph.layout.stop()
    for (let at = 0; at < 20; at++) advance(20)
    expect(starts).toHaveLength(count + 1)
  })

  it('keeps routes that arrive late attached to nodes that moved', () => {
    const { routing, runs } = fakeRouting()
    const graph = mount({ routing })
    settle()
    graph.positions.set([['b', { x: 450, y: 300 }]])
    dom.flushFrames()
    expect(runs[0]?.stopped).toBe(true)
    settle()
    graph.positions.set([['b', { x: 500, y: 300 }]])
    dom.flushFrames()
    expect(runs[1]?.stopped).toBe(false)
    routed(runs)
    const paths = input?.bundles
    if (!paths) throw new Error('no paths')
    const point = { x: 0, y: 0 }
    paths.point(0, paths.count(0) - 1, 0, 0, 500, 300, 0, 1, point)
    expect(point.x).toBeCloseTo(500)
    expect(point.y).toBeCloseTo(300)
    settle()
    settle()
    expect(runs).toHaveLength(3)
    expect(runs[2]?.graph.xy[2]).toBe(500)
  })

  it('resolves run when nodes come back to where they were routed', async () => {
    const { routing, runs } = fakeRouting()
    const graph = mount({ routing })
    const done = graph.routing.run()
    graph.positions.set([['b', { x: 450, y: 300 }]])
    dom.flushFrames()
    expect(runs[0]?.stopped).toBe(true)
    graph.positions.set([['b', { x: 400, y: 300 }]])
    dom.flushFrames()
    settle()
    routed(runs)
    await expect(done).resolves.toBe(true)
  })
})

describe('bridges in the host', () => {
  it('finds crossings of straight edges once nodes stand still', () => {
    const graph = mount({ bridges: true })
    settle()
    settle()
    const set = input?.bridges
    expect(set?.count).toBe(1)
    expect(set?.shape).toBe('arc')
    graph.positions.set([['d', { x: 200, y: 400 }]])
    dom.flushFrames()
    settle()
    settle()
    expect(input?.bridges ?? null).toBeNull()
  })

  it('jumps the horizontal segment of a route', () => {
    const { routing, runs } = fakeRouting()
    mount({ routing, bridges: { shape: 'gap' } })
    settle()
    routed(runs)
    settle()
    settle()
    const set = input?.bridges
    if (!set) throw new Error('no bridges')
    expect(set.shape).toBe('gap')
    expect(set.count).toBe(1)
    expect(set.countOf(2)).toBe(1)
    expect(set.data[set.firstOf(2) * 4]).toBe(0)
  })

  it('draws no bridges over an edge hidden by a state', () => {
    const graph = mount({ bridges: true })
    settle()
    settle()
    expect(input?.bridges?.count).toBe(1)
    graph.states.set('off', { edges: ['cd'] })
    dom.flushFrames()
    settle()
    settle()
    expect(input?.bridges ?? null).toBeNull()
  })

  it.each(['circle', 'box'] as const)(
    'follows the zoom when a %s has a size in pixels',
    (shape) => {
      const graph = mount({ bridges: true, units: 'screen', size: 40, shape })
      const at = (zoom: number) => {
        graph.view.set({ x: 100, y: 150, zoom })
        dom.flushFrames()
        settle()
        settle()
        return input?.bridges?.count ?? 0
      }
      expect([at(1), at(0.15), at(1), at(4)]).toEqual([1, 0, 1, 1])
    },
  )

  it('does not search again on a zoom when sizes are in world units', () => {
    const graph = mount({ bridges: true })
    settle()
    settle()
    const collect = vi.spyOn(BridgeFinder.prototype, 'collect')
    for (const zoom of [0.15, 1, 4]) {
      graph.view.set({ x: 100, y: 150, zoom })
      dom.flushFrames()
      settle()
      settle()
    }
    expect(collect).not.toHaveBeenCalled()
    expect(input?.bridges?.count).toBe(1)
  })

  it('draws no bridges without the option, or for a hidden layer', () => {
    mount({})
    settle()
    expect(input?.bridges ?? null).toBeNull()
    const graph = mount({ bridges: true, layered: true })
    settle()
    settle()
    expect(input?.bridges?.count).toBe(1)
    graph.layers.hide(['other'])
    settle()
    settle()
    expect(input?.bridges ?? null).toBeNull()
  })

  it('warns when tilt skips calculated bridges', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const graph = mount({ bridges: true, tilt: true })
    settle()
    settle()
    expect(input?.bridges?.count).toBe(1)
    warn.mockClear()
    graph.view.set({ x: 100, y: 150, zoom: 1, pitch: 0.6 })
    dom.flushFrames()
    expect(warn).toHaveBeenCalledWith('graph: edge bridges are not drawn while tilted')
  })

  it('does not warn about bridges without a crossing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const graph = mount({ bridges: true, tilt: true })
    graph.states.set('off', { edges: ['cd'] })
    dom.flushFrames()
    settle()
    settle()
    expect(input?.bridges ?? null).toBeNull()
    warn.mockClear()
    graph.view.set({ x: 100, y: 150, zoom: 1, pitch: 0.6 })
    dom.flushFrames()
    expect(warn).not.toHaveBeenCalledWith('graph: edge bridges are not drawn while tilted')
  })
})

describe('bridges while the graph changes', () => {
  beforeEach(() => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  })

  function advance(ms: number): void {
    vi.advanceTimersByTime(ms)
    dom.runFrames(performance.now())
  }

  function moved(x: number): Item[] {
    return items.map((item) => (item.id === 'b' ? { ...item, x } : item))
  }

  it.each([
    ['colors', (step: number): Options => ({ color: step % 2 === 0 ? '#111111' : '#222222' })],
    ['sizes', (step: number): Options => ({ size: 20 + (step % 5) })],
    ['positions', (step: number): Options => ({ items: moved(400 + step) })],
  ])('finds bridges while %s keep changing', (_, change) => {
    const graph = mount({ bridges: true })
    for (let step = 1; step <= 40; step++) {
      graph.update({ definition: definition({ ...change(step), bridges: true }) })
      for (let at = 0; at < 5; at++) advance(10)
    }
    expect(input?.bridges?.count).toBe(1)
  })

  it('ends a slow search while positions keep changing, then finds the last crossings', () => {
    const step = BridgeFinder.prototype.step
    const begun = new WeakMap<BridgeFinder, number>()
    vi.spyOn(BridgeFinder.prototype, 'step').mockImplementation(function (
      this: BridgeFinder,
      ...given
    ) {
      const start = begun.get(this) ?? performance.now()
      begun.set(this, start)
      return performance.now() - start < 600 ? null : step.apply(this, given)
    })
    const graph = mount({ bridges: true })
    for (let at = 1; at <= 30; at++) {
      graph.update({ definition: definition({ items: moved(400 + at), bridges: true }) })
      for (let turn = 0; turn < 10; turn++) advance(10)
    }
    expect(input?.bridges?.count).toBe(1)
    const apart = items.map((item) => (item.id === 'd' ? { ...item, x: 200, y: 400 } : item))
    graph.update({ definition: definition({ items: apart, bridges: true }) })
    for (let turn = 0; turn < 200; turn++) advance(10)
    expect(input?.bridges ?? null).toBeNull()
  })

  it('searches once for crossings that did not change', () => {
    const step = vi.spyOn(BridgeFinder.prototype, 'step')
    const graph = mount({ bridges: true })
    for (let turn = 0; turn < 40; turn++) advance(10)
    const searches = step.mock.calls.length
    expect(searches).toBeGreaterThan(0)
    graph.update({ definition: definition({ bridges: true, color: '#cc3300' }) })
    for (let turn = 0; turn < 40; turn++) advance(10)
    expect(step).toHaveBeenCalledTimes(searches)
    graph.update({ definition: definition({ bridges: true, size: 30 }) })
    for (let turn = 0; turn < 40; turn++) advance(10)
    expect(step.mock.calls.length).toBeGreaterThan(searches)
    expect(input?.bridges?.count).toBe(1)
  })
})
