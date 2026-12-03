import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { geoToWorld, worldToGeo } from '../core/geo'
import { defineGraph } from '../define-graph'
import { mountMapGraph } from '../map'
import { groups, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { fakeMap } from '../testing/map'
import type { GeoPoint, Key, Point } from '../types'
import { createGraphHost, type GraphInstance } from './mount-graph'

vi.mock('../webgl/renderer', () => ({
  createWebglRenderer: () => fakeRenderer(),
  createSharedRenderer: () => fakeRenderer(),
}))

interface Item {
  readonly id: string
  readonly zone: string
  readonly x: number
  readonly y: number
}

interface Member {
  readonly id: string
  readonly parent?: string
  readonly x?: number
  readonly y?: number
}

interface Place {
  readonly id: string
  readonly area: string
  readonly lng: number
  readonly lat: number
}

const items: Item[] = [
  { id: 'a', zone: 'north', x: -200, y: -100 },
  { id: 'b', zone: 'north', x: -100, y: -100 },
  { id: 'c', zone: 'south', x: 100, y: 100 },
]

function itemGraph(list: readonly Item[] = items) {
  return defineGraph({
    marks: [
      nodes(list, { x: 'x', y: 'y', name: 'items', size: 8 }),
      groups(list, { by: 'zone', name: 'zones', size: 30 }),
    ],
    layout: null,
    view: { autoFit: 'never' },
  })
}

let dom: FakeDom

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  dom.restore()
})

function mount(definition: ReturnType<typeof defineGraph>): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(container, { definition, ariaLabel: 'graph' }, () =>
    fakeRenderer(),
  ) as unknown as GraphInstance
  graph.view.set({ x: 0, y: 0, zoom: 1 })
  dom.flushFrames()
  return graph
}

function screenOf(graph: GraphInstance, key: Key): Point {
  const position = graph.positions.get(key)
  if (!position) throw new Error(`no position for ${String(key)}`)
  return graph.view.toScreen(position)
}

function canvasOf(graph: GraphInstance): HTMLCanvasElement {
  return graph.element.querySelector('canvas') as HTMLCanvasElement
}

function pointer(target: EventTarget, type: string, at: Point): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      clientX: at.x,
      clientY: at.y,
      button: 0,
      pointerId: 1,
      bubbles: true,
    }),
  )
}

function drag(target: EventTarget, from: Point, to: Point): void {
  pointer(target, 'pointerdown', from)
  pointer(target, 'pointermove', { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 })
  pointer(target, 'pointermove', to)
  pointer(target, 'pointerup', to)
}

function expectPoint(point: Point | undefined, x: number, y: number): void {
  expect(point?.x).toBeCloseTo(x, 3)
  expect(point?.y).toBeCloseTo(y, 3)
}

describe('a folded group that moves', () => {
  it('carries its members along a drag and reports them instead of the group', () => {
    const graph = mount(itemGraph())
    const north = graph.groups.keyOf('zones', 'north')
    const moves: Map<Key, Point>[] = []
    const ends: (readonly Key[])[] = []
    graph.on('positionchange', ({ origin, positions }) => {
      expect(origin).toBe('drag')
      moves.push(new Map(positions))
    })
    graph.on('dragstart', ({ keys }) => ends.push(keys))
    graph.on('dragend', ({ keys }) => ends.push(keys))
    const start = screenOf(graph, north)
    drag(canvasOf(graph), start, { x: start.x + 60, y: start.y + 20 })
    dom.flushFrames()
    expect(ends).toEqual([
      ['a', 'b'],
      ['a', 'b'],
    ])
    expect(moves).toHaveLength(2)
    expect([...(moves[0]?.keys() ?? [])]).toEqual(['a', 'b'])
    expectPoint(moves[0]?.get('a'), -170, -90)
    expectPoint(moves[1]?.get('a'), -140, -80)
    expectPoint(moves[1]?.get('b'), -40, -80)
    expectPoint(graph.positions.get(north), -90, -80)
    expectPoint(graph.positions.get('c'), 100, 100)
    graph.groups.unfold([north])
    dom.flushFrames()
    expectPoint(graph.positions.get('a'), -140, -80)
    expectPoint(graph.positions.get('b'), -40, -80)
    graph.groups.fold([north])
    dom.flushFrames()
    expectPoint(graph.positions.get(north), -90, -80)
    graph.destroy()
  })

  it('carries its members when positions.set moves it', () => {
    const graph = mount(itemGraph())
    const north = graph.groups.keyOf('zones', 'north')
    const moves: Map<Key, Point>[] = []
    graph.on('positionchange', ({ origin, positions }) => {
      expect(origin).toBe('api')
      moves.push(new Map(positions))
    })
    graph.positions.set([
      [north, { x: 0, y: 0 }],
      ['c', { x: 300, y: 300 }],
    ])
    dom.flushFrames()
    expect(moves).toHaveLength(1)
    expect([...(moves[0]?.keys() ?? [])]).toEqual(['c', 'a', 'b'])
    expectPoint(moves[0]?.get('a'), -50, 0)
    expectPoint(moves[0]?.get('b'), 50, 0)
    expectPoint(graph.positions.get(north), 0, 0)
    graph.groups.unfold([north])
    dom.flushFrames()
    expectPoint(graph.positions.get('a'), -50, 0)
    expectPoint(graph.positions.get('b'), 50, 0)
    graph.destroy()
  })

  it('takes a snapshot back as is, the members given in the call before those it carries', () => {
    const graph = mount(itemGraph())
    const north = graph.groups.keyOf('zones', 'north')
    const snapshot = graph.positions.snapshot()
    expect(snapshot.has(north)).toBe(true)
    graph.positions.set([[north, { x: 0, y: 0 }]])
    const moved = items.map((item) => (item.id === 'a' ? { ...item, x: -210 } : item))
    graph.update({ definition: itemGraph(moved) })
    dom.flushFrames()
    graph.positions.set(snapshot)
    dom.flushFrames()
    expect(graph.positions.snapshot()).toEqual(snapshot)
    graph.destroy()
  })

  it('keeps its members where it left them through data changes of other members', () => {
    const graph = mount(itemGraph())
    const north = graph.groups.keyOf('zones', 'north')
    graph.positions.set([[north, { x: 0, y: 0 }]])
    dom.flushFrames()
    const moved = items.map((item) => (item.id === 'a' ? { ...item, x: -210 } : item))
    graph.update({ definition: itemGraph(moved) })
    dom.flushFrames()
    graph.groups.unfold([north])
    dom.flushFrames()
    expectPoint(graph.positions.get('a'), -210, -100)
    expectPoint(graph.positions.get('b'), 50, 0)
    graph.destroy()
  })

  it('moves nested groups once, folded or not, and reports only the nodes inside', () => {
    const nested: Member[] = [
      { id: 'top' },
      { id: 'inner', parent: 'top' },
      { id: 'a', parent: 'inner' },
      { id: 'b', parent: 'inner' },
      { id: 'c', parent: 'top' },
    ]
    const graph = mount(
      defineGraph({
        marks: [nodes(nested, { x: 'x', y: 'y', parent: 'parent', size: 10 })],
        layout: null,
        transitions: { layout: 0 },
        view: { autoFit: 'never' },
      }),
    )
    const before = graph.positions.snapshot()
    graph.groups.fold(['inner'])
    dom.flushFrames()
    graph.groups.fold(['top'])
    dom.flushFrames()
    const at = graph.positions.get('top') as Point
    const keys: Key[] = []
    graph.on('positionchange', ({ positions }) => keys.push(...positions.keys()))
    graph.positions.set([['top', { x: at.x + 300, y: at.y - 40 }]])
    dom.flushFrames()
    expect(keys).toEqual(['a', 'b', 'c'])
    graph.groups.unfold(['top'])
    dom.flushFrames()
    graph.groups.unfold(['inner'])
    dom.flushFrames()
    for (const key of ['a', 'b', 'c']) {
      const was = before.get(key) as Point
      expectPoint(graph.positions.get(key), was.x + 300, was.y - 40)
    }
    graph.destroy()
  })

  it('leaves out the members whose place is not known yet', () => {
    const unplaced: Member[] = [{ id: 'g' }, { id: 'a', parent: 'g' }, { id: 'b', parent: 'g' }]
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      {
        definition: defineGraph({
          marks: [nodes(unplaced, { x: 'x', y: 'y', parent: 'parent', size: 10 })],
          layout: null,
          view: { autoFit: 'never' },
        }),
        ariaLabel: 'graph',
        initialFolded: ['g'],
      },
      () => fakeRenderer(),
    )
    dom.flushFrames()
    const changes: unknown[] = []
    graph.on('positionchange', (event) => changes.push(event))
    const start = screenOf(graph, 'g')
    expect(graph.pick(start)?.key).toBe('g')
    drag(canvasOf(graph), start, { x: start.x + 40, y: start.y })
    dom.flushFrames()
    graph.positions.set([['g', { x: 500, y: 500 }]])
    expect(changes).toEqual([])
    graph.groups.unfold(['g'])
    dom.flushFrames()
    for (const key of ['a', 'b']) {
      const point = graph.positions.get(key) as Point
      expect(Math.hypot(point.x - 500, point.y - 500)).toBeLessThan(60)
    }
    graph.destroy()
  })

  it('stops carrying a member that leaves the data during the drag', () => {
    const graph = mount(itemGraph())
    const north = graph.groups.keyOf('zones', 'north')
    let ended: readonly Key[] = []
    graph.on('dragend', ({ keys }) => {
      ended = keys
    })
    const canvas = canvasOf(graph)
    const start = screenOf(graph, north)
    pointer(canvas, 'pointerdown', start)
    pointer(canvas, 'pointermove', { x: start.x + 30, y: start.y })
    graph.update({ definition: itemGraph(items.filter((item) => item.id !== 'b')) })
    dom.flushFrames()
    pointer(canvas, 'pointermove', { x: start.x + 60, y: start.y })
    pointer(canvas, 'pointerup', { x: start.x + 60, y: start.y })
    dom.flushFrames()
    expect(ended).toEqual(['a'])
    expectPoint(graph.positions.get('a'), -140, -100)
    graph.destroy()
  })
})

describe('a folded group placed by its own data', () => {
  const placedGroups: Member[] = [
    { id: 'top', x: 0, y: 0 },
    { id: 'inner', parent: 'top', x: 50, y: 0 },
    { id: 'a', parent: 'inner', x: 40, y: 0 },
    { id: 'b', parent: 'inner', x: 60, y: 0 },
    { id: 'c', parent: 'top', x: -50, y: 0 },
  ]

  function placedGraph(): GraphInstance {
    const graph = mount(
      defineGraph({
        marks: [nodes(placedGroups, { x: 'x', y: 'y', parent: 'parent', size: 10 })],
        layout: null,
        view: { autoFit: 'never' },
      }),
    )
    graph.groups.fold(['inner'])
    dom.flushFrames()
    graph.groups.fold(['top'])
    dom.flushFrames()
    return graph
  }

  it('stays in a drag next to its members, as does a nested group placed by its data', () => {
    const graph = placedGraph()
    const moves: Map<Key, Point>[] = []
    let ended: readonly Key[] = []
    graph.on('positionchange', ({ positions }) => moves.push(new Map(positions)))
    graph.on('dragend', ({ keys }) => {
      ended = keys
    })
    const start = screenOf(graph, 'top')
    expect(graph.pick(start)?.key).toBe('top')
    drag(canvasOf(graph), start, { x: start.x + 60, y: start.y })
    dom.flushFrames()
    expect(ended).toEqual(['top', 'inner', 'a', 'b', 'c'])
    expect([...(moves.at(-1)?.keys() ?? [])]).toEqual(['top', 'inner', 'a', 'b', 'c'])
    expectPoint(moves.at(-1)?.get('top'), 60, 0)
    expectPoint(moves.at(-1)?.get('inner'), 110, 0)
    expectPoint(moves.at(-1)?.get('a'), 100, 0)
    graph.destroy()
  })

  it('stays in positionchange when positions.set moves it', () => {
    const graph = placedGraph()
    let moved: ReadonlyMap<Key, Point> | undefined
    graph.on('positionchange', ({ positions }) => {
      moved = positions
    })
    graph.positions.set([['top', { x: 0, y: 100 }]])
    expect([...(moved?.keys() ?? [])]).toEqual(['top', 'inner', 'a', 'b', 'c'])
    expectPoint(moved?.get('top'), 0, 100)
    expectPoint(moved?.get('c'), -50, 100)
    graph.destroy()
  })

  it('never lists a group made by groups(), even one given coordinates', () => {
    const graph = mount(
      defineGraph({
        marks: [
          nodes(items, { x: 'x', y: 'y', name: 'items', size: 8 }),
          groups(items, {
            by: 'zone',
            name: 'zones',
            size: 30,
            x: (group) => (group.value === 'north' ? 300 : -300),
            y: () => -300,
          }),
        ],
        layout: null,
        view: { autoFit: 'never' },
      }),
    )
    const north = graph.groups.keyOf('zones', 'north')
    expectPoint(graph.positions.get(north), 300, -300)
    const keys: Key[] = []
    graph.on('positionchange', ({ positions }) => keys.push(...positions.keys()))
    graph.on('dragend', ({ keys: dragged }) => keys.push(...dragged))
    const start = screenOf(graph, north)
    drag(canvasOf(graph), start, { x: start.x + 60, y: start.y })
    dom.flushFrames()
    graph.positions.set([[north, { x: 0, y: 0 }]])
    expect(new Set(keys)).toEqual(new Set(['a', 'b']))
    graph.destroy()
  })
})

describe('a folded group that moves on a map', () => {
  it('reports its members in degrees', () => {
    const places: Place[] = [
      { id: 'a', area: 'west', lng: 2.3, lat: 48.8 },
      { id: 'b', area: 'west', lng: 2.4, lat: 48.9 },
      { id: 'c', area: 'east', lng: 4.3, lat: 48.85 },
    ]
    const { map, canvas, render } = fakeMap()
    const graph = mountMapGraph(map, {
      definition: defineGraph({
        marks: [
          nodes(places, { longitude: 'lng', latitude: 'lat', name: 'places', size: 8 }),
          groups(places, { by: 'area', name: 'areas', size: 30 }),
        ],
        layout: null,
      }),
      ariaLabel: 'map',
    })
    render()
    const west = graph.groups.keyOf('areas', 'west')
    let geo: ReadonlyMap<Key, GeoPoint> | undefined
    let moved: ReadonlyMap<Key, Point> | undefined
    graph.on('positionchange', (event) => {
      geo = event.geo
      moved = event.positions
    })
    const start = screenOf(graph, west)
    drag(canvas, start, { x: start.x + 60, y: start.y })
    render()
    expect([...(moved?.keys() ?? [])]).toEqual(['a', 'b'])
    const was = geoToWorld({ longitude: 2.3, latitude: 48.8 })
    const now = moved?.get('a') as Point
    const group = graph.positions.get(west) as Point
    expect(now.y).toBeCloseTo(was.y, 4)
    expect(now.x - was.x).toBeGreaterThan(0)
    expect(geo?.get('a')?.longitude).toBeCloseTo(worldToGeo(now).longitude, 9)
    expect(geo?.get('a')?.latitude).toBeCloseTo(48.8, 4)
    expect(screenOf(graph, west).x).toBeCloseTo(start.x + 60, 3)
    expect(group.x).toBeGreaterThan(was.x)
    graph.destroy()
  })
})
