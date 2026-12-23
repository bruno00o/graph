import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { densityBundling } from '../bundling'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { orthogonalRouting } from '../routing'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { BundleListener, EdgeBundling, EdgeRouting, RouteGraph } from '../types'
import { createGraphHost, type GraphInstance } from './mount-graph'

type Start = (graph: RouteGraph, listener: BundleListener) => void
type Kind = 'bundling' | 'routing'

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

const links: Link[] = [{ id: 'ab', from: 'a', to: 'b' }]
const items = [
  { id: 'a', x: 0, y: 0 },
  { id: 'b', x: 400, y: 300 },
]

function definition(
  kind: Kind,
  start: Start,
  drawn: readonly Link[] = links,
  stop: () => void = () => {},
) {
  const port = {
    name: 'fake',
    options: {},
    radius: 0,
    strength: 1,
    maxEdges: 100,
    start(graph: RouteGraph, listener: BundleListener) {
      start(graph, listener)
      return { stop }
    },
  }
  return defineGraph({
    marks: [
      edges(drawn, { source: 'from', target: 'to' }),
      nodes(items, { x: 'x', y: 'y', size: () => 20 }),
    ],
    ...(kind === 'routing'
      ? { routing: port as EdgeRouting }
      : { bundling: port as unknown as EdgeBundling }),
  })
}

const straight: Start = (_, listener) => {
  listener.end({
    offsets: new Uint32Array([0, 3]),
    points: new Float32Array([0, 0, 0, 300, 400, 300]),
  })
}

let dom: FakeDom
let reported: unknown[]

function mount(given: ReturnType<typeof definition>): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    { definition: given, ariaLabel: 'graphe', initialView: { x: 200, y: 150, zoom: 1 } },
    () => fakeRenderer(),
  )
  dom.flushFrames()
  return graph
}

function settle(): void {
  vi.advanceTimersByTime(200)
  dom.flushFrames()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  dom = installDom()
  reported = []
  vi.stubGlobal('reportError', (error: unknown) => reported.push(error))
})

afterEach(() => {
  dom.restore()
  vi.useRealTimers()
})

describe.each(['bundling', 'routing'] as const)('a %s that fails', (kind) => {
  const failure = new Error('no paths')

  it('ends the run when start throws, and reports the error', async () => {
    const graph = mount(
      definition(kind, () => {
        throw failure
      }),
    )
    await expect(graph[kind].run()).resolves.toBe(false)
    expect(graph.store.get()[kind].running).toBe(false)
    expect(reported).toEqual([failure])
  })

  it('ends the automatic run when start throws', async () => {
    const graph = mount(
      definition(kind, () => {
        throw failure
      }),
    )
    settle()
    expect(graph.store.get()[kind].running).toBe(false)
    expect(reported).toEqual([failure])
  })

  it('ends the run when the listener is told that it failed', async () => {
    let listener: BundleListener | null = null
    const graph = mount(
      definition(kind, (_, given) => {
        listener = given
      }),
    )
    const done = graph[kind].run()
    expect(graph.store.get()[kind].running).toBe(true)
    const told = listener as BundleListener | null
    told?.fail?.(failure)
    await expect(done).resolves.toBe(false)
    expect(graph.store.get()[kind].running).toBe(false)
    expect(reported).toEqual([failure])
  })

  it('computes again after a failure', async () => {
    let fails = true
    const graph = mount(
      definition(kind, (given, listener) => {
        if (fails) throw failure
        straight(given, listener)
      }),
    )
    await expect(graph[kind].run()).resolves.toBe(false)
    fails = false
    await expect(graph[kind].run()).resolves.toBe(true)
    expect(graph.store.get()[kind].running).toBe(false)
  })

  it('ends the run when its edges are removed before the paths arrive', async () => {
    const graph = mount(definition(kind, () => {}))
    const done = graph[kind].run()
    expect(graph.store.get()[kind].running).toBe(true)
    graph.update({ definition: definition(kind, () => {}, []) })
    dom.flushFrames()
    settle()
    await expect(done).resolves.toBe(false)
    expect(graph.store.get()[kind].running).toBe(false)
  })

  it('draws the paths when an equal definition arrives as the run starts', async () => {
    const graph = mount(definition(kind, straight))
    let updated = false
    graph.store.subscribe((state) => {
      if (!state[kind].running || updated) return
      updated = true
      graph.update({ definition: definition(kind, straight) })
    })
    await expect(graph[kind].run()).resolves.toBe(true)
    expect(updated).toBe(true)
    expect(graph.store.get()[kind].running).toBe(false)
  })
})

describe.each(['bundling', 'routing'] as const)('a %s that cannot stop', (kind) => {
  const failure = new Error('no stop')
  const stuck = () => {
    throw failure
  }

  it('computes again after a move', async () => {
    let starts = 0
    const start: Start = (given, listener) => {
      if (++starts > 1) straight(given, listener)
    }
    const graph = mount(definition(kind, start, links, stuck))
    const done = graph[kind].run()
    graph.positions.set([['b', { x: 500, y: 300 }]])
    dom.flushFrames()
    expect(graph.store.get()[kind].running).toBe(false)
    settle()
    await expect(done).resolves.toBe(true)
    expect(starts).toBe(2)
    expect(reported).toEqual([failure])
  })

  it('starts again when asked during a run', async () => {
    let starts = 0
    const start: Start = (given, listener) => {
      if (++starts > 1) straight(given, listener)
    }
    const graph = mount(definition(kind, start, links, stuck))
    const first = graph[kind].run()
    await expect(graph[kind].run()).resolves.toBe(true)
    await expect(first).resolves.toBe(true)
    expect(reported).toEqual([failure])
  })

  it('ends when the definition drops it, and when the graph is destroyed', async () => {
    const given = definition(kind, () => {}, links, stuck)
    const graph = mount(given)
    const dropped = graph[kind].run()
    graph.update({ definition: defineGraph({ marks: given.marks }) })
    await expect(dropped).resolves.toBe(false)
    expect(graph.store.get()[kind].running).toBe(false)
    graph.update({ definition: given })
    const ended = graph[kind].run()
    graph.destroy()
    await expect(ended).resolves.toBe(false)
    expect(reported).toEqual([failure, failure])
  })
})

describe('the built-in ports on the main thread', () => {
  const broken = {
    work: { slice: 8, workers: false },
    ends: null,
  } as unknown as RouteGraph

  it.each([
    ['densityBundling', densityBundling()],
    ['orthogonalRouting', orthogonalRouting()],
  ])('%s tells the listener that it failed', (_, port) => {
    const fail = vi.fn()
    const end = vi.fn()
    port.start(broken, { end, fail })
    expect(fail).not.toHaveBeenCalled()
    vi.advanceTimersByTime(50)
    expect(fail).toHaveBeenCalledOnce()
    expect(end).not.toHaveBeenCalled()
  })

  it.each([
    ['densityBundling', densityBundling()],
    ['orthogonalRouting', orthogonalRouting()],
  ])('%s reports the error to a listener without fail', (_, port) => {
    port.start(broken, { end: () => {} })
    vi.advanceTimersByTime(50)
    expect(reported).toHaveLength(1)
  })
})
