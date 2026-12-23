import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { raw } from '../core/raw'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { EdgeRouting, RouteGraph } from '../types'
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

const items: Item[] = [
  { id: 'a', x: 0, y: 0 },
  { id: 'b', x: 400, y: 0 },
  { id: 'c', x: 400, y: 300 },
]
const links: Link[] = [
  { id: 'ab', from: 'a', to: 'b' },
  { id: 'bc', from: 'b', to: 'c' },
]
const carried: Link[] = [{ id: 'ac', from: 'a', to: 'c', over: ['ab', 'bc'] }]

class FakeFonts extends EventTarget {
  status = 'loaded'
  ready: Promise<void> = Promise.resolve()
  readonly faces: { readonly family: string; status: string }[] = [];

  [Symbol.iterator]() {
    return this.faces[Symbol.iterator]()
  }

  async load(family: string): Promise<void> {
    this.status = 'loading'
    let done = (): void => {}
    this.ready = new Promise((resolve) => {
      done = resolve
    })
    const face = { family, status: 'loading' }
    this.faces.push(face)
    this.dispatchEvent(new Event('loading'))
    face.status = 'loaded'
    this.status = 'loaded'
    done()
    await this.ready
    await Promise.resolve()
  }
}

let dom: FakeDom
let advance = 12
let routed: RouteGraph[] = []

const routing: EdgeRouting = {
  name: 'elbows',
  options: {},
  radius: 0,
  maxEdges: 100,
  start(graph, listener) {
    routed.push({ ...graph, xy: graph.xy.slice() })
    const offsets = new Uint32Array(graph.edges.length + 1)
    const points: number[] = []
    graph.edges.forEach((_, at) => {
      const source = graph.ends[at * 2] ?? 0
      const target = graph.ends[at * 2 + 1] ?? 0
      const ax = graph.xy[source * 2] ?? 0
      const ay = graph.xy[source * 2 + 1] ?? 0
      const bx = graph.xy[target * 2] ?? 0
      const by = graph.xy[target * 2 + 1] ?? 0
      points.push(ax, ay, ax, by, bx, by)
      offsets[at + 1] = (at + 1) * 3
    })
    listener.end({ offsets, points: new Float32Array(points) })
    return { stop: () => {} }
  },
}

const close = items.map((item) => ({ ...item, x: Math.min(item.x, 36) }))

function mount(follow = false): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  return createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [
          edges<Link>(links, { name: 'links', source: 'from', target: 'to' }),
          edges<Link>(follow ? carried : [], {
            name: 'carried',
            source: 'from',
            target: 'to',
            follow: 'over',
          }),
          nodes<Item>(follow ? close : items, {
            x: 'x',
            y: 'y',
            shape: 'box',
            size: raw(() => 20),
            label: { text: 'id', font: 'Late Sans, sans-serif' },
          }),
        ],
        routing: follow ? null : routing,
        bridges: !follow,
      }),
      ariaLabel: 'graph',
      initialView: { x: 200, y: 150, zoom: 1 },
    },
    () => fakeRenderer(),
  ) as unknown as GraphInstance
}

async function rest(graph: GraphInstance): Promise<void> {
  let done = false
  void graph.settled().then(() => {
    done = true
  })
  while (!done) {
    dom.flushFrames()
    await new Promise((resolve) => setTimeout(resolve, 2))
  }
  dom.flushFrames()
}

beforeEach(() => {
  dom = installDom()
  advance = 12
  routed = []
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return { font: '', measureText: () => ({ width: advance }) }
      }
    },
  )
})

afterEach(() => {
  Reflect.deleteProperty(document, 'fonts')
  dom.restore()
})

describe('settled and the paths of edges', () => {
  it('waits for the routes of a move that no frame has drawn', async () => {
    const graph = mount()
    await rest(graph)
    const before = routed.length
    graph.positions.set([['c', { x: 700, y: 300 }]])
    let done = false
    const settled = graph.settled().then(() => {
      done = true
    })
    await Promise.resolve()
    expect(done).toBe(false)
    await rest(graph)
    await settled
    expect(routed).toHaveLength(before + 1)
    expect(routed.at(-1)?.xy[4]).toBe(700)
    graph.destroy()
  })

  it('resolves at once and asks for no frame at rest', async () => {
    const graph = mount()
    await rest(graph)
    const before = routed.length
    dom.flushFrames()
    expect(dom.pendingFrames()).toBe(0)
    let done = false
    void graph.settled().then(() => {
      done = true
    })
    for (let turn = 0; turn < 5; turn++) await Promise.resolve()
    expect(done).toBe(true)
    expect(dom.pendingFrames()).toBe(0)
    expect(routed).toHaveLength(before)
    graph.destroy()
  })

  it('routes again around boxes that a late font widens', async () => {
    const fonts = new FakeFonts()
    Object.defineProperty(document, 'fonts', { value: fonts, configurable: true })
    const graph = mount()
    await rest(graph)
    const narrow = routed.at(-1)?.extents[0] ?? 0
    advance = 60
    await fonts.load('Late Sans')
    await rest(graph)
    expect(routed.at(-1)?.extents[0]).toBeGreaterThan(narrow)
    graph.destroy()
  })

  it('traces followed edges again around boxes that a late font widens', async () => {
    const fonts = new FakeFonts()
    Object.defineProperty(document, 'fonts', { value: fonts, configurable: true })
    const graph = mount(true)
    await rest(graph)
    const { scene } = internalsOf(graph, 'test')
    const before = scene.edges.waypoints?.version ?? 0
    advance = 60
    await fonts.load('Late Sans')
    await rest(graph)
    expect(scene.edges.waypoints?.version ?? 0).toBeGreaterThan(before)
    graph.destroy()
  })
})
