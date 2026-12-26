import type { Key, KeyList, Layout, LayoutGraph } from '../types'
import { type Forest, gapOf, hangFrom, type Measures, measure, plant, settledShift } from './forest'
import { instant, isPlain, listed, movers } from './shared'

/** Options of `indentedTree`. */
export interface IndentedTreeOptions {
  /**
   * Top of the tree, a key or a list of keys, each with a tree of its own. A fixed root keeps its
   * place and its tree hangs from it. By default, each separate part of the graph has one root: the
   * only node no edge leads into, else the only node no edge leaves, else the node with the most
   * edges.
   */
  readonly root?: Key | KeyList | undefined
  /**
   * How far to the right of the left border of a node its children start, in world units. Defaults
   * to the largest diameter plus 16, blocks aside. The diameter of a box is the smaller of its
   * width and height.
   */
  readonly indent?: number | undefined
  /**
   * Gap between the borders of two neighboring rows, in world units. Defaults to 24 less the
   * largest diameter, blocks aside, and at least 8.
   */
  readonly nodeSpacing?: number | undefined
}

function stack(
  graph: LayoutGraph,
  { roots, walk, children, first, count }: Forest,
  { halfWidth, halfHeight, largest, held }: Measures,
  options: IndentedTreeOptions,
): Float64Array {
  const indent = gapOf(options.indent, largest + 16)
  const gap = gapOf(options.nodeSpacing, Math.max(8, 24 - largest))
  const wide = Math.max(gap, held)
  const drawn = new Float64Array(graph.capacity * 2)
  const waiting = new Int32Array(walk.reached)
  let left = 0
  for (let at = roots.length - 1; at >= 0; at--) waiting[left++] = roots[at] ?? 0
  let row = 0
  let above = -1
  while (left > 0) {
    const node = waiting[--left] ?? 0
    if (above >= 0) row += isPlain(graph, above) && isPlain(graph, node) ? gap : wide
    above = node
    drawn[node * 2] = (walk.level[node] ?? 0) * indent + (halfWidth[node] ?? 0)
    drawn[node * 2 + 1] = row + (halfHeight[node] ?? 0)
    row += (halfHeight[node] ?? 0) * 2
    const from = first[node] ?? 0
    for (let at = from + (count[node] ?? 0) - 1; at >= from; at--) {
      waiting[left++] = children[at] ?? 0
    }
  }
  return drawn
}

/**
 * A layout that draws a tree as an indented list, like the folders of a file browser: one node per
 * row, each one right above its branch, and its children further to the right, in the order of
 * their edges. Pair it with `elbowRouting` to draw the lines. In a graph that is not a tree, each
 * node hangs from the first one that reaches it from the root. It ends at once, and nodes glide to
 * their place. When nodes arrive, the rows part to make room for them.
 */
export function indentedTree(options: IndentedTreeOptions = {}): Layout {
  const root = listed(options.root)
  return instant(
    'indentedTree',
    { ...options, root },
    (graph) => {
      const xy = Float32Array.from(graph.xy)
      const indices = movers(graph)
      if (indices.length === 0) return xy
      const forest = plant(graph, indices, root)
      const drawn = stack(graph, forest, measure(graph), options)
      const [dx, dy] = hangFrom(graph, forest, drawn) ? [0, 0] : settledShift(graph, indices, drawn)
      for (const index of indices) {
        xy[index * 2] = (drawn[index * 2] ?? 0) + dx
        xy[index * 2 + 1] = (drawn[index * 2 + 1] ?? 0) + dy
      }
      return xy
    },
    'sized',
  )
}
