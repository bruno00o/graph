import { describe, expect, it } from 'vitest'
import type { Key, LayoutGraph } from '../../types'
import { components, distinctEdges } from './adjacency'
import { acyclicRanks } from './cycles'
import { type LayersOptions, layers } from './index'
import { layerNodes } from './ranks'

interface EdgeItem {
  readonly span?: number
  readonly weight?: number
  readonly counted?: boolean
}

interface Shape {
  readonly count: number
  readonly edges?: readonly number[]
  readonly edgeData?: readonly (EdgeItem | undefined)[]
  readonly radius?: number
}

function graphOf({ count, edges = [], edgeData = [], radius = 5 }: Shape): LayoutGraph {
  const keys: Key[] = Array.from({ length: count }, (_, index) => `n${index}`)
  return {
    capacity: count,
    alive: new Uint8Array(count).fill(1),
    movable: new Uint8Array(count).fill(1),
    xy: new Float32Array(count * 2),
    radius: new Float32Array(count).fill(radius),
    edges: Uint32Array.from(edges),
    keys,
    datum: () => undefined,
    edgeDatum: (edge) => edgeData[edge],
  }
}

function run<E>(graph: LayoutGraph, options: LayersOptions<unknown, E>): Promise<Float32Array> {
  return new Promise((resolve) =>
    layers<unknown, E>(options).start(graph, { progress: () => {}, end: resolve }),
  )
}

function point(xy: Float32Array, index: number): [number, number] {
  return [xy[index * 2] ?? Number.NaN, xy[index * 2 + 1] ?? Number.NaN]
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

interface Prepared {
  readonly count: number
  readonly from: Int32Array
  readonly to: Int32Array
  readonly spans: Int32Array
  readonly successors: ReturnType<typeof distinctEdges>
  readonly topological: Int32Array
  readonly component: Int32Array
  readonly layer: Int32Array
}

function prepare(
  count: number,
  extra: number,
  seed: number,
  cyclic: boolean,
  maxSpan: number,
  weightOf: (next: () => number) => number,
): Prepared {
  const next = random(seed)
  const from: number[] = []
  const to: number[] = []
  for (let node = 1; node < count; node++) {
    from.push(Math.floor(next() * node))
    to.push(node)
  }
  for (let k = 0; k < extra; k++) {
    const a = Math.floor(next() * count)
    const b = Math.floor(next() * count)
    if (a === b) continue
    from.push(cyclic ? a : Math.min(a, b))
    to.push(cyclic ? b : Math.max(a, b))
  }
  const spans = Int32Array.from({ length: from.length }, () => Math.floor(next() * (maxSpan + 1)))
  const weights = Float64Array.from({ length: from.length }, () => weightOf(next))
  const tails = Int32Array.from(from)
  const heads = Int32Array.from(to)
  const rank = acyclicRanks(count, tails, heads, new Int32Array(0), new Int32Array(0), weights)
  for (let edge = 0; edge < tails.length; edge++) {
    if ((rank[tails[edge] ?? 0] ?? 0) > (rank[heads[edge] ?? 0] ?? 0)) {
      const swap = tails[edge] ?? 0
      tails[edge] = heads[edge] ?? 0
      heads[edge] = swap
    }
  }
  const successors = distinctEdges(count, tails, heads, tails.length, spans, weights)
  const topological = new Int32Array(count)
  for (let node = 0; node < count; node++) topological[rank[node] ?? 0] = node
  const component = components(count, successors)
  const layer = layerNodes(
    count,
    successors,
    topological,
    component,
    new Uint8Array(count),
    new Uint8Array(0),
    successors.spans,
    successors.weights,
  )
  return { count, from: tails, to: heads, spans, successors, topological, component, layer }
}

function costOf(prepared: Prepared, layer: Int32Array): number {
  const { successors } = prepared
  let total = 0
  for (let node = 0; node + 1 < successors.start.length; node++) {
    for (let k = successors.start[node] ?? 0; k < (successors.start[node + 1] ?? 0); k++) {
      const target = successors.items[k] ?? 0
      const weight = successors.weights?.[k] ?? 1
      total += weight * ((layer[target] ?? 0) - (layer[node] ?? 0))
    }
  }
  return total
}

function bestCost(prepared: Prepared, maxLayer: number): number {
  const { count, successors, topological } = prepared
  const spans = successors.spans ?? new Int32Array(successors.items.length).fill(1)
  const weights = successors.weights ?? new Float64Array(successors.items.length).fill(1)
  const incoming: [number, number, number][][] = Array.from({ length: count }, () => [])
  for (let node = 0; node < count; node++) {
    for (let k = successors.start[node] ?? 0; k < (successors.start[node + 1] ?? 0); k++) {
      const target = successors.items[k] ?? 0
      ;(incoming[target] ?? []).push([node, spans[k] ?? 1, weights[k] ?? 1])
    }
  }
  const layer = new Int32Array(count).fill(-1)
  let best = Number.POSITIVE_INFINITY
  const visit = (at: number, spent: number) => {
    if (spent >= best) return
    if (at === count) {
      best = Math.min(best, spent)
      return
    }
    const node = topological[at] ?? 0
    let low = 0
    for (const [source, span] of incoming[node] ?? []) {
      if ((layer[source] ?? -1) < 0) continue
      low = Math.max(low, (layer[source] ?? 0) + span)
    }
    for (let value = low; value <= maxLayer; value++) {
      layer[node] = value
      let added = 0
      for (const [source, , weight] of incoming[node] ?? []) {
        if ((layer[source] ?? -1) >= 0) added += weight * (value - (layer[source] ?? 0))
      }
      visit(at + 1, spent + added)
    }
    layer[node] = -1
  }
  visit(0, 0)
  return best
}

describe('edge constraints of layers', () => {
  it('keeps every counted edge at least its span of layers apart, with random spans and weights', () => {
    let violations = 0
    for (let trial = 0; trial < 60; trial++) {
      const count = 20 + ((trial * 37) % 180)
      const extra = Math.floor(count * (0.2 + (trial % 5) * 0.3))
      const cyclic = trial % 3 === 0
      const maxSpan = trial % 2 === 0 ? 1 : 3
      const fractional = trial % 4 === 3
      const prepared = prepare(count, extra, 100 + trial, cyclic, maxSpan, (next) =>
        fractional ? Math.floor(next() * 8) / 2 : Math.floor(next() * 5),
      )
      for (let edge = 0; edge < prepared.from.length; edge++) {
        const gap =
          (prepared.layer[prepared.to[edge] ?? 0] ?? 0) -
          (prepared.layer[prepared.from[edge] ?? 0] ?? 0)
        if (gap < (prepared.spans[edge] ?? 1)) violations++
      }
    }
    expect(violations).toBe(0)
  })

  it('minimizes the weighted total length on small graphs, against an exhaustive search', () => {
    let mismatches = 0
    for (let trial = 0; trial < 8; trial++) {
      const count = 5 + (trial % 3)
      const extra = 3 + trial
      const prepared = prepare(count, extra, 900 + trial, trial % 2 === 0, 2, (next) =>
        Math.floor(next() * 4),
      )
      const best = bestCost(prepared, 2 * (count - 1) + 1)
      if (costOf(prepared, prepared.layer) !== best) mismatches++
    }
    expect(mismatches).toBe(0)
  })

  it('leaves an edge out of the layer assignment with edgeLayers false, even when it closes a cycle', async () => {
    const graph = graphOf({
      count: 3,
      edges: [0, 1, 1, 2, 2, 1],
      edgeData: [{}, {}, { counted: false }],
    })
    const xy = await run<EdgeItem>(graph, { edgeLayers: (edge) => edge.counted !== false })
    const [y0, y1, y2] = [point(xy, 0)[1], point(xy, 1)[1], point(xy, 2)[1]]
    expect(y0).toBeLessThan(y1)
    expect(y1).toBeLessThan(y2)
  })

  it('turns the edges out of a last node around', async () => {
    const graph = graphOf({ count: 3, edges: [0, 1, 1, 2] })
    const xy = await run(graph, { last: 'n1' })
    const [y0, y1, y2] = [point(xy, 0)[1], point(xy, 1)[1], point(xy, 2)[1]]
    expect(y1).toBeGreaterThan(y0)
    expect(y1).toBeGreaterThan(y2)
  })

  it('takes a list of keys for last', async () => {
    const graph = graphOf({ count: 4, edges: [0, 1, 1, 2, 2, 3] })
    const fromSet = await run(graph, { last: new Set(['n3']) })
    const fromList = await run(graph, { last: ['n3'] })
    expect(Array.from(fromList)).toEqual(Array.from(fromSet))
    expect(point(fromSet, 3)[1]).toBeGreaterThan(point(fromSet, 0)[1])
  })

  it('puts a node that is both root and last on the first layer', async () => {
    const graph = graphOf({ count: 2, edges: [0, 1] })
    const xy = await run(graph, { root: 'n0', last: 'n0' })
    expect(point(xy, 0)[1]).toBeLessThan(point(xy, 1)[1])
  })

  it('lets an edge with span 0 share the layer of its source', async () => {
    const graph = graphOf({ count: 2, edges: [0, 1], edgeData: [{ span: 0 }] })
    const xy = await run<EdgeItem>(graph, { edgeSpan: 'span' })
    expect(point(xy, 1)[1]).toBe(point(xy, 0)[1])
  })

  it('spans several layers with edgeSpan', async () => {
    const graph = graphOf({ count: 2, edges: [0, 1], edgeData: [{ span: 3 }] })
    const plain = await run<EdgeItem>(graph, {})
    const spanned = await run<EdgeItem>(graph, { edgeSpan: 'span' })
    const gapPlain = point(plain, 1)[1] - point(plain, 0)[1]
    const gapSpanned = point(spanned, 1)[1] - point(spanned, 0)[1]
    expect(gapSpanned).toBeGreaterThan(gapPlain * 2)
  })

  it('falls back to one layer for spans that are negative, fractional or not finite', async () => {
    for (const span of [-2, 1.5, Number.POSITIVE_INFINITY, Number.NaN]) {
      const graph = graphOf({ count: 2, edges: [0, 1], edgeData: [{ span }] })
      const xy = await run<EdgeItem>(graph, { edgeSpan: 'span' })
      expect(point(xy, 1)[1]).toBeGreaterThan(point(xy, 0)[1])
    }
  })

  it('lets a weight of 0 free its edge from the pull without relaxing its span', async () => {
    const graph = graphOf({
      count: 3,
      edges: [0, 1, 1, 2, 0, 2],
      edgeData: [{ weight: 5 }, { weight: 0 }, { span: 3 }],
    })
    const xy = await run<EdgeItem>(graph, { edgeSpan: 'span', edgeWeight: 'weight' })
    const [y0, y1, y2] = [point(xy, 0)[1], point(xy, 1)[1], point(xy, 2)[1]]
    expect(y0).toBeLessThan(y1)
    expect(y1).toBeLessThan(y2)
    expect(y2 - y1).toBeGreaterThan(y1 - y0)
  })

  it('falls back to a weight of 1 for negative or non-finite weights', async () => {
    for (const weight of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const graph = graphOf({
        count: 3,
        edges: [0, 1, 1, 2, 0, 2],
        edgeData: [{ weight }, { weight }, { span: 3 }],
      })
      const xy = await run<EdgeItem>(graph, { edgeSpan: 'span', edgeWeight: 'weight' })
      expect(point(xy, 2)[1]).toBeGreaterThan(point(xy, 1)[1])
      expect(point(xy, 1)[1]).toBeGreaterThan(point(xy, 0)[1])
    }
  })

  it('keeps heavy edges straighter in the order and the placement', async () => {
    const edges = [1, 2, 1, 3, 0, 3]
    const heavy = graphOf({ count: 4, edges, edgeData: [{}, {}, { weight: 20 }] })
    const plain = graphOf({ count: 4, edges })
    const xyHeavy = await run<EdgeItem>(heavy, { edgeWeight: 'weight' })
    const xyPlain = await run(plain, {})
    const lean = (xy: Float32Array) => Math.abs(point(xy, 3)[0] - point(xy, 0)[0])
    expect(lean(xyHeavy)).toBeLessThan(lean(xyPlain))
  })

  it('ignores edgeSpan, edgeLayers and last when rank gives the layers', async () => {
    const tiers = [0, 1, 2]
    const graph = {
      ...graphOf({
        count: 3,
        edges: [0, 1, 1, 2],
        edgeData: [{ span: 5 }, { counted: false }],
      }),
      datum: (index: number) => ({ tier: tiers[index] ?? 0 }),
    }
    const xy = await run<EdgeItem>(graph, {
      rank: (item: unknown) => (item as { tier: number }).tier,
      edgeSpan: 'span',
      edgeLayers: (edge) => edge.counted !== false,
      last: 'n2',
    })
    const [y0, y1, y2] = [point(xy, 0)[1], point(xy, 1)[1], point(xy, 2)[1]]
    expect(y0).toBeLessThan(y1)
    expect(y1).toBeLessThan(y2)
    expect(y2 - y1).toBe(y1 - y0)
  })

  it('keeps every node on its layer when all the edges on one side of it weigh 0', async () => {
    const graph = graphOf({
      count: 5,
      radius: 0,
      edges: [0, 1, 0, 2, 1, 3, 0, 4, 3, 0],
      edgeData: [
        { span: 2, weight: 0 },
        { span: 2, weight: 1 },
        { span: 0, weight: 1 },
        { span: 3, weight: 1 },
        { weight: 0, counted: false },
      ],
    })
    const xy = await run<EdgeItem>(graph, {
      layerSpacing: 10,
      edgeSpan: 'span',
      edgeWeight: 'weight',
      edgeLayers: 'counted',
    })
    const layer = (index: number) => (point(xy, index)[1] - point(xy, 0)[1]) / 10
    expect([0, 1, 2, 3, 4].map(layer)).toEqual([0, 2, 2, 2, 3])
  })

  it('keeps the two ends of an edge with span 0 in one component', async () => {
    const graph = graphOf({
      count: 3,
      radius: 0,
      edges: [0, 1, 1, 2],
      edgeData: [{ span: 2 }, { span: 0 }],
    })
    const xy = await run<EdgeItem>(graph, { layerSpacing: 10, edgeSpan: 'span' })
    expect(point(xy, 2)[1]).toBe(point(xy, 1)[1])
    expect(point(xy, 1)[1] - point(xy, 0)[1]).toBeCloseTo(20, 3)
  })

  it('finds the least weighted length with weights that are not integers', async () => {
    const graph = graphOf({
      count: 3,
      radius: 0,
      edges: [0, 1, 1, 2, 0, 2],
      edgeData: [
        { span: 1, weight: 3.9 },
        { span: 2, weight: 1.29 },
        { span: 3, weight: 2.24 },
      ],
    })
    const xy = await run<EdgeItem>(graph, {
      layerSpacing: 10,
      edgeSpan: 'span',
      edgeWeight: 'weight',
    })
    expect(point(xy, 2)[1] - point(xy, 0)[1]).toBeCloseTo(30, 3)
  })

  it('puts a last node reached only by an edge out of the layer assignment on the last layer', async () => {
    const graph = graphOf({
      count: 3,
      radius: 0,
      edges: [0, 1, 1, 2],
      edgeData: [{}, { counted: false }],
    })
    const xy = await run<EdgeItem>(graph, {
      layerSpacing: 10,
      edgeLayers: 'counted',
      last: 'n2',
    })
    expect(point(xy, 2)[1]).toBe(point(xy, 1)[1])
    expect(point(xy, 1)[1]).toBeGreaterThan(point(xy, 0)[1])
  })

  it('types its edge options', () => {
    layers<{ tier: number }, { span: number; name: string }>({
      edgeSpan: 'span',
      edgeWeight: 'span',
      edgeLayers: (edge) => edge.name.length > 0,
    })
    layers({ last: 'a' })
    layers({ last: ['a', 2] })
    layers({ last: new Set(['a']) })
    // @ts-expect-error
    layers<{ tier: number }, { span: number; name: string }>({ edgeSpan: 'name' })
    // @ts-expect-error
    layers<{ tier: number }, { span: number; name: string }>({ edgeWeight: 'name' })
    // @ts-expect-error
    layers({ last: {} })
  })
})
