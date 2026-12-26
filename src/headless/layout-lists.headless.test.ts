import { afterEach, describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { createGraph } from '../headless'
import type { GraphCore } from '../host/graph-instance'
import { grid, indentedTree, layers, radial, rings, tree } from '../layouts'
import { edges, nodes } from '../marks'
import type { KeyList, Layout } from '../types'

interface Item {
  readonly id: string
  readonly level: string
}

const items: Item[] = ['a', 'b', 'c', 'd', 'e'].map((id, at) => ({
  id,
  level: at < 3 ? 'low' : 'high',
}))
const links = ['ab', 'bc', 'cd', 'de'].map((id) => ({ id, from: id[0] ?? '', to: id[1] ?? '' }))

const lists: Readonly<
  Record<string, readonly [readonly string[], (list: KeyList<string>) => Layout<Item>]>
> = {
  'layers, last': [['b', 'c'], (last) => layers({ last })],
  'layers, root': [['c', 'd'], (root) => layers({ root })],
  'tree, root': [['c', 'e'], (root) => tree({ root })],
  'indentedTree, root': [['c', 'e'], (root) => indentedTree({ root })],
  'radial, root': [['a', 'e'], (root) => radial({ root })],
  'rings, ranks': [['high', 'low'], (ranks) => rings<Item>({ rank: 'level', ranks })],
}

let graphs: GraphCore[] = []

function define(layout: Layout<Item>) {
  return defineGraph({
    marks: [
      edges(links, { source: 'from', target: 'to' }),
      nodes(items, { size: 10, units: 'screen' }),
    ],
    layout: layout as Layout,
  })
}

async function open(layout: Layout<Item>) {
  const graph = createGraph({ definition: define(layout), size: { width: 800, height: 600 } })
  graphs.push(graph)
  await graph.settled()
  const count = { runs: 0 }
  graph.on('layoutstart', () => {
    count.runs++
  })
  return { graph, count }
}

const places = (graph: GraphCore) => items.map(({ id }) => graph.positions.get(id))

describe('the lists in the options of a layout', () => {
  afterEach(() => {
    for (const graph of graphs) graph.destroy()
    graphs = []
  })

  it.each(Object.entries(lists))('compares %s by its content', async (_, [list, layout]) => {
    const { graph, count } = await open(layout(list))
    const before = places(graph)
    for (const again of [[...list], new Set(list), new Set(list).values()]) {
      graph.update({ definition: define(layout(again)) })
      await graph.settled()
    }
    expect(count.runs).toBe(0)
    expect(places(graph)).toEqual(before)
    graph.update({ definition: define(layout(list.slice(1))) })
    await graph.settled()
    expect(count.runs).toBe(1)
    graph.update({ definition: define(layout(list)) })
    await graph.settled()
    graph.update({ definition: define(layout(list.toReversed())) })
    await graph.settled()
    expect(count.runs).toBe(3)
  })

  it.each(Object.entries(lists))(
    'reads %s given as an iterator on every run',
    async (_, [list, layout]) => {
      const { graph } = await open(layout(list))
      const { graph: iterated } = await open(layout(list.values()))
      await Promise.all([graph.layout.run(), iterated.layout.run()])
      expect(places(iterated)).toEqual(places(graph))
    },
  )

  it('lays out again when a list was changed in place', async () => {
    const last = ['b']
    const { graph, count } = await open(layers({ last }))
    last.push('c')
    graph.update({ definition: define(layers({ last })) })
    await graph.settled()
    expect(count.runs).toBe(1)
  })

  it('tells a list from a single key, and another layout', async () => {
    const { graph, count } = await open(layers({ root: 'a' }))
    graph.update({ definition: define(layers({ root: ['a'] })) })
    await graph.settled()
    expect(count.runs).toBe(1)
    graph.update({ definition: define(grid()) })
    await graph.settled()
    expect(count.runs).toBe(2)
  })
})
