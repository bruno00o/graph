import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createGraphAgent } from '../agent'
import type { AgentEdge } from '../agent/types'
import { defineGraph } from '../define-graph'
import { edgeLook } from '../export/look'
import { createLegend } from '../legend'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { NodeStateStyle, StateKindStyles } from '../types'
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
  readonly kind: string
}

const placed: Place[] = [
  { id: 'a', x: -100, y: 0 },
  { id: 'b', x: 100, y: 0 },
  { id: 'c', x: 300, y: 0 },
]

const links: Link[] = [
  { id: 'ab1', from: 'a', to: 'b', kind: 'x' },
  { id: 'ab2', from: 'a', to: 'b', kind: 'y' },
  { id: 'ab3', from: 'a', to: 'b', kind: 'y' },
  { id: 'bc1', from: 'b', to: 'c', kind: 'z' },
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
          edges<Link>(links, {
            name: 'links',
            source: 'from',
            target: 'to',
            color: 'kind',
            merge: true,
          }),
          nodes<Place>(placed, { x: 'x', y: 'y' }),
        ],
        states,
      }),
      ariaLabel: 'graph',
    },
    () => fakeRenderer(),
  )
  graph.view.set({ x: 0, y: 0, zoom: 1 })
  dom.flushFrames()
  return graph
}

function lookOf(graph: GraphInstance, key: string): { opacity: number; strokeWidth: number } {
  const shot = takeSnapshot(graph)
  const index = internalsOf(graph, 'test').indexOf('edges', key)
  const look = edgeLook(shot.scene.edges, shot.states, index, 1)
  return { opacity: look.opacity, strokeWidth: look.strokeWidth }
}

function maskOf(graph: GraphInstance, key: string): number {
  const shot = takeSnapshot(graph)
  return shot.states.edgeMask[internalsOf(graph, 'test').indexOf('edges', key)] ?? 0
}

const styled: Record<string, NodeStateStyle | StateKindStyles> = {
  down: {
    edges: { opacity: 0.9, strokeWidth: 5, partial: { opacity: 0.5, strokeWidth: 2 } },
  },
}

describe('partial looks of merged edges', () => {
  beforeEach(() => {
    dom = installDom()
  })

  afterEach(() => {
    dom.restore()
  })

  it('styles an aggregate partly in a state with the partial look over the state look', () => {
    const graph = mount(styled)
    graph.states.set('down', { edges: ['ab1'] })
    dom.flushFrames()
    expect(maskOf(graph, 'ab1')).toBe(0b11000)
    expect(lookOf(graph, 'ab1')).toEqual({ opacity: 0.5, strokeWidth: 2 })
    graph.states.set('down', { edges: ['ab1', 'ab2', 'ab3'] })
    dom.flushFrames()
    expect(maskOf(graph, 'ab1')).toBe(0b10000)
    expect(lookOf(graph, 'ab1').opacity).toBeCloseTo(0.9)
    expect(lookOf(graph, 'ab1').strokeWidth).toBe(5)
    graph.states.set('down', { edges: [] })
    dom.flushFrames()
    expect(maskOf(graph, 'ab1')).toBe(0)
    expect(lookOf(graph, 'ab1').opacity).toBe(1)
    graph.destroy()
  })

  it('leaves a plain edge never partial', () => {
    const graph = mount(styled)
    graph.states.set('down', { edges: ['bc1'] })
    dom.flushFrames()
    expect(maskOf(graph, 'bc1')).toBe(0b10000)
    expect(lookOf(graph, 'bc1').opacity).toBeCloseTo(0.9)
    expect(lookOf(graph, 'bc1').strokeWidth).toBe(5)
    graph.destroy()
  })

  it('keeps the states, the store and the agent free of the internal bit', () => {
    const graph = mount(styled)
    graph.states.set('down', { edges: ['ab1'] })
    dom.flushFrames()
    expect(graph.states.get('down')).toEqual({ nodes: [], edges: ['ab1'] })
    expect(graph.states.has('down', { kind: 'edge', key: 'ab1' })).toBe(true)
    expect(graph.store.get().states['down']).toEqual({ nodes: [], edges: ['ab1'] })
    expect(internalsOf(graph, 'test').stateBits()).toEqual([0, 1, 2, 4])
    const agent = createGraphAgent(graph)
    const edge = agent
      .snapshot()
      .elements.find(
        (element) => 'kind' in element && element.kind === 'edge' && element.key === 'ab1',
      ) as AgentEdge | undefined
    expect(edge?.states).toEqual(['down'])
    agent.destroy()
    graph.destroy()
  })

  it('hides an aggregate only when all its members hide', () => {
    const graph = mount({
      down: { edges: { hide: true, partial: { opacity: 0.5 } } },
    })
    graph.states.set('down', { edges: ['ab1'] })
    dom.flushFrames()
    expect(maskOf(graph, 'ab1')).toBe(0b1000)
    expect(graph.count().shown.edges).toBe(2)
    graph.states.set('down', { edges: ['ab1', 'ab2', 'ab3'] })
    dom.flushFrames()
    expect(graph.count().shown.edges).toBe(1)
    graph.states.set('down', { edges: [] })
    dom.flushFrames()
    expect(graph.count().shown.edges).toBe(2)
    graph.destroy()
  })

  it('does not dim an aggregate partly in a state through others', () => {
    const graph = mount({
      down: {
        edges: { opacity: 0.9, partial: { opacity: 0.5 }, others: { opacity: 0.3 } },
      },
    })
    graph.states.set('down', { edges: ['ab1'] })
    dom.flushFrames()
    expect(lookOf(graph, 'ab1').opacity).toBe(0.5)
    expect(lookOf(graph, 'bc1').opacity).toBeCloseTo(0.3)
    graph.states.set('down', { edges: ['ab1', 'ab2', 'ab3'] })
    dom.flushFrames()
    expect(lookOf(graph, 'ab1').opacity).toBeCloseTo(0.9)
    expect(lookOf(graph, 'bc1').opacity).toBeCloseTo(0.3)
    graph.destroy()
  })

  it('keeps the legend working with partial looks on its states', () => {
    const graph = mount({
      match: { edges: { opacity: 0.9, partial: { opacity: 0.5 } } },
      faded: { edges: { hide: true, partial: { opacity: 0.5 } } },
    })
    const legend = createLegend(graph, { highlight: 'match', hidden: 'faded' })
    legend.hover('c:string:x')
    dom.flushFrames()
    expect(graph.store.get().states['match']).toEqual({ nodes: [], edges: ['ab1', 'ab2', 'ab3'] })
    expect(lookOf(graph, 'ab1').opacity).toBeCloseTo(0.9)
    legend.hover(null)
    graph.states.set('faded', { edges: ['ab1'] })
    dom.flushFrames()
    expect(graph.count().shown.edges).toBe(2)
    legend.toggle('c:string:x')
    expect(graph.store.get().states['faded']).toEqual({ nodes: [], edges: ['ab1', 'ab2', 'ab3'] })
    expect(graph.count().shown.edges).toBe(1)
    legend.reset()
    expect(graph.count().shown.edges).toBe(2)
    legend.destroy()
    graph.destroy()
  })
})
