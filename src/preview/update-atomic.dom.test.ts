import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { createGraphHost, type GraphInstance } from '../host/mount-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { Key } from '../types'
import { createHoverPreview } from './index'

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

const items: Item[] = [
  { id: 'g' },
  { id: 'a', parent: 'g', x: -200, y: 200 },
  { id: 'b', parent: 'g', x: -180, y: 200 },
]

const links: Link[] = [{ id: 'ab', from: 'a', to: 'b' }]

let dom: FakeDom
const opened: GraphInstance[] = []

function mount(): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [
          edges<Link>(links, { source: 'from', target: 'to' }),
          nodes<Item>(items, { x: 'x', y: 'y', parent: 'parent' }),
        ],
        layout: null,
        transitions: { layout: 0, positions: 0 },
      }),
      ariaLabel: 'graph',
      initialFolded: ['g'],
      initialView: { x: -100, y: 100, zoom: 1 },
    },
    fakeRenderer,
  )
  vi.spyOn(graph.element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600))
  dom.flushFrames()
  opened.push(graph)
  return graph
}

function screenOf(graph: GraphInstance, key: Key) {
  const place = graph.positions.get(key)
  if (!place) throw new Error(`no position for ${String(key)}`)
  const point = graph.view.toScreen(place)
  return { x: Math.round(point.x), y: Math.round(point.y) }
}

function rest(graph: GraphInstance, key: Key | null) {
  const at = key === null ? { x: 790, y: 10 } : screenOf(graph, key)
  graph.element.querySelector('canvas')?.dispatchEvent(
    new PointerEvent('pointermove', {
      clientX: at.x,
      clientY: at.y,
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      bubbles: true,
    }),
  )
}

beforeEach(() => {
  dom = installDom()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})

afterEach(() => {
  for (const graph of opened.splice(0)) graph.destroy()
  vi.useRealTimers()
  vi.restoreAllMocks()
  dom.restore()
})

describe('createHoverPreview update atomicity', () => {
  it('keeps the previous delays when an update throws on a later delay', () => {
    const graph = mount()
    const preview = createHoverPreview(graph, { element: document.createElement('div') })
    expect(() => preview.update({ delay: { open: 500, close: -1 } })).toThrow(RangeError)
    rest(graph, 'g')
    vi.advanceTimersByTime(360)
    expect(preview.store.state.target?.key).toBe('g')
    preview.destroy()
  })
})
