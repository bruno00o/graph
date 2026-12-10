import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { createGraphHost, type GraphInstance } from '../host/mount-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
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
  { id: 'a', x: 0, y: 0 },
  { id: 'b', x: 40, y: 0 },
]

const links: Link[] = [{ id: 'ab', from: 'a', to: 'b' }]

const grouped: Item[] = [
  { id: 'g' },
  { id: 'm', parent: 'g', x: -200, y: 200 },
  { id: 'n', parent: 'g', x: 2000, y: 200 },
  { id: 'e', x: 200, y: 200 },
]

const toMember: Link[] = [{ id: 'me', from: 'm', to: 'e' }]

let dom: FakeDom
const opened: GraphInstance[] = []

function mount(data = items, lines = links, folded: string[] = []): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [
          edges<Link>(lines, { source: 'from', target: 'to' }),
          nodes<Item>(data, { x: 'x', y: 'y', parent: 'parent' }),
        ],
        layout: null,
        transitions: { layout: 0, positions: 0 },
      }),
      ariaLabel: 'graph',
      initialFolded: folded,
      initialView: { x: 20, y: 0, zoom: 1 },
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

describe('createHoverPreview off screen', () => {
  it('closes when an edge target leaves the screen', () => {
    const graph = mount()
    const preview = createHoverPreview(graph, {
      element: document.createElement('div'),
      accept: () => true,
    })
    preview.open({ kind: 'edge', key: 'ab' })
    expect(preview.store.state.target).toMatchObject({ kind: 'edge', key: 'ab' })
    graph.view.set({ x: 5000, y: 5000, zoom: 1 })
    dom.flushFrames()
    expect(preview.store.state.target).toBeNull()
  })

  it('keeps an edge to a folded group open while the drawn edge is on screen', () => {
    const graph = mount(grouped, toMember, ['g'])
    const preview = createHoverPreview(graph, {
      element: document.createElement('div'),
      accept: () => true,
    })
    graph.view.set({ x: 900, y: 200, zoom: 1 })
    dom.flushFrames()
    preview.open({ kind: 'edge', key: 'me' })
    dom.flushFrames()
    expect(preview.store.state.target).toMatchObject({ kind: 'edge', key: 'me' })
  })
})
