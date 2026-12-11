import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { DataReads } from './data-reads'
import type { GraphCount } from './graph-instance'
import { createGraphHost } from './mount-graph'

interface Place {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly time: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

const places: Place[] = [
  { id: 'a', x: 0, y: 0, time: 10 },
  { id: 'b', x: 100, y: 0, time: 20 },
  { id: 'c', x: 0, y: 100, time: 30 },
]

const links: Link[] = [
  { id: 'ab', from: 'a', to: 'b' },
  { id: 'bc', from: 'b', to: 'c' },
]

let dom: FakeDom

function mount() {
  const container = document.createElement('div')
  document.body.append(container)
  return createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [
          nodes(places, { x: 'x', y: 'y', time: 'time', layer: 'places' }),
          edges(links, { source: 'from', target: 'to' }),
        ],
        states: { gone: { hide: true } },
      }),
      ariaLabel: 'graph',
    },
    () => fakeRenderer(),
  )
}

function settle(): void {
  dom.flushFrames()
  vi.runAllTimers()
  dom.flushFrames()
}

beforeEach(() => {
  dom = installDom()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  dom.restore()
})

describe('countchange', () => {
  it('reports the counts once per frame when what is shown changes', () => {
    const graph = mount()
    const seen: GraphCount[] = []
    graph.on('countchange', ({ count }) => seen.push(count))
    settle()
    expect(seen).toEqual([{ nodes: 3, edges: 2, pending: 0, shown: { nodes: 3, edges: 2 } }])
    expect(seen[0]).toBe(graph.count())
    graph.time.set({ start: 0, end: 25 })
    graph.time.set({ start: 0, end: 15 })
    settle()
    expect(seen.at(-1)?.shown).toEqual({ nodes: 1, edges: 0 })
    expect(seen).toHaveLength(2)
    graph.time.set({ start: 0, end: 16 })
    settle()
    expect(seen).toHaveLength(2)
    graph.time.set(null)
    settle()
    graph.states.set('gone', { nodes: ['c'] })
    settle()
    expect(seen.at(-1)?.shown).toEqual({ nodes: 2, edges: 1 })
    graph.layers.hide(['places'])
    settle()
    expect(seen.at(-1)?.shown).toEqual({ nodes: 0, edges: 0 })
    expect(seen).toHaveLength(5)
    graph.destroy()
  })

  it('waits ten times the cost of the last count before counting again', () => {
    const graph = mount()
    const seen: number[] = []
    graph.on('countchange', ({ count }) => seen.push(count.shown.nodes))
    settle()
    const count = DataReads.prototype.count
    vi.spyOn(DataReads.prototype, 'count').mockImplementation(function (this: DataReads, ...args) {
      vi.advanceTimersByTime(5)
      return count.apply(this, args)
    })
    graph.time.set({ start: 0, end: 15 })
    dom.flushFrames()
    expect(seen).toEqual([3, 1])
    graph.time.set({ start: 0, end: 25 })
    dom.flushFrames()
    expect(seen).toEqual([3, 1])
    vi.runAllTimers()
    dom.flushFrames()
    expect(seen).toEqual([3, 1, 2])
    graph.destroy()
  })

  it('counts nothing without a listener', () => {
    const count = vi.spyOn(DataReads.prototype, 'count')
    const graph = mount()
    settle()
    graph.time.set({ start: 0, end: 15 })
    graph.view.zoomBy(2)
    settle()
    expect(count).not.toHaveBeenCalled()
    const stop = graph.on('countchange', () => {})
    graph.view.zoomBy(2)
    settle()
    expect(count).toHaveBeenCalled()
    stop()
    graph.destroy()
  })
})
