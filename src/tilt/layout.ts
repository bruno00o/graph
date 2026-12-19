import { type MarkLayers, maxLayerSlots } from '../core/mark-layers'
import type { TiltEngine, TiltLayout, TiltLayoutBounds, TiltPlane } from '../core/tilt-engine'
import type { Bounds } from '../core/view'
import type { ResolvedTiltOptions } from './options'
import { planeColor } from './tokens'

export function automaticTiltGap(bounds: Bounds | null): number {
  if (!bounds) return 32
  const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY)
  return Number.isFinite(span) ? Math.max(32, Math.min(240, span / 6)) : 32
}

function union(a: Bounds, b: Bounds): Bounds
function union(a: Bounds | null, b: Bounds | null): Bounds | null
function union(a: Bounds | null, b: Bounds | null): Bounds | null {
  if (!a) return b
  if (!b) return a
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  }
}

export function resolveTiltLayout(
  engine: TiltEngine,
  options: ResolvedTiltOptions,
  layers: MarkLayers,
  input: TiltLayoutBounds,
  scale = 1,
): TiltLayout {
  const bounds = input.bounds
  const maximumGap = options.gap ?? automaticTiltGap(bounds)
  const gap = maximumGap * scale
  const layerHeights = new Float32Array(layers.names.length)
  for (let at = 0; at < layers.names.length; at++) {
    const name = layers.names[at]
    if (name !== undefined) {
      const maximum = options.heights[name] ?? (at + 1) * maximumGap
      if (!Number.isFinite(Math.fround(maximum))) {
        throw new RangeError(`tilt layer ${name} must have a finite float32 height`)
      }
      layerHeights[at] = maximum * scale
    }
  }
  const nodeHeights = new Float32Array(maxLayerSlots)
  for (let slot = 0; slot < layers.nodeLayers.length && slot < maxLayerSlots; slot++) {
    const layer = layers.nodeLayers[slot] ?? -1
    nodeHeights[slot] = layer >= 0 ? (layerHeights[layer] ?? 0) : 0
  }
  const heightOf = (slot: number): number =>
    slot >= 0 && slot < maxLayerSlots ? (nodeHeights[slot] ?? 0) : 0
  const byHeight = new Map<number, Bounds>()
  let waypoints: Bounds | null = null
  for (const box of input.waypoints ?? []) {
    const height = Math.max(heightOf(box.source), heightOf(box.target))
    const existing = byHeight.get(height)
    byHeight.set(height, existing ? union(existing, box.bounds) : box.bounds)
    waypoints = union(waypoints, box.bounds)
  }
  const margin = Math.max(8, maximumGap / 8)
  const grow = (box: Bounds | null): Bounds | null =>
    box
      ? {
          minX: box.minX - margin,
          minY: box.minY - margin,
          maxX: box.maxX + margin,
          maxY: box.maxY + margin,
        }
      : null
  const planeBounds = new Map<number, Bounds>()
  for (const height of layerHeights) {
    const box = grow(union(bounds, byHeight.get(height) ?? null))
    if (box) planeBounds.set(height, box)
  }
  const given = options.planes
  const hidden = new Set(layers.hiddenNames())
  const planes: TiltPlane[] | null = given === null ? null : []
  if (planes !== null && given !== null) {
    const seen = new Set<number>()
    for (let at = 0; at < layers.names.length; at++) {
      const name = layers.names[at]
      if (name === undefined) continue
      const height = layerHeights[at] ?? 0
      if (seen.has(height)) continue
      seen.add(height)
      planes.push({
        height,
        name,
        hidden: hidden.has(name),
        fill:
          typeof given.fill === 'string'
            ? given.fill
            : (given.fill[name] ?? planeColor('plane-fill')),
        stroke:
          typeof given.stroke === 'string'
            ? given.stroke
            : (given.stroke[name] ?? planeColor('plane-stroke')),
        label:
          given.label === null
            ? null
            : typeof given.label === 'string'
              ? given.label
              : (given.label[name] ?? null),
      })
    }
  }
  return {
    engine,
    gap,
    bounds: grow(union(bounds, waypoints)),
    planeBounds,
    layerHeights,
    nodeHeights,
    planes,
  }
}

export function tiltPasses(layout: TiltLayout): {
  readonly heights: number[]
  readonly planes: ReadonlySet<number>
} {
  const planes = new Set<number>()
  for (const plane of layout.planes ?? []) planes.add(plane.height)
  return {
    heights: [...new Set([0, ...layout.layerHeights, ...layout.nodeHeights])].sort((a, b) => a - b),
    planes,
  }
}

export function tiltNodeHeight(layout: TiltLayout | null, slot: number): number {
  return layout && slot >= 0 && slot < maxLayerSlots ? (layout.nodeHeights[slot] ?? 0) : 0
}

export function tiltEdgeHeight(
  layout: TiltLayout | null,
  sourceSlot: number,
  targetSlot: number,
  fallback = 0,
): number {
  if (!layout) return fallback
  return Math.max(tiltNodeHeight(layout, sourceSlot), tiltNodeHeight(layout, targetSlot), fallback)
}
