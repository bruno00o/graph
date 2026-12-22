import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { Key, Layout, LayoutListener } from '../types'
import { createGraphHost } from './mount-graph'

type Item = { id: string; x?: number; y?: number }

let dom: FakeDom

beforeEach(() => {
  dom = installDom()
})

afterEach(() => dom.restore())

function definitionOf(items: Item[], layout: Layout | null = null) {
  return defineGraph({
    marks: [
      nodes(items, {
        x: (item) => item.x,
        y: (item) => item.y,
      }),
    ],
    layout,
    transitions: { positions: 1000, layout: 1000 },
  })
}

function mount(items: Item[], options: { layout?: Layout } = {}) {
  const container = document.createElement('div')
  document.body.append(container)
  const layout = options.layout ?? null
  const graph = createGraphHost(
    container,
    { definition: definitionOf(items, layout), ariaLabel: 'Sample graph' },
    fakeRenderer,
  )
  dom.flushFrames()
  const show = (next: Item[]) => {
    graph.update({ definition: definitionOf(next, layout) })
    dom.runFrames(performance.now())
  }
  return { graph, show }
}

function manualLayout() {
  const listeners: LayoutListener[] = []
  let size = 0
  const layout: Layout = {
    name: 'manual',
    options: {},
    start(graph, listener) {
      listeners.push(listener)
      size = graph.xy.length
      return { stop() {}, pin() {}, unpin() {} }
    },
  }
  const result = (value: number) => new Float32Array(size).fill(value)
  return { layout, listeners, result }
}

const still: Item = { id: 'z', x: 5, y: 5 }

describe('a node that takes the place of a removed one', () => {
  it('stays where its data says while the data of the removed node were moving it', () => {
    const { graph, show } = mount([{ id: 'a', x: 0, y: 0 }, still])
    show([{ id: 'a', x: 1000, y: 1000 }, still])
    show([still])
    show([{ id: 'b', x: 7, y: 7 }, still])
    expect(graph.positions.get('b')).toEqual({ x: 7, y: 7 })
    dom.flushFrames()
    expect(graph.positions.get('b')).toEqual({ x: 7, y: 7 })
  })

  it.each([
    ['with a position in its data', { id: 'b', x: 7, y: 7 }],
    ['without a position', { id: 'b' }],
  ])('does not follow positions.set({ duration }) %s', (_, arrival) => {
    const { graph, show } = mount([{ id: 'a' }, still])
    graph.positions.set(new Map([['a', { x: 9000, y: 9000 }]]), { duration: 1000 })
    dom.runFrames(performance.now())
    show([still])
    show([arrival, still])
    const placed = graph.positions.get('b')
    dom.flushFrames()
    expect(graph.positions.get('b')).toEqual(placed)
    expect(Math.abs(placed?.x ?? Number.NaN)).toBeLessThan(5000)
  })

  it('is not moved by the glide to a layout result', () => {
    const { layout, listeners, result } = manualLayout()
    const { graph, show } = mount([{ id: 'a' }, { id: 'c' }])
    void graph.layout.run(layout)
    listeners[0]?.end(result(9000))
    dom.runFrames(performance.now())
    show([{ id: 'c' }])
    show([{ id: 'b', x: 7, y: 7 }, { id: 'c' }])
    dom.flushFrames()
    expect(graph.positions.get('b')).toEqual({ x: 7, y: 7 })
    expect(graph.positions.get('c')).toEqual({ x: 9000, y: 9000 })
  })

  it.each(['progress', 'end'] as const)(
    'is neither moved nor told as moved by a run it was not part of: %s',
    async (step) => {
      const { layout, listeners, result } = manualLayout()
      const { graph, show } = mount([{ id: 'a' }, { id: 'c' }])
      const moved: Key[][] = []
      graph.on('positionchange', ({ positions }) => moved.push([...positions.keys()]))
      const run = graph.layout.run(layout)
      show([{ id: 'c' }])
      show([{ id: 'b' }, { id: 'c' }])
      const placed = graph.positions.get('b')
      if (step === 'progress') listeners[0]?.progress(result(400), 0.5)
      listeners[0]?.end(result(500))
      dom.flushFrames()
      await run
      expect(graph.positions.get('b')).toEqual(placed)
      expect(graph.positions.get('c')).toEqual({ x: 500, y: 500 })
      expect(moved).toEqual([['c']])
    },
  )
})
