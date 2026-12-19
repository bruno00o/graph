import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Cubic, pointOnCubic } from '../core/edge-curve'
import { viewProjection } from '../core/view'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { shapes } from '../shapes'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { stackedLayers } from '../tilt'
import type {
  BundleGraph,
  BundleListener,
  BundlePaths,
  EdgeBundling,
  ShapeGeometry,
  View,
} from '../types'
import { internalsOf } from './internals'
import { createGraphHost, type GraphInstance } from './mount-graph'
import type { RenderInput } from './renderer'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

interface Zone {
  readonly id: string
  readonly geometry: ShapeGeometry
}

const viewport = { width: 800, height: 600 }
const pitch = 0.6
const height = 100
const flat: View = { x: 0, y: 0, zoom: 1 }
const tilted: View = { x: 0, y: 0, zoom: 1, yaw: 0, pitch }
const yawed: View = { x: 0, y: 0, zoom: 1, yaw: 0.5 }

const items: Item[] = [
  { id: 'a', x: 0, y: 0 },
  { id: 'b', x: 200, y: 0 },
  { id: 'e', x: 0, y: 200 },
  { id: 'f', x: 200, y: 200 },
]
const raised: Item[] = [
  { id: 'c', x: 0, y: 0 },
  { id: 'd', x: 200, y: 0 },
]
const links: Link[] = [
  { id: 'ab', from: 'a', to: 'b' },
  { id: 'cd', from: 'c', to: 'd' },
  { id: 'ad', from: 'a', to: 'd' },
  { id: 'ea', from: 'e', to: 'a' },
  { id: 'ef', from: 'e', to: 'f' },
  { id: 'fe', from: 'f', to: 'e' },
]

function definition() {
  return defineGraph({
    marks: [
      edges<Link>(links, { source: 'from', target: 'to' }),
      nodes<Item>(items, { x: 'x', y: 'y' }),
      nodes<Item>(raised, { x: 'x', y: 'y', layer: 'high' }),
    ],
    tilt: stackedLayers({ heights: { high: height }, maxPitch: pitch }),
  })
}

function screen(view: View, point: { x: number; y: number }, z = 0) {
  return viewProjection(view, viewport).screen(point, { x: 0, y: 0 }, z)
}

function midpoint(a: { x: number; y: number }, b: { x: number; y: number }) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

let dom: FakeDom
const mounted: GraphInstance[] = []

function mount(
  graphDefinition: ReturnType<typeof defineGraph>,
  view: View,
  densityCap: number | null = null,
): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    { definition: graphDefinition, ariaLabel: 'graph', initialView: view },
    () => ({ ...fakeRenderer(), edgeDensityCap: () => densityCap ?? 0 }),
  )
  mounted.push(graph)
  dom.flushFrames()
  return graph
}

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  for (const graph of mounted.splice(0)) graph.destroy()
  vi.restoreAllMocks()
  dom.restore()
})

describe('picking under tilt', () => {
  it('picks a node at its own height, not at the ground', () => {
    const graph = mount(definition(), tilted)
    const high = screen(tilted, { x: 0, y: 0 }, height)
    const ground = screen(tilted, { x: 0, y: 0 }, 0)
    expect(graph.pick(high)?.key).toBe('c')
    expect(graph.pick(ground)?.key).toBe('a')
  })

  it('picks plain and inter-plane edges along their screen chords', () => {
    const graph = mount(definition(), tilted)
    const low = midpoint(screen(tilted, { x: 0, y: 0 }, 0), screen(tilted, { x: 200, y: 0 }, 0))
    const high = midpoint(
      screen(tilted, { x: 0, y: 0 }, height),
      screen(tilted, { x: 200, y: 0 }, height),
    )
    const across = midpoint(
      screen(tilted, { x: 0, y: 0 }, 0),
      screen(tilted, { x: 200, y: 0 }, height),
    )
    expect(graph.pick(low)?.key).toBe('ab')
    expect(graph.pick(high)?.key).toBe('cd')
    expect(graph.pick(across)?.key).toBe('ad')
  })

  it('picks a bent edge along its screen curve', () => {
    const graph = mount(definition(), tilted)
    const internals = internalsOf(graph, 'test')
    const index = internals.indexOf('edges', 'ef')
    const bend = internals.scene.edges.bend[index] ?? 0
    expect(bend).not.toBe(0)
    const a = screen(tilted, { x: 0, y: 200 }, 0)
    const d = screen(tilted, { x: 200, y: 200 }, 0)
    const dx = d.x - a.x
    const dy = d.y - a.y
    const length = Math.hypot(dx, dy)
    const offset = 2 * bend * length
    const control = {
      x: (a.x + d.x) / 2 + (-dy / length) * offset,
      y: (a.y + d.y) / 2 + (dx / length) * offset,
    }
    const curve: Cubic = {
      ax: a.x,
      ay: a.y,
      bx: a.x + ((control.x - a.x) * 2) / 3,
      by: a.y + ((control.y - a.y) * 2) / 3,
      cx: d.x + ((control.x - d.x) * 2) / 3,
      cy: d.y + ((control.y - d.y) * 2) / 3,
      dx: d.x,
      dy: d.y,
    }
    const mid = pointOnCubic(curve, 0.5)
    const hit = graph.pick(mid)
    expect(hit?.kind).toBe('edge')
    expect(['ef', 'fe']).toContain(hit?.key)
  })

  it('keeps flat picking unchanged when the view is flat', () => {
    const graph = mount(definition(), flat)
    expect(graph.pick(screen(flat, { x: 0, y: 200 }))?.key).toBe('e')
    expect(graph.pick(screen(flat, { x: 0, y: 100 }))?.key).toBe('ea')
    expect(graph.pick(screen(flat, { x: 100, y: 100 }))).toBeNull()
  })

  it('picks nodes and edges under a yaw-only view', () => {
    const graph = mount(definition(), yawed)
    expect(graph.pick(screen(yawed, { x: 0, y: 200 }))?.key).toBe('e')
    expect(graph.pick(screen(yawed, { x: 0, y: 100 }))?.key).toBe('ea')
  })
})

describe('hidden surfaces under tilt', () => {
  const zones: Zone[] = [{ id: 'zone', geometry: { x: -100, y: 50, width: 200, height: 100 } }]

  interface GroupItem {
    readonly id: string
    readonly parent?: string
    readonly x?: number
    readonly y?: number
  }

  const groupItems: GroupItem[] = [
    { id: 'g' },
    { id: 'a', parent: 'g', x: -200, y: 0 },
    { id: 'b', parent: 'g', x: -100, y: 0 },
  ]
  const groupLinks: Link[] = [{ id: 'ab', from: 'a', to: 'b' }]

  function shaped() {
    return defineGraph({
      marks: [shapes(zones), nodes<Item>([{ id: 'a', x: 0, y: 0 }], { x: 'x', y: 'y' })],
      tilt: stackedLayers(),
    })
  }

  function grouped() {
    return defineGraph({
      marks: [
        edges<Link>(groupLinks, { source: 'from', target: 'to' }),
        nodes<GroupItem>(groupItems, { x: 'x', y: 'y', parent: 'parent' }),
      ],
      transitions: { layout: 0 },
      tilt: stackedLayers(),
    })
  }

  it('picks a shape when flat and not while tilted', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const graph = mount(shaped(), flat)
    expect(graph.pick(screen(flat, { x: 0, y: 100 }))?.key).toBe('zone')
    graph.view.set(tilted)
    dom.flushFrames()
    expect(graph.pick(screen(tilted, { x: 0, y: 100 }))).toBeNull()
  })

  it('does not pick a shape under a yaw-only view', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const graph = mount(shaped(), yawed)
    expect(graph.pick(screen(yawed, { x: 0, y: 100 }))).toBeNull()
    expect(warn).toHaveBeenCalledWith('graph: shapes are hidden while tilted')
    graph.view.set(flat)
    dom.flushFrames()
    expect(graph.pick(screen(flat, { x: 0, y: 100 }))?.key).toBe('zone')
  })

  it('does not pick a group container while tilted', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const graph = mount(grouped(), flat)
    const padding = { x: -200, y: -18 }
    expect(graph.pick(screen(flat, padding))?.key).toBe('g')
    graph.view.set(tilted)
    dom.flushFrames()
    expect(graph.pick(screen(tilted, padding))).toBeNull()
    expect(graph.pick(screen(tilted, { x: -200, y: 0 }))?.key).toBe('a')
  })
})

describe('waypoint edges under tilt', () => {
  interface ViaLink {
    readonly id: string
    readonly from: string
    readonly to: string
    readonly via: readonly (readonly [number, number])[]
  }

  function viaDefinition(links: ViaLink[], raised: Item[] = []) {
    return defineGraph({
      marks: [
        edges<ViaLink>(links, { source: 'from', target: 'to', waypoints: (link) => link.via }),
        nodes<Item>(
          [
            { id: 'a', x: 0, y: 0 },
            { id: 'b', x: 200, y: 0 },
          ],
          { x: 'x', y: 'y' },
        ),
        nodes<Item>(raised, { x: 'x', y: 'y', layer: 'high' }),
      ],
      tilt: stackedLayers({ heights: { high: height }, maxPitch: pitch }),
    })
  }

  it('picks a waypoint edge along its bends when tilted and leaves the chord free', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const graph = mount(
      viaDefinition([{ id: 'ab', from: 'a', to: 'b', via: [[100, 120]] }]),
      tilted,
    )
    expect(warn).not.toHaveBeenCalledWith('graph: waypoint edges straighten while tilted')
    expect(graph.pick(screen(tilted, { x: 100, y: 120 }, 0))?.key).toBe('ab')
    expect(graph.pick(screen(tilted, { x: 100, y: 0 }, 0))).toBeNull()
  })

  it('picks an inter-plane waypoint edge with its bends on the higher plane', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const graph = mount(
      viaDefinition(
        [{ id: 'ad', from: 'a', to: 'd', via: [[100, 60]] }],
        [{ id: 'd', x: 200, y: 0 }],
      ),
      tilted,
    )
    expect(graph.pick(screen(tilted, { x: 100, y: 60 }, height))?.key).toBe('ad')
    expect(graph.pick(screen(tilted, { x: 100, y: 60 }, 0))).toBeNull()
    const chord = midpoint(
      screen(tilted, { x: 0, y: 0 }, 0),
      screen(tilted, { x: 200, y: 0 }, height),
    )
    expect(graph.pick(chord)).toBeNull()
  })
})

describe('edge density warnings under tilt', () => {
  it('warns when the density cap would apply', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    mount(definition(), tilted, 32)
    expect(warn).toHaveBeenCalledWith('graph: the edge density cap is not applied while tilted')
  })

  it('does not warn when the density cap would not apply', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    mount(definition(), tilted, 0)
    expect(warn).not.toHaveBeenCalledWith('graph: the edge density cap is not applied while tilted')
  })
})

describe('straightened edges under tilt', () => {
  interface FakeRun {
    readonly graph: BundleGraph
    readonly listener: BundleListener
  }

  const bundleItems: Item[] = [
    { id: 'a', x: 0, y: 0 },
    { id: 'b', x: 400, y: 0 },
    { id: 'c', x: 400, y: 300 },
  ]
  const bundleLinks: Link[] = [
    { id: 'ab', from: 'a', to: 'b' },
    { id: 'bc', from: 'b', to: 'c' },
  ]

  function fakeBundling() {
    const runs: FakeRun[] = []
    const bundling: EdgeBundling = {
      name: 'fake',
      options: {},
      strength: 1,
      maxEdges: 1000,
      start(graph, listener) {
        runs.push({ graph, listener })
        return { stop: () => {} }
      },
    }
    return { bundling, runs }
  }

  function arches(graph: BundleGraph, rise: number): BundlePaths {
    const offsets = new Uint32Array(graph.edges.length + 1)
    const points: number[] = []
    graph.edges.forEach((_, at) => {
      const source = graph.ends[at * 2] ?? 0
      const target = graph.ends[at * 2 + 1] ?? 0
      const ax = graph.xy[source * 2] ?? 0
      const ay = graph.xy[source * 2 + 1] ?? 0
      const bx = graph.xy[target * 2] ?? 0
      const by = graph.xy[target * 2 + 1] ?? 0
      for (let k = 0; k <= 10; k++) {
        const u = k / 10
        points.push(ax + (bx - ax) * u, ay + (by - ay) * u + Math.sin(Math.PI * u) * rise)
      }
      offsets[at + 1] = (offsets[at] ?? 0) + 11
    })
    return { offsets, points: new Float32Array(points) }
  }

  let frame: RenderInput | null = null

  function mountBundled(bundling: EdgeBundling, view: View): GraphInstance {
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      {
        definition: defineGraph({
          marks: [
            edges<Link>(bundleLinks, { source: 'from', target: 'to' }),
            nodes<Item>(bundleItems, { x: 'x', y: 'y' }),
          ],
          bundling,
          tilt: stackedLayers(),
        }),
        ariaLabel: 'graph',
        initialView: view,
      },
      () => ({
        ...fakeRenderer(),
        sync: (next) => {
          frame = next
        },
      }),
    )
    mounted.push(graph)
    dom.flushFrames()
    return graph
  }

  function settle(): void {
    vi.advanceTimersByTime(200)
    dom.flushFrames()
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    frame = null
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('picks a bundled edge along its path when flat and along its chord when tilted', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { bundling, runs } = fakeBundling()
    const view: View = { x: 200, y: 0, zoom: 1 }
    const graph = mountBundled(bundling, view)
    settle()
    const run = runs[0]
    if (!run) throw new Error('no run')
    run.listener.end(arches(run.graph, 100))
    dom.flushFrames()
    expect(frame?.bundles?.bundled).toBeGreaterThan(0)
    const flatView = graph.view.get()
    const apex = screen(flatView, { x: 200, y: 100 })
    const chord = screen(flatView, { x: 200, y: 0 })
    expect(graph.pick(apex)?.key).toBe('ab')
    expect(graph.pick(chord)).toBeNull()
    const tiltedView: View = { ...flatView, yaw: 0, pitch }
    graph.view.set(tiltedView)
    dom.flushFrames()
    const tiltedApex = screen(tiltedView, { x: 200, y: 100 })
    const tiltedChord = screen(tiltedView, { x: 200, y: 0 })
    expect(graph.pick(tiltedChord)?.key).toBe('ab')
    expect(graph.pick(tiltedApex)).toBeNull()
  })
})
