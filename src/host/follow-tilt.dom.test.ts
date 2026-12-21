import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { followState } from '../core/follow'
import { viewProjection } from '../core/view'
import { defineGraph } from '../define-graph'
import { exportSvg } from '../export'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom, settleFrames } from '../testing/dom'
import { stackedLayers } from '../tilt'
import type { Point, View } from '../types'
import { internalsOf } from './internals'
import { createGraphHost, type GraphInstance } from './mount-graph'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly over?: readonly string[]
}

const viewport = { width: 800, height: 600 }
const pitch = 0.6
const flat: View = { x: 200, y: 150, zoom: 1 }
const tilted: View = { ...flat, yaw: 0, pitch }
const top = 100

const low: Item[] = [
  { id: 'a', x: 0, y: 0 },
  { id: 'c', x: 400, y: 300 },
  { id: 'd', x: 0, y: 300 },
]
const high: Item[] = [{ id: 'b', x: 400, y: 0 }]
const carriers: Link[] = [
  { id: 'ab', from: 'a', to: 'b' },
  { id: 'bc', from: 'b', to: 'c' },
  { id: 'ad', from: 'a', to: 'd' },
  { id: 'dc', from: 'd', to: 'c' },
]
const over: Link = { id: 'over', from: 'a', to: 'c', over: ['ab', 'bc'] }
const plane: Link = { id: 'plane', from: 'a', to: 'c', over: ['ad', 'dc'] }

interface Setup {
  readonly lines: readonly Link[]
  readonly heights?: Readonly<Record<string, number>>
  readonly low?: readonly Item[]
  readonly high?: readonly Item[]
  readonly lane?: boolean
}

function definition({ lines, heights, lane, ...given }: Setup) {
  return defineGraph({
    transitions: { positions: 0, layout: 0 },
    marks: [
      edges<Link>(carriers, { source: 'from', target: 'to', layer: 'low' }),
      edges<Link>(lines, {
        source: 'from',
        target: 'to',
        follow: 'over',
        width: 2,
        ...(lane ? { followLane: { gap: 12 } } : {}),
      }),
      nodes<Item>(given.low ?? low, { x: 'x', y: 'y', size: 6, layer: 'low' }),
      nodes<Item>(given.high ?? high, { x: 'x', y: 'y', size: 6, layer: 'high' }),
    ],
    tilt: stackedLayers({ heights: heights ?? { low: 0, high: top }, maxPitch: pitch }),
  })
}

let dom: FakeDom
const mounted: GraphInstance[] = []

function mount(setup: Setup, view = flat): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    { definition: definition(setup), ariaLabel: 'graph', initialView: view },
    fakeRenderer,
  )
  mounted.push(graph)
  return graph
}

async function settled(setup: Setup, view = flat): Promise<GraphInstance> {
  const graph = mount(setup, view)
  await vi.waitFor(() => {
    dom.flushFrames()
    expect(followState.create).not.toBeNull()
  })
  await settleFrames(graph, dom.flushFrames)
  return graph
}

function at(graph: GraphInstance, point: Point, height = 0) {
  const screen = viewProjection(graph.view.get(), viewport).screen(point, { x: 0, y: 0 }, height)
  return graph.pick(screen)?.key
}

function onChord(graph: GraphInstance): unknown {
  return at(graph, { x: 200, y: 150 })
}

function shape(graph: GraphInstance, key: string): string {
  const { scene, indexOf } = internalsOf(graph, 'test')
  const index = indexOf('edges', key)
  const store = scene.edges.waypoints
  const count = store?.count[index] ?? 0
  const first = store?.start[index] ?? 0
  return [...(store?.points.subarray(first * 2, (first + count) * 2) ?? [])].join(',')
}

function crossings(graph: GraphInstance): string[] {
  const { scene } = internalsOf(graph, 'test')
  const found: string[] = []
  scene.edges.waypoints?.crossing.forEach((value, index) => {
    if (value === 1) found.push(String(scene.edges.keys[index]))
  })
  return found.sort()
}

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  for (const graph of mounted.splice(0)) graph.destroy()
  vi.restoreAllMocks()
  dom.restore()
})

describe('followed edges across layers under tilt', () => {
  it('straightens a chain that spans heights, and bends it again on a flat view', async () => {
    const graph = await settled({ lines: [over] })
    const chain = shape(graph, 'over')
    expect(onChord(graph)).toBeUndefined()
    graph.view.set(tilted, { duration: 0 })
    expect(onChord(graph)).toBe('over')
    dom.flushFrames()
    expect(onChord(graph)).toBe('over')
    for (const height of [0, top / 2, top]) {
      expect(at(graph, { x: 385, y: 15 }, height)).not.toBe('over')
      expect(at(graph, { x: 200, y: 0 }, height)).not.toBe('over')
    }
    expect(shape(graph, 'over')).toBe(chain)
    graph.view.set(flat, { duration: 0 })
    expect(onChord(graph)).toBeUndefined()
    dom.flushFrames()
    expect(onChord(graph)).toBeUndefined()
    expect(shape(graph, 'over')).toBe(chain)
  })

  it('keeps a chain on one plane bent, whatever the names of its layers', async () => {
    const same = await settled({ lines: [plane] }, tilted)
    expect(onChord(same)).toBeUndefined()
    expect(crossings(same)).toEqual([])
    const level = await settled({ lines: [over], heights: { low: 40, high: 40 } }, tilted)
    expect(at(level, { x: 200, y: 150 }, 40)).toBeUndefined()
    expect(crossings(level)).toEqual([])
  })

  it('keeps the chain while the view only turns', async () => {
    const graph = await settled({ lines: [over] })
    graph.view.set(tilted, { duration: 0 })
    dom.flushFrames()
    graph.view.set({ ...flat, yaw: 0.4 }, { duration: 0 })
    dom.flushFrames()
    expect(onChord(graph)).toBeUndefined()
  })

  it('changes with a controlled view, in the frame that applies it', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      { definition: definition({ lines: [over] }), ariaLabel: 'graph', view: flat },
      fakeRenderer,
    )
    mounted.push(graph)
    await settleFrames(graph, dom.flushFrames)
    for (const [view, key] of [
      [tilted, 'over'],
      [flat, undefined],
      [tilted, 'over'],
    ] as const) {
      graph.update({ view })
      dom.flushFrames()
      expect(onChord(graph)).toBe(key)
    }
  })

  it('moves no other line of a pack', async () => {
    const lines: Link[] = [
      { id: 'one', from: 'a', to: 'c', over: ['ad', 'dc'] },
      { id: 'two', from: 'a', to: 'b', over: ['ad', 'dc', 'bc'] },
      { id: 'three', from: 'a', to: 'c', over: ['ad', 'dc'] },
    ]
    const graph = await settled({ lines, lane: true })
    const before = lines.map(({ id }) => shape(graph, id))
    const version = internalsOf(graph, 'test').scene.edges.waypoints?.version
    graph.view.set(tilted, { duration: 0 })
    await settleFrames(graph, dom.flushFrames)
    expect(crossings(graph)).toEqual(['two'])
    expect(lines.map(({ id }) => shape(graph, id))).toEqual(before)
    expect(internalsOf(graph, 'test').scene.edges.waypoints?.version).toBe(version)
  })

  it('straightens an edge that follows a straightened one', async () => {
    const graph = await settled(
      {
        lines: [
          { id: 'again', from: 'a', to: 'c', over: ['over'] },
          over,
          { id: 'beside', from: 'a', to: 'c', over: ['plane'] },
          plane,
        ],
      },
      tilted,
    )
    expect(crossings(graph)).toEqual(['again', 'over'])
  })

  it('straightens while the first run of slices is still under way', async () => {
    await settled({ lines: [over] })
    let clock = performance.now()
    vi.spyOn(performance, 'now').mockImplementation(() => {
      clock += 6
      return clock
    })
    const lines: Link[] = Array.from({ length: 60 }, (_, k) =>
      k % 2 === 0 ? { ...over, id: `over${k}` } : { ...plane, id: `plane${k}` },
    )
    const graph = mount({ lines })
    dom.runFrames(clock)
    expect(shape(graph, 'over58')).toBe('')
    graph.view.set(tilted, { duration: 0 })
    dom.runFrames(clock)
    const wanted = lines.filter((_, k) => k % 2 === 0).map(({ id }) => id)
    expect(crossings(graph)).toEqual(wanted.sort())
    await settleFrames(graph, dom.flushFrames)
    expect(crossings(graph)).toEqual(wanted)
    expect(shape(graph, 'over58')).not.toBe('')
    expect(String(onChord(graph))).toMatch(/^over/)
  })

  it('follows new heights, a node that changes layer and new chains while tilted', async () => {
    const graph = await settled({ lines: [over, plane] }, tilted)
    expect(crossings(graph)).toEqual(['over'])
    const update = async (setup: Setup): Promise<string[]> => {
      graph.update({ definition: definition(setup) })
      dom.runFrames(performance.now())
      const now = crossings(graph)
      await settleFrames(graph, dom.flushFrames)
      expect(crossings(graph)).toEqual(now)
      return now
    }
    expect(await update({ lines: [over, plane], heights: { low: 0, high: 0 } })).toEqual([])
    expect(await update({ lines: [over, plane] })).toEqual(['over'])
    const lifted = low.filter(({ id }) => id === 'd')
    const rest = low.filter(({ id }) => id !== 'd')
    expect(await update({ lines: [over, plane], low: [...rest, ...high], high: lifted })).toEqual([
      'plane',
    ])
    expect(await update({ lines: [{ ...over, over: ['ad', 'dc'] }, plane] })).toEqual([])
    expect(await update({ lines: [{ ...over, over: [] }, plane] })).toEqual([])
  })

  it('warns once per graph, only when an edge straightens', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const told = () =>
      warn.mock.calls.filter(([message]) => String(message).includes('spans several heights'))
    const same = await settled({ lines: [plane] }, tilted)
    expect(told()).toHaveLength(0)
    same.update({ definition: definition({ lines: [plane, over] }) })
    await settleFrames(same, dom.flushFrames)
    expect(told()).toHaveLength(1)
    for (const view of [flat, tilted, flat, tilted]) {
      same.view.set(view, { duration: 0 })
      dom.flushFrames()
    }
    expect(told()).toHaveLength(1)
  })

  it('exports the chain while the live view is tilted', async () => {
    const graph = await settled({ lines: [over] })
    const options = { region: 'graph', zoom: 1, labels: 'none' } as const
    const before = await exportSvg(graph, options)
    graph.view.set(tilted, { duration: 0 })
    dom.flushFrames()
    expect(crossings(graph)).toEqual(['over'])
    expect(await exportSvg(graph, options)).toBe(before)
  })
})
