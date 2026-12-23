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
  { id: 'h' },
  { id: 'a', parent: 'g', x: -200, y: 200 },
  { id: 'b', parent: 'g', x: -180, y: 200 },
  { id: 'c', parent: 'h', x: -200, y: 0 },
  { id: 'd', parent: 'h', x: -180, y: 0 },
  { id: 'e', x: 200, y: 200 },
]

const links: Link[] = [
  { id: 'ab', from: 'a', to: 'b' },
  { id: 'ae', from: 'a', to: 'e' },
]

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
      initialFolded: ['g', 'h'],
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

function pointer(
  graph: GraphInstance,
  type: string,
  at: { x: number; y: number },
  init: PointerEventInit = {},
) {
  graph.element.querySelector('canvas')?.dispatchEvent(
    new PointerEvent(type, {
      clientX: at.x,
      clientY: at.y,
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      bubbles: true,
      ...init,
    }),
  )
}

function rest(graph: GraphInstance, key: Key | null) {
  if (key === null) pointer(graph, 'pointermove', { x: 790, y: 10 })
  else pointer(graph, 'pointermove', screenOf(graph, key))
}

function tap(graph: GraphInstance, at: { x: number; y: number }, init: PointerEventInit = {}) {
  pointer(graph, 'pointerdown', at, init)
  pointer(graph, 'pointerup', at, init)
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

describe('createHoverPreview', () => {
  it('opens on a folded group after the pointer rests there, and closes once it leaves', () => {
    const graph = mount()
    const element = document.createElement('div')
    const preview = createHoverPreview(graph, { element })
    expect(element.parentElement?.hasAttribute('data-graph-anchor')).toBe(true)
    expect(element.style.visibility).toBe('hidden')
    rest(graph, 'g')
    expect(graph.store.state.hovered?.key).toBe('g')
    vi.advanceTimersByTime(340)
    expect(preview.store.state.target).toBeNull()
    vi.advanceTimersByTime(20)
    expect(preview.store.state).toMatchObject({ target: { kind: 'node', key: 'g' }, pinned: false })
    expect(element.style.visibility).toBe('')
    expect(element.parentElement?.style.pointerEvents).toBe('auto')
    rest(graph, null)
    vi.advanceTimersByTime(290)
    expect(preview.store.state.target?.key).toBe('g')
    vi.advanceTimersByTime(20)
    expect(preview.store.state.target).toBeNull()
    expect(element.style.visibility).toBe('hidden')
    expect(element.parentElement?.style.pointerEvents).toBe('none')
  })

  it('leaves plain nodes alone by default, and follows accept', () => {
    const graph = mount()
    const preview = createHoverPreview(graph, { element: document.createElement('div') })
    rest(graph, 'e')
    vi.advanceTimersByTime(1000)
    expect(preview.store.state.target).toBeNull()
    preview.update({ accept: (target) => target.key === 'e' })
    rest(graph, null)
    rest(graph, 'e')
    vi.advanceTimersByTime(400)
    expect(preview.store.state.target?.key).toBe('e')
  })

  it('stays open while the pointer is on the preview', () => {
    const graph = mount()
    const element = document.createElement('div')
    const preview = createHoverPreview(graph, { element })
    rest(graph, 'g')
    vi.advanceTimersByTime(400)
    rest(graph, null)
    element.dispatchEvent(new PointerEvent('pointerenter'))
    vi.advanceTimersByTime(2000)
    expect(preview.store.state.target?.key).toBe('g')
    element.dispatchEvent(new PointerEvent('pointerleave'))
    vi.advanceTimersByTime(400)
    expect(preview.store.state.target).toBeNull()
  })

  it('moves to another group quickly, but not while the pointer heads to the preview', () => {
    const graph = mount()
    const element = document.createElement('div')
    const preview = createHoverPreview(graph, {
      element,
      accept: (target) => target.key === 'g' || target.key === 'h',
    })
    rest(graph, 'g')
    vi.advanceTimersByTime(400)
    rest(graph, 'h')
    vi.advanceTimersByTime(110)
    expect(preview.store.state.target?.key).toBe('h')

    const g = screenOf(graph, 'g')
    const h = screenOf(graph, 'h')
    expect(h.y).toBeLessThan(g.y)
    rest(graph, null)
    vi.advanceTimersByTime(400)
    expect(preview.store.state.target).toBeNull()
    rest(graph, 'g')
    vi.advanceTimersByTime(400)
    expect(preview.store.state.target?.key).toBe('g')
    vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(h.x - 200, h.y - 150, 400, 100),
    )
    pointer(graph, 'pointermove', { x: g.x, y: g.y - 1 })
    rest(graph, 'h')
    vi.advanceTimersByTime(200)
    expect(preview.store.state.target?.key).toBe('g')
    pointer(graph, 'pointermove', { x: h.x, y: h.y - 2 })
    vi.advanceTimersByTime(200)
    expect(preview.store.state.target?.key).toBe('g')
    vi.advanceTimersByTime(150)
    expect(preview.store.state.target?.key).toBe('h')
  })

  it('opens at once and pins on a tap or a click, and closes on a press elsewhere', () => {
    const graph = mount()
    const preview = createHoverPreview(graph, { element: document.createElement('div') })
    tap(graph, screenOf(graph, 'g'), { pointerType: 'touch' })
    expect(preview.store.state).toMatchObject({ target: { key: 'g' }, pinned: true })
    rest(graph, null)
    vi.advanceTimersByTime(2000)
    expect(preview.store.state.target?.key).toBe('g')
    tap(graph, screenOf(graph, 'e'), { pointerType: 'touch' })
    expect(preview.store.state.target).toBeNull()
    tap(graph, screenOf(graph, 'g'))
    expect(preview.store.state.pinned).toBe(true)
    document.body.dispatchEvent(
      new PointerEvent('pointerdown', { clientX: 900, clientY: 700, bubbles: true }),
    )
    expect(preview.store.state.target).toBeNull()
    tap(graph, screenOf(graph, 'g'))
    const toolbar = document.createElement('button')
    document.body.append(toolbar)
    toolbar.dispatchEvent(
      new PointerEvent('pointerdown', { clientX: 10, clientY: 10, bubbles: true }),
    )
    expect(preview.store.state.target).toBeNull()
  })

  it('closes when a pan, a lasso or a pinch starts, and keeps a press inside the preview', () => {
    const graph = mount()
    const element = document.createElement('div')
    const preview = createHoverPreview(graph, { element })
    const g = screenOf(graph, 'g')
    tap(graph, g)
    expect(preview.store.state.pinned).toBe(true)
    element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 5 }))
    element.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 5 }))
    expect(preview.store.state.target?.key).toBe('g')
    pointer(graph, 'pointerdown', { x: 700, y: 500 })
    pointer(graph, 'pointermove', { x: 703, y: 500 })
    expect(preview.store.state.target?.key).toBe('g')
    pointer(graph, 'pointermove', { x: 710, y: 500 })
    expect(preview.store.state.target).toBeNull()
    rest(graph, 'g')
    vi.advanceTimersByTime(1000)
    expect(preview.store.state.target).toBeNull()
    pointer(graph, 'pointerup', { x: 710, y: 500 })
    rest(graph, 'g')
    rest(graph, 'g')
    vi.advanceTimersByTime(400)
    expect(preview.store.state.target?.key).toBe('g')
    pointer(graph, 'pointerdown', { x: 700, y: 500 }, { pointerType: 'touch', pointerId: 2 })
    pointer(graph, 'pointerdown', { x: 600, y: 500 }, { pointerType: 'touch', pointerId: 3 })
    expect(preview.store.state.target).toBeNull()
  })

  it('opens on the keyboard focus after the delay, and Escape closes it before the graph sees it', () => {
    const graph = mount()
    const element = document.createElement('div')
    const preview = createHoverPreview(graph, { element })
    graph.focus.set({ kind: 'node', key: 'g' })
    vi.advanceTimersByTime(340)
    expect(preview.store.state.target).toBeNull()
    vi.advanceTimersByTime(20)
    expect(preview.store.state).toMatchObject({ target: { key: 'g' }, pinned: true })
    graph.selection.set({ nodes: ['e'] })
    const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    graph.element.dispatchEvent(key)
    expect(key.defaultPrevented).toBe(true)
    expect(preview.store.state.target).toBeNull()
    expect(graph.selection.get().nodes).toEqual(['e'])
    expect(graph.store.state.focused?.key).toBe('g')
    graph.element.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    )
    expect(graph.selection.get().nodes).toEqual([])
  })

  it('stays open while the focus moves between the graph and the preview, and closes past them', () => {
    const graph = mount()
    const element = document.createElement('div')
    const inside = document.createElement('button')
    const outside = document.createElement('button')
    element.append(inside)
    document.body.append(outside)
    const preview = createHoverPreview(graph, { element })
    const open = () => {
      graph.focus.set({ kind: 'node', key: 'g' })
      vi.advanceTimersByTime(400)
      expect(preview.store.state.target?.key).toBe('g')
    }
    open()
    inside.focus()
    vi.advanceTimersByTime(1000)
    expect(preview.store.state.target?.key).toBe('g')
    graph.element.focus()
    vi.advanceTimersByTime(1000)
    expect(preview.store.state.target?.key).toBe('g')
    inside.focus()
    outside.focus()
    expect(preview.store.state.target).toBeNull()
    expect(document.activeElement).toBe(outside)
    open()
    outside.focus()
    expect(preview.store.state.target).toBeNull()
  })

  it('stays closed when Escape gives the focus back to the graph', () => {
    const graph = mount()
    const element = document.createElement('div')
    const inside = document.createElement('button')
    element.append(inside)
    const preview = createHoverPreview(graph, { element })
    graph.focus.set({ kind: 'node', key: 'g' })
    vi.advanceTimersByTime(400)
    inside.focus()
    inside.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    )
    expect(document.activeElement).toBe(graph.element)
    vi.advanceTimersByTime(1000)
    expect(preview.store.state.target).toBeNull()
    expect(graph.store.state.focused?.key).toBe('g')
  })

  it('closes when its target unfolds, goes away, or leaves the screen', async () => {
    const graph = mount()
    const preview = createHoverPreview(graph, { element: document.createElement('div') })
    tap(graph, screenOf(graph, 'g'))
    graph.groups.unfold(['g'])
    dom.flushFrames()
    expect(preview.store.state.target).toBeNull()
    graph.groups.fold(['g'])
    dom.flushFrames()
    tap(graph, screenOf(graph, 'g'))
    expect(preview.store.state.target?.key).toBe('g')
    graph.view.set({ x: 5000, y: 5000, zoom: 1 })
    dom.flushFrames()
    expect(preview.store.state.target).toBeNull()
    graph.view.set({ x: -100, y: 100, zoom: 1 })
    dom.flushFrames()
    preview.open({ kind: 'node', key: 'e' })
    graph.update({
      definition: defineGraph({
        marks: [nodes<Item>(items.slice(0, 4), { x: 'x', y: 'y', parent: 'parent' })],
        layout: null,
      }),
    })
    dom.flushFrames()
    expect(preview.store.state.target).toBeNull()
  })

  it('resumes the inner graph when it opens, shows the element once it drew, and suspends it after', async () => {
    const graph = mount()
    const inner = mount()
    const element = document.createElement('div')
    const preview = createHoverPreview(graph, { element, inner })
    expect(inner.store.state.suspended).toBe(true)
    preview.open({ kind: 'node', key: 'g' })
    expect(inner.store.state.suspended).toBe(false)
    expect(element.style.visibility).toBe('hidden')
    dom.flushFrames()
    await vi.waitFor(() => expect(element.style.visibility).toBe(''))
    preview.open({ kind: 'node', key: 'h' })
    expect(element.style.visibility).toBe('')
    preview.close()
    expect(inner.store.state.suspended).toBe(true)
    expect(element.style.visibility).toBe('hidden')
  })

  it('takes one preview per graph, checks its options, and lets go of the element', () => {
    const graph = mount()
    const element = document.createElement('div')
    const preview = createHoverPreview(graph, { element })
    expect(() => createHoverPreview(graph, { element: document.createElement('div') })).toThrow(
      /a preview already/,
    )
    expect(() => preview.update({ side: 'up' as never })).toThrow(TypeError)
    expect(() => preview.update({ align: 'middle' as never })).toThrow(TypeError)
    expect(() => preview.update({ gap: 2 })).toThrow(RangeError)
    expect(() => preview.update({ delay: { open: -1 } })).toThrow(RangeError)
    preview.open({ kind: 'node', key: 'g' })
    preview.destroy()
    expect(element.isConnected).toBe(false)
    expect(element.style.visibility).toBe('')
    expect(preview.store.state.target).toBeNull()
    const next = createHoverPreview(graph, { element })
    graph.destroy()
    expect(element.isConnected).toBe(false)
    expect(() => next.open({ kind: 'node', key: 'g' })).not.toThrow()
    expect(next.store.state.target).toBeNull()
  })
})
