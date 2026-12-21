import { describe, expect, expectTypeOf, it } from 'vitest'
import { defineGraph } from './define-graph'
import type { GraphCore, GraphInstance, GraphLooks } from './host/graph-instance'
import { edges, nodes } from './marks'
import type { EdgeLook, GraphDefinition, Mark, NodeLook } from './types'

type Item = { id: string; kind: string }
type Link = { id: string; from: string; to: string; weight: number }

const items: Item[] = [{ id: 'a', kind: 'k' }]
const links: Link[] = [{ id: 'l', from: 'a', to: 'a', weight: 1 }]

const definition = defineGraph({
  marks: [nodes(items, { label: 'id' }), edges(links, { source: 'from', target: 'to' })],
  looks: ['loading', 'live'],
})

type Marks = (typeof definition)['marks'][number]

function typed(graph: GraphInstance<never, Marks, 'loading' | 'live'>): void {
  graph.looks.set('live', {
    nodes: { keys: ['a'], look: (item) => (item.kind === 'k' ? { fill: 'red' } : null) },
    edges: new Map([['l', { width: 3, flow: true }]]),
  })
  graph.looks.set('loading', {
    edges: { keys: ['l'], look: (link) => ({ width: link.weight }) },
  })
  // @ts-expect-error
  graph.looks.set('other', {})
  // @ts-expect-error
  graph.looks.clear('other')
  graph.looks.set('live', {
    // @ts-expect-error
    nodes: { keys: ['a'], look: (item) => ({ fill: item.weight }) },
  })
  // @ts-expect-error
  graph.looks.set('live', { nodes: new Map([['a', { stroke: 3 }]]) })
  // @ts-expect-error
  graph.looks.set('live', { edges: { keys: 'l', look: { width: 2 } } })
}

describe('look types', () => {
  it('infers the look names of the definition', () => {
    expectTypeOf(definition).toExtend<GraphDefinition<never, Marks, 'loading' | 'live'>>()
    expectTypeOf(definition).toExtend<GraphDefinition>()
    expectTypeOf(defineGraph({ marks: [] })).toEqualTypeOf<GraphDefinition<never, never, never>>()
    expectTypeOf<GraphInstance<never, Marks, 'live'>>().toExtend<GraphInstance>()
    expectTypeOf<GraphCore<never, Mark, 'live'>>().toExtend<GraphCore>()
    expectTypeOf<Parameters<GraphLooks<'a' | 'b'>['set']>[0]>().toEqualTypeOf<'a' | 'b'>()
    expectTypeOf<NodeLook['shape']>().toEqualTypeOf<
      'circle' | 'square' | 'diamond' | 'triangle' | undefined
    >()
    expectTypeOf<EdgeLook['flow']>().toEqualTypeOf<boolean | number | undefined>()
    expect(typed).toBeTypeOf('function')
  })

  it('refuses look names that are not unique strings, and more than 32', () => {
    expect(() => defineGraph({ marks: [], looks: ['a', 'a'] })).toThrow(TypeError)
    expect(() => defineGraph({ marks: [], looks: [''] })).toThrow(TypeError)
    const many = Array.from({ length: 33 }, (_, at) => `l${at}`)
    expect(() => defineGraph({ marks: [], looks: many })).toThrow(RangeError)
    expect(() => defineGraph({ marks: [], looks: many.slice(1) })).not.toThrow()
  })
})
