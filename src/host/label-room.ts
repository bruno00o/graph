import { containerShape, type NodeColumns, noColor } from '../core/columns'
import {
  atlasFontSize,
  labelGap,
  lineHeight,
  nodeLabelSize,
  placementDirections,
  plateDrop,
  platePadX,
  secondaryFactor,
} from '../core/label-metrics'
import { labelWidth, primaryWeight, type TextWidth } from '../core/label-width'
import {
  drawnDiameter,
  maxShapeReach,
  minimumNodeRadius,
  type NodeBox,
  nodeBox,
  nodeUnit,
  placedShare,
  shapeExtent,
} from '../core/node-shape'
import type { PositionReader } from '../core/positions'
import { type Bounds, fitBounds, type Sides, type Viewport, type ZoomLimits } from '../core/view'
import { nodeShown, type Sight } from '../core/visibility'
import type { View } from '../types'

export interface LabelRoom {
  readonly nodes: NodeColumns
  readonly indices: readonly number[] | null
  readonly at: Pick<PositionReader, 'x' | 'y'>
  readonly container: (index: number) => Bounds
  readonly sight: Sight
  readonly width: TextWidth
}

interface Side {
  value: number
  slope: number
}

interface Extent {
  readonly left: Side
  readonly right: Side
  readonly top: Side
  readonly bottom: Side
}

const leastShare = 0.25
const mostPasses = 24
const settledRatio = 1 - 1e-6
const widestUnit = 1.25
const spareLetters = 4
const scratch: NodeBox = { halfWidth: 0, halfHeight: 0, corner: 0 }

function lineCount(text: string): number {
  let count = 1
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) count++
  return count
}

function push(side: Side, sign: 1 | -1, value: number, slope: number): void {
  if ((value - side.value) * sign <= 0) return
  side.value = value
  side.slope = slope
}

function zoomWithin(low: Side, high: Side, room: number, zoom: number): number {
  const span = high.value - low.value
  const slope = high.slope - low.slope
  if (span <= room || slope <= 0) return zoom
  return (room - span + slope * zoom) / slope
}

export function fitWithLabels(
  source: LabelRoom,
  box: Bounds,
  viewport: Viewport,
  padding: Sides,
  limits: ZoomLimits,
): View {
  const { nodes, indices, at } = source
  const width = Math.max(1, viewport.width - padding.left - padding.right)
  const height = Math.max(1, viewport.height - padding.top - padding.bottom)
  const plain = fitBounds(box, viewport, padding, limits).zoom
  const least = Math.max(limits.minZoom, plain * leastShare)
  const sight = { ...source.sight, zoom: plain }
  const widths = new Map<number, number>()

  const labelled = (index: number): boolean => {
    if (!nodeShown(nodes, index, sight)) return false
    const minimum = nodes.labelMinScreenSize[index] ?? 0
    return minimum <= 0 || drawnDiameter(nodes, index, plain) >= minimum
  }
  const widthOf = (index: number, text: string, size: number): number => {
    let found = widths.get(index)
    if (found === undefined) {
      found = labelWidth(
        source.width,
        text,
        nodes.secondary[index] ?? null,
        nodes.labelWeight[index] || primaryWeight,
        nodes.labelFont[index] ?? null,
        nodes.labelMaxWidth[index] ?? 0,
        size,
      )
      widths.set(index, found)
    }
    return found
  }

  const extentAt = (zoom: number): Extent => {
    const left: Side = { value: box.minX * zoom, slope: box.minX }
    const right: Side = { value: box.maxX * zoom, slope: box.maxX }
    const top: Side = { value: box.minY * zoom, slope: box.minY }
    const bottom: Side = { value: box.maxY * zoom, slope: box.maxY }
    const beyond = (x0: number, y0: number, halfWide: number, halfTall: number): boolean =>
      x0 - halfWide < left.value ||
      x0 + halfWide > right.value ||
      y0 - halfTall < top.value ||
      y0 + halfTall > bottom.value
    const include = (index: number): void => {
      if (nodes.alive[index] !== 1) return
      const shape = nodes.shape[index]
      const held = shape === containerShape ? source.container(index) : null
      const x = held ? (held.minX + held.maxX) / 2 : at.x(index)
      const y = held ? (held.minY + held.maxY) / 2 : at.y(index)
      const drawn = nodeBox(nodes, index, nodeUnit(nodes, index, zoom), scratch)
      const halfWidth = held ? ((held.maxX - held.minX) / 2) * zoom : drawn.halfWidth
      const halfHeight = held ? ((held.maxY - held.minY) / 2) * zoom : drawn.halfHeight
      const screen = nodes.screenUnits[index] === 1
      const px = x * zoom
      const py = y * zoom
      const text = nodes.label[index]
      const secondary = nodes.secondary[index]
      const size = nodes.labelSize[index] || nodeLabelSize
      const scale = screen ? 1 : Math.min(1, zoom)
      const letters = text ? text.length + (secondary?.length ?? 0) : 0
      const gap = (nodes.outlineWidth[index] ?? 0) + labelGap
      const most = maxShapeReach * Math.max(halfWidth, halfHeight) + gap
      const around = most + (letters + spareLetters) * widestUnit * size * scale
      if (!beyond(px, py, around, around)) return
      const growth = (held || !screen) && halfHeight > minimumNodeRadius ? 1 / zoom : 0
      const extent = shapeExtent(shape)
      const side = halfWidth * extent.side
      const above = halfHeight * extent.top
      const below = halfHeight * extent.bottom
      push(left, -1, px - side, x - side * growth)
      push(right, 1, px + side, x + side * growth)
      push(top, -1, py - above, y - above * growth)
      push(bottom, 1, py + below, y + below * growth)
      if (!text) return
      const plated = (nodes.labelBackground[index] ?? noColor) !== noColor
      const lines = lineCount(text) + (secondary ? lineCount(secondary) * secondaryFactor : 0)
      const tall = (lines * lineHeight + (plated ? plateDrop / atlasFontSize : 0)) * size * scale
      const placement = nodes.labelPlacement[index] ?? 0
      const [dx, dy] = placementDirections[placement] ?? [0, 1]
      const share = held ? 1 : placedShare(shape, placement)
      const reach = (dx !== 0 ? halfWidth : halfHeight) * share
      const halfTall = tall / 2
      const y0 = py + dy * (reach + gap + halfTall)
      const padded = plated ? 2 * platePadX * size * scale : 0
      const cut = nodes.labelMaxWidth[index] ?? 0
      const longest = Math.max(text.length, secondary?.length ?? 0) * widestUnit * size
      const halfMost = ((cut > 0 ? Math.min(cut, longest) : longest) * scale + padded) / 2
      if (!beyond(px + dx * (reach + gap + halfMost), y0, halfMost, halfTall)) return
      if (!labelled(index)) return
      const wide = widthOf(index, text, size) * scale + padded
      if (wide > width || tall > height) return
      const halfWide = wide / 2
      const x0 = px + dx * (reach + gap + halfWide)
      const textGrowth = !screen && zoom <= 1 ? 1 / zoom : 0
      const slopeX = x + dx * (reach * growth + halfWide * textGrowth)
      const slopeY = y + dy * (reach * growth + halfTall * textGrowth)
      push(left, -1, x0 - halfWide, slopeX - halfWide * textGrowth)
      push(right, 1, x0 + halfWide, slopeX + halfWide * textGrowth)
      push(top, -1, y0 - halfTall, slopeY - halfTall * textGrowth)
      push(bottom, 1, y0 + halfTall, slopeY + halfTall * textGrowth)
    }
    if (indices) for (const index of indices) include(index)
    else for (let index = 0; index < nodes.capacity; index++) include(index)
    return { left, right, top, bottom }
  }

  let zoom = plain
  let extent = extentAt(zoom)
  for (let pass = 0; pass < mostPasses && zoom > least; pass++) {
    const next = Math.min(
      zoomWithin(extent.left, extent.right, width, zoom),
      zoomWithin(extent.top, extent.bottom, height, zoom),
    )
    if (next >= zoom * settledRatio) break
    zoom = Math.max(least, zoom > 1 ? Math.max(1, next) : next)
    extent = extentAt(zoom)
  }
  return fitBounds(
    {
      minX: extent.left.value / zoom,
      minY: extent.top.value / zoom,
      maxX: extent.right.value / zoom,
      maxY: extent.bottom.value / zoom,
    },
    viewport,
    padding,
    { minZoom: zoom, maxZoom: zoom },
  )
}
