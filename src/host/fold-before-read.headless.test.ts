import { afterEach, describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { createGraph } from '../headless'
import { groups, nodes } from '../marks'
import type { Key } from '../types'
import type { GraphCore } from './graph-instance'

const items = [
  { id: 'a', site: 'A' },
  { id: 'b', site: 'A' },
  { id: 'c', site: 'B' },
  { id: 'd', site: 'B' },
]

const tree = [{ id: 'g' }, { id: 'h' }, { id: 'a', of: 'g' }, { id: 'b', of: 'h' }]

const opened: GraphCore[] = []

afterEach(() => {
  for (const graph of opened.splice(0)) graph.destroy()
})

function open(options: Partial<Parameters<typeof createGraph>[0]> = {}): GraphCore {
  const definition = defineGraph({
    marks: [groups(items, { by: 'site', name: 'sites' }), nodes(items, { name: 'items' })],
    layout: null,
  })
  const graph = createGraph({ definition, ...options } as never) as unknown as GraphCore
  opened.push(graph)
  return graph
}

function shownOf(graph: GraphCore): readonly Key[] {
  return [...graph.shown().nodes].sort()
}

describe('folding a graph just created', () => {
  it('keeps a group of groups() unfolded when it is unfolded at once', async () => {
    const graph = open()
    const a = graph.groups.keyOf('sites', 'A')
    const b = graph.groups.keyOf('sites', 'B')
    graph.groups.unfold([a])
    expect(graph.groups.folded()).toEqual([b])
    await graph.settled()
    expect(graph.groups.folded()).toEqual([b])
    expect(shownOf(graph)).toEqual([a, b, 'a', 'b'].sort())
  })

  it('keeps every group unfolded after unfold() without keys', async () => {
    const graph = open()
    graph.groups.unfold()
    await graph.settled()
    expect(graph.groups.folded()).toEqual([])
    expect(shownOf(graph)).toEqual(expect.arrayContaining(['a', 'b', 'c', 'd']))
  })

  it('unfolds a group that starts folded with toggle', async () => {
    const graph = open()
    const a = graph.groups.keyOf('sites', 'A')
    graph.groups.toggle(a)
    await graph.settled()
    expect(graph.groups.isFolded(a)).toBe(false)
    expect(graph.groups.isFolded(graph.groups.keyOf('sites', 'B'))).toBe(true)
  })

  it('keeps the list given to set', async () => {
    const graph = open()
    const b = graph.groups.keyOf('sites', 'B')
    graph.groups.set([b])
    await graph.settled()
    expect(graph.groups.folded()).toEqual([b])
  })

  it('unfolds a group that a function of initialFolded folds', async () => {
    const definition = defineGraph({ marks: [nodes(tree, { parent: 'of' })], layout: null })
    const graph = open({ definition, initialFolded: () => true } as never)
    graph.groups.unfold(['g'])
    await graph.settled()
    expect(graph.groups.folded()).toEqual(['h'])
  })

  it('asks the controlled list without the group', async () => {
    const asked: (readonly Key[])[] = []
    const graph = open({
      folded: [],
      onFoldChange: ({ folded }: { folded: readonly Key[] }) => asked.push(folded),
    } as never)
    const a = graph.groups.keyOf('sites', 'A')
    graph.groups.unfold([a])
    await graph.settled()
    expect(asked.at(-1)).toEqual([graph.groups.keyOf('sites', 'B')])
  })
})
