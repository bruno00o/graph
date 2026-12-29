import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { createGraph } from '../headless'
import type { GraphCore } from '../host/graph-instance'
import { createGraphHost } from '../host/mount-graph'
import { edges, groups, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { Key, LiveSource } from '../types'
import { createZoomClusters, type FollowedZoomClusters, zoomClusters } from './index'

const { FakeWorker } = vi.hoisted(() => {
  type Handler = (event: { data: unknown }) => void
  class FakeWorker {
    static mode: 'answer' | 'missing' | 'broken' | 'hold' = 'answer'
    static handler: Handler | null = null
    static live = 0
    static posted = 0
    static held: (() => void)[] = []
    onmessage: Handler | null = null
    onerror: ((event: { preventDefault(): void }) => void) | null = null
    terminated = false

    constructor() {
      if (FakeWorker.mode === 'missing') throw new Error('no worker')
      FakeWorker.live++
    }

    postMessage(message: unknown): void {
      FakeWorker.posted++
      const reply = (): void => {
        if (this.terminated) return
        if (FakeWorker.mode === 'broken') {
          this.onerror?.({ preventDefault() {} })
          return
        }
        let answer: unknown
        const scope = globalThis as unknown as { postMessage: (data: unknown) => void }
        const original = scope.postMessage
        scope.postMessage = (data) => {
          answer = data
        }
        try {
          FakeWorker.handler?.({ data: structuredClone(message) })
        } finally {
          scope.postMessage = original
        }
        this.onmessage?.({ data: structuredClone(answer) })
      }
      if (FakeWorker.mode === 'hold') FakeWorker.held.push(reply)
      else setTimeout(reply, 0)
    }

    terminate(): void {
      if (!this.terminated) FakeWorker.live--
      this.terminated = true
    }
  }
  return { FakeWorker }
})

vi.mock('./worker?worker&inline', () => ({ default: FakeWorker }))
vi.mock('../webgl/renderer', () => ({
  createWebglRenderer: () => fakeRenderer(),
  createSharedRenderer: () => fakeRenderer(),
}))

{
  const scope = globalThis as unknown as { onmessage: unknown }
  const before = scope.onmessage
  await import('./worker')
  FakeWorker.handler = scope.onmessage as typeof FakeWorker.handler
  scope.onmessage = before
}

interface Item {
  readonly id: string
  readonly x?: number
  readonly y?: number
  readonly site?: string
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

function definitionOf(clusters: FollowedZoomClusters<Item>, items: Item[], links: Link[]) {
  return defineGraph({
    marks: [
      edges(clusters.edges, {
        name: 'merged',
        source: 'source',
        target: 'target',
        minZoom: (edge) => edge.minZoom,
        maxZoom: (edge) => edge.maxZoom,
      }),
      edges(links, { name: 'links', source: 'from', target: 'to' }),
      nodes(clusters.nodes, {
        name: 'groups',
        x: 'x',
        y: 'y',
        minZoom: (group) => group.minZoom,
        maxZoom: (group) => group.maxZoom,
      }),
      nodes(items, { name: 'items', x: 'x', y: 'y', minZoom: clusters.minZoom }),
    ],
    states: { off: { hide: true } },
    layout: null,
  })
}

function stackedOf(clusters: FollowedZoomClusters<Item>, items: Item[], links: Link[]) {
  return defineGraph({
    marks: [
      edges(clusters.edges, { name: 'merged', source: 'source', target: 'target' }),
      edges(links, { name: 'links', source: 'from', target: 'to' }),
      nodes(clusters.nodes, { name: 'groups', x: 'x', y: 'y' }),
      groups(items, { by: 'site', name: 'sites', min: 2, minZoom: clusters.minZoom }),
      nodes(items, { name: 'items', x: 'x', y: 'y', minZoom: clusters.minZoom }),
    ],
    states: { off: { hide: true } },
    layout: null,
  })
}

function current<T>(source: LiveSource<T>): Map<Key, T> {
  const found = new Map<Key, T>()
  source
    .subscribeChanges(
      (changes) => {
        for (const change of changes) found.set(change.key, change.value)
      },
      { includeInitialState: true },
    )
    .unsubscribe()
  return found
}

type Open = (definition: Parameters<typeof createGraph>[0]['definition']) => GraphCore

let dom: FakeDom
let ticker: ReturnType<typeof setInterval> | undefined
const opened: GraphCore[] = []

beforeEach(() => {
  dom = installDom()
  ticker = setInterval(() => dom.flushFrames(), 4)
  vi.stubGlobal('Worker', FakeWorker)
  FakeWorker.mode = 'answer'
  FakeWorker.posted = 0
  FakeWorker.held = []
})

afterEach(() => {
  clearInterval(ticker)
  vi.unstubAllGlobals()
  for (const graph of opened.splice(0)) graph.destroy()
  dom.restore()
})

const direct: Open = (definition) => {
  const graph = createGraph({ definition }) as unknown as GraphCore
  opened.push(graph)
  return graph
}

const page: Open = (definition) => {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(container, { definition, ariaLabel: 'graph' }, () =>
    fakeRenderer(),
  ) as unknown as GraphCore
  opened.push(graph)
  return graph
}

function describeState(clusters: FollowedZoomClusters<Item>, items: readonly Item[]): string {
  const groups = [...current(clusters.nodes).values()].map((group) =>
    JSON.stringify([
      group.key,
      group.count,
      group.members,
      group.x,
      group.y,
      group.minZoom,
      group.maxZoom,
    ]),
  )
  const merged = [...current(clusters.edges).values()].map((edge) =>
    JSON.stringify([
      edge.key,
      edge.source,
      edge.target,
      edge.count,
      edge.members,
      edge.minZoom,
      edge.maxZoom,
    ]),
  )
  return JSON.stringify([
    groups.sort(),
    merged.sort(),
    items.map((item) => clusters.minZoomOf(item.id)),
    clusters.levels,
    clusters.finestZoom,
  ])
}

async function scenario(open: Open, seed: number, size?: number): Promise<string[]> {
  const next = random(seed)
  const count = size ?? 40 + Math.floor(next() * 160)
  let items: Item[] = Array.from({ length: count }, (_, at) => {
    const center = Math.floor(next() * 6)
    return {
      id: `n${at}`,
      x: (center % 3) * 800 + (next() - 0.5) * 300,
      y: Math.floor(center / 3) * 600 + (next() - 0.5) * 300,
    }
  })
  let links: Link[] = Array.from({ length: count }, (_, at) => ({
    id: `l${at}`,
    from: `n${Math.floor(next() * count)}`,
    to: `n${Math.floor(next() * count)}`,
  }))
  const clusters = createZoomClusters<Item>({ radius: 30 + next() * 60, directed: seed % 2 === 1 })
  const graph = open(definitionOf(clusters, items, links))
  clusters.follow(graph, { nodes: 'items', edges: 'links' })
  const seen: string[] = []
  await clusters.settled()
  seen.push(describeState(clusters, items))
  for (let step = 0; step < 4; step++) {
    if (step % 2 === 0) {
      const moved: [Key, { x: number; y: number }][] = []
      for (let at = 0; at < 5; at++) {
        moved.push([`n${Math.floor(next() * count)}`, { x: next() * 1600, y: next() * 1200 }])
      }
      graph.positions.set(moved)
    } else {
      items = items.filter(() => next() > 0.1)
      items.push({ id: `m${step}`, x: next() * 1600, y: next() * 1200 })
      links = links.filter(() => next() > 0.2)
      links.push({ id: `k${step}`, from: `m${step}`, to: items[0]?.id ?? 'n0' })
      graph.update({ definition: definitionOf(clusters, items, links) })
    }
    await clusters.settled()
    seen.push(describeState(clusters, items))
  }
  expect(current(clusters.nodes).size).toBeGreaterThan(0)
  return seen
}

async function stackedScenario(open: Open, seed: number, filtered = false): Promise<string[]> {
  const next = random(seed)
  const count = 60 + Math.floor(next() * 120)
  const places = Array.from({ length: 12 }, () => ({ x: next() * 1600, y: next() * 1200 }))
  let items: Item[] = Array.from({ length: count }, (_, at) => {
    if (next() < 0.5) {
      const place = Math.floor(next() * places.length)
      const { x, y } = places[place] as { x: number; y: number }
      return { id: `n${at}`, x, y, site: `s${place}` }
    }
    return { id: `n${at}`, x: next() * 1600, y: next() * 1200 }
  })
  const links: Link[] = Array.from({ length: count }, (_, at) => ({
    id: `l${at}`,
    from: `n${Math.floor(next() * count)}`,
    to: `n${Math.floor(next() * count)}`,
  }))
  const clusters = createZoomClusters<Item>({ radius: 30 + next() * 60, filtered })
  const graph = open(stackedOf(clusters, items, links))
  clusters.follow(graph, { nodes: ['items', 'sites'], edges: 'links' })
  const seen: string[] = []
  await clusters.settled()
  const weighed = [...current(clusters.nodes).values()]
  expect(weighed.some((group) => group.count > group.members.length)).toBe(true)
  seen.push(describeState(clusters, items))
  for (let step = 0; step < 4; step++) {
    if (step % 2 === 0) {
      const keys = places.map((_, place) => graph.groups.keyOf('sites', `s${place}`))
      graph.groups.unfold(keys.filter(() => next() < 0.5))
    } else {
      items = items.map((item) =>
        item.site !== undefined && next() < 0.1 ? { id: item.id, x: next() * 1600, y: 0 } : item,
      )
      items.push({ id: `m${step}`, ...places[0], site: 's0' })
      graph.update({ definition: stackedOf(clusters, items, links) })
    }
    if (filtered) {
      const nodes = items.filter(() => next() < 0.3).map((item) => item.id)
      graph.states.set('off', { nodes, edges: links.filter(() => next() < 0.2).map((l) => l.id) })
    }
    await clusters.settled()
    seen.push(describeState(clusters, items))
  }
  return seen
}

describe('createZoomClusters off the main thread', () => {
  it('gives the same groups from a worker, without one, and in a script', async () => {
    for (let seed = 0; seed < 6; seed++) {
      FakeWorker.mode = 'answer'
      FakeWorker.posted = 0
      const fromWorker = await scenario(page, seed)
      expect(FakeWorker.posted).toBeGreaterThan(0)
      FakeWorker.mode = 'missing'
      const withoutWorker = await scenario(page, seed)
      FakeWorker.mode = 'broken'
      const afterError = await scenario(page, seed)
      FakeWorker.posted = 0
      const inScript = await scenario(direct, seed)
      expect(FakeWorker.posted).toBe(0)
      expect(fromWorker).toEqual(inScript)
      expect(withoutWorker).toEqual(inScript)
      expect(afterError).toEqual(inScript)
    }
  })

  it('gives the same groups of stacks from a worker, without one, and in a script', async () => {
    for (let seed = 0; seed < 4; seed++) {
      FakeWorker.mode = 'answer'
      FakeWorker.posted = 0
      const fromWorker = await stackedScenario(page, seed)
      expect(FakeWorker.posted).toBeGreaterThan(0)
      FakeWorker.mode = 'missing'
      const withoutWorker = await stackedScenario(page, seed)
      const inScript = await stackedScenario(direct, seed)
      expect(fromWorker).toEqual(inScript)
      expect(withoutWorker).toEqual(inScript)
    }
  })

  it('gives the same groups without the hidden nodes on every path', async () => {
    for (let seed = 0; seed < 4; seed++) {
      FakeWorker.mode = 'answer'
      const fromWorker = await stackedScenario(page, seed, true)
      FakeWorker.mode = 'missing'
      const withoutWorker = await stackedScenario(page, seed, true)
      const inScript = await stackedScenario(direct, seed, true)
      expect(inScript).not.toEqual(await stackedScenario(direct, seed))
      expect(fromWorker).toEqual(inScript)
      expect(withoutWorker).toEqual(inScript)
    }
  })

  it('drops a computation when a state hides nodes during it', async () => {
    FakeWorker.mode = 'hold'
    const items: Item[] = Array.from({ length: 30 }, (_, at) => ({ id: `n${at}`, x: at * 9, y: 0 }))
    const clusters = createZoomClusters<Item>({ filtered: true })
    const graph = page(definitionOf(clusters, items, []))
    clusters.follow(graph, { nodes: 'items' })
    const settled = clusters.settled()
    for (let tick = 0; tick < 50 && FakeWorker.held.length === 0; tick++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    expect(FakeWorker.held.length).toBe(1)
    FakeWorker.mode = 'answer'
    graph.states.set('off' as never, { nodes: ['n0', 'n1'] })
    for (const reply of FakeWorker.held.splice(0)) reply()
    expect(current(clusters.nodes).size).toBe(0)
    await settled
    await clusters.settled()
    const counts = [...current(clusters.nodes).values()].map((group) => group.count)
    expect(Math.max(...counts)).toBe(28)
    expect(clusters.minZoomOf('n0')).toBeNull()
  })

  it('gives the same groups when large changes reach the graph in batches', async () => {
    for (const seed of [11, 12]) {
      FakeWorker.mode = 'answer'
      const fromWorker = await scenario(page, seed, 3000)
      FakeWorker.mode = 'missing'
      const withoutWorker = await scenario(page, seed, 3000)
      const inScript = await scenario(direct, seed, 3000)
      expect(fromWorker).toEqual(inScript)
      expect(withoutWorker).toEqual(inScript)
    }
  }, 60_000)

  it('drops a computation when nodes move during it, and frees its worker', async () => {
    FakeWorker.mode = 'hold'
    const items: Item[] = Array.from({ length: 60 }, (_, at) => ({
      id: `n${at}`,
      x: (at % 10) * 20,
      y: Math.floor(at / 10) * 20,
    }))
    const links: Link[] = items.slice(1).map((item, at) => ({
      id: `l${at}`,
      from: `n${at}`,
      to: item.id,
    }))
    const clusters = createZoomClusters<Item>()
    const graph = page(definitionOf(clusters, items, links))
    clusters.follow(graph, { nodes: 'items', edges: 'links' })
    const settled = clusters.settled()
    for (let tick = 0; tick < 50 && FakeWorker.held.length === 0; tick++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    expect(FakeWorker.held.length).toBe(1)
    const live = FakeWorker.live
    graph.positions.set([['n0', { x: 900, y: 900 }]])
    dom.flushFrames()
    expect(FakeWorker.live).toBe(live - 1)
    FakeWorker.mode = 'answer'
    for (const reply of FakeWorker.held.splice(0)) reply()
    await settled
    await clusters.settled()
    const moved = items.map((item) => (item.id === 'n0' ? { ...item, x: 900, y: 900 } : item))
    const expected = zoomClusters(moved, links, { source: 'from', target: 'to' })
    expect(new Set(current(clusters.nodes).keys())).toEqual(
      new Set(expected.nodes.map((group) => group.key)),
    )
    expect(clusters.minZoomOf('n0')).toBe(expected.minZoomOf('n0'))
  })

  it('frees its worker when it stops or the graph goes', async () => {
    FakeWorker.mode = 'hold'
    const live = FakeWorker.live
    for (const ending of ['stop', 'destroy'] as const) {
      const items: Item[] = Array.from({ length: 30 }, (_, at) => ({
        id: `n${at}`,
        x: at * 9,
        y: 0,
      }))
      const clusters = createZoomClusters<Item>()
      const graph = page(definitionOf(clusters, items, []))
      const { stop } = clusters.follow(graph, { nodes: 'items' })
      for (let tick = 0; tick < 50 && FakeWorker.live === live; tick++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
      expect(FakeWorker.live).toBe(live + 1)
      if (ending === 'stop') stop()
      else graph.destroy()
      expect(FakeWorker.live).toBe(live)
      await expect(clusters.settled()).resolves.toBeUndefined()
    }
    FakeWorker.held = []
  })
})
