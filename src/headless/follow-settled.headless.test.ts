import { describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import type { GraphCore } from '../host/graph-instance'
import { internalsOf } from '../host/internals'
import { edges, nodes } from '../marks'
import { createGraph } from '.'

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly over?: readonly string[]
}

const spots = [
  { id: 'a', x: 0, y: 0 },
  { id: 'b', x: 400, y: 0 },
  { id: 'c', x: 400, y: 300 },
]
const carriers: Link[] = [
  { id: 'e1', from: 'a', to: 'b' },
  { id: 'e2', from: 'b', to: 'c' },
]
const followed: Link[] = [{ id: 'f', from: 'a', to: 'c', over: ['e1', 'e2'] }]

function definition(withFollow: boolean) {
  return defineGraph({
    marks: [
      edges<Link>(carriers, { source: 'from', target: 'to' }),
      edges<Link>(followed, {
        source: 'from',
        target: 'to',
        ...(withFollow ? { follow: 'over' } : {}),
      }),
      nodes(spots, { x: 'x', y: 'y', size: 6 }),
    ],
  })
}

function followedPoints(graph: GraphCore): number {
  const { scene, indexOf } = internalsOf(graph, 'test')
  const index = indexOf('edges', 'f')
  const store = scene.edges.waypoints
  return index < 0 ? 0 : (store?.count[index] ?? 0)
}

describe('settled and followed edges', () => {
  it('waits for the traces after creation', async () => {
    const graph = createGraph({ definition: definition(true) })
    await graph.settled()
    expect(followedPoints(graph)).toBeGreaterThan(0)
    graph.destroy()
  })

  it('waits for the traces after an update adds follow', async () => {
    const graph = createGraph({ definition: definition(true) })
    await graph.settled()
    graph.update({ definition: definition(false) })
    await graph.settled()
    graph.update({ definition: definition(true) })
    await graph.settled()
    expect(followedPoints(graph)).toBeGreaterThan(0)
    graph.destroy()
  })

  it('waits for the traces when the chunk is already loaded', async () => {
    const warm = createGraph({ definition: definition(true) })
    await warm.settled()
    warm.destroy()
    const graph = createGraph({ definition: definition(false) })
    await graph.settled()
    graph.update({ definition: definition(true) })
    await graph.settled()
    expect(followedPoints(graph)).toBeGreaterThan(0)
    graph.destroy()
  })
})
