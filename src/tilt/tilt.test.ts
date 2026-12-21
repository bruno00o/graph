import { describe, expect, it } from 'vitest'
import { MarkLayers } from '../core/mark-layers'
import { type TiltEngine, type TiltLayout, tiltEngineOf } from '../core/tilt-engine'
import { type Bounds, panBy, viewProjection, zoomAround } from '../core/view'
import { nodes } from '../marks'
import type { View } from '../types'
import { stackedLayers } from './index'
import {
  automaticTiltGap,
  resolveTiltLayout,
  tiltEdgeHeight,
  tiltNodeHeight,
  tiltPasses,
} from './layout'
import { resolveTiltOptions, type TiltOptions } from './options'
import { fitTiltBounds } from './view'

const viewport = { width: 800, height: 600 }
const places = [{ id: 'a' }, { id: 'b' }]

const engine: TiltEngine = (() => {
  const factory = tiltEngineOf(stackedLayers())
  if (!factory) throw new Error('stackedLayers() did not register a tilt engine')
  return factory.create([])
})()

function layoutOf(options: TiltOptions, layers: MarkLayers, bounds: Bounds | null): TiltLayout {
  return resolveTiltLayout(engine, resolveTiltOptions(options, null), layers, { bounds })
}

describe('tilt', () => {
  it('uses the documented automatic gap and layer heights', () => {
    expect(automaticTiltGap(null)).toBe(32)
    expect(automaticTiltGap({ minX: 0, minY: 0, maxX: 600, maxY: 300 })).toBe(100)
    expect(automaticTiltGap({ minX: 0, minY: 0, maxX: 10, maxY: 10 })).toBe(32)
    expect(automaticTiltGap({ minX: 0, minY: 0, maxX: 10_000, maxY: 10 })).toBe(240)
    const layers = new MarkLayers()
    layers.setMarks([
      nodes(places, { layer: 'lower' }),
      nodes(places, { layer: 'upper' }),
      nodes(places),
    ])
    const layout = layoutOf({ heights: { upper: 500 } }, layers, {
      minX: 0,
      minY: 0,
      maxX: 600,
      maxY: 300,
    })
    expect(layout.engine).toBe(engine)
    expect(layout.gap).toBe(100)
    expect([...layout.layerHeights]).toEqual([100, 500])
    expect(tiltNodeHeight(layout, 0)).toBe(100)
    expect(tiltNodeHeight(layout, 1)).toBe(500)
    expect(tiltNodeHeight(layout, 2)).toBe(0)
    expect(tiltEdgeHeight(layout, 0, 1)).toBe(500)
    expect(layout.bounds).toEqual({ minX: -12.5, minY: -12.5, maxX: 612.5, maxY: 312.5 })
  })

  it('deduplicates planes when layers share a height', () => {
    const layers = new MarkLayers()
    layers.setMarks([nodes(places, { layer: 'a' }), nodes(places, { layer: 'b' })])
    const layout = layoutOf({ gap: 100, heights: { b: 100 } }, layers, null)
    const passes = tiltPasses(layout)
    expect([...layout.layerHeights]).toEqual([100, 100])
    expect([...passes.planes]).toEqual([100])
    expect(passes.heights).toEqual([0, 100])
    expect(passes.heights.filter((height) => passes.planes.has(height))).toEqual([100])
  })

  it('extends each plane box with the waypoints of its pass height only', () => {
    const layers = new MarkLayers()
    layers.setMarks([nodes(places, { layer: 'low' }), nodes(places, { layer: 'high' })])
    const bounds = { minX: 0, minY: 0, maxX: 600, maxY: 300 }
    const layout = resolveTiltLayout(
      engine,
      resolveTiltOptions({ gap: 100, heights: { low: 0, high: 100 } }, null),
      layers,
      {
        bounds,
        waypoints: [
          { source: 0, target: 0, bounds: { minX: 100, minY: 400, maxX: 200, maxY: 500 } },
          { source: 0, target: 1, bounds: { minX: 300, minY: -200, maxX: 400, maxY: -100 } },
        ],
      },
    )
    expect([...layout.layerHeights]).toEqual([0, 100])
    expect(layout.planeBounds?.get(0)).toEqual({
      minX: -12.5,
      minY: -12.5,
      maxX: 612.5,
      maxY: 512.5,
    })
    expect(layout.planeBounds?.get(100)).toEqual({
      minX: -12.5,
      minY: -212.5,
      maxX: 612.5,
      maxY: 312.5,
    })
    expect(layout.bounds).toEqual({ minX: -12.5, minY: -212.5, maxX: 612.5, maxY: 512.5 })
  })

  it('keeps plane boxes equal to the node bounds without waypoints', () => {
    const layers = new MarkLayers()
    layers.setMarks([nodes(places, { layer: 'low' }), nodes(places, { layer: 'high' })])
    const bounds = { minX: 0, minY: 0, maxX: 600, maxY: 300 }
    const layout = resolveTiltLayout(
      engine,
      resolveTiltOptions({ gap: 100, heights: { low: 0, high: 100 } }, null),
      layers,
      { bounds },
    )
    expect(layout.bounds).toEqual({ minX: -12.5, minY: -12.5, maxX: 612.5, maxY: 312.5 })
    expect(layout.planeBounds?.get(0)).toEqual(layout.bounds)
    expect(layout.planeBounds?.get(100)).toEqual(layout.bounds)
  })

  it('refuses a computed height that overflows float32', () => {
    const layers = new MarkLayers()
    layers.setMarks([nodes(places, { layer: 'a' }), nodes(places, { layer: 'b' })])
    expect(() => layoutOf({ gap: 3e38 }, layers, null)).toThrow(
      'tilt layer b must have a finite float32 height',
    )
  })

  it('round-trips points at their own height and caches one projection per view', () => {
    const view: View = { x: 10, y: -20, zoom: 2, yaw: 0.63, pitch: 0.91 }
    const projection = viewProjection(view, viewport)
    expect(projection.flat).toBe(false)
    expect(viewProjection(view, viewport)).toBe(projection)
    expect(viewProjection(view, { width: 801, height: 600 })).not.toBe(projection)
    expect(viewProjection({ ...view }, viewport)).not.toBe(projection)
    for (const height of [0, 40, -10]) {
      const point = { x: 30, y: 40 }
      const screen = projection.screen(point, { x: 0, y: 0 }, height)
      const world = projection.world(screen, { x: 0, y: 0 }, height)
      expect(world.x).toBeCloseTo(point.x, 10)
      expect(world.y).toBeCloseTo(point.y, 10)
    }
  })

  it('refuses a singular or non-finite projection', () => {
    const view: View = { x: 0, y: 0, zoom: 1, yaw: 0.4, pitch: 0.5 }
    expect(() => viewProjection(view, viewport, { a: 1, b: 2, c: 2, d: 4, e: 0 })).toThrow(
      RangeError,
    )
    expect(() => viewProjection(view, viewport, { a: 1, b: 0, c: 0, d: 1, e: Number.NaN })).toThrow(
      RangeError,
    )
  })

  it('pans in screen pixels through the inverse tilt', () => {
    const view: View = { x: 4, y: -8, zoom: 1.7, yaw: 0.8, pitch: 0.65 }
    const point = { x: 20, y: 30 }
    const before = viewProjection(view, viewport).screen(point, { x: 0, y: 0 }, 0)
    const next = panBy(view, 13, -7)
    const after = viewProjection(next, viewport).screen(point, { x: 0, y: 0 }, 0)
    expect(after.x - before.x).toBeCloseTo(13, 10)
    expect(after.y - before.y).toBeCloseTo(-7, 10)
    expect(next.yaw).toBe(view.yaw)
    expect(next.pitch).toBe(view.pitch)
  })

  it('fits the projected ground bounds and preserves the angles', () => {
    const view: View = { x: 0, y: 0, zoom: 1, yaw: 0.7, pitch: 0.8 }
    const bounds = { minX: -100, minY: -50, maxX: 200, maxY: 150 }
    const padding = { top: 20, right: 30, bottom: 40, left: 50 }
    const fitted = fitTiltBounds(bounds, viewport, padding, undefined, view)
    const projection = viewProjection(fitted, viewport)
    for (const x of [bounds.minX, bounds.maxX]) {
      for (const y of [bounds.minY, bounds.maxY]) {
        const point = projection.screen({ x, y }, { x: 0, y: 0 })
        expect(point.x).toBeGreaterThanOrEqual(padding.left - 1e-7)
        expect(point.x).toBeLessThanOrEqual(viewport.width - padding.right + 1e-7)
        expect(point.y).toBeGreaterThanOrEqual(padding.top - 1e-7)
        expect(point.y).toBeLessThanOrEqual(viewport.height - padding.bottom + 1e-7)
      }
    }
    expect(fitted.yaw).toBe(view.yaw)
    expect(fitted.pitch).toBe(view.pitch)
  })

  it('fits every projected corner at the supplied heights', () => {
    const view: View = { x: 0, y: 0, zoom: 1, yaw: 0.7, pitch: 0.8 }
    const bounds = { minX: -100, minY: -50, maxX: 200, maxY: 150 }
    const padding = { top: 20, right: 30, bottom: 40, left: 50 }
    const fitted = fitTiltBounds(bounds, viewport, padding, undefined, view, [0, 120, 240])
    const projection = viewProjection(fitted, viewport)
    for (const x of [bounds.minX, bounds.maxX]) {
      for (const y of [bounds.minY, bounds.maxY]) {
        for (const z of [0, 120, 240]) {
          const point = projection.screen({ x, y }, { x: 0, y: 0 }, z)
          expect(point.x).toBeGreaterThanOrEqual(padding.left - 1e-7)
          expect(point.x).toBeLessThanOrEqual(viewport.width - padding.right + 1e-7)
          expect(point.y).toBeGreaterThanOrEqual(padding.top - 1e-7)
          expect(point.y).toBeLessThanOrEqual(viewport.height - padding.bottom + 1e-7)
        }
      }
    }
  })

  it('caches layouts and frames but deduplicates warnings per graph', () => {
    const factory = tiltEngineOf(stackedLayers({ gap: 100 }))
    if (!factory) throw new Error('stackedLayers() did not register a tilt engine')
    const local = factory.create([])
    const layers = new MarkLayers()
    layers.setMarks([nodes(places, { layer: 'a' })])
    const bounds = { minX: 0, minY: 0, maxX: 600, maxY: 300 }
    const first = local.layout(layers, { bounds })
    expect(local.layout(layers, { bounds: { ...bounds } })).toBe(first)
    expect(local.layout(layers, { bounds: { ...bounds, maxX: 700 } })).not.toBe(first)
    let calls = 0
    const color = (): readonly number[] => {
      calls++
      return [0, 0, 0, 255]
    }
    const frame = local.frame(first, 1, color)
    expect(calls).toBe(2)
    expect(local.frame(first, 1, color)).toBe(frame)
    expect(calls).toBe(2)
    expect(local.frame(first, 2, color)).not.toBe(frame)
    expect(calls).toBe(4)
    const state = {
      groups: true,
      hulls: false,
      shapes: false,
      bundling: false,
      routing: false,
      waypoints: false,
      crossing: false,
      bridges: false,
      density: false,
    }
    const firstGraph = {}
    const secondGraph = {}
    expect(local.warnings(state, firstGraph)).toHaveLength(1)
    expect(local.warnings(state, firstGraph)).toEqual([])
    expect(local.warnings(state, secondGraph)).toHaveLength(1)
    expect(factory.create([]).warnings(state, firstGraph)).toEqual([])
  })

  it('zooms around a raised point without moving its screen anchor', () => {
    const view: View = { x: 4, y: -8, zoom: 1.7, yaw: 0.8, pitch: 0.65 }
    const point = { x: 20, y: 30 }
    const height = 120
    const before = viewProjection(view, viewport).screen(point, { x: 0, y: 0 }, height)
    const next = zoomAround(view, viewport, before, 1.8, undefined, height)
    const after = viewProjection(next, viewport).screen(point, { x: 0, y: 0 }, height)
    expect(after.x).toBeCloseTo(before.x, 10)
    expect(after.y).toBeCloseTo(before.y, 10)
    expect(next.yaw).toBe(view.yaw)
    expect(next.pitch).toBe(view.pitch)
  })
})
