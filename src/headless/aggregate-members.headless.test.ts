import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { exportDrawio, exportSvg } from '../export'
import { edges, nodes } from '../marks'
import type { AggregateEdge } from '../types'
import { createGraph } from './index'

type Link = { id: string; from: string; to: string; time: { start: number; end: number } }

const items = [
  { id: 'a', x: 0, y: 0 },
  { id: 'b', x: 300, y: 0 },
]

const links: Link[] = [
  { id: 'e1', from: 'a', to: 'b', time: { start: 0, end: 10 } },
  { id: 'e2', from: 'a', to: 'b', time: { start: 20, end: 30 } },
  { id: 'e3', from: 'a', to: 'b', time: { start: 40, end: 50 } },
]

function graphAt(start: number, end: number) {
  return createGraph({
    definition: defineGraph({
      marks: [
        nodes(items, { x: 'x', y: 'y' }),
        edges(links, {
          source: 'from',
          target: 'to',
          time: 'time',
          merge: true,
          aggregateMembers: 'window',
          aggregate: { label: (aggregate: AggregateEdge<Link>) => `${aggregate.count} links` },
        }),
      ],
    }),
    time: { start, end },
  })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('aggregateMembers in an export', () => {
  it('exports the merged edges of the view and warns once for another window', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const graph = graphAt(0, 25)
    await graph.settled()
    expect(await exportSvg(graph)).toContain('2 links')
    expect(await exportSvg(graph, { window: { start: 0, end: 25 } })).toContain('2 links')
    expect(warn).not.toHaveBeenCalled()
    expect(await exportSvg(graph, { window: { start: 0, end: 50 } })).toContain('2 links')
    await exportDrawio(graph, { window: { start: 40, end: 50 } })
    expect(warn).toHaveBeenCalledTimes(1)
    graph.destroy()
  })

  it('hides in an export an aggregated edge with no edge in its window', async () => {
    const graph = graphAt(0, 25)
    await graph.settled()
    expect(await exportSvg(graph, { window: { start: 12, end: 15 } })).not.toContain('links')
    graph.destroy()
  })
})
