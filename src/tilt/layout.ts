import { type MarkLayers, maxLayerSlots } from '../core/mark-layers'
import type { TiltEngine, TiltLayout, TiltPlane } from '../core/tilt-engine'
import type { Bounds } from '../core/view'
import type { ResolvedTiltOptions } from './options'
import { planeColor } from './tokens'

export function automaticTiltGap(bounds: Bounds | null): number {
  if (!bounds) return 32
  const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY)
  return Number.isFinite(span) ? Math.max(32, Math.min(240, span / 6)) : 32
}

export function resolveTiltLayout(
  engine: TiltEngine,
  options: ResolvedTiltOptions,
  layers: MarkLayers,
  bounds: Bounds | null,
  scale = 1,
): TiltLayout {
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
  const margin = Math.max(8, maximumGap / 8)
  const planeBounds = bounds
    ? {
        minX: bounds.minX - margin,
        minY: bounds.minY - margin,
        maxX: bounds.maxX + margin,
        maxY: bounds.maxY + margin,
      }
    : null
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
  return { engine, gap, bounds: planeBounds, layerHeights, nodeHeights, planes }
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
