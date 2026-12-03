import type { Layout } from '../types'
import { centroid, instant, movers, type NodeOrder, ordered, stepsOf } from './shared'

/** Gaps of a grid, one per direction. */
export interface GridSpacing {
  /**
   * Gap between two rows, from the borders of the tallest nodes, in world units. Defaults to the
   * largest diameter, blocks aside, and at least 24.
   */
  readonly rows?: number | undefined
  /**
   * Gap between two columns, from the borders of the widest nodes, in world units. Defaults to
   * the largest diameter, blocks aside, and at least 24.
   */
  readonly columns?: number | undefined
}

/** Options of `grid`. */
export interface GridOptions<T = unknown> {
  /**
   * Nodes per row, rounded down and at least 1. A value that is not finite counts as the default,
   * the square root of the count, rounded up.
   */
  readonly columns?: number | undefined
  /**
   * Gap between rows and between columns, from the borders of the largest nodes, in world units,
   * or one gap for each with `rows` and `columns`. Defaults to the largest diameter, blocks aside,
   * and at least 24. Columns of boxes are as wide as the widest box, rows as tall as the tallest.
   */
  readonly spacing?: number | GridSpacing | undefined
  /** Order of the nodes, row by row from the top left. Defaults to the internal order. */
  readonly order?: NodeOrder<T> | undefined
}

/**
 * A layout that lines the free nodes up in rows, centered on where they are. It ends at once, and
 * nodes glide to their place.
 */
export function grid<T = unknown>(options: GridOptions<T> = {}): Layout<T> {
  return instant('grid', options, (graph) => {
    const xy = Float32Array.from(graph.xy)
    const indices = movers(graph)
    if (indices.length === 0) return xy
    const sorted = ordered(graph, indices, options.order)
    const wanted = options.columns
    const columns =
      wanted !== undefined && Number.isFinite(wanted)
        ? Math.max(1, Math.floor(wanted))
        : Math.ceil(Math.sqrt(sorted.length))
    const rows = Math.ceil(sorted.length / columns)
    const spacing = options.spacing
    const [across, down] =
      typeof spacing === 'object' && spacing !== null
        ? stepsOf(graph, indices, spacing.columns, spacing.rows)
        : stepsOf(graph, indices, spacing, spacing)
    const [x, y] = centroid(graph, indices)
    const left = x - ((Math.min(columns, sorted.length) - 1) * across) / 2
    const top = y - ((rows - 1) * down) / 2
    sorted.forEach((index, at) => {
      xy[index * 2] = left + (at % columns) * across
      xy[index * 2 + 1] = top + Math.floor(at / columns) * down
    })
    let sumX = 0
    let sumY = 0
    for (const index of indices) {
      sumX += xy[index * 2] ?? 0
      sumY += xy[index * 2 + 1] ?? 0
    }
    const dx = x - sumX / indices.length
    const dy = y - sumY / indices.length
    indices.forEach((index) => {
      xy[index * 2] = (xy[index * 2] ?? 0) + dx
      xy[index * 2 + 1] = (xy[index * 2 + 1] ?? 0) + dy
    })
    return xy
  })
}
