import { describe, expect, it } from 'vitest'
import type { Key, Layout, LayoutGraph, LayoutListener } from '../types'
import { clusterLayout, sameInner } from './layout'

function graphOf(keys: readonly Key[], pairs: readonly number[]): LayoutGraph<string> {
  const capacity = keys.length
  return {
    capacity,
    alive: new Uint8Array(capacity).fill(1),
    movable: new Uint8Array(capacity).fill(1),
    xy: Float32Array.from({ length: capacity * 2 }, (_, at) => at),
    radius: new Float32Array(capacity).fill(4),
    edges: Uint32Array.from(pairs),
    keys,
    datum: (index) => `item ${String(keys[index])}`,
    edgeDatum: (edge) => `edge ${edge}`,
  }
}

interface Seen {
  graphs: LayoutGraph<string>[]
  held: number[][]
}

function recorder(incremental?: boolean): { layout: Layout<string>; seen: Seen } {
  const seen: Seen = { graphs: [], held: [] }
  const layout: Layout<string> = {
    name: 'probe',
    options: { spread: 2 },
    ...(incremental === undefined ? {} : { incremental }),
    start(graph, listener) {
      seen.graphs.push(graph)
      const xy = graph.xy.slice()
      for (let index = 0; index < graph.capacity; index++) {
        if (graph.alive[index] === 1) xy[index * 2] = (xy[index * 2] ?? 0) + 1
      }
      queueMicrotask(() => listener.end(xy))
      return { pin() {}, stop() {} }
    },
    follow(graph, held) {
      seen.graphs.push(graph)
      seen.held.push([...held])
      return null
    },
  }
  return { layout, seen }
}

function run(layout: Layout<string>, graph: LayoutGraph<string>): Promise<Float32Array> {
  return new Promise((resolve) => {
    const listener: LayoutListener = { progress() {}, end: (xy) => resolve(xy) }
    layout.start(graph, listener)
  })
}

const isCluster = (key: Key | undefined) => typeof key === 'string' && key.startsWith('g')

describe('clusterLayout', () => {
  it('hides the groups and the edges that touch them from the layout', async () => {
    const { layout, seen } = recorder()
    const wrapped = clusterLayout(layout, isCluster)
    expect([wrapped.name, wrapped.options, wrapped.incremental]).toEqual([
      'probe',
      { spread: 2 },
      undefined,
    ])
    const graph = graphOf(['a', 'g1', 'b', 'c'], [0, 2, 0, 1, 1, 3, 2, 3])
    await run(wrapped, graph)
    const inner = seen.graphs[0] as LayoutGraph<string>
    expect([...inner.alive]).toEqual([1, 0, 1, 1])
    expect([...inner.edges]).toEqual([0, 2, 2, 3])
    expect([inner.edgeDatum?.(0), inner.edgeDatum?.(1)]).toEqual(['edge 0', 'edge 3'])
    expect(inner.datum(2)).toBe('item b')
    expect([...graph.alive]).toEqual([1, 1, 1, 1])
  })

  it('hands the graph as it is without groups', async () => {
    const { layout, seen } = recorder()
    const graph = graphOf(['a', 'b'], [0, 1])
    await run(clusterLayout(layout, isCluster), graph)
    expect(seen.graphs[0]).toBe(graph)
  })

  it('skips a run of a layout that is not incremental when nothing changed', async () => {
    const { layout, seen } = recorder(false)
    const wrapped = clusterLayout(layout, isCluster)
    const first = await run(wrapped, graphOf(['a', 'g1', 'b'], [0, 2]))
    const again = graphOf(['a', 'g1', 'b'], [0, 2])
    again.xy.set(first)
    const second = await run(wrapped, again)
    expect(seen.graphs).toHaveLength(1)
    expect([...second]).toEqual([...first])
    const moved = graphOf(['a', 'g1', 'b'], [0, 2])
    moved.xy.set(first)
    moved.xy[0] = 99
    await run(wrapped, moved)
    expect(seen.graphs).toHaveLength(2)
  })

  it('never skips an incremental layout', async () => {
    const { layout, seen } = recorder()
    const wrapped = clusterLayout(layout, isCluster)
    const first = await run(wrapped, graphOf(['a', 'b'], [0, 1]))
    const again = graphOf(['a', 'b'], [0, 1])
    again.xy.set(first)
    await run(wrapped, again)
    expect(seen.graphs).toHaveLength(2)
  })

  it('follows a drag of the nodes of the data only', () => {
    const { layout, seen } = recorder()
    const wrapped = clusterLayout(layout, isCluster)
    const graph = graphOf(['a', 'g1', 'b'], [0, 1])
    expect(wrapped.follow?.(graph, [1], 1)).toBeNull()
    expect(seen.held).toEqual([])
    wrapped.follow?.(graph, [0, 1], 1)
    expect(seen.held).toEqual([[0]])
    expect([...(seen.graphs[0] as LayoutGraph<string>).alive]).toEqual([1, 0, 1])
  })

  it('compares layouts by name, options and settings', () => {
    const { layout } = recorder()
    expect(sameInner(layout, { ...layout, options: { spread: 2 } })).toBe(true)
    expect(sameInner(layout, { ...layout, options: { spread: 2, gap: undefined } })).toBe(true)
    expect(sameInner(layout, { ...layout, options: { spread: 3 } })).toBe(false)
    expect(sameInner(layout, { ...layout, name: 'other' })).toBe(false)
    expect(sameInner(layout, { ...layout, incremental: false })).toBe(false)
  })
})
