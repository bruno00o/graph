import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PickIndex } from '../core/pick-index'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { createGraphHost, type GraphInstance } from './mount-graph'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly over?: readonly string[]
}

const columns = 20
const items: Item[] = Array.from({ length: columns * 2 }, (_, i) => ({
  id: `n${i}`,
  x: (i % columns) * 40,
  y: i < columns ? 0 : 200,
}))
const carriers: Link[] = Array.from({ length: columns - 1 }, (_, i) => ({
  id: `c${i}`,
  from: `n${i}`,
  to: `n${i + 1}`,
}))
const lines: Link[] = Array.from({ length: 300 }, (_, i) => ({
  id: `l${i}`,
  from: `n${i % columns}`,
  to: `n${(i * 3) % columns}`,
  over: [`c${i % (columns - 1)}`],
}))

let dom: FakeDom
let clock = 0

function mount(): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  return createGraphHost(
    container,
    {
      definition: defineGraph({
        transitions: { positions: 0 },
        marks: [
          edges<Link>(carriers, { source: 'from', target: 'to' }),
          edges<Link>(lines, {
            source: 'from',
            target: 'to',
            follow: 'over',
            followLane: { gap: 4 },
          }),
          nodes<Item>(items, { x: 'x', y: 'y', size: 6 }),
        ],
      }),
      ariaLabel: 'graphe',
      initialView: { x: 380, y: 100, zoom: 1 },
    },
    fakeRenderer,
  )
}

function pointer(graph: GraphInstance, type: string, x: number): void {
  graph.element
    .querySelector('canvas')
    ?.dispatchEvent(
      new PointerEvent(type, { clientX: x, clientY: 300, button: 0, pointerId: 1, bubbles: true }),
    )
}

beforeEach(() => {
  dom = installDom()
  clock = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => {
    clock += 0.5
    return clock
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  dom.restore()
})

describe('picking while followed edges lay out', () => {
  it('keeps the index for hover until the run ends, then picks on a fresh one', async () => {
    const build = vi.spyOn(PickIndex.prototype, 'build')
    const refresh = vi.spyOn(PickIndex.prototype, 'refresh')
    const total = () => build.mock.calls.length + refresh.mock.calls.length
    const graph = mount()
    await vi.waitFor(() => {
      dom.flushFrames()
      expect(graph.store.get().drawable).toBe(true)
    })
    pointer(graph, 'pointermove', 400)
    let hovered = 0
    let pressed = 0
    for (let step = 0; step < 60; step++) {
      dom.flushFrames()
      await new Promise((resolve) => setTimeout(resolve, 0))
      const start = total()
      pointer(graph, 'pointermove', 400 + step)
      hovered += total() - start
      if (step % 10 === 9) {
        const before = total()
        pointer(graph, 'pointerdown', 400)
        pointer(graph, 'pointerup', 400)
        pressed += total() - before
      }
    }
    expect(hovered).toBeLessThan(4)
    expect(pressed).toBeGreaterThan(0)
    graph.destroy()
  })
})
