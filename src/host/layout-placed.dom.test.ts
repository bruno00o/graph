import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { layers } from '../layouts'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom, settleFrames } from '../testing/dom'
import type { Key, Layout, LayoutGraph, Point } from '../types'
import { createGraphHost, type GraphInstance } from './mount-graph'

interface Item {
  readonly id: string
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

let dom: FakeDom
let given: LayoutGraph[] = []

beforeEach(() => {
  dom = installDom()
  given = []
})

afterEach(() => {
  dom.restore()
})

function recorder(incremental = false): Layout {
  return {
    name: 'recorder',
    options: { incremental },
    ...(incremental ? {} : { incremental }),
    start(graph, listener) {
      given.push(graph)
      queueMicrotask(() => {
        const xy = Float32Array.from(graph.xy)
        for (let index = 0; index < graph.capacity; index++) {
          if (graph.movable[index] === 1) xy.set([index * 100, given.length * 1000], index * 2)
        }
        listener.end(xy)
      })
      return { pin: () => {}, stop: () => {} }
    },
  }
}

function definition(ids: string, layout: Layout, duration = 0) {
  return defineGraph({
    marks: [
      nodes<Item>([...ids].map((id) => ({ id }))),
      edges<Link>(
        [...ids].slice(1).map((id) => ({ id: `a${id}`, from: 'a', to: id })),
        { source: 'from', target: 'to' },
      ),
    ],
    layout,
    transitions: { layout: duration },
  })
}

function mount(first: ReturnType<typeof definition>, places?: Map<Key, Point>): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: first,
      ariaLabel: 'Sample graph',
      ...(places ? { initialPositions: places } : {}),
    },
    fakeRenderer,
  )
  dom.flushFrames()
  return graph
}

function placedOf(graph: LayoutGraph | undefined): Record<string, [number, number] | null> | null {
  if (!graph?.placed) return null
  const placed = graph.placed
  return Object.fromEntries(
    graph.keys.flatMap((key, index) => {
      if (key === undefined || graph.alive[index] !== 1) return []
      const x = placed[index * 2] ?? Number.NaN
      const y = placed[index * 2 + 1] ?? Number.NaN
      return [[String(key), Number.isNaN(x) ? null : [x, y]]]
    }),
  )
}

describe('the places a layout that is not incremental may keep', () => {
  it('are given when nodes arrive, without the ones that arrive', async () => {
    const layout = recorder()
    const graph = mount(definition('abc', layout))
    await settleFrames(graph, dom.flushFrames)
    expect(placedOf(given[0])).toBeNull()
    graph.update({ definition: definition('abcd', layout) })
    dom.flushFrames()
    await settleFrames(graph, dom.flushFrames)
    expect(placedOf(given[1])).toEqual({ a: [0, 1000], b: [100, 1000], c: [200, 1000], d: null })
    graph.destroy()
  })

  it('are missing for a run from code, a new layout and an incremental layout', async () => {
    const graph = mount(definition('abc', recorder()))
    await settleFrames(graph, dom.flushFrames)
    await graph.layout.run()
    graph.update({ definition: definition('abc', recorder(true)) })
    dom.flushFrames()
    await settleFrames(graph, dom.flushFrames)
    graph.update({ definition: definition('abcd', recorder(true)) })
    dom.flushFrames()
    await settleFrames(graph, dom.flushFrames)
    expect(given).toHaveLength(4)
    expect(given.map(placedOf)).toEqual([null, null, null, null])
    graph.destroy()
  })

  it('are where nodes glide to when some arrive before the end', async () => {
    const layout = recorder()
    const graph = mount(definition('abc', layout, 400))
    await Promise.resolve()
    const now = performance.now()
    dom.runFrames(now)
    dom.runFrames(now + 100)
    const midway = graph.positions.get('c')
    expect(midway?.x).toBeGreaterThan(0)
    expect(midway?.x).toBeLessThan(200)
    graph.update({ definition: definition('abcd', layout, 400) })
    dom.runFrames(now + 120)
    expect(placedOf(given[1])).toEqual({ a: [0, 1000], b: [100, 1000], c: [200, 1000], d: null })
    graph.destroy()
  })

  it('are missing while the first run has placed nothing', () => {
    const layout = recorder()
    const graph = mount(definition('abc', layout))
    graph.update({ definition: definition('abcd', layout) })
    dom.flushFrames()
    expect(given.length).toBeGreaterThan(1)
    expect(given.map(placedOf)).toEqual(given.map(() => null))
    graph.destroy()
  })

  it('hold the restored positions, not the nodes without one', async () => {
    const places = new Map<Key, Point>([
      ['a', { x: 5, y: 6 }],
      ['b', { x: 7, y: 8 }],
    ])
    const graph = mount(definition('abc', recorder()), places)
    await settleFrames(graph, dom.flushFrames)
    expect(placedOf(given[0])).toEqual({ a: [5, 6], b: [7, 8], c: null })
    graph.destroy()
  })

  it('forget a node that left, even when another takes its slot', async () => {
    const layout = recorder()
    const graph = mount(definition('abc', layout))
    await settleFrames(graph, dom.flushFrames)
    graph.update({ definition: definition('abd', layout) })
    dom.flushFrames()
    await settleFrames(graph, dom.flushFrames)
    expect(placedOf(given[1])).toMatchObject({ a: [0, 1000], b: [100, 1000], d: null })
    graph.destroy()
  })
})

describe('layers with keepPositions on a graph', () => {
  it('keeps nodes in place when some arrive, and draws anew from code', async () => {
    const layout = layers({ keepPositions: true })
    const graph = mount(definition('abcde', layout))
    await settleFrames(graph, dom.flushFrames)
    graph.positions.set(new Map([['b', { x: 400, y: graph.positions.get('b')?.y ?? 0 }]]))
    const moved = graph.positions.get('b')
    const before = graph.positions.snapshot()
    graph.update({ definition: definition('abcdef', layout) })
    dom.flushFrames()
    await settleFrames(graph, dom.flushFrames)
    const after = graph.positions.snapshot()
    expect(after.get('c')?.x).toBeLessThan(after.get('b')?.x ?? 0)
    for (const key of 'cde') {
      expect(Math.abs((after.get(key)?.x ?? 0) - (before.get(key)?.x ?? 0))).toBeLessThan(30)
    }
    expect(Math.abs((after.get('b')?.x ?? 0) - (moved?.x ?? 0))).toBeLessThan(60)
    await graph.layout.run()
    expect(graph.positions.get('b')?.x).toBeLessThan(graph.positions.get('c')?.x ?? 0)
    graph.destroy()
  })
})
