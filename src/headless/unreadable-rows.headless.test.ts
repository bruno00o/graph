import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { exportSvg } from '../export'
import { createLegend } from '../legend'
import { nodes } from '../marks'
import { createGraph } from './index'

interface Item {
  id: string
  info: { v: number } | null
}

const items: Item[] = [
  { id: 'a', info: null },
  { id: 'b', info: { v: 7 } },
  { id: 'c', info: null },
]

const readValue = () => (item: Item) => String((item.info as { v: number }).v)

let written: unknown[] = []

beforeEach(() => {
  written = []
  vi.spyOn(console, 'error').mockImplementation((error: unknown) => {
    written.push(error)
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function turn() {
  await new Promise((resolve) => setTimeout(resolve, 5))
}

describe('a function that throws on a row, without a page', () => {
  it('leaves the export to finish and writes the error once', async () => {
    const graph = createGraph({
      definition: defineGraph({ marks: [nodes(items, { label: readValue() })] }),
    })
    await graph.settled()
    const svg = await exportSvg(graph, { region: 'graph', labels: 'all' })
    await turn()
    expect(svg).toContain('>7<')
    expect(graph.count().shown.nodes).toBe(3)
    expect(written).toEqual([expect.any(TypeError)])
    graph.destroy()
  })

  it('writes the error where reportError exists and would stop the process', async () => {
    const reported = vi.fn()
    vi.stubGlobal('reportError', reported)
    const page = Object.getOwnPropertyDescriptor(globalThis, 'document')
    Reflect.deleteProperty(globalThis, 'document')
    try {
      const graph = createGraph({
        definition: defineGraph({ marks: [nodes(items, { label: readValue() })] }),
      })
      expect(graph.count().shown.nodes).toBe(3)
      graph.destroy()
    } finally {
      if (page) Object.defineProperty(globalThis, 'document', page)
    }
    expect(reported).not.toHaveBeenCalled()
    expect(written).toHaveLength(1)
  })

  it('holds for looks, initialFolded and the rules of a legend', async () => {
    const grouped = nodes(items, { parent: () => 'all' })
    const graph = createGraph({
      definition: defineGraph({
        marks: [grouped, nodes([{ id: 'all' }])],
        looks: ['live'],
      }),
      initialFolded: () => {
        throw new Error('folded')
      },
    })
    expect(graph.count().shown.nodes).toBeGreaterThan(0)
    graph.looks.set('live', {
      nodes: {
        keys: ['b'],
        look: () => {
          throw new Error('look')
        },
      },
    })
    const legend = createLegend(graph, {
      entries: [
        {
          entries: [
            {
              id: 'rule',
              label: 'Rule',
              swatch: { kind: 'nodes' },
              nodes: () => {
                throw new Error('rule')
              },
            },
          ],
        },
      ],
    })
    await graph.settled()
    await turn()
    const messages = new Set(written.map((error) => (error as Error).message))
    expect(messages).toEqual(new Set(['folded', 'look', 'rule']))
    legend.destroy()
    graph.destroy()
  })
})
