import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { exportSvg } from '../export'
import { createLegend, mountLegend } from '../legend'
import { nodes } from '../marks'
import { mockCanvasColors } from '../testing/canvas-colors'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { Layout, LayoutGraph, NodeShape } from '../types'
import type { GraphInstance } from './graph-instance'
import { createGraphHost } from './mount-graph'
import type { RenderInput } from './renderer'

interface Item {
  readonly id: string
  readonly x?: number
  readonly y?: number
  readonly shape?: NodeShape
  readonly parent?: string
}

let dom: FakeDom
let graph: GraphInstance | null = null
let inputs: RenderInput[] = []

function mount(items: readonly Item[], layout: Layout | null = null): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const created = createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [
          nodes(items, {
            x: 'x',
            y: 'y',
            size: 40,
            shape: (item) => item.shape ?? 'triangle',
            stroke: '#111111',
            parent: 'parent',
            container: { padding: 0 },
          }),
        ],
        layout,
        view: { autoFit: 'never' },
        looks: ['peak'],
      }),
      ariaLabel: 'graph',
      initialView: { x: 0, y: 0, zoom: 1 },
    },
    () => ({ ...fakeRenderer(), sync: (input: RenderInput) => inputs.push(input) }),
  )
  dom.flushFrames()
  graph = created as unknown as GraphInstance
  return graph
}

beforeEach(() => {
  dom = installDom()
  mockCanvasColors()
  inputs = []
})

afterEach(() => {
  graph?.destroy()
  graph = null
  vi.restoreAllMocks()
  dom.restore()
})

describe('triangle nodes', () => {
  it('picks the tip and leaves the empty corners of its box', () => {
    const created = mount([{ id: 'a', x: 0, y: 0 }])
    const at = (x: number, y: number) => {
      const target = created.pick(created.view.toScreen({ x, y }))
      return target?.kind === 'node' ? target.key : null
    }
    expect(at(0, -28)).toBe('a')
    expect(at(24, 14)).toBe('a')
    expect(at(0, 18)).toBeNull()
    expect(at(18, -10)).toBeNull()
  })

  it('wraps its container around the tip and the base', () => {
    mount([
      { id: 'g', shape: 'circle' },
      { id: 'a', x: 0, y: 0, parent: 'g' },
    ])
    const input = inputs.at(-1)
    const boxes = [...(input?.containers?.boxes ?? [])]
    const g = input?.scene.nodes.keys.indexOf('g') ?? -1
    expect(boxes[g * 4]).toBeCloseTo(15 * Math.sqrt(3), 4)
    expect(boxes[g * 4 + 1]).toBeCloseTo(22.5, 4)
  })

  it('hands layouts the circle around it', () => {
    let received: LayoutGraph | null = null
    const layout: Layout = {
      name: 'probe',
      options: {},
      start(given, listener) {
        received = given
        listener.end(given.xy)
        return { stop() {}, pin() {}, release() {} }
      },
    }
    mount([{ id: 'a' }, { id: 'b', shape: 'circle' }, { id: 'c', shape: 'box' }], layout)
    const given = received as LayoutGraph | null
    expect([...(given?.radius ?? [])].slice(0, 2)).toEqual([30, 20])
    expect(given?.extents?.[1]).toBe(30)
    expect(given?.extents?.[0]).toBeCloseTo(15 * Math.sqrt(3), 4)
  })

  it('gives a node the shape through a look', async () => {
    const created = mount([{ id: 'a', x: 0, y: 0, shape: 'circle' }])
    created.looks.set('peak', { nodes: new Map([['a', { shape: 'triangle' }]]) })
    dom.flushFrames()
    const svg = await exportSvg(created, { labels: 'none' })
    expect(svg).toMatch(/<path d="M[\d.]+ [\d.]+L[\d.]+ [\d.]+L[\d.]+ [\d.]+Z"/)
    expect(svg).not.toContain('<circle')
  })

  it('names the shape in the legend and clips its swatch', () => {
    const legend = createLegend(mount([{ id: 'a', x: 0, y: 0 }]))
    expect(legend.store.state.looks[0]).toMatchObject({ shape: 'triangle' })
    const view = mountLegend(legend, { sections: ['looks', 'entries'] })
    legend.update({
      entries: [
        { entries: [{ id: 'e', label: 'e', swatch: { kind: 'nodes', shape: 'triangle' } }] },
      ],
    })
    expect(view.element.innerHTML).toContain('clip-path')
    view.destroy()
  })
})
