import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { followState } from '../core/follow'
import { type Outline, type RouteShape, shapeRoute } from '../core/route-shape'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom, settleFrames } from '../testing/dom'
import { followCornerRadius } from './follow'
import { createGraphHost } from './mount-graph'
import type { RenderInput } from './renderer'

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

type Point = readonly [number, number]

let dom: FakeDom
let input: RenderInput | null = null

function zigzag(vertices: number): Point[] {
  const points: Point[] = []
  for (let k = 0; k < vertices; k++) points.push([k * 100, (k % 2) * 100])
  return points
}

async function followed(chain: readonly Point[]): Promise<Point[]> {
  const items: Item[] = chain.map(([x, y], k) => ({ id: `n${k}`, x, y }))
  const links: Link[] = []
  for (let k = 0; k + 1 < chain.length; k++) {
    links.push({ id: `e${k}`, from: `n${k}`, to: `n${k + 1}` })
  }
  links.push({
    id: 'f',
    from: 'n0',
    to: `n${chain.length - 1}`,
    over: links.map((link) => link.id),
  })
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [
          edges<Link>(links, { source: 'from', target: 'to', follow: 'over' }),
          nodes<Item>(items, { x: 'x', y: 'y', size: 6 }),
        ],
      }),
      ariaLabel: 'graphe',
      initialView: { x: 0, y: 0, zoom: 1 },
    },
    () => ({
      ...fakeRenderer(),
      sync: (next) => {
        input = next
      },
    }),
  )
  await vi.waitFor(() => {
    dom.flushFrames()
    expect(followState.create).not.toBeNull()
  })
  await settleFrames(graph, dom.flushFrames)
  const fixed = input?.bundles?.fixed
  const index = links.length - 1
  const count = fixed?.count[index] ?? 0
  const first = fixed?.start[index] ?? 0
  const points: Point[] = []
  for (let k = 0; k < count; k++) {
    points.push([fixed?.points[(first + k) * 2] ?? 0, fixed?.points[(first + k) * 2 + 1] ?? 0])
  }
  graph.destroy()
  return points
}

function toPolyline(points: readonly Point[], x: number, y: number): number {
  let best = Number.POSITIVE_INFINITY
  for (let k = 0; k + 1 < points.length; k++) {
    const [ax, ay] = points[k] as Point
    const [bx, by] = points[k + 1] as Point
    const dx = bx - ax
    const dy = by - ay
    const length = dx * dx + dy * dy
    const t = length > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0
    best = Math.min(best, Math.hypot(ax + dx * t - x, ay + dy * t - y))
  }
  return best
}

function outline(x: number, y: number): Outline {
  return { x, y, shape: 0, radius: 3, halfWidth: 3, halfHeight: 3, corner: 0, trim: 3 }
}

beforeEach(() => {
  dom = installDom()
  input = null
})

afterEach(() => {
  dom.restore()
})

describe('long followed chains', () => {
  it('keeps every point of a 41 carrier zigzag on its rounded chain', async () => {
    const chain = zigzag(42)
    const path = await followed(chain)
    const reach = followCornerRadius
    expect(path.length).toBeGreaterThan(41 * 8)
    for (const [x, y] of path) {
      if (toPolyline(chain, x, y) <= 0.5) continue
      let onArc = false
      for (let k = 1; k + 1 < chain.length; k++) {
        const [vx, vy] = chain[k] as Point
        const [ax, ay] = chain[k - 1] as Point
        const [bx, by] = chain[k + 1] as Point
        const la = Math.hypot(ax - vx, ay - vy)
        const lb = Math.hypot(bx - vx, by - vy)
        const cx = vx + ((ax - vx) / la + (bx - vx) / lb) * reach
        const cy = vy + ((ay - vy) / la + (by - vy) / lb) * reach
        if (Math.abs(Math.hypot(x - cx, y - cy) - reach) <= 0.5) onArc = true
      }
      expect(onArc).toBe(true)
    }
    for (let k = 1; k + 1 < chain.length; k++) {
      const [vx, vy] = chain[k] as Point
      const rounded = path.filter(
        ([x, y]) => Math.hypot(x - vx, y - vy) < reach * 1.5 && toPolyline(chain, x, y) > 1,
      )
      expect(rounded.length).toBeGreaterThanOrEqual(5)
      expect(toPolyline(path, vx, vy)).toBeLessThan(reach * (Math.SQRT2 - 1) + 0.5)
    }
  })

  it('draws a short chain as the routing shape did', async () => {
    const chain = zigzag(3)
    const path = await followed(chain)
    const flat = chain.flat()
    const last = chain[chain.length - 1] as Point
    const shape: RouteShape = { xs: [], ys: [], curved: [], count: 0, room: 0 }
    shapeRoute(flat, 0, chain.length, followCornerRadius, outline(0, 0), outline(...last), shape)
    const before: Point[] = []
    for (let k = 1; k < shape.count - 1; k++) before.push([shape.xs[k] ?? 0, shape.ys[k] ?? 0])
    for (const [x, y] of path) {
      expect(Math.min(...before.map(([bx, by]) => Math.hypot(bx - x, by - y)))).toBeLessThan(1e-6)
    }
    const drawn: Point[] = [chain[0] as Point, ...path, last]
    for (const [x, y] of before) expect(toPolyline(drawn, x, y)).toBeLessThan(1e-6)
  })
})
