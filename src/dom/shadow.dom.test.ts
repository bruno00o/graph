import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { createShapeEditor, mountShapeEditor } from '../editor'
import { createGraphHost, type GraphInstance } from '../host/mount-graph'
import { createLegend, mountLegend } from '../legend'
import { mapSurface } from '../map'
import { nodes } from '../marks'
import { createHoverPreview } from '../preview'
import { shapes } from '../shapes'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { fakeMap } from '../testing/map'
import { activeAround, crosses, eventOrigin } from './shadow'

interface Item {
  readonly id: string
  readonly side: string
  readonly parent?: string
  readonly x?: number
  readonly y?: number
}

const items: Item[] = [
  { id: 'g', side: 'north' },
  { id: 'a', side: 'north', parent: 'g', x: -100, y: 0 },
  { id: 'b', side: 'south', parent: 'g', x: -80, y: 0 },
  { id: 'c', side: 'south', x: 200, y: 200 },
]

vi.mock('../webgl/renderer', () => ({
  createWebglRenderer: () => fakeRenderer(),
  createSharedRenderer: () => fakeRenderer(),
}))

let dom: FakeDom
let host: HTMLElement
let root: ShadowRoot
let graph: GraphInstance

function definition() {
  return defineGraph({
    marks: [
      shapes([{ id: 'note', geometry: { x: 0, y: -100, width: 100, height: 50 }, text: 'hello' }], {
        name: 'notes',
        label: { text: 'text', wrap: true, scale: 'world', size: 10 },
      }),
      nodes(items, { x: 'x', y: 'y', parent: 'parent', color: 'side' }),
    ],
    interaction: { keyboard: true, select: 'multiple', lens: { key: 'Alt' } },
    layout: null,
    transitions: { layout: 0, positions: 0 },
  })
}

function sent<E extends Event>(event: E): E {
  const read = Object.getOwnPropertyDescriptor(Event.prototype, 'target')?.get
  Object.defineProperty(event, 'target', {
    get: () => {
      const at = event.currentTarget
      return at instanceof Node && root.contains(at) ? read?.call(event) : host
    },
  })
  return event
}

function key(target: Element, name: string): KeyboardEvent {
  const init = { key: name, bubbles: true, cancelable: true, composed: true }
  const event = sent(new KeyboardEvent('keydown', init))
  target.dispatchEvent(event)
  return event
}

function press(target: Element | null, type: string, x: number, y: number): void {
  target?.dispatchEvent(
    sent(
      new PointerEvent(type, {
        clientX: x,
        clientY: y,
        button: 0,
        pointerId: 1,
        pointerType: 'mouse',
        bubbles: true,
        cancelable: true,
        composed: true,
      }),
    ),
  )
}

beforeEach(() => {
  dom = installDom()
  host = document.createElement('div')
  document.body.append(host)
  root = host.attachShadow({ mode: 'open' })
  const container = document.createElement('div')
  root.append(container)
  graph = createGraphHost(
    container,
    {
      definition: definition(),
      ariaLabel: 'graph',
      initialFolded: ['g'],
      initialView: { x: 0, y: 0, zoom: 1 },
    },
    fakeRenderer,
  )
  vi.spyOn(graph.element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600))
  dom.flushFrames()
})

afterEach(() => {
  graph.destroy()
  vi.useRealTimers()
  vi.restoreAllMocks()
  dom.restore()
})

describe('a graph in a shadow root', () => {
  it('reads the focus and the origin of an event inside the root', () => {
    const inner = document.createElement('button')
    root.append(inner)
    inner.focus()
    expect(document.activeElement).toBe(host)
    expect(activeAround(inner)).toBe(inner)
    expect(activeAround(document.createElement('div'))).toBeNull()
    const seen: unknown[] = []
    const listen = (event: Event) => {
      seen.push(
        event.target,
        eventOrigin(event),
        crosses(event, inner),
        crosses(event, graph.element),
      )
    }
    window.addEventListener('keydown', listen)
    key(inner, 'a')
    window.removeEventListener('keydown', listen)
    expect(seen).toEqual([host, inner, true, false])
  })

  it('closes the preview on Escape before the graph sees the key', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const inside = document.createElement('button')
    const element = document.createElement('div')
    element.append(inside)
    const preview = createHoverPreview(graph, { element })
    graph.selection.set({ nodes: ['c'] })
    for (const target of [graph.element, inside]) {
      graph.focus.set(null)
      graph.focus.set({ kind: 'node', key: 'g' })
      vi.advanceTimersByTime(400)
      expect(preview.store.state.target?.key).toBe('g')
      target.focus()
      expect(key(target, 'Escape').defaultPrevented).toBe(true)
      expect(preview.store.state.target).toBeNull()
      expect(graph.selection.get().nodes).toEqual(['c'])
    }
    key(graph.element, 'Escape')
    expect(graph.selection.get().nodes).toEqual([])
  })

  it('opens the preview on a click, and keeps it on a press inside', () => {
    const inside = document.createElement('button')
    const outside = document.createElement('button')
    root.append(outside)
    const element = document.createElement('div')
    element.append(inside)
    const preview = createHoverPreview(graph, { element })
    const place = graph.view.toScreen(graph.positions.get('g') ?? { x: 0, y: 0 })
    const canvas = graph.element.querySelector('canvas')
    press(canvas, 'pointermove', place.x, place.y)
    press(canvas, 'pointerdown', place.x, place.y)
    press(canvas, 'pointerup', place.x, place.y)
    expect(preview.store.state).toMatchObject({ target: { key: 'g' }, pinned: true })
    press(inside, 'pointerdown', 10, 10)
    press(inside, 'pointerup', 10, 10)
    expect(preview.store.state.target?.key).toBe('g')
    press(outside, 'pointerdown', 10, 10)
    expect(preview.store.state.target).toBeNull()
  })

  it('opens the lens with its key while the graph has the focus, never from a field', () => {
    const field = document.createElement('input')
    root.append(field)
    graph.element.focus()
    key(field, 'Alt')
    expect(graph.lens.get()).toBeNull()
    key(graph.element, 'Alt')
    expect(graph.lens.get()).not.toBeNull()
  })

  it('gives the focus back after a legend is rebuilt and after a text is typed', () => {
    const view = mountLegend(createLegend(graph))
    root.append(view.element)
    view.element.querySelector('button')?.focus()
    const item = root.activeElement?.getAttribute('data-item')
    expect(item).toBeTruthy()
    view.update({ toggle: true })
    expect(root.activeElement?.getAttribute('data-item')).toBe(item)

    const editor = createShapeEditor(graph, { newKey: () => 'new' })
    mountShapeEditor(editor, { placeholder: 'Write here' })
    editor.editText('note')
    dom.flushFrames()
    expect(root.activeElement?.tagName).toBe('TEXTAREA')
    editor.cancel()
    dom.flushFrames()
    expect(root.activeElement).toBe(graph.element)
  })

  it('draws after a space typed in a field of the root', () => {
    const field = document.createElement('input')
    root.append(field)
    const editor = createShapeEditor(graph, { tool: 'rectangle', newKey: () => 'new' })
    const edits: unknown[] = []
    editor.on('edit', (event) => edits.push(...event.edits))
    key(field, ' ')
    const canvas = graph.element.querySelector('canvas')
    press(canvas, 'pointerdown', 500, 400)
    press(canvas, 'pointermove', 560, 460)
    press(canvas, 'pointerup', 560, 460)
    expect(edits).toHaveLength(1)
  })

  it('keeps the focus on the graph when it moves to a map and back', () => {
    const { map } = fakeMap()
    root.append(map.getContainer())
    graph.element.focus()
    graph.update({ surface: mapSurface(map) })
    expect(root.activeElement).toBe(graph.element)
    graph.update({ surface: null })
    expect(root.activeElement).toBe(graph.element)
  })
})
