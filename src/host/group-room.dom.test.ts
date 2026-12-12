import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { placed } from '../layouts'
import { mountMapGraph } from '../map'
import { nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { fakeMap } from '../testing/map'
import type { GraphDefinition, Key, Layout, Point } from '../types'
import { createGraphHost, type GraphInstance } from './mount-graph'

vi.mock('../webgl/renderer', () => ({
  createWebglRenderer: () => fakeRenderer(),
  createSharedRenderer: () => fakeRenderer(),
}))

interface Item {
  readonly id: string
  readonly parent?: string
  readonly x?: number
  readonly y?: number
}

const still: Layout = {
  name: 'still',
  options: {},
  start: (graph, listener) => {
    queueMicrotask(() => listener.end(graph.xy))
    return { pin: () => {}, stop: () => {} }
  },
}

interface Setup {
  readonly room?: boolean
  readonly layout?: Layout | null
  readonly glide?: number
}

function define(items: readonly Item[], setup: Setup = {}): GraphDefinition {
  return defineGraph({
    marks: [nodes<Item>(items, { x: 'x', y: 'y', parent: 'parent', container: { padding: 10 } })],
    transitions: { layout: setup.glide ?? 0 },
    layout: setup.layout ?? null,
    groupRoom: setup.room ?? true,
  })
}

let dom: FakeDom

function mount(definition: GraphDefinition): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  return createGraphHost(container, { definition, ariaLabel: 'graph' }, () => fakeRenderer())
}

async function settle(): Promise<void> {
  for (let round = 0; round < 4; round++) {
    dom.flushFrames()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function spotsAt(spots: readonly (readonly [Key, Point])[]): Layout {
  const table = new Map(spots)
  return {
    name: 'spots',
    options: {},
    start: (layoutGraph, listener) => {
      const xy = Float32Array.from(layoutGraph.xy)
      for (let index = 0; index < layoutGraph.capacity; index++) {
        const point = table.get(layoutGraph.keys[index] ?? '')
        if (layoutGraph.movable[index] !== 1 || !point) continue
        xy[index * 2] = point.x
        xy[index * 2 + 1] = point.y
      }
      queueMicrotask(() => listener.end(xy))
      return { pin: () => {}, stop: () => {} }
    },
  }
}

async function waitGlide(): Promise<void> {
  await settle()
  await new Promise((resolve) => setTimeout(resolve, 40))
  await settle()
}

function at(graph: GraphInstance, key: Key): Point {
  const point = graph.positions.get(key)
  if (!point) throw new Error(`no position for ${String(key)}`)
  return { x: point.x, y: point.y }
}

function clearance(graph: GraphInstance, key: Key, members: readonly Key[]): number {
  const points = members.map((member) => at(graph, member))
  const point = at(graph, key)
  const minX = Math.min(...points.map((each) => each.x))
  const maxX = Math.max(...points.map((each) => each.x))
  const minY = Math.min(...points.map((each) => each.y))
  const maxY = Math.max(...points.map((each) => each.y))
  return Math.max(minX - point.x, point.x - maxX, minY - point.y, point.y - maxY)
}

const first: Item[] = [{ id: 'g' }, { id: 'a', parent: 'g' }, { id: 'e' }, { id: 'f' }]
const grown: Item[] = [
  ...first,
  { id: 'b', parent: 'g' },
  { id: 'c', parent: 'g' },
  { id: 'd', parent: 'g' },
]
const members = ['a', 'b', 'c', 'd']

async function crowded(setup: Setup = {}): Promise<GraphInstance> {
  const graph = mount(define(first, setup))
  await settle()
  graph.positions.set([
    ['a', { x: 0, y: 0 }],
    ['e', { x: 30, y: 0 }],
    ['f', { x: -30, y: 0 }],
  ])
  await settle()
  return graph
}

async function grow(graph: GraphInstance, setup: Setup = {}): Promise<void> {
  graph.update({ definition: define(grown, setup) })
  await settle()
}

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  dom.restore()
  vi.restoreAllMocks()
})

describe('room for groups that grow', () => {
  it('pushes nothing aside without the option', async () => {
    const setup = { room: false }
    const graph = await crowded(setup)
    await grow(graph, setup)
    expect(at(graph, 'e')).toEqual({ x: 30, y: 0 })
    expect(at(graph, 'f')).toEqual({ x: -30, y: 0 })
    graph.groups.fold(['g'])
    await settle()
    expect(at(graph, 'e')).toEqual({ x: 30, y: 0 })
    graph.destroy()
  })

  it('pushes neighbors out of a group whose members arrive, and gives the room back', async () => {
    const graph = await crowded()
    await grow(graph)
    expect(clearance(graph, 'e', members)).toBeGreaterThan(10)
    expect(clearance(graph, 'f', members)).toBeGreaterThan(10)
    graph.groups.fold(['g'])
    await settle()
    expect(at(graph, 'e')).toEqual({ x: 30, y: 0 })
    expect(at(graph, 'f')).toEqual({ x: -30, y: 0 })
    graph.destroy()
  })

  it('makes room once an incremental layout has placed the arrivals', async () => {
    const setup = { layout: still }
    const graph = await crowded(setup)
    await grow(graph, setup)
    expect(clearance(graph, 'e', members)).toBeGreaterThan(10)
    graph.groups.fold(['g'])
    await settle()
    expect(at(graph, 'e')).toEqual({ x: 30, y: 0 })
    graph.destroy()
  })

  it('pushes neighbors that glided to their place before', async () => {
    const spots = new Map<Key, Point>([
      ['a', { x: 0, y: 0 }],
      ['e', { x: 30, y: 0 }],
      ['f', { x: -30, y: 0 }],
    ])
    const spot: Layout = {
      name: 'spot',
      options: {},
      start: (layoutGraph, listener) => {
        const xy = Float32Array.from(layoutGraph.xy)
        for (let index = 0; index < layoutGraph.capacity; index++) {
          const point = spots.get(layoutGraph.keys[index] ?? '')
          if (layoutGraph.movable[index] !== 1 || !point) continue
          xy[index * 2] = point.x
          xy[index * 2 + 1] = point.y
        }
        queueMicrotask(() => listener.end(xy))
        return { pin: () => {}, stop: () => {} }
      },
    }
    const setup = { layout: spot, glide: 20 }
    const graph = mount(define(first, setup))
    const wait = async () => {
      await settle()
      await new Promise((resolve) => setTimeout(resolve, 40))
      await settle()
    }
    await wait()
    expect(at(graph, 'e')).toEqual({ x: 30, y: 0 })
    await grow(graph, setup)
    await wait()
    expect(clearance(graph, 'e', members)).toBeGreaterThan(10)
    graph.groups.fold(['g'])
    await wait()
    expect(at(graph, 'e')).toEqual({ x: 30, y: 0 })
    graph.destroy()
  })

  it('makes room for members a keyed run places, and gives it back', async () => {
    const items: Item[] = [
      { id: 'g' },
      { id: 'a', parent: 'g' },
      { id: 'b', parent: 'g' },
      { id: 'e' },
    ]
    const graph = mount(define(items))
    await settle()
    graph.positions.set([
      ['a', { x: 300, y: 0 }],
      ['b', { x: 340, y: 0 }],
      ['e', { x: 0, y: 0 }],
    ])
    await settle()
    const target = new Map([
      ['a', { x: -20, y: 0 }],
      ['b', { x: 20, y: 0 }],
    ])
    await graph.layout.run(placed(target), { keys: ['a', 'b'] })
    await settle()
    expect(at(graph, 'a')).toEqual({ x: -20, y: 0 })
    expect(clearance(graph, 'e', ['a', 'b'])).toBeGreaterThan(10)
    graph.groups.fold(['g'])
    await settle()
    expect(at(graph, 'e')).toEqual({ x: 0, y: 0 })
    graph.destroy()
  })

  it('leaves a run without keys and graph.positions.set alone', async () => {
    const items: Item[] = [
      { id: 'g' },
      { id: 'a', parent: 'g' },
      { id: 'b', parent: 'g' },
      { id: 'e' },
    ]
    const graph = mount(define(items))
    await settle()
    graph.positions.set([
      ['a', { x: -20, y: 0 }],
      ['b', { x: 20, y: 0 }],
      ['e', { x: 0, y: 0 }],
    ])
    await settle()
    expect(at(graph, 'e')).toEqual({ x: 0, y: 0 })
    await graph.layout.run(placed(new Map([['a', { x: -21, y: 0 }]])))
    await settle()
    expect(at(graph, 'e')).toEqual({ x: 0, y: 0 })
    graph.destroy()
  })

  it('makes room when a group unfolds without a layout, and gives it back when it folds', async () => {
    const items: Item[] = [
      { id: 'g' },
      { id: 'a', parent: 'g' },
      { id: 'b', parent: 'g' },
      { id: 'e' },
    ]
    const graph = mount(define(items))
    await settle()
    graph.positions.set([
      ['a', { x: -20, y: 0 }],
      ['b', { x: 20, y: 0 }],
      ['e', { x: 200, y: 0 }],
    ])
    graph.groups.fold(['g'])
    await settle()
    graph.positions.set([['e', { x: 0, y: 0 }]])
    graph.groups.unfold(['g'])
    await settle()
    expect(clearance(graph, 'e', ['a', 'b'])).toBeGreaterThan(10)
    graph.groups.fold(['g'])
    await settle()
    expect(at(graph, 'e')).toEqual({ x: 0, y: 0 })
    graph.destroy()
  })

  it('pushes a neighbor that glided before when a group unfolds, without the option', async () => {
    const items: Item[] = [
      { id: 'g' },
      { id: 'a', parent: 'g' },
      { id: 'b', parent: 'g' },
      { id: 'e' },
    ]
    const graph = mount(
      define(items, {
        room: false,
        layout: spotsAt([
          ['a', { x: -20, y: 0 }],
          ['b', { x: 20, y: 0 }],
          ['e', { x: 0, y: 0 }],
        ]),
        glide: 20,
      }),
    )
    await waitGlide()
    graph.groups.fold(['g'])
    await waitGlide()
    graph.groups.unfold(['g'])
    await waitGlide()
    expect(at(graph, 'e')).not.toEqual({ x: 0, y: 0 })
    graph.destroy()
  })

  it('keeps the room made on unfold local to the unfolded group', async () => {
    const items: Item[] = [
      { id: 'g' },
      { id: 'a', parent: 'g' },
      { id: 'b', parent: 'g' },
      { id: 'e' },
      { id: 'h' },
      { id: 'c', parent: 'h' },
      { id: 'd', parent: 'h' },
      { id: 'p' },
    ]
    const graph = mount(
      define(items, {
        room: false,
        layout: spotsAt([
          ['a', { x: -20, y: 0 }],
          ['b', { x: 20, y: 0 }],
          ['e', { x: 0, y: 0 }],
          ['c', { x: 1000, y: 0 }],
          ['d', { x: 1010, y: 0 }],
          ['p', { x: 1005, y: 0 }],
        ]),
        glide: 20,
      }),
    )
    await waitGlide()
    graph.groups.fold(['g'])
    await waitGlide()
    graph.groups.unfold(['g'])
    await waitGlide()
    expect(at(graph, 'e')).not.toEqual({ x: 0, y: 0 })
    expect(at(graph, 'p')).toEqual({ x: 1005, y: 0 })
    expect(at(graph, 'c')).toEqual({ x: 1000, y: 0 })
    graph.destroy()
  })

  it('keeps a neighbor dragged after the push where it was dropped', async () => {
    const graph = await crowded()
    await grow(graph)
    expect(clearance(graph, 'f', members)).toBeGreaterThan(10)
    const pushed = at(graph, 'e')
    const from = graph.view.toScreen(pushed)
    const event = { clientX: from.x, clientY: from.y, button: 0, pointerId: 1, bubbles: true }
    const canvas = graph.element.querySelector('canvas') as HTMLCanvasElement
    canvas.dispatchEvent(new PointerEvent('pointerdown', event))
    canvas.dispatchEvent(new PointerEvent('pointermove', { ...event, clientY: from.y + 30 }))
    canvas.dispatchEvent(new PointerEvent('pointermove', { ...event, clientY: from.y + 60 }))
    canvas.dispatchEvent(new PointerEvent('pointerup', { ...event, clientY: from.y + 60 }))
    await settle()
    const dropped = at(graph, 'e')
    expect(dropped.y).not.toBeCloseTo(pushed.y)
    graph.groups.fold(['g'])
    await settle()
    expect(at(graph, 'e')).toEqual(dropped)
    expect(at(graph, 'f')).toEqual({ x: -30, y: 0 })
    graph.destroy()
  })

  it('keeps a neighbor that a layout moved after the push', async () => {
    const graph = await crowded()
    await grow(graph)
    expect(clearance(graph, 'f', members)).toBeGreaterThan(10)
    await graph.layout.run(placed(new Map([['e', { x: 500, y: 500 }]])), { keys: ['e'] })
    await settle()
    graph.groups.fold(['g'])
    await settle()
    expect(at(graph, 'e')).toEqual({ x: 500, y: 500 })
    expect(at(graph, 'f')).toEqual({ x: -30, y: 0 })
    graph.destroy()
  })

  it('leaves a neighbor to its data once the data places it', async () => {
    const graph = await crowded()
    await grow(graph)
    expect(clearance(graph, 'f', members)).toBeGreaterThan(10)
    const placedE = grown.map((item) => (item.id === 'e' ? { ...item, x: 80, y: 80 } : item))
    graph.update({ definition: define(placedE) })
    await settle()
    graph.groups.fold(['g'])
    await settle()
    expect(at(graph, 'e')).toEqual({ x: 80, y: 80 })
    expect(at(graph, 'f')).toEqual({ x: -30, y: 0 })
    graph.destroy()
  })

  it('never moves a neighbor placed by its data', async () => {
    const items: Item[] = [{ id: 'g' }, { id: 'a', parent: 'g' }, { id: 'e', x: 30, y: 0 }]
    const graph = mount(define(items))
    await settle()
    graph.positions.set([['a', { x: 0, y: 0 }]])
    await settle()
    graph.update({
      definition: define([...items, { id: 'b', parent: 'g' }, { id: 'c', parent: 'g' }]),
    })
    await settle()
    expect(at(graph, 'e')).toEqual({ x: 30, y: 0 })
    graph.destroy()
  })

  it('gives back the room of a nested group when its parent folds', async () => {
    const items: Item[] = [
      { id: 'top' },
      { id: 'g', parent: 'top' },
      { id: 'a', parent: 'g' },
      { id: 'e' },
    ]
    const graph = mount(define(items))
    await settle()
    graph.positions.set([
      ['a', { x: 0, y: 0 }],
      ['e', { x: 30, y: 0 }],
    ])
    await settle()
    graph.update({
      definition: define([
        ...items,
        { id: 'b', parent: 'g' },
        { id: 'c', parent: 'g' },
        { id: 'd', parent: 'g' },
      ]),
    })
    await settle()
    expect(clearance(graph, 'e', members)).toBeGreaterThan(10)
    graph.groups.fold(['top'])
    await settle()
    expect(at(graph, 'e')).toEqual({ x: 30, y: 0 })
    graph.destroy()
  })

  it('keeps the room while another group that pushed the same neighbor stays open', async () => {
    const items: Item[] = [
      { id: 'g' },
      { id: 'h' },
      { id: 'a', parent: 'g' },
      { id: 'p', parent: 'h' },
      { id: 'e' },
    ]
    const graph = mount(define(items))
    await settle()
    graph.positions.set([
      ['a', { x: 0, y: 0 }],
      ['p', { x: 0, y: 200 }],
      ['e', { x: 30, y: 0 }],
    ])
    await settle()
    graph.update({
      definition: define([...items, { id: 'b', parent: 'g' }, { id: 'c', parent: 'g' }]),
    })
    await settle()
    const pushed = at(graph, 'e')
    expect(clearance(graph, 'e', ['a', 'b', 'c'])).toBeGreaterThan(10)
    const near = { x: pushed.x, y: pushed.y + 30 }
    graph.update({
      definition: define([
        ...items,
        { id: 'b', parent: 'g' },
        { id: 'c', parent: 'g' },
        { id: 'q', parent: 'h', ...near },
      ]),
    })
    await settle()
    const twice = at(graph, 'e')
    graph.groups.fold(['g'])
    await settle()
    expect(at(graph, 'e')).toEqual(twice)
    graph.groups.fold(['h'])
    await settle()
    expect(at(graph, 'e')).toEqual({ x: 30, y: 0 })
    graph.destroy()
  })

  it('does nothing on a map, with a warning in development', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { map, render } = fakeMap()
    const graph = mountMapGraph(map, { definition: define(first), ariaLabel: 'map' })
    render()
    graph.positions.set([
      ['a', { x: 0, y: 0 }],
      ['e', { x: 30, y: 0 }],
    ])
    render()
    graph.update({ definition: define(grown) })
    render()
    expect(at(graph, 'e')).toEqual({ x: 30, y: 0 })
    expect(warn).toHaveBeenCalledWith('graph: groups do not make room on a map')
    graph.destroy()
  })
})
