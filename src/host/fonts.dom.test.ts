import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { grid } from '../layouts'
import { nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom, settleFrames } from '../testing/dom'
import type { ViewLimitOptions } from '../types'
import { createGraphHost, type GraphInstance, type MountGraphOptions } from './mount-graph'
import type { Renderer, RenderInput } from './renderer'

interface Item {
  readonly id: string
}

const items: Item[] = [{ id: 'alpha' }, { id: 'b' }]

interface Face {
  readonly family: string
  status: string
}

class FakeFonts extends EventTarget {
  status = 'loaded'
  ready: Promise<void> = Promise.resolve()
  readonly faces: Face[] = []
  #done: () => void = () => {};

  [Symbol.iterator](): Iterator<Face> {
    return this.faces[Symbol.iterator]()
  }

  begin(family: string): Face {
    const face = { family, status: 'loading' }
    this.faces.push(face)
    if (this.status !== 'loading') {
      this.status = 'loading'
      this.ready = new Promise((resolve) => {
        this.#done = resolve
      })
    }
    this.dispatchEvent(new Event('loading'))
    return face
  }

  async finish(face: Face): Promise<void> {
    face.status = 'loaded'
    this.status = 'loaded'
    this.#done()
    await this.ready
    await Promise.resolve()
  }
}

let dom: FakeDom
let fonts: FakeFonts
let advance = 12
let measured = 0

class FakeCanvas {
  getContext() {
    return {
      font: '',
      measureText: () => {
        measured++
        return { width: advance }
      },
    }
  }
}

function mount(font?: string) {
  const container = document.createElement('div')
  document.body.append(container)
  const inputs: RenderInput[] = []
  const reloads: (ReadonlySet<string> | null)[] = []
  const renderer: Renderer = {
    ...fakeRenderer(),
    sync: (input) => {
      inputs.push(input)
    },
    reloadFonts: (families) => {
      reloads.push(families)
      return families?.has('late sans') ?? true
    },
  }
  const graph = createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [
          nodes<Item>(items, {
            shape: 'box',
            size: 20,
            label: font ? { text: 'id', font } : 'id',
            x: () => 0,
            y: () => 0,
          }),
        ],
      }),
      ariaLabel: 'graph',
    },
    () => renderer,
  )
  dom.flushFrames()
  const width = (index: number) => inputs.at(-1)?.scene.nodes.width[index] ?? Number.NaN
  return { graph, width, reloads, inputs }
}

beforeEach(() => {
  dom = installDom()
  fonts = new FakeFonts()
  Object.defineProperty(document, 'fonts', { value: fonts, configurable: true })
  vi.stubGlobal('OffscreenCanvas', FakeCanvas)
  advance = 12
  measured = 0
})

afterEach(() => {
  Reflect.deleteProperty(document, 'fonts')
  dom.restore()
})

describe('web fonts that load late', () => {
  it('measures the boxes again and tells the renderer when a used family loads', async () => {
    const { graph, width, reloads } = mount('Late Sans, sans-serif')
    const before = width(0)
    expect(before).toBeGreaterThan(20)
    const face = fonts.begin('"Late Sans"')
    advance = 24
    await fonts.finish(face)
    dom.flushFrames()
    expect(reloads).toHaveLength(1)
    expect(width(0)).toBeGreaterThan(before)
    graph.destroy()
  })

  it('does nothing when the family that loads is not in use', async () => {
    const { graph, width, reloads } = mount('Late Sans, sans-serif')
    const before = width(0)
    const frames = dom.pendingFrames()
    const counted = measured
    const face = fonts.begin('Other')
    advance = 24
    await fonts.finish(face)
    expect(reloads).toHaveLength(1)
    expect(width(0)).toBe(before)
    expect(measured).toBe(counted)
    expect(dom.pendingFrames()).toBe(frames)
    graph.destroy()
  })

  it('does not look at the fonts while none loads', () => {
    const { graph, reloads } = mount('Late Sans, sans-serif')
    dom.flushFrames()
    expect(reloads).toHaveLength(0)
    expect(measured).toBeGreaterThan(0)
    const counted = measured
    dom.flushFrames()
    expect(measured).toBe(counted)
    graph.destroy()
  })

  it('catches a font already loading when the graph mounts', async () => {
    const face = fonts.begin('Late Sans')
    const { graph, width } = mount('Late Sans, sans-serif')
    const before = width(0)
    advance = 24
    await fonts.finish(face)
    dom.flushFrames()
    expect(width(0)).toBeGreaterThan(before)
    graph.destroy()
  })

  it('stops listening once destroyed', async () => {
    const remove = vi.spyOn(fonts, 'removeEventListener')
    const add = vi.spyOn(fonts, 'addEventListener')
    const { graph, reloads } = mount('Late Sans')
    expect(add).toHaveBeenCalledWith('loading', expect.any(Function))
    const face = fonts.begin('Late Sans')
    graph.destroy()
    expect(remove).toHaveBeenCalledWith('loading', add.mock.calls[0]?.[1])
    await fonts.finish(face)
    expect(reloads).toHaveLength(0)
  })

  it('mounts without the font loading API', () => {
    Reflect.deleteProperty(document, 'fonts')
    const { graph } = mount()
    expect(() => graph.destroy()).not.toThrow()
  })
})

describe('the automatic fit with fitLabels when a web font loads late', () => {
  const spread = [
    { id: 'alpha', x: 0, y: 0 },
    { id: 'omega', x: 500, y: 0 },
  ]

  function framed(
    view: ViewLimitOptions,
    options: Partial<MountGraphOptions> = {},
    laid = false,
  ): GraphInstance {
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      {
        definition: defineGraph({
          marks: [
            nodes(spread, {
              units: 'screen',
              label: { text: 'id', font: 'Late Sans, sans-serif', placement: 'right' },
              ...(laid ? {} : { x: 'x' as const, y: 'y' as const }),
            }),
          ],
          layout: laid ? grid({ columns: 2, spacing: 400 }) : null,
          transitions: { layout: 5000 },
          view,
        }),
        ariaLabel: 'graph',
        ...options,
      },
      () => fakeRenderer(),
    )
    dom.flushFrames()
    return graph
  }

  async function load(): Promise<void> {
    const face = fonts.begin('Late Sans')
    advance += 12
    await fonts.finish(face)
  }

  function fitted(graph: GraphInstance) {
    graph.view.fit()
    dom.flushFrames()
    return graph.view.get()
  }

  it('is done again with the real widths, for each font that loads', async () => {
    const graph = framed({ fitLabels: true })
    for (let round = 0; round < 2; round++) {
      const before = graph.view.get()
      await load()
      dom.flushFrames()
      expect(graph.view.get().zoom).toBeLessThan(before.zoom)
    }
    const after = graph.view.get()
    expect(fitted(graph)).toEqual(after)
    graph.destroy()
  })

  it('is left alone once the view moved, even just after the font loads', async () => {
    const moves: ((graph: GraphInstance) => void)[] = [
      (graph) => graph.view.set({ x: 10, y: 5, zoom: 0.9 }),
      (graph) => graph.view.fit(),
      (graph) =>
        graph.element.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true })),
    ]
    for (const move of moves) {
      const graph = framed({ fitLabels: true })
      move(graph)
      dom.flushFrames()
      const moved = graph.view.get()
      await load()
      dom.flushFrames()
      expect(graph.view.get()).toEqual(moved)
      graph.destroy()
    }
    const graph = framed({ fitLabels: true })
    await load()
    graph.view.set({ x: 10, y: 5, zoom: 0.9 })
    dom.flushFrames()
    expect(graph.view.get()).toEqual({ x: 10, y: 5, zoom: 0.9 })
    graph.destroy()
  })

  it('stays as it was without fitLabels, without an automatic fit or with a given view', async () => {
    const graphs = [
      framed({}),
      framed({ fitLabels: true, autoFit: 'never' }),
      framed({ fitLabels: true }, { initialView: { x: 0, y: 0, zoom: 1 } }),
    ]
    const before = graphs.map((graph) => graph.view.get())
    await load()
    dom.flushFrames()
    expect(graphs.map((graph) => graph.view.get())).toEqual(before)
    for (const graph of graphs) graph.destroy()
  })

  it('is done again after a layout, and while its nodes glide', async () => {
    const graph = framed({ fitLabels: true }, {}, true)
    await settleFrames(graph, dom.flushFrames)
    const before = graph.view.get()
    await load()
    dom.flushFrames()
    expect(graph.view.get().zoom).toBeLessThan(before.zoom)

    const gliding = framed({ fitLabels: true }, {}, true)
    const glides = () => {
      const { running, progress } = gliding.store.state.layout
      return running && progress === 1
    }
    for (let round = 0; round < 50 && !glides(); round++) {
      await new Promise((resolve) => setTimeout(resolve, 1))
      dom.runFrames(performance.now())
    }
    expect(glides()).toBe(true)
    await load()
    dom.runFrames(performance.now())
    const early = gliding.view.get()
    await settleFrames(gliding, dom.flushFrames)
    const after = gliding.view.get()
    const again = fitted(gliding)
    expect(after.zoom).toBeCloseTo(again.zoom, 9)
    expect(after.x).toBeCloseTo(again.x, 9)
    expect(early.zoom).not.toBeCloseTo(after.zoom, 3)
    graph.destroy()
    gliding.destroy()
  })
})
