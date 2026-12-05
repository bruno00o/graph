import { useCallback, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import type { GraphInstance } from '../host/mount-graph'
import { useGraphOf, useLatest } from '../react/context'
import type { Mark } from '../types'
import {
  createHoverPreview,
  type HoverPreview,
  type HoverPreviewSettings,
  type HoverPreviewState,
} from './hover'

/**
 * Options of `useHoverPreview`: the options of `createHoverPreview` but `element`, and the graph.
 * @experimental
 */
export interface UseHoverPreviewOptions<S extends string = string, M extends Mark = Mark>
  extends HoverPreviewSettings<M> {
  /**
   * Graph whose nodes open the preview. Defaults to the graph of the enclosing `<Graph>` or
   * `<MapGraph>`. With `null`, nothing opens until a graph is given.
   */
  readonly graph?: GraphInstance<S, M> | null | undefined
}

/**
 * What `useHoverPreview` returns. `M` is the union of the marks of the graph.
 * @experimental
 */
export interface UseHoverPreviewResult<M extends Mark = Mark> {
  /** State of the preview: closed until the first layout effect. */
  readonly state: HoverPreviewState
  /** The preview, to open or close it, or `null` until the first layout effect. */
  readonly preview: HoverPreview<M> | null
  /**
   * Element of the preview, made by the hook and kept for its life, or `null` on the server and
   * before the first layout effect. Render the content of the preview into it with `createPortal`
   * of `react-dom`: React never moves it.
   */
  readonly element: HTMLDivElement | null
}

const closed: HoverPreviewState = Object.freeze({ target: null, pinned: false })

/**
 * Shows an element next to the node under the pointer, as `createHoverPreview` does, and renders
 * again when the preview opens, moves or closes. Without `graph`, it follows the enclosing
 * `<Graph>` or `<MapGraph>`. Pass the inner `<Graph>` by `inner`, from its ref, and leave its
 * `suspended` prop out: the preview suspends and resumes it. A prop that goes away returns to its
 * default.
 * @experimental
 */
export function useHoverPreview<S extends string = string, M extends Mark = Mark>(
  options: UseHoverPreviewOptions<S, M> = {},
): UseHoverPreviewResult<M> {
  const graph = useGraphOf(options.graph, 'useHoverPreview')
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const [preview, setPreview] = useState<HoverPreview<M> | null>(null)
  const latest = useLatest(options)
  const { inner, accept, delay, side, align, gap } = options
  useLayoutEffect(() => {
    if (!graph) return
    const made = document.createElement('div')
    const current = latest.current
    const created = createHoverPreview(graph, {
      element: made,
      inner: current.inner,
      accept: current.accept,
      delay: current.delay,
      side: current.side,
      align: current.align,
      gap: current.gap,
    })
    setElement(made)
    setPreview(created)
    return () => {
      created.destroy()
      setPreview(null)
      setElement(null)
    }
  }, [graph, latest])
  useLayoutEffect(() => {
    if (!preview) return
    preview.update({ inner, accept, delay, side, align, gap })
  }, [preview, inner, accept, delay, side, align, gap])
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!preview) return () => {}
      const subscription = preview.store.subscribe(() => notify())
      return () => subscription.unsubscribe()
    },
    [preview],
  )
  const snapshot = (): HoverPreviewState => preview?.store.state ?? (closed as HoverPreviewState)
  const state = useSyncExternalStore(subscribe, snapshot, snapshot)
  return { state, preview, element }
}
