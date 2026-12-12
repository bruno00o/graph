import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { createLegend } from '../legend/index'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { TimeValue } from '../types'
import type { GraphTimeEvent } from './events'
import { internalsOf } from './internals'
import { createGraphHost, type GraphInstance, type MountGraphOptions } from './mount-graph'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly group: string
  readonly time?: TimeValue
  readonly parent?: string
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly time?: TimeValue | readonly TimeValue[]
}

const items: Item[] = [
  { id: 'a', x: -100, y: 0, group: 'north', time: { start: 0, end: 100 } },
  { id: 'b', x: 100, y: 0, group: 'north' },
  { id: 'c', x: 0, y: 100, group: 'south', time: { start: 50 } },
  { id: 'd', x: 0, y: -100, group: 'south', time: new Date(30) },
]
const links: Link[] = [
  { id: 'ab', from: 'a', to: 'b' },
  { id: 'bc', from: 'b', to: 'c', time: { start: 60, end: 80 } },
  { id: 'bd', from: 'b', to: 'd' },
  { id: 'ac', from: 'a', to: 'c', time: { start: 10, end: 40 } },
]

function define(data: readonly Item[] = items, fade = 0, edgeData: readonly Link[] = links) {
  return defineGraph({
    marks: [
      edges<Link>(edgeData, { source: 'from', target: 'to', time: 'time' }),
      nodes<Item>(data, {
        x: 'x',
        y: 'y',
        color: 'group',
        time: 'time',
        parent: (item) => item.parent ?? null,
      }),
    ],
    interaction: { lasso: true, select: 'multiple' },
    time: { fade },
  })
}

let dom: FakeDom

function mount(options: Partial<MountGraphOptions> = {}, data: readonly Item[] = items) {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    { definition: define(data), ariaLabel: 'graph', ...options },
    () => fakeRenderer(),
  )
  graph.view.set({ x: 0, y: 0, zoom: 1 })
  dom.flushFrames()
  return graph as unknown as GraphInstance
}

function screenOf(graph: GraphInstance, key: string) {
  const position = graph.positions.get(key)
  if (!position) throw new Error(`no position for ${key}`)
  return graph.view.toScreen(position)
}

function middle(graph: GraphInstance, from: string, to: string) {
  const a = screenOf(graph, from)
  const b = screenOf(graph, to)
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

describe('time window', () => {
  beforeEach(() => {
    dom = installDom()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })

  afterEach(() => {
    vi.useRealTimers()
    dom.restore()
  })

  it('sets, reads and announces the window', () => {
    const graph = mount()
    const events: GraphTimeEvent[] = []
    graph.on('timechange', (event) => events.push(event))
    expect(graph.time.get()).toBeNull()
    graph.time.set({ start: new Date(10), end: 20 })
    expect(graph.time.get()).toEqual({ start: 10, end: 20 })
    expect(graph.store.get().time).toEqual({ start: 10, end: 20 })
    graph.time.set({ start: 10, end: 20 })
    graph.time.set(null)
    expect(events.map((event) => event.time)).toEqual([{ start: 10, end: 20 }, null])
    expect(() => graph.time.set({ start: 5, end: 1 })).toThrow(RangeError)
    expect(() => graph.time.set({ start: Number.NaN })).toThrow(RangeError)
  })

  it('starts from the initial window', () => {
    const graph = mount({ initialTime: { start: 60, end: 70 } })
    expect(graph.time.get()).toEqual({ start: 60, end: 70 })
  })

  it('neither picks elements out of the window nor edges whose end is out of it', () => {
    const graph = mount({ initialTime: { start: 0, end: 10 } })
    expect(graph.pick(screenOf(graph, 'a'))?.key).toBe('a')
    expect(graph.pick(screenOf(graph, 'c'))).toBeNull()
    expect(graph.pick(middle(graph, 'a', 'b'))?.key).toBe('ab')
    expect(graph.pick(middle(graph, 'b', 'c'))).toBeNull()
    graph.time.set({ start: 65, end: 66 })
    dom.flushFrames()
    expect(graph.pick(screenOf(graph, 'c'))?.key).toBe('c')
    expect(graph.pick(middle(graph, 'b', 'c'))?.key).toBe('bc')
    graph.time.set({ start: 85, end: 90 })
    dom.flushFrames()
    expect(graph.pick(middle(graph, 'b', 'c'))).toBeNull()
    graph.time.set({ start: 120, end: 130 })
    dom.flushFrames()
    expect(graph.pick(screenOf(graph, 'a'))).toBeNull()
    expect(graph.pick(screenOf(graph, 'b'))?.key).toBe('b')
  })

  it('shows an instant from the start of the window, not at its end', () => {
    const graph = mount({ initialTime: { start: 30, end: 31 } })
    expect(graph.pick(screenOf(graph, 'd'))?.key).toBe('d')
    graph.time.set({ start: 29, end: 30 })
    dom.flushFrames()
    expect(graph.pick(screenOf(graph, 'd'))).toBeNull()
    graph.time.set({ start: 30, end: 30 })
    dom.flushFrames()
    expect(graph.pick(screenOf(graph, 'd'))?.key).toBe('d')
  })

  it('moves the keyboard focus over nodes in the window only', () => {
    const graph = mount({ initialTime: { start: 0, end: 10 } })
    graph.focus.set({ kind: 'node', key: 'a' })
    graph.element.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    )
    dom.flushFrames()
    expect(graph.focus.get()?.key).toBe('a')
    graph.time.set(null)
    dom.flushFrames()
    graph.element.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    )
    dom.flushFrames()
    expect(graph.focus.get()?.key).toBe('c')
  })

  it('counts only the elements in the window in the legend', () => {
    const graph = mount({ initialTime: { start: 0, end: 10 } })
    const legend = createLegend(graph)
    const counts = () => {
      const color = legend.store.state.color
      return color?.type === 'categories' ? color.items.map((item) => [item.value, item.nodes]) : []
    }
    expect(counts()).toEqual([['north', 2]])
    graph.time.set({ start: 60, end: 70 })
    dom.flushFrames()
    vi.runAllTimers()
    expect(counts()).toEqual([
      ['north', 2],
      ['south', 1],
    ])
    graph.time.set({ start: 120, end: 130 })
    dom.flushFrames()
    vi.runAllTimers()
    expect(counts()).toEqual([
      ['north', 1],
      ['south', 1],
    ])
    legend.destroy()
  })

  it('searches paths over the elements in the window with visible', () => {
    const graph = mount({ initialTime: { start: 85, end: 90 } })
    expect(graph.paths.shortest('b', 'c')?.edges).toEqual(['bc'])
    expect(graph.paths.shortest('b', 'c', { visible: true })).toBeNull()
    expect(graph.paths.reach('b', { visible: true }).nodes).toEqual(['b', 'a'])
  })

  it('sends requests to onTimeChange in controlled mode', () => {
    const requests: GraphTimeEvent[] = []
    const graph = mount({ time: null, onTimeChange: (event) => requests.push(event) })
    const changes: GraphTimeEvent[] = []
    graph.on('timechange', (event) => changes.push(event))
    graph.time.set({ start: 1, end: 2 })
    expect(requests).toEqual([{ time: { start: 1, end: 2 } }])
    expect(graph.time.get()).toBeNull()
    graph.update({ time: { start: 1, end: 2 } })
    expect(graph.time.get()).toEqual({ start: 1, end: 2 })
    expect(changes).toEqual([{ time: { start: 1, end: 2 } }])
    graph.time.set({ start: 1, end: 2 })
    expect(requests).toHaveLength(1)
  })

  it('gives a folded group the time of the edges it gathers', () => {
    const nested: Item[] = [
      { id: 'g', x: 0, y: 0, group: 'north' },
      { id: 'a', x: -100, y: 0, group: 'north', parent: 'g', time: { start: 0, end: 100 } },
      { id: 'b', x: 100, y: 0, group: 'north', parent: 'g' },
      { id: 'c', x: 0, y: 100, group: 'south', time: { start: 50 } },
      { id: 'd', x: 0, y: -100, group: 'south', time: 30 },
    ]
    const graph = mount({ initialFolded: ['g'] }, nested)
    const scene = internalsOf(graph, 'test').scene
    const spans: number[][] = []
    for (let index = 0; index < scene.edges.capacity; index++) {
      if (scene.edges.alive[index] !== 1 || !scene.edges.time.timed(index)) continue
      spans.push([scene.edges.time.start[index] ?? 0, scene.edges.time.end[index] ?? 0])
    }
    expect(spans).toEqual([[10, 80]])
  })

  it('spans the periods of the edges a folded group gathers', () => {
    const nested: Item[] = [
      { id: 'g', x: 0, y: 0, group: 'north' },
      { id: 'a', x: -100, y: 0, group: 'north', parent: 'g' },
      { id: 'b', x: 100, y: 0, group: 'north', parent: 'g' },
      { id: 'c', x: 0, y: 100, group: 'south' },
    ]
    const listed: Link[] = [
      { id: 'ac', from: 'a', to: 'c', time: [{ start: 20, end: 30 }, 50] },
      {
        id: 'bc',
        from: 'b',
        to: 'c',
        time: [
          { start: 10, end: 15 },
          { start: 60, end: 70 },
        ],
      },
    ]
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      { definition: define(nested, 0, listed), ariaLabel: 'graph', initialFolded: ['g'] },
      () => fakeRenderer(),
    )
    dom.flushFrames()
    const scene = internalsOf(graph, 'test').scene
    const spans: number[][] = []
    for (let index = 0; index < scene.edges.capacity; index++) {
      if (scene.edges.alive[index] !== 1 || !scene.edges.time.timed(index)) continue
      spans.push([scene.edges.time.start[index] ?? 0, scene.edges.time.end[index] ?? 0])
    }
    expect(spans).toEqual([[10, 70]])
    graph.destroy()
  })

  it('forgets the time of removed nodes', () => {
    const graph = mount()
    const scene = internalsOf(graph, 'test').scene
    expect(scene.nodes.time.count).toBe(3)
    graph.update({ definition: define(items.slice(0, 2)) })
    dom.flushFrames()
    expect(scene.nodes.time.count).toBe(1)
  })
})

interface Span {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly kind?: string
  readonly time?: TimeValue | readonly TimeValue[]
}

const hubs: Item[] = [
  { id: 'a', x: -100, y: 0, group: 'north' },
  { id: 'b', x: 100, y: 0, group: 'north' },
  { id: 'c', x: 0, y: 100, group: 'south' },
]

const spans: Span[] = [
  { id: 'e1', from: 'a', to: 'b', time: { start: 0, end: 10 } },
  { id: 'e2', from: 'a', to: 'b', time: { start: 20, end: 30 } },
  { id: 'e3', from: 'a', to: 'b', time: { start: 40, end: 50 } },
]

function mountSpans(
  data: readonly Span[],
  window: { start: number; end: number },
  merge: Record<string, unknown> | boolean = { min: 2 },
) {
  const definition = defineGraph({
    marks: [
      edges<Span>(data, { source: 'from', target: 'to', time: 'time', merge }),
      nodes<Item>(hubs, {
        x: 'x',
        y: 'y',
        parent: (item) => item.parent ?? null,
      }),
    ],
    states: { off: { hide: true } },
  })
  return mount({ definition, initialTime: window }, hubs)
}

function between(graph: GraphInstance, from: string, to: string): readonly string[] {
  return (graph.paths.shortest(from, to, { visible: true })?.edges ?? []).map(String)
}

describe('paths over merged edges in a time window', () => {
  beforeEach(() => {
    dom = installDom()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })

  afterEach(() => {
    vi.useRealTimers()
    dom.restore()
  })

  it('takes the members that meet the window, not the carrier', () => {
    const graph = mountSpans(spans, { start: 41, end: 45 })
    expect(graph.count().shown.edges).toBe(1)
    expect(between(graph, 'a', 'b')).toEqual(['e3'])
    graph.time.set({ start: 21, end: 22 })
    expect(between(graph, 'a', 'b')).toEqual(['e2'])
    graph.time.set({ start: 0, end: 5 })
    expect(between(graph, 'a', 'b')).toEqual(['e1'])
    expect(graph.paths.reach('a', { visible: true }).edges).toEqual(['e1'])
    graph.time.set({ start: 42, end: 60 })
    expect(graph.paths.reach('b', { visible: true }).edges).toEqual(['e3'])
    graph.destroy()
  })

  it('leaves no way across the gap between the members', () => {
    const graph = mountSpans(spans, { start: 12, end: 15 })
    expect(graph.count().shown.edges).toBe(1)
    expect(graph.paths.shortest('a', 'b', { visible: true })).toBeNull()
    expect(graph.paths.reach('a', { visible: true }).nodes).toEqual(['a'])
    expect(graph.paths.shortest('a', 'b')?.cost).toBe(1)
    graph.destroy()
  })

  it('reads every period of a member', () => {
    const periods: Span[] = [
      {
        id: 'e1',
        from: 'a',
        to: 'b',
        time: [
          { start: 0, end: 10 },
          { start: 40, end: 50 },
        ],
      },
      { id: 'e2', from: 'a', to: 'b', time: { start: 20, end: 30 } },
    ]
    const graph = mountSpans(periods, { start: 42, end: 44 })
    expect(between(graph, 'a', 'b')).toEqual(['e1'])
    graph.time.set({ start: 22, end: 24 })
    expect(between(graph, 'a', 'b')).toEqual(['e2'])
    graph.time.set({ start: 12, end: 14 })
    expect(between(graph, 'a', 'b')).toEqual([])
    graph.destroy()
  })

  it('keeps members without a time and open periods', () => {
    const open: Span[] = [
      { id: 'e1', from: 'a', to: 'b', time: { start: 40 } },
      { id: 'e2', from: 'a', to: 'b' },
    ]
    const graph = mountSpans(open, { start: 0, end: 5 })
    expect(between(graph, 'a', 'b')).toEqual(['e2'])
    graph.time.set({ start: 45, end: 46 })
    expect(new Set(graph.paths.reach('a', { visible: true }).edges)).toEqual(new Set(['e1', 'e2']))
    graph.destroy()
  })

  it('leaves the edges unmerged alone', () => {
    const graph = mountSpans(spans, { start: 41, end: 45 }, false)
    expect(between(graph, 'a', 'b')).toEqual(['e3'])
    graph.time.set({ start: 12, end: 15 })
    expect(between(graph, 'a', 'b')).toEqual([])
    graph.destroy()
  })

  it('goes over a merged edge only while it is not hidden', () => {
    const graph = mountSpans(spans, { start: 0, end: 60 })
    expect(between(graph, 'a', 'b')).toHaveLength(1)
    graph.states.set('off', { edges: ['e1', 'e2', 'e3'] })
    expect(graph.paths.shortest('a', 'b', { visible: true })).toBeNull()
    graph.states.set('off', { edges: ['e1', 'e2'] })
    expect(between(graph, 'a', 'b')).toHaveLength(1)
    graph.states.set('off', { edges: [] })
    graph.time.set({ start: 21, end: 22 })
    expect(between(graph, 'a', 'b')).toEqual(['e2'])
    graph.states.set('off', { edges: ['e1', 'e2', 'e3'] })
    expect(graph.paths.shortest('a', 'b', { visible: true })).toBeNull()
    graph.destroy()
  })

  it('takes the members of an edge that stands for a folded group', () => {
    const folded: Item[] = [
      { id: 'a1', x: -100, y: 0, group: 'north', parent: 'g' },
      { id: 'a2', x: -100, y: 50, group: 'north', parent: 'g' },
      { id: 'g', x: -100, y: 25, group: 'north' },
      { id: 'b', x: 100, y: 0, group: 'south' },
    ]
    const links: Span[] = [
      { id: 'e1', from: 'a1', to: 'b', time: { start: 0, end: 10 } },
      { id: 'e2', from: 'a2', to: 'b', time: { start: 20, end: 30 } },
      { id: 'e3', from: 'a1', to: 'b', time: { start: 40, end: 50 } },
    ]
    const definition = defineGraph({
      marks: [
        edges<Span>(links, { source: 'from', target: 'to', time: 'time' }),
        nodes<Item>(folded, { x: 'x', y: 'y', parent: (item) => item.parent ?? null }),
      ],
    })
    const graph = mount({ definition, initialFolded: ['g'], initialTime: { start: 22, end: 25 } })
    expect(graph.paths.shortest('g', 'b', { visible: true })?.edges).toEqual(['e2'])
    graph.time.set({ start: 41, end: 45 })
    expect(graph.paths.shortest('g', 'b', { visible: true })?.edges).toEqual(['e3'])
    graph.time.set({ start: 12, end: 15 })
    expect(graph.paths.shortest('g', 'b', { visible: true })).toBeNull()
    graph.destroy()
  })

  it('takes the members of an edge merged into one for a folded group', () => {
    const folded: Item[] = [
      { id: 'a1', x: -100, y: 0, group: 'north', parent: 'g' },
      { id: 'a2', x: -100, y: 50, group: 'north', parent: 'g' },
      { id: 'g', x: -100, y: 25, group: 'north' },
      { id: 'b', x: 100, y: 0, group: 'south' },
    ]
    const links: Span[] = [
      { id: 'e1', from: 'a1', to: 'b', kind: 'x', time: { start: 0, end: 10 } },
      { id: 'e2', from: 'a2', to: 'b', kind: 'y', time: { start: 20, end: 30 } },
      { id: 'e3', from: 'a1', to: 'b', kind: 'z', time: { start: 40, end: 50 } },
    ]
    const definition = defineGraph({
      marks: [
        edges<Span>(links, {
          source: 'from',
          target: 'to',
          time: 'time',
          merge: { by: 'kind', foldedAsOne: true },
        }),
        nodes<Item>(folded, { x: 'x', y: 'y', parent: (item) => item.parent ?? null }),
      ],
    })
    const graph = mount({ definition, initialFolded: ['g'], initialTime: { start: 22, end: 25 } })
    expect(graph.count().shown.edges).toBe(1)
    expect(graph.paths.shortest('g', 'b', { visible: true })?.edges).toEqual(['e2'])
    graph.time.set({ start: 41, end: 45 })
    expect(graph.paths.shortest('g', 'b', { visible: true })?.edges).toEqual(['e3'])
    graph.time.set({ start: 12, end: 15 })
    expect(graph.paths.shortest('g', 'b', { visible: true })).toBeNull()
    graph.groups.unfold(['g'])
    expect(graph.paths.shortest('a1', 'b', { visible: true })).toBeNull()
    graph.destroy()
  })
  it('matches a plain search over the members in the window on random graphs', () => {
    let state = 7
    const random = (): number => {
      state = (state * 1664525 + 1013904223) >>> 0
      return state / 4294967296
    }
    const count = 8
    const people: Item[] = Array.from({ length: count }, (_, at) => ({
      id: `n${at}`,
      x: at * 40,
      y: (at % 3) * 40,
      group: 'north',
    }))
    let bad = 0
    for (let round = 0; round < 25; round++) {
      const data: Span[] = []
      for (let at = 0; at < 22; at++) {
        const from = Math.floor(random() * count)
        let to = Math.floor(random() * count)
        if (to === from) to = (to + 1) % count
        const pick = random()
        let time: Span['time']
        if (pick > 0.2) {
          const start = Math.floor(random() * 80)
          const first = { start, end: start + 1 + Math.floor(random() * 15) }
          if (pick > 0.6) {
            const later = first.end + 1 + Math.floor(random() * 20)
            time = [first, { start: later, end: later + 1 + Math.floor(random() * 10) }]
          } else time = first
        }
        data.push({ id: `e${at}`, from: `n${from}`, to: `n${to}`, ...(time ? { time } : {}) })
      }
      const definition = defineGraph({
        marks: [
          edges<Span>(data, { source: 'from', target: 'to', time: 'time', merge: true }),
          nodes<Item>(people, { x: 'x', y: 'y' }),
        ],
      })
      const start = Math.floor(random() * 90)
      const window = { start, end: start + 1 + Math.floor(random() * 12) }
      const graph = mount({ definition, initialTime: window }, people)
      const meets = (link: Span): boolean => {
        if (link.time === undefined) return true
        const list = Array.isArray(link.time) ? link.time : [link.time]
        return list.some((period) => {
          const span = period as { start: number; end: number }
          return span.start < window.end && span.end > window.start
        })
      }
      const alive = data.filter(meets)
      const from = `n${Math.floor(random() * count)}`
      const levels = new Map<string, number>([[from, 0]])
      for (let queue = [from]; queue.length > 0; ) {
        const next: string[] = []
        for (const at of queue) {
          for (const link of alive) {
            const other = link.from === at ? link.to : link.to === at ? link.from : null
            if (other === null || levels.has(other)) continue
            levels.set(other, (levels.get(at) ?? 0) + 1)
            next.push(other)
          }
        }
        queue = next
      }
      const reach = graph.paths.reach(from, { visible: true })
      const ids = new Set(alive.map((link) => link.id))
      if (new Set(reach.nodes).size !== levels.size) bad++
      if (reach.nodes.some((key) => !levels.has(String(key)))) bad++
      if (reach.edges.some((key) => !ids.has(String(key)))) bad++
      for (let to = 0; to < count; to++) {
        const found = graph.paths.shortest(from, `n${to}`, { visible: true })
        const expected = levels.get(`n${to}`)
        if ((found?.cost ?? null) !== (expected ?? null)) bad++
        if (found?.edges.some((key) => !ids.has(String(key)))) bad++
      }
      graph.destroy()
    }
    expect(bad).toBe(0)
  })
})
