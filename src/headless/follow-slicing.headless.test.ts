import { describe, expect, it } from 'vitest'
import { followState } from '../core/follow'
import { defineGraph } from '../define-graph'
import { createGraphCore } from '../host/graph-core'
import type { GraphCore } from '../host/graph-instance'
import { internalsOf } from '../host/internals'
import { force } from '../layouts/force'
import { edges, nodes } from '../marks'
import type { Layout } from '../types'
import { createGraph } from '.'
import { defaultSize, headlessPage, noneSurface, timerClock } from './page'
import { sansTextWidth } from './text-estimate'
import { ScriptTheme } from './theme'

interface Spot {
  readonly id: string
  readonly x?: number
  readonly y?: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly over?: readonly string[]
  readonly rank?: number
}

interface Case {
  readonly seed: number
  readonly side: number
  readonly lines: number
  readonly lanes: boolean
  readonly layout: (() => Layout) | null
  readonly view?: { readonly x: number; readonly y: number; readonly zoom: number }
}

function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0
    return state / 2 ** 32
  }
}

function sample({ seed, side, lines: count, layout }: Case) {
  const draw = random(seed)
  const spots: Spot[] = []
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const id = `n${x}_${y}`
      spots.push(layout ? { id } : { id, x: x * 100 + draw() * 20, y: y * 100 + draw() * 20 })
    }
  }
  const carriers: Link[] = []
  const around = new Map<string, [string, string][]>()
  const join = (a: string, b: string): void => {
    const id = `c${carriers.length}`
    carriers.push(draw() < 0.5 ? { id, from: a, to: b } : { id, from: b, to: a })
    for (const [p, q] of [
      [a, b],
      [b, a],
    ] as const) {
      const list = around.get(p) ?? []
      list.push([id, q])
      around.set(p, list)
    }
  }
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      if (x + 1 < side) join(`n${x}_${y}`, `n${x + 1}_${y}`)
      if (y + 1 < side) join(`n${x}_${y}`, `n${x}_${y + 1}`)
    }
  }
  const lines: Link[] = []
  for (let k = 0; k < count; k++) {
    const start = (spots[Math.floor(draw() * spots.length)] as Spot).id
    let node = start
    const seen = new Set([node])
    const over: string[] = []
    const length = 2 + Math.floor(draw() * 6)
    for (let step = 0; step < length; step++) {
      const options = (around.get(node) ?? []).filter(([, other]) => !seen.has(other))
      if (options.length === 0) break
      const [carrier, other] = options[Math.floor(draw() * options.length)] as [string, string]
      over.push(carrier)
      node = other
      seen.add(node)
    }
    if (over.length === 0) continue
    lines.push({
      id: `l${k}`,
      from: start,
      to: node,
      over,
      ...(draw() < 0.4 ? { rank: Math.floor(draw() * 3) } : {}),
    })
  }
  const deep: Link[] = lines
    .slice(0, 4)
    .map((line, k) => ({ id: `d${k}`, from: line.from, to: line.to, over: [line.id] }))
  return { spots, carriers, lines, deep }
}

function graphOf(test: Case, slice: number): GraphCore {
  const { spots, carriers, lines, deep } = sample(test)
  const lane = test.lanes ? { followLane: { gap: 8, rank: (line: Link) => line.rank } } : {}
  const definition = defineGraph({
    marks: [
      edges(carriers, { source: (link) => link.from, target: (link) => link.to }),
      edges(lines, {
        source: (link) => link.from,
        target: (link) => link.to,
        follow: (link) => link.over,
        ...lane,
      }),
      edges(deep, {
        source: (link) => link.from,
        target: (link) => link.to,
        follow: (link) => link.over,
        ...lane,
      }),
      nodes(spots, {
        x: (spot) => spot.x,
        y: (spot) => spot.y,
        size: 6,
      }),
    ],
    layout: test.layout ? test.layout() : null,
  })
  const colors = new ScriptTheme(undefined)
  const textWidths = { width: sansTextWidth, setFont: () => false, reload: () => false }
  return createGraphCore(
    { definition, ...(test.view ? { initialView: test.view } : {}) },
    {
      home: noneSurface(),
      colors,
      textWidths,
      still: () => true,
      work: { slice, workers: false },
      quiet: 0,
      frames: timerClock(16),
    },
    headlessPage(null, defaultSize, colors, textWidths),
  )
}

function traced(graph: GraphCore): string {
  const store = internalsOf(graph, 'test').scene.edges.waypoints
  if (!store) return ''
  const parts: string[] = []
  for (let index = 0; index < store.capacity; index++) {
    const count = store.count[index] ?? 0
    const first = store.start[index] ?? 0
    parts.push(`${index}:${[...store.points.subarray(first * 2, (first + count) * 2)].join(',')}`)
  }
  return parts.join(';')
}

async function loaded(): Promise<void> {
  if (followState.create) return
  const warm = createGraph({
    definition: defineGraph({
      marks: [
        edges([{ id: 'c', from: 'a', to: 'b' }], { source: 'from', target: 'to' }),
        edges([{ id: 'f', from: 'a', to: 'b', over: ['c'] }], {
          source: 'from',
          target: 'to',
          follow: 'over',
        }),
        nodes([{ id: 'a' }, { id: 'b' }], { x: () => 0, y: () => 0 }),
      ],
    }),
  })
  while (!followState.create) await new Promise((resolve) => setTimeout(resolve, 5))
  warm.destroy()
}

async function rest(graph: GraphCore): Promise<void> {
  for (let round = 0; round < 2; round++) {
    await new Promise((resolve) => setTimeout(resolve, 40))
    await graph.settled()
  }
}

async function settledOf(test: Case, slice: number): Promise<string[]> {
  const graph = graphOf(test, slice)
  await rest(graph)
  const view = graph.view.get()
  const placed = [...graph.positions.snapshot()].map(([key, { x, y }]) => `${key}:${x},${y}`)
  const steps = [`${placed.join(';')}|${view.x},${view.y},${view.zoom}`, traced(graph)]
  graph.view.set({ ...view, zoom: view.zoom * 1.4 })
  await rest(graph)
  steps.push(traced(graph))
  const moved = graph.positions.get('n1_1')
  if (moved) graph.positions.set([['n1_1', { x: moved.x + 30, y: moved.y + 20 }]])
  await rest(graph)
  steps.push(traced(graph))
  graph.destroy()
  return steps
}

const slices = [0, 1, 8, 50, Number.POSITIVE_INFINITY]

const cases: Record<string, Case> = {
  'lanes at given places': { seed: 3, side: 6, lines: 40, lanes: true, layout: null },
  'lanes seen in part': {
    seed: 4,
    side: 7,
    lines: 50,
    lanes: true,
    layout: null,
    view: { x: 120, y: 120, zoom: 3 },
  },
  'lanes after a force layout': {
    seed: 8,
    side: 5,
    lines: 30,
    lanes: true,
    layout: () => force({ engine: 'cpu' }),
  },
  'plain followed edges': { seed: 5, side: 6, lines: 40, lanes: false, layout: null },
}

describe('followed edges laid out in slices', () => {
  for (const [name, test] of Object.entries(cases)) {
    it(`draws the same points whatever the slice for ${name}`, async () => {
      await loaded()
      const results: string[][] = []
      for (const slice of slices) results.push(await settledOf(test, slice))
      const first = results[0] as string[]
      let different = 0
      let empty = 0
      for (const result of results) {
        for (let step = 0; step < first.length; step++) {
          if (result[step] !== first[step]) different++
          if (step > 0 && !/\d,/.test(result[step] ?? '')) empty++
        }
      }
      expect(different).toBe(0)
      expect(empty).toBe(0)
    }, 60_000)
  }
})
