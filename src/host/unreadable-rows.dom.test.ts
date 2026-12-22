import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { historyFrom } from '../history'
import { hull } from '../hulls'
import { edges, groups, nodes } from '../marks'
import { shapes } from '../shapes'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { LoadingSource } from '../testing/loading-source'
import type { GraphDefinition, Key, Mark } from '../types'
import { internalsOf } from './internals'
import { createGraphHost } from './mount-graph'

type Row = { id: string; info: { v: number } | null }
type Link = { id: string; from: string; to: string; info: { v: number } | null }

let dom: FakeDom
let errors: unknown[]

beforeEach(() => {
  dom = installDom()
  errors = []
  vi.stubGlobal('reportError', (error: unknown) => errors.push(error))
})

afterEach(() => dom.restore())

type Host = ReturnType<typeof mount>

function mount(definition: GraphDefinition) {
  const container = document.createElement('div')
  document.body.append(container)
  return createGraphHost(container, { definition, ariaLabel: 'Sample graph' }, fakeRenderer)
}

function ready<T extends { id: string }>(rows: T[]): LoadingSource<T> {
  const source = new LoadingSource<T>('ready')
  source.add(...rows)
  return source
}

const v = (item: { info: { v: number } | null }): number => (item.info as { v: number }).v
const text = (item: { info: { v: number } | null }): string => `t${v(item)}`
const row = (id: string, value: number | null): Row => ({
  id,
  info: value === null ? null : { v: value },
})
const link = (id: string, from: string, to: string, value: number | null): Link => ({
  id,
  from,
  to,
  info: value === null ? null : { v: value },
})

function elements(columns: { alive: Uint8Array; keys: readonly (Key | undefined)[] }) {
  return columns.keys.flatMap((key, index) =>
    key !== undefined && columns.alive[index] === 1 ? [{ key, index }] : [],
  )
}

function picture(graph: Host) {
  const { scene, positions } = internalsOf(graph, 'test')
  const { nodes: points, edges: lines, shapes: areas, palette } = scene
  const color = (id: number | undefined) => palette.colors[id ?? 0]
  return {
    count: graph.count(),
    shown: {
      nodes: [...graph.shown().nodes].sort(),
      edges: [...graph.shown().edges].sort(),
    },
    nodes: elements(points)
      .map(({ key, index }) => ({
        key,
        parent: graph.groups.parent(key),
        color: color(points.fill[index]),
        size: points.size[index],
        label: points.label[index],
        opacity: points.opacity[index],
        shape: points.shape[index],
        badges: points.badges[index]?.map((badge) => badge.text),
        placed: positions.source[index * 2],
      }))
      .sort((a, b) => String(a.key).localeCompare(String(b.key))),
    edges: elements(lines)
      .map(({ key, index }) => ({
        key,
        color: color(lines.color[index]),
        width: lines.width[index],
        label: lines.label[index],
        dash: lines.dash[index],
        carriers: graph.support.carriers(key).edges,
      }))
      .sort((a, b) => String(a.key).localeCompare(String(b.key))),
    shapes: elements(areas)
      .map(({ key, index }) => ({
        key,
        stroke: color(areas.stroke[index]),
        opacity: areas.opacity[index],
        points: [...(areas.geometry[index]?.points ?? [])],
      }))
      .sort((a, b) => String(a.key).localeCompare(String(b.key))),
    issues: graph.issues(),
  }
}

const nodeChannels: Record<string, object> = {
  color: { color: v },
  size: { size: v },
  label: { label: text },
  'styled label': { label: { text: 'id', color: text, size: v } },
  position: { x: v, y: v },
  opacity: { opacity: v },
  fill: { fill: text },
  shape: { shape: (item: Row) => (v(item) > 2 ? 'square' : 'circle') },
  badges: { badges: { topRight: (item: Row) => ({ text: text(item) }) } },
  parent: { parent: (item: Row) => (v(item) > 5 ? 'a' : null) },
  time: { time: v },
  order: { order: v },
  zoom: { minZoom: (item: Row) => v(item) / 1000 },
}

const edgeChannels: Record<string, object> = {
  source: { source: (item: Link) => (v(item) > 0 ? item.from : item.to) },
  target: { target: (item: Link) => (v(item) > 0 ? item.to : item.from) },
  color: { color: v },
  width: { width: v },
  label: { label: text },
  dash: { dash: (item: Link) => (v(item) > 2 ? 'dashed' : 'solid') },
  ends: { ends: { source: { color: v, width: v } } },
  waypoints: { waypoints: (item: Link) => [{ x: v(item), y: 1 }] },
  follow: { follow: (item: Link) => (v(item) > 90 ? 'e0' : null) },
  supportedBy: { supportedBy: (item: Link) => (v(item) > 1 ? 'e0' : null) },
  time: { time: v },
  'merge value': { merge: { by: text, min: 1 } },
  'merged color': { merge: { min: 1 }, color: v, arrow: () => 'target', label: text },
  'color of the merged edge': {
    merge: { min: 1 },
    aggregate: { width: ({ data }: { data: Link[] }) => v(data[0] as Link) },
  },
  'time of the merged edge': { merge: { min: 1 }, time: v, aggregateMembers: 'window' },
}

const square = (size: number) => ({
  type: 'Polygon',
  coordinates: [
    [
      [0, 0],
      [size, 0],
      [size, size],
      [0, size],
      [0, 0],
    ],
  ],
})

const shapeChannels: Record<string, object> = {
  geometry: { geometry: (item: Row) => square(v(item)) },
  color: { geometry: () => square(10), color: v },
  fill: { geometry: () => square(10), color: v, fill: text },
  opacity: { geometry: () => square(10), opacity: v },
  label: { geometry: () => square(10), label: text },
}

const cases: [string, () => { marks: Mark[]; change(value: number | null): void; add(): void }][] =
  [
    ...Object.entries(nodeChannels).map(([name, options]): (typeof cases)[number] => [
      `node ${name}`,
      () => {
        const items = ready([row('a', 1), row('b', 2)])
        const links = ready([link('e0', 'a', 'b', 1)])
        return {
          marks: [
            nodes(items, options as never),
            edges(links, { source: 'from', target: 'to' }),
          ] as Mark[],
          change: (value) => items.add(row('b', value)),
          add: () => {
            items.add(row('n', null), row('c', 3))
            links.add(link('e1', 'a', 'c', 1))
          },
        }
      },
    ]),
    ...Object.entries(edgeChannels).map(([name, options]): (typeof cases)[number] => [
      `edge ${name}`,
      () => {
        const items = ready([row('a', 1), row('b', 2), row('c', 3)])
        const links = ready([link('e0', 'a', 'b', 1), link('e1', 'b', 'c', 2)])
        return {
          marks: [
            nodes(items),
            edges(links, { source: 'from', target: 'to', ...options } as never),
          ] as Mark[],
          change: (value) => links.add(link('e1', 'b', 'c', value)),
          add: () => links.add(link('n', 'a', 'c', null), link('e2', 'c', 'a', 3)),
        }
      },
    ]),
    ...Object.entries(shapeChannels).map(([name, options]): (typeof cases)[number] => [
      `shape ${name}`,
      () => {
        const areas = ready([row('s', 10), row('b', 20)])
        return {
          marks: [nodes(ready([row('a', 1)])), shapes(areas, options as never)] as Mark[],
          change: (value) => areas.add(row('b', value)),
          add: () => areas.add(row('n', null), row('c', 30)),
        }
      },
    ]),
    [
      'group value',
      () => {
        const items = ready([row('a', 1), row('b', 1), row('d', 2)])
        return {
          marks: [nodes(items), groups(items, { by: v, folded: false })] as Mark[],
          change: (value) => items.add(row('b', value)),
          add: () => items.add(row('n', null), row('c', 2)),
        }
      },
    ],
    [
      'history values',
      () => {
        const items = ready([row('a', 1), row('b', 2), row('c', 3)])
        const entries = ready([row('b', 7)])
        const history = historyFrom(
          entries as never,
          {
            key: (entry: Row) => (entry.id === 'n' ? 'a' : entry.id),
            time: () => 1,
            values: (entry: Row) => ({ size: v(entry) }),
          } as never,
        )
        return {
          marks: [nodes(items, { size: 'size', history } as never)] as Mark[],
          change: (value) => entries.add(row('b', value)),
          add: () => entries.add(row('n', null), row('c', 9)),
        }
      },
    ],
  ]

const fixed: Record<string, number> = { shape: 20, group: 1, history: 7 }

describe('a live row an accessor cannot read', () => {
  it.each(cases)('keeps the other rows and comes back once fixed: %s', (name, create) => {
    const { marks, change, add } = create()
    const graph = mount(defineGraph({ marks }))
    dom.flushFrames()
    expect(errors).toEqual([])
    add()
    dom.flushFrames()
    const told = errors.length
    expect(told).toBeGreaterThan(0)
    dom.flushFrames()
    graph.count()
    expect(errors).toHaveLength(told)

    const beside = mount(defineGraph({ marks }))
    dom.flushFrames()
    expect(picture(graph)).toEqual(picture(beside))

    errors.length = 0
    const before = picture(graph)
    change(null)
    dom.flushFrames()
    expect(errors.length).toBeGreaterThan(0)
    const broken = picture(graph)
    expect(broken.count.nodes).toBeGreaterThanOrEqual(before.count.nodes - 1)
    change(fixed[name.split(' ')[0] as string] ?? 2)
    dom.flushFrames()
    expect(picture(graph)).toEqual(before)
  })

  it('draws the element as if the option gave no value', () => {
    const items = ready([row('a', 1), row('b', 2)])
    const graph = mount(defineGraph({ marks: [nodes(items, { x: v, y: v, label: text })] }))
    dom.flushFrames()
    items.add(row('b', null), row('c', 3))
    dom.flushFrames()
    expect(graph.shown().nodes).toEqual(['a', 'b', 'c'])
    expect(graph.positions.get('b')).toEqual({ x: 2, y: 2 })
    const { scene, record } = internalsOf(graph, 'test')
    expect(scene.nodes.label[record('nodes', 'b')?.index ?? -1]).toBeNull()
    expect(scene.nodes.label[record('nodes', 'c')?.index ?? -1]).toBe('t3')
  })

  it('leaves an edge waiting while one of its ends cannot be read', () => {
    const links = ready([link('e', 'a', 'b', 1)])
    const source = (item: Link) => (v(item) > 0 ? item.from : '')
    const graph = mount(
      defineGraph({
        marks: [nodes(ready([row('a', 1), row('b', 1)])), edges(links, { source, target: 'to' })],
      }),
    )
    dom.flushFrames()
    links.add(link('e', 'a', 'b', null), link('f', 'b', 'a', 1))
    expect(graph.count()).toMatchObject({ edges: 1, pending: 1 })
    links.add(link('e', 'a', 'b', 1))
    expect(graph.count()).toMatchObject({ edges: 2, pending: 0 })
  })

  it('reports an accessor once per batch, whatever the number of rows', () => {
    const items = ready([row('a', 1)])
    const graph = mount(defineGraph({ marks: [nodes(items, { size: (item) => v(item) })] }))
    dom.flushFrames()
    items.add(row('b', null), row('c', null), row('d', null))
    dom.flushFrames()
    expect(errors).toHaveLength(1)
    items.add(row('e', 100))
    dom.flushFrames()
    expect(errors).toHaveLength(1)
    items.add(row('f', null))
    dom.flushFrames()
    expect(errors).toHaveLength(2)
    expect(graph.shown().nodes).toHaveLength(6)
  })

  it('falls back when a scale function or the getter of a field throws', () => {
    const items = new LoadingSource<{ id: string; kind: string; size: number }>('ready')
    const graph = mount(
      defineGraph({
        marks: [nodes(items, { color: 'kind', size: 'size' })],
        scales: {
          color: (value) => {
            if (value === 'bad') throw new Error('color')
            return 'red'
          },
        },
      }),
    )
    items.add(
      { id: 'a', kind: 'bad', size: 1 },
      {
        id: 'b',
        kind: 'good',
        get size(): number {
          throw new Error('size')
        },
      },
      { id: 'c', kind: 'good', size: 3 },
    )
    dom.flushFrames()
    expect(graph.shown().nodes).toEqual(['a', 'b', 'c'])
    expect(errors.map((error) => (error as Error).message).sort()).toEqual(['color', 'size'])
  })

  it('keeps the other members of a hull', () => {
    const items = ready([row('a', 1), row('b', 1)])
    const mark = nodes(items, { x: v, y: v })
    const graph = mount(defineGraph({ marks: [mark], hulls: [hull({ nodes: mark, by: v })] }))
    dom.flushFrames()
    items.add(row('n', null), row('c', 5))
    dom.flushFrames()
    dom.flushFrames()
    expect(graph.shown().nodes).toEqual(['a', 'b', 'n', 'c'])
    expect(errors.length).toBeGreaterThan(0)
  })
})

describe('an unreadable look', () => {
  const rows = (): Row[] => [row('a', 1), row('b', null), row('c', null), row('d', 4)]
  const wires = (): Link[] => [link('e0', 'a', 'b', null), link('e1', 'a', 'd', null)]

  function looked(points: LoadingSource<Row>, lines: LoadingSource<Link>) {
    const graph = mount(
      defineGraph({
        marks: [nodes(points), edges(lines, { source: 'from', target: 'to' })],
        layout: null,
        looks: ['hot'],
      }),
    )
    dom.flushFrames()
    return graph
  }

  it('is reported once per function and batch, and never twice for the same item', () => {
    const points = ready(rows())
    const graph = looked(points, ready(wires()))
    const size = (item: unknown) => ({ size: v(item as Row) })
    const width = (item: unknown) => ({ width: v(item as Link) })
    const keys = ['a', 'b', 'c', 'd']
    graph.looks.set('hot', {
      nodes: { keys, look: size },
      edges: { keys: ['e0', 'e1'], look: width },
    })
    dom.flushFrames()
    expect(errors).toHaveLength(2)
    graph.looks.set('hot', { nodes: { keys: [...keys], look: size } })
    dom.flushFrames()
    expect(errors).toHaveLength(2)
    points.add(row('f', null), row('g', null))
    dom.flushFrames()
    graph.looks.set('hot', { nodes: { keys: [...keys, 'f', 'g'], look: size } })
    dom.flushFrames()
    expect(errors).toHaveLength(3)
    graph.destroy()
  })
})

describe('a frozen item whose own fields throw', () => {
  it('leaves the other items drawn', () => {
    const broken = Object.freeze({
      id: 'x',
      get forward(): number {
        throw new Error('forward')
      },
    })
    const items = new LoadingSource<{ id: string; forward: number }>('ready')
    const graph = mount(defineGraph({ marks: [nodes(items, { size: (item) => item.forward })] }))
    items.add(broken, { id: 'y', forward: 3 })
    dom.flushFrames()
    expect(graph.shown().nodes).toEqual(['x', 'y'])
    expect(errors).toHaveLength(1)
    graph.destroy()
  })
})

describe('a function of an aggregated edge', () => {
  function merged(lines: LoadingSource<Link>, aggregate: object) {
    const graph = mount(
      defineGraph({
        marks: [
          nodes(ready([row('a', 1), row('b', 2), row('c', 3)])),
          edges(lines, { source: 'from', target: 'to', merge: true, aggregate }),
        ],
        layout: null,
      }),
    )
    dom.flushFrames()
    return graph
  }

  it('is reported once for the aggregated edge, however many times it is built again', () => {
    const lines = ready([link('e0', 'a', 'b', 1), link('e1', 'a', 'b', 2)])
    const graph = merged(lines, { width: (item: unknown) => v(item as Row) })
    expect(errors).toHaveLength(1)
    for (let at = 2; at < 6; at++) {
      lines.add(link(`e${at}`, 'a', 'b', at))
      dom.flushFrames()
    }
    expect(graph.count().edges).toBe(6)
    expect(errors).toHaveLength(1)
    lines.add(link('f0', 'b', 'c', 1), link('f1', 'b', 'c', 2))
    dom.flushFrames()
    expect(errors).toHaveLength(2)
    graph.destroy()
  })
})
