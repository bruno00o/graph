import type { EdgeEnd } from '../types'
import type { NodeBadge } from './columns'

export const maxStates = 32
export const othersRow: number = maxStates * 2
export const shapeRow: number = maxStates * 4
export const stateRows: number = maxStates * 6
export const noPaint = 0xffffffff
export const builtInRaise = 0b111
export const labelAlways = 2
const focusedFlag = 0b100
const yieldingFlags = 0b011

export type StateKind = 'nodes' | 'edges' | 'shapes'

const memberRows: Readonly<Record<StateKind, number>> = {
  nodes: 0,
  edges: maxStates,
  shapes: shapeRow,
}
const otherRows: Readonly<Record<StateKind, number>> = {
  nodes: othersRow,
  edges: othersRow + maxStates,
  shapes: shapeRow + maxStates,
}

export interface ResolvedStateStyle {
  readonly opacity?: number | undefined
  readonly strokeWidth?: number | undefined
  readonly halo?: number | undefined
  readonly haloColor?: number | undefined
  readonly label?: boolean | 'always' | undefined
  readonly fill?: number | undefined
  readonly stroke?: number | undefined
  readonly outline?: number | undefined
  readonly outlineWidth?: number | undefined
  readonly labelColor?: number | undefined
  readonly flow?: number | undefined
  readonly dash?: number | undefined
  readonly raise?: boolean | undefined
  readonly hide?: boolean | undefined
}

export type StateBadgeSet = readonly (NodeBadge | null | undefined)[]

function sameBadge(a: NodeBadge | null | undefined, b: NodeBadge | null | undefined): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.corner === b.corner &&
    a.text === b.text &&
    a.fill === b.fill &&
    a.color === b.color &&
    a.ring === b.ring &&
    a.ringWidth === b.ringWidth &&
    a.image === b.image &&
    a.imageScale === b.imageScale &&
    a.imageColor === b.imageColor &&
    a.minSize === b.minSize
  )
}

function sameBadges(a: StateBadgeSet | null, b: StateBadgeSet | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  for (let corner = 0; corner < 4; corner++) if (!sameBadge(a[corner], b[corner])) return false
  return true
}

export interface StateMasks {
  readonly nodeMask: Uint32Array
  readonly edgeMask: Uint32Array
  readonly shapeMask: Uint32Array
  halfMask(index: number, end: EdgeEnd): number
}

export interface HideFilter {
  readonly masks: StateMasks
  readonly nodes: number
  readonly edges: number
  readonly shapes: number
  readonly otherNodes: number
  readonly otherEdges: number
  readonly otherShapes: number
  readonly serial: number
}

function countHidden(masks: Uint32Array, bits: number): number {
  if (bits === 0) return 0
  let count = 0
  for (let index = 0; index < masks.length; index++) {
    if (((masks[index] ?? 0) & bits) !== 0) count++
  }
  return count
}

function labelWord(label: boolean | 'always' | undefined): number {
  if (label === undefined) return -1
  return label === 'always' ? labelAlways : label ? 1 : 0
}

function setBit(bits: number, flag: number, on: boolean): number {
  return (on ? bits | flag : bits & ~flag) >>> 0
}

export function stateRow(kind: StateKind, bit: number, member: boolean): number {
  return (member ? memberRows[kind] : otherRows[kind]) + bit
}

export function othersFor(mask: number, others: number): number {
  return ((mask & focusedFlag) === 0 ? others : others & ~yieldingFlags) >>> 0
}

export class DirtyRange {
  from: number = Number.POSITIVE_INFINITY
  to = -1

  add(index: number): void {
    if (index < this.from) this.from = index
    if (index > this.to) this.to = index
  }

  take(): readonly [number, number] | null {
    if (this.to < this.from) return null
    const range = [this.from, this.to] as const
    this.from = Number.POSITIVE_INFINITY
    this.to = -1
    return range
  }
}

const bits = new Float32Array(1)
const word = new Uint32Array(bits.buffer)

export function floatWord(value: number): number {
  bits[0] = value
  return word[0] ?? 0
}

export function wordFloat(value: number): number {
  word[0] = value
  return bits[0] ?? 0
}

function grow<A extends Uint32Array | Uint8Array>(array: A, capacity: number): A {
  if (capacity <= array.length) return array
  const next = new (array.constructor as new (length: number) => A)(
    Math.max(capacity, array.length * 2),
  )
  next.set(array)
  return next
}

function hiddenHalves(near: number, far: number, bits: number): number {
  return Number((near & bits) !== 0) + Number((far & bits) !== 0)
}

export class StateBuffers {
  readonly numbers: Float32Array = new Float32Array(stateRows * 4).fill(-1)
  readonly paint: Uint32Array = new Uint32Array(stateRows * 4).fill(noPaint)
  readonly labels: Uint32Array = new Uint32Array(stateRows * 4).fill(noPaint)
  readonly labelFlags: Int8Array = new Int8Array(maxStates * 2).fill(-1)
  readonly edgeLabelFlags: Int8Array = new Int8Array(maxStates * 2).fill(-1)
  readonly shapeLabelFlags: Int8Array = new Int8Array(maxStates * 2).fill(-1)
  readonly nodeDirty: DirtyRange = new DirtyRange()
  readonly edgeDirty: DirtyRange = new DirtyRange()
  readonly shapeDirty: DirtyRange = new DirtyRange()
  nodeMask: Uint32Array = new Uint32Array(0)
  edgeMask: Uint32Array = new Uint32Array(0)
  shapeMask: Uint32Array = new Uint32Array(0)
  edgeHalved: Uint8Array = new Uint8Array(0)
  edgeNear: Uint32Array = new Uint32Array(0)
  edgeFar: Uint32Array = new Uint32Array(0)
  halvesCount = 0
  highlightedNodes: readonly number[] = []
  highlightedEdges: readonly number[] = []
  highlightedShapes: readonly number[] = []
  alwaysNodes: readonly number[] = []
  alwaysEdges: readonly number[] = []
  alwaysShapes: readonly number[] = []
  tableVersion = 0
  highlightVersion = 0
  edgeMaskVersion = 0
  nodeMaskVersion = 0
  shapeMaskVersion = 0
  edgeFlowBits = 0
  nodeRaise: number = builtInRaise
  edgeRaise: number = builtInRaise
  shapeRaise: number = builtInRaise
  nodeAlways = 0
  edgeAlways = 0
  shapeAlways = 0
  nodeHide = 0
  edgeHide = 0
  shapeHide = 0
  hideVersion = 0
  active = 0
  #nodeOthers = 0
  #edgeOthers = 0
  #shapeOthers = 0
  #nodeOthersHide = 0
  #edgeOthersHide = 0
  #shapeOthersHide = 0
  #nodeOthersAlways = 0
  #edgeOthersAlways = 0
  #shapeOthersAlways = 0
  #edgeOthersFlow = 0
  #members: Int32Array = new Int32Array(maxStates)
  #hiddenNodes = 0
  #hiddenEdges = 0
  #hiddenShapes = 0
  #hiddenHalves = 0
  #hide: HideFilter | null = null
  #hideAt = -1
  nodeBadgeBits = 0
  badgeVersion = 0
  badgeStyleVersion = 0
  badgedNodes: Set<number> = new Set()
  #badgeSets: (StateBadgeSet | null)[] = new Array<StateBadgeSet | null>(maxStates).fill(null)
  #cornerBits: Uint32Array = new Uint32Array(4)

  get hide(): HideFilter | null {
    if (this.#hideAt === this.hideVersion) return this.#hide
    this.#hideAt = this.hideVersion
    const otherNodes = this.othersHidden('nodes')
    const otherEdges = this.othersHidden('edges')
    const otherShapes = this.othersHidden('shapes')
    this.#hide =
      this.#hiddenNodes + this.#hiddenEdges + this.#hiddenShapes + this.#hiddenHalves > 0 ||
      (otherNodes | otherEdges | otherShapes) !== 0
        ? {
            masks: this,
            nodes: this.nodeHide,
            edges: this.edgeHide,
            shapes: this.shapeHide,
            otherNodes,
            otherEdges,
            otherShapes,
            serial: this.hideVersion,
          }
        : null
    return this.#hide
  }

  others(kind: StateKind): number {
    const bits =
      kind === 'nodes' ? this.#nodeOthers : kind === 'edges' ? this.#edgeOthers : this.#shapeOthers
    return (bits & this.active) >>> 0
  }

  othersHidden(kind: StateKind): number {
    const bits =
      kind === 'nodes'
        ? this.#nodeOthersHide
        : kind === 'edges'
          ? this.#edgeOthersHide
          : this.#shapeOthersHide
    return (bits & this.active) >>> 0
  }

  othersAlways(kind: StateKind): number {
    const bits =
      kind === 'nodes'
        ? this.#nodeOthersAlways
        : kind === 'edges'
          ? this.#edgeOthersAlways
          : this.#shapeOthersAlways
    return (bits & this.active) >>> 0
  }

  othersFlow(): number {
    return (this.#edgeOthersFlow & this.active) >>> 0
  }

  reserve(nodeCapacity: number, edgeCapacity: number, shapeCapacity = 0): void {
    this.nodeMask = grow(this.nodeMask, nodeCapacity)
    this.edgeMask = grow(this.edgeMask, edgeCapacity)
    if (shapeCapacity > 0) this.shapeMask = grow(this.shapeMask, shapeCapacity)
  }

  setShape(index: number, mask: number): void {
    this.shapeMask = grow(this.shapeMask, index + 1)
    const before = this.shapeMask[index] ?? 0
    if (before === mask >>> 0) return
    if (this.shapeHide !== 0) {
      const change = Number((mask & this.shapeHide) !== 0) - Number((before & this.shapeHide) !== 0)
      if (change !== 0) {
        this.#hiddenShapes += change
        this.hideVersion++
      }
    }
    if (((before ^ mask) & this.#shapeOthersHide) !== 0) this.hideVersion++
    this.shapeMask[index] = mask >>> 0
    this.shapeDirty.add(index)
    this.shapeMaskVersion++
    this.#count(before, mask)
  }

  setNode(index: number, mask: number): void {
    this.nodeMask = grow(this.nodeMask, index + 1)
    const before = this.nodeMask[index] ?? 0
    if (before === mask >>> 0) return
    if (this.nodeHide !== 0) {
      const change = Number((mask & this.nodeHide) !== 0) - Number((before & this.nodeHide) !== 0)
      if (change !== 0) {
        this.#hiddenNodes += change
        this.hideVersion++
      }
    }
    if (((before ^ mask) & this.#nodeOthersHide) !== 0) this.hideVersion++
    this.nodeMask[index] = mask >>> 0
    this.nodeDirty.add(index)
    this.nodeMaskVersion++
    this.#count(before, mask)
    if (this.nodeBadgeBits !== 0) this.#badge(index, before, mask)
  }

  #badge(index: number, before: number, after: number): void {
    const bits = this.nodeBadgeBits
    if (((before ^ after) & bits) === 0) return
    if ((after & bits) !== 0) this.badgedNodes.add(index)
    else this.badgedNodes.delete(index)
    this.badgeVersion++
  }

  stateBadges(): readonly (StateBadgeSet | null)[] {
    return this.#badgeSets
  }

  setBadges(bit: number, set: StateBadgeSet | null): void {
    const given = set?.some((badge) => badge !== undefined) ? set : null
    if (sameBadges(this.#badgeSets[bit] ?? null, given)) return
    this.#badgeSets[bit] = given
    const flag = (1 << bit) >>> 0
    for (let corner = 0; corner < 4; corner++) {
      this.#cornerBits[corner] = setBit(
        this.#cornerBits[corner] ?? 0,
        flag,
        given?.[corner] !== undefined,
      )
    }
    const bits = setBit(this.nodeBadgeBits, flag, given !== null)
    if (bits !== this.nodeBadgeBits) {
      this.nodeBadgeBits = bits
      this.badgedNodes = new Set()
      if (bits !== 0) {
        const masks = this.nodeMask
        for (let index = 0; index < masks.length; index++) {
          if (((masks[index] ?? 0) & bits) !== 0) this.badgedNodes.add(index)
        }
      }
    }
    this.badgeStyleVersion++
    this.badgeVersion++
  }

  nodeBadges(index: number, own: readonly NodeBadge[] | null): readonly NodeBadge[] | null {
    const mask = ((this.nodeMask[index] ?? 0) & this.nodeBadgeBits) >>> 0
    if (mask === 0) return own
    const badges: NodeBadge[] = []
    for (let corner = 0; corner < 4; corner++) {
      const bits = mask & (this.#cornerBits[corner] ?? 0)
      if (bits === 0) {
        const kept = own?.find((badge) => badge.corner === corner)
        if (kept) badges.push(kept)
        continue
      }
      const bit = 31 - Math.clz32(bits & -bits)
      const badge = this.#badgeSets[bit]?.[corner]
      if (badge) badges.push(badge)
    }
    return badges.length === 0 ? null : badges
  }

  halfMask(index: number, end: EdgeEnd): number {
    if (this.edgeHalved[index] !== 1) return this.edgeMask[index] ?? 0
    return (end === 'source' ? this.edgeNear[index] : this.edgeFar[index]) ?? 0
  }

  #halvesTurn(index: number, near: number, far: number): boolean {
    const turned = (this.halfMask(index, 'source') ^ near) | (this.halfMask(index, 'target') ^ far)
    return (turned & this.#edgeOthersHide) !== 0
  }

  setEdgeHalves(index: number, near: number, far: number): void {
    const halved = this.edgeHalved[index] === 1
    if (halved && this.edgeNear[index] === near >>> 0 && this.edgeFar[index] === far >>> 0) return
    if (this.#halvesTurn(index, near, far)) this.hideVersion++
    this.edgeHalved = grow(this.edgeHalved, index + 1)
    this.edgeNear = grow(this.edgeNear, index + 1)
    this.edgeFar = grow(this.edgeFar, index + 1)
    const hide = this.edgeHide
    const before = halved
      ? hiddenHalves(this.edgeNear[index] ?? 0, this.edgeFar[index] ?? 0, hide)
      : 0
    const after = hiddenHalves(near, far, hide)
    if (before !== after) {
      this.#hiddenHalves += after - before
      this.hideVersion++
    }
    if (!halved) this.halvesCount++
    this.edgeHalved[index] = 1
    this.edgeNear[index] = near >>> 0
    this.edgeFar[index] = far >>> 0
    this.edgeDirty.add(index)
    this.edgeMaskVersion++
  }

  clearEdgeHalves(index: number): void {
    if (this.edgeHalved[index] !== 1) return
    const whole = this.edgeMask[index] ?? 0
    if (this.#halvesTurn(index, whole, whole)) this.hideVersion++
    const before = hiddenHalves(this.edgeNear[index] ?? 0, this.edgeFar[index] ?? 0, this.edgeHide)
    if (before !== 0) {
      this.#hiddenHalves -= before
      this.hideVersion++
    }
    this.halvesCount--
    this.edgeHalved[index] = 0
    this.edgeNear[index] = 0
    this.edgeFar[index] = 0
    this.edgeDirty.add(index)
    this.edgeMaskVersion++
  }

  setEdge(index: number, mask: number): void {
    this.edgeMask = grow(this.edgeMask, index + 1)
    const before = this.edgeMask[index] ?? 0
    if (before === mask >>> 0) return
    if (this.edgeHide !== 0) {
      const change = Number((mask & this.edgeHide) !== 0) - Number((before & this.edgeHide) !== 0)
      if (change !== 0) {
        this.#hiddenEdges += change
        this.hideVersion++
      }
    }
    if (((before ^ mask) & this.#edgeOthersHide) !== 0) this.hideVersion++
    this.edgeMask[index] = mask >>> 0
    this.edgeDirty.add(index)
    this.edgeMaskVersion++
    this.#count(before, mask)
  }

  #count(before: number, after: number): void {
    let changed = (before ^ after) >>> 0
    let toggled = 0
    while (changed !== 0) {
      const bit = 31 - Math.clz32(changed & -changed)
      changed &= changed - 1
      const joined = ((after >>> bit) & 1) === 1
      const count = (this.#members[bit] ?? 0) + (joined ? 1 : -1)
      this.#members[bit] = count
      if ((joined && count === 1) || (!joined && count === 0)) toggled |= 1 << bit
    }
    if (toggled === 0) return
    this.active = (this.active ^ toggled) >>> 0
    if ((toggled & (this.#nodeOthers | this.#edgeOthers | this.#shapeOthers)) !== 0) {
      this.tableVersion++
    }
    if ((toggled & (this.#nodeOthersHide | this.#edgeOthersHide | this.#shapeOthersHide)) !== 0) {
      this.hideVersion++
    }
  }

  #write(row: number, style: ResolvedStateStyle | null): void {
    const at = row * 4
    this.numbers[at] = style?.opacity ?? -1
    this.numbers[at + 1] = style?.strokeWidth ?? -1
    this.numbers[at + 2] = style?.halo ?? -1
    this.numbers[at + 3] = labelWord(style?.label)
    this.paint[at] = style?.fill ?? noPaint
    this.paint[at + 1] = style?.stroke ?? noPaint
    this.paint[at + 2] = style?.outline ?? noPaint
    this.paint[at + 3] =
      style?.outlineWidth === undefined ? noPaint : floatWord(Math.max(0, style.outlineWidth))
    this.labels[at] = style?.labelColor ?? noPaint
    this.labels[at + 1] = style?.flow === undefined ? noPaint : floatWord(style.flow)
    this.labels[at + 2] = style?.haloColor ?? noPaint
    this.labels[at + 3] = style?.dash ?? noPaint
  }

  setStyle(
    kind: StateKind,
    bit: number,
    style: ResolvedStateStyle | null,
    others: ResolvedStateStyle | null = null,
  ): void {
    this.#write(stateRow(kind, bit, true), style)
    this.#write(stateRow(kind, bit, false), others)
    const flag = (1 << bit) >>> 0
    const always = style?.label === 'always'
    const othersAlways = others?.label === 'always'
    if (kind === 'edges') {
      this.edgeFlowBits = setBit(this.edgeFlowBits, flag, style?.flow !== undefined)
      this.#edgeOthersFlow = setBit(this.#edgeOthersFlow, flag, others?.flow !== undefined)
      this.edgeRaise = setBit(this.edgeRaise, flag, style?.raise === true)
      this.edgeAlways = setBit(this.edgeAlways, flag, always)
      this.#edgeOthers = setBit(this.#edgeOthers, flag, others !== null)
      this.#edgeOthersAlways = setBit(this.#edgeOthersAlways, flag, othersAlways)
      const othersHide = setBit(this.#edgeOthersHide, flag, others?.hide === true)
      if (othersHide !== this.#edgeOthersHide) {
        this.#edgeOthersHide = othersHide
        this.hideVersion++
      }
      const hide = setBit(this.edgeHide, flag, style?.hide === true)
      if (hide !== this.edgeHide) {
        this.edgeHide = hide
        this.#hiddenEdges = countHidden(this.edgeMask, hide)
        this.#hiddenHalves = this.#countHiddenHalves(hide)
        this.hideVersion++
      }
    } else if (kind === 'shapes') {
      this.shapeRaise = setBit(this.shapeRaise, flag, style?.raise === true)
      this.shapeAlways = setBit(this.shapeAlways, flag, always)
      this.#shapeOthers = setBit(this.#shapeOthers, flag, others !== null)
      this.#shapeOthersAlways = setBit(this.#shapeOthersAlways, flag, othersAlways)
      const othersHide = setBit(this.#shapeOthersHide, flag, others?.hide === true)
      if (othersHide !== this.#shapeOthersHide) {
        this.#shapeOthersHide = othersHide
        this.hideVersion++
      }
      const hide = setBit(this.shapeHide, flag, style?.hide === true)
      if (hide !== this.shapeHide) {
        this.shapeHide = hide
        this.#hiddenShapes = countHidden(this.shapeMask, hide)
        this.hideVersion++
      }
    } else {
      this.nodeRaise = setBit(this.nodeRaise, flag, style?.raise === true)
      this.nodeAlways = setBit(this.nodeAlways, flag, always)
      this.#nodeOthers = setBit(this.#nodeOthers, flag, others !== null)
      this.#nodeOthersAlways = setBit(this.#nodeOthersAlways, flag, othersAlways)
      const othersHide = setBit(this.#nodeOthersHide, flag, others?.hide === true)
      if (othersHide !== this.#nodeOthersHide) {
        this.#nodeOthersHide = othersHide
        this.hideVersion++
      }
      const hide = setBit(this.nodeHide, flag, style?.hide === true)
      if (hide !== this.nodeHide) {
        this.nodeHide = hide
        this.#hiddenNodes = countHidden(this.nodeMask, hide)
        this.hideVersion++
      }
    }
    const flags =
      kind === 'nodes'
        ? this.labelFlags
        : kind === 'edges'
          ? this.edgeLabelFlags
          : this.shapeLabelFlags
    flags[bit] = labelWord(style?.label)
    flags[maxStates + bit] = labelWord(others?.label)
    this.tableVersion++
  }

  #countHiddenHalves(bits: number): number {
    if (this.halvesCount === 0 || bits === 0) return 0
    let count = 0
    for (let index = 0; index < this.edgeHalved.length; index++) {
      if (this.edgeHalved[index] !== 1) continue
      count += hiddenHalves(this.edgeNear[index] ?? 0, this.edgeFar[index] ?? 0, bits)
    }
    return count
  }

  copy(): StateBuffers {
    const copy = new StateBuffers()
    copy.numbers.set(this.numbers)
    copy.paint.set(this.paint)
    copy.labels.set(this.labels)
    copy.labelFlags.set(this.labelFlags)
    copy.edgeLabelFlags.set(this.edgeLabelFlags)
    copy.shapeLabelFlags.set(this.shapeLabelFlags)
    copy.nodeMask = this.nodeMask.slice()
    copy.edgeMask = this.edgeMask.slice()
    copy.shapeMask = this.shapeMask.slice()
    copy.edgeHalved = this.edgeHalved.slice()
    copy.edgeNear = this.edgeNear.slice()
    copy.edgeFar = this.edgeFar.slice()
    copy.halvesCount = this.halvesCount
    copy.edgeFlowBits = this.edgeFlowBits
    copy.nodeRaise = this.nodeRaise
    copy.edgeRaise = this.edgeRaise
    copy.shapeRaise = this.shapeRaise
    copy.nodeAlways = this.nodeAlways
    copy.edgeAlways = this.edgeAlways
    copy.shapeAlways = this.shapeAlways
    copy.nodeHide = this.nodeHide
    copy.edgeHide = this.edgeHide
    copy.shapeHide = this.shapeHide
    copy.active = this.active
    copy.#nodeOthers = this.#nodeOthers
    copy.#edgeOthers = this.#edgeOthers
    copy.#shapeOthers = this.#shapeOthers
    copy.#nodeOthersHide = this.#nodeOthersHide
    copy.#edgeOthersHide = this.#edgeOthersHide
    copy.#shapeOthersHide = this.#shapeOthersHide
    copy.#nodeOthersAlways = this.#nodeOthersAlways
    copy.#edgeOthersAlways = this.#edgeOthersAlways
    copy.#shapeOthersAlways = this.#shapeOthersAlways
    copy.#edgeOthersFlow = this.#edgeOthersFlow
    copy.#members.set(this.#members)
    copy.#hiddenNodes = this.#hiddenNodes
    copy.#hiddenEdges = this.#hiddenEdges
    copy.#hiddenShapes = this.#hiddenShapes
    copy.#hiddenHalves = this.#hiddenHalves
    copy.hideVersion = this.hideVersion
    copy.nodeBadgeBits = this.nodeBadgeBits
    copy.badgeVersion = this.badgeVersion
    copy.badgeStyleVersion = this.badgeStyleVersion
    copy.badgedNodes = new Set(this.badgedNodes)
    copy.#badgeSets = this.#badgeSets.slice()
    copy.#cornerBits.set(this.#cornerBits)
    copy.setHighlighted(
      [...this.highlightedNodes],
      [...this.highlightedEdges],
      [...this.highlightedShapes],
    )
    copy.setAlways([...this.alwaysNodes], [...this.alwaysEdges], [...this.alwaysShapes])
    return copy
  }

  raised(kind: StateKind): number {
    return kind === 'nodes' ? this.nodeRaise : kind === 'edges' ? this.edgeRaise : this.shapeRaise
  }

  always(kind: StateKind): number {
    return kind === 'nodes'
      ? this.nodeAlways
      : kind === 'edges'
        ? this.edgeAlways
        : this.shapeAlways
  }

  setHighlighted(
    nodes: readonly number[],
    edges: readonly number[],
    shapes: readonly number[] = this.highlightedShapes,
  ): void {
    this.highlightedNodes = nodes
    this.highlightedEdges = edges
    this.highlightedShapes = shapes
    this.highlightVersion++
  }

  setAlways(
    nodes: readonly number[],
    edges: readonly number[],
    shapes: readonly number[] = this.alwaysShapes,
  ): void {
    this.alwaysNodes = nodes
    this.alwaysEdges = edges
    this.alwaysShapes = shapes
    this.highlightVersion++
  }
}
