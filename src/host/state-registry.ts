import type { ElementRef, GraphChanges, GraphModel } from '../core/graph-model'
import type { StateBuffers, StateKind } from '../core/state-buffers'
import { builtInStates, isBuiltInState } from '../core/state-names'
import type { EdgeEnd, Key } from '../types'
import type { ElementKeys, ElementKeysInput } from './events'

interface Members {
  readonly nodes: Set<Key>
  readonly edges: Set<Key>
  readonly shapes: Set<Key>
}

export interface EdgeDisplay {
  indexOf(key: Key): number
  keysAt(index: number, end?: EdgeEnd): readonly Key[] | null
  halvedAt(index: number): boolean
}

export interface RegistryChanges {
  readonly selection: boolean
  readonly hovered: boolean
  readonly focused: boolean
}

export type LayerOf = (kind: StateKind, index: number) => number

export type RankOf = (
  kind: StateKind,
) => { readonly version: number; rankOf(index: number): number } | null

export interface FoldedHolders {
  folding(): boolean
  holder(index: number): number
}

const kinds: readonly StateKind[] = ['nodes', 'edges', 'shapes']
const elementKinds: readonly StateKind[] = ['nodes', 'edges']
const scanShare = 16
const noPartial: ReadonlySet<string> = new Set()

function members(): Members {
  return { nodes: new Set(), edges: new Set(), shapes: new Set() }
}

export class StateRegistry {
  readonly #model: GraphModel
  readonly #buffers: StateBuffers
  readonly #members = new Map<string, Members>()
  readonly #display: EdgeDisplay | null
  readonly #layerOf: LayerOf | null
  readonly #rankOf: RankOf | null
  readonly #folds: FoldedHolders | null
  readonly #carriers = new Set<number>()
  #names: readonly string[] = builtInStates
  #bits: readonly number[] = [0, 1, 2]
  #partial: ReadonlySet<string> = noPartial
  #partialStates = 0
  #highlightDirty = true
  #watched: readonly number[] = []
  #pending: Set<number> | null = null
  #shaped = false

  constructor(
    model: GraphModel,
    buffers: StateBuffers,
    display: EdgeDisplay | null = null,
    layerOf: LayerOf | null = null,
    rankOf: RankOf | null = null,
    folds: FoldedHolders | null = null,
  ) {
    this.#model = model
    this.#buffers = buffers
    this.#display = display
    this.#layerOf = layerOf
    this.#rankOf = rankOf
    this.#folds = folds
    for (const name of builtInStates) this.#members.set(name, members())
  }

  get names(): readonly string[] {
    return this.#names
  }

  get shaped(): boolean {
    return this.#shaped
  }

  setShaped(shaped: boolean): boolean {
    if (shaped === this.#shaped) return false
    if (!shaped)
      for (const name of this.#names) this.set(name, { ...this.members(name), shapes: [] })
    this.#shaped = shaped
    return true
  }

  #kinds(): readonly StateKind[] {
    return this.#shaped ? kinds : elementKinds
  }

  define(free: readonly string[], partial: ReadonlySet<string> = noPartial): boolean {
    const names = [...builtInStates, ...free]
    if (
      names.length === this.#names.length &&
      names.every((name, at) => name === this.#names[at]) &&
      partial.size === this.#partial.size &&
      [...partial].every((name) => this.#partial.has(name))
    ) {
      return false
    }
    for (const name of this.#members.keys()) {
      if (!names.includes(name)) this.#members.delete(name)
    }
    for (const name of names) if (!this.#members.has(name)) this.#members.set(name, members())
    this.#names = names
    this.#allocate(partial)
    this.#rebuild()
    return true
  }

  refresh(): void {
    this.#rebuild()
  }

  bit(name: string): number {
    const at = this.#names.indexOf(name)
    return at < 0 ? -1 : (this.#bits[at] ?? -1)
  }

  get bitCount(): number {
    return (this.#bits[this.#bits.length - 1] ?? 2) + 1
  }

  bitsOf(): readonly number[] {
    return this.#bits
  }

  #allocate(partial: ReadonlySet<string>): void {
    const bits: number[] = []
    let partialStates = 0
    let next = 0
    this.#names.forEach((name, at) => {
      const partialBit = !isBuiltInState(name) && partial.has(name)
      if (partialBit) next++
      const bit = next++
      bits[at] = bit
      if (partialBit) partialStates |= 1 << bit
    })
    this.#bits = bits
    this.#partial = partial
    this.#partialStates = partialStates
  }

  members(name: string): ElementKeys {
    const entry = this.#entry(name)
    return this.#shaped
      ? { nodes: [...entry.nodes], edges: [...entry.edges], shapes: [...entry.shapes] }
      : { nodes: [...entry.nodes], edges: [...entry.edges] }
  }

  has(name: string, kind: StateKind, key: Key): boolean {
    return this.#members.get(name)?.[kind].has(key) ?? false
  }

  set(name: string, input: ElementKeysInput): boolean {
    const entry = this.#entry(name)
    return this.#selecting(name, () => {
      let changed = false
      for (const kind of this.#kinds()) {
        const next = new Set(input[kind] ?? [])
        for (const key of [...entry[kind]]) {
          if (!next.has(key)) changed = this.#toggle(name, kind, key, false) || changed
        }
        for (const key of next) changed = this.#toggle(name, kind, key, true) || changed
      }
      return changed
    })
  }

  add(name: string, input: ElementKeysInput): boolean {
    this.#entry(name)
    return this.#selecting(name, () => {
      let changed = false
      for (const kind of this.#kinds()) {
        for (const key of input[kind] ?? [])
          changed = this.#toggle(name, kind, key, true) || changed
      }
      return changed
    })
  }

  remove(name: string, input: ElementKeysInput): boolean {
    this.#entry(name)
    return this.#selecting(name, () => {
      let changed = false
      for (const kind of this.#kinds()) {
        for (const key of input[kind] ?? [])
          changed = this.#toggle(name, kind, key, false) || changed
      }
      return changed
    })
  }

  refreshEdges(indices: readonly number[]): void {
    if (!this.#display || indices.length === 0) return
    this.#highlightDirty = true
    for (const index of indices) this.#writeEdge(index)
  }

  clear(name: string): boolean {
    return this.set(name, {})
  }

  apply(changes: GraphChanges): RegistryChanges {
    let selection = false
    let hovered = false
    let focused = false
    const forget = (kind: StateKind, removed: readonly ElementRef[]) => {
      for (const { key, index } of removed) {
        this.#setMask(kind, index, 0)
        if (kind === 'edges') this.#buffers.clearEdgeHalves(index)
        for (const name of builtInStates) {
          if (!this.#members.get(name)?.[kind].delete(key)) continue
          if (name === 'selected') selection = true
          if (name === 'hovered') hovered = true
          if (name === 'focused') focused = true
        }
      }
    }
    const learn = (kind: StateKind, added: readonly ElementRef[]) => {
      if (!this.#hasMembers(kind)) return
      for (const { key, index } of added) {
        if (kind === 'edges' && this.#display) this.#writeEdge(index)
        else this.#setMask(kind, index, this.#maskOf(kind, key))
      }
    }
    forget('nodes', changes.nodes.removed)
    forget('edges', changes.edges.removed)
    forget('shapes', changes.shapes.removed)
    learn('nodes', changes.nodes.added)
    learn('edges', changes.edges.added)
    learn('shapes', changes.shapes.added)
    this.#carry()
    return { selection, hovered, focused }
  }

  reorder(): void {
    this.#highlightDirty = true
  }

  takeHighlighted(): void {
    const buffers = this.#buffers
    const watched = [
      buffers.nodeRaise,
      buffers.edgeRaise,
      buffers.nodeAlways,
      buffers.edgeAlways,
      buffers.shapeRaise,
      buffers.shapeAlways,
    ]
    watched.push(this.#rankOf?.('nodes')?.version ?? -1)
    if (!this.#highlightDirty && watched.every((bits, at) => bits === this.#watched[at])) return
    this.#highlightDirty = false
    this.#watched = watched
    buffers.setHighlighted(
      this.#byLayer('nodes', this.#indicesWith('nodes', buffers.nodeRaise)),
      this.#byLayer('edges', this.#indicesWith('edges', buffers.edgeRaise)),
      this.#indicesWith('shapes', buffers.shapeRaise),
    )
    const nodes = this.#indicesWith('nodes', buffers.nodeAlways)
    const edges = this.#indicesWith('edges', buffers.edgeAlways)
    const shapes = this.#indicesWith('shapes', buffers.shapeAlways)
    const listed =
      buffers.alwaysNodes.length + buffers.alwaysEdges.length + buffers.alwaysShapes.length
    if (listed + nodes.length + edges.length + shapes.length > 0) {
      buffers.setAlways(nodes, edges, shapes)
    }
  }

  #masks(kind: StateKind): Uint32Array {
    const buffers = this.#buffers
    return kind === 'nodes'
      ? buffers.nodeMask
      : kind === 'edges'
        ? buffers.edgeMask
        : buffers.shapeMask
  }

  #indicesWith(kind: StateKind, bits: number): number[] {
    if (bits === 0) return []
    const masks = this.#masks(kind)
    let members = 0
    this.#names.forEach((name, at) => {
      const bit = this.#bits[at] ?? -1
      if (bit >= 0 && (bits & (1 << bit)) !== 0)
        members += this.#members.get(name)?.[kind].size ?? 0
    })
    const carried = kind === 'nodes' && (bits & 1) !== 0 ? this.#carriers : null
    if ((members + (carried?.size ?? 0)) * scanShare < masks.length) {
      const seen = new Set<number>()
      this.#names.forEach((name, at) => {
        const bit = this.#bits[at] ?? -1
        if (bit < 0 || (bits & (1 << bit)) === 0) return
        for (const key of this.#members.get(name)?.[kind] ?? []) {
          const index = this.#index(kind, key)
          if (index >= 0 && ((masks[index] ?? 0) & bits) !== 0) seen.add(index)
        }
      })
      if (carried) for (const index of carried) seen.add(index)
      return [...seen].sort((a, b) => a - b)
    }
    const found: number[] = []
    for (let index = 0; index < masks.length; index++) {
      if (((masks[index] ?? 0) & bits) !== 0) found.push(index)
    }
    return found
  }

  #byLayer(kind: StateKind, indices: number[]): number[] {
    const layerOf = this.#layerOf
    const ranked = this.#rankOf?.(kind) ?? null
    if ((!layerOf && !ranked) || indices.length < 2) return indices
    const layers = layerOf ? indices.map((index) => layerOf(kind, index)) : null
    const first = layers?.[0]
    if (!ranked && layers?.every((layer) => layer === first)) return indices
    const ranks = ranked ? indices.map((index) => ranked.rankOf(index)) : indices
    const order = indices.map((_, at) => at)
    order.sort(
      (a, b) => (layers?.[a] ?? 0) - (layers?.[b] ?? 0) || (ranks[a] ?? 0) - (ranks[b] ?? 0),
    )
    return order.map((at) => indices[at] ?? 0)
  }

  #entry(name: string): Members {
    const entry = this.#members.get(name)
    if (!entry) throw new Error(`graph: unknown state "${name}"`)
    return entry
  }

  #toggle(name: string, kind: StateKind, key: Key, on: boolean): boolean {
    const set = this.#entry(name)[kind]
    if (set.has(key) === on) return false
    if (on) set.add(key)
    else set.delete(key)
    if (kind === 'edges' && this.#display) {
      this.#writeEdgeKey(key)
      return true
    }
    const index = this.#index(kind, key)
    if (index >= 0) this.#setMask(kind, index, this.#maskOf(kind, key))
    return true
  }

  #writeEdgeKey(key: Key): void {
    const own = this.#model.edge(key)?.index ?? -1
    const shown = this.#display?.indexOf(key) ?? own
    if (own >= 0 && own !== shown) this.#setMask('edges', own, this.#maskOf('edges', key))
    if (shown < 0) return
    if (this.#pending) this.#pending.add(shown)
    else this.#writeEdge(shown)
  }

  #selecting(name: string, run: () => boolean): boolean {
    const changed = this.#batch(run)
    if (changed && name === 'selected') this.#carry()
    return changed
  }

  #carry(): void {
    const carriers = this.#carriers
    const folds = (this.#buffers.nodeHide & 1) === 0 && this.#folds?.folding() ? this.#folds : null
    if (!folds && carriers.size === 0) return
    const next = new Set<number>()
    if (folds) {
      for (const key of this.#members.get('selected')?.nodes ?? []) {
        const index = this.#model.node(key)?.index ?? -1
        if (index < 0) continue
        const holder = folds.holder(index)
        if (holder !== index) next.add(holder)
      }
    }
    for (const index of carriers) {
      if (next.has(index)) continue
      carriers.delete(index)
      this.#writeNode(index)
    }
    for (const index of next) {
      if (carriers.has(index)) continue
      carriers.add(index)
      this.#writeNode(index)
    }
  }

  #writeNode(index: number): void {
    const key = this.#model.nodeAt(index)?.key
    this.#setMask('nodes', index, key === undefined ? 0 : this.#maskOf('nodes', key))
  }

  #batch(run: () => boolean): boolean {
    if (!this.#display || this.#pending) return run()
    const pending = new Set<number>()
    this.#pending = pending
    try {
      return run()
    } finally {
      this.#pending = null
      for (const index of pending) this.#writeEdge(index)
    }
  }

  #writeEdge(index: number): void {
    const display = this.#display
    const keys = display?.keysAt(index)
    if (!keys) {
      this.#buffers.clearEdgeHalves(index)
      const key = this.#model.edgeAt(index)?.key
      if (key !== undefined) this.#setMask('edges', index, this.#maskOf('edges', key))
      return
    }
    this.#setMask('edges', index, this.#joined(keys))
    if (!display?.halvedAt(index)) {
      this.#buffers.clearEdgeHalves(index)
      return
    }
    this.#buffers.setEdgeHalves(
      index,
      this.#joined(display.keysAt(index, 'source') ?? []),
      this.#joined(display.keysAt(index, 'target') ?? []),
    )
  }

  #joined(keys: readonly Key[]): number {
    if (keys.length === 0) return 0
    let any = 0
    let all = -1
    for (const key of keys) {
      const mask = this.#maskOf('edges', key)
      any |= mask
      all &= mask
    }
    let extra = 0
    if (this.#partialStates !== 0) {
      let states = (any & ~all & this.#partialStates) >>> 0
      while (states !== 0) {
        const bit = 31 - Math.clz32(states & -states)
        states &= states - 1
        extra |= 1 << (bit - 1)
      }
    }
    const hide = this.#buffers.edgeHide
    return ((any & ~hide) | extra | (all & hide)) >>> 0
  }

  #index(kind: StateKind, key: Key): number {
    if (kind === 'edges' && this.#display) return this.#display.indexOf(key)
    const model = this.#model
    const record =
      kind === 'nodes' ? model.node(key) : kind === 'edges' ? model.edge(key) : model.shape(key)
    return record?.index ?? -1
  }

  #hasMembers(kind: StateKind): boolean {
    for (const entry of this.#members.values()) if (entry[kind].size > 0) return true
    return false
  }

  #maskOf(kind: StateKind, key: Key): number {
    let mask = 0
    this.#names.forEach((name, at) => {
      if (this.#members.get(name)?.[kind].has(key)) mask |= 1 << (this.#bits[at] ?? 0)
    })
    return mask >>> 0
  }

  #setMask(kind: StateKind, index: number, given: number): void {
    const mask =
      kind === 'nodes' && this.#carriers.size > 0 && this.#carriers.has(index) ? given | 1 : given
    const current = this.#masks(kind)
    const watched = this.#buffers.raised(kind) | this.#buffers.always(kind)
    if ((((current[index] ?? 0) ^ mask) & watched) !== 0) this.#highlightDirty = true
    if (kind === 'nodes') this.#buffers.setNode(index, mask)
    else if (kind === 'edges') this.#buffers.setEdge(index, mask)
    else this.#buffers.setShape(index, mask)
  }

  #rebuild(): void {
    for (const record of this.#model.nodes())
      this.#setMask('nodes', record.index, this.#maskOf('nodes', record.key))
    for (const record of this.#model.shapes())
      this.#setMask('shapes', record.index, this.#maskOf('shapes', record.key))
    this.#batch(() => {
      for (const record of this.#model.edges()) {
        if (this.#display) this.#writeEdgeKey(record.key)
        else this.#setMask('edges', record.index, this.#maskOf('edges', record.key))
      }
      return true
    })
  }
}
