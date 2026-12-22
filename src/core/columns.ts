import type {
  BadgeCorner,
  ContainerShape,
  EdgeArrow,
  EdgeDash,
  Key,
  LabelPlacement,
  Layout,
  NodeShape,
} from '../types'
import { EdgeWaypoints } from './edge-waypoints'
import { NodeOrder } from './node-order'
import { SizeScales } from './size-scale'
import { TimeSpans } from './time-range'
import { WidthFloors } from './width-scale'
import { ZoomRanges } from './zoom-range'

export interface NodeBadge {
  readonly corner: number
  readonly text: string | null
  readonly fill: number
  readonly color: number
  readonly ring: number
  readonly ringWidth: number
  readonly image: string | null
  readonly imageScale: number
  readonly imageColor: number
  readonly minSize: number
}

export const badgeRingWidth = 1.5
export const badgeMinSize = 10
export const badgeImageScale = 0.7

export const noColor = 0xffffffff

export const containerShape = 3

export const containerCodes: Readonly<Record<ContainerShape, number>> = {
  rectangle: 1,
  circle: 2,
}

export const cornerCodes: Readonly<Record<BadgeCorner, number>> = {
  topLeft: 0,
  topRight: 1,
  bottomLeft: 2,
  bottomRight: 3,
}

export const shapeCodes: Readonly<Record<NodeShape, number>> = {
  circle: 0,
  square: 1,
  diamond: 2,
  box: 4,
  triangle: 5,
}

export const boxShape = 4
export const triangleShape = 5

export const placementCodes: Readonly<Record<LabelPlacement, number>> = {
  bottom: 0,
  top: 1,
  right: 2,
  left: 3,
  center: 4,
}

export const dashCodes: Readonly<Record<EdgeDash, number>> = { solid: 0, dashed: 1, dotted: 2 }

export const arrowCodes: Readonly<Record<EdgeArrow, number>> = {
  none: 0,
  source: 1,
  target: 2,
  both: 3,
}

type NumericArray = Float32Array | Uint8Array | Uint16Array | Uint32Array

function grow<A extends NumericArray>(array: A, length: number): A {
  const next = new (array.constructor as new (length: number) => A)(length)
  next.set(array)
  return next
}

function growColor(array: Uint32Array, length: number): Uint32Array {
  const next = new Uint32Array(length).fill(noColor)
  next.set(array)
  return next
}

function nextCapacity(capacity: number, index: number): number {
  return Math.max(64, capacity * 2, index + 1)
}

export class NodeColumns {
  capacity = 0
  keys: (Key | undefined)[] = []
  alive: Uint8Array = new Uint8Array(0)
  slot: Uint16Array = new Uint16Array(0)
  size: Float32Array = new Float32Array(0)
  shape: Uint8Array = new Uint8Array(0)
  width: Float32Array = new Float32Array(0)
  corner: Float32Array = new Float32Array(0)
  fitLabel: Uint8Array = new Uint8Array(0)
  fill: Uint32Array = new Uint32Array(0)
  stroke: Uint32Array = new Uint32Array(0)
  strokeWidth: Float32Array = new Float32Array(0)
  outline: Uint32Array = new Uint32Array(0)
  outlineWidth: Float32Array = new Float32Array(0)
  opacity: Float32Array = new Float32Array(0)
  screenUnits: Uint8Array = new Uint8Array(0)
  sizeRule: Uint8Array = new Uint8Array(0)
  label: (string | null)[] = []
  secondary: (string | null)[] = []
  labelBackground: Uint32Array = new Uint32Array(0)
  labelColor: Uint32Array = new Uint32Array(0)
  labelSize: Float32Array = new Float32Array(0)
  labelWeight: Uint16Array = new Uint16Array(0)
  labelFont: (string | null)[] = []
  labelPlacement: Uint8Array = new Uint8Array(0)
  labelMaxWidth: Float32Array = new Float32Array(0)
  labelMinScreenSize: Float32Array = new Float32Array(0)
  image: (string | null)[] = []
  imageScale: Float32Array = new Float32Array(0)
  imageColor: Uint32Array = new Uint32Array(0)
  badges: (readonly NodeBadge[] | null)[] = []
  container: Uint8Array = new Uint8Array(0)
  padding: Float32Array = new Float32Array(0)
  spread: Uint8Array = new Uint8Array(0)
  gap: Float32Array = new Float32Array(0)
  containerBoxes: Float32Array | null = null
  readonly containerLayouts: Map<number, Layout> = new Map()
  readonly zoom: ZoomRanges = new ZoomRanges()
  readonly time: TimeSpans = new TimeSpans()
  readonly order: NodeOrder = new NodeOrder()
  readonly sizeScales: SizeScales = new SizeScales()

  reserve(index: number): void {
    if (index < this.capacity) return
    const capacity = nextCapacity(this.capacity, index)
    this.zoom.reserve(capacity)
    this.time.reserve(capacity)
    this.container = grow(this.container, capacity)
    this.padding = grow(this.padding, capacity)
    this.spread = grow(this.spread, capacity)
    this.gap = grow(this.gap, capacity)
    this.alive = grow(this.alive, capacity)
    this.slot = grow(this.slot, capacity)
    this.size = grow(this.size, capacity)
    this.shape = grow(this.shape, capacity)
    this.width = grow(this.width, capacity)
    this.corner = grow(this.corner, capacity)
    this.fitLabel = grow(this.fitLabel, capacity)
    this.fill = grow(this.fill, capacity)
    this.stroke = grow(this.stroke, capacity)
    this.strokeWidth = grow(this.strokeWidth, capacity)
    this.outline = grow(this.outline, capacity)
    this.outlineWidth = grow(this.outlineWidth, capacity)
    this.opacity = grow(this.opacity, capacity)
    this.screenUnits = grow(this.screenUnits, capacity)
    this.sizeRule = grow(this.sizeRule, capacity)
    this.labelBackground = growColor(this.labelBackground, capacity)
    this.labelColor = growColor(this.labelColor, capacity)
    this.labelSize = grow(this.labelSize, capacity)
    this.labelWeight = grow(this.labelWeight, capacity)
    this.labelPlacement = grow(this.labelPlacement, capacity)
    this.labelMaxWidth = grow(this.labelMaxWidth, capacity)
    this.labelMinScreenSize = grow(this.labelMinScreenSize, capacity)
    this.imageScale = grow(this.imageScale, capacity)
    this.imageColor = growColor(this.imageColor, capacity)
    this.capacity = capacity
  }

  clear(index: number): void {
    if (index >= this.capacity) return
    this.alive[index] = 0
    this.container[index] = 0
    this.spread[index] = 0
    this.fitLabel[index] = 0
    this.zoom.clear(index)
    this.time.clear(index)
    this.keys[index] = undefined
    this.label[index] = null
    this.secondary[index] = null
    this.labelFont[index] = null
    this.image[index] = null
    this.badges[index] = null
    if (this.containerLayouts.size > 0) this.containerLayouts.delete(index)
  }
}

export class EdgeEnds {
  capacity = 0
  styled: Uint8Array = new Uint8Array(0)
  halves: Uint8Array = new Uint8Array(0)
  split: Float32Array = new Float32Array(0)
  color: Uint32Array = new Uint32Array(0)
  width: Float32Array = new Float32Array(0)
  dash: Uint8Array = new Uint8Array(0)
  label: (string | null)[] = []
  labelBackground: Uint32Array = new Uint32Array(0)
  labelColor: Uint32Array = new Uint32Array(0)
  labelSize: Float32Array = new Float32Array(0)
  labelWeight: Uint16Array = new Uint16Array(0)
  labelFont: (string | null)[] = []
  labelMaxWidth: Float32Array = new Float32Array(0)
  styledCount = 0
  halvesCount = 0
  labeled = 0

  reserve(capacity: number): void {
    if (capacity <= this.capacity) return
    const pairs = capacity * 2
    this.styled = grow(this.styled, capacity)
    this.halves = grow(this.halves, capacity)
    const split = new Float32Array(capacity).fill(Number.NaN)
    split.set(this.split)
    this.split = split
    this.color = growColor(this.color, pairs)
    this.width = grow(this.width, pairs)
    this.dash = grow(this.dash, pairs)
    this.labelBackground = growColor(this.labelBackground, pairs)
    this.labelColor = growColor(this.labelColor, pairs)
    this.labelSize = grow(this.labelSize, pairs)
    this.labelWeight = grow(this.labelWeight, pairs)
    this.labelMaxWidth = grow(this.labelMaxWidth, pairs)
    this.capacity = capacity
  }

  setStyled(index: number, styled: boolean): void {
    const before = this.styled[index] === 1
    if (before === styled) return
    this.styledCount += styled ? 1 : -1
    this.styled[index] = styled ? 1 : 0
  }

  setHalves(index: number, halves: boolean): void {
    const before = this.halves[index] === 1
    if (before === halves) return
    this.halvesCount += halves ? 1 : -1
    this.halves[index] = halves ? 1 : 0
  }

  setLabel(id: number, text: string | null): void {
    const before = (this.label[id] ?? null) !== null
    if (before !== (text !== null)) this.labeled += text === null ? -1 : 1
    this.label[id] = text
  }

  clear(index: number): void {
    if (index >= this.capacity) return
    this.setStyled(index, false)
    this.setHalves(index, false)
    this.split[index] = Number.NaN
    for (let id = index * 2; id < index * 2 + 2; id++) {
      this.setLabel(id, null)
      this.labelFont[id] = null
      this.color[id] = noColor
    }
  }
}

export class EdgeColumns {
  capacity = 0
  keys: (Key | undefined)[] = []
  alive: Uint8Array = new Uint8Array(0)
  slot: Uint16Array = new Uint16Array(0)
  source: Uint32Array = new Uint32Array(0)
  target: Uint32Array = new Uint32Array(0)
  color: Uint32Array = new Uint32Array(0)
  width: Float32Array = new Float32Array(0)
  dash: Uint8Array = new Uint8Array(0)
  arrow: Uint8Array = new Uint8Array(0)
  opacity: Float32Array = new Float32Array(0)
  bend: Float32Array = new Float32Array(0)
  flow: Float32Array = new Float32Array(0)
  flowCount = 0
  bundle: Uint8Array = new Uint8Array(0)
  route: Uint8Array = new Uint8Array(0)
  bridge: Uint8Array = new Uint8Array(0)
  geodesic: Uint8Array = new Uint8Array(0)
  label: (string | null)[] = []
  labelBackground: Uint32Array = new Uint32Array(0)
  labelColor: Uint32Array = new Uint32Array(0)
  labelSize: Float32Array = new Float32Array(0)
  labelWeight: Uint16Array = new Uint16Array(0)
  labelFont: (string | null)[] = []
  labelMaxWidth: Float32Array = new Float32Array(0)
  ends: EdgeEnds | null = null
  waypoints: EdgeWaypoints | null = null
  readonly zoom: ZoomRanges = new ZoomRanges()
  readonly time: TimeSpans = new TimeSpans()
  readonly floors: WidthFloors = new WidthFloors()

  useEnds(): EdgeEnds {
    this.ends ??= new EdgeEnds()
    this.ends.reserve(this.capacity)
    return this.ends
  }

  useWaypoints(): EdgeWaypoints {
    this.waypoints ??= new EdgeWaypoints()
    this.waypoints.reserve(this.capacity)
    return this.waypoints
  }

  reserve(index: number): void {
    if (index < this.capacity) return
    const capacity = nextCapacity(this.capacity, index)
    this.zoom.reserve(capacity)
    this.time.reserve(capacity)
    this.ends?.reserve(capacity)
    this.waypoints?.reserve(capacity)
    this.alive = grow(this.alive, capacity)
    this.slot = grow(this.slot, capacity)
    this.source = grow(this.source, capacity)
    this.target = grow(this.target, capacity)
    this.color = grow(this.color, capacity)
    this.width = grow(this.width, capacity)
    this.dash = grow(this.dash, capacity)
    this.arrow = grow(this.arrow, capacity)
    this.opacity = grow(this.opacity, capacity)
    this.bend = grow(this.bend, capacity)
    this.flow = grow(this.flow, capacity)
    this.bundle = grow(this.bundle, capacity)
    this.route = grow(this.route, capacity)
    this.bridge = grow(this.bridge, capacity)
    this.geodesic = grow(this.geodesic, capacity)
    this.labelBackground = growColor(this.labelBackground, capacity)
    this.labelColor = growColor(this.labelColor, capacity)
    this.labelSize = grow(this.labelSize, capacity)
    this.labelWeight = grow(this.labelWeight, capacity)
    this.labelMaxWidth = grow(this.labelMaxWidth, capacity)
    this.capacity = capacity
  }

  clear(index: number): void {
    if (index >= this.capacity) return
    this.alive[index] = 0
    this.bend[index] = 0
    this.bundle[index] = 0
    this.route[index] = 0
    this.bridge[index] = 0
    this.geodesic[index] = 0
    this.zoom.clear(index)
    this.time.clear(index)
    this.setFlow(index, 0)
    this.keys[index] = undefined
    this.label[index] = null
    this.labelFont[index] = null
    this.ends?.clear(index)
    this.waypoints?.clear(index)
  }

  setFlow(index: number, speed: number): void {
    const before = this.flow[index] ?? 0
    if (before === speed) return
    if (before === 0) this.flowCount++
    else if (speed === 0) this.flowCount--
    this.flow[index] = speed
  }
}
