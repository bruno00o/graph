import { createCollection, localOnlyCollectionOptions } from '@tanstack/db'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { geoToWorld } from '../core/geo'
import { defineGraph } from '../define-graph'
import { createGraph } from '../headless'
import { createGraphHost, type GraphInstance } from '../host/mount-graph'
import { grid } from '../layouts'
import { groups, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { Key, Point } from '../types'
import { persistPositions } from './index'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
}

interface Spot {
  readonly id: string
  readonly lng: number
  readonly lat: number
}

interface Both extends Spot {
  readonly x: number
  readonly y: number
}

interface Bare {
  readonly id: string
  readonly x?: number
  readonly y?: number
}

interface Spotted {
  readonly id: string
  readonly spot: string
  readonly x: number
  readonly y: number
}

interface Nested {
  readonly id: string
  readonly parent?: string
  readonly x: number
  readonly y: number
}

interface Place {
  readonly id: string
  readonly x: number
  readonly y: number
}

const items: Item[] = [
  { id: 'a', x: -100, y: 0 },
  { id: 'b', x: 100, y: 0 },
]

let dom: FakeDom
let serial = 0

function itemCollection() {
  return createCollection(
    localOnlyCollectionOptions({
      id: `items-${serial++}`,
      getKey: (item: Item) => item.id,
      initialData: items,
    }),
  )
}

function mount(collection: ReturnType<typeof itemCollection>) {
  const container = document.createElement('div')
  document.body.append(container)
  return createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [nodes(collection, { x: 'x', y: 'y' })],
        states: { saving: { opacity: 0.5 } },
      }),
      ariaLabel: 'graphe',
    },
    fakeRenderer,
  )
}

function saving(graph: GraphInstance<'saving'>): readonly Key[] {
  return graph.states.get('saving').nodes
}

async function ready(graph: GraphInstance<'saving'>): Promise<void> {
  await vi.waitFor(() => {
    dom.flushFrames()
    expect(graph.positions.get('a')).toBeDefined()
  })
}

function drag(graph: GraphInstance<'saving'>, key: string, dx: number): void {
  const canvas = graph.element.querySelector('canvas')
  const position = graph.positions.get(key)
  if (!canvas || !position) throw new Error('nothing to drag')
  const start = graph.view.toScreen(position)
  const event = (type: string, x: number) =>
    new PointerEvent(type, { clientX: x, clientY: start.y, button: 0, pointerId: 1 })
  canvas.dispatchEvent(event('pointerdown', start.x))
  canvas.dispatchEvent(event('pointermove', start.x + dx / 2))
  canvas.dispatchEvent(event('pointermove', start.x + dx))
  canvas.dispatchEvent(event('pointerup', start.x + dx))
}

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  dom.restore()
})

describe('persistPositions', () => {
  it('writes dragged positions into the collection at a steady pace', async () => {
    const collection = itemCollection()
    const graph = mount(collection)
    await ready(graph)
    const { stop } = persistPositions(graph, { collection })
    drag(graph, 'a', 40)
    const dropped = graph.positions.get('a')
    await vi.waitFor(() => expect(collection.get('a')).toMatchObject({ ...dropped }))
    dom.flushFrames()
    expect(graph.positions.get('a')).toEqual(dropped)
    stop()
  })

  it('writes the moves of a graph made by createGraph', async () => {
    const collection = itemCollection()
    const graph = createGraph({
      definition: defineGraph({
        marks: [nodes(collection, { x: 'x', y: 'y' })],
        states: { saving: { opacity: 0.5 } },
      }),
    })
    await graph.settled()
    const { stop } = persistPositions(graph, { collection, pendingState: 'saving' })
    graph.positions.set([['b', { x: 5, y: 6 }]])
    expect(graph.states.get('saving').nodes).toEqual(['b'])
    expect(collection.get('b')).toMatchObject({ x: 5, y: 6 })
    stop()
    graph.destroy()
  })

  it('writes the last move when stopped before the pace allows it', async () => {
    const collection = itemCollection()
    const graph = mount(collection)
    await ready(graph)
    const { stop } = persistPositions(graph, { collection })
    graph.positions.set([['a', { x: 1, y: 2 }]])
    graph.positions.set([['a', { x: 3, y: 4 }]])
    expect(collection.get('a')).toMatchObject({ x: 1, y: 2 })
    stop()
    expect(collection.get('a')).toMatchObject({ x: 3, y: 4 })
  })

  it('persists through paced mutations when given a mutationFn', async () => {
    const collection = itemCollection()
    const graph = mount(collection)
    await ready(graph)
    const mutationFn = vi.fn(async ({ transaction }) => {
      collection.utils.acceptMutations(transaction)
    })
    persistPositions(graph, { collection, mutationFn })
    graph.positions.set([['b', { x: 7, y: 8 }]])
    expect(collection.get('b')).toMatchObject({ x: 7, y: 8 })
    await vi.waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(1))
    const [{ transaction }] = mutationFn.mock.calls[0] ?? []
    expect(transaction.mutations[0]).toMatchObject({ type: 'update', key: 'b' })
    expect(transaction.mutations[0].changes).toMatchObject({ x: 7, y: 8 })
  })

  it('inserts rows into a separate positions collection', async () => {
    const graph = mount(itemCollection())
    await ready(graph)
    const places = createCollection(
      localOnlyCollectionOptions({ id: `places-${serial++}`, getKey: (place: Place) => place.id }),
    )
    const { stop } = persistPositions(graph, {
      collection: places,
      key: String,
      create: (key, point) => ({ id: String(key), ...point }),
    })
    graph.positions.set([['a', { x: 5, y: 6 }]])
    stop()
    expect(places.get('a')).toMatchObject({ id: 'a', x: 5, y: 6 })
  })

  it('holds moved nodes in a state until their paced write is done', async () => {
    const collection = itemCollection()
    const graph = mount(collection)
    await ready(graph)
    const { stop } = persistPositions(graph, { collection, pendingState: 'saving' })
    graph.positions.set([['a', { x: 1, y: 2 }]])
    graph.positions.set([['b', { x: 3, y: 4 }]])
    expect(saving(graph)).toEqual(['a', 'b'])
    await vi.waitFor(() => expect(saving(graph)).toEqual(['b']))
    stop()
    await vi.waitFor(() => expect(saving(graph)).toEqual([]))
    expect(collection.get('b')).toMatchObject({ x: 3, y: 4 })
  })

  it('holds moved nodes until the mutation is done or has failed', async () => {
    const collection = itemCollection()
    const graph = mount(collection)
    await ready(graph)
    let finish: (failed: boolean) => void = () => {}
    const mutationFn = vi.fn(
      ({ transaction }) =>
        new Promise<void>((resolve, reject) => {
          finish = (failed) => {
            if (failed) reject(new Error('refused'))
            else {
              collection.utils.acceptMutations(transaction)
              resolve()
            }
          }
        }),
    )
    persistPositions(graph, { collection, mutationFn, pendingState: 'saving' })
    graph.positions.set([['a', { x: 7, y: 8 }]])
    expect(saving(graph)).toEqual(['a'])
    await vi.waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(1))
    expect(saving(graph)).toEqual(['a'])
    finish(false)
    await vi.waitFor(() => expect(saving(graph)).toEqual([]))
    graph.positions.set([['b', { x: 9, y: 9 }]])
    expect(saving(graph)).toEqual(['b'])
    await vi.waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(2))
    finish(true)
    await vi.waitFor(() => expect(saving(graph)).toEqual([]))
    expect(collection.get('b')).toMatchObject({ x: 100, y: 0 })
  })

  it('writes nothing while the members of an unfolded group spread around their place', async () => {
    const stacked = createCollection(
      localOnlyCollectionOptions({
        id: `stacked-${serial++}`,
        getKey: (item: Item) => item.id,
        initialData: [
          { id: 'a', x: 0, y: 0 },
          { id: 'b', x: 0, y: 0 },
          { id: 'c', x: 0, y: 0 },
        ],
      }),
    )
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      {
        definition: defineGraph({
          marks: [
            nodes(stacked, { x: 'x', y: 'y', units: 'screen', size: 10 }),
            groups(stacked, { by: () => 'all', name: 'all', folded: false }),
          ],
          layout: null,
        }),
        ariaLabel: 'graphe',
      },
      fakeRenderer,
    )
    await vi.waitFor(() => {
      dom.flushFrames()
      expect(graph.positions.get('a')?.y).toBeLessThan(0)
    })
    const mutationFn = vi.fn(async () => {})
    const { stop } = persistPositions(graph, { collection: stacked, mutationFn })
    graph.view.set({ x: 0, y: 0, zoom: 3 })
    dom.flushFrames()
    graph.groups.fold()
    dom.flushFrames()
    graph.groups.unfold()
    dom.flushFrames()
    stop()
    expect(mutationFn).not.toHaveBeenCalled()
    for (const id of ['a', 'b', 'c']) expect(stacked.get(id)).toMatchObject({ x: 0, y: 0 })
  })

  it('writes the place of spread members dragged with their group, not the ring', async () => {
    const stacked = createCollection(
      localOnlyCollectionOptions({
        id: `stacked-${serial++}`,
        getKey: (item: Item) => item.id,
        initialData: [
          { id: 'a', x: 0, y: 0 },
          { id: 'b', x: 0, y: 0 },
          { id: 'c', x: 0, y: 0 },
        ],
      }),
    )
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      {
        definition: defineGraph({
          marks: [
            nodes(stacked, { x: 'x', y: 'y', units: 'screen', size: 10 }),
            groups(stacked, { by: () => 'all', name: 'all', folded: false }),
          ],
          layout: null,
          view: { autoFit: 'never' },
        }),
        ariaLabel: 'graphe',
      },
      fakeRenderer,
    )
    graph.view.set({ x: 0, y: 0, zoom: 1 })
    await vi.waitFor(() => {
      dom.flushFrames()
      expect(graph.positions.get('a')?.y).toBeLessThan(0)
    })
    const { stop } = persistPositions(graph, { collection: stacked })
    const group = graph.groups.keyOf('all', 'all')
    const box = graph.view.toScreen(graph.positions.get(group) ?? { x: 0, y: 0 })
    const canvas = graph.element.querySelector('canvas') as HTMLCanvasElement
    const event = (type: string, y: number) =>
      new PointerEvent(type, { clientX: box.x + 25, clientY: y, button: 0, pointerId: 1 })
    canvas.dispatchEvent(event('pointerdown', box.y))
    canvas.dispatchEvent(event('pointermove', box.y + 20))
    canvas.dispatchEvent(event('pointermove', box.y + 40))
    canvas.dispatchEvent(event('pointerup', box.y + 40))
    stop()
    for (const id of ['a', 'b', 'c']) {
      expect(stacked.get(id)?.x).toBeCloseTo(0, 3)
      expect(stacked.get(id)?.y).toBeCloseTo(40, 3)
    }
  })

  it('never writes nor creates the rows of groups made by groups()', async () => {
    const spotted: Spotted[] = [
      { id: 'a', spot: 'here', x: 0, y: 0 },
      { id: 'b', spot: 'here', x: 0, y: 0 },
      { id: 'c', spot: 'there', x: 300, y: 0 },
    ]
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      {
        definition: defineGraph({
          marks: [
            nodes(spotted, { x: 'x', y: 'y', size: 10 }),
            groups(spotted, { by: 'spot', name: 'spots' }),
          ],
          layout: null,
        }),
        ariaLabel: 'graphe',
      },
      fakeRenderer,
    )
    dom.flushFrames()
    const places = createCollection(
      localOnlyCollectionOptions({ id: `places-${serial++}`, getKey: (place: Place) => place.id }),
    )
    const keys: Key[] = []
    graph.on('positionchange', ({ positions }) => keys.push(...positions.keys()))
    const create = vi.fn((key: Key, point: Point) => ({ id: String(key), ...point }))
    const { stop } = persistPositions(graph, { collection: places, key: String, create })
    await graph.layout.run(grid({ spacing: 50 }), { duration: 0 })
    stop()
    expect(keys).toEqual([
      graph.groups.keyOf('spots', 'here'),
      graph.groups.keyOf('spots', 'there'),
    ])
    expect(create).not.toHaveBeenCalled()
    expect(places.size).toBe(0)
  })

  it('writes the row of a folded group placed by its data, with the rows it carries', async () => {
    const collection = createCollection(
      localOnlyCollectionOptions({
        id: `nested-${serial++}`,
        getKey: (item: Nested) => item.id,
        initialData: [
          { id: 'g', x: 0, y: 0 },
          { id: 'a', parent: 'g', x: -20, y: 0 },
          { id: 'b', parent: 'g', x: 20, y: 0 },
        ],
      }),
    )
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      {
        definition: defineGraph({
          marks: [nodes(collection, { x: 'x', y: 'y', parent: 'parent' })],
          layout: null,
        }),
        ariaLabel: 'graphe',
      },
      fakeRenderer,
    )
    await vi.waitFor(() => {
      dom.flushFrames()
      expect(graph.positions.get('a')).toBeDefined()
    })
    graph.groups.fold(['g'])
    dom.flushFrames()
    const { stop } = persistPositions(graph, { collection })
    graph.positions.set([['g', { x: 100, y: 50 }]])
    stop()
    await vi.waitFor(() => expect(collection.get('g')).toMatchObject({ x: 100, y: 50 }))
    expect(collection.get('a')).toMatchObject({ x: 80, y: 50 })
    expect(collection.get('b')).toMatchObject({ x: 120, y: 50 })
  })

  it('writes nothing when the positions of a snapshot are restored at mount', async () => {
    const bare = createCollection(
      localOnlyCollectionOptions({
        id: `bare-${serial++}`,
        getKey: (place: Bare) => place.id,
        initialData: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] as Bare[],
      }),
    )
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      {
        definition: defineGraph({ marks: [nodes(bare, { x: 'x', y: 'y' })], layout: null }),
        ariaLabel: 'graphe',
        initialPositions: [
          ['a', { x: 10, y: 20 }],
          ['b', { x: 30, y: 40 }],
        ],
      },
      fakeRenderer,
    )
    const mutationFn = vi.fn(async () => {})
    const { stop } = persistPositions(graph, { collection: bare, mutationFn })
    await vi.waitFor(() => {
      dom.flushFrames()
      expect(graph.positions.get('b')).toEqual({ x: 30, y: 40 })
    })
    stop()
    expect(mutationFn).not.toHaveBeenCalled()
    expect(bare.get('a')).toMatchObject({ id: 'a' })
    expect(bare.get('a')).not.toHaveProperty('x')
  })

  it('refuses a pending state the definition does not declare', async () => {
    const collection = itemCollection()
    const graph = mount(collection)
    const loose: GraphInstance = graph
    expect(() => persistPositions(loose, { collection, pendingState: 'other' })).toThrow(
      'pendingState "other"',
    )
    // @ts-expect-error
    expect(() => persistPositions(graph, { collection, pendingState: 'other' })).toThrow()
  })

  it('writes degrees into longitude and latitude fields', async () => {
    const collection = itemCollection()
    const graph = mount(collection)
    await ready(graph)
    const spots = createCollection(
      localOnlyCollectionOptions({
        id: `spots-${serial++}`,
        getKey: (spot: Spot) => spot.id,
        initialData: [{ id: 'a', lng: 0, lat: 0 }],
      }),
    )
    const { stop } = persistPositions(graph, {
      collection: spots,
      longitude: 'lng',
      latitude: 'lat',
      key: String,
      create: (key, _point, geo) => ({
        id: String(key),
        ...{ lng: geo.longitude, lat: geo.latitude },
      }),
    })
    const target = geoToWorld({ longitude: 13.4, latitude: 52.52 })
    graph.positions.set([
      ['a', target],
      ['b', { x: target.x + 512, y: target.y }],
    ])
    stop()
    expect(spots.get('a')?.lng).toBeCloseTo(13.4, 6)
    expect(spots.get('a')?.lat).toBeCloseTo(52.52, 6)
    expect(spots.get('a')).not.toHaveProperty('x')
    expect(spots.get('b')?.lng).toBeCloseTo(13.4, 6)
  })

  it('writes world units too when x and y are named next to degrees', async () => {
    const collection = itemCollection()
    const graph = mount(collection)
    await ready(graph)
    const both = createCollection(
      localOnlyCollectionOptions({
        id: `both-${serial++}`,
        getKey: (row: Both) => row.id,
        initialData: [{ id: 'a', x: 0, y: 0, lng: 0, lat: 0 }],
      }),
    )
    const { stop } = persistPositions(graph, {
      collection: both,
      x: 'x',
      y: 'y',
      longitude: 'lng',
      latitude: 'lat',
      key: String,
    })
    graph.positions.set([['a', { x: 256, y: 256 }]])
    stop()
    expect(both.get('a')).toMatchObject({ x: 256, y: 256, lng: 0 })
  })

  it('needs longitude and latitude together', async () => {
    const spots = createCollection(
      localOnlyCollectionOptions({ id: `lone-${serial++}`, getKey: (spot: Spot) => spot.id }),
    )
    const graph = mount(itemCollection())
    expect(() => persistPositions(graph, { collection: spots, longitude: 'lng' })).toThrow(
      TypeError,
    )
  })
})
