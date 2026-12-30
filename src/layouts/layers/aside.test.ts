import { describe, expect, it } from 'vitest'
import { createGraph } from '../../headless/index'
import { defineGraph, edges, nodes } from '../../index'
import type { LayoutGraph } from '../../types'
import { type LayersDirection, type LayersOptions, layers } from './index'

interface Sample {
  readonly movers: number
  readonly fixed: readonly (readonly [number, number])[]
  readonly edges?: readonly number[]
  readonly size?: (index: number) => readonly [number, number]
  readonly boxes?: boolean
  readonly holes?: number
  readonly placed?: Float32Array
}

const directions: readonly LayersDirection[] = ['down', 'up', 'right', 'left']
const rounding = 1e-2

function graphOf(sample: Sample): LayoutGraph {
  const { movers, fixed, edges = [], size = () => [10, 10], boxes, holes = 0, placed } = sample
  const step = holes + 1
  const count = movers + fixed.length
  const capacity = count * step
  const at = (index: number) => index * step + holes
  const alive = new Uint8Array(capacity)
  const movable = new Uint8Array(capacity)
  const xy = new Float32Array(capacity * 2)
  const radius = new Float32Array(capacity)
  const extents = new Float32Array(capacity * 2)
  for (let index = 0; index < count; index++) {
    alive[at(index)] = 1
    movable[at(index)] = index < movers ? 1 : 0
    xy.set(fixed[index - movers] ?? [0, 0], at(index) * 2)
    extents.set(size(index), at(index) * 2)
    radius[at(index)] = boxes ? Math.max(...size(index)) : size(index)[0]
  }
  return {
    capacity,
    alive,
    movable,
    xy,
    radius,
    ...(boxes ? { extents } : {}),
    ...(placed ? { placed } : {}),
    edges: Uint32Array.from(edges, at),
    keys: Array.from({ length: capacity }, (_, index) => `n${index}`),
    datum: (index) => ({ level: ((index - holes) / step) % 3 }),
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

function gapBetween(graph: LayoutGraph, xy: Float32Array, a: number, b: number): number {
  const { extents, radius } = graph
  const dx = Math.abs((xy[a * 2] ?? 0) - (xy[b * 2] ?? 0))
  const dy = Math.abs((xy[a * 2 + 1] ?? 0) - (xy[b * 2 + 1] ?? 0))
  if (!extents) return Math.hypot(dx, dy) - (radius[a] ?? 0) - (radius[b] ?? 0)
  const x = dx - (extents[a * 2] ?? 0) - (extents[b * 2] ?? 0)
  const y = dy - (extents[a * 2 + 1] ?? 0) - (extents[b * 2 + 1] ?? 0)
  return x > 0 && y > 0 ? Math.hypot(x, y) : Math.max(x, y)
}

function withoutFixed(graph: LayoutGraph): LayoutGraph {
  return { ...graph, alive: graph.movable }
}

function tooClose(graph: LayoutGraph, xy: Float32Array, spacing: number): string[] {
  const found: string[] = []
  for (let a = 0; a < graph.capacity; a++) {
    if (graph.movable[a] !== 1) continue
    for (let b = 0; b < graph.capacity; b++) {
      if (graph.alive[b] !== 1 || graph.movable[b] === 1) continue
      if (gapBetween(graph, xy, a, b) < spacing - rounding) found.push(`n${a} on n${b}`)
    }
  }
  return found
}

function disorder(
  graph: LayoutGraph,
  before: Float32Array,
  after: Float32Array,
  direction: LayersDirection,
  spacing: number,
): string[] {
  const main = direction === 'down' || direction === 'up' ? 0 : 1
  const found: string[] = []
  for (let a = 0; a < graph.capacity; a++) {
    if (graph.movable[a] !== 1) continue
    const line = before[a * 2 + 1 - main]
    if (after[a * 2 + 1 - main] !== line) found.push(`n${a} left its layer`)
    for (let b = 0; b < graph.capacity; b++) {
      if (a === b || graph.movable[b] !== 1) continue
      const least = Math.min(
        gapBetween(graph, before, a, b),
        before[b * 2 + 1 - main] === line ? spacing : 0,
      )
      if (gapBetween(graph, after, a, b) < least - rounding) found.push(`n${a} near n${b}`)
      if (before[b * 2 + 1 - main] !== line) continue
      const ahead = (before[b * 2 + main] ?? 0) > (before[a * 2 + main] ?? 0)
      if (ahead && !((after[b * 2 + main] ?? 0) > (after[a * 2 + main] ?? 0))) {
        found.push(`n${a} passed n${b}`)
      }
    }
  }
  return found
}

function sampleOf(seed: number, holes = 0): LayoutGraph {
  const next = random(seed)
  const movers = 1 + Math.floor(next() * 25)
  const span = 100 + next() * 500
  const place = () => (next() - 0.5) * span
  const fixed = Array.from(
    { length: 1 + Math.floor(next() * 12) },
    () => [place(), place()] as const,
  )
  const sizes = Array.from(
    { length: movers + fixed.length },
    () => [2 + next() * 25, 2 + next() * 12] as const,
  )
  const links: number[] = []
  for (let node = 1; node < movers; node++) {
    if (next() < 0.8) links.push(Math.floor(next() * node), node)
  }
  return graphOf({
    movers,
    fixed,
    edges: links,
    size: (index) => sizes[index] ?? [0, 0],
    boxes: seed % 2 === 0,
    holes,
  })
}

describe('layers around fixed nodes', () => {
  it('moves a node off the fixed node it would sit on, along its layer', async () => {
    const graph = graphOf({ movers: 3, fixed: [[0, 0]], edges: [0, 1, 1, 2] })
    const options = { nodeSpacing: 12, layerSpacing: 40 }
    expect([...(await run(graph, options))]).toEqual([0, -60, 32, 0, 0, 60, 0, 0])
    expect([...(await run(graph, { ...options, direction: 'right' }))]).toEqual([
      -60, 0, 0, 32, 60, 0, 0, 0,
    ])
  })

  it('splits a layer around a fixed node where the nodes move the least', async () => {
    const graph = graphOf({ movers: 5, fixed: [[8, 0]] })
    const xy = await run(graph, { rank: () => 0, nodeSpacing: 10 })
    expect([0, 1, 2, 3, 4].map((index) => Math.round(xy[index * 2] ?? 0))).toEqual([
      -82, -52, -22, 38, 68,
    ])
  })

  it('counts a box with its own width and height', async () => {
    const wide = (index: number) => (index === 0 ? ([10, 10] as const) : ([60, 5] as const))
    const beside = graphOf({ movers: 1, fixed: [[30, 0]], size: wide, boxes: true })
    const below = graphOf({ movers: 1, fixed: [[30, 24]], size: wide, boxes: true })
    expect([...(await run(beside, { nodeSpacing: 8 }))].slice(0, 2)).toEqual([-48, 0])
    expect([...(await run(below, { nodeSpacing: 8 }))].slice(0, 2)).toEqual([0, 0])
    expect([...(await run(beside, { nodeSpacing: 8, direction: 'right' }))].slice(0, 2)).toEqual([
      0, 23,
    ])
  })

  it('keeps the nodes off the fixed ones, on their layer and in order, on random graphs', async () => {
    const failures: string[] = []
    let moved = 0
    for (let seed = 1; seed <= 300; seed++) {
      const direction = directions[seed % 4] ?? 'down'
      const nodeSpacing = (seed % 5) * 6
      const graph = sampleOf(seed)
      const options: LayersOptions = {
        direction,
        nodeSpacing,
        layerSpacing: 10 + (seed % 7) * 8,
        rank: seed % 3 === 0 ? (item) => (item as { level: number }).level : undefined,
      }
      const before = await run(withoutFixed(graph), options)
      const after = await run(graph, options)
      const close = tooClose(graph, before, nodeSpacing + 2 * rounding).length
      if (close > 0) moved++
      const found = [
        ...tooClose(graph, after, nodeSpacing),
        ...disorder(graph, before, after, direction, nodeSpacing),
      ]
      if (close === 0 && before.some((value, at) => value !== after[at])) found.push('moved')
      if (found.length > 0) failures.push(`seed ${seed} ${direction}: ${found.join(', ')}`)
    }
    expect(failures).toEqual([])
    expect(moved).toBeGreaterThan(100)
  })

  it('gives the same places whatever the indices of the nodes', async () => {
    for (let seed = 1; seed <= 40; seed++) {
      const dense = await run(sampleOf(seed), { nodeSpacing: 12 })
      const sparse = await run(sampleOf(seed, 2), { nodeSpacing: 12 })
      const picked = sparse.filter((_, at) => Math.floor(at / 2) % 3 === 2)
      expect(picked).toEqual(dense)
    }
  })

  it('spreads a wide layer through many fixed nodes', async () => {
    const next = random(9)
    const fixed = Array.from({ length: 1500 }, () => [(next() - 0.5) * 60_000, next() * 8] as const)
    const graph = graphOf({ movers: 1500, fixed })
    const options = { rank: () => 0, nodeSpacing: 6 }
    const before = await run(withoutFixed(graph), options)
    const after = await run(graph, options)
    expect(tooClose(graph, after, 6)).toEqual([])
    expect(disorder(graph, before, after, 'down', 6)).toEqual([])
  })

  it('keeps nodes where they moved aside when nothing changes', async () => {
    for (let seed = 1; seed <= 60; seed++) {
      const graph = sampleOf(seed)
      const options = { nodeSpacing: 12, layerSpacing: 30, keepPositions: true }
      const placed = await run(graph, options)
      expect(await run({ ...graph, placed }, options)).toEqual(placed)
    }
  })

  it('moves an arriving node off a fixed one with keepPositions', async () => {
    const placed = Float32Array.from([0, 0, 0, 60, Number.NaN, Number.NaN, 30, 60])
    const graph = graphOf({ movers: 3, fixed: [[30, 60]], edges: [0, 1, 0, 2], placed })
    const options = { nodeSpacing: 10, layerSpacing: 40, keepPositions: true }
    const xy = await run(graph, options)
    expect(tooClose(graph, xy, 10)).toEqual([])
    expect([xy[1], xy[3], xy[5]]).toEqual([0, 60, 60])
  })

  it('runs on some nodes without covering the others', async () => {
    const items = Array.from({ length: 40 }, (_, id) => ({ id }))
    const links = items.slice(1).map(({ id }) => ({ id, source: (id - 1) >> 1, target: id }))
    const layout = layers({ nodeSpacing: 10, layerSpacing: 40 })
    const graph = createGraph({
      measureText: (text: string) => text.length,
      definition: defineGraph({
        marks: [
          nodes(items, { key: 'id', size: 20, units: 'world' }),
          edges(links, { key: 'id', source: 'source', target: 'target' }),
        ],
        layout,
      }),
    })
    await graph.settled()
    const keys = items.map(({ id }) => id).filter((id) => id % 3 === 0)
    await graph.layout.run(layout, { keys })
    const covered: string[] = []
    for (const a of keys) {
      for (const { id: b } of items) {
        if (b % 3 === 0) continue
        const from = graph.positions.get(a)
        const to = graph.positions.get(b)
        if (!from || !to) continue
        if (Math.hypot(from.x - to.x, from.y - to.y) < 30 - rounding) covered.push(`${a} on ${b}`)
      }
    }
    graph.destroy()
    expect(covered).toEqual([])
  })
})
