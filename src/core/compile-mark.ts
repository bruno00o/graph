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
import { badgeCorners } from './badges'
import { guarded, guardedAccessor } from './guarded'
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
  return value === undefined ? null : guardedAccessor(value)
}

function timeChannel(value: string | Read | undefined, history: unknown): Read | null {
  return history === undefined ? channel(value) : historyTime(history, channel(value))
}

function rawChannel(value: unknown): Read | null {
  const read = rawRead(value)
  return read ? guarded(read) : null
}

function numberChannel(value: unknown): Read | null {
  if (typeof value === 'number') return () => value
  return rawChannel(value) ?? channel(value as string | Read | undefined)
}

function colorChannel(value: unknown): Read | null {
  return rawChannel(value) ?? channel(value as string | Read | undefined)
}

function isRaw(value: unknown, literal: boolean): boolean {
  return (literal && typeof value === 'number') || rawRead(value) !== undefined
}

export function styleChannel(value: unknown): Read | null {
  if (value === undefined) return null
  return typeof value === 'function' ? guarded(value as Read) : () => value
}

export function labelText(options: LabelTextOptions<unknown> | null): CompiledLabelText {
  return {
    color: styleChannel(options?.color),
    size: styleChannel(options?.size),
    weight: styleChannel(options?.weight),
    font: styleChannel(options?.font),
    maxWidth: styleChannel(options?.maxWidth),
  }
}

function compileEnd(options: EdgeEndOptions<unknown> | undefined): CompiledEnd {
  const label = options?.label
  return {
    color: colorChannel(options?.color),
    colorRaw: isRaw(options?.color, false),
    stroke: styleChannel(options?.stroke),
    width: numberChannel(options?.width),
    widthRaw: isRaw(options?.width, true),
    dash: styleChannel(options?.dash),
    label: channel(typeof label === 'object' ? label.text : label),
    labelBackground: styleChannel(typeof label === 'object' ? label.background : undefined),
    labelText: labelText(typeof label === 'object' ? label : null),
  }
}

function compileEnds(options: EdgeEndsOptions<unknown> | undefined): CompiledEnds | null {
  if (!options) return null
  const source = compileEnd(options.source)
  const target = compileEnd(options.target)
  const styled = (end: CompiledEnd) => !!(end.color || end.stroke || end.width || end.dash)
  return {
    split: styleChannel(options.split),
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
    fill: styleChannel(options.fill),
    stroke: styleChannel(options.stroke),
  }
  shapeCache.set(mark, compiled)
  return compiled
}
const edgeCache = new WeakMap<EdgeMark<unknown>, CompiledEdgeMark>()

function compileNodeLabel(label: NodeOptions<unknown>['label']): CompiledNodeLabel {
  return {
    label: channel(typeof label === 'object' ? label.text : label),
    secondary: channel(typeof label === 'object' ? label.secondary : undefined),
    labelBackground: styleChannel(typeof label === 'object' ? label.background : undefined),
    labelText: labelText(typeof label === 'object' ? label : null),
    labelPlacement: styleChannel(typeof label === 'object' ? label.placement : undefined),
    labelMinScreenSize: styleChannel(typeof label === 'object' ? label.minScreenSize : undefined),
  }
}

function compileBadges(options: NodeOptions<unknown>['badges'] | null): CompiledBadges {
  const badges: Array<readonly [BadgeCorner, Read]> = []
  for (const corner of badgeCorners) {
    const read = options?.[corner]
    if (read) badges.push([corner, guarded(read as Read)])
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
    shape: styleChannel(options.shape),
    width: styleChannel(options.width),
    cornerRadius: styleChannel(options.cornerRadius),
    fill: styleChannel(options.fill),
    stroke: styleChannel(options.stroke),
    strokeWidth: styleChannel(options.strokeWidth),
    outline: styleChannel(options.outline),
    outlineWidth: styleChannel(options.outlineWidth),
    opacity: styleChannel(options.opacity),
    minZoom: styleChannel(options.minZoom),
    maxZoom: styleChannel(options.maxZoom),
    time: timeChannel(options.time, options.history),
    image: styleChannel(options.image),
    badges: compileBadges(options.badges),
    screenUnits:
      options.units === 'screen' ||
      (options.units === undefined &&
        options.longitude !== undefined &&
        options.latitude !== undefined),
    sizeScale: options.sizeScale,
    parent: channel(options.parent),
    container: {
      shape: styleChannel(container?.shape),
      padding: styleChannel(container?.padding),
      fill: styleChannel(container?.fill),
      fillOpacity: styleChannel(container?.fillOpacity),
      stroke: styleChannel(container?.stroke),
      strokeWidth: styleChannel(container?.strokeWidth),
      spread: styleChannel(container?.spread),
      gap: styleChannel(container?.gap),
      label: container?.label === undefined ? null : compileNodeLabel(container.label ?? undefined),
      badges: compileBadges(container?.badges),
      layout: styleChannel(container?.layout),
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
    labelBackground: styleChannel(typeof label === 'object' ? label.background : undefined),
    labelText: labelText(typeof label === 'object' ? label : null),
    dash: styleChannel(options.dash),
    arrow: styleChannel(options.arrow),
    stroke: styleChannel(options.stroke),
    opacity: styleChannel(options.opacity),
    minZoom: styleChannel(options.minZoom),
    maxZoom: styleChannel(options.maxZoom),
    time: timeChannel(options.time, options.history),
    flow: styleChannel(options.flow),
    bundle: styleChannel(options.bundle),
    route: styleChannel(options.route),
    bridge: styleChannel(options.bridge),
    geodesic: styleChannel(options.geodesic),
    waypoints: channel(options.waypoints),
    follow: channel(options.follow),
    ends: compileEnds(options.ends),
  }
  edgeCache.set(mark, compiled)
  return compiled
}
