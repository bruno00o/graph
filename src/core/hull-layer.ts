import { themeColor } from '../theme/tokens'
import type {
  Hull,
  HullGroup,
  HullLabelOptions,
  HullOptions,
  Key,
  MarkLayer,
  MarkName,
  NodeMark,
} from '../types'
import { isKey } from './accessor'
import { boxShape, containerShape, type NodeColumns, noColor, triangleShape } from './columns'
import type { GraphModel } from './graph-model'
import { guarded, guardedAccessor } from './guarded'
import {
  HullScratch,
  hullOutline,
  Outline,
  type OutlineShape,
  outlineStride,
} from './hull-geometry'
import { readWeight, toColor } from './label-text'
import { shapeExtent } from './node-shape'
import type { Palette } from './palette'
import type { Positions } from './positions'
import { nodeShown, type Sight } from './visibility'

export const hullInstanceWords = 16

const defaultPadding = 16
const defaultStrokeWidth = 1
const fillShare = 12
const snapshotStride = 4
const triangleMark = -1
const flat = 1e-6
const plateau = 0.02

function shapeMark(nodes: NodeColumns, index: number): number | undefined {
  const shape = nodes.shape[index]
  return shape === boxShape ? nodes.width[index] : shape === triangleShape ? triangleMark : 0
}

export interface HullSource {
  readonly model: GraphModel
  readonly nodes: NodeColumns
  readonly positions: Positions
  readonly palette: Palette
  readonly containers?: ContainerSource | null
  readonly sight?: Sight
  readonly detail?: number
  stateNodes(name: string): readonly Key[]
}

export interface ContainerSource {
  readonly boxes: Float32Array
  readonly version: number
}

export interface HullShape {
  readonly outline: Outline
  readonly fill: number
  readonly stroke: number
  readonly strokeWidth: number
  readonly padding: number
  readonly label: HullLabel | null
}

export class HullLabel {
  text = ''
  color: number = noColor
  background: number = noColor
  size = 0
  weight = 0
  font: string | null = null
  maxWidth = 0
  x = 0
  y = 0
  extent = 0
  width = 0
  count = 0

  constructor(readonly id: number) {}
}

type ColorOption = string | ((value: Key) => string) | undefined
type LabelText = string | ((group: HullGroup) => string)

interface LabelSpec {
  readonly text: LabelText
  readonly color: ColorOption
  readonly background: unknown
  readonly size: number
  readonly weight: number
  readonly font: string | null
  readonly maxWidth: number
}

interface Spec {
  readonly hull: Hull
  readonly options: HullOptions
  readonly keys: readonly Key[]
  readonly state: string | null
  readonly mark: NodeMark<unknown, MarkName, MarkLayer> | null
  readonly by: ((datum: unknown) => unknown) | null
  readonly shape: OutlineShape
  readonly padding: number
  readonly strokeWidth: number
  readonly label: LabelSpec | null
  stateKeys: readonly Key[] | null
}

class Group implements HullShape {
  readonly outline: Outline = new Outline()
  members: number[] = []
  snapshot: Float32Array = new Float32Array(0)
  instances: Float32Array = new Float32Array(0)
  fill = 0
  stroke = 0
  strokeWidth = 0
  padding = 0
  screen = 0
  scaled: number[] = []
  label: HullLabel | null = null
  dirty = true

  constructor(
    readonly spec: Spec,
    readonly value: Key | undefined,
  ) {}
}

function isMark(value: unknown): value is NodeMark<unknown, MarkName, MarkLayer> {
  return (
    typeof value === 'object' && value !== null && (value as NodeMark<unknown>).type === 'nodes'
  )
}

function sameMembers(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function sameKeys(a: readonly Key[], b: readonly Key[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function toSpec(hull: Hull): Spec {
  const options = hull.options
  const mark = 'nodes' in options && isMark(options.nodes) ? options.nodes : null
  const by = 'by' in options && options.by !== undefined ? guardedAccessor(options.by) : null
  const padding = options.padding ?? defaultPadding
  const strokeWidth = options.strokeWidth ?? defaultStrokeWidth
  const keys = 'nodes' in options && !isMark(options.nodes) ? [...new Set(options.nodes)] : []
  return {
    hull,
    options,
    keys,
    state: hull.state,
    mark,
    by: by as ((datum: unknown) => unknown) | null,
    shape: options.shape === 'smooth' ? 'smooth' : 'rounded',
    padding: Number.isFinite(padding) ? Math.max(0, padding) : defaultPadding,
    strokeWidth: Number.isFinite(strokeWidth) ? Math.max(0, strokeWidth) : defaultStrokeWidth,
    label: labelSpec(options.label),
    stateKeys: null,
  }
}

function labelSpec(label: HullOptions['label']): LabelSpec | null {
  const given: HullLabelOptions<ColorOption, LabelText> | null =
    typeof label === 'object' && label !== null
      ? (label as HullLabelOptions<ColorOption, LabelText>)
      : label === undefined
        ? null
        : { text: label as LabelText }
  if (!given || (typeof given.text !== 'string' && typeof given.text !== 'function')) return null
  const size = given.size ?? 0
  const maxWidth = given.maxWidth ?? 0
  return {
    text: typeof given.text === 'function' ? guarded(given.text) : given.text,
    color: given.color,
    background: given.background,
    size: size > 0 && Number.isFinite(size) ? size : 0,
    weight: readWeight(given.weight),
    font: toColor(given.font),
    maxWidth: maxWidth > 0 && Number.isFinite(maxWidth) ? maxWidth : 0,
  }
}

function colorOf(option: ColorOption, value: Key | undefined): string | undefined {
  if (typeof option === 'function') return value === undefined ? undefined : guarded(option)(value)
  return typeof option === 'string' && option !== '' ? option : undefined
}

export class HullLayer {
  data: ArrayBuffer = new ArrayBuffer(0)
  count = 0
  version = 0
  #specs: Spec[] = []
  #groups: Group[] = []
  #membership = true
  #positionsVersion = -1
  #boxVersion = -1
  #detail = 0
  #zoom = Number.NaN
  #scales = -1
  #packed = true
  #labelIds = 0
  labelVersion = 0
  readonly #scratch = new HullScratch()

  get shapes(): readonly HullShape[] {
    return this.#groups
  }

  get empty(): boolean {
    return this.#specs.length === 0
  }

  setHulls(hulls: readonly Hull[]): void {
    const kept = new Map(this.#specs.map((spec) => [spec.hull, spec]))
    this.#specs = hulls.map((hull) => kept.get(hull) ?? toSpec(hull))
    this.#membership = true
  }

  changed(): void {
    this.#membership = true
  }

  update(source: HullSource, deadline: number, now: () => number): boolean {
    if (this.#specs.length === 0) {
      if (this.#groups.length > 0) {
        this.#groups = []
        this.labelVersion++
        this.#pack()
      }
      return false
    }
    let groupsChanged = false
    if ((source.detail ?? 0) !== this.#detail) {
      this.#detail = source.detail ?? 0
      this.#membership = true
    }
    if (this.#membership) {
      this.#membership = false
      this.#rebuild(source, () => true)
      groupsChanged = true
      this.labelVersion++
    } else {
      const states = new Set<Spec>()
      for (const spec of this.#specs) {
        if (spec.state === null) continue
        const keys = source.stateNodes(spec.state)
        if (spec.stateKeys === null || !sameKeys(spec.stateKeys, keys)) states.add(spec)
      }
      if (states.size > 0) {
        this.#rebuild(source, (spec) => states.has(spec))
        groupsChanged = true
        this.labelVersion++
      }
    }
    const boxVersion = source.containers?.version ?? -1
    const scales = source.nodes.sizeScales.version
    if (scales !== this.#scales) {
      this.#scales = scales
      for (const group of this.#groups) group.dirty = true
    }
    if (
      groupsChanged ||
      source.positions.version !== this.#positionsVersion ||
      boxVersion !== this.#boxVersion
    ) {
      this.#positionsVersion = source.positions.version
      this.#boxVersion = boxVersion
      for (const group of this.#groups) if (!group.dirty) group.dirty = this.#moved(group, source)
    }
    let pending = false
    let computed = false
    for (const group of this.#groups) {
      if (!group.dirty) continue
      if (computed && now() > deadline) {
        pending = true
        break
      }
      this.#compute(group, source)
      computed = true
    }
    const zoom = source.sight?.zoom ?? 1
    if (zoom !== this.#zoom) {
      this.#zoom = zoom
      for (const group of this.#groups) {
        if (group.dirty || group.scaled.length === 0) continue
        const padding = this.#padding(group, source)
        if (padding === group.padding) continue
        group.padding = padding
        this.#instances(group)
        computed = true
      }
    }
    if (computed || groupsChanged || this.#packed) this.#pack()
    return pending
  }

  #rebuild(source: HullSource, touched: (spec: Spec) => boolean): void {
    const previous = new Map<Spec, Map<Key | undefined, Group>>()
    for (const group of this.#groups) {
      let byValue = previous.get(group.spec)
      if (!byValue) {
        byValue = new Map()
        previous.set(group.spec, byValue)
      }
      byValue.set(group.value, group)
    }
    const groups: Group[] = []
    for (const spec of this.#specs) {
      const kept = previous.get(spec)
      if (!touched(spec) && kept) {
        groups.push(...kept.values())
        continue
      }
      for (const [value, members] of this.#members(spec, source)) {
        const old = kept?.get(value)
        const group = old && sameMembers(old.members, members) ? old : new Group(spec, value)
        group.members = members
        this.#style(group, source)
        groups.push(group)
      }
    }
    this.#groups = groups
  }

  #members(spec: Spec, source: HullSource): Map<Key | undefined, number[]> {
    const { model, nodes, sight } = source
    const result = new Map<Key | undefined, number[]>()
    const add = (value: Key | undefined, index: number) => {
      if (sight !== undefined && !nodeShown(nodes, index, sight)) return
      let list = result.get(value)
      if (!list) {
        list = []
        result.set(value, list)
      }
      list.push(index)
    }
    const addKey = (key: Key) => {
      const record = model.node(key)
      if (record && nodes.alive[record.index] === 1) add(undefined, record.index)
    }
    if (spec.state !== null) {
      const keys = source.stateNodes(spec.state)
      spec.stateKeys = keys
      for (const key of keys) addKey(key)
    } else if (spec.mark) {
      for (const record of model.nodes()) {
        if (record.mark !== spec.mark || nodes.alive[record.index] !== 1) continue
        if (!spec.by) {
          add(undefined, record.index)
          continue
        }
        const value = spec.by(record.datum)
        if (isKey(value)) add(value, record.index)
      }
    } else {
      for (const key of spec.keys) addKey(key)
    }
    return result
  }

  #style(group: Group, source: HullSource): void {
    const options = group.spec.options
    const color = colorOf(options.color, group.value)
    const stroke = colorOf(options.stroke, group.value) ?? color ?? themeColor('group-line')
    const fill =
      colorOf(options.fill, group.value) ??
      (color === undefined
        ? themeColor('group-fill')
        : `color-mix(in srgb, ${color} ${fillShare}%, transparent)`)
    const fillId = source.palette.id(fill)
    const strokeId = source.palette.id(stroke)
    this.#label(group, source)
    const changed =
      fillId !== group.fill ||
      strokeId !== group.stroke ||
      group.spec.strokeWidth !== group.strokeWidth
    group.fill = fillId
    group.stroke = strokeId
    group.strokeWidth = group.spec.strokeWidth
    if (changed && !group.dirty) this.#instances(group)
  }

  #label(group: Group, source: HullSource): void {
    const spec = group.spec.label
    if (!spec) {
      group.label = null
      return
    }
    let text: unknown = spec.text
    if (typeof text === 'function') {
      if (group.value === undefined || !group.spec.by) {
        group.label = null
        return
      }
      const keys: Key[] = []
      const data: unknown[] = []
      for (const index of group.members) {
        const record = source.model.nodeAt(index)
        if (!record) continue
        keys.push(record.key)
        data.push(record.datum)
      }
      text = text({ value: group.value, count: keys.length, keys, data })
    }
    if (typeof text !== 'string' || text === '') {
      group.label = null
      return
    }
    group.label ??= new HullLabel(this.#labelIds++)
    const label = group.label
    label.text = text
    const color = colorOf(spec.color, group.value)
    label.color = color === undefined ? noColor : source.palette.id(color)
    const background =
      spec.background === true ? themeColor('label-background') : toColor(spec.background)
    label.background = background === null ? noColor : source.palette.id(background)
    label.size = spec.size
    label.weight = spec.weight
    label.font = spec.font
    label.maxWidth = spec.maxWidth
    label.count = group.members.length
    if (!group.dirty) hullTop(group.outline, label)
  }

  #moved(group: Group, source: HullSource): boolean {
    const { nodes, positions } = source
    const boxes = source.containers?.boxes
    const snapshot = group.snapshot
    if (snapshot.length !== group.members.length * snapshotStride) return true
    for (let i = 0; i < group.members.length; i++) {
      const index = group.members[i] ?? 0
      const at = i * snapshotStride
      const box = boxes && nodes.shape[index] === containerShape
      if (
        snapshot[at] !== positions.xy[index * 2] ||
        snapshot[at + 1] !== positions.xy[index * 2 + 1] ||
        snapshot[at + 2] !== (box ? boxes[index * 4] : nodes.size[index]) ||
        snapshot[at + 3] !== (box ? boxes[index * 4 + 1] : shapeMark(nodes, index))
      ) {
        return true
      }
    }
    return false
  }

  #compute(group: Group, source: HullSource): void {
    const { nodes, positions } = source
    const boxes = source.containers?.boxes
    const scratch = this.#scratch
    const count = group.members.length
    let disks = 0
    for (const index of group.members) {
      const shape = nodes.shape[index]
      disks += (boxes && shape === containerShape) || shape === triangleShape ? 4 : 1
    }
    scratch.reserve(disks)
    const size = count * snapshotStride
    if (group.snapshot.length !== size) group.snapshot = new Float32Array(size)
    const snapshot = group.snapshot
    let screen = 0
    const scaled: number[] = []
    let disk = 0
    const add = (x: number, y: number, r: number) => {
      scratch.x[disk] = x
      scratch.y[disk] = y
      scratch.r[disk] = r
      disk++
    }
    for (let i = 0; i < count; i++) {
      const index = group.members[i] ?? 0
      const at = i * snapshotStride
      const x = positions.xy[index * 2] ?? 0
      const y = positions.xy[index * 2 + 1] ?? 0
      snapshot[at] = x
      snapshot[at + 1] = y
      if (boxes && nodes.shape[index] === containerShape) {
        const halfWidth = boxes[index * 4] ?? 0
        const halfHeight = boxes[index * 4 + 1] ?? 0
        const corner = boxes[index * 4 + 2] ?? 0
        snapshot[at + 2] = halfWidth
        snapshot[at + 3] = halfHeight
        const dx = halfWidth - corner > flat ? halfWidth - corner : 0
        const dy = halfHeight - corner > flat ? halfHeight - corner : 0
        add(x - dx, y - dy, corner)
        if (dx > 0) add(x + dx, y - dy, corner)
        if (dy > 0) add(x - dx, y + dy, corner)
        if (dx > 0 && dy > 0) add(x + dx, y + dy, corner)
        continue
      }
      const nodeSize = nodes.size[index] ?? 0
      const onScreen = nodes.screenUnits[index] === 1
      snapshot[at + 2] = nodeSize
      snapshot[at + 3] = 0
      if (nodes.shape[index] === boxShape) {
        const width = nodes.width[index] ?? 0
        snapshot[at + 3] = width
        const halfWidth = width / 2
        const halfHeight = nodeSize / 2
        if (onScreen) {
          add(x, y, 0)
          const reach = Math.hypot(halfWidth, halfHeight)
          const rule = nodes.sizeRule[index] ?? 0
          if (rule !== 0) scaled.push(rule, reach, nodes.outlineWidth[index] ?? 0)
          else screen = Math.max(screen, reach + (nodes.outlineWidth[index] ?? 0))
          continue
        }
        const corner = Math.min(nodes.corner[index] ?? 0, halfWidth, halfHeight)
        const dx = halfWidth - corner > flat ? halfWidth - corner : 0
        const dy = halfHeight - corner > flat ? halfHeight - corner : 0
        add(x - dx, y - dy, corner)
        if (dx > 0) add(x + dx, y - dy, corner)
        if (dy > 0) add(x - dx, y + dy, corner)
        if (dx > 0 && dy > 0) add(x + dx, y + dy, corner)
        screen = Math.max(screen, nodes.outlineWidth[index] ?? 0)
        continue
      }
      const { side, top, bottom } = shapeExtent(nodes.shape[index])
      const half = nodeSize / 2
      if (nodes.shape[index] === triangleShape) snapshot[at + 3] = triangleMark
      if (nodes.shape[index] === triangleShape && !onScreen) {
        add(x, y - half * top, 0)
        add(x - half * side, y + half * bottom, 0)
        add(x + half * side, y + half * bottom, 0)
        screen = Math.max(screen, nodes.outlineWidth[index] ?? 0)
        continue
      }
      add(x, y, onScreen ? 0 : half)
      const reach = half * top
      const rule = onScreen ? (nodes.sizeRule[index] ?? 0) : 0
      if (rule !== 0) scaled.push(rule, reach, nodes.outlineWidth[index] ?? 0)
      else {
        screen = Math.max(screen, (onScreen ? reach : 0) + (nodes.outlineWidth[index] ?? 0))
      }
    }
    scratch.count = disk
    hullOutline(scratch, group.spec.shape, group.outline)
    group.screen = screen
    group.scaled = scaled
    group.padding = this.#padding(group, source)
    if (group.label) hullTop(group.outline, group.label)
    group.dirty = false
    this.#instances(group)
  }

  #padding(group: Group, source: HullSource): number {
    let screen = group.screen
    const scaled = group.scaled
    if (scaled.length > 0) {
      const zoom = source.sight?.zoom ?? 1
      const scales = source.nodes.sizeScales
      for (let at = 0; at < scaled.length; at += 3) {
        const reach = (scaled[at + 1] ?? 0) * scales.factor(scaled[at] ?? 0, zoom)
        screen = Math.max(screen, reach + (scaled[at + 2] ?? 0))
      }
    }
    return group.spec.padding + screen
  }

  #instances(group: Group): void {
    const { data, length } = group.outline
    const size = length * hullInstanceWords
    if (group.instances.length !== size) group.instances = new Float32Array(size)
    const floats = group.instances
    const words = new Uint32Array(floats.buffer, floats.byteOffset, size)
    let cx = 0
    let cy = 0
    for (let k = 0; k < length; k++) {
      cx += data[k * outlineStride] ?? 0
      cy += data[k * outlineStride + 1] ?? 0
    }
    cx /= Math.max(1, length)
    cy /= Math.max(1, length)
    let at = 0
    for (let k = 0; k < length; k++) {
      const from = k * outlineStride
      const to = ((k + 1) % length) * outlineStride
      for (let j = 0; j < outlineStride; j++) {
        floats[at + j] = data[from + j] ?? 0
        floats[at + outlineStride + j] = data[to + j] ?? 0
      }
      floats[at + 10] = cx
      floats[at + 11] = cy
      words[at + 12] = group.fill
      words[at + 13] = group.stroke
      floats[at + 14] = group.strokeWidth
      floats[at + 15] = group.padding
      at += hullInstanceWords
    }
  }

  #pack(): void {
    this.#packed = false
    let total = 0
    for (const group of this.#groups) total += group.instances.length
    if (total * 4 > this.data.byteLength) {
      this.data = new ArrayBuffer(Math.max(total * 4, this.data.byteLength * 2))
    }
    const floats = new Float32Array(this.data)
    let at = 0
    for (const group of this.#groups) {
      floats.set(group.instances, at)
      at += group.instances.length
    }
    this.count = at / hullInstanceWords
    this.version++
  }
}

export function hullTop(outline: Outline, out: { x: number; y: number; extent: number }): void {
  const { data, length } = outline
  let top = Number.POSITIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  for (let k = 0; k < length; k++) {
    const at = k * outlineStride
    const extent = data[at + 4] ?? 0
    const y = (data[at + 1] ?? 0) + (data[at + 3] ?? 0) * extent
    const x = (data[at] ?? 0) + (data[at + 2] ?? 0) * extent
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
  }
  out.extent = length > 0 ? Math.max(maxX - minX, bottom - top) : 0
  const reach = top + (bottom - top) * plateau
  let left = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  for (let k = 0; k < length; k++) {
    const at = k * outlineStride
    const extent = data[at + 4] ?? 0
    if ((data[at + 1] ?? 0) + (data[at + 3] ?? 0) * extent > reach) continue
    const x = (data[at] ?? 0) + (data[at + 2] ?? 0) * extent
    left = Math.min(left, x)
    right = Math.max(right, x)
  }
  out.x = length > 0 ? (left + right) / 2 : 0
  out.y = length > 0 ? top : 0
}
