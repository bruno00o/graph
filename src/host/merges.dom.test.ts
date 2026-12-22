import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { GraphDefinition, TimeValue } from '../types'
import type { GraphMergeEvent, GraphTarget } from './events'
import { internalsOf } from './internals'
import { createGraphHost, type MountGraphOptions } from './mount-graph'

interface Place {
  readonly id: string
  readonly parent: string | null
  readonly x: number
  readonly y: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly kind: string
}

interface Timed extends Link {
  readonly time: TimeValue
}

const placed: Place[] = [
  { id: 'a', parent: null, x: -100, y: 0 },
  { id: 'b', parent: null, x: 100, y: 0 },
  { id: 'c', parent: null, x: 300, y: 0 },
]

const links: Link[] = [
  { id: 'ab1', from: 'a', to: 'b', kind: 'x' },
  { id: 'ab2', from: 'a', to: 'b', kind: 'x' },
  { id: 'ab3', from: 'a', to: 'b', kind: 'x' },
  { id: 'bc1', from: 'b', to: 'c', kind: 'x' },
]

let dom: FakeDom

function definition(next: readonly Link[] = links, openMerges = false): GraphDefinition {
  return defineGraph({
    marks: [
      edges<Link>(next, {
        name: 'links',
        source: 'from',
        target: 'to',
        color: 'kind',
        merge: { by: 'kind' },
      }),
      nodes<Place>(placed, { x: 'x', y: 'y' }),
    ],
    interaction: { select: 'multiple', openMerges },
  })
}

function mount(options: Partial<MountGraphOptions> = {}, next: readonly Link[] = links) {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: definition(next, options.definition === undefined),
      ariaLabel: 'graph',
      ...options,
    },
    () => fakeRenderer(),
  )
  graph.view.set({ x: 0, y: 0, zoom: 1 })
  dom.flushFrames()
  return graph
}

type Graph = ReturnType<typeof mount>

function doubleClick(graph: Graph, at: { x: number; y: number }) {
  graph.element.querySelector('canvas')?.dispatchEvent(
    new MouseEvent('dblclick', {
      clientX: at.x,
      clientY: at.y,
      bubbles: true,
      cancelable: true,
    }),
  )
  dom.flushFrames()
}

function send(graph: Graph, type: string, at: { x: number; y: number }, shiftKey = false) {
  graph.element.querySelector('canvas')?.dispatchEvent(
    new PointerEvent(type, {
      clientX: at.x,
      clientY: at.y,
      button: 0,
      pointerId: 1,
      shiftKey,
      bubbles: true,
    }),
  )
}

function click(graph: Graph, at: { x: number; y: number }) {
  send(graph, 'pointerdown', at)
  send(graph, 'pointerup', at)
  dom.flushFrames()
}

function middle(graph: Graph, from: string, to: string) {
  const a = graph.positions.get(from) ?? { x: 0, y: 0 }
  const b = graph.positions.get(to) ?? { x: 0, y: 0 }
  return graph.view.toScreen({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
}

function lanePoint(graph: Graph): { x: number; y: number } {
  const from = graph.positions.get('a') ?? { x: 0, y: 0 }
  const to = graph.positions.get('b') ?? { x: 0, y: 0 }
  const zoom = graph.store.get().view.zoom
  for (let offset = -40; offset <= 40; offset += 2) {
    const at = graph.view.toScreen({
      x: (from.x + to.x) / 2,
      y: (from.y + to.y) / 2 + offset / zoom,
    })
    if (graph.pick(at)?.kind === 'edge') return at
  }
  throw new Error('no member under the pointer')
}

describe('opening one merged edge', () => {
  beforeEach(() => {
    dom = installDom()
  })

  afterEach(() => {
    dom.restore()
  })

  it('draws the members of an open aggregate and closes it back', () => {
    const graph = mount()
    const id = graph.merges.of('ab1')
    expect(id).not.toBeNull()
    expect(graph.merges.of('bc1')).not.toBeNull()
    expect(graph.merges.of('bc1')).not.toBe(id)
    expect(graph.count().shown.edges).toBe(2)
    graph.merges.open([id ?? ''])
    dom.flushFrames()
    expect(graph.merges.opened()).toEqual([id])
    expect(graph.merges.isOpen(id ?? '')).toBe(true)
    expect(graph.merges.of('ab2')).toBe(id)
    expect(graph.count().shown.edges).toBe(4)
    graph.merges.close([id ?? ''])
    dom.flushFrames()
    expect(graph.merges.opened()).toEqual([])
    expect(graph.merges.isOpen(id ?? '')).toBe(false)
    expect(graph.count().shown.edges).toBe(2)
  })

  it('reads the same members of an aggregate, open or closed', () => {
    const graph = mount()
    const id = graph.merges.of('ab1') ?? ''
    expect(graph.merges.members(id)).toEqual(['ab1', 'ab2', 'ab3'])
    const target = graph.pick(middle(graph, 'a', 'b'))
    if (target?.kind === 'edge') expect(graph.merges.members(id)).toEqual(target.aggregate?.keys)
    graph.merges.open([id])
    dom.flushFrames()
    expect(graph.merges.members(id)).toEqual(['ab1', 'ab2', 'ab3'])
    graph.merges.close([id])
    dom.flushFrames()
    expect(graph.merges.members(id)).toEqual(['ab1', 'ab2', 'ab3'])
  })

  it('reads the members of an aggregate after a member arrives', () => {
    const graph = mount()
    const id = graph.merges.of('ab1') ?? ''
    const added = [...links, { id: 'ab4', from: 'a', to: 'b', kind: 'x' }]
    graph.update({ definition: definition(added, false) })
    dom.flushFrames()
    expect(graph.merges.members(id)).toEqual(['ab1', 'ab2', 'ab3', 'ab4'])
  })

  it('holds only the members of the time window with aggregateMembers window', () => {
    const timed: Timed[] = [
      { id: 'ab1', from: 'a', to: 'b', kind: 'x', time: { start: 0, end: 10 } },
      { id: 'ab2', from: 'a', to: 'b', kind: 'x', time: { start: 20, end: 30 } },
      { id: 'ab3', from: 'a', to: 'b', kind: 'x', time: { start: 40, end: 50 } },
    ]
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      {
        definition: defineGraph({
          marks: [
            edges<Timed>(timed, {
              name: 'links',
              source: 'from',
              target: 'to',
              time: 'time',
              merge: { by: 'kind' },
              aggregateMembers: 'window',
            }),
            nodes<Place>(placed, { x: 'x', y: 'y' }),
          ],
        }),
        ariaLabel: 'graph',
        initialTime: { start: 0, end: 15 },
      },
      () => fakeRenderer(),
    )
    dom.flushFrames()
    const id = graph.merges.of('ab1') ?? ''
    expect(graph.merges.members(id)).toEqual(['ab1'])
    graph.time.set({ start: 25, end: 45 })
    dom.flushFrames()
    expect(graph.merges.members(id)).toEqual(['ab2', 'ab3'])
    graph.time.set(null)
    dom.flushFrames()
    expect(graph.merges.members(id)).toEqual(['ab1', 'ab2', 'ab3'])
  })

  it('gives the same empty frozen list for an unknown or gone identifier', () => {
    const graph = mount()
    const id = graph.merges.of('ab1') ?? ''
    const empty = graph.merges.members('x')
    expect(empty).toEqual([])
    expect(graph.merges.members('x')).toBe(empty)
    expect(Object.isFrozen(empty)).toBe(true)
    const gone = links.filter((link) => !link.id.startsWith('ab'))
    graph.update({ definition: definition(gone, false) })
    dom.flushFrames()
    expect(graph.merges.members(id)).toBe(empty)
  })

  it('reads an empty list of members of a destroyed graph', () => {
    const graph = mount()
    const id = graph.merges.of('ab1') ?? ''
    graph.destroy()
    expect(graph.merges.members(id)).toEqual([])
  })

  it('opens a merged edge on double-click and closes it on one of its members', () => {
    const graph = mount()
    const id = graph.merges.of('ab1')
    const at = middle(graph, 'a', 'b')
    expect(graph.pick(at)).toMatchObject({ kind: 'edge', key: 'ab1' })
    doubleClick(graph, at)
    expect(graph.merges.opened()).toEqual([id])
    expect(graph.count().shown.edges).toBe(4)
    doubleClick(graph, lanePoint(graph))
    expect(graph.merges.opened()).toEqual([])
    expect(graph.count().shown.edges).toBe(2)
  })

  it('leaves the double-click to the page when the handler prevents it', () => {
    const graph = mount()
    const at = middle(graph, 'a', 'b')
    doubleClick(graph, at)
    const id = graph.merges.opened()[0] ?? ''
    expect(id).not.toBe('')
    graph.merges.set([])
    dom.flushFrames()
    const stop = graph.on('doubleclick', (event) => event.originalEvent.preventDefault())
    doubleClick(graph, at)
    expect(graph.merges.opened()).toEqual([])
    stop()
    doubleClick(graph, at)
    expect(graph.merges.opened()).toEqual([id])
  })

  it('does nothing on double-click without the option', () => {
    const graph = mount({ definition: definition(links, false) })
    doubleClick(graph, middle(graph, 'a', 'b'))
    expect(graph.merges.opened()).toEqual([])
  })

  it('asks before opening in controlled mode, and answers the requests in order', () => {
    const asked: GraphMergeEvent[] = []
    const graph = mount({
      openMerges: [],
      onMergeChange: (event) => asked.push({ ...event }),
    })
    const id = graph.merges.of('ab1') ?? ''
    graph.merges.open([id])
    dom.flushFrames()
    expect(asked).toEqual([{ openMerges: [id] }])
    expect(graph.merges.isOpen(id)).toBe(false)
    expect(graph.store.get().openMerges).toEqual([])
    graph.update({ openMerges: [id] })
    dom.flushFrames()
    expect(graph.merges.isOpen(id)).toBe(true)
    expect(graph.count().shown.edges).toBe(4)
    graph.merges.close([id])
    dom.flushFrames()
    expect(asked).toEqual([{ openMerges: [id] }, { openMerges: [] }])
    graph.update({ openMerges: [] })
    dom.flushFrames()
    expect(graph.merges.opened()).toEqual([])
    expect(graph.count().shown.edges).toBe(2)
  })

  it('sends the latest request when the parent answers an older one', () => {
    const asked: GraphMergeEvent[] = []
    const graph = mount({
      openMerges: [],
      onMergeChange: (event) => asked.push({ ...event }),
    })
    const id = graph.merges.of('ab1') ?? ''
    graph.merges.toggle(id)
    graph.merges.toggle(id)
    graph.merges.toggle(id)
    dom.flushFrames()
    expect(asked.map((event) => event.openMerges.length)).toEqual([1, 0, 1])
    graph.update({ openMerges: [] })
    dom.flushFrames()
    expect(graph.merges.opened()).toEqual([])
    graph.merges.close([id])
    dom.flushFrames()
    expect(asked).toHaveLength(4)
    expect(asked[3]?.openMerges).toEqual([])
  })

  it('keeps an identifier whose aggregate left and opens it when it comes back', () => {
    const graph = mount()
    const id = graph.merges.of('ab1') ?? ''
    graph.merges.open([id])
    dom.flushFrames()
    const gone = links.filter((link) => !link.id.startsWith('ab'))
    graph.update({ definition: definition(gone, false) })
    dom.flushFrames()
    expect(graph.count().shown.edges).toBe(1)
    expect(graph.merges.of('ab1')).toBeNull()
    expect(graph.merges.opened()).toEqual([id])
    graph.update({ definition: definition(links, false) })
    dom.flushFrames()
    expect(graph.merges.of('ab1')).toBe(id)
    expect(graph.merges.isOpen(id)).toBe(true)
    expect(graph.count().shown.edges).toBe(4)
  })

  it('opens at mount and replaces the open merged edges with set', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const probe = createGraphHost(container, { definition: definition(), ariaLabel: 'graph' }, () =>
      fakeRenderer(),
    )
    const id = probe.merges.of('ab1') ?? ''
    probe.destroy()
    const graph = mount({ initialOpenMerges: [id] })
    expect(graph.merges.isOpen(id)).toBe(true)
    expect(graph.count().shown.edges).toBe(4)
    graph.merges.set([])
    dom.flushFrames()
    expect(graph.merges.opened()).toEqual([])
    expect(graph.count().shown.edges).toBe(2)
  })

  it('draws the members of an open aggregate toward a folded group', () => {
    const nested: Place[] = [
      { id: 'g', parent: null, x: -100, y: 0 },
      { id: 'a', parent: 'g', x: -100, y: 0 },
      { id: 'b', parent: null, x: 100, y: 0 },
    ]
    const grouped: Link[] = [
      { id: 'ab1', from: 'a', to: 'b', kind: 'x' },
      { id: 'ab2', from: 'a', to: 'b', kind: 'x' },
    ]
    const container = document.createElement('div')
    document.body.append(container)
    const graph = createGraphHost(
      container,
      {
        definition: defineGraph({
          marks: [
            edges<Link>(grouped, { name: 'links', source: 'from', target: 'to', merge: true }),
            nodes<Place>(nested, { x: 'x', y: 'y', parent: 'parent' }),
          ],
          interaction: { select: 'multiple' },
        }),
        ariaLabel: 'graph',
        initialFolded: ['g'],
      },
      () => fakeRenderer(),
    )
    dom.flushFrames()
    expect(graph.count().shown.edges).toBe(1)
    expect(graph.pick(middle(graph, 'g', 'b'))).toMatchObject({ kind: 'edge', key: 'ab1' })
    const id = graph.merges.of('ab1')
    expect(id).not.toBeNull()
    graph.merges.open([id ?? ''])
    dom.flushFrames()
    expect(graph.count().shown.edges).toBe(2)
    graph.merges.close([id ?? ''])
    dom.flushFrames()
    expect(graph.count().shown.edges).toBe(1)
  })

  it('keeps the selection of a merged edge through opening and closing', () => {
    const graph = mount()
    const id = graph.merges.of('ab1') ?? ''
    click(graph, middle(graph, 'a', 'b'))
    expect(graph.store.get().selection.edges).toEqual(['ab1', 'ab2', 'ab3'])
    graph.merges.open([id])
    dom.flushFrames()
    expect(graph.store.get().selection.edges).toEqual(['ab1', 'ab2', 'ab3'])
    expect(graph.count().shown.edges).toBe(4)
    graph.merges.close([id])
    dom.flushFrames()
    expect(graph.store.get().selection.edges).toEqual(['ab1', 'ab2', 'ab3'])
    expect(graph.count().shown.edges).toBe(2)
    expect(graph.pick(middle(graph, 'a', 'b'))).toMatchObject({ kind: 'edge', key: 'ab1' })
  })

  it('does not relayout on opening', () => {
    const graph = mount()
    const id = graph.merges.of('ab1') ?? ''
    const before = graph.positions.get('a')
    graph.merges.open([id])
    dom.flushFrames()
    expect(graph.positions.get('a')).toEqual(before)
    expect(graph.store.get().layout.running).toBe(false)
  })

  it('reads the last state of a destroyed graph and changes nothing', () => {
    const graph = mount()
    const id = graph.merges.of('ab1') ?? ''
    graph.merges.open([id])
    dom.flushFrames()
    graph.destroy()
    expect(graph.merges.opened()).toEqual([id])
    expect(graph.merges.isOpen(id)).toBe(true)
    expect(graph.merges.of('ab1')).toBeNull()
    graph.merges.toggle(id)
    graph.merges.open(['x'])
    graph.merges.close([id])
    graph.merges.set([])
    expect(graph.merges.opened()).toEqual([id])
  })

  it('emits mergechange on changes and not twice for the same list', () => {
    const graph = mount()
    const heard: GraphMergeEvent[] = []
    graph.on('mergechange', (event) => heard.push({ ...event }))
    const id = graph.merges.of('ab1') ?? ''
    graph.merges.open([id])
    dom.flushFrames()
    graph.merges.open([id])
    dom.flushFrames()
    expect(heard).toEqual([{ openMerges: [id] }])
    graph.merges.toggle(id)
    dom.flushFrames()
    expect(heard).toEqual([{ openMerges: [id] }, { openMerges: [] }])
  })

  it('warns in development when a string is passed for a list', () => {
    const graph = mount()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    graph.merges.open('ab1' as never)
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })
})

describe('a merged edge that changes during the press', () => {
  const without = (...gone: readonly string[]) => links.filter((link) => !gone.includes(link.id))

  function pressed(graph: Graph, during: () => void, shiftKey = false, share = 0.5) {
    const clicks: (GraphTarget | null)[] = []
    graph.on('click', ({ target }) => clicks.push(target))
    const at = graph.view.toScreen({ x: -100 + 200 * share, y: 0 })
    send(graph, 'pointerdown', at, shiftKey)
    during()
    dom.flushFrames()
    send(graph, 'pointerup', at, shiftKey)
    return clicks
  }

  beforeEach(() => {
    dom = installDom()
  })

  afterEach(() => {
    dom.restore()
  })

  it.each([
    ['ab1', ['ab2', 'ab3']],
    ['ab2', ['ab1', 'ab3']],
    ['ab3', ['ab1', 'ab2']],
  ])('clicks and selects the edges left when %s is removed', (gone, left) => {
    const graph = mount()
    const clicks = pressed(graph, () => graph.update({ definition: definition(without(gone)) }))
    expect(clicks).toMatchObject([{ kind: 'edge', key: left[0], aggregate: { keys: left } }])
    expect(graph.selection.get().edges).toEqual(left)
  })

  it('clicks the only edge left as an edge of its own', () => {
    const graph = mount()
    const next = definition(without('ab1', 'ab2'))
    const clicks = pressed(graph, () => graph.update({ definition: next }))
    expect(clicks).toMatchObject([{ kind: 'edge', key: 'ab3', datum: links[2] }])
    expect(clicks[0]).not.toHaveProperty('aggregate')
    expect(graph.selection.get().edges).toEqual(['ab3'])
  })

  it('gives no click once all its edges are removed', () => {
    const graph = mount()
    const next = definition(without('ab1', 'ab2', 'ab3'))
    expect(pressed(graph, () => graph.update({ definition: next }))).toEqual([])
    expect(graph.selection.get().edges).toEqual([])
  })

  it('adds only the edges left to the selection with a modifier', () => {
    const graph = mount()
    graph.selection.set({ edges: ['bc1'] })
    pressed(graph, () => graph.update({ definition: definition(without('ab2')) }), true)
    expect(graph.selection.get().edges).toEqual(['bc1', 'ab1', 'ab3'])
  })

  it('selects only the edges left when the click removes one', () => {
    const graph = mount()
    graph.on('click', () => {
      graph.update({ definition: definition(without('ab2')) })
      graph.count()
    })
    click(graph, middle(graph, 'a', 'b'))
    expect(graph.selection.get().edges).toEqual(['ab1', 'ab3'])
  })

  it('gives the edges left to the click of a tool', () => {
    const graph = mount()
    internalsOf(graph, 'test').tool({
      down: () => true,
      move: () => {},
      up: () => true,
      cursor: () => null,
      key: () => false,
    })
    const next = definition(without('ab1'))
    const clicks = pressed(graph, () => graph.update({ definition: next }))
    expect(clicks).toMatchObject([{ key: 'ab2', aggregate: { keys: ['ab2', 'ab3'] } }])
  })

  describe('drawn in halves', () => {
    const both = [...links.slice(0, 3), { id: 'ba1', from: 'b', to: 'a', kind: 'x' }]
    const halved = (next: readonly Link[]) =>
      defineGraph({
        marks: [
          edges<Link>(next, {
            source: 'from',
            target: 'to',
            merge: { directed: false, min: 1, halves: true },
            aggregate: {
              ends: { source: { color: () => 'back' }, target: { color: () => 'forth' } },
            },
          }),
          nodes<Place>(placed, { x: 'x', y: 'y' }),
        ],
      })
    const left = (...gone: readonly string[]) =>
      halved(both.filter((link) => !gone.includes(link.id)))

    it('keeps to the direction of the half', () => {
      const graph = mount({ definition: halved(both) })
      const during = () => graph.update({ definition: left('ab1') })
      const clicks = pressed(graph, during, false, 0.75)
      expect(clicks).toMatchObject([{ key: 'ab2', direction: 'forward', end: 'target' }])
      expect(graph.selection.get().edges).toEqual(['ab2', 'ab3'])
    })

    it('gives no click once the edges of the half are removed', () => {
      const graph = mount({ definition: halved(both) })
      const during = () => graph.update({ definition: left('ba1') })
      expect(pressed(graph, during, false, 0.25)).toEqual([])
      expect(graph.selection.get().edges).toEqual([])
    })
  })
})
