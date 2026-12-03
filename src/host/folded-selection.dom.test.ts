import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { edges, groups, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { GraphDefinition, Key, StateKindStyles, StateStyle } from '../types'
import { takeSnapshot } from './export-source'
import { internalsOf } from './internals'
import { createGraphHost, type GraphInstance, type MountGraphOptions } from './mount-graph'

interface Item {
  readonly id: string
  readonly parent?: string
  readonly x: number
  readonly y: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

const items: Item[] = [
  { id: 'outer', x: 0, y: 0 },
  { id: 'inner', parent: 'outer', x: 0, y: 0 },
  { id: 'a', parent: 'inner', x: -100, y: 0 },
  { id: 'b', parent: 'inner', x: -50, y: 0 },
  { id: 'c', parent: 'outer', x: 100, y: 0 },
  { id: 'd', x: 300, y: 0 },
]

const links: Link[] = [
  { id: 'ab', from: 'a', to: 'b' },
  { id: 'cd', from: 'c', to: 'd' },
]

const selected = 1
const tagged = 1 << 3

type Styles = Readonly<Record<string, StateStyle | StateKindStyles>>

function definition(states: Styles = {}, list: readonly Item[] = items): GraphDefinition {
  return defineGraph({
    marks: [
      edges<Link>(links, { source: 'from', target: 'to' }),
      nodes<Item>(list, { x: 'x', y: 'y', parent: 'parent' }),
    ],
    states: { tagged: { opacity: 0.5 }, ...states },
    transitions: { layout: 0, positions: 0 },
  })
}

let dom: FakeDom

function mount(options: Partial<MountGraphOptions> = {}, given = definition()): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    { definition: given, ariaLabel: 'graph', ...options },
    () => fakeRenderer(),
  )
  dom.flushFrames()
  return graph
}

function maskOf(graph: GraphInstance, key: Key): number {
  const internals = internalsOf(graph, 'test')
  const index = internals.indexOf('nodes', key)
  if (index < 0) throw new Error(`no node ${String(key)}`)
  return internals.masks()[index] ?? 0
}

function raised(graph: GraphInstance, keys: readonly Key[]): Key[] {
  const internals = internalsOf(graph, 'test')
  return takeSnapshot(graph).states.highlightedNodes.map(
    (index) => keys.find((key) => internals.indexOf('nodes', key) === index) ?? index,
  )
}

const keys = items.map((item) => item.id)

describe('the selection of hidden members on their folded group', () => {
  beforeEach(() => {
    dom = installDom()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })

  afterEach(() => {
    vi.useRealTimers()
    dom.restore()
  })

  it('draws a folded group selected while one of its hidden members is', () => {
    const graph = mount({ initialFolded: ['inner'] })
    graph.selection.set({ nodes: ['a'] })
    dom.flushFrames()
    expect(maskOf(graph, 'inner') & selected).toBe(selected)
    expect(graph.selection.get().nodes).toEqual(['a'])
    expect(raised(graph, keys)).toContain('inner')
    graph.selection.clear()
    dom.flushFrames()
    expect(maskOf(graph, 'inner')).toBe(0)
    expect(raised(graph, keys)).toEqual([])
  })

  it('hands the selection back to the member once the group unfolds', () => {
    const graph = mount({ initialFolded: ['inner'] })
    graph.selection.set({ nodes: ['a'] })
    dom.flushFrames()
    graph.groups.unfold(['inner'])
    dom.flushFrames()
    expect(maskOf(graph, 'inner')).toBe(0)
    expect(maskOf(graph, 'a') & selected).toBe(selected)
    expect(raised(graph, keys)).toEqual(['a'])
    graph.groups.fold(['inner'])
    dom.flushFrames()
    expect(maskOf(graph, 'inner') & selected).toBe(selected)
  })

  it('shows it on the outermost folded group', () => {
    const graph = mount({ initialFolded: ['outer', 'inner'] })
    graph.selection.set({ nodes: ['b'] })
    dom.flushFrames()
    expect(maskOf(graph, 'outer') & selected).toBe(selected)
    expect(maskOf(graph, 'inner') & selected).toBe(0)
    graph.groups.unfold(['outer'])
    dom.flushFrames()
    expect(maskOf(graph, 'outer') & selected).toBe(0)
    expect(maskOf(graph, 'inner') & selected).toBe(selected)
  })

  it('carries the selection only, never a free state', () => {
    const graph = mount({ initialFolded: ['inner'] })
    graph.states.set('tagged', { nodes: ['a', 'b'] })
    dom.flushFrames()
    expect(maskOf(graph, 'inner')).toBe(0)
    graph.selection.set({ nodes: ['a'] })
    graph.states.set('tagged', { nodes: ['inner'] })
    dom.flushFrames()
    expect(maskOf(graph, 'inner')).toBe(selected | tagged)
    graph.states.clear('tagged')
    dom.flushFrames()
    expect(maskOf(graph, 'inner')).toBe(selected)
  })

  it('picks the folded group first, as a selected node', () => {
    const graph = mount(
      { initialFolded: ['inner'] },
      definition({}, [...items, { id: 'e', x: 0, y: 0 }]),
    )
    const at = graph.view.toScreen({ x: 0, y: 0 })
    expect(graph.pick(at)?.key).toBe('e')
    graph.selection.set({ nodes: ['b'] })
    dom.flushFrames()
    expect(graph.pick(at)?.key).toBe('inner')
  })

  it('follows a controlled selection', () => {
    const graph = mount({
      initialFolded: ['inner'],
      selection: { nodes: [] },
      onSelectionChange: () => {},
    })
    graph.update({ selection: { nodes: ['a'] } })
    dom.flushFrames()
    expect(maskOf(graph, 'inner') & selected).toBe(selected)
    graph.update({ selection: { nodes: [] } })
    dom.flushFrames()
    expect(maskOf(graph, 'inner')).toBe(0)
  })

  it('follows members that leave, arrive or move to another group', () => {
    const graph = mount({ initialFolded: ['inner'] })
    graph.selection.set({ nodes: ['a'] })
    dom.flushFrames()
    const moved = items.map((item) => (item.id === 'a' ? { ...item, parent: 'outer' } : item))
    graph.update({ definition: definition({}, moved) })
    dom.flushFrames()
    expect(maskOf(graph, 'inner')).toBe(0)
    expect(maskOf(graph, 'a') & selected).toBe(selected)
    graph.update({
      definition: definition(
        {},
        items.filter((item) => item.id !== 'a'),
      ),
    })
    dom.flushFrames()
    expect(graph.selection.get().nodes).toEqual([])
    expect(maskOf(graph, 'inner')).toBe(0)
  })

  it('drops the selection of a folded group that leaves', () => {
    const graph = mount({ initialFolded: ['inner'] })
    graph.selection.set({ nodes: ['a'] })
    dom.flushFrames()
    const index = internalsOf(graph, 'test').indexOf('nodes', 'inner')
    graph.update({
      definition: definition(
        {},
        items.filter((item) => item.id !== 'inner'),
      ),
    })
    dom.flushFrames()
    expect(internalsOf(graph, 'test').masks()[index] ?? 0).toBe(0)
    expect(graph.selection.get().nodes).toEqual(['a'])
    expect(maskOf(graph, 'a') & selected).toBe(selected)
  })

  it('draws a group made by groups() selected, folded by default', () => {
    interface Spot {
      readonly id: string
      readonly site: string
      readonly x: number
      readonly y: number
    }
    const spots: Spot[] = [
      { id: 's1', site: 'north', x: 0, y: 0 },
      { id: 's2', site: 'north', x: 0, y: 0 },
      { id: 's3', site: 'south', x: 0, y: 200 },
    ]
    const graph = mount(
      { selection: { nodes: ['s2'] } },
      defineGraph({
        marks: [
          nodes(spots, { x: 'x', y: 'y' }),
          groups(spots, { by: 'site', name: 'sites', min: 2 }),
        ],
        transitions: { layout: 0 },
      }),
    )
    const stack = graph.groups.keyOf('sites', 'north')
    expect(graph.groups.isFolded(stack)).toBe(true)
    expect(maskOf(graph, stack) & selected).toBe(selected)
    expect(raised(graph, [stack])).toContain(stack)
    expect(graph.selection.get().nodes).toEqual(['s2'])
    expect(graph.pick(graph.view.toScreen({ x: 0, y: 0 }))?.key).toBe(stack)
  })

  it('looks selected rather than dimmed by the others of the selection', () => {
    const graph = mount(
      { initialFolded: ['inner'] },
      definition({ selected: { others: { opacity: 0.2 } } }),
    )
    graph.selection.set({ nodes: ['a'] })
    dom.flushFrames()
    const states = takeSnapshot(graph).states
    expect(states.others('nodes') & selected).toBe(selected)
    expect(maskOf(graph, 'inner') & selected).toBe(selected)
    expect(maskOf(graph, 'd') & selected).toBe(0)
  })

  it('keeps a group that hides selected nodes unhidden', () => {
    const graph = mount({ initialFolded: ['inner'] }, definition({ selected: { hide: true } }))
    graph.selection.set({ nodes: ['a'] })
    dom.flushFrames()
    expect(maskOf(graph, 'inner')).toBe(0)
    expect(graph.isShown({ kind: 'node', key: 'inner' })).toBe(true)
  })

  it('writes the same masks as before without folded groups', () => {
    const graph = mount()
    graph.selection.set({ nodes: ['a', 'd'] })
    graph.states.set('tagged', { nodes: ['c'] })
    dom.flushFrames()
    const masks = Array.from(internalsOf(graph, 'test').masks())
    expect(masks.slice(0, 6)).toEqual([0, 0, selected, 0, tagged, selected])
  })
})
