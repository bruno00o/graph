import { type BadgeFallbacks, badgeCorners, readBadge } from '../core/badges'
import { cornerCodes, dashCodes, type NodeBadge } from '../core/columns'
import { flowSpeed } from '../core/flow'
import type { ResolvedStateStyle, StateBadgeSet, StateBuffers } from '../core/state-buffers'
import { isBuiltInState, styleFor } from '../core/state-names'
import { withoutUndefined } from '../core/without-undefined'
import type { ResolvedDefinition } from '../resolved-definition'
import { builtInStyles, defaults, haloLimit, haloWidth } from '../theme/tokens'
import type { StateBadges, StateLook } from '../types'
import type { StateRegistry } from './state-registry'

function haloOf(halo: StateLook['halo']): number | undefined {
  if (halo === undefined) return undefined
  if (typeof halo !== 'object') return halo ? haloWidth : 0
  return Math.min(halo.width ?? haloWidth, haloLimit)
}

export function resolveStyle(
  style: StateLook & { readonly raise?: boolean | undefined },
  id: (color: string) => number,
): ResolvedStateStyle {
  const color = (value: string | null | undefined) => (value == null ? undefined : id(value))
  const ringed = style.outlineWidth !== undefined || style.outline !== undefined
  return {
    opacity: style.opacity,
    strokeWidth: style.strokeWidth,
    halo: haloOf(style.halo),
    haloColor: typeof style.halo === 'object' ? color(style.halo.color) : undefined,
    label: style.label,
    fill: color(style.fill),
    stroke: color(style.stroke),
    outline: color(style.outline),
    labelColor: color(style.labelColor),
    flow: style.flow === undefined ? undefined : flowSpeed(style.flow),
    dash: style.dash === undefined ? undefined : dashCodes[style.dash],
    raise: style.raise,
    hide: style.hide,
    outlineWidth: ringed ? (style.outlineWidth ?? defaults.nodeOutlineWidth) : undefined,
  }
}

function resolveBadges(
  badges: StateBadges | undefined,
  id: (color: string) => number,
): StateBadgeSet | null {
  if (!badges) return null
  const paint = (color: string | null, fallback: number) => (color === null ? fallback : id(color))
  const fallbacks: BadgeFallbacks = {
    badgeFill: id(defaults.badgeFill),
    badgeInk: id(defaults.badgeInk),
    badgeRing: id(defaults.badgeRing),
  }
  const set: (NodeBadge | null | undefined)[] = [undefined, undefined, undefined, undefined]
  for (const corner of badgeCorners) {
    const badge = badges[corner]
    if (badge === undefined) continue
    const code = cornerCodes[corner]
    set[code] = badge === null ? null : readBadge(code, badge, paint, fallbacks)
  }
  return set
}

export function applyStateStyles(
  states: ResolvedDefinition['states'],
  registry: StateRegistry,
  buffers: StateBuffers,
  id: (color: string) => number,
  grouped: boolean,
): void {
  const edgeHide = buffers.edgeHide
  for (const kind of ['nodes', 'edges', 'shapes'] as const) {
    registry.names.forEach((name) => {
      const bit = registry.bit(name)
      const own = styleFor(states[name], kind)
      const style = isBuiltInState(name)
        ? { ...builtInStyles[kind][name], ...(own && withoutUndefined(own)) }
        : own
      const others = style?.others
      buffers.setStyle(
        kind,
        bit,
        style ? resolveStyle(style, id) : null,
        others ? resolveStyle({ ...others, raise: undefined }, id) : null,
      )
      if (kind === 'nodes') buffers.setBadges(bit, resolveBadges(style?.badges, id))
      if (kind === 'edges' && own?.partial) {
        buffers.setStyle(kind, bit - 1, resolveStyle(own.partial, id))
      }
    })
    for (let bit = registry.bitCount; bit < 32; bit++) {
      buffers.setStyle(kind, bit, null)
      if (kind === 'nodes') buffers.setBadges(bit, null)
    }
  }
  if (buffers.edgeHide !== edgeHide && grouped) registry.refresh()
}
