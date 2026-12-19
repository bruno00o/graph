import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { followState } from '../core/follow'
import { geoToWorld } from '../core/geo'
import { defineGraph } from '../define-graph'
import { mountMapGraph } from '../map'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom, settleFrames } from '../testing/dom'
import { fakeMap, globeInput } from '../testing/map'
import type { Point, WaypointInput } from '../types'
import type { RenderInput } from './renderer'

vi.mock('../webgl/renderer', () => ({
  createWebglRenderer: () => ({
    ...fakeRenderer(),
    sync: (next: RenderInput) => {
      input = next
    },
  }),
  createSharedRenderer: () => ({
    ...fakeRenderer(),
    sync: (next: RenderInput) => {
      input = next
    },
  }),
}))

interface Place {
  readonly id: string
  readonly longitude: number
  readonly latitude: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly via?: readonly WaypointInput[]
  readonly over?: readonly string[]
}

let dom: FakeDom
let input: RenderInput | null = null

beforeEach(() => {
  dom = installDom()
  input = null
})

afterEach(() => {
  dom.restore()
})

async function mount(places: readonly Place[], links: readonly Link[], projection?: unknown) {
  const fake = fakeMap()
  const { map, render } = fake
  const graph = mountMapGraph(map, {
    definition: defineGraph({
      marks: [
        edges<Link>(
          links.filter((link) => link.over === undefined),
          { source: 'from', target: 'to', waypoints: 'via', width: 2 },
        ),
        edges<Link>(
          links.filter((link) => link.over !== undefined),
          { source: 'from', target: 'to', follow: 'over', width: 2 },
        ),
        nodes<Place>(places, { longitude: 'longitude', latitude: 'latitude', size: 8 }),
      ],
      layout: null,
    }),
    ariaLabel: 'map',
  })
  const draw = () => {
    for (let round = 0; round < 4; round++) {
      dom.flushFrames()
      render(projection)
    }
  }
  await vi.waitFor(() => {
    draw()
    expect(followState.create).not.toBeNull()
  })
  await settleFrames(graph, draw)
  return { graph, draw, fake }
}

function pathOf(index: number): Point[] {
  const fixed = input?.bundles?.fixed
  const count = fixed?.count[index] ?? 0
  const first = fixed?.start[index] ?? 0
  const points: Point[] = []
  for (let k = 0; k < count; k++) {
    points.push({
      x: fixed?.points[(first + k) * 2] ?? 0,
      y: fixed?.points[(first + k) * 2 + 1] ?? 0,
    })
  }
  return points
}

function widest(points: readonly Point[]): number {
  let jump = 0
  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1] as Point
    const b = points[k] as Point
    jump = Math.max(jump, Math.hypot(a.x - b.x, a.y - b.y))
  }
  return jump
}

function expectSame(found: readonly Point[], expected: readonly Point[]): void {
  expect(found.length).toBe(expected.length)
  for (let k = 0; k < found.length; k++) {
    expect(Math.abs((found[k] as Point).x - (expected[k] as Point).x)).toBeLessThan(0.3)
    expect(Math.abs((found[k] as Point).y - (expected[k] as Point).y)).toBeLessThan(0.3)
  }
}

const paris: Place = { id: 'a', longitude: 2, latitude: 48 }
const lyon: Place = { id: 'b', longitude: 6, latitude: 45 }
const rome: Place = { id: 'c', longitude: 12, latitude: 42 }

describe('followed edges on a map', () => {
  it('passes through the waypoints of its carriers, in world units', async () => {
    const { graph } = await mount(
      [paris, lyon, rome],
      [
        { id: 'e1', from: 'a', to: 'b', via: [{ longitude: 3, latitude: 50 }] },
        { id: 'e2', from: 'b', to: 'c', via: [{ longitude: 9, latitude: 40 }] },
        { id: 'f', from: 'a', to: 'c', over: ['e1', 'e2'] },
      ],
    )
    const path = pathOf(2)
    expect(path.length).toBeGreaterThan(2)
    const target = geoToWorld({ longitude: 3, latitude: 50 })
    const near = Math.min(...path.map((p) => Math.hypot(p.x - target.x, p.y - target.y)))
    expect(near).toBeLessThan(5)
    const other = geoToWorld({ longitude: 9, latitude: 40 })
    const far = Math.min(...path.map((p) => Math.hypot(p.x - other.x, p.y - other.y)))
    expect(far).toBeLessThan(5)
    const a = graph.positions.get('a') as Point
    expect(Math.hypot((path[0] as Point).x - a.x, (path[0] as Point).y - a.y)).toBeLessThan(20)
    graph.destroy()
  })

  it('does not go around the world across the antimeridian', async () => {
    const { graph } = await mount(
      [
        { id: 'a', longitude: 170, latitude: 10 },
        { id: 'b', longitude: -170, latitude: 20 },
        { id: 'c', longitude: -160, latitude: 10 },
      ],
      [
        {
          id: 'e1',
          from: 'a',
          to: 'b',
          via: [
            { longitude: 179, latitude: 15 },
            { longitude: -179, latitude: 16 },
          ],
        },
        { id: 'e2', from: 'b', to: 'c', via: [{ longitude: -165, latitude: 25 }] },
        { id: 'f', from: 'a', to: 'c', over: ['e1', 'e2'] },
      ],
    )
    const carrier = pathOf(0)
    const path = pathOf(2)
    expect(path.length).toBeGreaterThan(2)
    expect(widest(path)).toBeLessThan(40)
    expect(widest(carrier)).toBeLessThan(40)
    expect(input?.bundles?.fixed?.geo[2]).toBe(1)
    graph.destroy()
  })

  it('does not go around the world from east to west either', async () => {
    const { graph } = await mount(
      [
        { id: 'a', longitude: -160, latitude: 10 },
        { id: 'b', longitude: -170, latitude: 20 },
        { id: 'c', longitude: 170, latitude: 10 },
      ],
      [
        {
          id: 'e1',
          from: 'a',
          to: 'b',
          via: [{ longitude: -165, latitude: 25 }],
        },
        {
          id: 'e2',
          from: 'b',
          to: 'c',
          via: [
            { longitude: -179, latitude: 16 },
            { longitude: 179, latitude: 15 },
          ],
        },
        { id: 'f', from: 'a', to: 'c', over: ['e1', 'e2'] },
      ],
    )
    const path = pathOf(2)
    expect(path.length).toBeGreaterThan(2)
    expect(widest(path)).toBeLessThan(40)
    expect(input?.bundles?.fixed?.geo[2]).toBe(1)
    const first = path[0] as Point
    expect(first.x).toBeGreaterThanOrEqual(0)
    expect(first.x).toBeLessThan(512)
    graph.destroy()
  })

  it('keeps its path when the positions rebase far from the origin', async () => {
    const { graph, draw, fake } = await mount(
      [paris, lyon, rome],
      [
        { id: 'e1', from: 'a', to: 'b', via: [{ longitude: 3, latitude: 50 }] },
        { id: 'e2', from: 'b', to: 'c' },
        { id: 'f', from: 'a', to: 'c', over: ['e1', 'e2'] },
      ],
    )
    const before = pathOf(2)
    fake.camera.lng = 100
    fake.camera.lat = 10
    fake.camera.zoom = 12
    await settleFrames(graph, draw)
    expectSame(pathOf(2), before)
    fake.camera.lng = 6
    fake.camera.lat = 45
    fake.camera.zoom = 18
    await settleFrames(graph, draw)
    expectSame(pathOf(2), before)
    const b = graph.positions.get('b') as Point
    expect(b.x).toBeCloseTo(geoToWorld({ longitude: 6, latitude: 45 }).x, 6)
    graph.destroy()
  })

  it('is recomputed after the positions rebase far from the origin', async () => {
    const { graph, draw } = await mount(
      [paris, lyon, rome],
      [
        { id: 'e1', from: 'a', to: 'b', via: [{ longitude: 3, latitude: 50 }] },
        { id: 'e2', from: 'b', to: 'c' },
        { id: 'f', from: 'a', to: 'c', over: ['e1', 'e2'] },
      ],
    )
    const before = pathOf(2)
    graph.positions.set([['b', { ...geoToWorld({ longitude: 6, latitude: 40 }) }]])
    await settleFrames(graph, draw)
    const after = pathOf(2)
    expect(after).not.toEqual(before)
    const b = geoToWorld({ longitude: 6, latitude: 40 })
    expect(Math.min(...after.map((p) => Math.hypot(p.x - b.x, p.y - b.y)))).toBeLessThan(20)
    graph.destroy()
  })

  it('draws on the globe without error', async () => {
    const { graph } = await mount(
      [paris, lyon, rome],
      [
        { id: 'e1', from: 'a', to: 'b', via: [{ longitude: 3, latitude: 50 }] },
        { id: 'e2', from: 'b', to: 'c', via: [{ longitude: 9, latitude: 40 }] },
        { id: 'f', from: 'a', to: 'c', over: ['e1', 'e2'] },
      ],
      globeInput(6, 45, 3),
    )
    expect(pathOf(2).length).toBeGreaterThan(2)
    expect(input?.bundles?.isFixed(2)).toBe(true)
    graph.destroy()
  })
})
