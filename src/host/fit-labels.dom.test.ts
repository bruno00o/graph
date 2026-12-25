import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { grid } from '../layouts'
import { groups, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom, settleFrames } from '../testing/dom'
import type { GraphDefinitionOptions, ViewLimitOptions } from '../types'
import type { FitOptions, GraphInstance } from './graph-instance'
import { createGraphHost, type MountGraphOptions } from './mount-graph'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly team: string
}

const items: Item[] = [
  { id: 'left', x: -100, y: 0, team: 'one' },
  { id: 'right', x: 100, y: 0, team: 'one' },
  { id: 'a much longer name', x: 100, y: 10, team: 'one' },
]
const longest = 18 * 0.6 * 12
const reach = 5 + 3

function define(view: ViewLimitOptions, more: Partial<GraphDefinitionOptions> = {}) {
  return defineGraph({
    marks: [
      nodes<Item>(items, {
        x: 'x',
        y: 'y',
        units: 'screen',
        size: () => 10,
        label: { text: 'id', placement: 'right' },
      }),
    ],
    scales: { size: (value) => value },
    view: { padding: 0, ...view },
    ...more,
  } as GraphDefinitionOptions)
}

let dom: FakeDom

function mount(
  definition: ReturnType<typeof define>,
  options: Partial<MountGraphOptions> = {},
): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    { definition, ariaLabel: 'graph', ...options },
    fakeRenderer,
  )
  dom.flushFrames()
  return graph
}

function rightEnd(graph: GraphInstance): number {
  return graph.view.toScreen({ x: 100, y: 10 }).x + reach + longest
}

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  dom.restore()
})

describe('a fit that leaves room for labels', () => {
  it('is off by default, and set for every fit by the definition', () => {
    const plain = mount(define({}))
    expect(plain.view.get().zoom).toBeCloseTo(800 / 200)
    expect(rightEnd(plain)).toBeCloseTo(800 + reach + longest)

    const graph = mount(define({ fitLabels: true }))
    expect(rightEnd(graph)).toBeCloseTo(800)
    expect(graph.view.toScreen({ x: -100, y: 0 }).x).toBeCloseTo(5)
    const first = graph.view.get()
    graph.view.set({ x: 0, y: 0, zoom: 1 })
    graph.view.fit()
    dom.flushFrames()
    expect(graph.view.get()).toEqual(first)
  })

  it('is chosen for one fit', () => {
    const plain = mount(define({}))
    const graph = mount(define({ fitLabels: true }))
    const [off, on] = [plain.view.get(), graph.view.get()]
    const refit = (each: GraphInstance, options: FitOptions) => {
      each.view.fit(options)
      dom.flushFrames()
      return each.view.get()
    }
    expect(refit(plain, { labels: true })).toEqual(on)
    expect(refit(graph, { labels: false })).toEqual(off)
  })

  it('counts the labels of the nodes it frames alone', () => {
    const graph = mount(define({ maxZoom: 2 }))
    graph.view.fit({ nodes: ['left'], labels: true })
    dom.flushFrames()
    const at = graph.view.toScreen({ x: -100, y: 0 }).x
    const name = 4 * 0.6 * 12
    expect(at - 5).toBeCloseTo(800 - (at + reach + name))
  })

  it('repeats on resize', () => {
    const graph = mount(define({ fitLabels: true, fitOnResize: true }))
    dom.resize(500, 400)
    dom.flushFrames()
    expect(rightEnd(graph)).toBeCloseTo(500)
    expect(graph.view.toScreen({ x: -100, y: 0 }).x).toBeCloseTo(5)
  })

  it('frames the end of a layout with its labels, before the nodes arrive', async () => {
    const definition = defineGraph({
      marks: [
        nodes(
          items.map(({ id }) => ({ id })),
          { units: 'screen', size: () => 10, label: { text: 'id', placement: 'right' } },
        ),
      ],
      scales: { size: (value) => value },
      layout: grid({ columns: 3 }),
      transitions: { layout: 1_000 },
      view: { padding: 0, fitLabels: true },
    })
    const graph = mount(definition as unknown as ReturnType<typeof define>)
    const requested = graph.view.get()
    await settleFrames(graph, () => dom.flushFrames())
    const ends = items.map(({ id }) => {
      const { x, y } = graph.positions.get(id) ?? { x: 0, y: 0 }
      return graph.view.toScreen({ x, y }).x + reach + id.length * 0.6 * 12
    })
    expect(Math.max(...ends)).toBeCloseTo(800)
    expect(graph.view.get()).not.toEqual(requested)
  })

  it('counts the label of an unfolded group', () => {
    const teams = groups(items, {
      by: 'team',
      folded: false,
      container: { padding: 0, label: { text: () => 'n'.repeat(10), placement: 'top', size: 20 } },
    })
    const marks = [teams, ...define({}).marks]
    const off = mount(define({ maxZoom: 1 }, { marks }))
    const on = mount(define({ maxZoom: 1, fitLabels: true }, { marks }))
    expect(on.view.get().zoom).toBe(1)
    expect(on.view.get().y).toBeLessThan(off.view.get().y - 5)
  })

  it.each(['rectangle', 'circle'] as const)(
    'frames a %s group and its label where a layout takes them',
    async (shape) => {
      const members = Array.from({ length: 9 }, (_, id) => ({
        id: `${id}`,
        team: id < 5 ? 'one' : 'two',
      }))
      const definition = defineGraph({
        marks: [
          groups(members, {
            by: 'team',
            folded: false,
            container: {
              padding: 12,
              shape,
              label: { text: () => 'a rather long group name', placement: 'top', size: 24 },
            },
          }),
          nodes(members, { size: () => 10, label: { text: 'id', placement: 'right' } }),
        ],
        scales: { size: (value) => value },
        layout: grid({ columns: 2 }),
        transitions: { layout: 1_000 },
        view: { padding: 0, fitLabels: true },
      })
      const graph = mount(definition as unknown as ReturnType<typeof define>)
      await settleFrames(graph, () => dom.flushFrames())
      const arrived = graph.view.get()
      graph.view.fit()
      dom.flushFrames()
      const again = graph.view.get()
      expect(arrived.zoom / again.zoom).toBeCloseTo(1, 4)
      expect(arrived.x).toBeCloseTo(again.x, 2)
      expect(arrived.y).toBeCloseTo(again.y, 2)
      graph.view.fit({ labels: false })
      dom.flushFrames()
      expect(graph.view.get().zoom).toBeGreaterThan(again.zoom)
    },
  )
})
