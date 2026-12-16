import { compileEdgeMark, compileNodeMark, type Read } from '../core/compile-mark'
import type { HideFilter, StateKind } from '../core/state-buffers'
import { freeStateNames } from '../core/state-names'
import { type TimeFilter, TimeSpans } from '../core/time-range'
import type { GraphCore } from '../host/graph-instance'
import { type GraphInternals, internalsOf } from '../host/internals'
import type { Key, KeyList, Mark, NodeDatum } from '../types'

/**
 * Nodes kept around the given keys, linked to them by an edge: `'none'` keeps none, `'nodes'` keeps
 * each node of the data, `'groups'` keeps the node drawn for it, the outermost folded group that
 * holds it, or the node itself.
 */
export type OutsideNodes = 'none' | 'nodes' | 'groups'

/** Options of `subgraphOf`. */
export interface SubgraphOptions {
  /**
   * Nodes kept outside the given keys, linked to them: `'none'`, `'nodes'` or `'groups'`.
   * @default 'groups'
   */
  readonly outside?: OutsideNodes | undefined
  /**
   * Gives the key that stands for an outside node of the data, such as the key of a zoom group,
   * or `undefined` to keep the key that `outside` gives. Not called with `outside: 'none'`.
   */
  readonly outsideOf?: ((key: Key) => Key | undefined) | undefined
  /**
   * Most outside nodes kept, those with the most links first. `Infinity` keeps them all. The
   * nodes of the given keys are never limited.
   * @default 50
   */
  readonly limit?: number | undefined
  /**
   * Leaves out the nodes and edges that the time window, the hidden layers or a state with `hide`
   * keep from drawing, and the edges of such nodes, an outside node included. The zoom and folding
   * never leave anything out: the members of a folded group are read from the data.
   * @default true
   */
  readonly filtered?: boolean | undefined
}

/** A node of a subgraph. `T` is the type of its datum. */
export interface SubgraphNode<T = unknown> {
  /** Key of the node in the graph, the same as on screen and in the selection. */
  readonly key: Key
  /**
   * Item of the node, as `graph.datumOf` gives it: a `NodeGroup` for a group made by `groups()`,
   * `undefined` for a key from `outsideOf` that no node has.
   */
  readonly datum: T | undefined
  /** `true` for a node outside the given keys, linked to them. */
  readonly outside: boolean
  /**
   * Nodes of the data it stands for: 1 for a node, the nodes a group holds at any depth, and for
   * a key from `outsideOf` that is not a group, the outside nodes it stands for in this subgraph.
   */
  readonly count: number
  /** Edges of the data between it and the nodes inside, for an outside node; 0 inside. */
  readonly links: number
}

/**
 * An edge of a subgraph: an edge of the data between two nodes inside, or the edges between a node
 * inside and an outside node, merged into one.
 */
export interface SubgraphEdge {
  /** Key of the edge of the data, or of the merged edges, which never meets a key of the data. */
  readonly key: Key
  /** Key of the source: that of the edge, or the inside node of merged edges. */
  readonly source: Key
  /** Key of the target: that of the edge, or the outside node of merged edges. */
  readonly target: Key
  /** Number of edges of the data it stands for. */
  readonly count: number
  /** Keys of the edges of the data it stands for. */
  readonly keys: readonly Key[]
}

/** Nodes and edges read by `subgraphOf`, in new arrays. `T` is the type of the node items. */
export interface Subgraph<T = unknown> {
  /** The nodes inside, in the order of the keys and of the groups, then the outside nodes kept. */
  readonly nodes: readonly SubgraphNode<T>[]
  /** The edges between nodes inside, then the merged edges to the outside nodes kept. */
  readonly edges: readonly SubgraphEdge[]
  /** Outside nodes left out by `limit`. */
  readonly more: number
}

const caller = 'subgraphOf'
const outsides: readonly OutsideNodes[] = ['none', 'nodes', 'groups']
const merged = '\uE002'

function tagged(value: Key): string {
  return typeof value === 'number' ? `n${value}` : `s${value}`
}

class Visibility {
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

function limitOf(value: number | undefined): number {
  if (value === undefined) return 50
  if (typeof value !== 'number' || Number.isNaN(value) || value < 0) {
    throw new RangeError(`${caller}: limit must be 0 or more`)
  }
  return Math.floor(value)
}

interface Outside {
  readonly key: Key
  readonly first: number
  links: number
  linked: Set<Key> | null
}

interface Merge {
  readonly source: Key
  readonly target: Key
  readonly keys: Key[]
}

/**
 * Reads the nodes of `keys` and the edges between them, and the nodes linked to them outside with
 * their edges merged by pair, as plain data for the marks of another graph, such as a preview.
 * A group stands for the nodes it holds at any depth, folded or not, and the group node itself is
 * left out; members hidden in a folded group are read from the data. The keys are those of `graph`,
 * so a selection made in the other graph applies to `graph` as it is. Unknown keys are ignored.
 * Call it outside a React render: it applies pending data changes, which notifies the store.
 * Throws a `TypeError` for an unknown `outside`, and a `RangeError` for a `limit` below 0 or NaN.
 */
export function subgraphOf<S extends string, M extends Mark>(
  graph: GraphCore<S, M>,
  keys: KeyList,
  options: SubgraphOptions = {},
): Subgraph<NodeDatum<M>> {
  const outside = options.outside ?? 'groups'
  if (!outsides.includes(outside)) {
    throw new TypeError(`${caller}: outside must be 'none', 'nodes' or 'groups'`)
  }
  const limit = limitOf(options.limit)
  const core = graph as unknown as GraphCore
  const internals = internalsOf(graph, caller)
  const inside: Key[] = []
  const known = new Set<Key>()
  const stack = [...keys].reverse()
  while (stack.length > 0) {
    const key = stack.pop() as Key
    if (known.has(key)) continue
    known.add(key)
    const children = core.groups.children(key)
    if (children.length > 0) {
      for (let at = children.length - 1; at >= 0; at--) stack.push(children[at] as Key)
    } else if (internals.record('nodes', key) !== null) inside.push(key)
  }
  const sight = options.filtered === false ? null : new Visibility(core, internals)
  const members = new Set<Key>()
  for (const key of inside) if (!sight || sight.node(key)) members.add(key)
  const shown = new Map<Key, Key>()
  const standFor = (key: Key): Key => {
    let stand = shown.get(key)
    if (stand !== undefined) return stand
    stand = options.outsideOf?.(key)
    if (stand === undefined) {
      stand = key
      if (outside === 'groups') {
        for (let at = core.groups.parent(key); at !== undefined; at = core.groups.parent(at)) {
          if (core.groups.isFolded(at)) stand = at
        }
      }
    }
    shown.set(key, stand)
    return stand
  }
  const edges: SubgraphEdge[] = []
  const merges = new Map<string, Merge>()
  const found = new Map<Key, Outside>()
  const done = new Set<Key>()
  for (const key of members) {
    for (const edge of core.edgesOf(key)) {
      if (done.has(edge)) continue
      done.add(edge)
      const record = internals.record('edges', edge)
      if (!record) continue
      const { source, target } = record
      const fromInside = members.has(source)
      const toInside = members.has(target)
      if (fromInside && toInside) {
        if (!sight || sight.edge(edge, source, target)) {
          edges.push({ key: edge, source, target, count: 1, keys: [edge] })
        }
        continue
      }
      if (outside === 'none') continue
      const other = fromInside ? target : source
      if (known.has(other) && !members.has(other)) continue
      if (sight && !sight.edge(edge, source, target)) continue
      const stand = standFor(other)
      if (members.has(stand) || known.has(stand)) continue
      if (sight && internals.record('nodes', stand) !== null && !sight.node(stand)) continue
      const own = fromInside ? source : target
      let entry = found.get(stand)
      if (!entry) {
        entry = { key: stand, first: found.size, links: 0, linked: null }
        found.set(stand, entry)
      }
      entry.links++
      if (stand !== other) {
        entry.linked ??= new Set()
        entry.linked.add(other)
      }
      const id = `${merged}${tagged(own)}${merged}${tagged(stand)}`
      let merge = merges.get(id)
      if (!merge) {
        merge = { source: own, target: stand, keys: [] }
        merges.set(id, merge)
      }
      merge.keys.push(edge)
    }
  }
  const ranked = [...found.values()].sort((a, b) => b.links - a.links || a.first - b.first)
  const kept = new Set(ranked.slice(0, limit).map((entry) => entry.key))
  const nodes: SubgraphNode<NodeDatum<M>>[] = []
  for (const key of members) {
    nodes.push({
      key,
      datum: core.datumOf({ kind: 'node', key }) as NodeDatum<M>,
      outside: false,
      count: 1,
      links: 0,
    })
  }
  for (const entry of ranked) {
    if (!kept.has(entry.key)) continue
    const key = entry.key
    const isNode = internals.record('nodes', key) !== null
    const held = isNode ? leaves(core, key) : 0
    const count = held > 1 ? held : (entry.linked?.size ?? 1)
    nodes.push({
      key,
      datum: (isNode ? core.datumOf({ kind: 'node', key }) : undefined) as NodeDatum<M>,
      outside: true,
      count,
      links: entry.links,
    })
  }
  for (const [id, merge] of merges) {
    if (!kept.has(merge.target)) continue
    edges.push({
      key: id,
      source: merge.source,
      target: merge.target,
      count: merge.keys.length,
      keys: merge.keys,
    })
  }
  return { nodes, edges, more: ranked.length - kept.size }
}

function leaves(graph: GraphCore, key: Key): number {
  let count = 0
  const stack: Key[] = [key]
  while (stack.length > 0) {
    const children = graph.groups.children(stack.pop() as Key)
    if (children.length === 0) count++
    else for (const child of children) stack.push(child)
  }
  return count
}
