import { afterEach, beforeEach, describe, expect, it } from 'vitest'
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

function mount(definition: ReturnType<typeof defineGraph>, view: View): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    { definition, ariaLabel: 'graph', initialView: view },
    fakeRenderer,
  )
  dom.flushFrames()
  return graph
}

const tilted: View = { x: 0, y: 0, zoom: 1, yaw: 0, pitch }

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  dom.restore()
})

describe('focus reveal under tilt', () => {
  it('reveals a focused node at its own height and preserves yaw and pitch', () => {
    const graph = mount(
      defineGraph({
        marks: [nodes<Item>([{ id: 'n', x: 0, y: -250 }], { x: 'x', y: 'y', layer: 'high' })],
        tilt: stackedLayers({ heights: { high: height }, maxPitch: pitch }),
      }),
      tilted,
    )
    graph.focus.set({ kind: 'node', key: 'n' })
    dom.flushFrames()
    const view = graph.view.get()
    expect(view.x).toBeCloseTo(0)
    expect(view.y).toBeCloseTo(-250 - height * Math.tan(pitch))
    expect(view.zoom).toBe(1)
    expect(view.yaw).toBe(0)
    expect(view.pitch).toBe(pitch)
    graph.destroy()
  })

  it('keeps the view still when the node shows inside the margin at its own height', () => {
    const graph = mount(
      defineGraph({
        marks: [nodes<Item>([{ id: 'n', x: 0, y: -250 }], { x: 'x', y: 'y' })],
        tilt: stackedLayers(),
      }),
      tilted,
    )
    graph.focus.set({ kind: 'node', key: 'n' })
    dom.flushFrames()
    expect(graph.view.get()).toEqual(tilted)
    graph.destroy()
  })

  it('keeps the exact flat reveal arithmetic when the view is flat', () => {
    const graph = mount(
      defineGraph({
        marks: [nodes<Item>([{ id: 'n', x: 0, y: -250 }], { x: 'x', y: 'y', layer: 'high' })],
        tilt: stackedLayers({ heights: { high: height }, maxPitch: pitch }),
      }),
      { x: 0, y: 0, zoom: 1 },
    )
    graph.focus.set({ kind: 'node', key: 'n' })
    dom.flushFrames()
    expect(graph.view.get()).toEqual({ x: 0, y: 0, zoom: 1 })
    graph.destroy()
  })

  it('reveals a focused edge at the mean height of its endpoints', () => {
    const graph = mount(
      defineGraph({
        marks: [
          edges<Link>([{ id: 'e', from: 'a', to: 'b' }], { source: 'from', target: 'to' }),
          nodes<Item>([{ id: 'a', x: 0, y: -300 }], { x: 'x', y: 'y' }),
          nodes<Item>([{ id: 'b', x: 0, y: -300 }], { x: 'x', y: 'y', layer: 'high' }),
        ],
        tilt: stackedLayers({ heights: { high: height }, maxPitch: pitch }),
      }),
      tilted,
    )
    graph.focus.set({ kind: 'edge', key: 'e' })
    dom.flushFrames()
    const view = graph.view.get()
    expect(view.x).toBeCloseTo(0)
    expect(view.y).toBeCloseTo(-300 - (height / 2) * Math.tan(pitch))
    expect(view.yaw).toBe(0)
    expect(view.pitch).toBe(pitch)
    graph.destroy()
  })
})
