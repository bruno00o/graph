import { describe, expect, it } from 'vitest'
import type { View } from '../types'
import {
  centeredView,
  constrainView,
  easeOut,
  edgePush,
  fitBounds,
  flatOffset,
  flatOffsetX,
  flatOffsetY,
  glideView,
  interpolateView,
  panBy,
  toScreen,
  toWorld,
  type ViewProjection,
  viewProjection,
  wheelFactor,
  wheelPixels,
  zoomAround,
  zoomAt,
} from './view'

const viewport = { width: 800, height: 600 }
const prepare = (view: View, size = viewport) => viewProjection(view, size)

describe('view', () => {
  it('converts between world and screen', () => {
    const view = { x: 10, y: -20, zoom: 2 }
    expect(toScreen(prepare(view), { x: 10, y: -20 }, { x: 0, y: 0 })).toEqual({
      x: 400,
      y: 300,
    })
    expect(
      toWorld(prepare(view), toScreen(prepare(view), { x: 3, y: 4 }, { x: 0, y: 0 }), {
        x: 0,
        y: 0,
      }),
    ).toEqual({
      x: 3,
      y: 4,
    })
  })

  it('keeps the anchor still while zooming', () => {
    const view = { x: 0, y: 0, zoom: 1 }
    const anchor = { x: 100, y: 50 }
    const before = toWorld(prepare(view), anchor, { x: 0, y: 0 })
    const next = zoomAround(view, viewport, anchor, 3)
    expect(next.zoom).toBe(3)
    const after = toWorld(prepare(next), anchor, { x: 0, y: 0 })
    expect(after.x).toBeCloseTo(before.x)
    expect(after.y).toBeCloseTo(before.y)
  })

  it('clamps zoom', () => {
    expect(zoomAround({ x: 0, y: 0, zoom: 1 }, viewport, { x: 0, y: 0 }, 1e9).zoom).toBe(64)
    const limits = { minZoom: 0.5, maxZoom: 2 }
    expect(zoomAround({ x: 0, y: 0, zoom: 1 }, viewport, { x: 0, y: 0 }, 0.1, limits).zoom).toBe(
      0.5,
    )
  })

  it('pans by screen pixels', () => {
    expect(panBy({ x: 0, y: 0, zoom: 2 }, 10, -20)).toEqual({ x: -5, y: 10, zoom: 2 })
  })

  it('fits bounds inside the padded viewport', () => {
    const sides = { top: 100, right: 100, bottom: 100, left: 100 }
    const view = fitBounds({ minX: 0, minY: 0, maxX: 200, maxY: 100 }, viewport, sides)
    expect(view).toEqual({ x: 100, y: 50, zoom: 3 })
  })

  it('centers bounds in the area left by uneven padding', () => {
    const sides = { top: 0, right: 400, bottom: 0, left: 0 }
    const view = fitBounds({ minX: 0, minY: 0, maxX: 100, maxY: 100 }, viewport, sides)
    const center = toScreen(prepare(view), { x: 50, y: 50 }, { x: 0, y: 0 })
    expect(center.x).toBeCloseTo((viewport.width - 400) / 2)
    expect(center.y).toBeCloseTo(viewport.height / 2)
  })

  it('normalizes wheel deltas', () => {
    expect(wheelFactor(100, 0, 600, 1)).toBeLessThan(1)
    expect(wheelFactor(-100, 0, 600, 1)).toBeGreaterThan(1)
    expect(wheelFactor(3, 1, 600, 1)).toBeCloseTo(wheelFactor(48, 0, 600, 1))
    expect(wheelFactor(10_000, 0, 600, 1)).toBeCloseTo(wheelFactor(120, 0, 600, 1))
  })

  it('zooms faster on a pinch, within the same step as a wheel notch', () => {
    expect(wheelFactor(-5, 0, 600, 1, true)).toBeCloseTo(Math.exp(0.05))
    expect(wheelFactor(-5, 0, 600, 1, true)).toBeGreaterThan(wheelFactor(-5, 0, 600, 1))
    expect(wheelFactor(100, 0, 600, 1, true)).toBeCloseTo(wheelFactor(120, 0, 600, 1))
    expect(wheelFactor(-4, 0, 600, 2, true)).toBeCloseTo(wheelFactor(-8, 0, 600, 1, true))
  })

  it('converts wheel deltas to pixels', () => {
    expect(wheelPixels(3, 1, 600)).toBe(48)
    expect(wheelPixels(1, 2, 600)).toBe(600)
    expect(wheelPixels(12.5, 0, 600)).toBe(12.5)
  })

  it('clamps the zoom and keeps the view inside its bounds', () => {
    const limits = { minZoom: 0.5, maxZoom: 2 }
    const box = { minX: 0, minY: 0, maxX: 1000, maxY: 1000 }
    const view = { x: 500, y: 500, zoom: 1 }
    expect(constrainView(view, viewport, limits, null)).toBe(view)
    expect(constrainView({ x: 0, y: 0, zoom: 8 }, viewport, limits, null)).toEqual({
      x: 0,
      y: 0,
      zoom: 2,
    })
    expect(
      constrainView({ x: -50, y: 2000, zoom: 1 }, viewport, limits, { box, margin: 0 }),
    ).toEqual({ x: 400, y: 700, zoom: 1 })
  })

  it('keeps a narrow area inside the view instead', () => {
    const limits = { minZoom: 0.01, maxZoom: 10 }
    const box = { minX: 0, minY: 0, maxX: 100, maxY: 100 }
    const free = { x: 30, y: 60, zoom: 1 }
    expect(constrainView(free, viewport, limits, { box, margin: 0 })).toBe(free)
    expect(
      constrainView({ x: 1000, y: -1000, zoom: 1 }, viewport, limits, { box, margin: 0 }),
    ).toEqual({ x: 400, y: -200, zoom: 1 })
  })

  it('grows the area by a margin in screen pixels', () => {
    const limits = { minZoom: 0.01, maxZoom: 10 }
    const box = { minX: 0, minY: 0, maxX: 1000, maxY: 1000 }
    expect(constrainView({ x: 0, y: 0, zoom: 2 }, viewport, limits, { box, margin: 40 })).toEqual({
      x: 180,
      y: 130,
      zoom: 2,
    })
  })

  it('pushes harder closer to an edge', () => {
    expect(edgePush(400, 800, 40)).toBe(0)
    expect(edgePush(40, 800, 40)).toBe(0)
    expect(edgePush(20, 800, 40)).toBeCloseTo(-0.5)
    expect(edgePush(0, 800, 40)).toBe(-1)
    expect(edgePush(-300, 800, 40)).toBe(-1)
    expect(edgePush(790, 800, 40)).toBeCloseTo(0.75)
    expect(edgePush(30, 100, 40)).toBe(0)
    expect(edgePush(0, 0, 40)).toBe(0)
  })

  it('interpolates zoom geometrically', () => {
    const view = interpolateView({ x: 0, y: 0, zoom: 1 }, { x: 10, y: 20, zoom: 4 }, 0.5)
    expect(view).toEqual({ x: 5, y: 10, zoom: 2 })
  })

  it('preserves zero angle fields on the flat interpolation path', () => {
    const plain = { x: 0, y: 0, zoom: 1 }
    const zero = { x: 10, y: 20, zoom: 4, yaw: 0, pitch: 0 }
    expect(interpolateView(plain, zero, 0.5)).toEqual({ x: 5, y: 10, zoom: 2, yaw: 0, pitch: 0 })
    expect(interpolateView(zero, plain, 0.5)).toEqual({ x: 5, y: 10, zoom: 2, yaw: 0, pitch: 0 })
  })

  it('glides between two views around a still point', () => {
    const at = { x: 620, y: 140 }
    const from = { x: 12, y: -30, zoom: 0.8 }
    const to = zoomAt(from, viewport, at, 3.2)
    const still = toWorld(prepare(from), at, { x: 0, y: 0 })
    for (const t of [0, 0.25, 0.5, 1]) {
      const view = glideView(from, to, viewport, at, t)
      expect(toWorld(prepare(view), at, { x: 0, y: 0 }).x).toBeCloseTo(still.x, 10)
      expect(toWorld(prepare(view), at, { x: 0, y: 0 }).y).toBeCloseTo(still.y, 10)
    }
    expect(glideView(from, to, viewport, at, 0.5).zoom).toBeCloseTo(1.6, 12)
    expect(glideView(from, to, viewport, at, 1).x).toBeCloseTo(to.x, 10)
    expect(zoomAround(from, viewport, at, 4)).toEqual(to)
  })

  it('eases out from full speed to rest', () => {
    expect(easeOut(0)).toBe(0)
    expect(easeOut(1)).toBe(1)
    expect(easeOut(0.5)).toBe(0.875)
  })

  it('keeps flat point conversions bit-identical', () => {
    let seed = 0x2f6e2b1
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 2 ** 32
    }
    const same = (actual: number, expected: number) =>
      expect(Object.is(actual, expected)).toBe(true)
    for (let index = 0; index < 256; index++) {
      const view = {
        x: (random() - 0.5) * 1e6,
        y: (random() - 0.5) * 1e6,
        zoom: 10 ** ((random() - 0.5) * 8),
      }
      const size = {
        width: Math.floor(random() * 4096),
        height: Math.floor(random() * 4096),
      }
      const point = { x: (random() - 0.5) * 1e6, y: (random() - 0.5) * 1e6 }
      const anchor = { x: random() * 4096, y: random() * 4096 }
      const projection = viewProjection(view, size, {
        a: view.zoom,
        b: 0,
        c: 0,
        d: view.zoom,
        e: 0,
      })
      const screen = projection.screen(point, { x: 0, y: 0 }, -0)
      same(screen.x, (point.x - view.x) * view.zoom + size.width / 2)
      same(screen.y, (point.y - view.y) * view.zoom + size.height / 2)
      const world = projection.world(point, { x: 0, y: 0 }, -0)
      same(world.x, (point.x - size.width / 2) / view.zoom + view.x)
      same(world.y, (point.y - size.height / 2) / view.zoom + view.y)
      const out = { x: 0, y: 0 }
      toScreen(projection, point, out, 12)
      same(out.x, screen.x)
      same(out.y, screen.y)
      toWorld(projection, point, out, 12)
      same(out.x, world.x)
      same(out.y, world.y)
      const offset = flatOffset(view, size)
      same(flatOffsetX(offset, point.x), point.x * view.zoom + offset.offsetX)
      same(flatOffsetY(offset, point.y), point.y * view.zoom + offset.offsetY)
      const centered = centeredView(projection, point, anchor)
      same(centered.x, point.x - (anchor.x - size.width / 2) / view.zoom)
      same(centered.y, point.y - (anchor.y - size.height / 2) / view.zoom)
    }
  })

  it('preserves signed zeros on the flat branch', () => {
    const zeros = [0, -0]
    const same = (actual: number, expected: number) =>
      expect(Object.is(actual, expected)).toBe(true)
    for (const vx of zeros) {
      for (const vy of zeros) {
        for (const px of zeros) {
          for (const py of zeros) {
            for (const width of zeros) {
              for (const height of zeros) {
                const view = { x: vx, y: vy, zoom: 1 }
                const size = { width, height }
                const point = { x: px, y: py }
                const projection = viewProjection(view, size, { a: 1, b: 0, c: 0, d: 1, e: 0 })
                for (const z of [0, -0, 4]) {
                  const screen = projection.screen(point, { x: 0, y: 0 }, z)
                  same(screen.x, (px - vx) * view.zoom + width / 2)
                  same(screen.y, (py - vy) * view.zoom + height / 2)
                  const world = projection.world(point, { x: 0, y: 0 }, z)
                  same(world.x, (px - width / 2) / view.zoom + vx)
                  same(world.y, (py - height / 2) / view.zoom + vy)
                }
              }
            }
          }
        }
      }
    }
  })

  it('carries both coordinates and height through prepared coefficients', () => {
    const view = { x: 10, y: -20, zoom: 2 }
    const coefficients = { a: 1.5, b: 0.25, c: -0.5, d: 2, e: 0.75 }
    const projection: ViewProjection = viewProjection(view, viewport, coefficients)
    const point = { x: 30, y: 40 }
    const height = 12
    const out = { x: 0, y: 0 }
    const screen = projection.screen(point, out, height)
    const dx = point.x - view.x
    const dy = point.y - view.y
    expect(screen.x).toBe(dx * coefficients.a + dy * coefficients.b + viewport.width / 2)
    expect(screen.y).toBe(
      dx * coefficients.c + dy * coefficients.d + height * coefficients.e + viewport.height / 2,
    )
    const world = projection.world(screen, { x: 0, y: 0 }, height)
    expect(world.x).toBeCloseTo(point.x, 10)
    expect(world.y).toBeCloseTo(point.y, 10)
    const centered = centeredView(projection, point, screen, height)
    const centeredScreen = viewProjection(centered, viewport, coefficients).screen(
      point,
      { x: 0, y: 0 },
      height,
    )
    expect(centeredScreen.x).toBeCloseTo(screen.x, 10)
    expect(centeredScreen.y).toBeCloseTo(screen.y, 10)
  })
})
