import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { exportSvg } from '../export'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { createGraphHost } from './mount-graph'
import type { Renderer } from './renderer'

const items = [
  { id: 'a', x: 0, y: 0 },
  { id: 'b', x: 4000, y: 1000 },
]

const definition = defineGraph({
  marks: [
    nodes(items, { x: 'x', y: 'y' }),
    edges([{ id: 'ab', source: 'a', target: 'b' }], { source: 'source', target: 'target' }),
  ],
})

const width = 500.5
const height = 400

let dom: FakeDom
let laid = { width: 0, height: 0 }
let scale = 1
let log: string[] = []

beforeEach(() => {
  dom = installDom(width, height, true)
  laid = { width, height }
  scale = 1
  log = []
  const attached = (element: HTMLElement) => (element.isConnected ? laid : { width: 0, height: 0 })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    log.push('read')
    const size = attached(this)
    return new DOMRect(0, 0, size.width * scale, size.height * scale)
  })
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return Math.round(attached(this).width)
  })
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return Math.round(attached(this).height)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  dom.restore()
})

function mount(options: { suspended?: boolean } = {}, attached = true) {
  const container = document.createElement('div')
  if (attached) document.body.append(container)
  const renderer: Renderer = {
    ...fakeRenderer(),
    render: (frame) => {
      log.push(`${frame.width}x${frame.height}`)
      return -1
    },
  }
  const graph = createGraphHost(
    container,
    { definition, ariaLabel: 'graph', ...options },
    () => renderer,
  )
  return { graph, container }
}

describe('the first size', () => {
  it('is known and the graph framed once settled() resolves', async () => {
    const { graph } = mount()
    await graph.settled()
    expect(graph.store.state).toMatchObject({ width, height })
    const framed = graph.view.get()
    expect(framed.zoom).toBeLessThan(1)
    await expect(exportSvg(graph)).resolves.toBeDefined()
    dom.flushFrames()
    expect(graph.view.get()).toEqual(framed)
    graph.destroy()
  })

  it('is known and the graph framed once drawn() resolves', async () => {
    const { graph } = mount()
    const drawn = graph.drawn()
    dom.runFrames(16)
    await drawn
    expect(graph.store.state).toMatchObject({ width, height })
    expect(graph.view.get().zoom).toBeLessThan(1)
    await expect(exportSvg(graph)).resolves.toBeDefined()
    graph.destroy()
  })

  it('draws the first frame once, at the size of the element', () => {
    const { graph } = mount()
    log = []
    dom.runFrames(16)
    expect(log.filter((entry) => entry !== 'read')).toEqual([`${width}x${height}`])
    expect(dom.pendingFrames()).toBe(0)
    graph.destroy()
  })

  it('is the size of the layout when a transform scales the element', async () => {
    scale = 0.5
    const { graph } = mount()
    await graph.settled()
    expect(graph.store.state).toMatchObject({ width: 501, height })
    dom.flushFrames()
    expect(graph.store.state).toMatchObject({ width, height })
    graph.destroy()
  })

  it('is read for every new graph before the first of them draws', () => {
    const graphs = Array.from({ length: 5 }, () => mount().graph)
    log = []
    dom.runFrames(16)
    expect(log).toEqual([...Array(5).fill('read'), ...Array(5).fill(`${width}x${height}`)])
    for (const graph of graphs) graph.destroy()
  })

  it('is known on a graph mounted suspended, and on its first frame after resume', async () => {
    const { graph } = mount({ suspended: true })
    await graph.settled()
    expect(graph.store.state).toMatchObject({ width, height })
    graph.resume()
    const drawn = graph.drawn()
    dom.flushFrames()
    await drawn
    expect(graph.view.get().zoom).toBeLessThan(1)
    graph.destroy()
  })

  it('is read once a detached container joins the page', async () => {
    const { graph, container } = mount({}, false)
    await graph.settled()
    expect(graph.store.state).toMatchObject({ width: 0, height: 0 })
    document.body.append(container)
    await graph.settled()
    expect(graph.store.state).toMatchObject({ width, height })
    graph.destroy()
  })

  it('does not hold settled() nor drawn() in an empty container', async () => {
    laid = { width: 0, height: 0 }
    const { graph } = mount()
    await graph.settled()
    const drawn = graph.drawn()
    dom.runFrames(16)
    await drawn
    expect(log.filter((entry) => entry === 'read')).toHaveLength(1)
    graph.destroy()
  })
})
