import { gridDotScale, gridLevels } from '../core/background-grid'
import { type BridgeSet, bridgeRadiusAt, bridgesPerSegment } from '../core/bridges'
import {
  containerShape,
  type EdgeColumns,
  type NodeColumns,
  noColor,
  triangleShape,
} from '../core/columns'
import { paperOnFill } from '../core/contrast'
import { type Cubic, loopCurve, loopMinimum, loopReach, parallelCurve } from '../core/edge-curve'
import { type EdgePaths, maxPathPoints } from '../core/edge-paths'
import { outlineStride } from '../core/hull-geometry'
import type { HullShape } from '../core/hull-layer'
import { atlasFontSize, labelGap, lineHeight } from '../core/label-metrics'
import {
  boxBadgeInset,
  boxDistance,
  diamondReach,
  drawnDiameter,
  endBox,
  isBox,
  loopShift,
  type NodeBox,
  nodeBox,
  nodeTrim,
  nodeUnit,
  placedShare,
  squareReach,
  triangleBadgeBottom,
  triangleBadgeTop,
  triangleDistance,
  triangleReach,
  triangleSlope,
  trimsAsBox,
  trimsByAngle,
} from '../core/node-shape'
import type { Positions } from '../core/positions'
import type { Layer } from '../core/scene'
import type { ShapeStore } from '../core/shape-store'
import type { StateBuffers } from '../core/state-buffers'
import { startsBackward } from '../core/text-units'
import { flatOffset, flatOffsetX, flatOffsetY } from '../core/view'
import {
  edgeHalfHidden,
  edgeOpacity,
  nodeOpacity,
  type Sight,
  shapeOpacity,
} from '../core/visibility'
import type { ResolvedTheme, Rgba } from '../dom/theme'
import type { ContainerFrame, GridInput, LabelMode } from '../host/renderer'
import { haloLimit } from '../theme/tokens'
import type { EdgeEnd } from '../types'
import type { EdgeAnchor, PlacedLabel, TextMeasure } from '../webgl/label-layer'
import {
  badgeFont,
  badgeIconWidth,
  badgeLimit,
  badgeTextMin,
  badgeTextShift,
  edgeLabelGap,
  mutedPaper,
  plateRadius,
} from '../webgl/shaders'
import { type ExportFrame, frameSight, screenExtent, screenRadius } from './frame'
import { placementDirections, selectLabels } from './labels'
import {
  type EdgeLine,
  edgeLine,
  edgeLook,
  type Look,
  nodeLook,
  shapeLabelLook,
  shapeLook,
} from './look'
import { fine, num, paintAttribute } from './svg-format'

export interface SvgScene {
  readonly nodes: NodeColumns
  readonly edges: EdgeColumns
  readonly layers: readonly Layer[]
  readonly positions: Positions
  readonly states: StateBuffers
  readonly grid?: GridInput | null
  readonly badges?: boolean
  readonly shapes?: ShapeStore | null
  readonly hulls?: readonly HullShape[]
  readonly containers?: ContainerFrame | null
  readonly bundles?: EdgePaths | null
  readonly bridges?: BridgeSet | null
  readonly palette: Uint8Array
  readonly theme: ResolvedTheme
  readonly frame: ExportFrame
  readonly background: Rgba
  readonly labels: LabelMode
  readonly measure: TextMeasure
  readonly images: ReadonlyMap<string, SvgImage>
  readonly title: string | null
  readonly time?: number
}

export interface SvgImage {
  readonly href: string
  readonly aspect: number
}

interface Paint {
  readonly hex: string
  readonly alpha: number
}

interface QueuedLabel {
  readonly index: number
  readonly label: PlacedLabel
  readonly anchor: EdgeAnchor | null
}

const boxScratch: NodeBox = { halfWidth: 0, halfHeight: 0, corner: 0 }
const haloBands = [1, 2 / 3, 1 / 3] as const
const haloLevels = [5 / 6, 3 / 6, 1 / 6] as const
const haloStroke = 2 * 1.6
const badgeReach = [Math.SQRT1_2, squareReach, 0.6] as const

function trianglePath(x: number, y: number, r: number, offset: number): string {
  const round = Math.max(offset, 0)
  const reach = r * triangleReach + Math.min(offset, 0) * 2
  const wide = reach * triangleSlope
  const low = y + reach / 2
  const outX = round * triangleSlope
  const outY = round / 2
  const turn = (toX: number, toY: number) =>
    round > 0 ? `A${num(round)} ${num(round)} 0 0 1 ${num(toX)} ${num(toY)}` : ''
  return [
    `M${num(x - outX)} ${num(y - reach - outY)}${turn(x + outX, y - reach - outY)}`,
    `L${num(x + wide + outX)} ${num(low - outY)}${turn(x + wide, low + round)}`,
    `L${num(x - wide)} ${num(low + round)}${turn(x - wide - outX, low - outY)}Z`,
  ].join('')
}
const anchors = ['middle', 'start', 'end'] as const
const rightToLeftIsolate = '\u2067'
const popIsolate = '\u2069'
const transparent: Paint = { hex: '#000000', alpha: 0 }
const markup = /[&<>"']/g
const entities: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
}
let documents = 0

function allowed(code: number): boolean {
  return code >= 32 ? code !== 0xfffe && code !== 0xffff : code === 9 || code === 10 || code === 13
}

function stripInvalid(text: string): string {
  let clean = true
  for (let at = 0; at < text.length && clean; at++) clean = allowed(text.charCodeAt(at))
  if (clean) return text
  let result = ''
  for (let at = 0; at < text.length; at++) {
    if (allowed(text.charCodeAt(at))) result += text[at]
  }
  return result
}

export function escapeXml(text: string): string {
  return stripInvalid(text).replace(markup, (char) => entities[char] ?? char)
}

function directed(text: string): string {
  const escaped = escapeXml(text)
  return startsBackward(text) ? `${rightToLeftIsolate}${escaped}${popIsolate}` : escaped
}

function dashOffset(start: number, shift: number, period: number): number {
  if (shift === 0) return start
  const value = start - shift
  return value - Math.floor(value / period) * period
}

function hexOf(r: number, g: number, b: number): string {
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`
}

function mixRgba(from: Rgba, to: Rgba, amount: number): Rgba {
  const channel = (at: 0 | 1 | 2 | 3) => Math.round(from[at] + (to[at] - from[at]) * amount)
  return [channel(0), channel(1), channel(2), channel(3)]
}

export function paintOf(color: Rgba): Paint {
  return { hex: hexOf(color[0], color[1], color[2]), alpha: color[3] / 255 }
}

function smoothstep(x: number): number {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}

function haloSpan(width: number): number {
  return Math.round(Math.min(Math.max(width, 0), haloLimit) * 16) / 16
}

function bandAlphas(alpha: number): readonly number[] {
  const result: number[] = []
  let below = 1
  for (const level of haloLevels) {
    const target = alpha * (1 - smoothstep(level))
    const layer = below <= 0 ? 0 : Math.max(0, 1 - (1 - target) / below)
    result.push(layer)
    below *= 1 - layer
  }
  return result
}

function cubicPoint(curve: Cubic, t: number): readonly [number, number] {
  const u = 1 - t
  const a = u * u * u
  const b = 3 * u * u * t
  const c = 3 * u * t * t
  const d = t * t * t
  return [
    a * curve.ax + b * curve.bx + c * curve.cx + d * curve.dx,
    a * curve.ay + b * curve.by + c * curve.cy + d * curve.dy,
  ]
}

function cubicTangent(curve: Cubic, t: number): readonly [number, number] {
  const u = 1 - t
  return [
    3 * u * u * (curve.bx - curve.ax) +
      6 * u * t * (curve.cx - curve.bx) +
      3 * t * t * (curve.dx - curve.cx),
    3 * u * u * (curve.by - curve.ay) +
      6 * u * t * (curve.cy - curve.by) +
      3 * t * t * (curve.dy - curve.cy),
  ]
}

function crossing(
  curve: Cubic,
  x: number,
  y: number,
  radius: number,
  low: number,
  high: number,
  rising: boolean,
  box: Readonly<NodeBox> | null = null,
  triangle = false,
): number {
  let lo = low
  let hi = high
  for (let step = 0; step < 14; step++) {
    const mid = (lo + hi) / 2
    const [px, py] = cubicPoint(curve, mid)
    const inside = box
      ? boxDistance(px - x, py - y, box.halfWidth, box.halfHeight, box.corner) < 0
      : (triangle
          ? triangleDistance(px - x, py - y, radius)
          : Math.hypot(px - x, py - y) - radius) < 0
    if (inside === rising) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

function arcLength(curve: Cubic, from: number, to: number): number {
  let total = 0
  let [px, py] = cubicPoint(curve, from)
  for (let step = 1; step <= 8; step++) {
    const [nx, ny] = cubicPoint(curve, from + ((to - from) * step) / 8)
    total += Math.hypot(nx - px, ny - py)
    px = nx
    py = ny
  }
  return total
}

function subCurve(curve: Cubic, from: number, to: number): string {
  const [ax, ay] = cubicPoint(curve, from)
  const [dx, dy] = cubicPoint(curve, to)
  const [sx, sy] = cubicTangent(curve, from)
  const [ex, ey] = cubicTangent(curve, to)
  const k = (to - from) / 3
  return `M${num(ax)} ${num(ay)}C${num(ax + sx * k)} ${num(ay + sy * k)} ${num(dx - ex * k)} ${num(dy - ey * k)} ${num(dx)} ${num(dy)}`
}

function head(
  tipX: number,
  tipY: number,
  baseX: number,
  baseY: number,
  nx: number,
  ny: number,
  half: number,
): string {
  return `M${num(tipX)} ${num(tipY)}L${num(baseX + nx * half)} ${num(baseY + ny * half)}L${num(baseX - nx * half)} ${num(baseY - ny * half)}Z`
}

interface EdgeShape {
  readonly heads: readonly (readonly [string, 0 | 1])[]
  readonly whole: string
  readonly startHead: number
  readonly endHead: number
  readonly visible: number
  readonly piece: (from: number, to: number) => string
}

interface Spot {
  readonly along: number
  readonly ux: number
  readonly uy: number
  readonly side: number
}

type Corner = readonly [along: number, x: number, y: number]

const bridgeUpX = -0.4472136
const bridgeUpY = -0.8944272

function crossAt(
  px: number,
  py: number,
  qx: number,
  qy: number,
  cx: number,
  cy: number,
  ex: number,
  ey: number,
): number {
  const rx = qx - px
  const ry = qy - py
  const sx = ex - cx
  const sy = ey - cy
  const den = rx * sy - ry * sx
  if (Math.abs(den) <= 1e-6 * Math.hypot(rx, ry) * Math.hypot(sx, sy)) return -1
  const wx = cx - px
  const wy = cy - py
  const t = (wx * sy - wy * sx) / den
  const u = (wx * ry - wy * rx) / den
  return t > 0 && t < 1 && u > 0 && u < 1 ? t : -1
}

function headSizes(line: EdgeLine, arrow: number, visible: number) {
  const size = (width: number, end: number) =>
    arrow & end && visible > width * 8 ? Math.max(width * 4, 6) : 0
  return {
    startHead: size(line.width, 1),
    endHead: size(line.farWidth, 2),
    startHalf: Math.max(line.width * 1.6, 3),
    endHalf: Math.max(line.farWidth * 1.6, 3),
  }
}

type EdgePart = 0 | 1 | 2

const wholePart: readonly EdgePart[] = [0]
const halvesParts: readonly EdgePart[] = [1, 2]

export function writeSvg(scene: SvgScene): string {
  const { nodes, edges, positions, states, frame, theme, measure } = scene
  const { view, width, height } = frame
  const transform = flatOffset(view, frame)
  const { zoom, offsetX, offsetY } = transform
  const sight: Sight = { ...frameSight(frame), zoom }
  const nodeFade = (index: number) => nodeOpacity(nodes, index, sight)
  const edgeFade = (index: number) => edgeOpacity(nodes, edges, index, sight)
  const faded = (look: Look, fade: number): Look =>
    fade === 1 ? look : { ...look, opacity: look.opacity * fade }
  const nodeLookAt = (index: number) => faded(nodeLook(nodes, states, index), nodeFade(index))
  const halvesAt = (index: number) => edges.ends?.halves[index] === 1
  const partEnd = (part: EdgePart): EdgeEnd => (part === 2 ? 'target' : 'source')
  const partMask = (index: number, part: EdgePart) =>
    part === 0 ? (states.edgeMask[index] ?? 0) : states.halfMask(index, partEnd(part))
  const partFade = (index: number, part: EdgePart) =>
    part !== 0 && edgeHalfHidden(index, partEnd(part), sight) ? 0 : edgeFade(index)
  const edgeLookAt = (index: number, part: EdgePart = 0) =>
    faded(edgeLook(edges, states, index, zoom, partMask(index, part)), partFade(index, part))
  const prefix = `graph${++documents}-`
  const body: string[] = []
  const defs: string[] = []
  const paints: Paint[] = []
  const imageIds = new Map<string, string>()
  const clipIds = new Map<string, string>()
  const tintIds = new Map<number, string>()
  const ink = paintOf(theme.labelInk)
  const muted = paintOf(theme.labelMuted)
  const paper = paintOf(theme.labelPaper)
  const mutedPaperPaint: Paint = { ...paper, alpha: paper.alpha * mutedPaper }
  const labelHalo = paintOf(theme.labelHalo)
  const glows = new Map<number, { readonly hex: string; readonly alphas: readonly number[] }>()
  const margin = 64

  const sx = (index: number) => flatOffsetX(transform, positions.x(index))
  const sy = (index: number) => flatOffsetY(transform, positions.y(index))
  const radius = (index: number) => screenRadius(nodes, index, zoom)
  const trimOf = (index: number, dx: number, dy: number) => {
    const length = Math.hypot(dx, dy)
    if (!trimsByAngle(nodes, index) || length === 0) return radius(index)
    return nodeTrim(nodes, index, zoom, dx / length, dy / length)
  }
  const sourceScratch: NodeBox = { halfWidth: 0, halfHeight: 0, corner: 0 }
  const targetScratch: NodeBox = { halfWidth: 0, halfHeight: 0, corner: 0 }
  const boxOf = (index: number, out: NodeBox): NodeBox | null =>
    isBox(nodes, index) ? nodeBox(nodes, index, nodeUnit(nodes, index, zoom), out) : null
  const endBoxOf = (index: number, out: NodeBox): NodeBox | null =>
    trimsAsBox(nodes, index) ? endBox(nodes, index, zoom, out) : null
  const boxes = scene.containers?.boxes ?? null
  const isContainer = (index: number) => nodes.shape[index] === containerShape
  const isTriangle = (index: number) => nodes.shape[index] === triangleShape
  const outside = (left: number, top: number, right: number, bottom: number) =>
    right < -margin || left > width + margin || bottom < -margin || top > height + margin

  function paletteRgba(id: number): Rgba {
    if (id === noColor || id * 4 + 3 >= scene.palette.length) return [0, 0, 0, 0]
    const at = id * 4
    return [
      scene.palette[at] ?? 0,
      scene.palette[at + 1] ?? 0,
      scene.palette[at + 2] ?? 0,
      scene.palette[at + 3] ?? 0,
    ]
  }

  function paint(id: number): Paint {
    if (id === noColor || id * 4 + 3 >= scene.palette.length) return transparent
    let cached = paints[id]
    if (!cached) {
      const at = id * 4
      cached = paintOf([
        scene.palette[at] ?? 0,
        scene.palette[at + 1] ?? 0,
        scene.palette[at + 2] ?? 0,
        scene.palette[at + 3] ?? 0,
      ])
      paints[id] = cached
    }
    return cached
  }

  function shapeTag(shape: number, x: number, y: number, r: number, offset: number): string {
    if (shape === 1) {
      const half = r * squareReach + offset
      const round = offset > 0 ? ` rx="${num(offset)}"` : ''
      return `<rect x="${num(x - half)}" y="${num(y - half)}" width="${num(half * 2)}" height="${num(half * 2)}"${round}`
    }
    if (shape === 2) {
      const reach = r * diamondReach + offset * Math.SQRT2
      return `<path d="M${num(x)} ${num(y - reach)}L${num(x + reach)} ${num(y)}L${num(x)} ${num(y + reach)}L${num(x - reach)} ${num(y)}Z"`
    }
    if (shape === triangleShape) return `<path d="${trianglePath(x, y, r, offset)}"`
    return `<circle cx="${num(x)}" cy="${num(y)}" r="${num(r + offset)}"`
  }

  function boxTag(
    x: number,
    y: number,
    halfWidth: number,
    halfHeight: number,
    corner: number,
    offset: number,
  ): string {
    const width = halfWidth + offset
    const height = halfHeight + offset
    const round = Math.min(Math.max(corner + offset, 0), width, height)
    if (Math.abs(width - height) < 0.01 && round >= width - 0.01) {
      return `<circle cx="${num(x)}" cy="${num(y)}" r="${num(width)}"`
    }
    const rounded = round > 0 ? ` rx="${num(round)}"` : ''
    return `<rect x="${num(x - width)}" y="${num(y - height)}" width="${num(width * 2)}" height="${num(height * 2)}"${rounded}`
  }

  function imageId(src: string, image: SvgImage): string {
    let id = imageIds.get(src)
    if (!id) {
      id = `${prefix}i${imageIds.size}`
      imageIds.set(src, id)
      const aspect = image.aspect > 0 && Number.isFinite(image.aspect) ? image.aspect : 1
      const width = Math.max(1, aspect)
      const height = Math.max(1, 1 / aspect)
      defs.push(
        `<symbol id="${id}" viewBox="0 0 1 1"><image x="${fine((1 - width) / 2)}" y="${fine((1 - height) / 2)}" width="${fine(width)}" height="${fine(height)}" preserveAspectRatio="none" href="${escapeXml(image.href)}"/></symbol>`,
      )
    }
    return id
  }

  function clipId(shape: number, scale: number): string {
    const key = `${shape}:${scale}`
    let id = clipIds.get(key)
    if (!id) {
      id = `${prefix}c${clipIds.size}`
      clipIds.set(key, id)
      const unit = 0.5 / scale
      const inner =
        shape === 1
          ? `<rect x="${fine(0.5 - unit * squareReach)}" y="${fine(0.5 - unit * squareReach)}" width="${fine(unit * squareReach * 2)}" height="${fine(unit * squareReach * 2)}"/>`
          : shape === 2
            ? `<path d="M0.5 ${fine(0.5 - unit * diamondReach)}L${fine(0.5 + unit * diamondReach)} 0.5L0.5 ${fine(0.5 + unit * diamondReach)}L${fine(0.5 - unit * diamondReach)} 0.5Z"/>`
            : shape === triangleShape
              ? `<path d="M0.5 ${fine(0.5 - unit * triangleReach)}L${fine(0.5 + unit * triangleReach * triangleSlope)} ${fine(0.5 + (unit * triangleReach) / 2)}L${fine(0.5 - unit * triangleReach * triangleSlope)} ${fine(0.5 + (unit * triangleReach) / 2)}Z"/>`
              : `<circle cx="0.5" cy="0.5" r="${fine(unit)}"/>`
      defs.push(`<clipPath id="${id}">${inner}</clipPath>`)
    }
    return id
  }

  function boxClipId(halfWidth: number, halfHeight: number, corner: number): string {
    const w = fine(halfWidth * 2)
    const h = fine(halfHeight * 2)
    const c = fine(corner)
    const key = `box:${w}:${h}:${c}`
    let id = clipIds.get(key)
    if (!id) {
      id = `${prefix}c${clipIds.size}`
      clipIds.set(key, id)
      const rounded = corner > 0 ? ` rx="${c}"` : ''
      defs.push(
        `<clipPath id="${id}"><rect x="${fine(0.5 - halfWidth)}" y="${fine(0.5 - halfHeight)}" width="${w}" height="${h}"${rounded}/></clipPath>`,
      )
    }
    return id
  }

  function tintId(color: number): string {
    let id = tintIds.get(color)
    if (!id) {
      id = `${prefix}t${tintIds.size}`
      tintIds.set(color, id)
      const tint = paint(color)
      const opacity = tint.alpha < 0.999 ? ` flood-opacity="${fine(tint.alpha)}"` : ''
      defs.push(
        `<filter id="${id}" filterUnits="userSpaceOnUse" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feFlood flood-color="${tint.hex}"${opacity}/><feComposite in2="SourceGraphic" operator="in"/></filter>`,
      )
    }
    return id
  }

  function haloBandsOf(look: Look, write: (band: number, paint: Paint) => string): string[] {
    const width = haloSpan(look.halo)
    if (width <= 0) return []
    let glow = glows.get(look.haloColor)
    if (!glow) {
      const color = look.haloColor === noColor ? paintOf(theme.halo) : paint(look.haloColor)
      glow = { hex: color.hex, alphas: bandAlphas(color.alpha) }
      glows.set(look.haloColor, glow)
    }
    const parts: string[] = []
    haloBands.forEach((share, at) => {
      const alpha = glow.alphas[at] ?? 0
      if (alpha > 0) parts.push(write(share * width, { hex: glow.hex, alpha }))
    })
    return parts
  }

  function open(opacity: number): string {
    return opacity < 0.999 ? `<g opacity="${fine(Math.max(0, opacity))}">` : '<g>'
  }

  function drawShape(look: Look, tag: (offset: number) => string, r: number, image: string): void {
    const outlineWidth = Math.max(look.outlineWidth, 0)
    const parts: string[] = [open(look.opacity)]
    parts.push(
      ...haloBandsOf(
        look,
        (band, glow) =>
          `${tag(outlineWidth + band / 2)} fill="none"${paintAttribute('stroke', glow)} stroke-width="${num(band)}"/>`,
      ),
    )
    if (outlineWidth > 0) {
      parts.push(
        `${tag(outlineWidth / 2)} fill="none"${paintAttribute('stroke', paint(look.outline))} stroke-width="${num(outlineWidth)}"/>`,
      )
    }
    parts.push(`${tag(0)}${paintAttribute('fill', paint(look.fill))}/>`)
    if (image) parts.push(image)
    const strokeWidth = Math.min(look.strokeWidth, r * 0.5)
    if (strokeWidth > 0) {
      parts.push(
        `${tag(-strokeWidth / 2)} fill="none"${paintAttribute('stroke', paint(look.stroke))} stroke-width="${num(strokeWidth)}"/>`,
      )
    }
    parts.push('</g>')
    body.push(parts.join(''))
  }

  function drawNode(index: number): void {
    const x = sx(index)
    const y = sy(index)
    const r = radius(index)
    const look = nodeLookAt(index)
    const outlineWidth = Math.max(look.outlineWidth, 0)
    const haloReach = haloSpan(look.halo)
    const boxed = isBox(nodes, index)
    const box = nodeBox(nodes, index, nodeUnit(nodes, index, zoom), boxScratch)
    const across = r * (isTriangle(index) ? triangleReach : diamondReach)
    const extentX = (boxed ? box.halfWidth : across) + outlineWidth * Math.SQRT2 + haloReach
    const extentY = (boxed ? box.halfHeight : across) + outlineWidth * Math.SQRT2 + haloReach
    if (outside(x - extentX, y - extentY, x + extentX, y + extentY)) return
    const shape = nodes.shape[index] ?? 0
    const src = nodes.image[index]
    const image = src ? scene.images.get(src) : undefined
    const { halfWidth, halfHeight, corner } = box
    let picture = ''
    if (src && image) {
      const scale = Math.max(nodes.imageScale[index] ?? 1, 0.001)
      const side = (boxed ? halfHeight : r) * 2 * scale
      const color = nodes.imageColor[index] ?? noColor
      const tint = color === noColor ? '' : ` filter="url(#${tintId(color)})"`
      const clip = boxed
        ? boxClipId(halfWidth / side, halfHeight / side, corner / side)
        : clipId(shape, scale)
      picture = `<use href="#${imageId(src, image)}" width="1" height="1" transform="translate(${num(x - side / 2)} ${num(y - side / 2)}) scale(${fine(side)})" clip-path="url(#${clip})"${tint}/>`
    }
    const tag = boxed
      ? (offset: number) => boxTag(x, y, halfWidth, halfHeight, corner, offset)
      : (offset: number) => shapeTag(shape, x, y, r, offset)
    drawShape(look, tag, Math.min(halfWidth, halfHeight), picture)
  }

  function drawContainer(index: number, frame: Float32Array): void {
    const x = sx(index)
    const y = sy(index)
    const halfWidth = Math.max((frame[index * 4] ?? 0) * zoom, 1.25)
    const halfHeight = Math.max((frame[index * 4 + 1] ?? 0) * zoom, 1.25)
    const r = Math.min(halfWidth, halfHeight)
    const corner = Math.min((frame[index * 4 + 2] ?? 0) * zoom, r)
    const look = nodeLookAt(index)
    const reach = Math.max(look.outlineWidth, 0) + haloSpan(look.halo)
    if (
      outside(
        x - halfWidth - reach,
        y - halfHeight - reach,
        x + halfWidth + reach,
        y + halfHeight + reach,
      )
    ) {
      return
    }
    drawShape(look, (offset) => boxTag(x, y, halfWidth, halfHeight, corner, offset), r, '')
  }

  const bridgeSet =
    scene.bridges && scene.bridges.count > 0 && bridgeRadiusAt(scene.bridges.size, zoom) > 0
      ? scene.bridges
      : null
  const bridgeRadius = bridgeSet ? bridgeRadiusAt(bridgeSet.size, zoom) : 0
  const crossed = new Float64Array(4)
  const longest = Math.max(maxPathPoints, scene.bundles?.longest ?? 0)
  const crossedLine = new Float64Array(longest * 2)

  function crossedSegment(edge: number, j: number): boolean {
    if (edges.alive[edge] !== 1 || edgeFade(edge) === 0) return false
    const paths = scene.bundles
    const count = paths ? paths.count(edge) : 0
    if (paths && count > 1) {
      paths.polyline(edge, edges, positions, paths.mix, crossedLine)
      const k = Math.min(j, count - 2)
      crossed[0] = flatOffsetX(transform, crossedLine[k * 2] ?? 0)
      crossed[1] = flatOffsetY(transform, crossedLine[k * 2 + 1] ?? 0)
      crossed[2] = flatOffsetX(transform, crossedLine[k * 2 + 2] ?? 0)
      crossed[3] = flatOffsetY(transform, crossedLine[k * 2 + 3] ?? 0)
      return true
    }
    if ((edges.bend[edge] ?? 0) !== 0) return false
    crossed[0] = sx(edges.source[edge] ?? 0)
    crossed[1] = sy(edges.source[edge] ?? 0)
    crossed[2] = sx(edges.target[edge] ?? 0)
    crossed[3] = sy(edges.target[edge] ?? 0)
    return true
  }

  function spotsOf(
    index: number,
    segment: (k: number) => readonly [number, number, number, number, number, number] | null,
    from: number,
    to: number,
  ): Spot[] {
    if (!bridgeSet) return []
    const spots: Spot[] = []
    const first = bridgeSet.firstOf(index)
    const count = bridgeSet.countOf(index)
    const data = bridgeSet.data
    for (let at = first; at < first + count && spots.length < bridgesPerSegment; at++) {
      const own = segment(data[at * 4 + 1] ?? 0)
      if (!own || !crossedSegment(data[at * 4] ?? 0, data[at * 4 + 2] ?? 0)) continue
      const [px, py, qx, qy, sp, sq] = own
      const t = crossAt(
        px,
        py,
        qx,
        qy,
        crossed[0] ?? 0,
        crossed[1] ?? 0,
        crossed[2] ?? 0,
        crossed[3] ?? 0,
      )
      if (t < 0) continue
      const along = sp + (sq - sp) * t
      if (along < from + bridgeRadius || along > to - bridgeRadius) continue
      const length = Math.hypot(qx - px, qy - py)
      const ux = (qx - px) / length
      const uy = (qy - py) / length
      const side = -uy * bridgeUpX + ux * bridgeUpY >= 0 ? 1 : -1
      spots.push({ along, ux, uy, side })
    }
    return spots.sort((a, b) => a.along - b.along)
  }

  function trace(
    from: number,
    to: number,
    at: (along: number) => readonly number[],
    corners: readonly Corner[],
    spots: readonly Spot[],
  ): string {
    const [fx = 0, fy = 0] = at(from)
    let d = `M${num(fx)} ${num(fy)}`
    let corner = 0
    const walk = (until: number) => {
      while (corner < corners.length && (corners[corner]?.[0] ?? 0) < until) {
        const [along, x, y] = corners[corner] ?? [0, 0, 0]
        if (along > from) d += `L${num(x)} ${num(y)}`
        corner++
      }
    }
    for (const spot of spots) {
      const before = spot.along - bridgeRadius
      const after = spot.along + bridgeRadius
      if (before < from || after > to) continue
      walk(before)
      const [bx = 0, by = 0] = at(before)
      const [ax = 0, ay = 0] = at(after)
      d += `L${num(bx)} ${num(by)}`
      if (bridgeSet?.shape === 'gap') d += `M${num(ax)} ${num(ay)}`
      else {
        const nx = -spot.uy * spot.side
        const ny = spot.ux * spot.side
        const sweep = spot.ux * ny - spot.uy * nx < 0 ? 1 : 0
        d += `A${num(bridgeRadius)} ${num(bridgeRadius)} 0 0 ${sweep} ${num(ax)} ${num(ay)}`
      }
      while (corner < corners.length && (corners[corner]?.[0] ?? 0) <= after) corner++
    }
    walk(to)
    const [tx = 0, ty = 0] = at(to)
    return `${d}L${num(tx)} ${num(ty)}`
  }

  function straightShape(index: number, line: EdgeLine): EdgeShape | null {
    const source = edges.source[index] ?? 0
    const target = edges.target[index] ?? 0
    const ax = sx(source)
    const ay = sy(source)
    const dx = sx(target)
    const dy = sy(target)
    const length = Math.hypot(dx - ax, dy - ay)
    const ux = length > 0 ? (dx - ax) / length : 1
    const uy = length > 0 ? (dy - ay) / length : 0
    const start = trimOf(source, ux, uy)
    const end = length - trimOf(target, -ux, -uy)
    const visible = end - start
    if (visible <= 0.5) return null
    const { startHead, endHead, startHalf, endHalf } = headSizes(
      line,
      edges.arrow[index] ?? 0,
      visible,
    )
    const at = (along: number) => [ax + ux * (start + along), ay + uy * (start + along)] as const
    const heads: [string, 0 | 1][] = []
    if (startHead > 0) {
      const [tx, ty] = at(0)
      const [bx, by] = at(startHead)
      heads.push([head(tx, ty, bx, by, -uy, ux, startHalf), 0])
    }
    if (endHead > 0) {
      const [tx, ty] = at(visible)
      const [bx, by] = at(visible - endHead)
      heads.push([head(tx, ty, bx, by, -uy, ux, endHalf), 1])
    }
    const spots = bridgeSet
      ? spotsOf(
          index,
          () => [ax, ay, ax + ux * length, ay + uy * length, -start, length - start],
          startHead,
          visible - endHead,
        )
      : []
    const piece = (from: number, to: number) => {
      if (spots.length > 0) return trace(from, to, at, [], spots)
      const [fx, fy] = at(from)
      const [tx, ty] = at(to)
      return `M${num(fx)} ${num(fy)}L${num(tx)} ${num(ty)}`
    }
    return { heads, whole: piece(0, visible), startHead, endHead, visible, piece }
  }

  function curvedShape(index: number, line: EdgeLine): EdgeShape | null {
    const source = edges.source[index] ?? 0
    const target = edges.target[index] ?? 0
    const ax = sx(source)
    const ay = sy(source)
    const dx = sx(target)
    const dy = sy(target)
    const sourceRadius = radius(source)
    const targetRadius = radius(target)
    const bend = edges.bend[index] ?? 0
    const shift = source === target ? loopShift(nodes, source, zoom) : 0
    const curve =
      source === target
        ? loopCurve(ax + shift, ay, loopReach(sourceRadius, bend, loopMinimum))
        : parallelCurve(ax, ay, dx, dy, bend)
    const sourceBox = endBoxOf(source, sourceScratch)
    const targetBox = endBoxOf(target, targetScratch)
    const t0 = crossing(curve, ax, ay, sourceRadius, 0, 0.5, true, sourceBox, isTriangle(source))
    const t1 = crossing(curve, dx, dy, targetRadius, 0.5, 1, false, targetBox, isTriangle(target))
    const visible = arcLength(curve, t0, t1)
    if (visible <= 0.5) return null
    const { startHead, endHead, startHalf, endHalf } = headSizes(
      line,
      edges.arrow[index] ?? 0,
      visible,
    )
    const [fx, fy] = cubicPoint(curve, t0)
    const [lx, ly] = cubicPoint(curve, t1)
    const ta = startHead > 0 ? crossing(curve, fx, fy, startHead, t0, t1, true) : t0
    const tb = endHead > 0 ? crossing(curve, lx, ly, endHead, t0, t1, false) : t1
    const heads: [string, 0 | 1][] = []
    const base = (t: number, tipX: number, tipY: number, half: number, end: 0 | 1) => {
      const [bx, by] = cubicPoint(curve, t)
      const [vx, vy] = cubicTangent(curve, t)
      const length = Math.hypot(vx, vy)
      const nx = length > 0 ? -vy / length : 0
      const ny = length > 0 ? vx / length : 1
      heads.push([head(tipX, tipY, bx, by, nx, ny, half), end])
    }
    if (startHead > 0) base(ta, fx, fy, startHalf, 0)
    if (endHead > 0) base(tb, lx, ly, endHalf, 1)
    const span = visible - startHead - endHead
    const tOf = (along: number) =>
      span > 0 ? ta + ((tb - ta) * Math.min(span, Math.max(0, along - startHead))) / span : ta
    return {
      heads,
      whole: subCurve(curve, t0, t1),
      startHead,
      endHead,
      visible,
      piece: (from, to) => subCurve(curve, tOf(from), tOf(to)),
    }
  }

  const line = new Float64Array(longest * 2)
  const lengths = new Float64Array(longest)

  function bundledShape(paths: EdgePaths, index: number, stroke: EdgeLine): EdgeShape | null {
    const count = paths.polyline(index, edges, positions, paths.mix, line)
    for (let k = 0; k < count; k++) {
      line[k * 2] = flatOffsetX(transform, line[k * 2] ?? 0)
      line[k * 2 + 1] = flatOffsetY(transform, line[k * 2 + 1] ?? 0)
      lengths[k] =
        k === 0
          ? 0
          : (lengths[k - 1] ?? 0) +
            Math.hypot(
              (line[k * 2] ?? 0) - (line[k * 2 - 2] ?? 0),
              (line[k * 2 + 1] ?? 0) - (line[k * 2 - 1] ?? 0),
            )
    }
    const total = lengths[count - 1] ?? 0
    const fixed = paths.isFixed(index)
    const along = (from: number, to: number, node: number) =>
      paths.measured && !fixed
        ? radius(node)
        : trimOf(
            node,
            (line[to * 2] ?? 0) - (line[from * 2] ?? 0),
            (line[to * 2 + 1] ?? 0) - (line[from * 2 + 1] ?? 0),
          )
    const start = along(0, 1, edges.source[index] ?? 0)
    const end = total - along(count - 1, count - 2, edges.target[index] ?? 0)
    const visible = end - start
    if (visible <= 0.5) return null
    const { startHead, endHead, startHalf, endHalf } = headSizes(
      stroke,
      edges.arrow[index] ?? 0,
      visible,
    )
    const at = (along: number): [number, number, number, number] => {
      let k = 0
      while (k < count - 2 && (lengths[k + 1] ?? 0) < along) k++
      const from = lengths[k] ?? 0
      const span = (lengths[k + 1] ?? from) - from
      const t = span > 0 ? (along - from) / span : 0
      const ax = line[k * 2] ?? 0
      const ay = line[k * 2 + 1] ?? 0
      const dx = (line[k * 2 + 2] ?? ax) - ax
      const dy = (line[k * 2 + 3] ?? ay) - ay
      const size = Math.hypot(dx, dy)
      return [ax + dx * t, ay + dy * t, size > 0 ? -dy / size : 0, size > 0 ? dx / size : 1]
    }
    const spots = bridgeSet
      ? spotsOf(
          index,
          (k) =>
            k + 1 < count
              ? [
                  line[k * 2] ?? 0,
                  line[k * 2 + 1] ?? 0,
                  line[k * 2 + 2] ?? 0,
                  line[k * 2 + 3] ?? 0,
                  lengths[k] ?? 0,
                  lengths[k + 1] ?? 0,
                ]
              : null,
          start + startHead,
          end - endHead,
        )
      : []
    const corners: Corner[] = []
    if (spots.length > 0) {
      for (let k = 1; k < count - 1; k++) {
        corners.push([lengths[k] ?? 0, line[k * 2] ?? 0, line[k * 2 + 1] ?? 0])
      }
    }
    const piece = (from: number, to: number): string => {
      if (spots.length > 0) return trace(from, to, at, corners, spots)
      const [fx, fy] = at(from)
      let d = `M${num(fx)} ${num(fy)}`
      for (let k = 1; k < count - 1; k++) {
        const along = lengths[k] ?? 0
        if (along > from && along < to)
          d += `L${num(line[k * 2] ?? 0)} ${num(line[k * 2 + 1] ?? 0)}`
      }
      const [tx, ty] = at(to)
      return `${d}L${num(tx)} ${num(ty)}`
    }
    const heads: [string, 0 | 1][] = []
    if (startHead > 0) {
      const [tx, ty] = at(start)
      const [bx, by, nx, ny] = at(start + startHead)
      heads.push([head(tx, ty, bx, by, nx, ny, startHalf), 0])
    }
    if (endHead > 0) {
      const [tx, ty] = at(end)
      const [bx, by, nx, ny] = at(end - endHead)
      heads.push([head(tx, ty, bx, by, nx, ny, endHalf), 1])
    }
    return {
      heads,
      whole: piece(start, end),
      startHead,
      endHead,
      visible,
      piece: (from, to) => piece(start + from, start + to),
    }
  }

  function drawEdge(index: number, part: EdgePart = 0): void {
    const source = edges.source[index] ?? 0
    const target = edges.target[index] ?? 0
    const loop = source === target
    const bend = edges.bend[index] ?? 0
    const look = edgeLookAt(index, part)
    const line = edgeLine(edges, states, index, zoom, partMask(index, part))
    const width = Math.max(line.width, line.farWidth)
    const ax = sx(source)
    const ay = sy(source)
    const dx = sx(target)
    const dy = sy(target)
    const paths = scene.bundles
    const bundled = paths !== undefined && paths !== null && paths.count(index) > 1
    const spread =
      (loop
        ? loopReach(radius(source), bend, loopMinimum) * 1.5 + loopShift(nodes, source, zoom)
        : Math.abs(bend) * Math.hypot(dx - ax, dy - ay) * 2) +
      (bundled
        ? paths.slack(
            index,
            positions.x(source),
            positions.y(source),
            positions.x(target),
            positions.y(target),
          ) * zoom
        : 0)
    const pad = spread + width * 2 + haloSpan(look.halo) + 8
    if (
      outside(
        Math.min(ax, dx) - pad,
        Math.min(ay, dy) - pad,
        Math.max(ax, dx) + pad,
        Math.max(ay, dy) + pad,
      )
    )
      return
    const shape = bundled
      ? bundledShape(paths, index, line)
      : loop || bend !== 0
        ? curvedShape(index, line)
        : straightShape(index, line)
    if (!shape) return
    const colors = [paint(line.color), paint(line.farColor)] as const
    const parts: string[] = [open(look.opacity)]
    const from = shape.startHead
    const to = shape.visible - shape.endHead
    const cut = line.split < 0 ? to : Math.min(to, Math.max(from, shape.visible * line.split))
    const outline =
      part === 0 ? shape.whole : part === 1 ? shape.piece(0, cut) : shape.piece(cut, shape.visible)
    parts.push(
      ...haloBandsOf(
        look,
        (band, glow) =>
          `<path d="${outline}" fill="none"${paintAttribute('stroke', glow)} stroke-width="${num(width + band * 2)}"/>`,
      ),
    )
    const shift = look.flow * (scene.time ?? 0)
    const piece = (start: number, end: number, far: 0 | 1) => {
      if (end <= start) return
      const own = far ? line.farWidth : line.width
      const dash = (far ? line.farDash : line.dash) || (look.flow !== 0 ? 1 : 0)
      let style = ` stroke-width="${num(own)}"`
      if (dash === 1) {
        const period = Math.max(width * 5, 8)
        const offset = num(dashOffset(start, shift, period))
        style += ` stroke-dasharray="${num(period * 0.6)} ${num(period * 0.4)}" stroke-dashoffset="${offset}"`
      } else if (dash === 2) {
        const period = Math.max(width * 2.5, 4)
        const dot = Math.max(own * 0.6, 1)
        const offset = num(dashOffset(start - period / 2, shift, period))
        style = ` stroke-width="${num(dot * 2)}" stroke-linecap="round" stroke-dasharray="0 ${num(period)}" stroke-dashoffset="${offset}"`
      }
      parts.push(
        `<path d="${shape.piece(start, end)}" fill="none"${paintAttribute('stroke', colors[far])}${style}/>`,
      )
    }
    if (part !== 2) piece(from, cut, 0)
    if (part !== 1) piece(cut, to, 1)
    for (const [tip, end] of shape.heads) {
      if (part !== 0 && end !== part - 1) continue
      parts.push(`<path d="${tip}"${paintAttribute('fill', colors[end])}/>`)
    }
    parts.push('</g>')
    body.push(parts.join(''))
  }

  const pass = (index: number) =>
    (scene.bundles?.count(index) ?? 0) > 1
      ? 2
      : edges.source[index] === edges.target[index] || (edges.bend[index] ?? 0) !== 0
        ? 1
        : 0
  const nodeRaised = (index: number) => ((states.nodeMask[index] ?? 0) & states.nodeRaise) !== 0
  const edgeRaised = (index: number, part: EdgePart = 0) =>
    (partMask(index, part) & states.edgeRaise) !== 0
  const partsOf = (index: number): readonly EdgePart[] =>
    halvesAt(index) ? halvesParts : wholePart

  function badgeFrame(
    index: number,
  ): { height: number; x: number; y: number; upper: number } | null {
    if (isContainer(index)) {
      if (!boxes) return null
      const halfWidth = Math.max((boxes[index * 4] ?? 0) * zoom, 1.25)
      const halfHeight = Math.max((boxes[index * 4 + 1] ?? 0) * zoom, 1.25)
      const short = Math.min(halfWidth, halfHeight)
      const inset = Math.min((boxes[index * 4 + 2] ?? 0) * zoom, short) * boxBadgeInset
      return {
        height: Math.min(short * 2 * 0.55, badgeLimit),
        x: halfWidth - inset,
        y: halfHeight - inset,
        upper: 1,
      }
    }
    const diameter = drawnDiameter(nodes, index, zoom)
    const box = boxOf(index, sourceScratch)
    const x = box
      ? box.halfWidth - box.corner * boxBadgeInset
      : (isTriangle(index)
          ? triangleBadgeBottom
          : (badgeReach[nodes.shape[index] ?? 0] ?? Math.SQRT1_2)) * radius(index)
    return {
      height: Math.min(diameter * 0.55, badgeLimit),
      x,
      y: box ? box.halfHeight - box.corner * boxBadgeInset : x,
      upper: isTriangle(index) ? triangleBadgeTop / triangleBadgeBottom : 1,
    }
  }

  function drawBadges(indices: Iterable<number>): void {
    if (scene.badges === false) return
    const pills: string[] = []
    const texts: string[] = []
    for (const index of indices) {
      const badges = states.nodeBadges(index, nodes.badges[index] ?? null)
      if (!badges || nodes.alive[index] !== 1 || nodeFade(index) === 0) continue
      const frame = badgeFrame(index)
      if (!frame) continue
      const { height } = frame
      const x = sx(index)
      const y = sy(index)
      if (outside(x - frame.x - 40, y - frame.y - 20, x + frame.x + 40, y + frame.y + 20)) continue
      const look: Look = nodeLookAt(index)
      const opacity = look.opacity < 0.999 ? ` opacity="${fine(Math.max(0, look.opacity))}"` : ''
      const font = height * badgeFont
      for (const badge of badges) {
        if (height < badge.minSize) continue
        const share = badge.corner & 2 ? 1 : frame.upper
        const cx = x + (badge.corner & 1 ? 1 : -1) * frame.x * share
        const cy = y + (badge.corner & 2 ? 1 : -1) * frame.y * share
        const text =
          badge.text && height >= Math.max(badge.minSize, badgeTextMin) ? badge.text : null
        const words = text ? (measure.line(text, 500).width * font) / atlasFontSize : 0
        const iconed = badge.image !== null
        const pill = !text
          ? height
          : iconed
            ? words + height * badgeIconWidth
            : Math.max(height, words + height * 0.6)
        const ring = badge.ringWidth
        const stroke =
          ring > 0
            ? `${paintAttribute('stroke', paint(badge.ring))} stroke-width="${num(ring)}"`
            : ''
        pills.push(
          `<rect x="${num(cx - pill / 2 - ring / 2)}" y="${num(cy - height / 2 - ring / 2)}" width="${num(pill + ring)}" height="${num(height + ring)}" rx="${num(height / 2 + ring / 2)}"${paintAttribute('fill', paint(badge.fill))}${stroke}${opacity}/>`,
        )
        const image = badge.image ? scene.images.get(badge.image) : undefined
        if (badge.image && image) {
          const scale = Math.max(badge.imageScale, 0.001)
          const side = height * scale
          const ix = cx + (height - pill) / 2
          const tint =
            badge.imageColor === noColor ? '' : ` filter="url(#${tintId(badge.imageColor)})"`
          pills.push(
            `<use href="#${imageId(badge.image, image)}" width="1" height="1" transform="translate(${num(ix - side / 2)} ${num(cy - side / 2)}) scale(${fine(side)})" clip-path="url(#${clipId(0, scale)})"${tint}${opacity}/>`,
          )
        }
        if (text) {
          const tx = cx + (iconed ? height * badgeTextShift : 0)
          texts.push(
            `<text transform="translate(${num(tx)} ${num(cy + font * 0.35)}) scale(${fine(font / atlasFontSize)})" text-anchor="middle" font-size="${atlasFontSize}" font-weight="500"${paintAttribute('fill', paint(badge.color))}${opacity}>${directed(text)}</text>`,
          )
        }
      }
    }
    body.push(...pills, ...texts)
  }

  function textLine(
    x: number,
    y: number,
    align: number,
    factor: number,
    weight: number,
    font: string | null,
    color: Paint,
    haloed: boolean,
    text: string,
  ): string {
    const anchor = anchors[align === 1 ? 1 : align === -1 ? 2 : 0]
    const family = font ? ` font-family="${escapeXml(font)}"` : ''
    const outline = haloed
      ? `${paintAttribute('stroke', labelHalo)} stroke-width="${num(factor * haloStroke)}" stroke-linejoin="round" paint-order="stroke"`
      : ''
    const anchorAttribute = anchor === 'start' ? '' : ` text-anchor="${anchor}"`
    const weightAttribute = weight === 400 ? '' : ` font-weight="${weight}"`
    return `<text x="${num(x)}" y="${num(y)}"${anchorAttribute} font-size="${num(atlasFontSize * factor)}"${weightAttribute}${family}${paintAttribute('fill', color)}${outline}>${directed(text)}</text>`
  }

  function labelParts(
    label: PlacedLabel,
    ox: number,
    oy: number,
    lift: number,
    pixels: number,
    look: Look,
    weight: number,
    font: string | null,
  ): string {
    const scale = pixels / atlasFontSize
    const parts: string[] = [
      `<g transform="translate(${num(ox)} ${num(oy - lift)}) scale(${fine(scale)})">`,
    ]
    const plate = label.plate
    if (plate) {
      const round = Math.min(atlasFontSize * plateRadius, plate.hx, plate.hy)
      parts.push(
        `<rect x="${num(plate.cx - plate.hx)}" y="${num(plate.cy - plate.hy)}" width="${num(plate.hx * 2)}" height="${num(plate.hy * 2)}" rx="${num(round)}"${paintAttribute('fill', paint(label.background))}/>`,
      )
    }
    let top = label.top
    const contrast =
      label.inside &&
      look.labelColor === noColor &&
      paperOnFill(paletteRgba(look.fill), theme.labelInk, theme.labelPaper)
    for (const line of label.block.lines) {
      const primary = line.kind === 0
      const reversed = contrast && (!primary || label.color === noColor)
      const color = reversed
        ? primary
          ? paper
          : mutedPaperPaint
        : primary
          ? look.labelColor !== noColor
            ? paint(look.labelColor)
            : label.color !== noColor
              ? paint(label.color)
              : ink
          : muted
      parts.push(
        textLine(
          label.shift,
          top + atlasFontSize * line.factor,
          label.align,
          line.factor,
          primary ? weight : 400,
          font,
          color,
          !plate && !label.inside,
          line.text,
        ),
      )
      top += lineHeight * atlasFontSize * line.factor
    }
    parts.push('</g>')
    return parts.join('')
  }

  function drawNodeLabel(index: number, label: PlacedLabel): void {
    const look = nodeLookAt(index)
    const pixels = label.pixels
    const [dx, dy] = placementDirections[label.placement] ?? [0, 1]
    const edge =
      screenExtent(nodes, boxes, index, zoom, dx !== 0 ? 0 : 1) *
      placedShare(nodes.shape[index], label.placement)
    const reach = label.placement === 4 ? 0 : edge + Math.max(look.outlineWidth, 0) + labelGap
    const parts = labelParts(
      label,
      sx(index) + dx * reach,
      sy(index) + dy * reach,
      0,
      pixels,
      look,
      nodes.labelWeight[index] || 500,
      nodes.labelFont[index] ?? null,
    )
    body.push(`${open(look.opacity)}${parts}</g>`)
  }

  function drawEdgeLabel(index: number, label: PlacedLabel, anchor: EdgeAnchor): void {
    const look = edgeLookAt(index)
    const pixels = label.pixels
    const ends = label.end === 0 ? null : edges.ends
    const id = index * 2 + label.end - 1
    const line = ends ? edgeLine(edges, states, index, zoom) : null
    const width = line ? (label.end === 1 ? line.width : line.farWidth) : look.strokeWidth
    const lift = label.plate ? 0 : Math.max(width, 0.5) * 0.5 + edgeLabelGap
    const angle = (Math.atan2(anchor.ay, anchor.ax) * 180) / Math.PI
    const parts = labelParts(
      label,
      0,
      0,
      lift,
      pixels,
      look,
      (ends ? ends.labelWeight[id] : edges.labelWeight[index]) || 500,
      (ends ? ends.labelFont[id] : edges.labelFont[index]) ?? null,
    )
    const opacity = look.opacity < 0.999 ? ` opacity="${fine(Math.max(0, look.opacity))}"` : ''
    const rotation = Math.abs(angle) > 1e-6 ? ` rotate(${fine(angle)})` : ''
    body.push(
      `<g transform="translate(${num(anchor.x)} ${num(anchor.y)})${rotation}"${opacity}>${parts}</g>`,
    )
  }

  function drawShapeLabel(index: number, label: PlacedLabel, x: number, y: number): void {
    const texts = scene.shapes?.labels
    if (!scene.shapes || !texts) return
    const look = shapeLabelLook(states, index)
    const parts = labelParts(
      label,
      x,
      y,
      0,
      label.pixels,
      look,
      texts.labelWeight[index] || 500,
      texts.labelFont[index] ?? null,
    )
    body.push(`${open(look.opacity * shapeOpacity(scene.shapes, index, sight))}${parts}</g>`)
  }

  const hullLook: Look = {
    opacity: 1,
    strokeWidth: 0,
    halo: 0,
    haloColor: noColor,
    label: true,
    fill: noColor,
    stroke: noColor,
    outline: noColor,
    outlineWidth: 0,
    labelColor: noColor,
    flow: 0,
    dash: noColor,
  }
  const hullLabels: string[] = []
  const queued = {
    nodes: [[], []] as QueuedLabel[][],
    edges: [[], []] as QueuedLabel[][],
    shapes: [[], []] as QueuedLabel[][],
  }
  selectLabels({ ...scene, boxes }, scene.frame, scene.labels, measure, {
    node: (index, label) => {
      queued.nodes[label.highlight ? 1 : 0]?.push({ index, label, anchor: null })
    },
    edge: (index, label, anchor) => {
      queued.edges[label.highlight ? 1 : 0]?.push({ index, label, anchor: { ...anchor } })
    },
    shape: (index, label, x, y) => {
      const anchor = { x, y, ax: 1, ay: 0, room: 0 }
      queued.shapes[label.highlight ? 1 : 0]?.push({ index, label, anchor })
    },
    hull: (shape, label, x, y) => {
      const text = shape.label
      if (!text) return
      const parts = labelParts(
        label,
        x,
        y,
        0,
        label.pixels,
        hullLook,
        text.weight || 500,
        text.font,
      )
      hullLabels.push(`<g>${parts}</g>`)
    },
  })

  function drawLabels(pass: 0 | 1): void {
    for (const { index, label, anchor } of queued.shapes[pass] ?? []) {
      if (anchor) drawShapeLabel(index, label, anchor.x, anchor.y)
    }
    if (pass === 0) body.push(...hullLabels)
    for (const { index, label, anchor } of queued.edges[pass] ?? []) {
      if (anchor) drawEdgeLabel(index, label, anchor)
    }
    for (const { index, label } of queued.nodes[pass] ?? []) drawNodeLabel(index, label)
  }

  function drawGrid(grid: GridInput): void {
    const minor = paint(grid.color)
    const minorRgba = paletteRgba(grid.color)
    const majorRgba = paletteRgba(grid.majorColor)
    const dots = grid.pattern === 'dots'
    const dotScale = gridDotScale(view, grid.adaptive)
    for (const level of gridLevels(grid.spacing, view, frame, grid.adaptive)) {
      if (level.weight <= 0) continue
      const strength = Math.min(1, Math.max(0, level.weight - 1))
      const tone =
        level.weight <= 1
          ? { hex: minor.hex, alpha: minor.alpha * level.weight }
          : paintOf(mixRgba(minorRgba, majorRgba, strength))
      if (tone.alpha <= 0) continue
      const id = `${prefix}g${defs.length}`
      const pitch = level.pitch
      const shape = dots
        ? `<circle cx="${fine(pitch / 2)}" cy="${fine(pitch / 2)}" r="${fine((0.8 + 0.5 * strength) * dotScale)}"/>`
        : `<path d="M0 0H${fine(pitch)}V1H0ZM0 1H1V${fine(pitch)}H0Z"/>`
      const shift = dots ? pitch / 2 : 0.5
      defs.push(
        `<pattern id="${id}" patternUnits="userSpaceOnUse" x="${fine(level.offsetX - shift)}" y="${fine(level.offsetY - shift)}" width="${fine(pitch)}" height="${fine(pitch)}"><g${paintAttribute('fill', tone)}>${shape}</g></pattern>`,
      )
      body.push(`<rect width="${num(width)}" height="${num(height)}" fill="url(#${id})"/>`)
    }
  }

  function hullPath(shape: HullShape): string {
    const { data, length } = shape.outline
    const reach = shape.padding / zoom
    let path = ''
    for (let k = 0; k < length; k++) {
      const at = k * outlineStride
      const extent = (data[at + 4] ?? 0) + reach
      const x = flatOffsetX(transform, (data[at] ?? 0) + (data[at + 2] ?? 0) * extent)
      const y = flatOffsetY(transform, (data[at + 1] ?? 0) + (data[at + 3] ?? 0) * extent)
      path += `${k === 0 ? 'M' : 'L'}${num(x)} ${num(y)}`
    }
    return `${path}Z`
  }

  function drawHulls(shapes: readonly HullShape[]): void {
    const paths = shapes.map((shape) => (shape.outline.length > 0 ? hullPath(shape) : ''))
    shapes.forEach((shape, at) => {
      const fill = paint(shape.fill)
      if (paths[at] && fill.alpha > 0) {
        body.push(`<path d="${paths[at]}"${paintAttribute('fill', fill)}/>`)
      }
    })
    shapes.forEach((shape, at) => {
      const stroke = paint(shape.stroke)
      if (paths[at] && shape.strokeWidth > 0 && stroke.alpha > 0) {
        body.push(
          `<path d="${paths[at]}" fill="none"${paintAttribute('stroke', stroke)} stroke-width="${num(shape.strokeWidth)}" stroke-linejoin="round"/>`,
        )
      }
    })
  }

  if (scene.grid) drawGrid(scene.grid)
  const shapes = scene.shapes
  if (shapes?.any && shapes.engine) {
    const shapeLookAt = (index: number) => {
      const fade = shapeOpacity(shapes, index, sight)
      if (fade <= 0) return null
      const look = shapeLook(shapes, states, index, zoom)
      return {
        fill: look.fill,
        stroke: look.stroke,
        strokeWidth: look.strokeWidth,
        dash: look.dash,
        opacity: look.opacity * fade,
      }
    }
    const shapeRaised = (index: number) =>
      ((states.shapeMask[index] ?? 0) & states.shapeRaise) !== 0
    body.push(
      shapes.engine.svg(shapes, {
        zoom,
        offsetX,
        offsetY,
        positions,
        paint,
        look: shapeLookAt,
        raised: shapeRaised,
      }),
    )
  }
  const drawOrder = nodes.order.used
    ? nodes.order.list.subarray(0, nodes.order.length)
    : Array.from({ length: nodes.capacity }, (_, index) => index)
  const containers = scene.containers
  if (containers) {
    for (let slot = 0; slot < containers.count; slot++) {
      const index = containers.order[slot] ?? 0
      if (nodes.alive[index] !== 1 || !isContainer(index) || nodeFade(index) === 0) continue
      drawContainer(index, containers.boxes)
    }
  }
  if (scene.hulls) drawHulls(scene.hulls)
  for (const layer of scene.layers) {
    if (layer.kind === 'edges') {
      for (const kind of [0, 1, 2]) {
        for (let index = 0; index < edges.capacity; index++) {
          if (edges.alive[index] !== 1 || edges.slot[index] !== layer.slot) continue
          if (edgeFade(index) === 0 || pass(index) !== kind) continue
          for (const part of partsOf(index)) {
            if (!edgeRaised(index, part) && partFade(index, part) > 0) drawEdge(index, part)
          }
        }
      }
    } else {
      for (const index of drawOrder) {
        if (nodes.alive[index] !== 1 || nodes.slot[index] !== layer.slot) continue
        if (nodeFade(index) === 0) continue
        if (!nodeRaised(index) && !isContainer(index)) drawNode(index)
      }
    }
  }
  const plain: number[] = []
  for (const index of drawOrder) {
    if (!nodeRaised(index) && states.nodeBadges(index, nodes.badges[index] ?? null)) {
      plain.push(index)
    }
  }
  drawBadges(plain)
  drawLabels(0)
  for (const kind of [0, 1, 2]) {
    for (const index of states.highlightedEdges) {
      if (edges.alive[index] !== 1 || pass(index) !== kind || edgeFade(index) === 0) continue
      const halved = halvesAt(index)
      for (const part of partsOf(index)) {
        if ((!halved || edgeRaised(index, part)) && partFade(index, part) > 0) {
          drawEdge(index, part)
        }
      }
    }
  }
  for (const index of states.highlightedNodes) {
    if (nodes.alive[index] === 1 && !isContainer(index) && nodeFade(index) > 0) drawNode(index)
  }
  drawBadges(states.highlightedNodes)
  drawLabels(1)

  const size = `width="${num(width)}" height="${num(height)}"`
  const background =
    scene.background[3] > 0
      ? `<rect ${size}${paintAttribute('fill', paintOf(scene.background))}/>`
      : ''
  const title = scene.title ? `<title>${escapeXml(scene.title)}</title>` : ''
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" ${size} viewBox="0 0 ${num(width)} ${num(height)}" font-family="${escapeXml(theme.font)}" xml:space="preserve">`,
    title,
    defs.length > 0 ? `<defs>${defs.join('')}</defs>` : '',
    background,
    body.join(''),
    '</svg>',
  ].join('')
}
