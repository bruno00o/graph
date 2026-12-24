import { groupGap } from '../core/group-separation'
import type { Key, KeyList, Layout, LayoutGraph } from '../types'
import { shelve } from './layers/pack'
import { centroid, instant, isPlain, movers, rootKeys } from './shared'
import { type Branches, Tidy } from './tidy'
import { emptyWalk, type Links, linksOf, type Walk, walkFrom } from './walk'

/** Where the branches of a tree grow. `'down'` puts the root at the top, `'right'` at the left. */
export type TreeDirection = 'down' | 'up' | 'right' | 'left'

/** Options of `tree`. */
export interface TreeOptions {
  /**
   * Where the branches grow: `'down'` puts the root at the top, `'right'` at the left.
   * @default 'down'
   */
  readonly direction?: TreeDirection | undefined
  /**
   * Top of the tree, a key or a list of keys, each with a tree of its own. A fixed root keeps its
   * place and its tree hangs from it. By default, each separate part of the graph has one root: the
   * only node no edge leads into, else the only node no edge leaves, else the node with the most
   * edges.
   */
  readonly root?: Key | KeyList | undefined
  /**
   * Whether the branches of a root grow on both sides of it, as in a mind map: the first ones in
   * `direction`, the others the opposite way, so that both sides take about the same room.
   * @default false
   */
  readonly bothSides?: boolean | undefined
  /**
   * Gap between two layers, from the borders of their largest nodes, in world units. Defaults to
   * twice the largest diameter, blocks aside, and at least that diameter plus 24. The diameter of a
   * box is the smaller of its width and height.
   */
  readonly layerSpacing?: number | undefined
  /**
   * Gap between the borders of two neighboring nodes of a layer, in world units. Defaults to the
   * largest diameter, blocks aside, and at least 8.
   */
  readonly nodeSpacing?: number | undefined
}

interface Sizes {
  readonly across: Float64Array
  readonly along: Float64Array
  readonly nodeSpacing: number
  readonly layerSpacing: number
  readonly apart: (a: number, b: number) => number
}

interface Forest extends Branches {
  readonly roots: readonly number[]
  readonly walk: Walk
}

function gapOf(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) && value >= 0 ? value : fallback
}

function sizesOf(graph: LayoutGraph, options: TreeOptions, sideways: boolean): Sizes {
  const { capacity, extents, radius } = graph
  const across = new Float64Array(capacity)
  const along = new Float64Array(capacity)
  let largest = 0
  let held = 0
  for (let index = 0; index < capacity; index++) {
    if (graph.alive[index] !== 1) continue
    const own = Math.max(0, radius[index] ?? 0)
    const halfWidth = extents ? Math.max(0, extents[index * 2] ?? 0) : own
    const halfHeight = extents ? Math.max(0, extents[index * 2 + 1] ?? 0) : own
    across[index] = sideways ? halfHeight : halfWidth
    along[index] = sideways ? halfWidth : halfHeight
    if (!isPlain(graph, index)) held = groupGap
    else if (graph.movable[index] === 1) {
      largest = Math.max(largest, Math.min(halfWidth, halfHeight) * 2)
    }
  }
  const nodeSpacing = gapOf(options.nodeSpacing, Math.max(largest, 8))
  const wide = Math.max(nodeSpacing, held)
  return {
    across,
    along,
    nodeSpacing,
    layerSpacing: Math.max(gapOf(options.layerSpacing, Math.max(largest * 2, largest + 24)), held),
    apart: (a, b) =>
      (across[a] ?? 0) +
      (across[b] ?? 0) +
      (held === 0 || (isPlain(graph, a) && isPlain(graph, b)) ? nodeSpacing : wide),
  }
}

function givenRoots(graph: LayoutGraph, root: TreeOptions['root']): number[] {
  const wanted = new Map<Key, number>()
  for (const key of rootKeys(root)) if (!wanted.has(key)) wanted.set(key, wanted.size)
  if (wanted.size === 0) return []
  const found: { readonly index: number; readonly rank: number }[] = []
  for (let index = 0; index < graph.capacity; index++) {
    if (graph.alive[index] !== 1) continue
    const key = graph.keys[index]
    let rank = key === undefined ? undefined : wanted.get(key)
    if (rank === undefined && !isPlain(graph, index)) {
      for (const inner of graph.blocks?.keys(index) ?? []) {
        const own = wanted.get(inner)
        if (own !== undefined && (rank === undefined || own < rank)) rank = own
      }
    }
    if (rank !== undefined) found.push({ index, rank })
  }
  return found.sort((a, b) => a.rank - b.rank || a.index - b.index).map(({ index }) => index)
}

function holds(graph: LayoutGraph, root: number, { offsets, neighbors }: Links): boolean {
  if (graph.movable[root] === 1) return true
  for (let at = offsets[root] ?? 0; at < (offsets[root + 1] ?? 0); at++) {
    if (graph.movable[neighbors[at] ?? 0] === 1) return true
  }
  return false
}

function flowsOf(graph: LayoutGraph): readonly [Uint32Array, Uint32Array] {
  const incoming = new Uint32Array(graph.capacity)
  const outgoing = new Uint32Array(graph.capacity)
  for (let at = 0; at + 1 < graph.edges.length; at += 2) {
    const source = graph.edges[at] ?? 0
    const target = graph.edges[at + 1] ?? 0
    if (graph.movable[source] !== 1 || graph.movable[target] !== 1) continue
    outgoing[source] = (outgoing[source] ?? 0) + 1
    incoming[target] = (incoming[target] ?? 0) + 1
  }
  return [incoming, outgoing]
}

function ownRoot(
  graph: LayoutGraph,
  start: number,
  links: Links,
  walk: Walk,
  incoming: Uint32Array,
  outgoing: Uint32Array,
): number {
  walk.reached = 0
  walkFrom(graph, [start], links, walk)
  let first = -1
  let firsts = 0
  let last = -1
  let lasts = 0
  let busiest = start
  let most = -1
  for (let at = 0; at < walk.reached; at++) {
    const node = walk.order[at] ?? 0
    const into = incoming[node] ?? 0
    const out = outgoing[node] ?? 0
    if (into === 0) {
      first = node
      firsts++
    }
    if (out === 0) {
      last = node
      lasts++
    }
    if (into + out > most || (into + out === most && node < busiest)) {
      most = into + out
      busiest = node
    }
  }
  return firsts === 1 ? first : lasts === 1 ? last : busiest
}

function plant(graph: LayoutGraph, indices: readonly number[], root: TreeOptions['root']): Forest {
  const { capacity } = graph
  const links = linksOf(graph)
  const walk = emptyWalk(capacity)
  const roots = givenRoots(graph, root).filter((index) => holds(graph, index, links))
  walkFrom(graph, roots, links, walk)
  const left = indices.filter((index) => (walk.level[index] ?? -1) < 0)
  if (left.length > 0) {
    const [incoming, outgoing] = flowsOf(graph)
    const scout = emptyWalk(capacity)
    for (const index of left) {
      if ((walk.level[index] ?? -1) >= 0) continue
      const own = ownRoot(graph, index, links, scout, incoming, outgoing)
      walkFrom(graph, [own], links, walk)
      roots.push(own)
    }
  }
  const first = new Int32Array(capacity)
  const count = new Int32Array(capacity)
  for (let at = 0; at < walk.reached; at++) {
    const parent = walk.parent[walk.order[at] ?? 0] ?? -1
    if (parent < 0) continue
    if (count[parent] === 0) first[parent] = at
    count[parent] = (count[parent] ?? 0) + 1
  }
  return { roots, walk, parent: walk.parent, children: walk.order.slice(), first, count }
}

function roomOf({ walk, first, count, children }: Forest, sizes: Sizes): Float64Array {
  const room = new Float64Array(walk.order.length)
  for (let at = walk.reached - 1; at >= 0; at--) {
    const node = walk.order[at] ?? 0
    let inside = 0
    const from = first[node] ?? 0
    for (let k = from; k < from + (count[node] ?? 0); k++) inside += room[children[k] ?? 0] ?? 0
    room[node] = Math.max(inside, (sizes.across[node] ?? 0) * 2 + sizes.nodeSpacing)
  }
  return room
}

function split(
  graph: LayoutGraph,
  forest: Forest,
  sizes: Sizes,
  sideways: boolean,
  sign: number,
): Uint8Array {
  const back = new Uint8Array(graph.capacity)
  const room = roomOf(forest, sizes)
  const { children, first, count } = forest
  const axis = sideways ? 0 : 1
  const { placed } = graph
  for (const root of forest.roots) {
    const from = first[root] ?? 0
    const to = from + (count[root] ?? 0)
    const own = children.slice(from, to)
    const middle = placed?.[root * 2 + axis] ?? Number.NaN
    if (Number.isNaN(middle)) {
      let total = 0
      for (const child of own) total += room[child] ?? 0
      let before = 0
      let best = total
      let cut = own.length
      for (let at = 0; at < own.length; at++) {
        before += room[own[at] ?? 0] ?? 0
        const uneven = Math.abs(total - 2 * before)
        if (uneven <= best) {
          best = uneven
          cut = at + 1
        }
      }
      for (let at = cut; at < own.length; at++) back[own[at] ?? 0] = 1
    } else {
      const taken = [0, 0]
      const fresh: number[] = []
      for (const child of own) {
        const place = placed?.[child * 2 + axis] ?? Number.NaN
        if (Number.isNaN(place)) {
          fresh.push(child)
          continue
        }
        const side = (place - middle) * sign < 0 ? 1 : 0
        back[child] = side
        taken[side] = (taken[side] ?? 0) + (room[child] ?? 0)
      }
      for (const child of fresh) {
        const side = (taken[1] ?? 0) < (taken[0] ?? 0) ? 1 : 0
        back[child] = side
        taken[side] = (taken[side] ?? 0) + (room[child] ?? 0)
      }
    }
    let at = from
    for (const side of [0, 1]) {
      for (const child of own) if (back[child] === side) children[at++] = child
    }
  }
  return back
}

function draw(forest: Forest, sizes: Sizes, back: Uint8Array | null): Float64Array {
  const { walk, parent, children, first, count, roots } = forest
  const { level, order, reached } = walk
  const capacity = order.length
  const tidy = new Tidy(forest, sizes.apart)
  const drawn = new Float64Array(capacity * 2)
  const turn = new Float64Array(capacity)
  const turnBack = new Float64Array(capacity)
  const owner = new Int32Array(capacity)
  for (let at = reached - 1; at >= 0; at--) {
    const node = order[at] ?? 0
    const from = first[node] ?? 0
    const to = from + (count[node] ?? 0)
    if ((level[node] ?? 0) > 0) {
      tidy.middle[node] = tidy.settle(from, to)
      continue
    }
    let cut = to
    while (back && cut > from && back[children[cut - 1] ?? 0] === 1) cut--
    turn[node] = -tidy.settle(from, cut)
    turnBack[node] = -tidy.settle(cut, to)
  }
  const layers = roots.map((): [number[], number[]] => [[], []])
  roots.forEach((root, tree) => {
    owner[root] = tree
  })
  for (let at = 0; at < reached; at++) {
    const node = order[at] ?? 0
    const above = parent[node] ?? -1
    if (above < 0) continue
    const depth = level[node] ?? 0
    const tree = owner[above] ?? 0
    owner[node] = tree
    if (back && depth > 1) back[node] = back[above] ?? 0
    const side = back?.[node] === 1 ? 1 : 0
    const sum = (depth === 1 && side === 1 ? turnBack[above] : turn[above]) ?? 0
    drawn[node * 2] = (tidy.prelim[node] ?? 0) + sum
    turn[node] = (tidy.mod[node] ?? 0) + sum
    const layer = layers[tree]?.[side]
    if (layer) layer[depth - 1] = Math.max(layer[depth - 1] ?? 0, (sizes.along[node] ?? 0) * 2)
  }
  roots.forEach((root, tree) => {
    for (const layer of layers[tree] ?? []) {
      let start = (sizes.along[root] ?? 0) + sizes.layerSpacing
      layer.forEach((thick, depth) => {
        layer[depth] = start
        start += thick + sizes.layerSpacing
      })
    }
  })
  for (let at = 0; at < reached; at++) {
    const node = order[at] ?? 0
    const depth = level[node] ?? 0
    if (depth === 0) continue
    const side = back?.[node] === 1 ? 1 : 0
    const start = layers[owner[node] ?? 0]?.[side][depth - 1] ?? 0
    drawn[node * 2 + 1] = (start + (sizes.along[node] ?? 0)) * (side === 1 ? -1 : 1)
  }
  gather(forest, sizes, owner, drawn)
  return drawn
}

function gather(forest: Forest, sizes: Sizes, owner: Int32Array, drawn: Float64Array): void {
  const { order, reached } = forest.walk
  const trees = forest.roots.length
  const left = new Float64Array(trees).fill(Number.POSITIVE_INFINITY)
  const right = new Float64Array(trees).fill(Number.NEGATIVE_INFINITY)
  const top = new Float64Array(trees).fill(Number.POSITIVE_INFINITY)
  const bottom = new Float64Array(trees).fill(Number.NEGATIVE_INFINITY)
  for (let at = 0; at < reached; at++) {
    const node = order[at] ?? 0
    const tree = owner[node] ?? 0
    const x = drawn[node * 2] ?? 0
    const y = drawn[node * 2 + 1] ?? 0
    const halfAcross = sizes.across[node] ?? 0
    const halfAlong = sizes.along[node] ?? 0
    left[tree] = Math.min(left[tree] ?? 0, x - halfAcross)
    right[tree] = Math.max(right[tree] ?? 0, x + halfAcross)
    top[tree] = Math.min(top[tree] ?? 0, y - halfAlong)
    bottom[tree] = Math.max(bottom[tree] ?? 0, y + halfAlong)
  }
  const { across, along } = shelve(
    Array.from({ length: trees }, (_, tree) => tree),
    {
      left,
      width: right.map((end, tree) => end - (left[tree] ?? 0)),
      size: new Int32Array(trees),
    },
    {
      height: bottom.map((end, tree) => end - (top[tree] ?? 0)),
      lead: top.map((start) => -start),
    },
    sizes.layerSpacing,
  )
  for (let at = 0; at < reached; at++) {
    const node = order[at] ?? 0
    const tree = owner[node] ?? 0
    drawn[node * 2] = (drawn[node * 2] ?? 0) + (across[tree] ?? 0)
    drawn[node * 2 + 1] = (drawn[node * 2 + 1] ?? 0) + (along[tree] ?? 0)
  }
}

function median(values: number[]): number {
  values.sort((a, b) => a - b)
  return values[(values.length - 1) >> 1] ?? 0
}

function settledShift(
  graph: LayoutGraph,
  indices: readonly number[],
  drawn: Float64Array,
): readonly [number, number] {
  const { placed } = graph
  if (placed) {
    const known = indices.filter((index) => !Number.isNaN(placed[index * 2] ?? Number.NaN))
    if (known.length > 0) {
      const moves = (axis: number) =>
        median(known.map((i) => (placed[i * 2 + axis] ?? 0) - (drawn[i * 2 + axis] ?? 0)))
      return [moves(0), moves(1)]
    }
  }
  const [x, y] = centroid(graph, indices)
  let sumX = 0
  let sumY = 0
  for (const index of indices) {
    sumX += drawn[index * 2] ?? 0
    sumY += drawn[index * 2 + 1] ?? 0
  }
  return [x - sumX / indices.length, y - sumY / indices.length]
}

function hangFrom(graph: LayoutGraph, { roots, walk }: Forest, drawn: Float64Array): boolean {
  const fixed = roots.filter((root) => graph.movable[root] !== 1)
  const main = fixed[0]
  if (main === undefined) return false
  const shiftOf = (root: number): readonly [number, number] => [
    (graph.xy[root * 2] ?? 0) - (drawn[root * 2] ?? 0),
    (graph.xy[root * 2 + 1] ?? 0) - (drawn[root * 2 + 1] ?? 0),
  ]
  const shifts = new Map(fixed.map((root) => [root, shiftOf(root)] as const))
  const common = shiftOf(main)
  const top = new Int32Array(graph.capacity)
  for (let at = 0; at < walk.reached; at++) {
    const node = walk.order[at] ?? 0
    const parent = walk.parent[node] ?? -1
    top[node] = parent < 0 ? node : (top[parent] ?? 0)
    const [dx, dy] = shifts.get(top[node] ?? 0) ?? common
    drawn[node * 2] = (drawn[node * 2] ?? 0) + dx
    drawn[node * 2 + 1] = (drawn[node * 2 + 1] ?? 0) + dy
  }
  return true
}

/**
 * A layout that draws a tree: each node sits centered over its children, in the order of their
 * edges, one layer further from the root. In a graph that is not a tree, each node hangs from the
 * first one that reaches it from the root, and the other edges take no room. It ends at once, and
 * nodes glide to their place. When nodes arrive, the new drawing stays as close as it can to
 * where the old one was.
 */
export function tree(options: TreeOptions = {}): Layout {
  return instant(
    'tree',
    options,
    (graph) => {
      const xy = Float32Array.from(graph.xy)
      const indices = movers(graph)
      if (indices.length === 0) return xy
      const direction = options.direction ?? 'down'
      const sideways = direction === 'right' || direction === 'left'
      const sign = direction === 'up' || direction === 'left' ? -1 : 1
      const sizes = sizesOf(graph, options, sideways)
      const forest = plant(graph, indices, options.root)
      const back = options.bothSides ? split(graph, forest, sizes, sideways, sign) : null
      const drawn = draw(forest, sizes, back)
      for (let index = 0; index < graph.capacity; index++) {
        const across = drawn[index * 2] ?? 0
        const along = (drawn[index * 2 + 1] ?? 0) * sign
        drawn[index * 2] = sideways ? along : across
        drawn[index * 2 + 1] = sideways ? across : along
      }
      const [dx, dy] = hangFrom(graph, forest, drawn) ? [0, 0] : settledShift(graph, indices, drawn)
      for (const index of indices) {
        xy[index * 2] = (drawn[index * 2] ?? 0) + dx
        xy[index * 2 + 1] = (drawn[index * 2 + 1] ?? 0) + dy
      }
      return xy
    },
    'sized',
    'flip',
  )
}
