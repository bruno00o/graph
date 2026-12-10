import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { createGraphHost, type GraphInstance } from '../host/mount-graph'
import { nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { createHoverPreview } from './index'

interface Item {
  readonly id: string
  readonly parent?: string
  readonly x?: number
  readonly y?: number
}

const items: Item[] = [
  { id: 'g' },
  { id: 'a', parent: 'g', x: -200, y: 200 },
  { id: 'b', parent: 'g', x: -180, y: 200 },
]

let dom: FakeDom
const opened: GraphInstance[] = []

function mount(label: string): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [nodes<Item>(items, { x: 'x', y: 'y', parent: 'parent' })],
        layout: null,
        transitions: { layout: 0, positions: 0 },
      }),
      ariaLabel: label,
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

describe('createHoverPreview inner replacement', () => {
  it('suspends the replaced inner graph when the preview is open', () => {
    const graph = mount('outer')
    const first = mount('first')
    const second = mount('second')
    const preview = createHoverPreview(graph, {
      element: document.createElement('div'),
      inner: first,
    })
    expect(first.store.state.suspended).toBe(true)
    preview.open({ kind: 'node', key: 'g' })
    expect(first.store.state.suspended).toBe(false)
    preview.update({ inner: second })
    expect(second.store.state.suspended).toBe(false)
    expect(first.store.state.suspended).toBe(true)
    preview.close()
    expect(second.store.state.suspended).toBe(true)
  })

  it('suspends the inner graph when it is set back to null while open', () => {
    const graph = mount('outer')
    const first = mount('first')
    const preview = createHoverPreview(graph, {
      element: document.createElement('div'),
      inner: first,
    })
    preview.open({ kind: 'node', key: 'g' })
    expect(first.store.state.suspended).toBe(false)
    preview.update({ inner: null })
    expect(first.store.state.suspended).toBe(true)
  })

  it('shows the element once the graph that replaced the inner one drew', async () => {
    const graph = mount('outer')
    const first = mount('first')
    const second = mount('second')
    vi.spyOn(first, 'drawn').mockReturnValue(new Promise(() => {}))
    const element = document.createElement('div')
    const preview = createHoverPreview(graph, { element, inner: first })
    preview.open({ kind: 'node', key: 'g' })
    preview.update({ inner: second })
    expect(element.style.visibility).toBe('hidden')
    dom.flushFrames()
    await vi.waitFor(() => expect(element.style.visibility).toBe(''))
  })

  it('shows the element at once when the inner graph goes before it drew', () => {
    const graph = mount('outer')
    const first = mount('first')
    const element = document.createElement('div')
    const preview = createHoverPreview(graph, { element, inner: first })
    preview.open({ kind: 'node', key: 'g' })
    preview.update({ inner: null })
    expect(element.style.visibility).toBe('')
  })
})
