import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { createGraphHost, type GraphInstance, type MountGraphOptions } from '../host/mount-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { GraphDefinition } from '../types'
import { communities, components, cores, nodeRank } from './index'

interface Item {
  readonly id: string
  readonly parent?: string
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

const items: Item[] = [
  { id: 'g' },
  { id: 'a', parent: 'g' },
  { id: 'b', parent: 'g' },
  { id: 'c' },
  { id: 'e1' },
  { id: 'e2' },
]

const links: Link[] = [
  { id: 'ac', from: 'a', to: 'c' },
  { id: 'bc', from: 'b', to: 'c' },
  { id: 'ce1', from: 'c', to: 'e1' },
  { id: 'ce2', from: 'c', to: 'e2' },
]

function definition(drawn: readonly Link[] = links): GraphDefinition {
  return defineGraph({
    marks: [
      edges<Link>(drawn, { source: 'from', target: 'to' }),
      nodes<Item>(items, { parent: 'parent' }),
    ],
    transitions: { layout: 0 },
  })
}

let dom: FakeDom

function mount(options: Partial<MountGraphOptions> = {}): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    { definition: definition(), ariaLabel: 'graphe', ...options },
    () => fakeRenderer(),
  )
  dom.flushFrames()
  return graph
}

describe('the measures of a mounted graph', () => {
  beforeEach(() => {
    dom = installDom()
  })
  afterEach(() => {
    dom.restore()
  })

  it('measures the data, or the graph as drawn with visible', () => {
    const graph = mount({ initialFolded: ['g'] })
    const onData = components(graph)
    expect(onData.groups).toEqual([['a', 'b', 'c', 'e1', 'e2'], ['g']])
    const drawn = components(graph, { visible: true })
    expect(drawn.groups).toEqual([['g', 'c', 'e1', 'e2']])
    expect(drawn.of('a')).toBe(-1)
    expect(drawn.of('g')).toBe(0)
    const k = cores(graph, { visible: true })
    expect([k.of('g'), k.of('c'), k.of('e1'), k.max]).toEqual([2, 2, 1, 2])
    expect(k.keys(2)).toEqual(['g', 'c'])
    const rank = nodeRank(graph, { visible: true })
    expect(rank.of('a')).toBe(0)
    expect(rank.of('g')).toBeGreaterThan(0)
    expect(rank.top(4).length).toBe(4)
    const dense = communities(graph, { visible: true })
    expect(dense.groups).toEqual([['g', 'c', 'e1', 'e2']])
    expect([dense.of('g'), dense.of('a')]).toEqual([0, -1])
    expect(communities(graph, { visible: true, previous: dense }).groups).toEqual(dense.groups)
    expect(communities(graph).groups.flat().length).toBe(items.length)
    graph.groups.unfold(['g'])
    dom.flushFrames()
    expect(components(graph, { visible: true }).groups).toEqual([
      ['a', 'b', 'c', 'e1', 'e2'],
      ['g'],
    ])
    graph.destroy()
  })

  it('leaves the loops of the members of a folded group out', () => {
    const loops = ['a', 'c', 'g'].map((key) => ({ id: `${key}${key}`, from: key, to: key }))
    const ranks = (drawn: readonly Link[]) => {
      const graph = mount({ definition: definition(drawn), initialFolded: ['g'] })
      const rank = nodeRank(graph, { visible: true })
      const values = ['g', 'c', 'e1'].map((key) => rank.of(key))
      graph.destroy()
      return values
    }
    const [inside, shown, group] = loops.map((loop) => ranks([...links, loop]))
    expect(inside).toEqual(ranks(links))
    expect(shown).not.toEqual(ranks(links))
    expect(group).not.toEqual(ranks(links))
  })

  it('empties after destroy', () => {
    const graph = mount()
    graph.destroy()
    const found = components(graph)
    expect(found.count).toBe(0)
    expect(Object.isFrozen(found)).toBe(true)
    expect(communities(graph).of('a')).toBe(-1)
    expect(cores(graph).of('a')).toBe(-1)
    expect(nodeRank(graph).of('a')).toBe(0)
  })
})
