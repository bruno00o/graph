import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { followState } from '../core/follow'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom, settleFrames } from '../testing/dom'
import type { Key } from '../types'
import { internalsOf } from './internals'
import { createGraphHost, type GraphInstance } from './mount-graph'
import type { RenderInput } from './renderer'

interface Spot {
  readonly id: string
  readonly x: number
  readonly y: number
}

interface Link {
  readonly id: Key
  readonly from: string
  readonly to: string
  readonly over?: readonly Key[]
  readonly rank?: number
  readonly via?: readonly { readonly x: number; readonly y: number }[]
}

interface Setup {
  readonly spots: readonly Spot[]
  readonly carriers: readonly Link[]
  readonly lines: readonly Link[]
  readonly wide?: readonly Link[]
  readonly deep?: readonly Link[]
  readonly zoom?: number
}

type Point = [number, number]

let dom: FakeDom
let input: RenderInput | null = null
let current: GraphInstance | null = null

beforeEach(() => {
  dom = installDom()
  input = null
})

afterEach(() => {
  dom.restore()
})

function random(seed: number): () => number {
  let state = seed >>> 0 || 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
}

function definition(setup: Setup) {
  return defineGraph({
    marks: [
      edges<Link>(setup.carriers, { source: 'from', target: 'to', waypoints: 'via' }),
      edges<Link>(setup.lines, {
        source: 'from',
        target: 'to',
        follow: 'over',
        followLane: { gap: 8, rank: 'rank' },
      }),
      edges<Link>(setup.wide ?? [], {
        source: 'from',
        target: 'to',
        follow: 'over',
        followLane: { gap: 12 },
      }),
      edges<Link>(setup.deep ?? [], {
        source: 'from',
        target: 'to',
        follow: 'over',
        followLane: { gap: 8 },
      }),
      nodes<Spot>(setup.spots, { x: 'x', y: 'y', size: 4 }),
    ],
  })
}

async function mount(setup: Setup): Promise<GraphInstance> {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: definition(setup),
      ariaLabel: 'graphe',
      initialView: { x: 200, y: 150, zoom: setup.zoom ?? 2 },
    },
    () => ({
      ...fakeRenderer(),
      sync: (next) => {
        input = next
      },
    }),
  )
  current = graph
  await vi.waitFor(() => {
    dom.flushFrames()
    expect(followState.create).not.toBeNull()
  })
  await settleFrames(graph, dom.flushFrames)
  return graph
}

function pathOf(key: Key): Point[] {
  const index = current ? internalsOf(current, 'test').indexOf('edges', key) : -1
  const fixed = input?.bundles?.fixed
  const count = fixed?.count[index] ?? 0
  const first = fixed?.start[index] ?? 0
  const points: Point[] = []
  for (let k = 0; k < count; k++) {
    points.push([fixed?.points[(first + k) * 2] ?? 0, fixed?.points[(first + k) * 2 + 1] ?? 0])
  }
  return points
}

function drawnPath(setup: Setup, key: Key): Point[] {
  const all = [...setup.lines, ...(setup.wide ?? []), ...(setup.deep ?? [])]
  const link = all.find((line) => line.id === key) as Link
  const from = spotOf(setup, link.from)
  const to = spotOf(setup, link.to)
  return [[from.x, from.y], ...pathOf(key), [to.x, to.y]]
}

function spotOf(setup: Setup, id: string): Spot {
  return setup.spots.find((spot) => spot.id === id) as Spot
}

function across(
  path: readonly Point[],
  origin: Point,
  normal: Point,
  reach: number,
): number | null {
  let best: number | null = null
  for (let k = 1; k < path.length; k++) {
    const a = path[k - 1] as Point
    const b = path[k] as Point
    const ux = -normal[1]
    const uy = normal[0]
    const sa = (a[0] - origin[0]) * ux + (a[1] - origin[1]) * uy
    const sb = (b[0] - origin[0]) * ux + (b[1] - origin[1]) * uy
    if ((sa > 0 && sb > 0) || (sa < 0 && sb < 0) || sa === sb) continue
    const t = sa / (sa - sb)
    const x = a[0] + (b[0] - a[0]) * t
    const y = a[1] + (b[1] - a[1]) * t
    const side = (x - origin[0]) * normal[0] + (y - origin[1]) * normal[1]
    if (Math.abs(side) > reach) continue
    if (best === null || Math.abs(side) < Math.abs(best)) best = side
  }
  return best
}

function sideOn(setup: Setup, line: Key, carrier: Key, t = 0.5): number | null {
  const link = setup.carriers.find((c) => c.id === carrier) as Link
  const a = spotOf(setup, link.from)
  const b = spotOf(setup, link.to)
  const length = Math.hypot(b.x - a.x, b.y - a.y)
  const ux = (b.x - a.x) / length
  const uy = (b.y - a.y) / length
  const origin: Point = [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t]
  return across(drawnPath(setup, line), origin, [-uy, ux], 200)
}

function coarse(path: readonly Point[], step: number): Point[] {
  const kept: Point[] = []
  for (const point of path) {
    const last = kept[kept.length - 1]
    if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) >= step) kept.push(point)
  }
  return kept
}

function turnOf(a: Point, b: Point, c: Point): number {
  const ux = b[0] - a[0]
  const uy = b[1] - a[1]
  const vx = c[0] - b[0]
  const vy = c[1] - b[1]
  return Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy))
}

function crossings(p: readonly Point[], q: readonly Point[]): number {
  let total = 0
  for (let i = 1; i < p.length; i++) {
    for (let j = 1; j < q.length; j++) {
      const a = p[i - 1] as Point
      const b = p[i] as Point
      const c = q[j - 1] as Point
      const d = q[j] as Point
      const d1 = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
      const d2 = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])
      const d3 = (d[0] - c[0]) * (a[1] - c[1]) - (d[1] - c[1]) * (a[0] - c[0])
      const d4 = (d[0] - c[0]) * (b[1] - c[1]) - (d[1] - c[1]) * (b[0] - c[0])
      if (d1 * d2 < 0 && d3 * d4 < 0) total++
    }
  }
  return total
}

const tee: Setup = {
  spots: [
    { id: 'a', x: 0, y: 0 },
    { id: 'b', x: 400, y: 0 },
    { id: 'c', x: 800, y: 0 },
    { id: 'd', x: 400, y: 300 },
  ],
  carriers: [
    { id: 'e1', from: 'a', to: 'b' },
    { id: 'e2', from: 'b', to: 'c' },
    { id: 'e3', from: 'd', to: 'b' },
  ],
  lines: [
    { id: 'l1', from: 'a', to: 'c', over: ['e1', 'e2'] },
    { id: 'l2', from: 'd', to: 'c', over: ['e3', 'e2'] },
  ],
}

describe('lanes over shared carriers', () => {
  it('puts the line that joins from a side on that side of the shared carrier', async () => {
    const graph = await mount(tee)
    const l1 = sideOn(tee, 'l1', 'e2') ?? Number.NaN
    const l2 = sideOn(tee, 'l2', 'e2') ?? Number.NaN
    expect(l2 - l1).toBeCloseTo(4, 3)
    expect(l1 + l2).toBeCloseTo(0, 3)
    expect(sideOn(tee, 'l1', 'e1')).toBeCloseTo(0, 3)
    expect(sideOn(tee, 'l2', 'e3')).toBeCloseTo(0, 3)
    expect(crossings(pathOf('l1'), pathOf('l2'))).toBe(0)
    graph.destroy()
  })

  it('crosses two lines once, at the end of their shared carrier', async () => {
    const setup: Setup = {
      spots: [
        { id: 'a', x: 0, y: 100 },
        { id: 'e', x: 0, y: -100 },
        { id: 'b', x: 200, y: 0 },
        { id: 'c', x: 600, y: 0 },
        { id: 'd', x: 800, y: 100 },
        { id: 'f', x: 800, y: -100 },
      ],
      carriers: [
        { id: 'ab', from: 'a', to: 'b' },
        { id: 'eb', from: 'e', to: 'b' },
        { id: 'bc', from: 'b', to: 'c' },
        { id: 'cd', from: 'c', to: 'd' },
        { id: 'cf', from: 'c', to: 'f' },
      ],
      lines: [
        { id: 'l1', from: 'a', to: 'f', over: ['ab', 'bc', 'cf'] },
        { id: 'l2', from: 'e', to: 'd', over: ['eb', 'bc', 'cd'] },
      ],
    }
    const graph = await mount(setup)
    const p1 = pathOf('l1')
    const p2 = pathOf('l2')
    expect(crossings(p1, p2)).toBe(1)
    const sides = [0.2, 0.4, 0.6, 0.8].map((t) =>
      Math.sign((sideOn(setup, 'l2', 'bc', t) ?? 0) - (sideOn(setup, 'l1', 'bc', t) ?? 0)),
    )
    expect(new Set(sides).size).toBe(1)
    expect(sides[0]).toBe(1)
    graph.destroy()
  })

  it('keeps two lines in the same order along a common stretch of carriers', async () => {
    const setup: Setup = {
      spots: [
        { id: 'a', x: 0, y: 100 },
        { id: 'e', x: 0, y: -100 },
        { id: 'b', x: 200, y: 0 },
        { id: 'c', x: 400, y: 50 },
        { id: 'g', x: 600, y: 0 },
        { id: 'd', x: 800, y: 100 },
        { id: 'f', x: 800, y: -100 },
      ],
      carriers: [
        { id: 'ab', from: 'a', to: 'b' },
        { id: 'eb', from: 'e', to: 'b' },
        { id: 'bc', from: 'b', to: 'c' },
        { id: 'gc', from: 'g', to: 'c' },
        { id: 'gd', from: 'g', to: 'd' },
        { id: 'gf', from: 'g', to: 'f' },
      ],
      lines: [
        { id: 'l1', from: 'a', to: 'd', over: ['ab', 'bc', 'gc', 'gd'] },
        { id: 'l2', from: 'f', to: 'e', over: ['gf', 'gc', 'bc', 'eb'] },
      ],
    }
    const graph = await mount(setup)
    expect(crossings(pathOf('l1'), pathOf('l2'))).toBe(0)
    const bc = Math.sign((sideOn(setup, 'l2', 'bc') ?? 0) - (sideOn(setup, 'l1', 'bc') ?? 0))
    const gc = Math.sign((sideOn(setup, 'l2', 'gc') ?? 0) - (sideOn(setup, 'l1', 'gc') ?? 0))
    expect(bc).not.toBe(0)
    expect(gc).toBe(-bc)
    graph.destroy()
  })
})

interface Net {
  readonly spots: Spot[]
  readonly carriers: Link[]
  readonly around: Map<string, { carrier: string; other: string }[]>
}

function network(rand: () => number, side: number, step: number, bent = 0): Net {
  const spots: Spot[] = []
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      spots.push({
        id: `n${x}_${y}`,
        x: x * step + (rand() - 0.5) * step * 0.2,
        y: y * step + (rand() - 0.5) * step * 0.2,
      })
    }
  }
  const carriers: Link[] = []
  const around = new Map<string, { carrier: string; other: string }[]>()
  const join = (a: string, b: string): void => {
    const id = `c${carriers.length}`
    const forward = rand() < 0.5
    const link: Link = forward ? { id, from: a, to: b } : { id, from: b, to: a }
    if (rand() < bent) {
      const pa = spots.find((spot) => spot.id === link.from) as Spot
      const pb = spots.find((spot) => spot.id === link.to) as Spot
      const via = [
        {
          x: (pa.x * 2 + pb.x) / 3 + (rand() - 0.5) * 30,
          y: (pa.y * 2 + pb.y) / 3 + (rand() - 0.5) * 30,
        },
        {
          x: (pa.x + pb.x * 2) / 3 + (rand() - 0.5) * 30,
          y: (pa.y + pb.y * 2) / 3 + (rand() - 0.5) * 30,
        },
      ]
      carriers.push({ ...link, via })
    } else {
      carriers.push(link)
    }
    for (const [p, q] of [
      [a, b],
      [b, a],
    ] as const) {
      const list = around.get(p) ?? []
      list.push({ carrier: id, other: q })
      around.set(p, list)
    }
  }
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      if (x + 1 < side) join(`n${x}_${y}`, `n${x + 1}_${y}`)
      if (y + 1 < side) join(`n${x}_${y}`, `n${x}_${y + 1}`)
    }
  }
  return { spots, carriers, around }
}

function lineOn(rand: () => number, net: Net, id: string, longest: number): Link | null {
  const start = net.spots[Math.floor(rand() * net.spots.length)] as Spot
  let node = start.id
  const seen = new Set([node])
  const over: string[] = []
  const length = 1 + Math.floor(rand() * longest)
  for (let k = 0; k < length; k++) {
    const options = (net.around.get(node) ?? []).filter((option) => !seen.has(option.other))
    if (options.length === 0) break
    const pick = options[Math.floor(rand() * options.length)] as { carrier: string; other: string }
    over.push(pick.carrier)
    node = pick.other
    seen.add(node)
  }
  return over.length === 0 ? null : { id, from: start.id, to: node, over }
}

function scenario(seed: number, count: number, bent = 0, far = false): Setup {
  const rand = random(seed * 2654435761)
  const net = network(rand, 5, 100, bent)
  const lines: Link[] = []
  const wide: Link[] = []
  for (let k = 0; k < count; k++) {
    const line = lineOn(rand, net, `l${k}`, 6)
    if (!line) continue
    if (rand() < 0.3) wide.push(line)
    else lines.push(rand() < 0.3 ? { ...line, rank: Math.floor(rand() * 3) } : line)
  }
  return {
    spots: net.spots,
    carriers: net.carriers,
    lines,
    wide,
    zoom: far ? 0.5 + Math.floor(rand() * 2) * 0.5 : 2 + Math.floor(rand() * 3),
  }
}

function gapOf(setup: Setup, key: Key): number {
  return setup.wide?.some((link) => link.id === key) ? 12 : 8
}

function chainOf(setup: Setup, line: Link): Point[] {
  const points: Point[] = []
  let node = line.from
  const first = spotOf(setup, node)
  points.push([first.x, first.y])
  for (const carrier of line.over ?? []) {
    const link = setup.carriers.find((c) => c.id === carrier) as Link
    const forward = link.from === node
    node = forward ? link.to : link.from
    const via = (link.via ?? []).map((p): Point => [p.x, p.y])
    if (!forward) via.reverse()
    points.push(...via)
    const spot = spotOf(setup, node)
    points.push([spot.x, spot.y])
  }
  return points
}

function toChain(point: Point, chain: readonly Point[]): number {
  let best = Number.POSITIVE_INFINITY
  for (let k = 1; k < chain.length; k++) {
    const a = chain[k - 1] as Point
    const b = chain[k] as Point
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const length = dx * dx + dy * dy
    const t =
      length > 0
        ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / length))
        : 0
    best = Math.min(best, Math.hypot(point[0] - a[0] - t * dx, point[1] - a[1] - t * dy))
  }
  return best
}

interface Counts {
  separations: number
  badSeparations: number
  turns: number
  badTurns: number
  points: number
  farPoints: number
}

function check(setup: Setup, counts: Counts): void {
  const zoom = setup.zoom ?? 2
  const all = [...setup.lines, ...(setup.wide ?? [])]
  for (const carrier of setup.carriers) {
    if (carrier.via) continue
    const members = all.filter((line) => line.over?.includes(carrier.id))
    if (members.length < 2) continue
    for (const t of [0.25, 0.375, 0.5, 0.625, 0.75]) {
      const measured = members
        .map((line) => ({ line, side: sideOn(setup, line.id, carrier.id, t) }))
        .filter((entry): entry is { line: Link; side: number } => entry.side !== null)
        .sort((a, b) => a.side - b.side)
      counts.separations++
      if (measured.length !== members.length) {
        counts.badSeparations++
        continue
      }
      let bad = false
      for (let k = 1; k < measured.length; k++) {
        const a = measured[k - 1] as { line: Link; side: number }
        const b = measured[k] as { line: Link; side: number }
        const wanted = (gapOf(setup, a.line.id) + gapOf(setup, b.line.id)) / 2
        if (Math.abs((b.side - a.side) * zoom - wanted) > 1) bad = true
      }
      const low = (measured[0] as { side: number }).side
      const high = (measured[measured.length - 1] as { side: number }).side
      if (Math.abs(((low + high) / 2) * zoom) > 1) bad = true
      if (bad) counts.badSeparations++
    }
  }
  for (const line of all) {
    const path = coarse(pathOf(line.id), 1 / zoom)
    const chain = chainOf(setup, line)
    let sharpest = 0
    for (let k = 1; k < chain.length - 1; k++) {
      sharpest = Math.max(
        sharpest,
        turnOf(chain[k - 1] as Point, chain[k] as Point, chain[k + 1] as Point),
      )
    }
    for (let k = 1; k < path.length - 1; k++) {
      counts.turns++
      const turn = turnOf(path[k - 1] as Point, path[k] as Point, path[k + 1] as Point)
      if (turn > Math.max(Math.PI * 0.75, sharpest + Math.PI / 4)) counts.badTurns++
    }
    const lanes = all.filter((other) => other.over?.some((c) => line.over?.includes(c))).length
    const reach = (lanes * 12) / zoom + 16 + 1e-6
    for (const point of path) {
      counts.points++
      if (toChain(point, chain) > reach) counts.farPoints++
    }
  }
}

function snapshot(setup: Setup): number[][] {
  const all = [...setup.lines, ...(setup.wide ?? []), ...(setup.deep ?? [])]
  return all.map((line) => pathOf(line.id).flat())
}

describe('lanes over random networks', () => {
  for (let block = 0; block < 4; block++) {
    it(`keeps lanes apart and without spikes, block ${block}`, async () => {
      const counts: Counts = {
        separations: 0,
        badSeparations: 0,
        turns: 0,
        badTurns: 0,
        points: 0,
        farPoints: 0,
      }
      for (let seed = block * 10 + 1; seed <= block * 10 + 10; seed++) {
        const setup = scenario(seed, 18, block >= 2 ? 0.3 : 0)
        const graph = await mount(setup)
        check(setup, counts)
        graph.destroy()
        dom.restore()
        dom = installDom()
      }
      expect(counts.separations).toBeGreaterThan(20)
      expect(counts.badSeparations).toBe(0)
      expect(counts.badTurns).toBe(0)
      expect(counts.farPoints).toBe(0)
    })
  }

  for (let block = 0; block < 2; block++) {
    it(`draws the same lanes as a fresh mount after random edits, block ${block}`, async () => {
      let differing = 0
      for (let seed = block * 5 + 101; seed <= block * 5 + 105; seed++) {
        const rand = random(seed * 40503)
        const full = scenario(seed, 16)
        const pool = full.lines
        let present: Link[] = []
        const setup = (): Setup => ({ ...full, lines: present, wide: [] })
        const graph = await mount(setup())
        for (let step = 0; step < 24; step++) {
          const candidate = pool[Math.floor(rand() * pool.length)] as Link
          present = present.includes(candidate)
            ? present.filter((line) => line !== candidate)
            : [...present, candidate]
          graph.update({ definition: definition(setup()) })
          dom.flushFrames()
        }
        await settleFrames(graph, dom.flushFrames)
        const edited = snapshot(setup())
        graph.destroy()
        dom.restore()
        dom = installDom()
        const fresh = await mount(setup())
        const again = snapshot(setup())
        fresh.destroy()
        dom.restore()
        dom = installDom()
        for (let k = 0; k < edited.length; k++) {
          const a = edited[k] as number[]
          const b = again[k] as number[]
          if (a.length !== b.length || a.some((value, i) => value !== b[i])) differing++
        }
      }
      expect(differing).toBe(0)
    })
  }

  it('keeps lanes without spikes when packs are wider than the corners, zoomed out', async () => {
    const counts: Counts = {
      separations: 0,
      badSeparations: 0,
      turns: 0,
      badTurns: 0,
      points: 0,
      farPoints: 0,
    }
    for (let seed = 201; seed <= 210; seed++) {
      const setup = scenario(seed, 24, 0.3, true)
      const graph = await mount(setup)
      check(setup, counts)
      graph.destroy()
      dom.restore()
      dom = installDom()
    }
    expect(counts.badTurns).toBe(0)
    expect(counts.farPoints).toBe(0)
  })
})

describe('lanes in motion and on short or nested carriers', () => {
  it('keeps the order while a node glides and sorts again once it rests', async () => {
    const graph = await mount(tee)
    const before = (sideOn(tee, 'l2', 'e2') ?? 0) - (sideOn(tee, 'l1', 'e2') ?? 0)
    expect(before).toBeGreaterThan(0)
    const start = performance.now()
    graph.positions.set([['d', { x: 420, y: -300 }]], { duration: 400 })
    dom.runFrames(start)
    dom.runFrames(start + 300)
    const moving = { ...tee, spots: tee.spots.map((spot) => spot) }
    const during = (sideOn(moving, 'l2', 'e2') ?? 0) - (sideOn(moving, 'l1', 'e2') ?? 0)
    expect(during).toBeGreaterThan(0)
    dom.runFrames(start + 1000)
    await settleFrames(graph, dom.flushFrames)
    const after = (sideOn(tee, 'l2', 'e2') ?? 0) - (sideOn(tee, 'l1', 'e2') ?? 0)
    expect(after).toBeLessThan(0)
    await graph.settled()
    graph.destroy()
  })

  it('waits for the end of a move before it reports the graph settled', async () => {
    const graph = await mount(tee)
    const start = performance.now()
    graph.positions.set([['d', { x: 420, y: -300 }]], { duration: 400 })
    dom.runFrames(start)
    let settled = false
    void graph.settled().then(() => {
      settled = true
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(settled).toBe(false)
    dom.runFrames(start + 1000)
    dom.flushFrames()
    await vi.waitFor(() => expect(settled).toBe(true))
    graph.destroy()
  })

  it('draws the same lanes after a move as a fresh mount at the new place', async () => {
    const moved: Setup = {
      ...tee,
      spots: tee.spots.map((spot) => (spot.id === 'd' ? { id: 'd', x: 420, y: -300 } : spot)),
    }
    const graph = await mount(tee)
    graph.positions.set([['d', { x: 420, y: -300 }]])
    await settleFrames(graph, dom.flushFrames)
    const edited = snapshot(tee)
    graph.destroy()
    dom.restore()
    dom = installDom()
    const fresh = await mount(moved)
    expect(snapshot(moved)).toEqual(edited)
    fresh.destroy()
  })

  it('never folds a lane back on sections shorter than the pack', async () => {
    const spots: Spot[] = []
    const carriers: Link[] = []
    for (let k = 0; k <= 12; k++) {
      spots.push({ id: `s${k}`, x: k * 14, y: k % 2 === 0 ? 0 : 14 })
      if (k > 0) carriers.push({ id: `z${k}`, from: `s${k - 1}`, to: `s${k}` })
    }
    const over = carriers.map((carrier) => carrier.id)
    const lines: Link[] = []
    for (let k = 0; k < 8; k++) {
      const part = over.slice(k % 3, over.length - (k % 2))
      const from = `s${k % 3}`
      const to = `s${12 - (k % 2)}`
      lines.push(
        k % 2 === 0
          ? { id: `w${k}`, from, to, over: part }
          : { id: `w${k}`, from: to, to: from, over: [...part].reverse() },
      )
    }
    const setup: Setup = { spots, carriers, lines, zoom: 1 }
    const graph = await mount(setup)
    let folds = 0
    let finite = true
    for (const line of lines) {
      const path = coarse(pathOf(line.id), 1)
      for (const [x, y] of path) if (!Number.isFinite(x) || !Number.isFinite(y)) finite = false
      const chain = chainOf(setup, line)
      let sharpest = 0
      for (let k = 1; k < chain.length - 1; k++) {
        sharpest = Math.max(
          sharpest,
          turnOf(chain[k - 1] as Point, chain[k] as Point, chain[k + 1] as Point),
        )
      }
      for (let k = 1; k < path.length - 1; k++) {
        const turn = turnOf(path[k - 1] as Point, path[k] as Point, path[k + 1] as Point)
        if (turn > Math.max(Math.PI * 0.75, sharpest + Math.PI / 4)) folds++
      }
    }
    expect(finite).toBe(true)
    expect(folds).toBe(0)
    graph.destroy()
  })

  it('spreads lines that follow followed lines over the lanes of their carriers', async () => {
    const setup: Setup = {
      ...tee,
      deep: [
        { id: 'm1', from: 'a', to: 'c', over: ['l1'] },
        { id: 'm2', from: 'd', to: 'c', over: ['l2'] },
        { id: 'm3', from: 'a', to: 'c', over: ['l1'] },
      ],
    }
    const graph = await mount(setup)
    const m1 = pathOf('m1')
    const m2 = pathOf('m2')
    const m3 = pathOf('m3')
    expect(m1.length).toBeGreaterThan(2)
    expect(crossings(m1, m3)).toBe(0)
    expect(crossings(m2, m3)).toBe(0)
    const s1 = sideOn(setup, 'm1', 'e1') ?? Number.NaN
    const s3 = sideOn(setup, 'm3', 'e1') ?? Number.NaN
    expect(Math.abs(s3 - s1) * 2).toBeCloseTo(8, 3)
    graph.destroy()
  })
})
