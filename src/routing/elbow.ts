import type { BundleListener, BundlePaths, EdgeEnd, EdgeRouting, RouteGraph } from '../types'
import { defaultRadius, edgeLimit, finiteOr } from './limits'

/** Options of `elbowRouting`. */
export interface ElbowRoutingOptions {
  /**
   * End of each edge that holds the trunk, the parent of the two: `'source'` when edges point from
   * parent to child, `'target'` when they point from child to parent.
   * @default 'source'
   */
  readonly trunk?: EdgeEnd | undefined
  /**
   * Radius of the rounded corner, in world units, `0` for a sharp corner. A new radius alone
   * redraws the routes without computing again.
   * @default 6
   */
  readonly radius?: number | undefined
  /**
   * Most edges routed. Above it, every edge stays straight and a warning is logged in development.
   * `Infinity` sets no limit, a negative value counts as 0 and `NaN` as the default.
   * @default 50000
   */
  readonly maxEdges?: number | undefined
}

/** Settings of an elbow routing, read by the graph to decide whether to compute again. */
export interface ElbowRoutingSettings {
  /** End of each edge that holds the trunk: `'source'` or `'target'`. */
  readonly trunk: EdgeEnd
}

function elbow(graph: RouteGraph, parent: number, child: number): readonly number[] {
  const { xy, extents, ports } = graph
  const px = xy[parent * 2] ?? 0
  const py = xy[parent * 2 + 1] ?? 0
  const cx = xy[child * 2] ?? 0
  const cy = xy[child * 2 + 1] ?? 0
  const parentWidth = extents[parent * 2] ?? 0
  const childWidth = extents[child * 2] ?? 0
  if (Math.abs(cy - py) <= (extents[parent * 2 + 1] ?? 0)) {
    return Math.abs(cx - px) <= parentWidth + childWidth ? [px, py, cx, cy] : [px, cy, cx, cy]
  }
  const parentLeft = px - parentWidth
  const childLeft = cx - childWidth
  const between = childLeft > parentLeft ? Math.min(px, (parentLeft + childLeft) / 2) : px
  const port = ports?.[parent * 2] ?? 0
  const x = port > 0 ? Math.max(px - port, between) : between
  return Math.abs(cx - x) <= childWidth ? [x, py, x, cy] : [x, py, x, cy, cx, cy]
}

function elbows(graph: RouteGraph, trunk: EdgeEnd): BundlePaths {
  const count = graph.edges.length
  const offsets = new Uint32Array(count + 1)
  const points = new Float32Array(count * 6)
  let size = 0
  for (let edge = 0; edge < count; edge++) {
    const source = graph.ends[edge * 2] ?? 0
    const target = graph.ends[edge * 2 + 1] ?? 0
    const path = trunk === 'source' ? elbow(graph, source, target) : elbow(graph, target, source)
    const length = path.length / 2
    for (let at = 0; at < length; at++) {
      const from = trunk === 'source' ? at : length - 1 - at
      points[(size + at) * 2] = path[from * 2] ?? 0
      points[(size + at) * 2 + 1] = path[from * 2 + 1] ?? 0
    }
    size += length
    offsets[edge + 1] = size
  }
  return { offsets, points: points.subarray(0, size * 2) }
}

/**
 * Routes each edge as an elbow, made for `indentedTree`: it leaves the parent through its bottom,
 * goes down a trunk that the children share, and enters the child through its side. The trunk
 * stands under the middle of the parent, or closer to its left border when the children start
 * before that. Edges do not go around the nodes in their way.
 */
export function elbowRouting(options: ElbowRoutingOptions = {}): EdgeRouting {
  const trunk = options.trunk ?? 'source'
  if (trunk !== 'source' && trunk !== 'target') {
    throw new TypeError("elbowRouting: trunk must be 'source' or 'target'")
  }
  const settings: ElbowRoutingSettings = Object.freeze({ trunk })
  return Object.freeze({
    name: 'elbow',
    options: settings,
    radius: finiteOr(options.radius, defaultRadius, 0, Number.MAX_VALUE),
    maxEdges: edgeLimit(options.maxEdges),
    start(graph: RouteGraph, listener: BundleListener) {
      listener.end(elbows(graph, trunk))
      return { stop() {} }
    },
  })
}
