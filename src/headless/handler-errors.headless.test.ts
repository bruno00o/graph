import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { subscriber } from '../agent/subscribe'
import { defineGraph } from '../define-graph'
import { createLegend } from '../legend'
import { edges, nodes } from '../marks'
import { createTimeline } from '../timeline'
import type { BundleListener, EdgeBundling, EdgeRouting } from '../types'
import { watchGraphs } from '../watch-graphs'
import { type CreateGraphOptions, createGraph } from './index'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly group: string
  readonly time: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

const items: Item[] = [
  { id: 'a', x: 0, y: 0, group: 'one', time: 0 },
  { id: 'b', x: 400, y: 300, group: 'two', time: 1000 },
]
const links: Link[] = [{ id: 'ab', from: 'a', to: 'b' }]
const failure = new Error('broken')
const broken = () => {
  throw failure
}

function definition(ports: { bundling?: EdgeBundling; routing?: EdgeRouting } = {}) {
  return defineGraph({
    marks: [
      edges(links, { source: 'from', target: 'to' }),
      nodes(items, { x: 'x', y: 'y', color: 'group', time: 'time' }),
    ],
    layout: null,
    ...ports,
  })
}

const ends: (() => void)[] = []

function mount(options: Partial<CreateGraphOptions> = {}) {
  const graph = createGraph({ definition: definition(), ...options })
  ends.push(() => graph.destroy())
  return graph
}

let written: unknown[] = []
let thrown: unknown[] = []
let page: PropertyDescriptor | undefined
const reported = vi.fn()
const caught = (error: unknown) => {
  thrown.push(error)
}

beforeEach(() => {
  written = []
  thrown = []
  reported.mockClear()
  vi.stubGlobal('reportError', reported)
  vi.spyOn(console, 'error').mockImplementation((error: unknown) => {
    written.push(error)
  })
  page = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Reflect.deleteProperty(globalThis, 'document')
  process.on('uncaughtException', caught)
})

afterEach(() => {
  for (const end of ends.splice(0).reverse()) end()
  process.off('uncaughtException', caught)
  if (page) Object.defineProperty(globalThis, 'document', page)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function turn() {
  await new Promise((resolve) => setTimeout(resolve, 5))
}

async function onlyWritten() {
  await turn()
  expect(new Set(written)).toEqual(new Set([failure]))
  expect(thrown).toEqual([])
  expect(reported).not.toHaveBeenCalled()
}

describe('an error of the application, without a page', () => {
  it('is written when a handler throws, and the next handler still runs', async () => {
    const graph = mount()
    const next = vi.fn()
    graph.on('selectionchange', broken)
    graph.on('selectionchange', next)
    graph.selection.set({ nodes: ['a'] })
    expect(next).toHaveBeenCalledTimes(1)
    await onlyWritten()
  })

  it('is written when a subscriber of the store throws', async () => {
    const graph = mount()
    graph.store.subscribe(broken)
    graph.selection.set({ nodes: ['a'] })
    expect(graph.selection.get().nodes).toEqual(['a'])
    await onlyWritten()
  })

  it('is written when a subscriber of a legend or of a timeline throws', async () => {
    const graph = mount()
    const legend = createLegend(graph)
    const timeline = createTimeline(graph)
    ends.push(
      () => legend.destroy(),
      () => timeline.destroy(),
    )
    const heard = { legend: 0, timeline: 0 }
    legend.store.subscribe(() => {
      heard.legend++
      broken()
    })
    timeline.store.subscribe(() => {
      heard.timeline++
      broken()
    })
    await graph.settled()
    graph.time.set({ start: 0, end: 500 })
    graph.update({
      definition: defineGraph({
        marks: [
          nodes([...items, { ...items[1], id: 'c', group: 'three' } as Item], { color: 'group' }),
        ],
        layout: null,
      }),
    })
    await vi.waitFor(() => expect(Math.min(heard.legend, heard.timeline)).toBeGreaterThan(0))
    await onlyWritten()
  })

  it('is written when a listener of the agent bridge throws', async () => {
    const graph = mount()
    subscriber(graph).add(broken)
    graph.selection.set({ nodes: ['a'] })
    await onlyWritten()
  })

  it('is written when a watcher of the graphs throws', async () => {
    ends.push(watchGraphs({ added: broken }))
    mount()
    await onlyWritten()
  })
})

describe.each(['bundling', 'routing'] as const)('a %s that fails, without a page', (kind) => {
  function port(start: (listener: BundleListener) => void) {
    const fake = {
      name: 'fake',
      options: {},
      radius: 0,
      strength: 1,
      maxEdges: 100,
      start(_: unknown, listener: BundleListener) {
        start(listener)
        return { stop() {} }
      },
    }
    return kind === 'routing'
      ? { routing: fake as unknown as EdgeRouting }
      : { bundling: fake as unknown as EdgeBundling }
  }

  it('settles the graph and writes the error when start throws', async () => {
    const graph = mount({ definition: definition(port(broken)) })
    await graph.settled()
    expect(graph.store.get()[kind].running).toBe(false)
    await onlyWritten()
  })

  it('settles the graph and writes the error when the listener hears of it', async () => {
    const graph = mount({
      definition: definition(
        port((listener) => {
          setTimeout(() => listener.fail?.(failure), 1)
        }),
      ),
    })
    await graph.settled()
    await onlyWritten()
  })
})
