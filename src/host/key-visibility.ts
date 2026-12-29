import { compileEdgeMark, compileNodeMark, type Read } from '../core/compile-mark'
import type { HideFilter, StateKind } from '../core/state-buffers'
import { freeStateNames } from '../core/state-names'
import { type TimeFilter, TimeSpans } from '../core/time-range'
import type { Key } from '../types'
import type { GraphCore } from './graph-instance'
import type { GraphInternals } from './internals'

export class KeyVisibility {
  readonly #graph: GraphCore
  readonly #internals: GraphInternals
  readonly #time: TimeFilter | null
  readonly #hide: HideFilter | null
  readonly #layers: ReadonlySet<string>
  readonly #spans = new TimeSpans()
  readonly #nodes = new Map<Key, boolean>()
  readonly #members = new Map<string, ReadonlySet<Key>>()
  readonly #names: readonly string[]
  readonly #bits: readonly number[]

  constructor(graph: GraphCore, internals: GraphInternals) {
    this.#graph = graph
    this.#internals = internals
    const sight = internals.sight()
    this.#time = sight.time
    this.#hide = sight.hide
    this.#layers = new Set(graph.layers.hidden())
    this.#names = [
      'selected',
      'hovered',
      'focused',
      ...freeStateNames(internals.definition().states),
    ]
    this.#bits = internals.stateBits()
  }

  node(key: Key): boolean {
    let seen = this.#nodes.get(key)
    if (seen === undefined) {
      const record = this.#internals.record('nodes', key)
      seen =
        record !== null &&
        this.#own(
          'nodes',
          key,
          record.datum,
          record.mark.options.layer,
          compileNodeMark(record.mark).time,
        )
      this.#nodes.set(key, seen)
    }
    return seen
  }

  edge(key: Key, source: Key, target: Key): boolean {
    const record = this.#internals.record('edges', key)
    return (
      record !== null &&
      this.#own(
        'edges',
        key,
        record.datum,
        record.mark.options.layer,
        compileEdgeMark(record.mark).time,
      ) &&
      this.node(source) &&
      this.node(target)
    )
  }

  #own(kind: StateKind, key: Key, datum: unknown, layer: unknown, time: Read | null): boolean {
    if (typeof layer === 'string' && this.#layers.has(layer)) return false
    if (this.#time !== null && time !== null) {
      this.#spans.read(0, time(datum))
      if (!this.#spans.shown(0, this.#time)) return false
    }
    const hide = this.#hide
    if (hide === null) return true
    const own = kind === 'nodes' ? hide.nodes : hide.edges
    const others = kind === 'nodes' ? hide.otherNodes : hide.otherEdges
    const mask = this.#mask(kind, key, own | others)
    return (mask & own) === 0 && (~mask & others) === 0
  }

  #mask(kind: StateKind, key: Key, bits: number): number {
    let mask = 0
    const bitsOf = this.#bits
    this.#names.forEach((name, at) => {
      const bit = bitsOf[at] ?? 0
      if ((bits & (1 << bit)) !== 0 && this.#keys(kind, name).has(key)) mask |= 1 << bit
    })
    return mask
  }

  #keys(kind: StateKind, name: string): ReadonlySet<Key> {
    const id = `${kind}:${name}`
    let keys = this.#members.get(id)
    if (keys) return keys
    const graph = this.#graph
    const state = graph.store.state
    const kindOf = kind === 'nodes' ? 'node' : 'edge'
    const one = (target: { readonly kind: string; readonly key: Key } | null) =>
      target?.kind === kindOf ? [target.key] : []
    const list =
      name === 'selected'
        ? graph.selection.get()[kind as 'nodes' | 'edges']
        : name === 'hovered'
          ? one(state.hovered)
          : name === 'focused'
            ? one(state.focused)
            : graph.states.get(name as never)[kind as 'nodes' | 'edges']
    keys = new Set(list)
    this.#members.set(id, keys)
    return keys
  }
}
