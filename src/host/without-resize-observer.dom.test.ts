import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph, mountGraph, nodes } from '../index'
import { mountMinimap } from '../minimap'
import { Graph, Minimap } from '../react'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'

vi.mock('../webgl/renderer', () => ({ createWebglRenderer: () => fakeRenderer() }))

const definition = defineGraph({ marks: [nodes([{ id: 'a' }, { id: 'b' }])] })

let dom: FakeDom

beforeEach(() => {
  dom = installDom()
  vi.stubGlobal('ResizeObserver', undefined)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  vi.restoreAllMocks()
  dom.restore()
})

function host(): HTMLElement {
  const element = document.createElement('div')
  document.body.append(element)
  return element
}

function measure(width: number, height: number): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, width, height),
  )
}

describe('without ResizeObserver', () => {
  it('mounts with the size the element has at the mount', async () => {
    measure(640, 480)
    const graph = mountGraph(host(), { definition, ariaLabel: 'graph' })
    const minimap = mountMinimap(graph)
    dom.flushFrames()
    await graph.settled()
    expect(graph.store.state).toMatchObject({ width: 640, height: 480 })
    expect(graph.count().nodes).toBe(2)
    minimap.destroy()
    graph.destroy()
  })

  it('mounts an element without a size, without a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    measure(0, 0)
    const graph = mountGraph(host(), { definition, ariaLabel: 'graph' })
    expect(graph.store.state).toMatchObject({ width: 0, height: 0 })
    expect(warn).not.toHaveBeenCalled()
    graph.destroy()
  })

  it('renders <Graph> and <Minimap>', async () => {
    const container = host()
    const root = createRoot(container)
    await act(async () => {
      root.render(createElement(Graph, { definition, ariaLabel: 'graph' }, createElement(Minimap)))
    })
    expect(container.querySelector('[data-graph-minimap]')).not.toBeNull()
    await act(async () => root.unmount())
  })
})
