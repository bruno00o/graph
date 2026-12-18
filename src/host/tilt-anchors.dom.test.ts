import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MarkLayers } from '../core/mark-layers'
import { registerTiltEngine, type TiltLayoutBounds, tiltEngineOf } from '../core/tilt-engine'
import { toScreen, viewProjection } from '../core/view'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { stackedLayers } from '../tilt'
import type { View } from '../types'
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

const pitch = 0.5
const height = 120

let dom: FakeDom

function mount(
  items: Item[],
  links: Link[],
  view: View,
  tilt = stackedLayers({ heights: { high: height }, maxPitch: pitch }),
): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [
          edges<Link>(links, { source: 'from', target: 'to' }),
          nodes<Item>(
            items.filter((item) => item.id === 'lo'),
            { x: 'x', y: 'y' },
          ),
          nodes<Item>(
            items.filter((item) => item.id === 'hi'),
            { x: 'x', y: 'y', layer: 'high' },
          ),
        ],
        tilt,
      }),
      ariaLabel: 'graph',
      initialView: view,
    },
    fakeRenderer,
  )
  dom.flushFrames()
  return graph
}

function element(width: number, height: number): HTMLElement {
  const element = document.createElement('div')
  element.setAttribute('data-width', String(width))
  element.setAttribute('data-height', String(height))
  return element
}

const wrapper = (element: HTMLElement) => element.parentElement as HTMLElement

beforeEach(() => {
  dom = installDom()
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return Number(this.firstElementChild?.getAttribute('data-width') ?? 0)
  })
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return Number(this.firstElementChild?.getAttribute('data-height') ?? 0)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  dom.restore()
})

describe('anchors under tilt', () => {
  it('pins an element to a node at its own height', () => {
    const graph = mount(
      [
        { id: 'lo', x: 0, y: 0 },
        { id: 'hi', x: 0, y: 0 },
      ],
      [],
      { x: 0, y: 0, zoom: 1, yaw: 0, pitch },
    )
    const low = element(40, 20)
    const high = element(40, 20)
    graph.anchors.set(low, { node: 'lo' })
    graph.anchors.set(high, { node: 'hi' })
    dom.flushFrames()
    expect(wrapper(low).style.transform).toBe('translate(380px,290px)')
    expect(wrapper(high).style.transform).toBe(
      `translate(380px,${Math.round(300 - height * Math.sin(pitch) - 10)}px)`,
    )
    graph.destroy()
  })

  it('projects the node at its height under yaw and pitch', () => {
    const view: View = { x: 0, y: 0, zoom: 1, yaw: 0.3, pitch }
    const graph = mount(
      [
        { id: 'lo', x: 0, y: 0 },
        { id: 'hi', x: 100, y: 0 },
      ],
      [],
      view,
    )
    const tip = element(40, 20)
    graph.anchors.set(tip, { node: 'hi' })
    dom.flushFrames()
    const projection = viewProjection(view, { width: 800, height: 600 })
    const at = toScreen(projection, { x: 100, y: 0 }, { x: 0, y: 0 }, height)
    expect(wrapper(tip).style.transform).toBe(
      `translate(${Math.round(at.x - 20)}px,${Math.round(at.y - 10)}px)`,
    )
    graph.destroy()
  })

  it('keeps the exact flat anchor arithmetic when the view is flat', () => {
    const graph = mount(
      [
        { id: 'lo', x: 0, y: 0 },
        { id: 'hi', x: 0, y: 0 },
      ],
      [{ id: 'e', from: 'lo', to: 'hi' }],
      { x: 0, y: 0, zoom: 1 },
    )
    const low = element(40, 20)
    const high = element(40, 20)
    graph.anchors.set(low, { node: 'lo' })
    graph.anchors.set(high, { node: 'hi' })
    dom.flushFrames()
    expect(wrapper(low).style.transform).toBe('translate(380px,290px)')
    expect(wrapper(high).style.transform).toBe('translate(380px,290px)')
    graph.destroy()
  })

  it('keeps the flat edge anchor arithmetic when the view is flat', () => {
    const graph = mount(
      [
        { id: 'lo', x: 0, y: 0 },
        { id: 'hi', x: 100, y: 0 },
      ],
      [{ id: 'e', from: 'lo', to: 'hi' }],
      { x: 0, y: 0, zoom: 1 },
    )
    const tip = element(40, 20)
    graph.anchors.set(tip, { edge: 'e' })
    dom.flushFrames()
    expect(wrapper(tip).style.transform).toBe('translate(430px,290px)')
    graph.destroy()
  })

  it('reuses the host layout across anchors and invalidates it when positions move', () => {
    let calls = 0
    const factory = tiltEngineOf(stackedLayers({ heights: { high: height }, maxPitch: pitch }))
    if (!factory) throw new Error('no tilt engine')
    const tilt = registerTiltEngine({
      create(marks) {
        const engine = factory.create(marks)
        return Object.freeze({
          ...engine,
          layout(layers: MarkLayers, input: TiltLayoutBounds) {
            calls++
            return engine.layout(layers, input)
          },
        })
      },
    })
    const graph = mount(
      [
        { id: 'lo', x: 0, y: 0 },
        { id: 'hi', x: 100, y: 0 },
      ],
      [],
      { x: 0, y: 0, zoom: 1, yaw: 0, pitch },
      tilt,
    )
    const settled = calls
    expect(settled).toBeGreaterThan(0)
    graph.anchors.set(element(40, 20), { node: 'lo' })
    graph.anchors.set(element(40, 20), { node: 'hi' })
    dom.flushFrames()
    expect(calls).toBe(settled)
    graph.positions.set([['lo', { x: 20, y: 0 }]], { duration: 0 })
    dom.flushFrames()
    expect(calls).toBeGreaterThan(settled)
    graph.destroy()
  })
})
