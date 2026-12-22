import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { mapSurface } from '../map'
import { nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { fakeMap } from '../testing/map'
import type { Layout, LiveSource, SourceChange } from '../types'
import { createGraphHost } from './mount-graph'

vi.mock('../webgl/renderer', () => ({
  createWebglRenderer: () => fakeRenderer(),
  createSharedRenderer: () => fakeRenderer(),
}))

interface Place {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly far: number
}

const rows: Place[] = [
  { id: 'a', x: 0, y: 0, far: 500 },
  { id: 'b', x: 100, y: 0, far: 600 },
]

function live(items: readonly Place[]): LiveSource<Place> {
  return {
    subscribeChanges(callback, options) {
      if (options?.includeInitialState) {
        callback(
          items.map((value): SourceChange<Place> => ({ type: 'insert', key: value.id, value })),
        )
      }
      return { unsubscribe() {} }
    },
  }
}

let dom: FakeDom

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  dom.restore()
  document.body.replaceChildren()
})

function counted(items: readonly Place[]) {
  const held = { subscribers: 0, refuse: false }
  const source: LiveSource<Place> = {
    subscribeChanges(callback, options) {
      if (held.refuse) throw new Error('refused')
      held.subscribers++
      live(items).subscribeChanges(callback, options)
      return {
        unsubscribe() {
          held.subscribers--
        },
      }
    },
  }
  return { held, source }
}

function placedBy(source: LiveSource<Place>) {
  return defineGraph({ marks: [nodes(source, { x: 'x', y: 'y' })] })
}

function mount(
  definition: Parameters<typeof createGraphHost>[1]['definition'],
  options: Partial<Parameters<typeof createGraphHost>[1]> = {},
) {
  const container = document.createElement('div')
  document.body.append(container)
  return createGraphHost(container, { definition, ariaLabel: 'graph', ...options }, () =>
    fakeRenderer(),
  )
}

describe('definition updates', () => {
  it('moves nodes to the channel of the last of two updates within one frame', () => {
    const graph = mount(defineGraph({ marks: [nodes(live(rows), { x: 'x', y: 'y' })] }))
    dom.flushFrames()
    expect(graph.positions.get('a')?.x).toBe(0)
    const next = live(rows)
    graph.update({ definition: defineGraph({ marks: [nodes(next, { x: 'x', y: 'y' })] }) })
    graph.update({ definition: defineGraph({ marks: [nodes(next, { x: 'far', y: 'y' })] }) })
    dom.flushFrames()
    expect(graph.positions.get('a')?.x).toBe(500)
    expect(graph.positions.get('b')?.x).toBe(600)
    graph.destroy()
  })

  it('moves the focus with the keyboard right after a mark leaves', () => {
    const first = nodes([{ id: 'a', x: 0, y: 0 }], { x: 'x', y: 'y' })
    const second = nodes([{ id: 'b', x: 100, y: 0 }], { x: 'x', y: 'y' })
    const graph = mount(defineGraph({ marks: [first, second] }))
    dom.flushFrames()
    graph.focus.set({ kind: 'node', key: 'a' })
    graph.update({ definition: defineGraph({ marks: [first] }) })
    const key = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
    expect(() => graph.element.dispatchEvent(key)).not.toThrow()
    graph.destroy()
  })
})

describe('an update that throws', () => {
  it('keeps the graph as it was, and applies the same definition once it can', () => {
    const first = counted(rows)
    const second = counted([...rows, { id: 'c', x: 0, y: 100, far: 700 }])
    const graph = mount(placedBy(first.source))
    dom.flushFrames()
    second.held.refuse = true
    const next = placedBy(second.source)
    expect(() => graph.update({ definition: next })).toThrow('refused')
    dom.flushFrames()
    expect(graph.count().nodes).toBe(2)
    expect(first.held.subscribers).toBe(1)
    second.held.refuse = false
    graph.update({ definition: next })
    dom.flushFrames()
    expect(graph.count().nodes).toBe(3)
    expect([first.held.subscribers, second.held.subscribers]).toEqual([0, 1])
    graph.destroy()
    expect(second.held.subscribers).toBe(0)
  })

  it('takes up again the layout run it stopped', () => {
    const starts: string[] = []
    const layout = (name: string): Layout => ({
      name,
      options: {},
      start: () => {
        starts.push(name)
        return { pin: () => {}, stop: () => {} }
      },
    })
    const items = [{ id: 'a' }, { id: 'b' }]
    const graph = mount(defineGraph({ marks: [nodes(items)], layout: layout('kept') }))
    dom.flushFrames()
    const refused = counted(rows)
    refused.held.refuse = true
    expect(() =>
      graph.update({
        definition: defineGraph({ marks: [nodes(refused.source)], layout: layout('other') }),
      }),
    ).toThrow('refused')
    dom.flushFrames()
    expect(starts).toEqual(['kept', 'kept'])
    graph.destroy()
  })

  it('still finishes the move to another surface', () => {
    const first = counted(rows)
    const second = counted(rows.slice(1))
    const graph = mount(placedBy(first.source))
    dom.flushFrames()
    second.held.refuse = true
    const next = placedBy(second.source)
    const surface = mapSurface(fakeMap().map)
    expect(() => graph.update({ definition: next, surface })).toThrow('refused')
    expect(graph.store.state.surface).toBe('map')
    expect(graph.count().nodes).toBe(2)
    second.held.refuse = false
    graph.update({ definition: next, surface })
    expect(graph.count().nodes).toBe(1)
    graph.destroy()
    expect([first.held.subscribers, second.held.subscribers]).toEqual([0, 0])
  })
})

describe('an update during which a subscriber destroys the graph', () => {
  const view = { x: 0, y: 0, zoom: 1 }
  const cases: readonly (readonly [string, object, object])[] = [
    ['selection', { selection: { nodes: [] } }, { selection: { nodes: ['a'] } }],
    ['view', { view }, { view: { ...view, zoom: 2 } }],
    ['time', { time: null }, { time: { start: 0, end: 1 } }],
    ['hidden layers', { hiddenLayers: [] }, { hiddenLayers: ['x'] }],
    ['folded groups', { folded: [] }, { folded: ['a'] }],
    ['open merges', { openMerges: [] }, { openMerges: ['x'] }],
  ]

  for (const [name, before, after] of cases) {
    it(`subscribes to nothing after a change of ${name}`, () => {
      const first = counted(rows)
      const second = counted(rows)
      const graph = mount(placedBy(first.source), before)
      dom.flushFrames()
      graph.store.subscribe(() => graph.destroy())
      graph.update({ ...after, definition: placedBy(second.source) })
      expect(graph.destroyed).toBe(true)
      expect([first.held.subscribers, second.held.subscribers]).toEqual([0, 0])
    })
  }

  it('subscribes to nothing after the end of the run it replaces', () => {
    const endless: Layout = {
      name: 'endless',
      options: {},
      start: () => ({ pin: () => {}, stop: () => {} }),
    }
    const graph = mount(defineGraph({ marks: [nodes([{ id: 'a' }])], layout: endless }))
    dom.flushFrames()
    const next = counted(rows)
    graph.on('layoutend', () => graph.destroy())
    graph.update({ definition: defineGraph({ marks: [nodes(next.source)], layout: null }) })
    expect(graph.destroyed).toBe(true)
    expect(next.held.subscribers).toBe(0)
  })
})
