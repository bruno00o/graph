import type { BadgeCorner } from '../types'
import { badgeImageScale, badgeMinSize, badgeRingWidth, type NodeBadge, noColor } from './columns'
import { toColor, toText } from './label-text'

export const badgeCorners: readonly BadgeCorner[] = [
  'topLeft',
  'topRight',
  'bottomLeft',
  'bottomRight',
]

export interface BadgeFallbacks {
  readonly badgeFill: number
  readonly badgeInk: number
  readonly badgeRing: number
}

export type BadgePaint = (color: string | null, fallback: number) => number

export function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export function readImage(
  value: unknown,
  scaleFallback = 1,
): { src: string; scale: number; color: string | null } | null {
  if (typeof value === 'string') {
    return value === '' ? null : { src: value, scale: scaleFallback, color: null }
  }
  if (typeof value !== 'object' || value === null) return null
  const { src, scale, color } = value as Record<string, unknown>
  if (typeof src !== 'string' || src === '') return null
  return { src, scale: Math.max(0, finiteOr(scale, scaleFallback)), color: toColor(color) }
}

export function readBadge(
  corner: number,
  value: unknown,
  paint: BadgePaint,
  fallbacks: BadgeFallbacks,
): NodeBadge | null {
  if (typeof value !== 'object' || value === null) return null
  const { text, fill, color, image, stroke, strokeWidth, minSize } = value as Record<
    string,
    unknown
  >
  const icon = readImage(image, badgeImageScale)
  return {
    corner,
    text: typeof text === 'number' ? String(text) : toText(text) || null,
    fill: paint(toColor(fill), fallbacks.badgeFill),
    color: paint(toColor(color), fallbacks.badgeInk),
    ring: paint(toColor(stroke), fallbacks.badgeRing),
    ringWidth: Math.max(0, finiteOr(strokeWidth, badgeRingWidth)),
    image: icon?.src ?? null,
    imageScale: icon?.scale ?? badgeImageScale,
    imageColor: paint(icon?.color ?? null, noColor),
    minSize: Math.max(0, finiteOr(minSize, badgeMinSize)),
  }
}
