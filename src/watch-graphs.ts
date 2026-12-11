import type { GraphCore } from './host/graph-instance'
import { watchGraphs as watchInspected } from './host/inspect'

/** Options of `watchGraphs`. */
export interface WatchGraphsOptions {
  /**
   * Called for each graph alive when watching starts, then for each new graph, once it is built:
   * a `GraphInstance` for a mounted graph, a `GraphCore` for one made by `createGraph`.
   */
  readonly added?: ((graph: GraphCore) => void) | undefined
  /** Called when a graph is destroyed. It already answers as a destroyed graph. */
  readonly removed?: ((graph: GraphCore) => void) | undefined
}

/**
 * Follows the graphs of the page, from `mountGraph`, `mountMapGraph`, `<Graph>`, `<MapGraph>` and
 * `createGraph`, and returns a function that stops. An error thrown by a callback is reported and
 * stops nothing.
 */
export function watchGraphs(options: WatchGraphsOptions): () => void {
  return watchInspected({
    added: ({ graph }) => options.added?.(graph),
    removed: ({ graph }) => options.removed?.(graph),
  })
}
