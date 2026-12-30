import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { GraphTarget } from './events'
import { createGraphHost, type GraphInstance, type MountGraphOptions } from './mount-graph'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly start: number
  readonly minZoom?: number
  readonly parent?: string
  readonly layer: string
}

const items: Item[] = [
  { id: 'a', x: 0, y: 0, start: 0, layer: 'base' },
  { id: 'b', x: 100, y: 0, start: 10, minZoom: 2, layer: 'extra' },
  { id: 'c', x: 0, y: 100, start: 0, layer: 'base' },
  { id: 'g', x: -100, y: 0, start: 10, minZoom: 2, layer: 'extra' },
  { id: 'h', x: -100, y: 0, start: 0, parent: 'g', layer: 'base' },
]

interface Link {
  readonly id: string
  readonly source: string
  readonly target: string
  readonly start?: number
}

const links: Link[] = [
  { id: 'ab', source: 'a', target: 'b' },
  { id: 'ac1', source: 'a', target: 'c', start: 0 },
  { id: 'ac2', source: 'a', target: 'c', start: 10 },
]

const node = (key: string) => ({ kind: 'node', key }) as const
const edge = (key: string) => ({ kind: 'edge', key }) as const
const whole = { start: 0, end: 20 }
const early = { start: 0, end: 5 }

let dom: FakeDom

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  vi.restoreAllMocks()
  dom.restore()
})

type Graph = GraphInstance<string>

function mount(options: Partial<MountGraphOptions> = {}, merged = false): Graph {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [
          nodes(
            items.filter((item) => item.layer === 'base' && item.parent === undefined),
            { x: 'x', y: 'y', label: 'id', time: 'start', layer: 'base' },
          ),
          nodes(
            items.filter((item) => item.layer === 'extra' || item.parent !== undefined),
            {
              x: 'x',
              y: 'y',
              label: 'id',
              time: 'start',
              minZoom: (item) => item.minZoom ?? null,
              parent: (item) => item.parent ?? null,
              layer: 'extra',
            },
          ),
          edges(links, {
            source: 'source',
            target: 'target',
            time: (link) => link.start ?? null,
            ...(merged ? { merge: true, aggregateMembers: 'window' } : {}),
          }),
        ],
        states: { off: { hide: true }, only: { others: { hide: true } } },
        view: { autoFit: 'never' },
        interaction: { fold: true },
      }),
      ariaLabel: 'graph',
      initialView: { x: 0, y: 0, zoom: 3 },
      initialTime: whole,
      ...options,
    } as MountGraphOptions,
    () => fakeRenderer(),
  ) as Graph
  dom.flushFrames()
  return graph
}

function press(graph: Graph, key: string, shiftKey = false): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })
  graph.element.dispatchEvent(event)
  dom.flushFrames()
  return event
}

function hoverAt(graph: Graph, x: number, y: number): GraphTarget | null {
  const point = graph.view.toScreen({ x, y })
  graph.element.querySelector('canvas')?.dispatchEvent(
    new PointerEvent('pointermove', {
      clientX: point.x,
      clientY: point.y,
      pointerId: 1,
      pointerType: 'mouse',
      bubbles: true,
    }),
  )
  dom.flushFrames()
  return graph.store.state.hovered as GraphTarget | null
}

const zoomOut = (graph: Graph) => graph.view.set({ x: 0, y: 0, zoom: 1 })
const spoken = (graph: Graph) => graph.element.querySelector('[aria-live]')?.textContent

const hides: Record<string, (graph: Graph) => void> = {
  time: (graph) => graph.time.set(early),
  state: (graph) => graph.states.set('off', { nodes: ['b', 'g'] }),
  layer: (graph) => graph.layers.hide(['extra']),
}

describe('the focus and the hover of a hidden element', () => {
  for (const [name, hide] of Object.entries(hides)) {
    it(`leave with what a ${name} hides`, () => {
      for (const target of [node('b'), node('g'), edge('ab')]) {
        const graph = mount()
        const changes = vi.fn()
        graph.on('focuschange', ({ target: next }) => changes(next?.key ?? null))
        graph.focus.set(target)
        dom.flushFrames()
        expect(spoken(graph)).not.toBe('')
        hide(graph)
        dom.flushFrames()
        expect(graph.focus.get()).toBeNull()
        expect(changes.mock.calls).toEqual([[target.key], [null]])
        expect(spoken(graph)).toBe('')
        press(graph, 'Enter')
        expect(graph.selection.get()).toEqual({ nodes: [], edges: [] })
        graph.destroy()
      }
      const graph = mount()
      expect(hoverAt(graph, 100, 0)?.key).toBe('b')
      hide(graph)
      dom.flushFrames()
      expect(graph.store.state.hovered).toBeNull()
      graph.destroy()
    })

    it(`cannot be set on what a ${name} hides`, () => {
      const graph = mount()
      graph.focus.set(node('a'))
      hide(graph)
      for (const target of [node('b'), node('g'), edge('ab')]) {
        graph.focus.set(target)
        expect(graph.focus.get()?.key).toBe('a')
      }
      dom.flushFrames()
      graph.focus.set(node('b'))
      expect(graph.focus.get()?.key).toBe('a')
      graph.destroy()
    })
  }

  it('keep the focus out of the zoom range, without activation, and drop the hover', () => {
    for (const target of [node('b'), node('g'), edge('ab')]) {
      const graph = mount()
      graph.focus.set(target)
      zoomOut(graph)
      for (const key of ['Enter', ' ']) {
        expect(press(graph, key).defaultPrevented).toBe(false)
        expect(press(graph, key, true).defaultPrevented).toBe(false)
      }
      expect(graph.focus.get()?.key).toBe(target.key)
      expect(graph.selection.get()).toEqual({ nodes: [], edges: [] })
      expect(graph.groups.folded()).toEqual([])
      graph.view.set({ x: 0, y: 0, zoom: 3 })
      expect(press(graph, ' ').defaultPrevented).toBe(true)
      const selected = graph.selection.get()
      expect([...selected.nodes, ...selected.edges]).toEqual([target.key])
      graph.destroy()
    }
    const graph = mount()
    expect(hoverAt(graph, 100, 0)?.key).toBe('b')
    zoomOut(graph)
    dom.flushFrames()
    expect(graph.store.state.hovered).toBeNull()
    graph.destroy()
  })

  it('can be set out of the zoom range, also while a state hides other elements', () => {
    const graph = mount()
    graph.states.set('off', { nodes: ['c'] })
    zoomOut(graph)
    dom.flushFrames()
    graph.focus.set(node('b'))
    dom.flushFrames()
    expect(graph.focus.get()?.key).toBe('b')
    graph.destroy()
  })

  it('does not activate a node that the window hid since the last frame', () => {
    const graph = mount()
    graph.focus.set(node('b'))
    dom.flushFrames()
    graph.time.set(early)
    graph.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(graph.selection.get().nodes).toEqual([])
    graph.destroy()
  })

  it('moves with the arrows from a shown node when the selected one is hidden', () => {
    const graph = mount({ selection: { nodes: ['b'] } })
    press(graph, 'ArrowDown')
    expect(graph.focus.get()?.key).toBe('b')
    graph.focus.set(null)
    graph.time.set(early)
    dom.flushFrames()
    press(graph, 'ArrowDown')
    expect(graph.focus.get()?.key).toBe('a')
    graph.destroy()
  })

  it('does not come back with the page focus on a node hidden meanwhile', () => {
    const graph = mount()
    graph.focus.set(node('b'))
    dom.flushFrames()
    graph.element.blur()
    expect(graph.focus.get()).toBeNull()
    graph.time.set(early)
    dom.flushFrames()
    graph.element.focus()
    expect(graph.focus.get()).toBeNull()
    graph.destroy()
  })

  it('leaves an edge that its merged edge no longer holds in the window', () => {
    const graph = mount({}, true)
    graph.focus.set(edge('ac2'))
    expect(graph.focus.get()?.key).toBe('ac2')
    graph.time.set(early)
    dom.flushFrames()
    expect(graph.focus.get()).toBeNull()
    graph.focus.set(edge('ac2'))
    expect(graph.focus.get()).toBeNull()
    graph.destroy()
  })

  it('still moves with focus.set when the focused state hides the rest', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      {
        definition: defineGraph({
          marks: [nodes(items.slice(0, 3), { x: 'x', y: 'y' })],
          states: { focused: { others: { hide: true } } },
        }),
        ariaLabel: 'graph',
      },
      () => fakeRenderer(),
    )
    dom.flushFrames()
    graph.focus.set(node('a'))
    dom.flushFrames()
    graph.focus.set(node('c'))
    dom.flushFrames()
    expect(graph.focus.get()?.key).toBe('c')
    graph.destroy()
  })
})
