import { describe, expect, it } from 'vitest'
import type { Key, LayoutGraph } from '../../types'
import { type LayersOptions, layers } from './index'

const { NaN: nowhere } = Number

interface Sample {
  readonly count: number
  readonly edges: readonly number[]
  readonly placed?: Float32Array
  readonly radius?: (index: number) => number
  readonly fixed?: readonly number[]
}

function graphOf({ count, edges, placed, radius = () => 5, fixed = [] }: Sample): LayoutGraph {
  const keys: Key[] = Array.from({ length: count }, (_, index) => `n${index}`)
  const xy = Float32Array.from({ length: count * 2 }, (_, at) => {
    const value = placed?.[at] ?? 0
    return Number.isNaN(value) ? 0 : value
  })
  return {
    capacity: count,
    alive: new Uint8Array(count).fill(1),
    movable: Uint8Array.from(keys, (_, index) => (fixed.includes(index) ? 0 : 1)),
    xy,
    radius: Float32Array.from(keys, (_, index) => radius(index)),
    edges: Uint32Array.from(edges),
    keys,
    ...(placed ? { placed } : {}),
    datum: (index) => ({ level: index % 4 }),
  }
}

function run(graph: LayoutGraph, options: LayersOptions = {}): Promise<Float32Array> {
  return new Promise((resolve, reject) =>
    layers(options).start(graph, { progress: () => {}, end: resolve, fail: reject }),
  )
}

function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function tree(count: number, parts: number, next: () => number): number[] {
  const edges: number[] = []
  for (let node = parts; node < count; node++) {
    const part = node % parts
    const depth = Math.floor(node / parts)
    edges.push(part + parts * Math.floor(next() * depth), node)
    if (next() < 0.15) edges.push(part + parts * Math.floor(next() * depth), node)
  }
  return edges.filter((_, at) => edges[at - (at % 2)] !== edges[at - (at % 2) + 1])
}

function grown(xy: Float32Array, more: number): Float32Array {
  const placed = new Float32Array(xy.length + more * 2).fill(nowhere)
  placed.set(xy)
  return placed
}

function movedBeyond(before: Float32Array, after: Float32Array, distance: number): number {
  let moved = 0
  for (let at = 0; at < before.length; at += 2) {
    const dx = (after[at] ?? 0) - (before[at] ?? 0)
    const dy = (after[at + 1] ?? 0) - (before[at + 1] ?? 0)
    if (Math.hypot(dx, dy) > distance) moved++
  }
  return moved
}

function closest(xy: Float32Array, radius: (index: number) => number): number {
  let gap = Number.POSITIVE_INFINITY
  for (let a = 0; a < xy.length / 2; a++) {
    for (let b = a + 1; b < xy.length / 2; b++) {
      const dx = (xy[a * 2] ?? 0) - (xy[b * 2] ?? 0)
      const dy = (xy[a * 2 + 1] ?? 0) - (xy[b * 2 + 1] ?? 0)
      gap = Math.min(gap, Math.hypot(dx, dy) - radius(a) - radius(b))
    }
  }
  return gap
}

const keep: LayersOptions = { keepPositions: true }

describe('layers with keepPositions', () => {
  it('leaves the other parts of the graph exactly where they are', async () => {
    const edges = tree(120, 6, random(4))
    const before = await run(graphOf({ count: 120, edges }))
    const more = [...edges, 7, 120, 7, 121, 7, 122]
    const after = await run(graphOf({ count: 123, edges: more, placed: grown(before, 3) }), keep)
    const others = Array.from({ length: 120 }, (_, index) => index).filter((at) => at % 6 !== 1)
    const still = others.filter(
      (at) => after[at * 2] === before[at * 2] && after[at * 2 + 1] === before[at * 2 + 1],
    )
    expect(still.length).toBeGreaterThan(others.length * 0.75)
  })

  it('moves nothing when the graph has not changed', async () => {
    const edges = tree(200, 3, random(8))
    const before = await run(graphOf({ count: 200, edges }))
    const after = await run(graphOf({ count: 200, edges, placed: before }), keep)
    expect(Array.from(after)).toEqual(Array.from(before))
  })

  it('moves far fewer nodes than a new layout when neighbors arrive', async () => {
    let kept = 0
    let renewed = 0
    for (let seed = 1; seed <= 12; seed++) {
      const next = random(seed)
      const edges = tree(150, 1, next)
      const before = await run(graphOf({ count: 150, edges }))
      const host = Math.floor(next() * 150)
      const more = [...edges, ...[150, 151, 152, 153, 154].flatMap((node) => [host, node])]
      const graph = graphOf({ count: 155, edges: more, placed: grown(before, 5) })
      kept += movedBeyond(before, await run(graph, keep), 10)
      renewed += movedBeyond(before, await run(graph), 10)
    }
    expect(kept).toBeLessThan(renewed / 3)
  })

  it('keeps the order of the nodes of a layer, and slips the new ones next to their parent', async () => {
    const edges = [0, 1, 0, 2, 0, 3, 1, 4, 2, 5, 3, 6]
    const placed = new Float32Array(16).fill(nowhere)
    placed.set([0, 0, 60, 44, 0, 44, -60, 44, 60, 88, 0, 88, -60, 88])
    const after = await run(graphOf({ count: 8, edges: [...edges, 2, 7], placed }), keep)
    const x = (index: number) => after[index * 2] ?? nowhere
    expect(x(3)).toBeLessThan(x(2))
    expect(x(2)).toBeLessThan(x(1))
    expect(x(6)).toBeLessThan(Math.min(x(5), x(7)))
    expect(Math.max(x(5), x(7))).toBeLessThan(x(4))
  })

  it('untangles a branch that arrives whole', async () => {
    const placed = new Float32Array(20).fill(nowhere)
    placed.set([0, 0, 0, 34])
    const edges = [0, 1, 1, 2, 1, 3, 1, 4, 2, 9, 3, 8, 4, 7]
    const after = await run(graphOf({ count: 10, edges, placed }), keep)
    const order = (nodes: readonly number[]) =>
      nodes
        .map((_, at) => at)
        .sort((a, b) => {
          const [first, second] = [nodes[a] ?? 0, nodes[b] ?? 0]
          return (after[first * 2] ?? 0) - (after[second * 2] ?? 0)
        })
    expect(order([2, 3, 4])).toEqual(order([9, 8, 7]))
  })

  it('puts a separate part that arrives past the drawing', async () => {
    const placed = new Float32Array(8).fill(nowhere)
    placed.set([100, 100, 100, 144])
    const after = await run(graphOf({ count: 4, edges: [0, 1, 2, 3], placed }), keep)
    expect(Array.from(after.slice(0, 4))).toEqual([100, 100, 100, 144])
    expect(after[5]).toBeGreaterThan(150)
    expect(after[7]).toBeGreaterThan(after[5] ?? 0)
  })

  it('does nothing without placed nodes, and is off by default', async () => {
    const edges = tree(80, 2, random(3))
    const fresh = await run(graphOf({ count: 80, edges }))
    const none = new Float32Array(160).fill(nowhere)
    expect(await run(graphOf({ count: 80, edges, placed: none }), keep)).toEqual(fresh)
    const placed = Float32Array.from({ length: 160 }, (_, at) => at * 7)
    const graph = graphOf({ count: 80, edges, placed })
    expect(await run(graph)).toEqual(await run({ ...graph, placed: undefined }))
  })

  it.each(['down', 'up', 'right', 'left'] as const)(
    'keeps edges forward and nodes apart while the graph grows, %s',
    async (direction) => {
      const sideways = direction === 'right' || direction === 'left'
      const sign = direction === 'up' || direction === 'left' ? -1 : 1
      for (let seed = 1; seed <= 6; seed++) {
        const next = random(seed * 31)
        const sizes = Array.from({ length: 200 }, () => 3 + next() * 9)
        const radius = (index: number) => sizes[index] ?? 5
        const options = { ...keep, direction, nodeSpacing: 4, layerSpacing: 30 }
        const edges = tree(60, seed, next)
        let count = 60
        let xy = await run(graphOf({ count, edges, radius }), options)
        for (let step = 0; step < 12; step++) {
          const host = Math.floor(next() * count)
          const more = 1 + Math.floor(next() * 4)
          for (let k = 0; k < more; k++) {
            if (next() < 0.8) edges.push(host, count + k)
            if (next() < 0.2) edges.push(Math.floor(next() * count), count + k)
          }
          count += more
          const graph = graphOf({ count, edges, radius, placed: grown(xy, more) })
          xy = await run(graph, options)
          expect(xy.every(Number.isFinite)).toBe(true)
          expect(closest(xy, radius)).toBeGreaterThan(0)
          for (let at = 0; at < edges.length; at += 2) {
            const axis = sideways ? 0 : 1
            const from = xy[(edges[at] ?? 0) * 2 + axis] ?? 0
            const to = xy[(edges[at + 1] ?? 0) * 2 + axis] ?? 0
            expect((to - from) * sign).toBeGreaterThan(0)
          }
        }
      }
    },
  )

  it('keeps the order of ranked layers and leaves fixed nodes alone', async () => {
    const edges = tree(60, 1, random(12))
    const options: LayersOptions = {
      ...keep,
      rank: (item) => (item as { readonly level: number }).level,
    }
    const before = await run(graphOf({ count: 60, edges, fixed: [5] }), options)
    const graph = graphOf({ count: 64, edges, placed: grown(before, 4), fixed: [5] })
    const after = await run(graph, options)
    expect(after.every(Number.isFinite)).toBe(true)
    expect([after[10], after[11]]).toEqual([before[10], before[11]])
    for (let a = 0; a < 60; a++) {
      for (let b = a + 4; b < 60; b += 4) {
        if (a === 5 || b === 5) continue
        const gap = (before[a * 2] ?? 0) - (before[b * 2] ?? 0)
        expect(Math.sign((after[a * 2] ?? 0) - (after[b * 2] ?? 0))).toBe(Math.sign(gap))
      }
    }
  })
})
