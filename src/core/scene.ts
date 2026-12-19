import type { ResolvedDefinition } from '../resolved-definition'
import { type ResolvedColorScale, resolveColorScale } from '../scales/color-scale'
import { combineExtents, type Extent, ExtentTracker, sameExtent } from '../scales/extent'
import { type ResolvedNumberScale, resolveNumberScale } from '../scales/number-scale'
import { defaults } from '../theme/tokens'
import type {
  ColorScale,
  ContainerShape,
  EdgeArrow,
  EdgeDash,
  EdgeMark,
  Key,
  LabelPlacement,
  Mark,
  MarkName,
  NodeMark,
  NodeShape,
  NumberScale,
  ScalesOptions,
  ShapeMark,
} from '../types'
import { type BadgePaint, finiteOr, readBadge, readImage } from './badges'
import {
  arrowCodes,
  boxShape,
  containerCodes,
  containerShape,
  cornerCodes,
  dashCodes,
  EdgeColumns,
  type EdgeEnds,
  type NodeBadge,
  NodeColumns,
  noColor,
  placementCodes,
  shapeCodes,
} from './columns'
import {
  type CompiledBadges,
  type CompiledEdgeMark,
  type CompiledEnd,
  type CompiledNodeMark,
  type CompiledShapeColor,
  compileEdgeMark,
  compileNodeMark,
  compileShapeColor,
} from './compile-mark'
import { createEdgeLanes } from './edge-lanes'
import { flowSpeed } from './flow'
import type {
  EdgeRecord,
  ElementChanges,
  GraphChanges,
  NodeRecord,
  ShapeRecord,
} from './graph-model'
import { type HistoryTrail, historyEngineOf, type PastScales, type PastSink } from './history'
import { IndexSet } from './index-set'
import { nodeLabelSize } from './label-metrics'
import { positive, readBackground, swapColor, toColor, toText, writeLabelText } from './label-text'
import {
  boxPadding,
  estimateTextWidth,
  labelWidth,
  primaryWeight,
  type TextWidth,
} from './label-width'
import { readLayout } from './layout-scopes'
import type { LookParts, LookRegistry } from './looks'
import { MarkLayers } from './mark-layers'
import { boxCornerShare } from './node-shape'
import { Palette } from './palette'
import { shapeKinds } from './shape-engine'
import { ShapeStore } from './shape-store'
import { sizeRuleOf, sizeSlots } from './size-scale'
import { spreadGap } from './spread'
import { carriersOf } from './support'
import { leastWidth } from './width-scale'
import { readMaxZoom, readMinZoom } from './zoom-range'

export interface Layer {
  readonly kind: 'nodes' | 'edges'
  readonly slot: number
}

export interface SceneDirty {
  readonly nodes: IndexSet
  readonly edges: IndexSet
  readonly palette: boolean
  readonly layers: boolean
}

export interface SceneNodeRecord extends NodeRecord {
  readonly container?: boolean
  readonly units?: NodeMark<unknown>
}

export interface SceneEdgeRecord extends EdgeRecord {
  readonly look?: EdgeMark<unknown>
  readonly straight?: boolean
  readonly halves?: boolean
}

export interface SceneModel {
  nodes(): Iterable<SceneNodeRecord>
  edges(): Iterable<SceneEdgeRecord>
  nodeAt(index: number): SceneNodeRecord | undefined
  edgeAt(index: number): SceneEdgeRecord | undefined
  shapes?(): Iterable<ShapeRecord>
  shapeAt?(index: number): ShapeRecord | undefined
  node?(key: Key): { readonly index: number } | undefined
  trail?(kind: 'nodes' | 'edges' | 'shapes', key: Key): HistoryTrail | null
  rowVersion?(): number
}

export interface SceneColorScale {
  readonly kind: ColorKind | null
  readonly slot: number
  readonly scale: ResolvedColorScale
  readonly extent: Extent | null
  readonly past: ReadonlyMap<unknown, number> | null
}

export interface SceneNumberScale {
  readonly slot: number
  readonly scale: ResolvedNumberScale
  readonly extent: Extent | null
}

export interface SceneScales {
  readonly color: SceneColorScale
  readonly size: SceneNumberScale
  readonly width: SceneNumberScale
  readonly nodeColors: readonly (SceneColorScale | null)[]
  readonly edgeColors: readonly (SceneColorScale | null)[]
  readonly shapeColors: readonly (SceneColorScale | null)[]
  readonly sizes: readonly (SceneNumberScale | null)[]
  readonly widths: readonly (SceneNumberScale | null)[]
  readonly nodeColor: readonly unknown[]
  readonly edgeColor: readonly unknown[]
  readonly endColor: readonly unknown[]
  readonly shapeColor: readonly unknown[]
}

type ColorKind = 'nodes' | 'edges' | 'shapes'

export interface Scene {
  readonly nodes: NodeColumns
  readonly edges: EdgeColumns
  readonly palette: Palette
  readonly layers: readonly Layer[]
  readonly markLayers: MarkLayers
  readonly shapes: ShapeStore
  readonly textWidth: TextWidth
  scales(): SceneScales
  setDefinition(definition: ResolvedDefinition): void
  apply(model: SceneModel, changes: GraphChanges): void
  remeasure(): boolean
  setGroupFillOpacity(opacity: number | null): boolean
  setLooks(looks: LookRegistry | null): void
  restyle(model: SceneModel, nodes: Iterable<number>, edges: Iterable<number>): void
  takeDirty(): SceneDirty
}

const savedFill = 1
const savedStroke = 2
const savedStrokeWidth = 4
const savedOutline = 8
const savedOpacity = 16
const savedSize = 32
const savedShape = 64
const savedImage = 128
const savedLabel = 256
const savedBadges = 512
const savedWidth = 1024
const savedDash = 2048
const savedArrow = 4096
const savedFlow = 8192
const savedEnds = 16384

class SavedLook {
  mask = 0
  fill = noColor
  stroke = noColor
  strokeWidth = 0
  outline = noColor
  outlineWidth = 0
  opacity = 1
  size = 0
  shape = 0
  image: string | null = null
  imageScale = 1
  imageColor = noColor
  label: string | null = null
  secondary: string | null = null
  labelColor = noColor
  labelSize = 0
  labelWeight = 0
  labelBackground = noColor
  badges: readonly NodeBadge[] | null = null
  width = 0
  dash = 0
  arrow = 0
  flow = 0
  sourceColor = noColor
  targetColor = noColor
  sourceWidth = 0
  targetWidth = 0
  sourceDash = 0
  targetDash = 0
}

function labelTouched(look: LookParts): boolean {
  return (
    look.text !== undefined ||
    look.secondary !== undefined ||
    look.labelColor !== undefined ||
    look.labelSize !== undefined ||
    look.labelWeight !== undefined ||
    look.background !== undefined
  )
}

function sameList(a: readonly unknown[] | undefined, b: readonly unknown[] | undefined): boolean {
  if (a === b) return true
  if (!a || !b || a.length !== b.length) return false
  return a.every((value, index) => Object.is(value, b[index]))
}

function sameScale(a: ColorScale | NumberScale | undefined, b: typeof a): boolean {
  if (a === b) return true
  if (!a || !b || typeof a === 'function' || typeof b === 'function') return false
  return a.type === b.type && sameList(a.domain, b.domain) && sameList(a.range, b.range)
}

class ColorState {
  extent: Extent | null = null
  readonly nodes: ExtentTracker = new ExtentTracker()
  readonly edges: ExtentTracker = new ExtentTracker()
  readonly ends: ExtentTracker = new ExtentTracker()
  readonly shapes: ExtentTracker = new ExtentTracker()
  members: Map<unknown, number> | null = null
  readonly idle: Set<unknown> = new Set()
  past: Extent | null = null
  pastHeld: Map<unknown, number> | null = null

  constructor(
    public options: ColorScale | undefined,
    public scale: ResolvedColorScale,
    readonly kind: ColorKind | null,
    public slot: number,
    public name: MarkName | undefined,
  ) {}

  dataExtent(ends: boolean): Extent | null {
    const own = combineExtents(
      combineExtents(combineExtents(this.nodes.extent, this.edges.extent), this.shapes.extent),
      this.past,
    )
    return ends ? combineExtents(own, this.ends.extent) : own
  }

  hold(value: unknown): void {
    const members = this.members
    if (!members || value === null || value === undefined) return
    members.set(value, (members.get(value) ?? 0) + 1)
  }

  release(value: unknown): void {
    const members = this.members
    if (!members || value === null || value === undefined) return
    const count = (members.get(value) ?? 0) - 1
    if (count > 0) {
      members.set(value, count)
      return
    }
    members.delete(value)
    this.idle.add(value)
  }

  settle(count: (state: ColorState, members: Map<unknown, number>) => void): void {
    const scale = this.scale
    if (scale.kind !== 'categorical' || scale.size() <= scale.range.length) return
    let members = this.members
    if (!members) {
      members = new Map()
      count(this, members)
      this.members = members
      for (const value of scale.categories()) if (!members.has(value)) this.idle.add(value)
    }
    for (const value of this.idle) {
      if (scale.size() <= scale.range.length) return
      this.idle.delete(value)
      if (!members.has(value) && !this.pastHeld?.has(value)) scale.forget(value)
    }
  }

  recount(): void {
    this.members = null
    this.idle.clear()
  }

  clear(): void {
    this.extent = null
    this.past = null
    this.pastHeld = null
    this.nodes.clear()
    this.edges.clear()
    this.ends.clear()
    this.shapes.clear()
  }
}

interface WantedColors {
  readonly options: readonly (ColorScale | undefined)[]
  readonly names: readonly (MarkName | undefined)[]
}

interface SlotColumns {
  readonly alive: Uint8Array
  readonly slot: Uint16Array
}

interface ColorFallbacks {
  readonly nodeFill: number
  readonly nodeStroke: number
  readonly nodeOutline: number
  readonly groupFill: number
  readonly groupStroke: number
  readonly edgeColor: number
  readonly badgeFill: number
  readonly badgeInk: number
  readonly badgeRing: number
  readonly labelBackground: number
}

class NumberState {
  domain: Extent | null = null
  past: Extent | null = null
  readonly values: ExtentTracker = new ExtentTracker()
  readonly ends: ExtentTracker = new ExtentTracker()

  constructor(
    public options: NumberScale | undefined,
    public scale: ResolvedNumberScale,
    readonly slot: number,
  ) {}

  dataExtent(ends: boolean): Extent | null {
    const own = combineExtents(this.values.extent, this.past)
    return ends ? combineExtents(own, this.ends.extent) : own
  }

  clear(): void {
    this.domain = null
    this.past = null
    this.values.clear()
    this.ends.clear()
  }
}

type Fallback = { readonly type: 'sqrt' | 'linear'; readonly range: Extent }
const sizeFallback: Fallback = { type: 'sqrt', range: defaults.nodeSizeRange }
const widthFallback: Fallback = { type: 'linear', range: defaults.edgeWidthRange }

type ScaledMark = NodeMark<unknown> | EdgeMark<unknown> | ShapeMark<unknown>

function ownScales(
  marks: readonly Mark[],
  kind: ColorKind,
  channel: 'color' | 'size' | 'width',
): (ColorScale | NumberScale | undefined)[] {
  const own: (ColorScale | NumberScale | undefined)[] = []
  for (const mark of marks) {
    if (mark.type !== kind) continue
    const scales = (mark as ScaledMark).options.scales as
      | Readonly<Record<string, ColorScale | NumberScale | undefined>>
      | undefined
    own.push(scales?.[channel])
  }
  return own
}

function wantedColors(marks: readonly Mark[], kind: ColorKind): WantedColors {
  const names: (MarkName | undefined)[] = []
  for (const mark of marks) {
    if (mark.type === kind) names.push((mark as ScaledMark).name)
  }
  return { options: ownScales(marks, kind, 'color') as (ColorScale | undefined)[], names }
}

function wantedShapeColors(slots: ReadonlyMap<object, number>): WantedColors {
  const options: (ColorScale | undefined)[] = []
  const names: (MarkName | undefined)[] = []
  for (const mark of slots.keys()) {
    const shape = mark as ShapeMark<unknown>
    options.push(shape.options.scales?.color)
    names.push(shape.name)
  }
  return { options, names }
}

function tint(color: string | null): string | null {
  return color === null ? null : `color-mix(in srgb, ${color} 20%, transparent)`
}

function toNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : Number.NaN
}

function codeOf<T extends string>(codes: Readonly<Record<T, number>>, value: unknown): number {
  return typeof value === 'string' && Object.hasOwn(codes, value) ? codes[value as T] : 0
}

function readBadges(
  compiled: CompiledBadges,
  datum: unknown,
  paint: BadgePaint,
  fallbacks: ColorFallbacks,
): NodeBadge[] | null {
  if (compiled.length === 0) return null
  const badges: NodeBadge[] = []
  for (const [corner, read] of compiled) {
    const badge = readBadge(cornerCodes[corner], read(datum), paint, fallbacks)
    if (badge) badges.push(badge)
  }
  return badges.length === 0 ? null : badges
}

class RecordBatch<R extends { readonly index: number }> {
  readonly records: R[] = []
  maxIndex = -1
  #stamps: Uint32Array = new Uint32Array(0)
  #generation = 0

  reset(): void {
    this.records.length = 0
    this.maxIndex = -1
    this.#generation = (this.#generation + 1) >>> 0
    if (this.#generation === 0) {
      this.#stamps.fill(0)
      this.#generation = 1
    }
  }

  has(index: number): boolean {
    return this.#stamps[index] === this.#generation
  }

  add(record: R): void {
    const index = record.index
    if (index >= this.#stamps.length) {
      const stamps = new Uint32Array(Math.max(64, this.#stamps.length * 2, index + 1))
      stamps.set(this.#stamps)
      this.#stamps = stamps
    }
    if (this.#stamps[index] === this.#generation) return
    this.#stamps[index] = this.#generation
    if (index > this.maxIndex) this.maxIndex = index
    this.records.push(record)
  }
}

function layeredMarks(marks: readonly Mark[]): (NodeMark<unknown> | EdgeMark<unknown>)[] {
  return marks.filter(
    (mark): mark is NodeMark<unknown> | EdgeMark<unknown> =>
      mark.type === 'nodes' || mark.type === 'edges',
  )
}

function layersOf(marks: readonly (NodeMark<unknown> | EdgeMark<unknown>)[]): Layer[] {
  const slots = { nodes: 0, edges: 0 }
  return marks.map((mark) => ({ kind: mark.type, slot: slots[mark.type]++ }))
}

function pinFallbacks(palette: Palette): ColorFallbacks {
  return {
    nodeFill: palette.id(defaults.nodeFill),
    nodeStroke: palette.id(defaults.nodeStroke),
    nodeOutline: palette.id(defaults.nodeOutline),
    groupFill: palette.id(defaults.groupFill),
    groupStroke: palette.id(defaults.groupStroke),
    edgeColor: palette.id(defaults.edgeColor),
    badgeFill: palette.id(defaults.badgeFill),
    badgeInk: palette.id(defaults.badgeInk),
    badgeRing: palette.id(defaults.badgeRing),
    labelBackground: palette.id(defaults.labelBackground),
  }
}

interface ClaimedColors {
  readonly states: (ColorState | null)[]
  readonly moved: boolean
  readonly rescaled: boolean
}

function claimColors(
  previous: readonly (ColorState | null)[],
  wanted: WantedColors,
  kind: ColorKind,
  columns: SlotColumns,
  changes: ElementChanges,
  slotAt: (index: number) => number,
): ClaimedColors {
  const { options, names } = wanted
  const states: (ColorState | null)[] = options.map(() => null)
  const claimed = new Set<ColorState>()
  const claim = (slot: number, state: ColorState | null | undefined): boolean => {
    if (!state || claimed.has(state)) return false
    states[slot] = state
    claimed.add(state)
    return true
  }
  options.forEach((scale, slot) => {
    const name = names[slot]
    if (scale === undefined || name === undefined) return
    claim(
      slot,
      previous.find((state) => state?.name === name && !claimed.has(state)),
    )
  })
  const open = options.flatMap((scale, slot) =>
    scale !== undefined && !states[slot] ? [slot] : [],
  )
  if (open.length > 0 && previous.some(Boolean)) {
    const left = slotCounts(columns)
    const votes = new Map<number, number>()
    for (const { index } of changes.removed) {
      if (columns.alive[index] !== 1) continue
      const from = columns.slot[index] ?? 0
      left[from] = (left[from] ?? 0) - 1
    }
    for (const { index } of changes.updated) {
      if (columns.alive[index] !== 1) continue
      const from = columns.slot[index] ?? 0
      const to = slotAt(index)
      if (to < 0 || to === from) continue
      left[from] = (left[from] ?? 0) - 1
      if (!votes.has(to)) votes.set(to, from)
    }
    for (const slot of open) {
      if ((left[slot] ?? 0) > 0 && claim(slot, previous[slot])) continue
      const from = votes.get(slot)
      if (from !== undefined) claim(slot, previous[from])
    }
  }
  let moved = previous.some((state) => state !== null && !claimed.has(state))
  let rescaled = false
  options.forEach((scale, slot) => {
    if (scale === undefined) return
    const state = states[slot]
    if (!state) {
      states[slot] = new ColorState(scale, resolveColorScale(scale), kind, slot, names[slot])
      moved = true
      return
    }
    if (state.slot !== slot) {
      state.slot = slot
      moved = true
    }
    state.name = names[slot]
    if (!sameScale(state.options, scale)) {
      state.scale = resolveColorScale(scale)
      rescaled = true
    }
    state.options = scale
  })
  return { states, moved, rescaled }
}

function slotCounts(columns: SlotColumns): number[] {
  const counts: number[] = []
  const { alive, slot } = columns
  for (let index = 0; index < alive.length; index++) {
    if (alive[index] !== 1) continue
    const at = slot[index] ?? 0
    counts[at] = (counts[at] ?? 0) + 1
  }
  return counts
}

const noShapeChanges: ElementChanges = { added: [], updated: [], removed: [] }

export interface SceneOptions {
  readonly groupFillOpacity?: number
}

function fillWithOpacity(fill: string | null, opacity: number): string | null {
  return opacity < 100
    ? `color-mix(in srgb, ${fill ?? defaults.groupFill} ${opacity}%, transparent)`
    : fill
}

export function createScene(
  textWidth: TextWidth = estimateTextWidth,
  options: SceneOptions = {},
): Scene {
  let groupFillOpacity = options.groupFillOpacity ?? 1
  let refill = false
  const nodes = new NodeColumns()
  const edges = new EdgeColumns()
  const palette = new Palette()
  const fallbacks = pinFallbacks(palette)
  const paintBadge: BadgePaint = (color, fallback) => swapColor(palette, noColor, color, fallback)
  const lanes = createEdgeLanes()
  const markLayers = new MarkLayers()
  const shapes = new ShapeStore(palette, nodes)
  const slots = new Map<Mark, number>()
  const nodeBatch = new RecordBatch<SceneNodeRecord>()
  const edgeBatch = new RecordBatch<SceneEdgeRecord>()
  let compiledNodeMark: NodeMark<unknown> | null = null
  let compiledNode: CompiledNodeMark | null = null
  let compiledEdgeMark: EdgeMark<unknown> | null = null
  let compiledEdge: CompiledEdgeMark | null = null
  let layers: Layer[] = []
  let layersDirty = false
  let paletteVersion = 0
  let dirtyNodes = new IndexSet()
  let dirtyEdges = new IndexSet()
  let spareNodes = new IndexSet()
  let spareEdges = new IndexSet()
  let scales: ScalesOptions = {}
  let full = false
  let moved = false
  let wanted: {
    readonly nodes: WantedColors
    readonly edges: WantedColors
    readonly shapes: WantedColors
  } | null = null
  const sharedColor = new ColorState(undefined, resolveColorScale(undefined), null, -1, undefined)
  const sharedSize = new NumberState(undefined, resolveNumberScale(undefined, sizeFallback), -1)
  const sharedWidth = new NumberState(undefined, resolveNumberScale(undefined, widthFallback), -1)
  let nodeColors: (ColorState | null)[] = []
  let edgeColors: (ColorState | null)[] = []
  let shapeColors: (ColorState | null)[] = []
  let sizes: (NumberState | null)[] = []
  let widths: (NumberState | null)[] = []
  let ownNodeScales = false
  let ownEdgeScales = false
  let nodeColor: ColorState = sharedColor
  let nodeSize: NumberState = sharedSize
  let nodeSlot = 0
  let edgeColor: ColorState = sharedColor
  let edgeWidth: NumberState = sharedWidth
  let edgeSlot = 0
  const nodeColorValues: unknown[] = []
  const edgeColorValues: unknown[] = []
  const endColorValues: unknown[] = []
  let nodeHeld: unknown[] = []
  let edgeHeld: unknown[] = []
  let endHeld: unknown[] = []
  let shapeHeld: unknown[] = []
  const shapeColorValues: unknown[] = []
  const shapeIn: (ColorState | undefined)[] = []
  const shapeBatch = new RecordBatch<ShapeRecord>()
  let shapeColorSeen = false
  let shapeFill = noColor
  let shapeStroke = noColor
  const sizeValues: number[] = []
  const widthValues: number[] = []
  const endWidthValues: number[] = []
  let endsSeen = false
  let past: PastScales | null = null
  let looks: LookRegistry | null = null
  const savedNodes: (SavedLook | undefined)[] = []
  const savedEdges: (SavedLook | undefined)[] = []
  let savedNodeCount = 0
  let savedEdgeCount = 0
  let restyled = new Uint32Array(0)
  let restyleStamp = 0
  function probeEnd(end: CompiledEdgeMark | CompiledEnd, datum: unknown, sink: PastSink): void {
    if (end.width && !end.widthRaw) sink.number(toNumber(end.width(datum)))
    if (end.color && !end.colorRaw) sink.color(end.color(datum))
  }

  const probeNode = (datum: unknown, sink: PastSink): void => {
    const mark = compiledNode as CompiledNodeMark
    if (mark.size && !mark.sizeRaw) sink.number(toNumber(mark.size(datum)))
    if (mark.color && !mark.colorRaw) sink.color(mark.color(datum))
  }

  const probeEdge = (datum: unknown, sink: PastSink): void => {
    const mark = compiledEdge as CompiledEdgeMark
    probeEnd(mark, datum, sink)
    if (!mark.ends) return
    probeEnd(mark.ends.source, datum, sink)
    probeEnd(mark.ends.target, datum, sink)
  }

  let shapeLook: CompiledShapeColor | null = null
  const probeShape = (datum: unknown, sink: PastSink): void => {
    if (shapeLook && !shapeLook.colorRaw) sink.color(shapeLook.color(datum))
  }

  function track(tracker: ExtentTracker, index: number, value: unknown): void {
    if (typeof value === 'number' && Number.isFinite(value)) tracker.set(index, value)
    else tracker.delete(index)
  }

  function nodeMarkOf(record: NodeRecord): CompiledNodeMark {
    if (record.mark !== compiledNodeMark || !compiledNode) {
      compiledNodeMark = record.mark
      compiledNode = compileNodeMark(record.mark)
      nodeSlot = slots.get(record.mark) ?? 0
      nodeColor = nodeColors[nodeSlot] ?? sharedColor
      nodeSize = sizes[nodeSlot] ?? sharedSize
    }
    return compiledNode
  }

  function edgeMarkOf(record: SceneEdgeRecord): CompiledEdgeMark {
    const look = record.look ?? record.mark
    if (look !== compiledEdgeMark || !compiledEdge) {
      compiledEdgeMark = look
      compiledEdge = compileEdgeMark(look)
      edgeSlot = slots.get(record.mark) ?? 0
      edgeColor = edgeColors[edgeSlot] ?? sharedColor
      edgeWidth = widths[edgeSlot] ?? sharedWidth
    }
    return compiledEdge
  }

  function leaveNodeScales(index: number): void {
    if (nodes.alive[index] !== 1) return
    const slot = nodes.slot[index] ?? 0
    if (slot === nodeSlot) return
    ;(nodeColors[slot] ?? sharedColor).nodes.delete(index)
    ;(sizes[slot] ?? sharedSize).values.delete(index)
  }

  function leaveEdgeScales(index: number): void {
    if (edges.alive[index] !== 1) return
    const slot = edges.slot[index] ?? 0
    if (slot === edgeSlot) return
    const color = edgeColors[slot] ?? sharedColor
    const width = widths[slot] ?? sharedWidth
    color.edges.delete(index)
    width.values.delete(index)
    for (let id = index * 2; id < index * 2 + 2; id++) {
      color.ends.delete(id)
      width.ends.delete(id)
    }
  }

  function readNode(record: SceneNodeRecord): void {
    const index = record.index
    const mark = nodeMarkOf(record)
    nodes.reserve(index)
    if (ownNodeScales) leaveNodeScales(index)
    nodes.keys[index] = record.key
    if (record.container) {
      sizeValues[index] = Number.NaN
      nodeColorValues[index] = undefined
      nodeSize.values.delete(index)
      nodeColor.nodes.delete(index)
      past?.drop(0, index)
      return
    }
    const size = mark.size ? toNumber(mark.size(record.datum)) : Number.NaN
    const color = mark.colorRaw ? undefined : mark.color?.(record.datum)
    sizeValues[index] = size
    nodeColorValues[index] = color
    if (mark.sizeRaw) nodeSize.values.delete(index)
    else track(nodeSize.values, index, size)
    track(nodeColor.nodes, index, color)
    past?.read(0, record, nodeColor, nodeSize, probeNode)
  }

  function readEdge(record: EdgeRecord): void {
    const index = record.index
    const mark = edgeMarkOf(record)
    edges.reserve(index)
    if (ownEdgeScales) leaveEdgeScales(index)
    edges.keys[index] = record.key
    const width = mark.width ? toNumber(mark.width(record.datum)) : Number.NaN
    const color = mark.colorRaw ? undefined : mark.color?.(record.datum)
    widthValues[index] = width
    edgeColorValues[index] = color
    if (mark.widthRaw) edgeWidth.values.delete(index)
    else track(edgeWidth.values, index, width)
    track(edgeColor.edges, index, color)
    if (mark.ends) {
      endsSeen = true
      readEnd(index * 2, mark.ends.source, record.datum)
      readEnd(index * 2 + 1, mark.ends.target, record.datum)
    } else if (endsSeen) {
      forgetEnds(index, edgeColor, edgeWidth)
    }
    past?.read(1, record, edgeColor, edgeWidth, probeEdge)
  }

  function readEnd(id: number, end: CompiledEnd, datum: unknown): void {
    const width = end.width ? toNumber(end.width(datum)) : Number.NaN
    const color = end.colorRaw ? undefined : end.color?.(datum)
    endWidthValues[id] = width
    endColorValues[id] = color
    if (end.widthRaw) edgeWidth.ends.delete(id)
    else track(edgeWidth.ends, id, width)
    track(edgeColor.ends, id, color)
  }

  function forgetEnds(index: number, color: ColorState, width: NumberState): void {
    for (let id = index * 2; id < index * 2 + 2; id++) {
      endWidthValues[id] = Number.NaN
      endColorValues[id] = undefined
      width.ends.delete(id)
      color.ends.delete(id)
    }
  }

  function sizeOf(value: number, raw: boolean): number {
    if (Number.isNaN(value)) return defaults.nodeSize
    if (raw) return Math.max(0, value)
    const size = nodeSize.scale.map(value, nodeSize.domain)
    return Number.isFinite(size) ? Math.max(0, size) : defaults.nodeSize
  }

  function widthOf(value: number, raw: boolean, fallback: number): number {
    if (Number.isNaN(value)) return fallback
    if (raw) return Math.max(0, value)
    const width = edgeWidth.scale.map(value, edgeWidth.domain)
    return Number.isFinite(width) ? Math.max(0, width) : fallback
  }

  function dropNodeColors(index: number): void {
    palette.drop(nodes.fill[index] ?? noColor)
    palette.drop(nodes.stroke[index] ?? noColor)
    palette.drop(nodes.outline[index] ?? noColor)
    palette.drop(nodes.imageColor[index] ?? noColor)
    palette.drop(nodes.labelColor[index] ?? noColor)
    palette.drop(nodes.labelBackground[index] ?? noColor)
    dropBadges(index)
  }

  function dropBadges(index: number): void {
    const badges = nodes.badges[index]
    if (!badges) return
    for (const badge of badges) {
      palette.drop(badge.fill)
      palette.drop(badge.color)
      palette.drop(badge.ring)
      palette.drop(badge.imageColor)
    }
  }

  function dropEdgeColors(index: number): void {
    palette.drop(edges.color[index] ?? noColor)
    palette.drop(edges.labelColor[index] ?? noColor)
    palette.drop(edges.labelBackground[index] ?? noColor)
    dropEnds(index)
  }

  function dropEnds(index: number): void {
    const ends = edges.ends
    if (!ends || Number.isNaN(ends.split[index] ?? Number.NaN)) return
    for (let id = index * 2; id < index * 2 + 2; id++) {
      palette.drop(ends.color[id] ?? noColor)
      palette.drop(ends.labelColor[id] ?? noColor)
      palette.drop(ends.labelBackground[id] ?? noColor)
      ends.color[id] = noColor
      ends.labelColor[id] = noColor
      ends.labelBackground[id] = noColor
    }
  }

  function freshNodeColors(index: number): void {
    nodes.fill[index] = noColor
    nodes.stroke[index] = noColor
    nodes.outline[index] = noColor
    nodes.imageColor[index] = noColor
    nodes.labelColor[index] = noColor
    nodes.labelBackground[index] = noColor
  }

  function freshEdgeColors(index: number): void {
    edges.color[index] = noColor
    edges.labelColor[index] = noColor
    edges.labelBackground[index] = noColor
  }

  function writeNode(record: SceneNodeRecord): void {
    const index = record.index
    const mark = nodeMarkOf(record)
    const datum = record.datum
    const previousSlot = nodes.slot[index] ?? 0
    const before = nodeHeld[index]
    if (nodes.alive[index] === 1) dropBadges(index)
    else freshNodeColors(index)
    nodes.alive[index] = 1
    nodes.slot[index] = nodeSlot
    nodes.size[index] = sizeOf(sizeValues[index] ?? Number.NaN, mark.sizeRaw)
    if (!record.container && nodes.containerLayouts.size > 0) nodes.containerLayouts.delete(index)
    const held = record.container
      ? writeContainer(index, mark, datum)
      : writeLook(index, mark, datum, record.units)
    nodes.opacity[index] = Math.min(1, Math.max(0, finiteOr(mark.opacity?.(datum), 1)))
    nodes.zoom.set(index, readMinZoom(mark.minZoom?.(datum)), readMaxZoom(mark.maxZoom?.(datum)))
    if (mark.time) nodes.time.read(index, mark.time(datum))
    else nodes.time.clear(index)
    if (nodes.order.used) nodes.order.set(index, mark.order?.(datum))
    const text = record.container ? (mark.container.label ?? mark) : mark
    nodes.label[index] = toText(text.label?.(datum))
    nodes.secondary[index] = toText(text.secondary?.(datum))
    nodes.labelBackground[index] = readBackground(
      nodes.labelBackground[index] ?? noColor,
      text.labelBackground?.(datum),
      palette,
      fallbacks,
    )
    writeLabelText(nodes, index, text.labelText, datum, palette)
    nodes.labelPlacement[index] =
      record.container && !text.labelPlacement
        ? placementCodes.top
        : !text.labelPlacement && nodes.shape[index] === boxShape
          ? placementCodes.center
          : codeOf<LabelPlacement>(placementCodes, text.labelPlacement?.(datum))
    nodes.labelMinScreenSize[index] = positive(text.labelMinScreenSize?.(datum))
    writeBox(index, mark, datum)
    const previous = nodeColors[previousSlot] ?? sharedColor
    if (held !== before || previous !== nodeColor) {
      nodeHeld[index] = held
      nodeColor.hold(held)
      previous.release(before)
    }
    if (savedNodeCount > 0) forgetNode(index)
    if (looks !== null && looks.nodeCount > 0) paintNode(index, record)
    dirtyNodes.add(index)
  }

  function holdBadges(badges: readonly NodeBadge[] | null): void {
    if (!badges) return
    for (const badge of badges) {
      palette.reuse(badge.fill)
      palette.reuse(badge.color)
      palette.reuse(badge.ring)
      palette.reuse(badge.imageColor)
    }
  }

  function releaseBadges(badges: readonly NodeBadge[] | null): void {
    if (!badges) return
    for (const badge of badges) {
      palette.drop(badge.fill)
      palette.drop(badge.color)
      palette.drop(badge.ring)
      palette.drop(badge.imageColor)
    }
  }

  function saveLabel(
    saved: SavedLook,
    columns: NodeColumns | EdgeColumns,
    index: number,
    secondary: (string | null)[] | null,
  ): void {
    saved.mask |= savedLabel
    saved.label = columns.label[index] ?? null
    saved.secondary = secondary?.[index] ?? null
    saved.labelColor = palette.reuse(columns.labelColor[index] ?? noColor)
    saved.labelSize = columns.labelSize[index] ?? 0
    saved.labelWeight = columns.labelWeight[index] ?? 0
    saved.labelBackground = palette.reuse(columns.labelBackground[index] ?? noColor)
  }

  function paintLabel(
    look: LookParts,
    columns: NodeColumns | EdgeColumns,
    index: number,
    secondary: (string | null)[] | null,
  ): void {
    if (look.text !== undefined) columns.label[index] = look.text
    if (secondary && look.secondary !== undefined) secondary[index] = look.secondary
    if (look.labelColor !== undefined) {
      columns.labelColor[index] = swapColor(
        palette,
        columns.labelColor[index] ?? noColor,
        look.labelColor,
        noColor,
      )
    }
    if (look.labelSize !== undefined) columns.labelSize[index] = look.labelSize
    if (look.labelWeight !== undefined) columns.labelWeight[index] = look.labelWeight
    const plate = look.background
    if (plate !== undefined) {
      columns.labelBackground[index] = swapColor(
        palette,
        columns.labelBackground[index] ?? noColor,
        typeof plate === 'string' ? plate : null,
        plate === true ? fallbacks.labelBackground : noColor,
      )
    }
  }

  function restoreLabel(
    saved: SavedLook,
    columns: NodeColumns | EdgeColumns,
    index: number,
    secondary: (string | null)[] | null,
  ): void {
    columns.label[index] = saved.label
    if (secondary) secondary[index] = saved.secondary
    palette.drop(columns.labelColor[index] ?? noColor)
    columns.labelColor[index] = saved.labelColor
    columns.labelSize[index] = saved.labelSize
    columns.labelWeight[index] = saved.labelWeight
    palette.drop(columns.labelBackground[index] ?? noColor)
    columns.labelBackground[index] = saved.labelBackground
  }

  function paintNode(index: number, record: SceneNodeRecord): void {
    const look = (looks as LookRegistry).node(record.key, record.datum)
    if (!look) return
    const saved = new SavedLook()
    const plain = nodes.shape[index] !== containerShape
    if (look.fill !== undefined) {
      saved.mask |= savedFill
      saved.fill = palette.reuse(nodes.fill[index] ?? noColor)
      nodes.fill[index] = swapColor(palette, nodes.fill[index] ?? noColor, look.fill, noColor)
    }
    if (look.stroke !== undefined) {
      saved.mask |= savedStroke
      saved.stroke = palette.reuse(nodes.stroke[index] ?? noColor)
      nodes.stroke[index] = swapColor(palette, nodes.stroke[index] ?? noColor, look.stroke, noColor)
    }
    if (look.strokeWidth !== undefined) {
      saved.mask |= savedStrokeWidth
      saved.strokeWidth = nodes.strokeWidth[index] ?? 0
      nodes.strokeWidth[index] = look.strokeWidth
    }
    if (plain && (look.outline !== undefined || look.outlineWidth !== undefined)) {
      saved.mask |= savedOutline
      saved.outline = palette.reuse(nodes.outline[index] ?? noColor)
      saved.outlineWidth = nodes.outlineWidth[index] ?? 0
      if (look.outline === null) nodes.outlineWidth[index] = 0
      else {
        if (look.outline !== undefined) {
          nodes.outline[index] = swapColor(
            palette,
            nodes.outline[index] ?? noColor,
            look.outline,
            noColor,
          )
        }
        nodes.outlineWidth[index] =
          look.outlineWidth ??
          (saved.outlineWidth > 0 ? saved.outlineWidth : defaults.nodeOutlineWidth)
      }
    }
    if (look.opacity !== undefined) {
      saved.mask |= savedOpacity
      saved.opacity = nodes.opacity[index] ?? 1
      nodes.opacity[index] = look.opacity
    }
    if (plain && look.size !== undefined) {
      saved.mask |= savedSize
      saved.size = nodes.size[index] ?? 0
      nodes.size[index] = look.size
    }
    if (plain && look.shape !== undefined && nodes.shape[index] !== boxShape) {
      saved.mask |= savedShape
      saved.shape = nodes.shape[index] ?? 0
      nodes.shape[index] = look.shape
    }
    if (plain && look.image !== undefined) {
      saved.mask |= savedImage
      saved.image = nodes.image[index] ?? null
      saved.imageScale = nodes.imageScale[index] ?? 1
      saved.imageColor = palette.reuse(nodes.imageColor[index] ?? noColor)
      const image = look.image
      nodes.image[index] = image?.src ?? null
      nodes.imageScale[index] = image?.scale ?? 1
      nodes.imageColor[index] = swapColor(
        palette,
        nodes.imageColor[index] ?? noColor,
        image?.color ?? null,
        noColor,
      )
    }
    if (labelTouched(look)) {
      saveLabel(saved, nodes, index, nodes.secondary)
      paintLabel(look, nodes, index, nodes.secondary)
    }
    const corners = look.badges
    if (corners) {
      saved.mask |= savedBadges
      const base = nodes.badges[index] ?? null
      saved.badges = base
      holdBadges(base)
      const next: NodeBadge[] = []
      for (const badge of base ?? []) {
        if (corners[badge.corner] === undefined) next.push(badge)
      }
      dropBadges(index)
      holdBadges(next)
      for (let corner = 0; corner < corners.length; corner++) {
        const value = corners[corner]
        if (value === undefined || value === null) continue
        const badge = readBadge(corner, value, paintBadge, fallbacks)
        if (badge) next.push(badge)
      }
      nodes.badges[index] = next.length === 0 ? null : next
    }
    if (nodes.fitLabel[index] === 1) nodes.width[index] = fitWidth(index)
    if (saved.mask === 0) return
    savedNodes[index] = saved
    savedNodeCount++
  }

  function restoreNode(index: number): void {
    const saved = savedNodes[index]
    if (!saved) return
    savedNodes[index] = undefined
    savedNodeCount--
    const mask = saved.mask
    if (mask & savedFill) {
      palette.drop(nodes.fill[index] ?? noColor)
      nodes.fill[index] = saved.fill
    }
    if (mask & savedStroke) {
      palette.drop(nodes.stroke[index] ?? noColor)
      nodes.stroke[index] = saved.stroke
    }
    if (mask & savedStrokeWidth) nodes.strokeWidth[index] = saved.strokeWidth
    if (mask & savedOutline) {
      palette.drop(nodes.outline[index] ?? noColor)
      nodes.outline[index] = saved.outline
      nodes.outlineWidth[index] = saved.outlineWidth
    }
    if (mask & savedOpacity) nodes.opacity[index] = saved.opacity
    if (mask & savedSize) nodes.size[index] = saved.size
    if (mask & savedShape) nodes.shape[index] = saved.shape
    if (mask & savedImage) {
      nodes.image[index] = saved.image
      nodes.imageScale[index] = saved.imageScale
      palette.drop(nodes.imageColor[index] ?? noColor)
      nodes.imageColor[index] = saved.imageColor
    }
    if (mask & savedLabel) restoreLabel(saved, nodes, index, nodes.secondary)
    if (mask & savedBadges) {
      dropBadges(index)
      nodes.badges[index] = saved.badges
    }
    if (nodes.fitLabel[index] === 1) nodes.width[index] = fitWidth(index)
  }

  function forgetNode(index: number): void {
    const saved = savedNodes[index]
    if (!saved) return
    savedNodes[index] = undefined
    savedNodeCount--
    const mask = saved.mask
    if (mask & savedFill) palette.drop(saved.fill)
    if (mask & savedStroke) palette.drop(saved.stroke)
    if (mask & savedOutline) palette.drop(saved.outline)
    if (mask & savedImage) palette.drop(saved.imageColor)
    if (mask & savedLabel) {
      palette.drop(saved.labelColor)
      palette.drop(saved.labelBackground)
    }
    if (mask & savedBadges) releaseBadges(saved.badges)
  }

  function edgeLookOf(record: SceneEdgeRecord): LookParts | null {
    const registry = looks as LookRegistry
    if (!record.look) return registry.edge(record.key, record.datum)
    const aggregate = record.datum as { readonly keys?: readonly Key[]; readonly data?: unknown[] }
    return registry.members(aggregate.keys ?? [], aggregate.data ?? [])
  }

  function paintEdge(index: number, record: SceneEdgeRecord): void {
    const look = edgeLookOf(record)
    if (!look) return
    const saved = new SavedLook()
    const ends = edges.ends
    const styled = ends !== null && ends.styled[index] === 1
    if (
      ends !== null &&
      styled &&
      (look.stroke !== undefined || look.width !== undefined || look.dash !== undefined)
    ) {
      saved.mask |= savedEnds
      const at = index * 2
      saved.sourceColor = palette.reuse(ends.color[at] ?? noColor)
      saved.targetColor = palette.reuse(ends.color[at + 1] ?? noColor)
      saved.sourceWidth = ends.width[at] ?? 0
      saved.targetWidth = ends.width[at + 1] ?? 0
      saved.sourceDash = ends.dash[at] ?? 0
      saved.targetDash = ends.dash[at + 1] ?? 0
    }
    if (look.stroke !== undefined) {
      saved.mask |= savedStroke
      saved.stroke = palette.reuse(edges.color[index] ?? noColor)
      edges.color[index] = swapColor(palette, edges.color[index] ?? noColor, look.stroke, noColor)
      if (ends !== null && styled) {
        for (let id = index * 2; id < index * 2 + 2; id++) {
          ends.color[id] = swapColor(palette, ends.color[id] ?? noColor, look.stroke, noColor)
        }
      }
    }
    if (look.width !== undefined) {
      saved.mask |= savedWidth
      saved.width = edges.width[index] ?? 0
      edges.width[index] = look.width
      if (ends !== null && styled) {
        ends.width[index * 2] = look.width
        ends.width[index * 2 + 1] = look.width
      }
    }
    if (look.dash !== undefined) {
      saved.mask |= savedDash
      saved.dash = edges.dash[index] ?? 0
      edges.dash[index] = look.dash
      if (ends !== null && styled) {
        ends.dash[index * 2] = look.dash
        ends.dash[index * 2 + 1] = look.dash
      }
    }
    if (look.arrow !== undefined) {
      saved.mask |= savedArrow
      saved.arrow = edges.arrow[index] ?? 0
      edges.arrow[index] = look.arrow
    }
    if (look.opacity !== undefined) {
      saved.mask |= savedOpacity
      saved.opacity = edges.opacity[index] ?? 1
      edges.opacity[index] = look.opacity
    }
    if (look.flow !== undefined) {
      saved.mask |= savedFlow
      saved.flow = edges.flow[index] ?? 0
      edges.setFlow(index, look.flow)
    }
    if (labelTouched(look)) {
      saveLabel(saved, edges, index, null)
      paintLabel(look, edges, index, null)
    }
    if (saved.mask === 0) return
    savedEdges[index] = saved
    savedEdgeCount++
  }

  function restoreEdge(index: number): void {
    const saved = savedEdges[index]
    if (!saved) return
    savedEdges[index] = undefined
    savedEdgeCount--
    const mask = saved.mask
    if (mask & savedStroke) {
      palette.drop(edges.color[index] ?? noColor)
      edges.color[index] = saved.stroke
    }
    if (mask & savedWidth) edges.width[index] = saved.width
    if (mask & savedDash) edges.dash[index] = saved.dash
    if (mask & savedArrow) edges.arrow[index] = saved.arrow
    if (mask & savedOpacity) edges.opacity[index] = saved.opacity
    if (mask & savedFlow) edges.setFlow(index, saved.flow)
    if (mask & savedLabel) restoreLabel(saved, edges, index, null)
    const ends = edges.ends
    if ((mask & savedEnds) !== 0 && ends) {
      const at = index * 2
      palette.drop(ends.color[at] ?? noColor)
      palette.drop(ends.color[at + 1] ?? noColor)
      ends.color[at] = saved.sourceColor
      ends.color[at + 1] = saved.targetColor
      ends.width[at] = saved.sourceWidth
      ends.width[at + 1] = saved.targetWidth
      ends.dash[at] = saved.sourceDash
      ends.dash[at + 1] = saved.targetDash
    }
  }

  function forgetEdge(index: number): void {
    const saved = savedEdges[index]
    if (!saved) return
    savedEdges[index] = undefined
    savedEdgeCount--
    const mask = saved.mask
    if (mask & savedStroke) palette.drop(saved.stroke)
    if (mask & savedLabel) {
      palette.drop(saved.labelColor)
      palette.drop(saved.labelBackground)
    }
    if (mask & savedEnds) {
      palette.drop(saved.sourceColor)
      palette.drop(saved.targetColor)
    }
  }

  function fitWidth(index: number): number {
    const size = nodes.size[index] ?? 0
    const label = nodes.label[index]
    const room = size * boxPadding * 2
    if (!label || nodes.labelPlacement[index] !== placementCodes.center) return size
    const text = labelWidth(
      textWidth,
      label,
      nodes.secondary[index] ?? null,
      nodes.labelWeight[index] || primaryWeight,
      nodes.labelFont[index] ?? null,
      nodes.labelMaxWidth[index] ?? 0,
      nodes.labelSize[index] || nodeLabelSize,
    )
    return Math.max(size, text + room)
  }

  function writeBox(index: number, mark: CompiledNodeMark, datum: unknown): void {
    if (nodes.shape[index] !== boxShape) {
      nodes.fitLabel[index] = 0
      nodes.width[index] = 0
      nodes.corner[index] = 0
      return
    }
    const size = nodes.size[index] ?? 0
    const wanted = mark.width?.(datum)
    const fixed = typeof wanted === 'number' && Number.isFinite(wanted) ? Math.max(0, wanted) : null
    const center = nodes.labelPlacement[index] === placementCodes.center
    if (fixed !== null && center && !mark.labelText.maxWidth) {
      nodes.labelMaxWidth[index] = Math.max(fixed - size * boxPadding * 2, 1e-3)
    }
    nodes.fitLabel[index] = fixed === null ? 1 : 0
    nodes.width[index] = fixed ?? fitWidth(index)
    nodes.corner[index] = Math.max(0, finiteOr(mark.cornerRadius?.(datum), size * boxCornerShare))
  }

  function remeasure(): boolean {
    let changed = false
    for (let index = 0; index < nodes.capacity; index++) {
      if (nodes.alive[index] !== 1 || nodes.fitLabel[index] !== 1) continue
      const width = fitWidth(index)
      if (width === nodes.width[index]) continue
      nodes.width[index] = width
      dirtyNodes.add(index)
      changed = true
    }
    return changed
  }

  function writeLook(
    index: number,
    mark: CompiledNodeMark,
    datum: unknown,
    units: NodeMark<unknown> | undefined,
  ): unknown {
    let held: unknown
    let fill = toColor(mark.fill?.(datum))
    if (fill === null && mark.colorRaw) fill = toColor(mark.color?.(datum))
    else if (fill === null) {
      const value = nodeColorValues[index]
      fill = nodeColor.scale.map(value, nodeColor.extent)
      if (fill !== null) held = value
    }
    nodes.container[index] = 0
    nodes.spread[index] = 0
    nodes.shape[index] = codeOf<NodeShape>(shapeCodes, mark.shape?.(datum))
    nodes.fill[index] = swapColor(palette, nodes.fill[index] ?? noColor, fill, fallbacks.nodeFill)
    nodes.stroke[index] = swapColor(
      palette,
      nodes.stroke[index] ?? noColor,
      toColor(mark.stroke?.(datum)),
      fallbacks.nodeStroke,
    )
    nodes.strokeWidth[index] = Math.max(
      0,
      finiteOr(mark.strokeWidth?.(datum), defaults.nodeStrokeWidth),
    )
    const outline = mark.outline ? toColor(mark.outline(datum)) : null
    nodes.outline[index] = swapColor(
      palette,
      nodes.outline[index] ?? noColor,
      outline,
      fallbacks.nodeOutline,
    )
    nodes.outlineWidth[index] =
      mark.outline && !outline
        ? 0
        : Math.max(0, finiteOr(mark.outlineWidth?.(datum), outline ? defaults.nodeOutlineWidth : 0))
    const follows = units ? compileNodeMark(units) : null
    nodes.screenUnits[index] = (follows ?? mark).screenUnits ? 1 : 0
    nodes.sizeRule[index] = mark.sizeScale
      ? sizeRuleOf(nodeSlot, mark.sizeScale)
      : units && follows?.sizeScale
        ? sizeRuleOf(slots.get(units) ?? sizeSlots, follows.sizeScale)
        : 0
    const image = readImage(mark.image?.(datum))
    nodes.image[index] = image?.src ?? null
    nodes.imageScale[index] = image?.scale ?? 1
    nodes.imageColor[index] = swapColor(
      palette,
      nodes.imageColor[index] ?? noColor,
      image?.color ?? null,
      noColor,
    )
    nodes.badges[index] = readBadges(mark.badges, datum, paintBadge, fallbacks)
    return held
  }

  function writeContainer(index: number, mark: CompiledNodeMark, datum: unknown): undefined {
    const look = mark.container
    nodes.container[index] = codeOf<ContainerShape>(containerCodes, look.shape?.(datum)) || 1
    nodes.padding[index] = Math.max(0, finiteOr(look.padding?.(datum), defaults.groupPadding))
    nodes.spread[index] = look.spread?.(datum) === false ? 0 : 1
    nodes.gap[index] = Math.max(0, finiteOr(look.gap?.(datum), spreadGap))
    nodes.shape[index] = containerShape
    const fillOpacity = finiteOr(look.fillOpacity?.(datum), groupFillOpacity)
    nodes.fill[index] = swapColor(
      palette,
      nodes.fill[index] ?? noColor,
      fillWithOpacity(
        toColor(look.fill?.(datum)),
        Math.round(Math.min(1, Math.max(0, fillOpacity)) * 100),
      ),
      fallbacks.groupFill,
    )
    nodes.stroke[index] = swapColor(
      palette,
      nodes.stroke[index] ?? noColor,
      toColor(look.stroke?.(datum)),
      fallbacks.groupStroke,
    )
    nodes.strokeWidth[index] = Math.max(
      0,
      finiteOr(look.strokeWidth?.(datum), defaults.groupStrokeWidth),
    )
    nodes.outline[index] = swapColor(
      palette,
      nodes.outline[index] ?? noColor,
      null,
      fallbacks.nodeOutline,
    )
    nodes.outlineWidth[index] = 0
    nodes.screenUnits[index] = 0
    nodes.sizeRule[index] = 0
    nodes.image[index] = null
    nodes.imageScale[index] = 1
    nodes.imageColor[index] = swapColor(palette, nodes.imageColor[index] ?? noColor, null, noColor)
    nodes.badges[index] = readBadges(look.badges, datum, paintBadge, fallbacks)
    const layout = readLayout(look.layout?.(datum))
    if (layout) nodes.containerLayouts.set(index, layout)
    else if (nodes.containerLayouts.size > 0) nodes.containerLayouts.delete(index)
    return undefined
  }

  function writeEdge(record: SceneEdgeRecord): void {
    const index = record.index
    const mark = edgeMarkOf(record)
    const datum = record.datum
    const alive = edges.alive[index] === 1
    const previousSlot = edges.slot[index] ?? 0
    const before = edgeHeld[index]
    const nearBefore = endsSeen ? endHeld[index * 2] : undefined
    const farBefore = endsSeen ? endHeld[index * 2 + 1] : undefined
    if (alive) dropEnds(index)
    else freshEdgeColors(index)
    let held: unknown
    let color = toColor(mark.stroke?.(datum))
    if (color === null && mark.colorRaw) color = toColor(mark.color?.(datum))
    else if (color === null) {
      const value = edgeColorValues[index]
      color = edgeColor.scale.map(value, edgeColor.extent)
      if (color !== null) held = value
    }
    if (
      !alive ||
      edges.source[index] !== record.sourceIndex ||
      edges.target[index] !== record.targetIndex
    )
      edges.time.touch(index)
    edges.alive[index] = 1
    edges.slot[index] = edgeSlot
    edges.source[index] = record.sourceIndex
    edges.target[index] = record.targetIndex
    edges.color[index] = swapColor(
      palette,
      edges.color[index] ?? noColor,
      color,
      fallbacks.edgeColor,
    )
    edges.width[index] = widthOf(
      widthValues[index] ?? Number.NaN,
      mark.widthRaw,
      defaults.edgeWidth,
    )
    edges.dash[index] = codeOf<EdgeDash>(dashCodes, mark.dash?.(datum))
    edges.arrow[index] = codeOf<EdgeArrow>(arrowCodes, mark.arrow?.(datum))
    edges.opacity[index] = Math.min(1, Math.max(0, finiteOr(mark.opacity?.(datum), 1)))
    edges.zoom.set(index, readMinZoom(mark.minZoom?.(datum)), readMaxZoom(mark.maxZoom?.(datum)))
    if (mark.time) edges.time.read(index, mark.time(datum))
    else edges.time.clear(index)
    edges.setFlow(index, mark.flow ? flowSpeed(mark.flow(datum)) : 0)
    const loop = record.sourceIndex === record.targetIndex
    const followed = loop || !mark.follow ? null : carriersOf(mark.follow(datum))
    const fixed = writeWaypoints(index, mark, datum, loop) || followed !== null
    if (followed !== null && edges.waypoints === null) edges.useWaypoints()
    const geodesic = !fixed && mark.geodesic?.(datum) === true
    edges.geodesic[index] = geodesic ? 1 : 0
    const free = !loop && !geodesic && !fixed && record.straight !== true
    edges.bundle[index] = free && mark.bundle?.(datum) !== false ? 1 : 0
    edges.route[index] = free && mark.route?.(datum) !== false ? 1 : 0
    edges.bridge[index] = free && mark.bridge?.(datum) !== false ? 1 : 0
    if (fixed) {
      lanes.unlink(index)
      edges.bend[index] = 0
    } else {
      lanes.link(index, record.sourceIndex, record.targetIndex)
    }
    edges.label[index] = toText(mark.label?.(datum))
    edges.labelBackground[index] = readBackground(
      edges.labelBackground[index] ?? noColor,
      mark.labelBackground?.(datum),
      palette,
      fallbacks,
    )
    writeLabelText(edges, index, mark.labelText, datum, palette)
    if (mark.ends) writeEnds(index, mark, datum, edges.color[index] ?? fallbacks.edgeColor)
    else if (endsSeen || edges.ends) {
      edges.ends?.clear(index)
      endHeld[index * 2] = undefined
      endHeld[index * 2 + 1] = undefined
    }
    if (record.halves) {
      const ends = edges.useEnds()
      if (!mark.ends) ends.split[index] = 0.5
      ends.setHalves(index, true)
    } else edges.ends?.setHalves(index, false)
    const previous = edgeColors[previousSlot] ?? sharedColor
    if (held !== before || previous !== edgeColor) {
      edgeHeld[index] = held
      edgeColor.hold(held)
      previous.release(before)
    }
    previous.release(nearBefore)
    previous.release(farBefore)
    if (savedEdgeCount > 0) forgetEdge(index)
    if (looks !== null && looks.edgeCount > 0) paintEdge(index, record)
    dirtyEdges.add(index)
  }

  function writeWaypoints(
    index: number,
    mark: CompiledEdgeMark,
    datum: unknown,
    loop: boolean,
  ): boolean {
    const value = loop ? null : mark.waypoints?.(datum)
    const store = value === null || value === undefined ? edges.waypoints : edges.useWaypoints()
    if (!store) return false
    store.set(index, value)
    return (store.count[index] ?? 0) > 0
  }

  function writeEnds(index: number, mark: CompiledEdgeMark, datum: unknown, color: number): void {
    const compiled = mark.ends
    if (!compiled) return
    const ends = edges.useEnds()
    ends.split[index] = Math.min(1, Math.max(0, finiteOr(compiled.split?.(datum), 0.5)))
    const near = writeEnd(ends, index * 2, compiled.source, datum, color, index)
    const far = writeEnd(ends, index * 2 + 1, compiled.target, datum, color, index)
    ends.setStyled(index, compiled.styled)
    if (compiled.styled) edges.width[index] = Math.max(near, far)
  }

  function writeEnd(
    ends: EdgeEnds,
    id: number,
    end: CompiledEnd,
    datum: unknown,
    color: number,
    index: number,
  ): number {
    const value = endWidthValues[id] ?? Number.NaN
    let held: unknown = null
    let endColor = toColor(end.stroke?.(datum))
    if (endColor === null && end.colorRaw) endColor = toColor(end.color?.(datum))
    else if (endColor === null) {
      const read = endColorValues[id]
      endColor = edgeColor.scale.map(read, edgeColor.extent)
      held = endColor === null ? undefined : read
    }
    ends.color[id] = endColor === null ? palette.reuse(color) : palette.use(endColor)
    endHeld[id] = held
    edgeColor.hold(held)
    const fallback = edges.width[index] ?? defaults.edgeWidth
    const width = widthOf(value, end.widthRaw, fallback)
    ends.width[id] = width
    ends.dash[id] = end.dash
      ? codeOf<EdgeDash>(dashCodes, end.dash(datum))
      : (edges.dash[index] ?? 0)
    ends.setLabel(id, toText(end.label?.(datum)) || null)
    ends.labelBackground[id] = readBackground(
      noColor,
      end.labelBackground?.(datum),
      palette,
      fallbacks,
    )
    writeLabelText(ends, id, end.labelText, datum, palette)
    return width
  }

  function removeNode(index: number): void {
    const slot = nodes.slot[index] ?? 0
    if (savedNodeCount > 0) forgetNode(index)
    if (nodes.alive[index] === 1) dropNodeColors(index)
    const color = nodeColors[slot] ?? sharedColor
    const held = nodeHeld[index]
    if (held !== undefined) {
      color.release(held)
      nodeHeld[index] = undefined
    }
    past?.drop(0, index)
    nodes.order.remove(index)
    nodes.clear(index)
    sizeValues[index] = Number.NaN
    nodeColorValues[index] = undefined
    ;(sizes[slot] ?? sharedSize).values.delete(index)
    color.nodes.delete(index)
    dirtyNodes.add(index)
  }

  function removeEdge(index: number): void {
    const slot = edges.slot[index] ?? 0
    if (savedEdgeCount > 0) forgetEdge(index)
    if (edges.alive[index] === 1) {
      edges.time.touch(index)
      dropEdgeColors(index)
    }
    const color = edgeColors[slot] ?? sharedColor
    const width = widths[slot] ?? sharedWidth
    const held = edgeHeld[index]
    if (held !== undefined) {
      color.release(held)
      edgeHeld[index] = undefined
    }
    if (endsSeen) {
      color.release(endHeld[index * 2])
      color.release(endHeld[index * 2 + 1])
      endHeld[index * 2] = undefined
      endHeld[index * 2 + 1] = undefined
    }
    past?.drop(1, index)
    lanes.unlink(index)
    edges.clear(index)
    widthValues[index] = Number.NaN
    edgeColorValues[index] = undefined
    width.values.delete(index)
    color.edges.delete(index)
    if (endsSeen) forgetEnds(index, color, width)
    dirtyEdges.add(index)
  }

  function readShape(record: ShapeRecord): void {
    const index = record.index
    const look = compileShapeColor(record.mark)
    const state = look
      ? (shapeColors[shapes.slots.get(record.mark) ?? 0] ?? sharedColor)
      : undefined
    const before = shapeIn[index]
    if (before && before !== state) {
      before.shapes.delete(index)
      before.release(shapeHeld[index])
      shapeHeld[index] = undefined
    }
    shapeIn[index] = state
    const value = look && !look.colorRaw ? look.color(record.datum) : undefined
    shapeColorValues[index] = value
    if (state) track(state.shapes, index, value)
    shapeLook = look
    past?.read(2, record, state ?? null, null, probeShape)
  }

  function writeShape(record: ShapeRecord): boolean {
    const index = record.index
    const look = compileShapeColor(record.mark)
    const state = shapeIn[index]
    if (!look || !state || shapes.alive[index] !== 1) return false
    const datum = record.datum
    const value = shapeColorValues[index]
    const color = look.colorRaw ? toColor(look.color(datum)) : state.scale.map(value, state.extent)
    const geometry = shapes.geometry[index]
    const filled = geometry !== null && geometry !== undefined && geometry.kind !== shapeKinds.line
    if (shapeFill === noColor) {
      shapeFill = palette.id(defaults.shapeFill)
      shapeStroke = palette.id(defaults.shapeStroke)
    }
    const fill = filled ? look.fill?.(datum) : null
    const stroke = look.stroke?.(datum)
    const fillColor = fill === null ? null : (toColor(fill) ?? tint(color))
    const strokeColor = stroke === null ? null : (toColor(stroke) ?? color)
    const fillBefore = (shapes.fill[index] ?? noColor) === noColor
    const strokeBefore = (shapes.stroke[index] ?? noColor) === noColor
    shapes.fill[index] = swapColor(
      palette,
      shapes.fill[index] ?? noColor,
      fillColor,
      fill === null ? noColor : shapeFill,
    )
    shapes.stroke[index] = swapColor(
      palette,
      shapes.stroke[index] ?? noColor,
      strokeColor,
      stroke === null ? noColor : shapeStroke,
    )
    if (
      fillBefore !== (shapes.fill[index] === noColor) ||
      strokeBefore !== (shapes.stroke[index] === noColor)
    ) {
      shapes.pickVersion++
    }
    const derived =
      (fill !== null && toColor(fill) === null) || (stroke !== null && toColor(stroke) === null)
    const held = !look.colorRaw && color !== null && derived ? value : undefined
    const before = shapeHeld[index]
    if (held !== before) {
      shapeHeld[index] = held
      state.hold(held)
      state.release(before)
    }
    return true
  }

  function removeShape(index: number): void {
    past?.drop(2, index)
    const state = shapeIn[index]
    if (!state) return
    state.shapes.delete(index)
    state.release(shapeHeld[index])
    shapeHeld[index] = undefined
    shapeIn[index] = undefined
    shapeColorValues[index] = undefined
  }

  function countHeld(state: ColorState, members: Map<unknown, number>): void {
    const add = (value: unknown) => {
      if (value !== null && value !== undefined) members.set(value, (members.get(value) ?? 0) + 1)
    }
    for (let index = 0; index < nodes.capacity; index++) {
      if (nodes.alive[index] !== 1 || (nodeColors[nodes.slot[index] ?? 0] ?? sharedColor) !== state)
        continue
      add(nodeHeld[index])
    }
    for (let index = 0; index < edges.capacity; index++) {
      if (edges.alive[index] !== 1 || (edgeColors[edges.slot[index] ?? 0] ?? sharedColor) !== state)
        continue
      add(edgeHeld[index])
      if (!endsSeen) continue
      add(endHeld[index * 2])
      add(endHeld[index * 2 + 1])
    }
    for (let index = 0; index < shapeIn.length; index++) {
      if (shapeIn[index] === state) add(shapeHeld[index])
    }
  }

  function colorStates(): ColorState[] {
    const states = [sharedColor]
    for (const state of nodeColors) if (state) states.push(state)
    for (const state of edgeColors) if (state) states.push(state)
    for (const state of shapeColors) if (state) states.push(state)
    return states
  }

  function numberStates(shared: NumberState, own: readonly (NumberState | null)[]): NumberState[] {
    const states = [shared]
    for (const state of own) if (state) states.push(state)
    return states
  }

  function colorView(state: ColorState): SceneColorScale {
    return {
      kind: state.kind,
      slot: state.slot,
      scale: state.scale,
      extent: state.dataExtent(endsSeen),
      past: state.pastHeld,
    }
  }

  function numberView(state: NumberState, ends: boolean): SceneNumberScale {
    return { slot: state.slot, scale: state.scale, extent: state.dataExtent(ends) }
  }

  function syncNumbers(
    own: readonly (NumberState | null)[],
    given: readonly (ColorScale | NumberScale | undefined)[],
    fallback: Fallback,
  ): { states: (NumberState | null)[]; moved: boolean } {
    let moved = own.slice(given.length).some(Boolean)
    const states = given.map((options, slot) => {
      const before = own[slot] ?? null
      if (options === undefined) {
        if (before) moved = true
        return null
      }
      const scale = options as NumberScale
      if (!before) {
        moved = true
        return new NumberState(scale, resolveNumberScale(scale, fallback), slot)
      }
      if (!sameScale(before.options, scale)) {
        before.scale = resolveNumberScale(scale, fallback)
        full = true
      }
      before.options = scale
      return before
    })
    return { states, moved }
  }

  function claimAll(model: SceneModel, changes: GraphChanges): void {
    const next = wanted
    wanted = null
    if (!next) return
    const nodeSlotAt = (index: number) => {
      const record = model.nodeAt(index)
      return record ? (slots.get(record.mark) ?? -1) : -1
    }
    const edgeSlotAt = (index: number) => {
      const record = model.edgeAt(index)
      return record ? (slots.get(record.mark) ?? -1) : -1
    }
    const claimedNodes = claimColors(
      nodeColors,
      next.nodes,
      'nodes',
      nodes,
      changes.nodes,
      nodeSlotAt,
    )
    const claimedEdges = claimColors(
      edgeColors,
      next.edges,
      'edges',
      edges,
      changes.edges,
      edgeSlotAt,
    )
    nodeColors = claimedNodes.states
    edgeColors = claimedEdges.states
    if (claimedNodes.moved || claimedEdges.moved) moved = true
    if (claimedNodes.rescaled || claimedEdges.rescaled) full = true
    if (next.shapes.options.length > 0 || shapeColors.length > 0) {
      const claimedShapes = claimColors(
        shapeColors,
        next.shapes,
        'shapes',
        shapes,
        changes.shapes ?? noShapeChanges,
        (index) => {
          const record = model.shapeAt?.(index)
          return record ? (shapes.slots.get(record.mark) ?? -1) : -1
        },
      )
      shapeColors = claimedShapes.states
      if (claimedShapes.moved) moved = true
      if (claimedShapes.rescaled) full = true
    }
    ownNodeScales = nodeColors.some(Boolean) || sizes.some(Boolean)
    ownEdgeScales = edgeColors.some(Boolean) || widths.some(Boolean)
  }

  function include<R extends { readonly index: number }>(
    batch: RecordBatch<R>,
    tracker: ExtentTracker,
    lookup: (index: number) => R | undefined,
    shift = 0,
  ): void {
    tracker.forEachId((id) => {
      const index = id >> shift
      if (batch.has(index)) return
      const record = lookup(index)
      if (record) batch.add(record)
    })
  }

  return {
    nodes,
    edges,
    palette,
    markLayers,
    shapes,
    textWidth,
    remeasure,

    setGroupFillOpacity(opacity) {
      const next = opacity ?? 1
      if (next === groupFillOpacity) return false
      groupFillOpacity = next
      refill = true
      return true
    },

    get layers() {
      return layers
    },

    setLooks(next) {
      looks = next
    },

    restyle(model, nodeIndices, edgeIndices) {
      for (const index of nodeIndices) {
        if (nodes.alive[index] !== 1) continue
        const record = model.nodeAt(index)
        if (!record || record.key !== nodes.keys[index]) continue
        restoreNode(index)
        if (looks !== null && looks.nodeCount > 0) paintNode(index, record)
        dirtyNodes.add(index)
      }
      if (restyled.length < edges.alive.length) {
        const grown = new Uint32Array(edges.alive.length)
        grown.set(restyled)
        restyled = grown
      }
      const stamp = ++restyleStamp
      for (const index of edgeIndices) {
        if (edges.alive[index] !== 1 || restyled[index] === stamp) continue
        restyled[index] = stamp
        const record = model.edgeAt(index)
        if (!record) continue
        restoreEdge(index)
        if (looks !== null && looks.edgeCount > 0) paintEdge(index, record)
        dirtyEdges.add(index)
      }
    },

    scales() {
      return {
        color: colorView(sharedColor),
        size: numberView(sharedSize, false),
        width: numberView(sharedWidth, true),
        nodeColors: nodeColors.map((state) => state && colorView(state)),
        edgeColors: edgeColors.map((state) => state && colorView(state)),
        shapeColors: shapeColors.map((state) => state && colorView(state)),
        sizes: sizes.map((state) => state && numberView(state, false)),
        widths: widths.map((state) => state && numberView(state, true)),
        nodeColor: nodeHeld,
        edgeColor: edgeHeld,
        endColor: endHeld,
        shapeColor: shapeHeld,
      }
    },

    setDefinition(definition) {
      const next = definition.scales
      if (!sameScale(next.color, scales.color)) {
        sharedColor.scale = resolveColorScale(next.color)
        full = true
      }
      if (!sameScale(next.size, scales.size)) {
        sharedSize.scale = resolveNumberScale(next.size, sizeFallback)
        full = true
      }
      if (!sameScale(next.width, scales.width)) {
        sharedWidth.scale = resolveNumberScale(next.width, widthFallback)
        full = true
      }
      scales = next
      const marks = definition.marks
      for (const mark of marks) {
        past ??= historyEngineOf((mark as ScaledMark).options.history)?.scales() ?? null
      }
      if (past?.define(marks)) full = true
      if (
        marks.some((mark) => mark.type === 'nodes' && (mark as NodeMark<unknown>).options.order)
      ) {
        nodes.order.use()
      }
      shapes.setMarks(marks)
      wanted = {
        nodes: wantedColors(marks, 'nodes'),
        edges: wantedColors(marks, 'edges'),
        shapes: wantedShapeColors(shapes.slots),
      }
      for (const mark of shapes.slots.keys()) {
        if (compileShapeColor(mark as ShapeMark<unknown>)) shapeColorSeen = true
      }
      const ownSizes = syncNumbers(sizes, ownScales(marks, 'nodes', 'size'), sizeFallback)
      const ownWidths = syncNumbers(widths, ownScales(marks, 'edges', 'width'), widthFallback)
      sizes = ownSizes.states
      widths = ownWidths.states
      if (ownSizes.moved || ownWidths.moved) moved = true
      compiledNodeMark = null
      compiledEdgeMark = null
      if (markLayers.setMarks(definition.marks)) lanes.setRanks(markLayers.edgeRanks)
      const layered = layeredMarks(definition.marks)
      const nextLayers = layersOf(layered)
      slots.clear()
      layered.forEach((mark, position) => {
        slots.set(mark, nextLayers[position]?.slot ?? 0)
      })
      edges.floors.set(
        layered.flatMap((mark) => (mark.type === 'edges' ? [leastWidth(mark.options)] : [])),
      )
      nodes.sizeScales.set(
        layered.flatMap((mark) => (mark.type === 'nodes' ? [mark.options.sizeScale] : [])),
      )
      const changed =
        nextLayers.length !== layers.length ||
        nextLayers.some(
          (layer, i) => layer.kind !== layers[i]?.kind || layer.slot !== layers[i]?.slot,
        )
      if (changed) {
        layers = nextLayers
        layersDirty = true
      }
    },

    apply(model, changes) {
      past?.begin(model)
      claimAll(model, changes)
      if (shapeColorSeen && changes.shapes) {
        for (const { index } of changes.shapes.removed) removeShape(index)
      }
      shapes.apply(model, changes.shapes, changes.nodes)
      for (const { index } of changes.nodes.removed) removeNode(index)
      for (const { index } of changes.edges.removed) removeEdge(index)
      if (moved) {
        for (const state of colorStates()) state.clear()
        for (const state of numberStates(sharedSize, sizes)) state.clear()
        for (const state of numberStates(sharedWidth, widths)) state.clear()
        past?.reset()
        moved = false
        full = true
      }

      nodeBatch.reset()
      edgeBatch.reset()
      shapeBatch.reset()
      if (full) {
        nodeHeld = []
        edgeHeld = []
        endHeld = []
        shapeHeld = []
        for (const state of colorStates()) state.recount()
        past?.refold()
        for (const record of model.nodes()) nodeBatch.add(record)
        for (const record of model.edges()) edgeBatch.add(record)
        if (shapeColorSeen) for (const record of model.shapes?.() ?? []) shapeBatch.add(record)
        full = false
      } else {
        if (shapeColorSeen && changes.shapes) {
          for (const refs of [changes.shapes.added, changes.shapes.updated]) {
            for (const { index } of refs) {
              const record = model.shapeAt?.(index)
              if (record) shapeBatch.add(record)
            }
          }
        }
        for (const refs of [changes.nodes.added, changes.nodes.updated]) {
          for (const { index } of refs) {
            const record = model.nodeAt(index)
            if (record) nodeBatch.add(record)
          }
        }
        for (const refs of [changes.edges.added, changes.edges.updated]) {
          for (const { index } of refs) {
            const record = model.edgeAt(index)
            if (record) edgeBatch.add(record)
          }
        }
        if (refill) {
          for (const record of model.nodes()) {
            if (nodes.shape[record.index] === containerShape) nodeBatch.add(record)
          }
        }
      }
      refill = false
      if (nodeBatch.maxIndex >= 0) nodes.reserve(nodeBatch.maxIndex)
      if (edgeBatch.maxIndex >= 0) edges.reserve(edgeBatch.maxIndex)
      for (const record of nodeBatch.records) readNode(record)
      for (const record of edgeBatch.records) readEdge(record)
      for (const record of shapeBatch.records) readShape(record)
      past?.settle()

      const nodeAt = (index: number) => model.nodeAt(index)
      const edgeAt = (index: number) => model.edgeAt(index)
      const shapeAt = (index: number) => model.shapeAt?.(index)
      for (const state of colorStates()) {
        const next = state.scale.needsExtent ? state.dataExtent(endsSeen) : null
        if (sameExtent(next, state.extent)) continue
        state.extent = next
        include(nodeBatch, state.nodes, nodeAt)
        include(edgeBatch, state.edges, edgeAt)
        include(edgeBatch, state.ends, edgeAt, 1)
        include(shapeBatch, state.shapes, shapeAt)
      }
      for (const state of numberStates(sharedSize, sizes)) {
        const next = state.scale.needsExtent ? state.dataExtent(false) : null
        if (sameExtent(next, state.domain)) continue
        state.domain = next
        include(nodeBatch, state.values, nodeAt)
      }
      for (const state of numberStates(sharedWidth, widths)) {
        const next = state.scale.needsExtent ? state.dataExtent(true) : null
        if (sameExtent(next, state.domain)) continue
        state.domain = next
        include(edgeBatch, state.values, edgeAt)
        include(edgeBatch, state.ends, edgeAt, 1)
      }

      for (const record of nodeBatch.records) writeNode(record)
      lanes.reserve(changes.edges.added.length)
      for (const record of edgeBatch.records) writeEdge(record)
      lanes.write(edges, dirtyEdges)
      let painted = false
      for (const record of shapeBatch.records) if (writeShape(record)) painted = true
      if (painted) shapes.styleVersion++
      for (const state of colorStates()) state.settle(countHeld)
      nodes.order.settle(nodes.alive, nodes.capacity)
    },

    takeDirty() {
      const dirty: SceneDirty = {
        nodes: dirtyNodes,
        edges: dirtyEdges,
        palette: palette.version !== paletteVersion,
        layers: layersDirty,
      }
      spareNodes.clear()
      spareEdges.clear()
      dirtyNodes = spareNodes
      dirtyEdges = spareEdges
      spareNodes = dirty.nodes
      spareEdges = dirty.edges
      paletteVersion = palette.version
      layersDirty = false
      return dirty
    },
  }
}
