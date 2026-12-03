import { useCallback, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import type { GraphInstance } from '../host/mount-graph'
import { useGraphOf, useLatest } from '../react/context'
import type { Mark } from '../types'
import {
  createHoverPreview,
  foldedGroup,
  type HoverPreview,
  type HoverPreviewSettings,
  type HoverPreviewState,
  hoverDefaults,
} from './hover'

/** Options of `useHoverPreview`: the options of `createHoverPreview` but `element`, and the graph. */
export interface UseHoverPreviewOptions<S extends string = string, M extends Mark = Mark>
  extends HoverPreviewSettings<M> {
  /**
   * Graph whose nodes open the preview. Defaults to the graph of the enclosing `<Graph>` or
   * `<MapGraph>`. With `null`, nothing opens until a graph is given.
   */
  readonly graph?: GraphInstance<S, M> | null | undefined
}

/** What `useHoverPreview` returns. `M` is the union of the marks of the graph. */
export interface UseHoverPreviewResult<M extends Mark = Mark> {
  /** State of the preview: closed until the first layout effect. */
  readonly state: HoverPreviewState
  /** The preview, to open or close it, or `null` until the first layout effect. */
  readonly preview: HoverPreview<M> | null
  /**
   * Element of the preview, made by the hook and kept for its life. Render the content of the
   * preview into it with `createPortal` of `react-dom`: React never moves it.
   */
  readonly element: HTMLDivElement
}

const closed: HoverPreviewState = Object.freeze({ target: null, pinned: false })

/**
 * Shows an element next to the node under the pointer, as `createHoverPreview` does, and renders
 * again when the preview opens, moves or closes. Without `graph`, it follows the enclosing
 * `<Graph>` or `<MapGraph>`. Pass the inner `<Graph>` by `inner`, from its ref, and leave its
 * `suspended` prop out: the preview suspends and resumes it. A prop that goes away returns to its
 * default.
 */
export function useHoverPreview<S extends string = string, M extends Mark = Mark>(
  options: UseHoverPreviewOptions<S, M> = {},
): UseHoverPreviewResult<M> {
  const graph = useGraphOf(options.graph, 'useHoverPreview')
  const [element] = useState(() => document.createElement('div'))
  const [preview, setPreview] = useState<HoverPreview<M> | null>(null)
  const latest = useLatest(options)
  useLayoutEffect(() => {
    if (!graph) return
    const { inner, delay, side, align, gap } = latest.current
    const created = createHoverPreview(graph, {
      element,
      inner,
      delay,
      side,
      align,
      gap,
      accept: (target) =>
        latest.current.accept ? latest.current.accept(target) : foldedGroup(graph, target),
    })
    setPreview(created)
    return () => {
      created.destroy()
      setPreview(null)
    }
  }, [graph, element, latest])
  const { inner, side, align, gap } = options
  const open = options.delay?.open
  const close = options.delay?.close
  const next = options.delay?.switch
  useLayoutEffect(() => {
    preview?.update({
      inner: inner ?? null,
      side: side ?? hoverDefaults.side,
      align: align ?? hoverDefaults.align,
      gap: gap ?? hoverDefaults.gap,
      delay: {
        open: open ?? hoverDefaults.open,
        close: close ?? hoverDefaults.close,
        switch: next ?? hoverDefaults.switch,
      },
    })
  }, [preview, inner, side, align, gap, open, close, next])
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
