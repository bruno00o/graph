import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { grid, placed } from '../layouts'
import { enableScopes } from '../layouts/scopes'
import { mapSurface } from '../map'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { LoadingSource } from '../testing/loading-source'
import { fakeMap } from '../testing/map'
import type { EdgeBundling, Key, Layout, LayoutGraph, LayoutListener } from '../types'
import type { GraphLayoutEndEvent } from './events'
import { createGraphHost, type GraphInstance } from './mount-graph'

vi.mock('../webgl/renderer', () => ({
  createWebglRenderer: () => fakeRenderer(),
  createSharedRenderer: () => fakeRenderer(),
}))

interface Item {
  readonly id: string
  readonly parent?: string
  readonly x?: number
  readonly y?: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

interface FakeRun {
  readonly name: string
  readonly graph: LayoutGraph
  readonly listener: LayoutListener
  stopped: boolean
}

const runs: FakeRun[] = []

function fake(name: string, options: object = {}): Layout {
  return {
    name,
    options,
    start(graph, listener) {
      const run: FakeRun = { name, graph, listener, stopped: false }
      runs.push(run)
      return {
        pin: () => {},
        stop: () => {
          run.stopped = true
        },
      }
    },
  }
}

function finish(run: FakeRun | undefined, step = 40): void {
  if (!run) throw new Error('no run')
  const { graph } = run
  const xy = Float32Array.from(graph.xy)
  let at = 0
  for (let index = 0; index < graph.capacity; index++) {
    if (graph.movable[index] !== 1) continue
    xy[index * 2] = at * step
    xy[index * 2 + 1] = 0
    at++
  }
  run.listener.end(xy)
}

const items: Item[] = [
  { id: 'g' },
  { id: 'h' },
  { id: 'a', parent: 'g' },
  { id: 'b', parent: 'g' },
  { id: 'c', parent: 'h' },
  { id: 'd', parent: 'h' },
  { id: 'e' },
]

const links: Link[] = [
  { id: 'ab', from: 'a', to: 'b' },
  { id: 'ac', from: 'a', to: 'c' },
  { id: 'de', from: 'd', to: 'e' },
]

let dom: FakeDom
const reported: unknown[] = []

function mount(definition: ReturnType<typeof defineGraph>): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(container, { definition, ariaLabel: 'graphe' }, fakeRenderer)
  dom.flushFrames()
  return graph
}

async function settle(): Promise<void> {
  for (let round = 0; round < 5; round++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    dom.flushFrames()
  }
}

beforeAll(() => {
  enableScopes()
})

beforeEach(() => {
  runs.length = 0
  reported.length = 0
  dom = installDom()
  vi.stubGlobal('reportError', (error: unknown) => {
    reported.push(error)
  })
})

afterEach(() => {
  dom.restore()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('a layout that throws', () => {
  const partly = (a: Item, b: Item) => {
    if (a.id === 'b' || b.id === 'b') throw new Error('boom')
    return b.id.localeCompare(a.id)
  }

  it('completes the run when the order of a grid throws on an item, which goes last', async () => {
    const graph = mount(
      defineGraph({
        marks: [nodes<Item>([{ id: 'a' }, { id: 'b' }, { id: 'c' }], {})],
        layout: null,
        transitions: { layout: 0 },
      }),
    )
    const ended: GraphLayoutEndEvent[] = []
    graph.on('layoutend', (event) => ended.push(event))
    let result: boolean | undefined
    void graph.layout.run(grid<Item>({ order: partly, columns: 1 })).then((completed) => {
      result = completed
    })
    await settle()
    expect(reported).toEqual([new Error('boom')])
    expect(graph.store.get().layout.running).toBe(false)
    expect(result).toBe(true)
    expect(ended).toEqual([{ name: 'grid', completed: true }])
    const keys = [...graph.positions.snapshot()].sort(([, a], [, b]) => a.y - b.y)
    expect(keys.map(([key]) => key)).toEqual(['c', 'a', 'b'])
    graph.destroy()
  })

  it('completes the run when the order of the layout of a group throws on an item', async () => {
    const graph = mount(
      defineGraph({
        marks: [
          nodes<Item>(items, {
            parent: 'parent',
            container: { layout: grid<Item>({ order: partly }) },
          }),
        ],
        layout: grid<Item>(),
        transitions: { layout: 0 },
      }),
    )
    const ended: GraphLayoutEndEvent[] = []
    graph.on('layoutend', (event) => ended.push(event))
    await settle()
    await new Promise((resolve) => setTimeout(resolve, 50))
    await settle()
    expect(graph.store.get().layout.running).toBe(false)
    expect(reported).toEqual([new Error('boom')])
    expect(ended).toEqual([{ name: 'grid', completed: true }])
    graph.destroy()
  })

  it('ends the run when the layout of a group throws, instead of running forever', async () => {
    const failure = new Error('lost')
    const broken: Layout = {
      name: 'broken',
      options: {},
      start(_, listener) {
        queueMicrotask(() => listener.fail?.(failure))
        return { pin: () => {}, stop: () => {} }
      },
    }
    const graph = mount(
      defineGraph({
        marks: [nodes<Item>(items, { parent: 'parent', container: { layout: broken } })],
        layout: grid<Item>(),
        transitions: { layout: 0 },
      }),
    )
    const ended: GraphLayoutEndEvent[] = []
    graph.on('layoutend', (event) => ended.push(event))
    await settle()
    await new Promise((resolve) => setTimeout(resolve, 50))
    await settle()
    expect(graph.store.get().layout.running).toBe(false)
    expect(new Set(reported)).toEqual(new Set([failure]))
    expect(ended).toEqual([{ name: 'grid', completed: false, error: failure }])
    graph.destroy()
  })

  it('reports the error of a layout whose start throws and leaves nothing running', async () => {
    const graph = mount(
      defineGraph({
        marks: [nodes<Item>([{ id: 'a' }, { id: 'b' }], {})],
        layout: null,
        transitions: { layout: 0 },
      }),
    )
    const failure = new Error('cannot start')
    const broken: Layout = {
      name: 'broken',
      options: {},
      start() {
        throw failure
      },
    }
    const ended: GraphLayoutEndEvent[] = []
    graph.on('layoutend', (event) => ended.push(event))
    expect(await graph.layout.run(broken)).toBe(false)
    expect(reported).toEqual([failure])
    expect(ended).toEqual([{ name: 'broken', completed: false, error: failure }])
    expect(graph.store.get().layout.running).toBe(false)
    graph.destroy()
  })

  it('ends the run on fail, leaves nodes where they are, and reports the error', async () => {
    const graph = mount(
      defineGraph({
        marks: [nodes<Item>([{ id: 'a' }, { id: 'b' }], {})],
        layout: null,
        transitions: { layout: 0 },
      }),
    )
    const before = graph.positions.snapshot()
    const ended: GraphLayoutEndEvent[] = []
    graph.on('layoutend', (event) => ended.push(event))
    const done = graph.layout.run(fake('failing'))
    const run = runs[0]
    if (!run) throw new Error('no run')
    const failure = new Error('lost')
    run.listener.fail?.(failure)
    expect(await done).toBe(false)
    expect(ended).toEqual([{ name: 'failing', completed: false, error: failure }])
    expect(reported).toEqual([failure])
    expect(graph.positions.snapshot()).toEqual(before)
    expect(graph.store.get().layout.running).toBe(false)
    graph.destroy()
  })

  it('carries no error when a run is stopped', async () => {
    const graph = mount(
      defineGraph({
        marks: [nodes<Item>([{ id: 'a' }, { id: 'b' }], {})],
        layout: null,
        transitions: { layout: 0 },
      }),
    )
    const ended: GraphLayoutEndEvent[] = []
    graph.on('layoutend', (event) => ended.push(event))
    const done = graph.layout.run(fake('stopped'))
    graph.layout.stop()
    expect(await done).toBe(false)
    expect(ended).toEqual([{ name: 'stopped', completed: false }])
    expect('error' in (ended[0] ?? {})).toBe(false)
    graph.destroy()
  })

  it('rejects a computation whose layout fails', async () => {
    const graph = mount(
      defineGraph({
        marks: [nodes<Item>([{ id: 'a' }, { id: 'b' }], {})],
        layout: null,
        transitions: { layout: 0 },
      }),
    )
    const computed = graph.layout.compute(fake('failing'))
    const failure = new Error('lost')
    runs[0]?.listener.fail?.(failure)
    await expect(computed).rejects.toBe(failure)
    expect(reported).toEqual([])
    graph.destroy()
  })
})

describe('the signal of a run', () => {
  it('stops the run when it aborts, as stop does', async () => {
    const graph = mount(
      defineGraph({
        marks: [nodes<Item>([{ id: 'a' }, { id: 'b' }], {})],
        layout: null,
        transitions: { layout: 0 },
      }),
    )
    const before = graph.positions.snapshot()
    const ended: GraphLayoutEndEvent[] = []
    graph.on('layoutend', (event) => ended.push(event))
    const controller = new AbortController()
    const done = graph.layout.run(fake('long'), { signal: controller.signal })
    expect(graph.store.get().layout.running).toBe(true)
    controller.abort()
    expect(await done).toBe(false)
    expect(runs[0]?.stopped).toBe(true)
    expect(ended).toEqual([{ name: 'long', completed: false }])
    expect(graph.store.get().layout.running).toBe(false)
    expect(graph.positions.snapshot()).toEqual(before)
    graph.destroy()
  })

  it('starts nothing when the signal is already aborted', async () => {
    const graph = mount(
      defineGraph({
        marks: [nodes<Item>([{ id: 'a' }, { id: 'b' }], {})],
        layout: null,
        transitions: { layout: 0 },
      }),
    )
    const events: string[] = []
    graph.on('layoutstart', () => events.push('start'))
    graph.on('layoutend', () => events.push('end'))
    expect(await graph.layout.run(fake('never'), { signal: AbortSignal.abort() })).toBe(false)
    expect(runs).toHaveLength(0)
    expect(events).toEqual([])
    graph.destroy()
  })

  it('leaves alone a later run after the run it bounded ended', async () => {
    const graph = mount(
      defineGraph({
        marks: [nodes<Item>([{ id: 'a' }, { id: 'b' }], {})],
        layout: null,
        transitions: { layout: 0 },
      }),
    )
    const controller = new AbortController()
    const first = graph.layout.run(fake('first'), { signal: controller.signal })
    finish(runs[0])
    expect(await first).toBe(true)
    const second = graph.layout.run(fake('second'))
    controller.abort()
    expect(runs[1]?.stopped).toBe(false)
    finish(runs[1])
    expect(await second).toBe(true)
    graph.destroy()
  })

  it('stops a run aborted from a layoutstart handler', async () => {
    const graph = mount(
      defineGraph({
        marks: [nodes<Item>([{ id: 'a' }, { id: 'b' }], {})],
        layout: null,
        transitions: { layout: 0 },
      }),
    )
    const controller = new AbortController()
    graph.on('layoutstart', () => controller.abort())
    expect(await graph.layout.run(fake('early'), { signal: controller.signal })).toBe(false)
    expect(runs[0]?.stopped).toBe(true)
    expect(graph.store.get().layout.running).toBe(false)
    graph.destroy()
  })
})

describe('a run started while another begins', () => {
  function free(): GraphInstance {
    return mount(
      defineGraph({ marks: [nodes<Item>([{ id: 'a' }, { id: 'b' }], {})], layout: null }),
    )
  }

  function recorded(graph: GraphInstance): string[] {
    const events: string[] = []
    graph.on('layoutstart', ({ name }) => events.push(`start ${name}`))
    graph.on('layoutend', ({ name, completed }) => events.push(`end ${name} ${completed}`))
    return events
  }

  function named(name: string): FakeRun[] {
    return runs.filter((run) => run.name === name)
  }

  it('keeps the run a layoutend handler starts, and ends the one that replaced the first', async () => {
    const graph = free()
    const events = recorded(graph)
    const first = graph.layout.run(fake('first'))
    let inner: Promise<boolean> | null = null
    const off = graph.on('layoutend', () => {
      off()
      inner = graph.layout.run(fake('inner'))
      const [run] = named('inner')
      run?.listener.progress(run.graph.xy, 0.5)
    })
    const second = graph.layout.run(fake('second'))
    expect(await first).toBe(false)
    expect(await second).toBe(false)
    expect(named('second')).toHaveLength(0)
    expect(named('inner')[0]?.stopped).toBe(false)
    expect(graph.store.get().layout).toEqual({ running: true, progress: 0.5 })
    graph.layout.stop()
    expect(named('inner')[0]?.stopped).toBe(true)
    expect(await inner).toBe(false)
    expect(graph.store.get().layout.running).toBe(false)
    expect(events).toEqual(['start first', 'end first false', 'start inner', 'end inner false'])
    graph.destroy()
  })

  it('ends every run when a layoutend handler always starts another', async () => {
    const graph = free()
    const results: Promise<boolean>[] = []
    graph.on('layoutend', () => {
      results.push(graph.layout.run(fake('again')))
    })
    results.push(graph.layout.run(fake('first')), graph.layout.run(fake('second')))
    results.push(graph.layout.run(fake('third')))
    expect(runs.filter((run) => !run.stopped)).toHaveLength(1)
    graph.destroy()
    expect(runs.filter((run) => !run.stopped)).toHaveLength(0)
    expect((await Promise.all(results)).every((completed) => !completed)).toBe(true)
  })

  it('keeps the run a layoutstart handler starts, and ends the one that was starting', async () => {
    const graph = free()
    let inner: Promise<boolean> | null = null
    const off = graph.on('layoutstart', () => {
      off()
      inner = graph.layout.run(fake('inner'))
    })
    const events = recorded(graph)
    expect(await graph.layout.run(fake('outer'), { keys: ['a'] })).toBe(false)
    expect(named('outer')).toHaveLength(0)
    expect(graph.store.get().layout.running).toBe(true)
    finish(named('inner')[0])
    dom.flushFrames()
    expect(await inner).toBe(true)
    expect(graph.store.get().layout.running).toBe(false)
    expect(events.filter((event) => event.startsWith('end'))).toEqual([
      'end outer false',
      'end inner true',
    ])
    graph.destroy()
  })

  it('keeps the run a store subscriber starts as another begins', async () => {
    const graph = free()
    const events = recorded(graph)
    let inner: Promise<boolean> | null = null
    graph.store.subscribe(() => {
      if (graph.store.state.layout.running && !inner) inner = graph.layout.run(fake('inner'))
    })
    expect(await graph.layout.run(fake('outer'))).toBe(false)
    expect(named('outer')).toHaveLength(0)
    expect(events).toEqual(['start inner'])
    graph.layout.stop()
    expect(await inner).toBe(false)
    expect(named('inner')[0]?.stopped).toBe(true)
    graph.destroy()
  })

  it('keeps the run started as a layout interrupts the bundling', async () => {
    const bundling: EdgeBundling = {
      name: 'long',
      options: {},
      strength: 1,
      maxEdges: 100,
      start: () => ({ stop: () => {} }),
    }
    const graph = mount(
      defineGraph({
        marks: [
          nodes<Item>([{ id: 'a' }, { id: 'c' }], {}),
          edges<Link>([{ id: 'ac', from: 'a', to: 'c' }], { source: 'from', target: 'to' }),
        ],
        layout: null,
        bundling,
      }),
    )
    void graph.bundling.run()
    expect(graph.store.get().bundling.running).toBe(true)
    let inner: Promise<boolean> | null = null
    graph.store.subscribe(() => {
      if (!graph.store.state.bundling.running && !inner) inner = graph.layout.run(fake('inner'))
    })
    expect(await graph.layout.run(fake('outer'))).toBe(false)
    expect(inner).not.toBeNull()
    expect(named('outer')).toHaveLength(0)
    graph.layout.stop()
    expect(await inner).toBe(false)
    expect(named('inner')[0]?.stopped).toBe(true)
    graph.destroy()
  })

  it('stops the run that starts when a layoutstart handler calls stop', async () => {
    const graph = free()
    const before = graph.positions.snapshot()
    const events = recorded(graph)
    const off = graph.on('layoutstart', () => {
      off()
      graph.layout.stop()
    })
    expect(await graph.layout.run(fake('outer'), { fit: true })).toBe(false)
    expect(named('outer')).toHaveLength(0)
    expect(graph.store.get().layout).toEqual({ running: false, progress: 0 })
    expect(events).toEqual(['start outer', 'end outer false'])
    dom.flushFrames()
    expect(graph.positions.snapshot()).toEqual(before)
    const next = graph.layout.run(fake('next'), { duration: 0 })
    finish(named('next')[0])
    expect(await next).toBe(true)
    expect(events.slice(2)).toEqual(['start next', 'end next true'])
    graph.destroy()
  })

  it('stops the first automatic run from a layoutstart handler, and lays out arrivals', async () => {
    const source = new LoadingSource<Item>('ready')
    const graph = mount(
      defineGraph({ marks: [nodes(source)], layout: fake('auto'), transitions: { layout: 0 } }),
    )
    const events = recorded(graph)
    const off = graph.on('layoutstart', () => {
      off()
      graph.layout.stop()
    })
    source.add({ id: 'a' }, { id: 'b' })
    dom.flushFrames()
    expect(events).toEqual(['start auto', 'end auto false'])
    expect(named('auto')).toHaveLength(0)
    source.add({ id: 'c' })
    dom.flushFrames()
    expect(named('auto')).toHaveLength(1)
    graph.destroy()
  })

  it('starts nothing when a store subscriber stops the run as it begins', async () => {
    const graph = free()
    const events = recorded(graph)
    graph.store.subscribe(() => {
      if (graph.store.state.layout.running) graph.layout.stop()
    })
    expect(await graph.layout.run(fake('outer'))).toBe(false)
    expect(named('outer')).toHaveLength(0)
    expect(events).toEqual([])
    expect(graph.store.get().layout.running).toBe(false)
    graph.destroy()
  })

  it('stops a run as it interrupts the bundling', async () => {
    const bundling: EdgeBundling = {
      name: 'long',
      options: {},
      strength: 1,
      maxEdges: 100,
      start: () => ({ stop: () => {} }),
    }
    const graph = mount(
      defineGraph({
        marks: [
          nodes<Item>([{ id: 'a' }, { id: 'c' }]),
          edges<Link>([{ id: 'ac', from: 'a', to: 'c' }], { source: 'from', target: 'to' }),
        ],
        layout: null,
        bundling,
      }),
    )
    const events = recorded(graph)
    void graph.bundling.run()
    expect(graph.store.get().bundling.running).toBe(true)
    graph.store.subscribe(() => {
      if (!graph.store.state.bundling.running) graph.layout.stop()
    })
    expect(await graph.layout.run(fake('outer'))).toBe(false)
    expect(named('outer')).toHaveLength(0)
    expect(events).toEqual(['start outer', 'end outer false'])
    expect(graph.store.get().layout.running).toBe(false)
    graph.destroy()
  })

  it('does not start a run on the map a layoutstart handler moves the graph to', async () => {
    const graph = free()
    const off = graph.on('layoutstart', () => {
      off()
      graph.update({ surface: mapSurface(fakeMap().map) })
    })
    expect(await graph.layout.run(fake('outer'))).toBe(false)
    expect(named('outer')).toHaveLength(0)
    expect(graph.store.get().layout.running).toBe(false)
    graph.destroy()
  })

  it('takes an automatic run back from the map a layoutstart handler moved to', () => {
    const source = new LoadingSource<Item>('ready')
    const graph = mount(defineGraph({ marks: [nodes(source)], layout: fake('auto') }))
    const off = graph.on('layoutstart', () => {
      off()
      graph.update({ surface: mapSurface(fakeMap().map) })
    })
    source.add({ id: 'a' }, { id: 'b' })
    dom.flushFrames()
    expect(named('auto')).toHaveLength(0)
    graph.update({ surface: null })
    dom.flushFrames()
    expect(named('auto').map(({ graph: laid }) => laid.movable.filter(Boolean).length)).toEqual([2])
    graph.destroy()
  })

  it('does not start an automatic layout a layoutstart handler takes away', () => {
    const source = new LoadingSource<Item>('ready')
    const build = (layout: Layout | null) => defineGraph({ marks: [nodes(source)], layout })
    const graph = mount(build(fake('auto')))
    graph.on('layoutstart', () => graph.update({ definition: build(null) }))
    source.add({ id: 'a' }, { id: 'b' })
    dom.flushFrames()
    expect(named('auto')).toHaveLength(0)
    expect(graph.store.get().layout.running).toBe(false)
    graph.destroy()
  })

  it('moves nothing for a run replaced as it hands over its result', async () => {
    const graph = free()
    const before = graph.positions.snapshot()
    const view = graph.view.get()
    const outer = graph.layout.run(fake('outer'), { fit: true })
    graph.store.subscribe(() => {
      const { running, progress } = graph.store.state.layout
      if (running && progress === 1 && named('inner').length === 0)
        void graph.layout.run(fake('inner'))
    })
    finish(named('outer')[0], 500)
    expect(await outer).toBe(false)
    dom.flushFrames()
    expect(graph.positions.snapshot()).toEqual(before)
    expect(graph.view.get()).toEqual(view)
    graph.destroy()
  })

  it('moves nothing for a run replaced as it frames its result', async () => {
    const graph = free()
    const before = graph.positions.snapshot()
    const view = graph.view.get()
    const outer = graph.layout.run(fake('outer'), { fit: { duration: 0 } })
    graph.store.subscribe(() => {
      if (graph.store.state.view !== view && named('inner').length === 0)
        void graph.layout.run(fake('inner'))
    })
    finish(named('outer')[0], 500)
    expect(named('inner')).toHaveLength(1)
    expect(await outer).toBe(false)
    dom.flushFrames()
    expect(graph.positions.snapshot()).toEqual(before)
    graph.destroy()
  })

  it('starts no run from layoutend while the graph leaves for a map', async () => {
    const graph = free()
    const first = graph.layout.run(fake('first'))
    let inner: Promise<boolean> | null = null
    graph.on('layoutend', () => {
      inner = graph.layout.run(fake('inner'))
    })
    graph.update({ surface: mapSurface(fakeMap().map) })
    expect(await first).toBe(false)
    expect(await inner).toBe(false)
    expect(named('inner')).toHaveLength(0)
    expect(graph.store.get().layout.running).toBe(false)
    graph.destroy()
  })
})

describe('a layout that throws when an arrival restarts it', () => {
  it('reports the error and leaves nothing running', async () => {
    const failure = new Error('cannot restart')
    let starts = 0
    const flaky: Layout = {
      name: 'flaky',
      options: {},
      start() {
        starts++
        if (starts > 1) throw failure
        return { pin: () => {}, stop: () => {} }
      },
    }
    const build = (data: Item[]) =>
      defineGraph({
        marks: [nodes<Item>(data, {})],
        layout: flaky,
        transitions: { layout: 0 },
      })
    const graph = mount(build([{ id: 'a' }, { id: 'b' }]))
    expect(graph.store.get().layout.running).toBe(true)
    graph.update({ definition: build([{ id: 'a' }, { id: 'b' }, { id: 'c' }]) })
    dom.flushFrames()
    await settle()
    expect(starts).toBe(2)
    expect(reported).toEqual([failure])
    expect(graph.store.get().layout.running).toBe(false)
    graph.destroy()
  })
})

describe('group layouts and the API', () => {
  it('computes only the keys of a group with others ignored, and moves nothing', async () => {
    const graph = mount(
      defineGraph({
        marks: [
          edges<Link>(links, { source: 'from', target: 'to' }),
          nodes<Item>(items, { parent: 'parent', container: { layout: () => fake('inner') } }),
        ],
        layout: fake('top'),
        transitions: { layout: 0 },
      }),
    )
    for (const run of [...runs]) finish(run)
    finish(runs[2], 400)
    dom.flushFrames()
    runs.length = 0
    const before = graph.positions.snapshot()
    const computed = graph.layout.compute(undefined, { keys: ['a', 'b'], others: 'ignored' })
    for (const run of [...runs]) finish(run, 7)
    const result = await computed
    expect([...result.keys()].sort()).toEqual(['a', 'b'])
    expect(graph.positions.snapshot()).toEqual(before)
    graph.destroy()
  })

  it('places a block at the mean of its members with placed', async () => {
    const graph = mount(
      defineGraph({
        marks: [
          nodes<Item>(items, { parent: 'parent', container: { layout: () => fake('inner') } }),
        ],
        layout: fake('top'),
        transitions: { layout: 0 },
      }),
    )
    for (const run of [...runs]) finish(run)
    finish(runs[2], 400)
    dom.flushFrames()
    const target = new Map<Key, { x: number; y: number }>([
      ['a', { x: 1000, y: 1000 }],
      ['b', { x: 1040, y: 1000 }],
    ])
    await graph.layout.run(placed(target), { keys: ['g'] })
    dom.flushFrames()
    const a = graph.positions.get('a')
    const b = graph.positions.get('b')
    expect(((a?.x ?? 0) + (b?.x ?? 0)) / 2).toBeCloseTo(1020, 0)
    graph.destroy()
  })

  it('lays a group out again when the item of its container changed', () => {
    interface Box extends Item {
      readonly columns?: number
    }
    const seen: unknown[] = []
    const inner = (): Layout => ({
      name: 'inner',
      options: {},
      incremental: false,
      start(graph, listener) {
        seen.push(graph.container?.datum)
        queueMicrotask(() => listener.end(Float32Array.from(graph.xy)))
        return { pin: () => {}, stop: () => {} }
      },
    })
    const build = (data: Box[], top: Layout) =>
      defineGraph({
        marks: [nodes<Box>(data, { parent: 'parent', container: { layout: inner } })],
        layout: top,
        transitions: { layout: 0 },
      })
    const first: Box[] = [
      { id: 'g', columns: 1 },
      { id: 'a', parent: 'g' },
      { id: 'b', parent: 'g' },
    ]
    const graph = mount(build(first, fake('top')))
    return settle().then(async () => {
      for (const run of [...runs]) finish(run)
      await settle()
      seen.length = 0
      const second: Box[] = [{ id: 'g', columns: 2 }, first[1] as Box, first[2] as Box]
      graph.update({ definition: build(second, fake('top', { other: true })) })
      dom.flushFrames()
      await settle()
      expect(seen).toEqual([{ id: 'g', columns: 2 }])
      graph.destroy()
    })
  })

  it('finishes a group run whose container layout changes before it ends', async () => {
    const build = (inner: () => Layout, relayout = false) =>
      defineGraph({
        marks: [
          edges<Link>(links, { source: 'from', target: 'to' }),
          nodes<Item>(items, { parent: 'parent', container: { layout: inner } }),
        ],
        layout: fake('top'),
        relayout,
        transitions: { layout: 0 },
      })
    const graph = mount(build(() => fake('inner')))
    expect(runs.map((run) => run.name)).toEqual(['inner', 'inner'])
    graph.update({ definition: build(() => fake('other', { changed: true })) })
    dom.flushFrames()
    for (let round = 0; round < 6; round++) {
      for (const run of runs.filter((run) => !run.stopped)) {
        run.stopped = true
        finish(run)
      }
      dom.flushFrames()
      await settle()
    }
    expect(runs.map((run) => run.name)).toContain('other')
    expect(graph.store.get().layout.running).toBe(false)
    graph.destroy()
  })

  it('finishes a group run when a group folds before it ends, with relayout', async () => {
    const graph = mount(
      defineGraph({
        marks: [
          edges<Link>(links, { source: 'from', target: 'to' }),
          nodes<Item>(items, { parent: 'parent', container: { layout: () => fake('inner') } }),
        ],
        layout: fake('top'),
        relayout: true,
        transitions: { layout: 0 },
      }),
    )
    const ends: boolean[] = []
    graph.on('layoutend', ({ completed }) => ends.push(completed))
    graph.groups.fold(['g'])
    dom.flushFrames()
    for (let round = 0; round < 6; round++) {
      for (const run of runs.filter((run) => !run.stopped)) {
        run.stopped = true
        finish(run)
      }
      dom.flushFrames()
      await settle()
    }
    expect(graph.store.get().layout.running).toBe(false)
    expect(ends.at(-1)).toBe(true)
    graph.destroy()
  })

  it('runs the group layouts once the data is loaded, with restored positions for some', async () => {
    const source = new LoadingSource<Item>('loading')
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      {
        definition: defineGraph({
          marks: [
            nodes<Item>(source, { parent: 'parent', container: { layout: () => fake('inner') } }),
          ],
          layout: fake('top'),
          transitions: { layout: 0 },
        }),
        ariaLabel: 'graphe',
        initialPositions: [['a', { x: 500, y: 500 }]],
      },
      fakeRenderer,
    )
    dom.flushFrames()
    source.add({ id: 'g' }, { id: 'a', parent: 'g' }, { id: 'h' })
    dom.flushFrames()
    await settle()
    expect(runs).toHaveLength(0)
    source.add({ id: 'b', parent: 'g' }, { id: 'c', parent: 'h' }, { id: 'd', parent: 'h' })
    source.set('ready')
    dom.flushFrames()
    await settle()
    for (let round = 0; round < 6; round++) {
      for (const run of runs.filter((run) => !run.stopped)) {
        run.stopped = true
        finish(run)
      }
      dom.flushFrames()
      await settle()
    }
    const scoped = runs.map((run) => run.graph.container?.key ?? null)
    expect(scoped).toContain('h')
    expect(graph.store.get().layout.running).toBe(false)
    const c = graph.positions.get('c')
    const d = graph.positions.get('d')
    expect(c && d && (c.x !== d.x || c.y !== d.y)).toBe(true)
    graph.destroy()
  })

  it('gives the computed positions to the nodes that were laid out, even when the data changes meanwhile', async () => {
    const graph = mount(
      defineGraph({
        marks: [nodes<Item>([{ id: 'a' }, { id: 'b' }, { id: 'c' }], {})],
        layout: null,
        transitions: { layout: 0 },
      }),
    )
    const computed = graph.layout.compute(fake('slow'))
    const run = runs.at(-1)
    graph.update({
      definition: defineGraph({
        marks: [nodes<Item>([{ id: 'a' }, { id: 'c' }], {})],
        layout: null,
        transitions: { layout: 0 },
      }),
    })
    dom.flushFrames()
    graph.update({
      definition: defineGraph({
        marks: [nodes<Item>([{ id: 'a' }, { id: 'c' }, { id: 'z' }], {})],
        layout: null,
        transitions: { layout: 0 },
      }),
    })
    dom.flushFrames()
    finish(run)
    const result = await computed
    expect([...result.keys()].sort()).toEqual(['a', 'b', 'c'])
    graph.destroy()
  })
})
