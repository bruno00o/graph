import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { exportDrawio, exportSvg } from '../export'
import { edgeLine, shapeLook } from '../export/look'
import { edges, nodes } from '../marks'
import { shapes } from '../shapes'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { EdgeDash, EdgeEnd, NodeStateStyle, StateKindStyles } from '../types'
import { takeSnapshot } from './export-source'
import { internalsOf } from './internals'
import { createGraphHost, type GraphInstance } from './mount-graph'

interface Place {
  readonly id: string
  readonly x: number
  readonly y: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly dash: EdgeDash
  readonly flow?: number
}

const placed: Place[] = [
  { id: 'a', x: 0, y: 0 },
  { id: 'b', x: 300, y: 0 },
  { id: 'c', x: 300, y: 200 },
  { id: 'd', x: 0, y: 200 },
]

const plain: Link[] = [
  { id: 'ab', from: 'a', to: 'b', dash: 'solid' },
  { id: 'bc', from: 'b', to: 'c', dash: 'dashed' },
  { id: 'cd', from: 'c', to: 'd', dash: 'solid', flow: 20 },
]

const split: Link[] = [{ id: 'da', from: 'd', to: 'a', dash: 'solid' }]

const pairs: Link[] = [
  { id: 'ac', from: 'a', to: 'c', dash: 'solid' },
  { id: 'ca', from: 'c', to: 'a', dash: 'solid' },
]

const zones = [
  { id: 'z1', geometry: { x: 20, y: 20, width: 60, height: 40 } },
  { id: 'z2', geometry: { x: 120, y: 20, width: 60, height: 40 } },
]

let dom: FakeDom

function mount(states: Record<string, NodeStateStyle | StateKindStyles>): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [
          shapes(zones, { stroke: 'black', strokeWidth: 2 }),
          edges(plain, {
            source: 'from',
            target: 'to',
            dash: (link) => link.dash,
            flow: (link) => link.flow ?? 0,
          }),
          edges(split, {
            source: 'from',
            target: 'to',
            ends: { source: { dash: 'dashed' }, target: { dash: 'dotted' } },
          }),
          edges(pairs, {
            source: 'from',
            target: 'to',
            merge: { directed: false, halves: true },
          }),
          nodes(placed, { x: 'x', y: 'y' }),
        ],
        states,
      }),
      ariaLabel: 'graph',
    },
    () => fakeRenderer(),
  )
  graph.view.set({ x: 150, y: 100, zoom: 1 })
  dom.flushFrames()
  return graph
}

function dashOf(graph: GraphInstance, key: string, end?: EdgeEnd): readonly [number, number] {
  const { scene, states } = takeSnapshot(graph)
  const index = internalsOf(graph, 'test').indexOf('edges', key)
  const mask = end === undefined ? states.edgeMask[index] : states.halfMask(index, end)
  const line = edgeLine(scene.edges, states, index, 1, mask)
  return [line.dash, line.farDash]
}

function shapeDash(graph: GraphInstance, key: string): number {
  const { scene, states } = takeSnapshot(graph)
  const index = scene.shapes.keys.indexOf(key)
  return shapeLook(scene.shapes, states, index, 1).dash
}

const dashed = 1
const dotted = 2

describe('dash of a state', () => {
  beforeEach(() => {
    dom = installDom()
  })

  afterEach(() => {
    dom.restore()
  })

  it('replaces the dash of member edges, both ends included', () => {
    const graph = mount({ planned: { dash: 'dotted' }, firm: { dash: 'solid' } })
    expect(dashOf(graph, 'ab')).toEqual([0, 0])
    expect(dashOf(graph, 'da')).toEqual([dashed, dotted])
    graph.states.set('planned', { edges: ['ab', 'da'] })
    graph.states.set('firm', { edges: ['bc'] })
    dom.flushFrames()
    expect(dashOf(graph, 'ab')).toEqual([dotted, dotted])
    expect(dashOf(graph, 'da')).toEqual([dotted, dotted])
    expect(dashOf(graph, 'bc')).toEqual([0, 0])
    graph.states.set('planned', { edges: [] })
    dom.flushFrames()
    expect(dashOf(graph, 'da')).toEqual([dashed, dotted])
    graph.destroy()
  })

  it('takes the first state that sets a dash, then others of the states', () => {
    const graph = mount({
      wide: { strokeWidth: 4 },
      first: { dash: 'dashed' },
      second: { dash: 'dotted', others: { dash: 'dashed' } },
    })
    graph.states.set('wide', { edges: ['ab'] })
    graph.states.set('second', { edges: ['ab'] })
    dom.flushFrames()
    expect(dashOf(graph, 'ab')).toEqual([dotted, dotted])
    expect(dashOf(graph, 'cd')).toEqual([dashed, dashed])
    graph.states.set('first', { edges: ['ab'] })
    dom.flushFrames()
    expect(dashOf(graph, 'ab')).toEqual([dashed, dashed])
    graph.states.clear('second')
    dom.flushFrames()
    expect(dashOf(graph, 'cd')).toEqual([0, 0])
    graph.destroy()
  })

  it('applies by kind, to shapes and to the edges left out of a state of nodes', () => {
    const graph = mount({
      area: { shapes: { dash: 'dashed', others: { dash: 'dotted' } } },
      near: { nodes: { opacity: 1 }, edges: { others: { dash: 'dashed' } } },
    })
    graph.states.set('area', { shapes: ['z1'] })
    dom.flushFrames()
    expect(shapeDash(graph, 'z1')).toBe(dashed)
    expect(shapeDash(graph, 'z2')).toBe(dotted)
    expect(dashOf(graph, 'ab')).toEqual([0, 0])
    graph.states.set('near', { nodes: ['a'] })
    dom.flushFrames()
    expect(dashOf(graph, 'ab')).toEqual([dashed, dashed])
    graph.destroy()
  })

  it('dashes one half of a merged edge, or the whole through its partial look', () => {
    const graph = mount({ planned: { edges: { dash: 'dotted', partial: { dash: 'dashed' } } } })
    graph.states.set('planned', { edges: ['ac', 'ca'] })
    dom.flushFrames()
    expect(dashOf(graph, 'ac')).toEqual([dotted, dotted])
    graph.states.set('planned', { edges: ['ca'] })
    dom.flushFrames()
    expect(dashOf(graph, 'ac')[0]).toBe(dashed)
    const halves = [dashOf(graph, 'ac', 'source')[0], dashOf(graph, 'ac', 'target')[0]].sort()
    expect(halves).toEqual([0, dotted])
    graph.destroy()
  })

  it('writes the dash of states in SVG files, and keeps a flowing edge dashed', async () => {
    const graph = mount({
      planned: { dash: 'dotted' },
      firm: { dash: 'solid' },
      still: { flow: false, dash: 'solid' },
    })
    const count = async (pattern: RegExp) => (await exportSvg(graph)).match(pattern)?.length ?? 0
    const dots = /stroke-dasharray="0 /g
    const dashes = /stroke-dasharray="[1-9]/g
    expect(await count(dots)).toBe(1)
    expect(await count(dashes)).toBe(3)
    graph.states.set('planned', { edges: ['ab'], shapes: ['z1'] })
    graph.states.set('firm', { edges: ['bc', 'cd'] })
    expect(await count(dots)).toBe(3)
    expect(await count(dashes)).toBe(2)
    graph.states.clear('firm')
    graph.states.set('still', { edges: ['cd'] })
    expect(await count(dashes)).toBe(2)
    graph.destroy()
  })

  it('reaches draw.io files with the states they keep', async () => {
    const graph = mount({ planned: { dash: 'dotted' }, selected: { dash: 'dotted' } })
    const dots = (file: string) => file.match(/dashPattern=1 2/g)?.length ?? 0
    const before = dots(await exportDrawio(graph))
    graph.states.set('planned', { edges: ['ab'] })
    graph.selection.set({ nodes: [], edges: ['bc'] })
    expect(dots(await exportDrawio(graph))).toBe(before + 1)
    expect(dots(await exportDrawio(graph, { states: 'all' }))).toBe(before + 2)
    expect(dots(await exportDrawio(graph, { states: 'none' }))).toBe(before)
    graph.destroy()
  })
})
