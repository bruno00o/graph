import { containerShape } from '../core/columns'
import { nodeLabelSize } from '../core/label-metrics'
import { boundingRadius } from '../core/node-shape'
import type {
  TiltGesture,
  TiltGestureCenter,
  TiltGestureCenterSource,
  TiltGestureContext,
} from '../core/tilt-engine'
import { centeredView, type Viewport, viewProjection } from '../core/view'
import type { Point, View } from '../types'
import type { ResolvedTiltOptions } from './options'
import { createTiltPinch } from './touch'
import { fitTiltBounds } from './view'

export const verticalRange = 240
const yawPerPixel = 0.006
export const flatPitch = 0.03
export const flatDuration = 160
const keyDuration = 200
const keyPitch = Math.PI / 18
const keyYaw = Math.PI / 12
const framePadding = 32

interface Drag {
  readonly start: Point
  readonly view: View
  readonly center: TiltGestureCenter
  readonly anchor: Point
}

interface CenterCache {
  readonly shown: object
  readonly version: number
  readonly layout: TiltGestureCenterSource['layout']
  readonly center: TiltGestureCenter | null
}

const centerCaches = new WeakMap<object, CenterCache>()

export function centerTiltGesture(source: TiltGestureCenterSource): TiltGestureCenter | null {
  const cached = centerCaches.get(source.nodes)
  if (
    cached?.shown === source.shown &&
    cached.version === source.version &&
    cached.layout === source.layout
  ) {
    return cached.center
  }
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  let worldMinX = Number.POSITIVE_INFINITY
  let worldMinY = Number.POSITIVE_INFINITY
  let worldMaxX = Number.NEGATIVE_INFINITY
  let worldMaxY = Number.NEGATIVE_INFINITY
  let minHeight = Number.POSITIVE_INFINITY
  let maxHeight = Number.NEGATIVE_INFINITY
  let reach = 0
  let overlay = 0
  for (const key of source.keys) {
    const index = source.index(key)
    if (index < 0 || source.nodes.shape[index] === containerShape) continue
    const x = source.positions.x(index)
    const y = source.positions.y(index)
    const height = source.layout.engine.height(source.layout, source.nodes, index)
    const radius = boundingRadius(source.nodes, index)
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
    minHeight = Math.min(minHeight, height)
    maxHeight = Math.max(maxHeight, height)
    if (source.nodes.screenUnits[index] === 1) {
      reach = Math.max(reach, radius)
    } else {
      worldMinX = Math.min(worldMinX, x - radius)
      worldMinY = Math.min(worldMinY, y - radius)
      worldMaxX = Math.max(worldMaxX, x + radius)
      worldMaxY = Math.max(worldMaxY, y + radius)
    }
    let badges = 0
    for (const badge of source.nodes.badges[index] ?? []) {
      badges = Math.max(badges, badge.minSize + badge.ringWidth + (badge.text?.length ?? 0) * 4)
    }
    const length = Math.max(
      source.nodes.label[index]?.length ?? 0,
      source.nodes.secondary[index]?.length ?? 0,
    )
    const size = source.nodes.labelSize[index] || nodeLabelSize
    const width = source.nodes.labelMaxWidth[index] || length * size * 0.6
    const labels = length > 0 ? size * 2 + width : 0
    overlay = Math.max(overlay, (source.nodes.outlineWidth[index] ?? 0) + badges + labels)
  }
  const margin = Math.max(8, source.layout.gap / 8)
  const nodeBounds = {
    minX: Math.min(minX, worldMinX) - margin,
    minY: Math.min(minY, worldMinY) - margin,
    maxX: Math.max(maxX, worldMaxX) + margin,
    maxY: Math.max(maxY, worldMaxY) + margin,
  }
  const planeBounds = source.layout.planes === null ? null : source.layout.bounds
  const bounds = planeBounds
    ? {
        minX: Math.min(nodeBounds.minX, planeBounds.minX),
        minY: Math.min(nodeBounds.minY, planeBounds.minY),
        maxX: Math.max(nodeBounds.maxX, planeBounds.maxX),
        maxY: Math.max(nodeBounds.maxY, planeBounds.maxY),
      }
    : nodeBounds
  let low = Math.min(0, minHeight)
  let high = Math.max(0, maxHeight)
  if (source.layout.planes !== null) {
    for (const height of source.layout.layerHeights) {
      low = Math.min(low, height)
      high = Math.max(high, height)
    }
  }
  const center =
    maxX < minX
      ? null
      : {
          point: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
          height: (minHeight + maxHeight) / 2,
          bounds,
          low,
          high,
          reach,
          overlay,
          growth: (zoom: number) => source.nodes.sizeScales.most(zoom),
        }
  centerCaches.set(source.nodes, {
    shown: source.shown,
    version: source.version,
    layout: source.layout,
    center,
  })
  return center
}

function heightScale(pitch: number, maxPitch: number): number {
  return maxPitch > 0 ? Math.min(1, Math.max(0, pitch) / maxPitch) : 0
}

function withAngles(view: View, yaw: number, pitch: number): View {
  const next = { ...view }
  if (yaw === 0) delete next.yaw
  else next.yaw = yaw
  if (pitch === 0) delete next.pitch
  else next.pitch = pitch
  return next
}

export function fallbackCenter(view: View): TiltGestureCenter {
  return {
    point: { x: view.x, y: view.y },
    height: 0,
    bounds: { minX: view.x, minY: view.y, maxX: view.x, maxY: view.y },
    low: 0,
    high: 0,
    reach: 0,
    overlay: 0,
    growth: () => 1,
  }
}

export function screen(
  view: View,
  viewport: Viewport,
  center: TiltGestureCenter,
  maxPitch: number,
): Point {
  return viewProjection(view, viewport).screen(
    center.point,
    { x: 0, y: 0 },
    center.height * heightScale(view.pitch ?? 0, maxPitch),
  )
}

function framed(
  context: TiltGestureContext,
  view: View,
  center: TiltGestureCenter,
  pitch: number,
  maxPitch: number,
): View {
  const viewport = context.viewport()
  if (!(viewport.width > 0 && viewport.height > 0)) return view
  const projection = viewProjection(view, viewport)
  const scale = heightScale(pitch, maxPitch)
  const low = center.low * scale
  const high = center.high * scale
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const x of [center.bounds.minX, center.bounds.maxX]) {
    for (const y of [center.bounds.minY, center.bounds.maxY]) {
      for (const height of [low, high]) {
        const point = projection.screen({ x, y }, { x: 0, y: 0 }, height)
        minX = Math.min(minX, point.x)
        minY = Math.min(minY, point.y)
        maxX = Math.max(maxX, point.x)
        maxY = Math.max(maxY, point.y)
      }
    }
  }
  const padding = framePadding + center.overlay + center.reach * center.growth(view.zoom)
  minX -= padding
  minY -= padding
  maxX += padding
  maxY += padding
  if (minX >= 0 && minY >= 0 && maxX <= viewport.width && maxY <= viewport.height) {
    return view
  }
  const limits = context.limits()
  return fitTiltBounds(
    center.bounds,
    viewport,
    { top: padding, right: padding, bottom: padding, left: padding },
    { minZoom: limits.minZoom, maxZoom: Math.min(view.zoom, limits.maxZoom) },
    view,
    [low, high],
  )
}

export function target(
  context: TiltGestureContext,
  from: View,
  center: TiltGestureCenter,
  anchor: Point,
  yaw: number,
  pitch: number,
  maxPitch: number,
): View {
  const next = withAngles(from, yaw, pitch)
  const scale = heightScale(pitch, maxPitch)
  const centered = centeredView(
    viewProjection(next, context.viewport()),
    center.point,
    anchor,
    center.height * scale,
  )
  return framed(context, centered, center, pitch, maxPitch)
}

export function createTiltGesture(
  context: TiltGestureContext,
  options: ResolvedTiltOptions,
): TiltGesture {
  const maxPitch = options.maxPitch
  let drag: Drag | null = null
  return {
    down(pointer) {
      if (
        pointer.event.pointerType === 'touch' ||
        !pointer.event.shiftKey ||
        pointer.hit !== null
      ) {
        return false
      }
      const view = context.view()
      if (!context.layout(true, view)) return false
      const center = context.center(view) ?? fallbackCenter(view)
      drag = {
        start: pointer.point,
        view,
        center,
        anchor: screen(view, context.viewport(), center, maxPitch),
      }
      return true
    },
    move(pointer) {
      const current = drag
      if (!current) return
      const fromPitch = Math.min(maxPitch, Math.max(0, current.view.pitch ?? 0))
      const pitch = Math.min(
        maxPitch,
        Math.max(0, fromPitch - ((pointer.point.y - current.start.y) * maxPitch) / verticalRange),
      )
      const yaw = (current.view.yaw ?? 0) + (pointer.point.x - current.start.x) * yawPerPixel
      context.commit(
        target(context, current.view, current.center, current.anchor, yaw, pitch, maxPitch),
      )
    },
    up(_pointer, cancelled) {
      const current = drag
      drag = null
      if (!current) return false
      if (cancelled) {
        context.commit(current.view)
        return false
      }
      const view = context.view()
      if ((view.pitch ?? 0) >= flatPitch) return false
      const center = context.center(view) ?? current.center
      const anchor = screen(view, context.viewport(), center, maxPitch)
      context.animate(target(context, view, center, anchor, 0, 0, maxPitch), flatDuration)
      return false
    },
    cursor(pointer) {
      if (drag) return 'grabbing'
      if (
        pointer.event.pointerType === 'touch' ||
        !pointer.event.shiftKey ||
        pointer.hit !== null
      ) {
        return null
      }
      return context.layout(true, context.view()) ? 'grab' : null
    },
    key(event) {
      if (!context.keyboardEnabled() || event.altKey || event.ctrlKey || event.metaKey) return false
      const key = event.key
      if (key !== 'PageUp' && key !== 'PageDown' && key !== 'Home') return false
      const view = context.view()
      if (!context.layout(true, view)) return false
      const center = context.center(view) ?? fallbackCenter(view)
      const anchor = screen(view, context.viewport(), center, maxPitch)
      let yaw = view.yaw ?? 0
      let pitch = view.pitch ?? 0
      if (key === 'Home') {
        yaw = 0
        pitch = 0
      } else if (event.shiftKey) {
        yaw += key === 'PageUp' ? keyYaw : -keyYaw
      } else {
        pitch = Math.min(maxPitch, Math.max(0, pitch + (key === 'PageUp' ? keyPitch : -keyPitch)))
      }
      context.animate(
        target(context, view, center, anchor, yaw, pitch, maxPitch),
        key === 'Home' ? flatDuration : keyDuration,
      )
      return true
    },
    pinch(view, flags, points) {
      return createTiltPinch(context, options, view, flags, points)
    },
  }
}
