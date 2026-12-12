import { afterEach, describe, expect, it, vi } from 'vitest'
import { densityBundling } from '../bundling'
import { defineGraph } from '../define-graph'
import { exportSvg } from '../export'
import { grid } from '../layouts'
import { force } from '../layouts/force'
import { edges, nodes } from '../marks'
import { orthogonalRouting } from '../routing'
import { LoadingSource } from '../testing/loading-source'
import { createGraph } from './index'

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

const count = 160

function sample(): { items: { id: string }[]; links: Link[] } {
  const items = Array.from({ length: count }, (_, at) => ({ id: `n${at}` }))
  const links: Link[] = []
  for (let at = 1; at < count; at++) {
    links.push({ id: `t${at}`, from: `n${Math.floor(at / 3)}`, to: `n${at}` })
    if (at % 5 === 0) links.push({ id: `x${at}`, from: `n${at}`, to: `n${(at * 7) % count}` })
  }
  return { items, links }
}

async function lay(routed: boolean): Promise<{ text: string; timers: number }> {
  const { items, links } = sample()
  const timer = vi.spyOn(globalThis, 'setTimeout')
  const graph = createGraph({
    definition: defineGraph({
      marks: [
        nodes(items, { label: (item) => item.id }),
        edges(links, { source: (link) => link.from, target: (link) => link.to }),
      ],
      layout: force({ engine: 'cpu' }),
      ...(routed
        ? { routing: orthogonalRouting(), bridges: true }
        : { bundling: densityBundling() }),
    }),
  })
  await graph.settled()
  const timers = timer.mock.calls.length
  const positions = [...graph.positions.snapshot()].map(
    ([key, point]) => `${key}:${point.x},${point.y}`,
  )
  const svg = await exportSvg(graph, {})
  graph.destroy()
  timer.mockRestore()
  return { text: `${positions.join(';')}${svg}`, timers }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a graph without a page in a hidden tab or a worker', () => {
  for (const routed of [false, true]) {
    it(`lays out ${routed ? 'and routes' : 'and bundles'} the same graph through messages`, async () => {
      const timed = await lay(routed)
      vi.stubGlobal('process', Object.create(process, { versions: { value: {} } }))
      vi.stubGlobal('document', { hidden: true })
      const chained = await lay(routed)
      expect(chained.text).toBe(timed.text)
      expect(chained.timers).toBeLessThan(timed.timers)
    })
  }

  it('does not flood the event loop while the graph waits for a source', async () => {
    vi.stubGlobal('process', Object.create(process, { versions: { value: {} } }))
    vi.stubGlobal('document', { hidden: true })
    const post = vi.spyOn(MessagePort.prototype, 'postMessage')
    const source = new LoadingSource<{ readonly id: string }>()
    const graph = createGraph({
      definition: defineGraph({ marks: [nodes(source)], layout: grid(), waitForData: true }),
    })
    const settled = graph.settled().catch(() => {})
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(post.mock.calls.length).toBeLessThan(10)
    graph.destroy()
    await settled
  })
})
