import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { noColor } from '../core/columns'
import { defineGraph } from '../define-graph'
import { historyFrom } from '../history'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { GraphDefinition, Mark } from '../types'
import { internalsOf } from './internals'
import { createGraphHost, type GraphInstance } from './mount-graph'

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
  readonly w: number
  readonly parent?: string
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly kind: string
}

const items: Item[] = [
  { id: 'a', x: -100, y: 0, kind: 'k0', w: 1 },
  { id: 'b', x: 100, y: 0, kind: 'k1', w: 9 },
  { id: 'c', x: 0, y: 100, kind: 'k0', w: 4, parent: 'g' },
  { id: 'd', x: 40, y: 100, kind: 'k1', w: 6, parent: 'g' },
  { id: 'g', x: 0, y: 0, kind: 'k0', w: 1 },
]
const links: Link[] = [
  { id: 'ab', from: 'a', to: 'b', kind: 'k0' },
  { id: 'ab2', from: 'a', to: 'b', kind: 'k1' },
  { id: 'cd', from: 'c', to: 'd', kind: 'k1' },
]

let dom: FakeDom
const mounted: GraphInstance<string, Mark, string>[] = []

function mount<L extends string>(
  definition: GraphDefinition<string, Mark, L>,
  folded: readonly string[] = [],
): GraphInstance<string, Mark, L> {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    { definition, ariaLabel: 'graph', initialFolded: folded },
    () => fakeRenderer(),
  ) as unknown as GraphInstance<string, Mark, L>
  mounted.push(graph)
  dom.flushFrames()
  return graph
}

function definition(calls = { color: 0, label: 0 }, merge = false) {
  return defineGraph({
    marks: [
      nodes(items, {
        x: 'x',
        y: 'y',
        parent: 'parent',
        size: 'w',
        color: (item) => {
          calls.color++
          return item.kind
        },
        label: (item) => {
          calls.label++
          return item.id
        },
      }),
      edges(links, {
        source: 'from',
        target: 'to',
        color: 'kind',
        merge: merge ? { min: 2 } : undefined,
      }),
    ],
    states: { pinned: { fill: 'black' } },
    looks: ['first', 'second'],
  })
}

function node(graph: GraphInstance<string, Mark, string>, key: string) {
  const { scene, record } = internalsOf(graph, 'test')
  const index = record('nodes', key)?.index ?? -1
  const color = (id: number | undefined) =>
    id === undefined || id === noColor ? null : (scene.palette.colors[id] ?? null)
  return {
    alive: scene.nodes.alive[index] === 1,
    fill: color(scene.nodes.fill[index]),
    size: scene.nodes.size[index],
    label: scene.nodes.label[index],
    opacity: scene.nodes.opacity[index],
  }
}

function edge(graph: GraphInstance<string, Mark, string>, key: string) {
  const { scene, indexOf } = internalsOf(graph, 'test')
  const index = indexOf('edges', key)
  return {
    index,
    color: scene.palette.colors[scene.edges.color[index] ?? noColor] ?? null,
    width: scene.edges.width[index],
  }
}

describe('graph.looks', () => {
  beforeEach(() => {
    dom = installDom()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    for (const graph of mounted.splice(0)) graph.destroy()
    vi.restoreAllMocks()
    dom.restore()
  })

  it('writes the same columns as a graph without looks while none is set', () => {
    const plain = mount(
      defineGraph({ marks: [nodes(items, { x: 'x', y: 'y', parent: 'parent', size: 'w' })] }),
    )
    const named = mount(
      defineGraph({
        marks: [nodes(items, { x: 'x', y: 'y', parent: 'parent', size: 'w' })],
        looks: ['first'],
      }),
    )
    const a = internalsOf(plain, 'test').scene.nodes
    const b = internalsOf(named, 'test').scene.nodes
    expect([...b.size]).toEqual([...a.size])
    expect([...b.fill]).toEqual([...a.fill])
    expect(b.label).toEqual(a.label)
  })

  it('restyles without reading an item again and without moving a scale', () => {
    const calls = { color: 0, label: 0 }
    const graph = mount(definition(calls))
    const scales = internalsOf(graph, 'test').scene.scales()
    const extent = scales.size.extent ? { ...scales.size.extent } : null
    const categories = [...scales.nodeColor]
    const before = { ...calls }
    graph.looks.set('first', {
      nodes: { keys: ['a', 'b'], look: { fill: 'red', size: 50, label: 'over' } },
    })
    dom.flushFrames()
    expect(calls).toEqual(before)
    expect(node(graph, 'a')).toMatchObject({ fill: 'red', size: 50, label: 'over' })
    const after = internalsOf(graph, 'test').scene.scales()
    expect(after.size.extent ? { ...after.size.extent } : null).toEqual(extent)
    expect([...after.nodeColor]).toEqual(categories)
    graph.looks.clear('first')
    dom.flushFrames()
    expect(calls).toEqual(before)
    expect(node(graph, 'a').label).toBe('a')
  })

  it('lets the first declared look win, property by property', () => {
    const graph = mount(definition())
    graph.looks.set('second', { nodes: new Map([['a', { fill: 'blue', opacity: 0.5 }]]) })
    graph.looks.set('first', { nodes: new Map([['a', { fill: 'red' }]]) })
    expect(node(graph, 'a')).toMatchObject({ fill: 'red', opacity: 0.5 })
    graph.looks.clear('first')
    expect(node(graph, 'a')).toMatchObject({ fill: 'blue', opacity: 0.5 })
    graph.looks.clear()
    expect(node(graph, 'a').opacity).toBe(1)
  })

  it('keeps states above looks, since states draw on the GPU over the columns', () => {
    const graph = mount(definition())
    graph.looks.set('first', { nodes: new Map([['a', { fill: 'red' }]]) })
    graph.states.set('pinned', { nodes: ['a'] })
    dom.flushFrames()
    expect(node(graph, 'a').fill).toBe('red')
    const { scene } = internalsOf(graph, 'test')
    expect(scene.palette.colors).toContain('black')
  })

  it('gives an aggregated edge the look of its first member that has one', () => {
    const graph = mount(definition(undefined, true))
    graph.looks.set('first', { edges: new Map([['ab2', { stroke: 'red', width: 7 }]]) })
    expect(edge(graph, 'ab')).toMatchObject({ color: 'red', width: 7 })
    graph.looks.set('second', { edges: new Map([['ab', { stroke: 'blue' }]]) })
    expect(edge(graph, 'ab2')).toMatchObject({ color: 'red', width: 7 })
    graph.looks.set('first', { edges: new Map([['ab', { stroke: 'green' }]]) })
    expect(edge(graph, 'ab').color).toBe('green')
  })

  it('shows on a folded group the look of its own key only', () => {
    const graph = mount(definition(), ['g'])
    graph.looks.set('first', { nodes: new Map([['c', { fill: 'red' }]]) })
    expect(node(graph, 'g').fill).not.toBe('red')
    graph.looks.set('second', { nodes: new Map([['g', { fill: 'blue' }]]) })
    expect(node(graph, 'g').fill).toBe('blue')
    graph.groups.unfold(['g'])
    dom.flushFrames()
    expect(node(graph, 'c').fill).toBe('red')
  })

  it('keeps the size of an unfolded group and takes its fill', () => {
    const graph = mount(definition())
    const size = node(graph, 'g').size
    graph.looks.set('first', { nodes: { keys: ['g'], look: { fill: 'pink', size: 90 } } })
    expect(node(graph, 'g')).toMatchObject({ fill: 'pink', size })
  })

  it('reads a function look on the item of the instant', () => {
    type Row = { id: string; x: number; y: number; level: number }
    const rows: Row[] = [{ id: 'a', x: 0, y: 0, level: 1 }]
    const history = historyFrom([{ key: 'a', time: 10, values: { level: 5 } }])
    const graph = mount(
      defineGraph({
        marks: [nodes(rows, { x: 'x', y: 'y', history })],
        looks: ['level'],
      }),
    )
    graph.looks.set('level', {
      nodes: { keys: ['a'], look: (row) => ({ fill: (row as Row).level > 2 ? 'red' : 'blue' }) },
    })
    graph.time.set({ start: 0, end: 5 })
    dom.flushFrames()
    expect(node(graph, 'a').fill).toBe('blue')
    graph.time.set({ start: 0, end: 20 })
    dom.flushFrames()
    expect(node(graph, 'a').fill).toBe('red')
  })

  it('takes a look before its element arrives', () => {
    const graph = mount(definition())
    graph.looks.set('first', { nodes: new Map([['late', { fill: 'red' }]]) })
    graph.update({
      definition: defineGraph({
        marks: [nodes([...items, { id: 'late', x: 9, y: 9, kind: 'k0', w: 1 }], { x: 'x' })],
        looks: ['first', 'second'],
      }),
    })
    dom.flushFrames()
    expect(node(graph, 'late').fill).toBe('red')
  })

  it('refuses a look name the definition does not declare', () => {
    const graph = mount(definition())
    const loose = graph as unknown as GraphInstance
    expect(() => loose.looks.set('nope', {})).toThrow(TypeError)
    expect(() => loose.looks.get('nope')).toThrow(TypeError)
    graph.destroy()
    expect(() => loose.looks.set('nope', {})).not.toThrow()
    expect(graph.looks.get('first')).toEqual({ nodes: [], edges: [] })
  })

  it('lists the keys of a look, met or not', () => {
    const graph = mount(definition())
    graph.looks.set('first', {
      nodes: new Map([['a', { fill: 'red' }]]),
      edges: { keys: ['ab', 'zz'], look: { width: 3 } },
    })
    expect(graph.looks.get('first')).toEqual({ nodes: ['a'], edges: ['ab', 'zz'] })
    expect(graph.looks.has('first', { kind: 'edge', key: 'zz' })).toBe(true)
    expect(graph.looks.has('second', { kind: 'node', key: 'a' })).toBe(false)
  })
})
