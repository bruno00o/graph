import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { exportSvg } from '../export'
import { hull } from '../hulls'
import { groups, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { SizeScale } from '../types'
import { internalsOf } from './internals'
import { createGraphHost, type GraphInstance } from './mount-graph'
import type { Renderer, RenderInput } from './renderer'

vi.mock('@mapbox/tiny-sdf', () => ({
  default: class {
    draw() {
      return {
        data: new Uint8ClampedArray(30 * 34),
        width: 30,
        height: 34,
        glyphWidth: 24,
        glyphHeight: 28,
        glyphTop: 20,
        glyphLeft: 0,
        glyphAdvance: 12,
      }
    }
  },
}))

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly kind: string
}

const items: Item[] = [
  { id: 'a', x: 0, y: 0, kind: 'k' },
  { id: 'b', x: 400, y: 0, kind: 'k' },
]

const doubling: SizeScale = { zoom: 1, growth: 2, min: 0.25, max: 4 }

let dom: FakeDom
const mounted: GraphInstance[] = []

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  for (const graph of mounted.splice(0)) graph.destroy()
  dom.restore()
})

function mount(
  sizeScale: SizeScale | undefined,
  zoom: number,
  renderer: () => Renderer = fakeRenderer,
): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [nodes<Item>(items, { x: 'x', y: 'y', size: 20, units: 'screen', sizeScale })],
        hulls: [hull({ nodes: ['a', 'b'], padding: 0 })],
        layout: null,
      }),
      ariaLabel: 'graph',
      initialView: { x: 0, y: 0, zoom },
    },
    renderer,
  )
  mounted.push(graph)
  dom.flushFrames()
  return graph
}

function screenOf(graph: GraphInstance, dx: number): { x: number; y: number } {
  const point = graph.view.toScreen({ x: 0, y: 0 })
  return { x: point.x + dx, y: point.y }
}

describe('sizeScale', () => {
  it('picks a node on its drawn size at each zoom', () => {
    const fixed = mount(undefined, 2)
    const scaled = mount(doubling, 2)
    expect(fixed.pick(screenOf(fixed, 15))).toBeNull()
    expect(scaled.pick(screenOf(scaled, 15))?.key).toBe('a')
    expect(scaled.pick(screenOf(scaled, 25))).toBeNull()
    scaled.view.set({ x: 0, y: 0, zoom: 0.5 }, { duration: 0 })
    dom.flushFrames()
    expect(scaled.pick(screenOf(scaled, 4))?.key).toBe('a')
    expect(scaled.pick(screenOf(scaled, 7))).toBeNull()
    expect(fixed.pick(screenOf(fixed, 7))?.key).toBe('a')
  })

  it('rewrites no node when the zoom changes', () => {
    const synced: { nodes: number; full: boolean }[] = []
    const recording = (): Renderer => ({
      ...fakeRenderer(),
      sync(input: RenderInput) {
        synced.push({ nodes: input.dirty.nodes.size, full: input.full })
      },
    })
    const graph = mount(doubling, 1, recording)
    expect(synced.some((sync) => sync.nodes > 0)).toBe(true)
    synced.length = 0
    for (const zoom of [1.5, 2, 3, 0.25]) {
      graph.view.set({ x: 0, y: 0, zoom }, { duration: 0 })
      dom.flushFrames()
    }
    expect(synced.length).toBeGreaterThan(0)
    expect(synced.every((sync) => sync.nodes === 0 && !sync.full)).toBe(true)
    const scene = internalsOf(graph, 'test').scene
    expect(scene.nodes.sizeScales.version).toBe(1)
  })

  it('follows a scale changed by update', () => {
    const graph = mount(undefined, 2)
    expect(graph.pick(screenOf(graph, 15))).toBeNull()
    graph.update({
      definition: defineGraph({
        marks: [
          nodes<Item>(items, { x: 'x', y: 'y', size: 20, units: 'screen', sizeScale: doubling }),
        ],
        layout: null,
      }),
    })
    dom.flushFrames()
    expect(graph.pick(screenOf(graph, 15))?.key).toBe('a')
  })

  it('gives a group of groups() the scale of the nodes whose units it takes', () => {
    const mountGroups = (own: SizeScale | undefined) => {
      const container = document.createElement('div')
      document.body.append(container)
      const graph = createGraphHost(
        container,
        {
          definition: defineGraph({
            marks: [
              nodes<Item>(items, {
                x: 'x',
                y: 'y',
                size: 20,
                units: 'screen',
                sizeScale: doubling,
              }),
              groups<Item>(items, { by: 'kind', size: 20, sizeScale: own }),
            ],
            layout: null,
          }),
          ariaLabel: 'graph',
          initialView: { x: 200, y: 0, zoom: 4 },
        },
        fakeRenderer,
      )
      mounted.push(graph)
      dom.flushFrames()
      return graph
    }
    const inherited = mountGroups(undefined)
    const at = inherited.view.toScreen(inherited.positions.get('kk') ?? { x: 200, y: 0 })
    const key = inherited.pick(at)?.key
    expect(key).toBeDefined()
    const center = inherited.view.toScreen(inherited.positions.get(key as string) ?? { x: 0, y: 0 })
    expect(inherited.pick({ x: center.x + 35, y: center.y })?.key).toBe(key)
    const own = mountGroups({ growth: 1 })
    const ownCenter = own.view.toScreen(own.positions.get(key as string) ?? { x: 0, y: 0 })
    expect(own.pick({ x: ownCenter.x + 35, y: ownCenter.y })).toBeNull()
  })

  it('places a node anchor on the drawn size', () => {
    const graph = mount(doubling, 2)
    const element = document.createElement('div')
    graph.anchors.set(element, { node: 'a', side: 'right', align: 'center' })
    dom.flushFrames()
    const wrapper = element.parentElement as HTMLElement
    const shift = /translate\((-?[\d.]+)px/.exec(wrapper.style.transform)?.[1]
    const center = graph.view.toScreen({ x: 0, y: 0 })
    expect(Number(shift) - center.x).toBeGreaterThanOrEqual(20)
  })

  it('exports nodes and hulls at the drawn size of the export zoom', async () => {
    const graph = mount(doubling, 1)
    const at = async (zoom: number) => {
      const svg = await exportSvg(graph, { region: 'graph', zoom, padding: 0, labels: 'none' })
      const radius = Number(/<circle cx="[^"]*" cy="[^"]*" r="([\d.]+)"/.exec(svg)?.[1])
      const path = /<path d="(M[^"]*Z)"/.exec(svg)?.[1] ?? ''
      const xs = [...path.matchAll(/[ML](-?[\d.]+) /g)].map((match) => Number(match[1]))
      return { radius, hull: Math.max(...xs) - Math.min(...xs) }
    }
    const near = await at(1)
    const far = await at(4)
    expect(near.radius).toBeCloseTo(10, 3)
    expect(far.radius).toBeCloseTo(40, 3)
    expect(far.hull - 400 * 4).toBeCloseTo((near.hull - 400) * 4, 0)
  })
})
