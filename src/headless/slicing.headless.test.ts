import { describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { createGraphCore } from '../host/graph-core'
import type { GraphCore } from '../host/graph-instance'
import { grid, layers } from '../layouts'
import { force } from '../layouts/force'
import { edges, nodes } from '../marks'
import type { Layout } from '../types'
import { defaultSize, headlessPage, noneSurface, timerClock } from './page'
import { sansTextWidth } from './text-estimate'
import { ScriptTheme } from './theme'

interface Item {
  readonly id: string
  readonly weight: number
  readonly parent: string | undefined
}

interface Link {
  readonly id: string
  readonly source: string
  readonly target: string
}

interface Case {
  readonly seed: number
  readonly count: number
  readonly groups: number
  readonly nested: boolean
  readonly layout: () => Layout
  readonly inner: (() => Layout) | null
}

function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0
    return state / 2 ** 32
  }
}

function sample({ seed, count, groups, nested }: Case): { items: Item[]; links: Link[] } {
  const draw = random(seed)
  const items: Item[] = []
  for (let at = 0; at < count; at++) {
    let parent: string | undefined
    if (at < groups) {
      parent = nested && at > 1 ? `n${Math.floor(draw() * Math.min(at, 2))}` : undefined
    } else if (groups > 0 && draw() < 0.85) {
      parent = `n${Math.floor(draw() * groups)}`
    }
    items.push({ id: `n${at}`, weight: 1 + Math.floor(draw() * 9), parent })
  }
  const links: Link[] = []
  for (let at = 1; at < count; at++) {
    links.push({ id: `t${at}`, source: `n${Math.floor(draw() * at)}`, target: `n${at}` })
    if (draw() < 0.5) {
      links.push({ id: `x${at}`, source: `n${at}`, target: `n${Math.floor(draw() * count)}` })
    }
  }
  return { items, links }
}

function graphOf(test: Case, slice: number): GraphCore {
  const { items, links } = sample(test)
  const inner = test.inner
  const definition = defineGraph({
    marks: [
      nodes(items, {
        label: (item) => item.id,
        size: (item) => item.weight,
        parent: (item) => item.parent,
        ...(inner ? { container: { layout: inner() } } : {}),
      }),
      edges(links, { source: (link) => link.source, target: (link) => link.target }),
    ],
    layout: test.layout(),
  })
  const colors = new ScriptTheme(undefined)
  const textWidths = { width: sansTextWidth, setFont: () => false, reload: () => false }
  return createGraphCore(
    { definition },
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

async function settledOf(test: Case, slice: number, rest = 0): Promise<string> {
  const graph = graphOf(test, slice)
  await graph.settled()
  if (rest > 0) {
    await new Promise((resolve) => setTimeout(resolve, rest))
    await graph.settled()
  }
  const placed = [...graph.positions.snapshot()].map(([key, { x, y }]) => `${key}:${x},${y}`)
  const { x, y, zoom } = graph.view.get()
  graph.destroy()
  return `${placed.join(';')}|${x},${y},${zoom}`
}

const slices = [0, 1, 2, 8, 50, Number.POSITIVE_INFINITY]

const cases: Record<string, Case> = {
  'force over flat groups': {
    seed: 6,
    count: 160,
    groups: 10,
    nested: false,
    layout: () => force({ engine: 'cpu' }),
    inner: null,
  },
  'force over nested groups': {
    seed: 11,
    count: 160,
    groups: 12,
    nested: true,
    layout: () => force({ engine: 'cpu' }),
    inner: null,
  },
  'force around groups laid out by grid': {
    seed: 7,
    count: 140,
    groups: 8,
    nested: false,
    layout: () => force({ engine: 'cpu' }),
    inner: () => grid(),
  },
  'force inside nested groups': {
    seed: 21,
    count: 140,
    groups: 9,
    nested: true,
    layout: () => force({ engine: 'cpu' }),
    inner: () => force({ engine: 'cpu' }),
  },
  'layers over nested groups': {
    seed: 4,
    count: 120,
    groups: 8,
    nested: true,
    layout: () => layers(),
    inner: null,
  },
  'force without groups': {
    seed: 1,
    count: 160,
    groups: 0,
    nested: false,
    layout: () => force({ engine: 'cpu' }),
    inner: null,
  },
}

describe('layouts cut into slices', () => {
  for (const [name, test] of Object.entries(cases)) {
    it(`gives the same positions and view whatever the slice for ${name}`, async () => {
      const results: string[] = []
      for (const slice of slices) results.push(await settledOf(test, slice))
      let different = 0
      for (const result of results) if (result !== results[0]) different++
      expect(different).toBe(0)
    }, 30_000)
  }

  it('leaves nothing for a later frame once settled', async () => {
    for (const test of Object.values(cases)) {
      expect(await settledOf(test, 0)).toBe(await settledOf(test, 0, 100))
    }
  }, 30_000)
})
