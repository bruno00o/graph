import type { Key } from '../types'
import { isKey } from './accessor'
import { readImage } from './badges'
import { arrowCodes, cornerCodes, dashCodes, shapeCodes } from './columns'
import { flowSpeed } from './flow'
import { readWeight, toColor } from './label-text'
import { sameOptions } from './same-options'

export const maxLooks = 32

export type LookKind = 'nodes' | 'edges'

export interface LookImage {
  readonly src: string
  readonly scale: number
  readonly color: string | null
}

export interface LookParts {
  fill?: string
  stroke?: string
  strokeWidth?: number
  outline?: string | null
  outlineWidth?: number
  opacity?: number
  size?: number
  shape?: number
  image?: LookImage | null
  width?: number
  dash?: number
  arrow?: number
  flow?: number
  text?: string | null
  secondary?: string | null
  labelColor?: string
  labelSize?: number
  labelWeight?: number
  background?: string | boolean
  badges?: (unknown | undefined)[]
}

export interface LookChanges {
  readonly nodes: Key[]
  readonly edges: Key[]
}

type Entry = unknown

interface Table {
  readonly entries: Map<Key, Entry>
  input: unknown
}

interface Slot {
  readonly name: string
  readonly nodes: Table
  readonly edges: Table
}

const plainShapes = new Set<string>(['circle', 'square', 'diamond', 'triangle'])

function table(): Table {
  return { entries: new Map(), input: undefined }
}

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function atLeastZero(value: unknown): number | undefined {
  const number = finite(value)
  return number === undefined ? undefined : Math.max(0, number)
}

interface LabelFields {
  readonly text?: unknown
  readonly secondary?: unknown
  readonly color?: unknown
  readonly size?: unknown
  readonly weight?: unknown
  readonly background?: unknown
}

function readLabel(parts: LookParts, label: unknown, node: boolean): void {
  if (label === undefined) return
  if (label === null || typeof label === 'string') {
    parts.text = label === '' ? null : label
    return
  }
  if (typeof label !== 'object') return
  const { text, secondary, color, size, weight, background } = label as LabelFields
  if (text === null || typeof text === 'string') parts.text = text === '' ? null : text
  if (node && (secondary === null || typeof secondary === 'string')) {
    parts.secondary = secondary === '' ? null : secondary
  }
  const ink = toColor(color)
  if (ink !== null) parts.labelColor = ink
  const pixels = finite(size)
  if (pixels !== undefined && pixels > 0) parts.labelSize = pixels
  const bold = weight === undefined ? 0 : readWeight(weight)
  if (bold > 0) parts.labelWeight = bold
  if (background === true || background === false || background === null) {
    parts.background = background === true
  } else {
    const plate = toColor(background)
    if (plate !== null) parts.background = plate
  }
}

interface NodeFields {
  readonly fill?: unknown
  readonly stroke?: unknown
  readonly strokeWidth?: unknown
  readonly outline?: unknown
  readonly outlineWidth?: unknown
  readonly opacity?: unknown
  readonly size?: unknown
  readonly shape?: unknown
  readonly image?: unknown
  readonly label?: unknown
  readonly badges?: unknown
}

interface EdgeFields {
  readonly stroke?: unknown
  readonly width?: unknown
  readonly dash?: unknown
  readonly arrow?: unknown
  readonly opacity?: unknown
  readonly flow?: unknown
  readonly label?: unknown
}

export function readNodeLook(look: unknown): LookParts | null {
  if (typeof look !== 'object' || look === null) return null
  const given = look as NodeFields
  const parts: LookParts = {}
  const fill = toColor(given.fill)
  if (fill !== null) parts.fill = fill
  const stroke = toColor(given.stroke)
  if (stroke !== null) parts.stroke = stroke
  const strokeWidth = atLeastZero(given.strokeWidth)
  if (strokeWidth !== undefined) parts.strokeWidth = strokeWidth
  if (given.outline === null) parts.outline = null
  else {
    const outline = toColor(given.outline)
    if (outline !== null) parts.outline = outline
  }
  const outlineWidth = atLeastZero(given.outlineWidth)
  if (outlineWidth !== undefined) parts.outlineWidth = outlineWidth
  const opacity = finite(given.opacity)
  if (opacity !== undefined) parts.opacity = Math.min(1, Math.max(0, opacity))
  const size = atLeastZero(given.size)
  if (size !== undefined) parts.size = size
  const shape = given.shape
  if (typeof shape === 'string' && plainShapes.has(shape)) {
    parts.shape = shapeCodes[shape as 'circle' | 'square' | 'diamond' | 'triangle']
  }
  if (given.image === null) parts.image = null
  else if (given.image !== undefined) {
    const image = readImage(given.image)
    if (image) parts.image = image
  }
  readLabel(parts, given.label, true)
  const badges = given.badges
  if (typeof badges === 'object' && badges !== null) {
    const corners: (unknown | undefined)[] = []
    let any = false
    for (const [corner, code] of Object.entries(cornerCodes)) {
      const badge = (badges as Record<string, unknown>)[corner]
      if (badge === undefined) continue
      corners[code] = badge === null || typeof badge !== 'object' ? null : badge
      any = true
    }
    if (any) parts.badges = corners
  }
  return parts
}

export function readEdgeLook(look: unknown): LookParts | null {
  if (typeof look !== 'object' || look === null) return null
  const given = look as EdgeFields
  const parts: LookParts = {}
  const stroke = toColor(given.stroke)
  if (stroke !== null) parts.stroke = stroke
  const width = atLeastZero(given.width)
  if (width !== undefined) parts.width = width
  const dash = given.dash
  if (typeof dash === 'string' && Object.hasOwn(dashCodes, dash)) {
    parts.dash = dashCodes[dash as keyof typeof dashCodes]
  }
  const arrow = given.arrow
  if (typeof arrow === 'string' && Object.hasOwn(arrowCodes, arrow)) {
    parts.arrow = arrowCodes[arrow as keyof typeof arrowCodes]
  }
  const opacity = finite(given.opacity)
  if (opacity !== undefined) parts.opacity = Math.min(1, Math.max(0, opacity))
  if (given.flow !== undefined) parts.flow = flowSpeed(given.flow)
  readLabel(parts, given.label, false)
  return parts
}

function mergeInto(target: LookParts, extra: LookParts): void {
  for (const name of Object.keys(extra) as (keyof LookParts)[]) {
    if (name === 'badges') continue
    if (target[name] === undefined) (target as Record<string, unknown>)[name] = extra[name]
  }
  const more = extra.badges
  if (!more) return
  const badges = target.badges ? [...target.badges] : []
  for (let corner = 0; corner < more.length; corner++) {
    if (badges[corner] === undefined && more[corner] !== undefined) badges[corner] = more[corner]
  }
  target.badges = badges
}

function merge(found: readonly LookParts[]): LookParts | null {
  const first = found[0]
  if (!first || found.length === 1) return first ?? null
  const merged: LookParts = { ...first }
  for (let at = 1; at < found.length; at++) mergeInto(merged, found[at] as LookParts)
  return merged
}

function sameEntry(a: Entry, b: Entry): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  return sameOptions(a, b)
}

interface LookRule {
  readonly keys: Iterable<unknown>
  readonly look: unknown
}

function isRule(input: unknown): input is LookRule {
  return (
    typeof input === 'object' &&
    input !== null &&
    !(input instanceof Map) &&
    'keys' in input &&
    typeof (input as { keys?: unknown }).keys === 'object'
  )
}

export class LookRegistry {
  #slots: Slot[] = []
  readonly #names = new Map<string, number>()
  #nodeSlots: Slot[] = []
  #edgeSlots: Slot[] = []
  #nodeCount = 0
  #edgeCount = 0
  readonly #report: (error: unknown) => void
  #lastNode: unknown = undefined
  #lastNodeParts: LookParts | null = null
  #lastEdge: unknown = undefined
  #lastEdgeParts: LookParts | null = null

  constructor(report: (error: unknown) => void) {
    this.#report = report
  }

  get nodeCount(): number {
    return this.#nodeCount
  }

  get edgeCount(): number {
    return this.#edgeCount
  }

  get names(): readonly string[] {
    return this.#slots.map((slot) => slot.name)
  }

  declared(name: string): boolean {
    return this.#names.has(name)
  }

  define(names: readonly string[]): LookChanges | null {
    const before = this.#slots
    if (before.length === names.length && before.every((slot, at) => slot.name === names[at])) {
      return null
    }
    const changes: LookChanges = { nodes: [], edges: [] }
    for (const slot of before) {
      for (const key of slot.nodes.entries.keys()) changes.nodes.push(key)
      for (const key of slot.edges.entries.keys()) changes.edges.push(key)
    }
    const kept = new Map(before.map((slot) => [slot.name, slot]))
    this.#slots = names.map((name) => kept.get(name) ?? { name, nodes: table(), edges: table() })
    this.#names.clear()
    for (const [at, slot] of this.#slots.entries()) this.#names.set(slot.name, at)
    this.#recount()
    return changes
  }

  #recount(): void {
    this.#nodeSlots = this.#slots.filter((slot) => slot.nodes.entries.size > 0)
    this.#edgeSlots = this.#slots.filter((slot) => slot.edges.entries.size > 0)
    this.#nodeCount = this.#nodeSlots.reduce((sum, slot) => sum + slot.nodes.entries.size, 0)
    this.#edgeCount = this.#edgeSlots.reduce((sum, slot) => sum + slot.edges.entries.size, 0)
  }

  set(name: string, input: { readonly nodes?: unknown; readonly edges?: unknown }): LookChanges {
    const slot = this.#slots[this.#names.get(name) ?? -1]
    const changes: LookChanges = { nodes: [], edges: [] }
    if (!slot) return changes
    replace(slot.nodes, input.nodes, changes.nodes)
    replace(slot.edges, input.edges, changes.edges)
    this.#recount()
    return changes
  }

  clear(name: string): LookChanges {
    return this.set(name, {})
  }

  keys(name: string, kind: LookKind): Key[] {
    const slot = this.#slots[this.#names.get(name) ?? -1]
    return slot ? [...slot[kind].entries.keys()] : []
  }

  holds(name: string, kind: LookKind, key: Key): boolean {
    const slot = this.#slots[this.#names.get(name) ?? -1]
    return slot?.[kind].entries.has(key) ?? false
  }

  #resolve(entry: Entry, datum: unknown, key: Key): unknown {
    if (typeof entry !== 'function') return entry
    try {
      return entry(datum, key)
    } catch (error) {
      this.#report(error)
      return null
    }
  }

  #nodeParts(look: unknown): LookParts | null {
    if (look === this.#lastNode) return this.#lastNodeParts
    const parts = readNodeLook(look)
    this.#lastNode = look
    this.#lastNodeParts = parts
    return parts
  }

  #edgeParts(look: unknown): LookParts | null {
    if (look === this.#lastEdge) return this.#lastEdgeParts
    const parts = readEdgeLook(look)
    this.#lastEdge = look
    this.#lastEdgeParts = parts
    return parts
  }

  node(key: Key, datum: unknown): LookParts | null {
    let first: LookParts | null = null
    let found: LookParts[] | null = null
    for (const slot of this.#nodeSlots) {
      const entry = slot.nodes.entries.get(key)
      if (entry === undefined) continue
      const parts = this.#nodeParts(this.#resolve(entry, datum, key))
      if (!parts) continue
      if (first === null) first = parts
      else if (found === null) found = [first, parts]
      else found.push(parts)
    }
    return found ? merge(found) : first
  }

  edge(key: Key, datum: unknown): LookParts | null {
    let first: LookParts | null = null
    let found: LookParts[] | null = null
    for (const slot of this.#edgeSlots) {
      const entry = slot.edges.entries.get(key)
      if (entry === undefined) continue
      const parts = this.#edgeParts(this.#resolve(entry, datum, key))
      if (!parts) continue
      if (first === null) first = parts
      else if (found === null) found = [first, parts]
      else found.push(parts)
    }
    return found ? merge(found) : first
  }

  members(keys: readonly Key[], data: readonly unknown[]): LookParts | null {
    const found: LookParts[] = []
    for (const slot of this.#edgeSlots) {
      const entries = slot.edges.entries
      for (let at = 0; at < keys.length; at++) {
        const key = keys[at] as Key
        const entry = entries.get(key)
        if (entry === undefined) continue
        const parts = this.#edgeParts(this.#resolve(entry, data[at], key))
        if (parts) {
          found.push(parts)
          break
        }
      }
    }
    return merge(found)
  }
}

function replace(table: Table, input: unknown, changed: Key[]): void {
  if (input === table.input) return
  table.input = input
  const before = table.entries
  const next = new Map<Key, Entry>()
  if (input instanceof Map) {
    for (const [key, look] of input) {
      if (!isKey(key) || look === undefined || look === null) continue
      next.set(key, look)
    }
  } else if (isRule(input)) {
    const look = input.look
    if (look !== undefined && look !== null) {
      for (const key of input.keys) if (isKey(key)) next.set(key, look)
    }
  }
  if (before.size === 0) {
    for (const key of next.keys()) changed.push(key)
  } else {
    for (const [key, look] of next) {
      const old = before.get(key)
      if (old === undefined || !sameEntry(old, look)) changed.push(key)
    }
    if (next.size === 0) {
      for (const key of before.keys()) changed.push(key)
    } else {
      for (const key of before.keys()) if (!next.has(key)) changed.push(key)
    }
  }
  ;(table as { entries: Map<Key, Entry> }).entries = next
}
