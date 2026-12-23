import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { layers } from '../layouts'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom, settleFrames } from '../testing/dom'
import type { Key, Layout, LayoutGraph, Point } from '../types'
import { createGraphHost, type GraphInstance } from './mount-graph'

interface Item {
  readonly id: string
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

let dom: FakeDom
let given: LayoutGraph[] = []

beforeEach(() => {
  dom = installDom()
  given = []
})

afterEach(() => {
  dom.restore()
})

function recorder(incremental = false): Layout {
  return {
    name: 'recorder',
    options: { incremental },
    ...(incremental ? {} : { incremental }),
    start(graph, listener) {
      given.push(graph)
      queueMicrotask(() => {
        const xy = Float32Array.from(graph.xy)
        for (let index = 0; index < graph.capacity; index++) {
          if (graph.movable[index] === 1) xy.set([index * 100, given.length * 1000], index * 2)
        }
        listener.end(xy)
      })
      return { pin: () => {}, stop: () => {} }
    },
  }
}

function definition(ids: string, layout: Layout, duration = 0) {
  return defineGraph({
    marks: [
      nodes<Item>([...ids].map((id) => ({ id }))),
      edges<Link>(
        [...ids].slice(1).map((id) => ({ id: `a${id}`, from: 'a', to: id })),
        { source: 'from', target: 'to' },
      ),
    ],
    layout,
    transitions: { layout: duration },
  })
}

function mount(first: ReturnType<typeof definition>, places?: Map<Key, Point>): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: first,
      ariaLabel: 'Sample graph',
      ...(places ? { initialPositions: places } : {}),
    },
    fakeRenderer,
  )
  dom.flushFrames()
  return graph
}

function placedOf(
  graph: LayoutGraph | undefined,
  containers = false,
): Record<string, [number, number] | null> | null {
  if (!graph?.placed) return null
  const placed = graph.placed
  return Object.fromEntries(
    graph.keys.flatMap((key, index) => {
      const container = containers && graph.groups?.order.includes(index)
      if (key === undefined || (graph.alive[index] !== 1 && !container)) return []
      const x = placed[index * 2] ?? Number.NaN
      const y = placed[index * 2 + 1] ?? Number.NaN
      return [[String(key), Number.isNaN(x) ? null : [x, y]]]
    }),
  )
}

describe('the places a layout that is not incremental may keep', () => {
  it('are given when nodes arrive, without the ones that arrive', async () => {
    const layout = recorder()
    const graph = mount(definition('abc', layout))
    await settleFrames(graph, dom.flushFrames)
    expect(placedOf(given[0])).toBeNull()
    graph.update({ definition: definition('abcd', layout) })
    dom.flushFrames()
    await settleFrames(graph, dom.flushFrames)
    expect(placedOf(given[1])).toEqual({ a: [0, 1000], b: [100, 1000], c: [200, 1000], d: null })
    graph.destroy()
  })

  it('are missing for a run from code, a new layout and an incremental layout', async () => {
    const graph = mount(definition('abc', recorder()))
    await settleFrames(graph, dom.flushFrames)
    await graph.layout.run()
    graph.update({ definition: definition('abc', recorder(true)) })
    dom.flushFrames()
    await settleFrames(graph, dom.flushFrames)
    graph.update({ definition: definition('abcd', recorder(true)) })
    dom.flushFrames()
    await settleFrames(graph, dom.flushFrames)
    expect(given).toHaveLength(4)
    expect(given.map((graph) => placedOf(graph))).toEqual([null, null, null, null])
    graph.destroy()
  })

  it('are where nodes glide to when some arrive before the end', async () => {
    const layout = recorder()
    const graph = mount(definition('abc', layout, 400))
    await Promise.resolve()
    const now = performance.now()
    dom.runFrames(now)
    dom.runFrames(now + 100)
    const midway = graph.positions.get('c')
    expect(midway?.x).toBeGreaterThan(0)
    expect(midway?.x).toBeLessThan(200)
    graph.update({ definition: definition('abcd', layout, 400) })
    dom.runFrames(now + 120)
    expect(placedOf(given[1])).toEqual({ a: [0, 1000], b: [100, 1000], c: [200, 1000], d: null })
    graph.destroy()
  })

  it('are missing while the first run has placed nothing', () => {
    const layout = recorder()
    const graph = mount(definition('abc', layout))
    graph.update({ definition: definition('abcd', layout) })
    dom.flushFrames()
    expect(given.length).toBeGreaterThan(1)
    expect(given.map((graph) => placedOf(graph))).toEqual(given.map(() => null))
    graph.destroy()
  })

  it('hold the restored positions, not the nodes without one', async () => {
    const places = new Map<Key, Point>([
      ['a', { x: 5, y: 6 }],
      ['b', { x: 7, y: 8 }],
    ])
    const graph = mount(definition('abc', recorder()), places)
    await settleFrames(graph, dom.flushFrames)
    expect(placedOf(given[0])).toEqual({ a: [5, 6], b: [7, 8], c: null })
    graph.destroy()
  })

  it('forget a node that left, even when another takes its slot', async () => {
    const layout = recorder()
    const graph = mount(definition('abc', layout))
    await settleFrames(graph, dom.flushFrames)
    graph.update({ definition: definition('abd', layout) })
    dom.flushFrames()
    await settleFrames(graph, dom.flushFrames)
    expect(placedOf(given[1])).toMatchObject({ a: [0, 1000], b: [100, 1000], d: null })
    graph.destroy()
  })
})

describe('layers with keepPositions on a graph', () => {
  it('keeps nodes in place when some arrive, and draws anew from code', async () => {
    const layout = layers({ keepPositions: true })
    const graph = mount(definition('abcde', layout))
    await settleFrames(graph, dom.flushFrames)
    graph.positions.set(new Map([['b', { x: 400, y: graph.positions.get('b')?.y ?? 0 }]]))
    const moved = graph.positions.get('b')
    const before = graph.positions.snapshot()
    graph.update({ definition: definition('abcdef', layout) })
    dom.flushFrames()
    await settleFrames(graph, dom.flushFrames)
    const after = graph.positions.snapshot()
    expect(after.get('c')?.x).toBeLessThan(after.get('b')?.x ?? 0)
    for (const key of 'cde') {
      expect(Math.abs((after.get(key)?.x ?? 0) - (before.get(key)?.x ?? 0))).toBeLessThan(30)
    }
    expect(Math.abs((after.get('b')?.x ?? 0) - (moved?.x ?? 0))).toBeLessThan(60)
    await graph.layout.run()
    expect(graph.positions.get('b')?.x).toBeLessThan(graph.positions.get('c')?.x ?? 0)
    graph.destroy()
  })
})

interface Member extends Item {
  readonly parent?: string | undefined
}

function grouped(items: readonly Member[], links: string, layout: Layout) {
  return defineGraph({
    marks: [
      nodes<Member>(items, { parent: 'parent' }),
      edges<Link>(
        links.split(' ').map((link) => ({ id: link, from: link[0] ?? '', to: link[1] ?? '' })),
        { source: 'from', target: 'to' },
      ),
    ],
    layout,
    transitions: { layout: 0 },
  })
}

function mountGroups(first: ReturnType<typeof grouped>, folded: string): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    { definition: first, ariaLabel: 'Sample graph', initialFolded: [...folded] },
    fakeRenderer,
  )
  dom.flushFrames()
  return graph
}

const twoGroups: readonly Member[] = [
  { id: 'a' },
  { id: 'g' },
  { id: 'h' },
  { id: 'b', parent: 'g' },
  { id: 'c', parent: 'g' },
  { id: 'i', parent: 'g' },
  { id: 'd', parent: 'h' },
  { id: 'e', parent: 'h' },
  { id: 'j', parent: 'i' },
]

describe('the places given with groups', () => {
  it('hold the place of the folded node for a group that unfolds, not for its members', async () => {
    const graph = mountGroups(grouped(twoGroups, 'ab ad bc de', recorder()), 'gh')
    await settleFrames(graph, dom.flushFrames)
    const folded = graph.positions.get('g')
    graph.groups.unfold(['g'])
    dom.flushFrames()
    await settleFrames(graph, dom.flushFrames)
    expect(given).toHaveLength(2)
    const placed = placedOf(given[1], true)
    expect(placed).toMatchObject({
      a: [0, 1000],
      g: [folded?.x, folded?.y],
      h: [200, 1000],
      b: null,
      c: null,
    })
    graph.destroy()
  })

  it('leave out a group that arrives unfolded, and keep it once folded', async () => {
    const layout = recorder()
    const first = [{ id: 'a' }, { id: 'z' }]
    const graph = mountGroups(grouped(first, 'az', layout), '')
    await settleFrames(graph, dom.flushFrames)
    const more = [...first, { id: 'g' }, { id: 'b', parent: 'g' }, { id: 'c', parent: 'g' }]
    graph.update({ definition: grouped(more, 'az ab bc', layout) })
    dom.flushFrames()
    await settleFrames(graph, dom.flushFrames)
    expect(placedOf(given[1], true)).toMatchObject({ a: [0, 1000], g: null, b: null, c: null })
    graph.groups.fold(['g'])
    dom.flushFrames()
    await settleFrames(graph, dom.flushFrames)
    const folded = graph.positions.get('g')
    graph.update({ definition: grouped([...more, { id: 'y' }], 'az ab bc ay', layout) })
    dom.flushFrames()
    await settleFrames(graph, dom.flushFrames)
    expect(placedOf(given.at(-1))).toMatchObject({ g: [folded?.x, folded?.y], y: null })
    graph.destroy()
  })
})

describe('layers with keepPositions and groups on a graph', () => {
  it('unfolds a group in place and leaves the other branch where it is', async () => {
    const layout = layers({ keepPositions: true })
    const links = 'ab ad bc de bj'
    const graph = mountGroups(grouped(twoGroups, links, layout), 'g')
    await settleFrames(graph, dom.flushFrames)
    const before = graph.positions.snapshot()
    graph.groups.unfold(['g'])
    dom.flushFrames()
    await settleFrames(graph, dom.flushFrames)
    const after = graph.positions.snapshot()
    const x = (key: string) => after.get(key)?.x ?? Number.NaN
    const was = (key: string) => before.get(key)?.x ?? Number.NaN
    const side = Math.sign(was('d') - was('g'))
    expect(side).not.toBe(0)
    for (const key of 'bcj') expect(Math.sign(x('d') - x(key))).toBe(side)
    expect(Math.abs(x('b') - was('g'))).toBeLessThan(40)
    graph.destroy()
  })
})
