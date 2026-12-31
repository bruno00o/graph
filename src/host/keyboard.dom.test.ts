import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { InteractionOptions, View } from '../types'
import type { GraphPointerEvent } from './events'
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
}

const items: Item[] = [
  { id: 'a', x: -100, y: 0 },
  { id: 'b', x: 100, y: 0 },
  { id: 'c', x: 0, y: 100 },
]
const links: Link[] = [{ id: 'ab', from: 'a', to: 'b' }]

let dom: FakeDom

function mount(interaction: InteractionOptions = {}, initialView?: View): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [
          edges<Link>(links, { source: 'from', target: 'to' }),
          nodes<Item>(items, { x: 'x', y: 'y' }),
        ],
        interaction,
        layout: null,
      }),
      ariaLabel: 'graphe',
      initialView,
    },
    fakeRenderer,
  )
  dom.flushFrames()
  return graph
}

function press(graph: GraphInstance, key: string): boolean {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  graph.element.dispatchEvent(event)
  dom.flushFrames()
  return event.defaultPrevented
}

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  dom.restore()
})

describe('keyboard and focus', () => {
  it('keeps the view still on the fit key when pan or zoom is off', () => {
    for (const interaction of [{ pan: false }, { zoom: false }]) {
      const graph = mount(interaction, { x: 500, y: 500, zoom: 4 })
      expect(press(graph, '0')).toBe(false)
      expect(graph.view.get()).toEqual({ x: 500, y: 500, zoom: 4 })
      graph.destroy()
    }
  })

  it('leaves the zoom, fit and clear keys to the page when their part is off', () => {
    const graph = mount(
      { keyboard: { zoom: false, fit: false, clear: false } },
      { x: 500, y: 500, zoom: 4 },
    )
    expect(press(graph, '+')).toBe(false)
    expect(press(graph, '-')).toBe(false)
    expect(press(graph, '0')).toBe(false)
    expect(graph.view.get()).toEqual({ x: 500, y: 500, zoom: 4 })
    graph.selection.set({ nodes: ['a'] })
    graph.focus.set({ kind: 'node', key: 'a' })
    expect(press(graph, 'Escape')).toBe(false)
    expect(graph.selection.get().nodes).toEqual(['a'])
    expect(graph.focus.get()?.key).toBe('a')
    expect(press(graph, 'ArrowRight')).toBe(true)
    expect(graph.focus.get()?.key).not.toBe('a')
    expect(press(graph, 'Enter')).toBe(true)
    graph.destroy()
  })

  it('keeps every key on with an empty keyboard object', () => {
    const graph = mount({ keyboard: {} }, { x: 0, y: 0, zoom: 1 })
    expect(press(graph, '+')).toBe(true)
    expect(press(graph, '0')).toBe(true)
    graph.selection.set({ nodes: ['a'] })
    expect(press(graph, 'Escape')).toBe(true)
    expect(graph.selection.get().nodes).toEqual([])
    graph.destroy()
  })

  it('keeps the view still when the keyboard focus moves off screen with pan off', () => {
    const graph = mount({ pan: false, zoom: false }, { x: -100, y: 0, zoom: 4 })
    graph.focus.set({ kind: 'node', key: 'a' })
    dom.flushFrames()
    press(graph, 'ArrowRight')
    expect(graph.focus.get()?.key).not.toBe('a')
    expect(graph.view.get()).toEqual({ x: -100, y: 0, zoom: 4 })
    graph.focus.set(null)
    graph.focus.set({ kind: 'node', key: 'b' })
    dom.flushFrames()
    expect(graph.view.get().x).toBe(100)
    graph.destroy()
  })

  it('moves the focus once with focus.set after the element lost the DOM focus', () => {
    const graph = mount()
    graph.focus.set({ kind: 'node', key: 'a' })
    graph.element.blur()
    graph.element.dispatchEvent(new FocusEvent('blur'))
    const seen: (string | null)[] = []
    graph.on('focuschange', ({ target }) => seen.push(target ? String(target.key) : null))
    graph.focus.set({ kind: 'node', key: 'b' })
    expect(seen).toEqual(['b'])
    graph.destroy()
  })

  it('moves the focus with the keyboard right after a mark leaves', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const first = nodes([{ id: 'a', x: 0, y: 0 }], { x: 'x', y: 'y' })
    const second = nodes([{ id: 'b', x: 100, y: 0 }], { x: 'x', y: 'y' })
    const graph = createGraphHost(
      container,
      { definition: defineGraph({ marks: [first, second] }), ariaLabel: 'graphe' },
      fakeRenderer,
    )
    dom.flushFrames()
    graph.focus.set({ kind: 'node', key: 'a' })
    graph.update({ definition: defineGraph({ marks: [first] }) })
    expect(() => press(graph, 'ArrowRight')).not.toThrow()
    expect(graph.focus.get()?.key).toBe('a')
    graph.destroy()
  })

  it('writes its focus ring only when it changes, and keeps the theme', async () => {
    let themes = 0
    let palettes = 0
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      {
        definition: defineGraph({ marks: [nodes<Item>(items, { x: 'x', y: 'y' })] }),
        ariaLabel: 'graphe',
      },
      () => ({
        ...fakeRenderer(),
        setTheme: () => {
          themes++
        },
        setPalette: () => {
          palettes++
        },
      }),
    )
    dom.flushFrames()
    await new Promise((resolve) => setTimeout(resolve, 0))
    const before = { themes, palettes }
    const style = graph.element.style
    let writes = 0
    const counted = new Proxy(style, {
      set: (target, name, value) => {
        if (name === 'outline') writes++
        return Reflect.set(target, name, value)
      },
    })
    Object.defineProperty(graph.element, 'style', { configurable: true, get: () => counted })
    graph.focus.set({ kind: 'node', key: 'a' })
    graph.focus.set({ kind: 'node', key: 'b' })
    graph.element.dispatchEvent(new FocusEvent('blur'))
    await new Promise((resolve) => setTimeout(resolve, 0))
    dom.flushFrames()
    expect(writes).toBe(0)
    expect({ themes, palettes }).toEqual(before)
    graph.destroy()
  })

  const outlined = (graph: GraphInstance) =>
    graph.element.style.outline.includes('--graph-focus-ring')
  const spoken = (graph: GraphInstance) =>
    graph.element.querySelector('[aria-live]')?.textContent ?? null

  it('outlines the graph again once Escape leaves no node focused', () => {
    const graph = mount()
    graph.focus.set({ kind: 'node', key: 'a' })
    expect(outlined(graph)).toBe(false)
    expect(spoken(graph)).not.toBe('')
    press(graph, 'Escape')
    expect(graph.focus.get()).toBeNull()
    expect(outlined(graph)).toBe(true)
    expect(spoken(graph)).toBe('')
    press(graph, 'ArrowRight')
    expect(graph.focus.get()).not.toBeNull()
    expect(outlined(graph)).toBe(false)
    graph.destroy()
  })

  it('outlines the graph again when the focused node leaves the data or hides', () => {
    const graph = mount()
    const define = (kept: readonly Item[]) =>
      defineGraph({
        marks: [nodes<Item>(kept, { x: 'x', y: 'y' })],
        states: { away: { hide: true } },
      })
    const seen: (string | null)[] = []
    graph.update({ definition: define(items) })
    graph.on('focuschange', ({ target }) => seen.push(target ? String(target.key) : null))
    graph.focus.set({ kind: 'node', key: 'a' })
    graph.update({ definition: define(items.filter((item) => item.id !== 'a')) })
    dom.flushFrames()
    expect(graph.focus.get()).toBeNull()
    expect(outlined(graph)).toBe(true)
    expect(spoken(graph)).toBe('')
    graph.focus.set({ kind: 'node', key: 'b' })
    expect(outlined(graph)).toBe(false)
    graph.states.set('away' as never, { nodes: ['b'] })
    dom.flushFrames()
    expect(graph.focus.get()).toBeNull()
    expect(outlined(graph)).toBe(true)
    expect(seen).toEqual(['a', null, 'b', null])
    graph.destroy()
  })

  it('shows no outline after a press of the pointer, nor once the page focus is elsewhere', () => {
    const graph = mount()
    const elsewhere = document.createElement('button')
    document.body.append(elsewhere)
    const canvas = graph.element.querySelector('canvas') as HTMLCanvasElement
    const click = () => {
      for (const type of ['pointerdown', 'pointerup']) {
        canvas.dispatchEvent(
          new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: 5, clientY: 5 }),
        )
      }
    }
    graph.focus.set({ kind: 'node', key: 'a' })
    click()
    expect(graph.focus.get()).toBeNull()
    expect(outlined(graph)).toBe(false)
    graph.focus.set({ kind: 'node', key: 'a' })
    press(graph, 'Escape')
    expect(outlined(graph)).toBe(true)
    click()
    expect(outlined(graph)).toBe(false)
    graph.focus.set({ kind: 'node', key: 'a' })
    elsewhere.focus()
    expect(graph.focus.get()).toBeNull()
    expect(outlined(graph)).toBe(false)
    expect(spoken(graph)).toBe('')
    graph.destroy()
  })

  it('shows no outline with the keyboard off', () => {
    const graph = mount({ keyboard: false })
    graph.element.tabIndex = 0
    graph.element.focus()
    graph.focus.set({ kind: 'node', key: 'a' })
    graph.focus.set(null)
    expect(outlined(graph)).toBe(false)
    graph.destroy()
  })

  describe('on the Menu key', () => {
    function menu(on: Element): MouseEvent {
      const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
      on.dispatchEvent(event)
      return event
    }

    function reported(graph: GraphInstance): GraphPointerEvent[] {
      const events: GraphPointerEvent[] = []
      graph.on('contextmenu', (event) => events.push(event))
      return events
    }

    it('reports contextmenu on the focused element, at its place', () => {
      const graph = mount({}, { x: 0, y: 0, zoom: 2 })
      const events = reported(graph)
      const { width, height } = graph.store.state
      graph.focus.set({ kind: 'node', key: 'b' })
      dom.flushFrames()
      const { view } = graph.store.state
      const originalEvent = menu(graph.element)
      expect(events).toEqual([
        {
          target: expect.objectContaining({ kind: 'node', key: 'b' }),
          point: {
            x: width / 2 + (100 - view.x) * view.zoom,
            y: height / 2 + (0 - view.y) * view.zoom,
          },
          world: { x: 100, y: 0 },
          originalEvent,
        },
      ])
      expect(originalEvent.defaultPrevented).toBe(false)
      graph.focus.set({ kind: 'edge', key: 'ab' })
      menu(graph.element)
      expect(events[1]).toMatchObject({
        target: { kind: 'edge', key: 'ab' },
        world: { x: 0, y: 0 },
      })
      graph.destroy()
    })

    it('reports the background, at the center, without a focused element that shows', () => {
      const graph = mount({}, { x: 7, y: 9, zoom: 1 })
      const events = reported(graph)
      const { width, height } = graph.store.state
      menu(graph.element)
      expect(events).toMatchObject([
        { target: null, point: { x: width / 2, y: height / 2 }, world: { x: 7, y: 9 } },
      ])
      graph.destroy()
    })

    it('fires once for a right click, and not for an element inside or with the keyboard off', () => {
      const graph = mount()
      const events = reported(graph)
      menu(graph.element.querySelector('canvas') as HTMLCanvasElement)
      expect(events).toHaveLength(1)
      const field = document.createElement('input')
      graph.element.append(field)
      menu(field)
      expect(events).toHaveLength(1)
      graph.destroy()
      const still = mount({ keyboard: false })
      const none = reported(still)
      menu(still.element)
      expect(none).toEqual([])
      still.destroy()
    })
  })
})
