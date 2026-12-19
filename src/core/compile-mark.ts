import type {
  BadgeCorner,
  EdgeEndOptions,
  EdgeEndsOptions,
  EdgeMark,
  LabelTextOptions,
  NodeMark,
  NodeOptions,
  ShapeMark,
  SizeScale,
} from '../types'
import { toAccessor } from './accessor'
import { badgeCorners } from './badges'
import { historyTime } from './history'
import { rawRead } from './raw'

export type Read = (datum: unknown) => unknown

export interface CompiledNodeLabel {
  readonly label: Read | null
  readonly secondary: Read | null
  readonly labelBackground: Read | null
  readonly labelText: CompiledLabelText
  readonly labelPlacement: Read | null
  readonly labelMinScreenSize: Read | null
}

export type CompiledBadges = ReadonlyArray<readonly [BadgeCorner, Read]>

export interface CompiledNodeMark extends CompiledNodeLabel {
  readonly color: Read | null
  readonly colorRaw: boolean
  readonly size: Read | null
  readonly sizeRaw: boolean
  readonly x: Read | null
  readonly y: Read | null
  readonly longitude: Read | null
  readonly latitude: Read | null
  readonly order: Read | null
  readonly shape: Read | null
  readonly width: Read | null
  readonly cornerRadius: Read | null
  readonly fill: Read | null
  readonly stroke: Read | null
  readonly strokeWidth: Read | null
  readonly outline: Read | null
  readonly outlineWidth: Read | null
  readonly opacity: Read | null
  readonly minZoom: Read | null
  readonly maxZoom: Read | null
  readonly time: Read | null
  readonly image: Read | null
  readonly badges: CompiledBadges
  readonly screenUnits: boolean
  readonly sizeScale: SizeScale | undefined
  readonly parent: Read | null
  readonly container: CompiledContainer
}

export interface CompiledShapeColor {
  readonly color: Read
  readonly colorRaw: boolean
  readonly fill: Read | null
  readonly stroke: Read | null
}

export interface CompiledContainer {
  readonly shape: Read | null
  readonly padding: Read | null
  readonly fill: Read | null
  readonly fillOpacity: Read | null
  readonly stroke: Read | null
  readonly strokeWidth: Read | null
  readonly spread: Read | null
  readonly gap: Read | null
  readonly label: CompiledNodeLabel | null
  readonly badges: CompiledBadges
  readonly layout: Read | null
}

export interface CompiledLabelText {
  readonly color: Read | null
  readonly size: Read | null
  readonly weight: Read | null
  readonly font: Read | null
  readonly maxWidth: Read | null
}

export interface CompiledEdgeMark {
  readonly color: Read | null
  readonly colorRaw: boolean
  readonly width: Read | null
  readonly widthRaw: boolean
  readonly label: Read | null
  readonly labelBackground: Read | null
  readonly labelText: CompiledLabelText
  readonly dash: Read | null
  readonly arrow: Read | null
  readonly stroke: Read | null
  readonly opacity: Read | null
  readonly minZoom: Read | null
  readonly maxZoom: Read | null
  readonly time: Read | null
  readonly flow: Read | null
  readonly bundle: Read | null
  readonly route: Read | null
  readonly bridge: Read | null
  readonly geodesic: Read | null
  readonly waypoints: Read | null
  readonly follow: Read | null
  readonly ends: CompiledEnds | null
}

export interface CompiledEnd {
  readonly color: Read | null
  readonly colorRaw: boolean
  readonly stroke: Read | null
  readonly width: Read | null
  readonly widthRaw: boolean
  readonly dash: Read | null
  readonly label: Read | null
  readonly labelBackground: Read | null
  readonly labelText: CompiledLabelText
}

export interface CompiledEnds {
  readonly split: Read | null
  readonly source: CompiledEnd
  readonly target: CompiledEnd
  readonly styled: boolean
}

function channel(value: string | Read | undefined): Read | null {
  return value === undefined ? null : toAccessor(value)
}

function timeChannel(value: string | Read | undefined, history: unknown): Read | null {
  return history === undefined ? channel(value) : historyTime(history, channel(value))
}

function numberChannel(value: unknown): Read | null {
  if (typeof value === 'number') return () => value
  return rawRead(value) ?? channel(value as string | Read | undefined)
}

function colorChannel(value: unknown): Read | null {
  return rawRead(value) ?? channel(value as string | Read | undefined)
}

function isRaw(value: unknown, literal: boolean): boolean {
  return (literal && typeof value === 'number') || rawRead(value) !== undefined
}

function style(value: unknown): Read | null {
  if (value === undefined) return null
  return typeof value === 'function' ? (value as Read) : () => value
}

export function labelText(options: LabelTextOptions<unknown> | null): CompiledLabelText {
  return {
    color: style(options?.color),
    size: style(options?.size),
    weight: style(options?.weight),
    font: style(options?.font),
    maxWidth: style(options?.maxWidth),
  }
}

function compileEnd(options: EdgeEndOptions<unknown> | undefined): CompiledEnd {
  const label = options?.label
  return {
    color: colorChannel(options?.color),
    colorRaw: isRaw(options?.color, false),
    stroke: style(options?.stroke),
    width: numberChannel(options?.width),
    widthRaw: isRaw(options?.width, true),
    dash: style(options?.dash),
    label: channel(typeof label === 'object' ? label.text : label),
    labelBackground: style(typeof label === 'object' ? label.background : undefined),
    labelText: labelText(typeof label === 'object' ? label : null),
  }
}

function compileEnds(options: EdgeEndsOptions<unknown> | undefined): CompiledEnds | null {
  if (!options) return null
  const source = compileEnd(options.source)
  const target = compileEnd(options.target)
  const styled = (end: CompiledEnd) => !!(end.color || end.stroke || end.width || end.dash)
  return {
    split: style(options.split),
    source,
    target,
    styled: styled(source) || styled(target),
  }
}

const nodeCache = new WeakMap<NodeMark<unknown>, CompiledNodeMark>()
const shapeCache = new WeakMap<ShapeMark<unknown>, CompiledShapeColor | null>()

export function compileShapeColor(mark: ShapeMark<unknown>): CompiledShapeColor | null {
  const cached = shapeCache.get(mark)
  if (cached !== undefined) return cached
  const options = mark.options
  const color = colorChannel(options.color)
  const compiled = color && {
    color,
    colorRaw: isRaw(options.color, false),
    fill: style(options.fill),
    stroke: style(options.stroke),
  }
  shapeCache.set(mark, compiled)
  return compiled
}
const edgeCache = new WeakMap<EdgeMark<unknown>, CompiledEdgeMark>()

function compileNodeLabel(label: NodeOptions<unknown>['label']): CompiledNodeLabel {
  return {
    label: channel(typeof label === 'object' ? label.text : label),
    secondary: channel(typeof label === 'object' ? label.secondary : undefined),
    labelBackground: style(typeof label === 'object' ? label.background : undefined),
    labelText: labelText(typeof label === 'object' ? label : null),
    labelPlacement: style(typeof label === 'object' ? label.placement : undefined),
    labelMinScreenSize: style(typeof label === 'object' ? label.minScreenSize : undefined),
  }
}

function compileBadges(options: NodeOptions<unknown>['badges'] | null): CompiledBadges {
  const badges: Array<readonly [BadgeCorner, Read]> = []
  for (const corner of badgeCorners) {
    const read = options?.[corner]
    if (read) badges.push([corner, read])
  }
  return badges
}

export function compileNodeMark(mark: NodeMark<unknown>): CompiledNodeMark {
  const cached = nodeCache.get(mark)
  if (cached) return cached
  const options = mark.options
  const container = options.container
  const compiled: CompiledNodeMark = {
    color: colorChannel(options.color),
    colorRaw: isRaw(options.color, false),
    size: numberChannel(options.size),
    sizeRaw: isRaw(options.size, true),
    x: channel(options.x),
    y: channel(options.y),
    longitude: channel(options.longitude),
    latitude: channel(options.latitude),
    ...compileNodeLabel(options.label),
    order: channel(options.order),
    shape: style(options.shape),
    width: style(options.width),
    cornerRadius: style(options.cornerRadius),
    fill: style(options.fill),
    stroke: style(options.stroke),
    strokeWidth: style(options.strokeWidth),
    outline: style(options.outline),
    outlineWidth: style(options.outlineWidth),
    opacity: style(options.opacity),
    minZoom: style(options.minZoom),
    maxZoom: style(options.maxZoom),
    time: timeChannel(options.time, options.history),
    image: style(options.image),
    badges: compileBadges(options.badges),
    screenUnits:
      options.units === 'screen' ||
      (options.units === undefined &&
        options.longitude !== undefined &&
        options.latitude !== undefined),
    sizeScale: options.sizeScale,
    parent: channel(options.parent),
    container: {
      shape: style(container?.shape),
      padding: style(container?.padding),
      fill: style(container?.fill),
      fillOpacity: style(container?.fillOpacity),
      stroke: style(container?.stroke),
      strokeWidth: style(container?.strokeWidth),
      spread: style(container?.spread),
      gap: style(container?.gap),
      label: container?.label === undefined ? null : compileNodeLabel(container.label ?? undefined),
      badges: compileBadges(container?.badges),
      layout: style(container?.layout),
    },
  }
  nodeCache.set(mark, compiled)
  return compiled
}

export function compileEdgeMark(mark: EdgeMark<unknown>): CompiledEdgeMark {
  const cached = edgeCache.get(mark)
  if (cached) return cached
  const options = mark.options
  const label = options.label
  const compiled: CompiledEdgeMark = {
    color: colorChannel(options.color),
    colorRaw: isRaw(options.color, false),
    width: numberChannel(options.width),
    widthRaw: isRaw(options.width, true),
    label: channel(typeof label === 'object' ? label.text : label),
    labelBackground: style(typeof label === 'object' ? label.background : undefined),
    labelText: labelText(typeof label === 'object' ? label : null),
    dash: style(options.dash),
    arrow: style(options.arrow),
    stroke: style(options.stroke),
    opacity: style(options.opacity),
    minZoom: style(options.minZoom),
    maxZoom: style(options.maxZoom),
    time: timeChannel(options.time, options.history),
    flow: style(options.flow),
    bundle: style(options.bundle),
    route: style(options.route),
    bridge: style(options.bridge),
    geodesic: style(options.geodesic),
    waypoints: channel(options.waypoints),
    follow: channel(options.follow),
    ends: compileEnds(options.ends),
  }
  edgeCache.set(mark, compiled)
  return compiled
}
