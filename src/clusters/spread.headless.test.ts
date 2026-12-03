import { afterEach, describe, expect, it } from 'vitest'
import { raw } from '../core/raw'
import { defineGraph } from '../define-graph'
import { createGraph } from '../headless'
import type { GraphCore } from '../host/graph-instance'
import { internalsOf } from '../host/internals'
import { nodes } from '../marks'
import type { Key, LiveSource } from '../types'
import { createZoomClusters, type FollowedZoomClusters } from './index'

interface Place {
  readonly id: string
  readonly x: number
  readonly y: number
}

const places: Place[] = [
  ...Array.from({ length: 5 }, (_, at) => ({ id: `s${at}`, x: 10, y: 10 })),
  ...Array.from({ length: 4 }, (_, at) => ({ id: `n${at}`, x: 200 + at * 7, y: 50 })),
  { id: 'far', x: 4000, y: 10 },
]

const opened: GraphCore[] = []

afterEach(() => {
  for (const graph of opened.splice(0)) graph.destroy()
})

function open(
  clusters: FollowedZoomClusters<Place>,
  units: 'world' | 'screen',
  spread: boolean,
): GraphCore {
  const graph = createGraph({
    definition: defineGraph({
      marks: [
        nodes(clusters.nodes, {
          name: 'groups',
          x: 'x',
          y: 'y',
          units,
          size: raw(() => 16),
          minZoom: (group) => group.minZoom,
          maxZoom: (group) => group.maxZoom,
        }),
        nodes(places, {
          name: 'places',
          x: 'x',
          y: 'y',
          units,
          size: raw(() => 10),
          minZoom: clusters.minZoom,
        }),
      ],
      layout: null,
      spread: spread ? true : undefined,
    }),
  }) as unknown as GraphCore
  opened.push(graph)
  return graph
}

function count<T>(source: LiveSource<T>): () => number {
  let batches = 0
  source.subscribeChanges(() => {
    batches++
  })
  return () => batches
}

function groups(clusters: FollowedZoomClusters<Place>): string[] {
  const found = new Map<Key, { count: number; minZoom: number | null; maxZoom: number }>()
  clusters.nodes
    .subscribeChanges(
      (changes) => {
        for (const change of changes) found.set(change.key, change.value)
      },
      { includeInitialState: true },
    )
    .unsubscribe()
  return [...found.values()]
    .map((group) => `${group.count} ${group.minZoom} ${group.maxZoom}`)
    .sort()
}

const frames = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 100))

describe('createZoomClusters with spread', () => {
  for (const units of ['world', 'screen'] as const) {
    it(`groups nodes at one place as without spread, in ${units} units`, async () => {
      const plain = createZoomClusters<Place>()
      plain.follow(open(plain, units, false), { nodes: 'places' })
      await plain.settled()
      const clusters = createZoomClusters<Place>()
      const graph = open(clusters, units, true)
      clusters.follow(graph, { nodes: 'places' })
      await clusters.settled()
      expect(clusters.levels).toEqual(plain.levels)
      expect(groups(clusters)).toEqual(groups(plain))
      expect(clusters.minZoomOf('s0')).toBe(plain.minZoomOf('s0'))
      const batches = count(clusters.nodes)
      for (const zoom of [0.5, 2, 8, 32]) {
        graph.view.set({ x: 10, y: 10, zoom })
        await frames()
        await clusters.settled()
      }
      expect(batches()).toBe(0)
      expect(clusters.minZoomOf('s0')).toBe(plain.minZoomOf('s0'))
      const shown = graph.shown().nodes
      expect(['s0', 's1', 's2', 's3', 's4'].every((key) => shown.includes(key))).toBe(true)
      const drawn = graph.positions.get('s0')
      expect(drawn === undefined || (drawn.x === 10 && drawn.y === 10)).toBe(false)
    })
  }

  it('leaves a group that spread moves apart where spread draws it', async () => {
    const clusters = createZoomClusters<Place>()
    const graph = open(clusters, 'screen', true)
    const internals = internalsOf(graph, 'test')
    const drawn: number[] = []
    const left: number[] = []
    const groupIndex = (): number => {
      const found = groups(clusters).length > 0 ? clusters.minZoomOf('s0') : null
      if (found === null) return -1
      let key: Key | undefined
      clusters.nodes
        .subscribeChanges(
          (changes) => {
            for (const change of changes) if (change.value.count === 5) key = change.key
          },
          { includeInitialState: true },
        )
        .unsubscribe()
      return key === undefined ? -1 : internals.indexOf('nodes', key)
    }
    const record = (into: number[]) => () => {
      const index = groupIndex()
      if (index >= 0 && internals.spreads(index)) into.push(internals.positions.y(index))
    }
    internals.watch({ frame: record(drawn), destroy: () => {} })
    clusters.follow(graph, { nodes: 'places' })
    internals.watch({ frame: record(left), destroy: () => {} })
    await clusters.settled()
    for (const zoom of [0.5, 2, 8]) {
      graph.view.set({ x: 10, y: 10, zoom })
      await frames()
      await clusters.settled()
    }
    expect(drawn.length).toBeGreaterThan(0)
    expect(left).toEqual(drawn)
  })
})
