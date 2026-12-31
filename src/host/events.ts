import type { Endpoints } from '../core/graph-model'
import type { GraphIssue } from '../core/issues'
import type {
  AggregateEdge,
  EdgeEnd,
  EdgeMark,
  GeoPoint,
  HasShapes,
  Key,
  KeyList,
  LayerName,
  LiveSource,
  Mark,
  MarkLayer,
  MarkName,
  NodeMark,
  Point,
  ShapeMark,
  TimeWindow,
  View,
} from '../types'
import type { GraphCountOf } from './graph-instance'
import { report } from './isolate'
import type { GraphLensState } from './lens'

/** A node, with `datum`, the item it comes from, of type `T`, and `mark`, the name of its mark. */
export interface NodeTarget<T = unknown, N extends MarkName = MarkName> {
  /** Always `'node'`. */
  readonly kind: 'node'
  /** Key of the node. */
  readonly key: Key
  /** The item the node comes from, as given to `nodes()`. */
  readonly datum: T
  /** `name` of the mark of the node, or `undefined` for a mark without one. */
  readonly mark: N
}

/** An edge, with `datum`, the item it comes from, of type `T`, and `mark`, the name of its mark. */
export interface EdgeTarget<T = unknown, N extends MarkName = MarkName> {
  /** Always `'edge'`. */
  readonly kind: 'edge'
  /** Key of the edge. */
  readonly key: Key
  /** The item the edge comes from, as given to `edges()`. */
  readonly datum: T
  /** `name` of the mark of the edge, or `undefined` for a mark without one. */
  readonly mark: N
  /**
   * Keys of the ends of the edge as drawn: an end hidden in a folded group is the key of that
   * group.
   */
  readonly endpoints: Endpoints
  /**
   * Set when the edge stands for several merged edges, between folded groups or by the `merge`
   * option of its mark; `key` and `datum` are then those of its first edge.
   */
  readonly aggregate?: AggregateEdge<T>
  /**
   * End of the edge under the pointer, on either side of the `split` of its `ends` option:
   * `'source'` or `'target'`. Set only on edges of a mark with `ends`, found under a point.
   */
  readonly end?: EdgeEnd
  /**
   * Set on a half of an aggregated edge split by the `halves` option of `merge`: `'forward'` for
   * the half next to its `target`, `'backward'` for the half next to its `source`. The half stands
   * for the edges in that direction of `aggregate`; `key` and `datum` are those of the first one.
   */
  readonly direction?: 'forward' | 'backward'
}

/** A shape, with `datum`, the item it comes from, of type `T`, and `mark`, the name of its mark. */
export interface ShapeTarget<T = unknown, N extends MarkName = MarkName> {
  /** Always `'shape'`. */
  readonly kind: 'shape'
  /** Key of the shape. */
  readonly key: Key
  /** The item the shape comes from, as given to `shapes()`. */
  readonly datum: T
  /** `name` of the mark of the shape, or `undefined` for a mark without one. */
  readonly mark: N
}

/**
 * A node, an edge or a shape of the marks `M`. Narrow on `kind`, then on `mark` to get the item type
 * of one mark in `datum`. Without `M`, `datum` is `unknown`, and `kind` can be any of the three.
 */
export type GraphTarget<M extends Mark = Mark> =
  M extends NodeMark<infer T, infer N, MarkLayer>
    ? NodeTarget<T, N>
    : M extends EdgeMark<infer T, infer N, MarkLayer>
      ? EdgeTarget<T, N>
      : M extends ShapeMark<infer T, infer N, MarkLayer>
        ? ShapeTarget<T, N>
        : NodeTarget | EdgeTarget | ShapeTarget

/** Keys of nodes and of edges. */
export interface NodeEdgeKeys {
  /** Node keys. */
  readonly nodes: readonly Key[]
  /** Edge keys. */
  readonly edges: readonly Key[]
}

/** Keys of the shapes of a graph with a shape mark. */
export interface ShapeKeys {
  /** Shape keys. */
  readonly shapes: readonly Key[]
}

/**
 * Keys of nodes, of edges and, when the marks `M` have a mark made by `shapes()`, of shapes. Without
 * `M`, `shapes` is optional: it is there only when the definition has a shape mark.
 */
export type ElementKeys<M extends Mark = Mark> = NodeEdgeKeys &
  (HasShapes<M> extends true
    ? ShapeKeys
    : [M] extends [{ readonly type: 'nodes' | 'edges' }]
      ? unknown
      : Partial<ShapeKeys>)

/**
 * Keys of nodes, of edges and of shapes, from any iterable. A missing list counts as empty; shape
 * keys count only in a graph with a shape mark.
 */
export interface ElementKeysInput {
  /** Node keys. */
  readonly nodes?: KeyList | undefined
  /** Edge keys. */
  readonly edges?: KeyList | undefined
  /** Shape keys. */
  readonly shapes?: KeyList | undefined
}

/**
 * Payload of `click`, `doubleclick`, `contextmenu` and `pointermove`. When the Menu key fires
 * `contextmenu`, the focused element stands for the one under the pointer, and its place for the
 * position. `M` is the union of the marks.
 */
export interface GraphPointerEvent<M extends Mark = Mark> {
  /** Element under the pointer, or `null` for the background. */
  readonly target: GraphTarget<M> | null
  /** Pointer position in screen pixels, relative to the graph element. */
  readonly point: Point
  /** Pointer position in world units. */
  readonly world: Point
  /** The DOM event. */
  readonly originalEvent: MouseEvent
}

/** Payload of `pointerenter` and `pointerleave`. `M` is the union of the marks. */
export interface GraphTargetEvent<M extends Mark = Mark> {
  /** Element the pointer entered or left. */
  readonly target: GraphTarget<M>
  /** The DOM event. */
  readonly originalEvent: MouseEvent
}

/** Payload of `dragstart`, `drag` and `dragend`. `M` is the union of the marks. */
export interface GraphDragEvent<M extends Mark = Mark> {
  /** Node under the pointer. */
  readonly target: Extract<GraphTarget<M>, { readonly kind: 'node' }>
  /**
   * Every node the drag moves: the whole selection when the dragged node is selected, and the nodes
   * inside a dragged group. A dragged folded group gives the nodes hidden inside it, and its own
   * key only when its data places it.
   */
  readonly keys: readonly Key[]
  /** Pointer position in screen pixels, relative to the graph element. */
  readonly point: Point
  /** Pointer position in world units. */
  readonly world: Point
  /** The DOM event. */
  readonly originalEvent: PointerEvent
}

/** Payload of `focuschange`. `M` is the union of the marks. */
export interface GraphFocusEvent<M extends Mark = Mark> {
  /** Element that has the keyboard focus, or `null`. */
  readonly target: GraphTarget<M> | null
}

/** Payload of `layoutstart`. */
export interface GraphLayoutEvent {
  /** Name of the layout, such as `'force'`. */
  readonly name: string
}

/** Payload of `layoutend`. */
export interface GraphLayoutEndEvent extends GraphLayoutEvent {
  /** `false` when the run was stopped, replaced or aborted before its end, or failed. */
  readonly completed: boolean
  /** The value the layout threw, only when the run failed. */
  readonly error?: unknown
}

/** Payload of `foldchange` and of the controlled `onFoldChange` callback. */
export interface GraphFoldEvent {
  /** Keys of the folded groups. */
  readonly folded: readonly Key[]
}

/** Payload of `mergechange` and of the controlled `onMergeChange` callback. */
export interface GraphMergeEvent {
  /** Identifiers of the open merged edges. */
  readonly openMerges: readonly string[]
}

/**
 * What moved the view: `'user'` for gestures, the wheel, the keyboard, edge scrolling and a map
 * moved by hand, `'api'` for `view` calls, `update({ view })` and automatic fits, `'agent'` for
 * the actions of the experimental agent bridge made by `createGraphAgent`.
 */
export type ViewOrigin = 'user' | 'api' | 'agent'

/** Payload of `viewchange` and of the controlled `onViewChange` callback. */
export interface GraphViewEvent {
  /** The view. */
  readonly view: View
  /**
   * What moved the view. A view applied by `update({ view })` keeps the origin of the request it
   * answers, `'api'` when it answers none.
   */
  readonly origin: ViewOrigin
}

/**
 * Payload of `selectionchange` and of the controlled `onSelectionChange` callback. `M` is the union
 * of the marks.
 */
export interface GraphSelectionEvent<M extends Mark = Mark> {
  /** Selected nodes, edges and shapes, in the order they joined the selection. */
  readonly selection: ElementKeys<M>
}

/** Payload of `timechange` and of the controlled `onTimeChange` callback. */
export interface GraphTimeEvent {
  /** The time window in milliseconds, or `null` when every element shows. */
  readonly time: TimeWindow | null
}

/** Payload of `layerchange` and of the controlled `onLayerChange` callback. */
export interface GraphLayerEvent<M extends Mark = Mark> {
  /** Names of the hidden layers. */
  readonly hiddenLayers: readonly LayerName<M>[]
}

/** Payload of `issueschange`. `M` is the union of the marks. */
export interface GraphIssuesEvent<M extends Mark = Mark> {
  /** The problems present in the data after the change, as `graph.issues()` returns them. */
  readonly issues: readonly GraphIssue<M>[]
}

/**
 * Loading of the live sources of the current definition. Array data and live sources without a
 * `status` are always loaded.
 */
export interface GraphDataStatus {
  /** `true` while a live source of the definition has not finished loading. */
  readonly loading: boolean
  /**
   * Live sources of the definition whose load failed, in mark order. The graph draws what they
   * delivered, and a source leaves the list once its `status` recovers.
   */
  readonly failed: readonly LiveSource<unknown>[]
}

/**
 * Payload of `loadingchange`: the new `data` of the store, as `GraphDataStatus` describes it.
 */
export type GraphLoadingEvent = GraphDataStatus

/** Payload of `lenschange`. */
export interface GraphLensEvent {
  /** The lens, or `null` when it hides. */
  readonly lens: GraphLensState | null
}

/** Key that makes the wheel zoom: `'Meta'` (Cmd) on Apple systems, `'Control'` elsewhere. */
export type ZoomKey = 'Meta' | 'Control'

/** Payload of `zoomhint`. */
export interface GraphZoomHintEvent {
  /** Key to hold while scrolling to zoom, for the hint the application shows. */
  readonly key: ZoomKey
  /** The DOM event, left to the page. */
  readonly originalEvent: WheelEvent
}

/**
 * What moved the nodes: a drag, with the nodes that followed it under `interaction.drag:
 * 'elastic'`, `positions.set`, the end of a layout run, or an action of the experimental agent
 * bridge made by `createGraphAgent`.
 */
export type PositionOrigin = 'drag' | 'api' | 'layout' | 'agent'

/** Payload of `positionchange`. Moves that come from your data do not emit it. */
export interface GraphPositionEvent {
  /** What moved the nodes. */
  readonly origin: PositionOrigin
  /**
   * Target position of each moved node, in world units. A folded group moved by a drag or by
   * `positions.set` gives the nodes hidden inside it, moved with it, and its own key only when its
   * data places it.
   */
  readonly positions: ReadonlyMap<Key, Point>
  /**
   * On a map, the same positions as longitude and latitude in degrees, the longitude brought back
   * to -180 up to 180. Absent on a graph that is not on a map.
   */
  readonly geo?: ReadonlyMap<Key, GeoPoint>
  /**
   * Name of the surface the positions belong to, `'canvas'`, `'map'`, or `'none'` for a graph
   * made by `createGraph`: each surface keeps its own positions.
   */
  readonly surface: string
}

/** Payload of `surfacechange`. */
export interface GraphSurfaceEvent {
  /**
   * Name of the surface the graph draws on now, `'canvas'`, `'map'`, or `'none'` for a graph made
   * by `createGraph`.
   */
  readonly surface: string
  /** Name of the surface the graph left. */
  readonly previous: string
}

/** Payload of `suspendchange`. */
export interface GraphSuspendEvent {
  /** `true` once the graph is suspended, `false` once it is resumed. */
  readonly suspended: boolean
}

/** Payload of `countchange`. `M` is the union of the marks. */
export interface GraphCountEvent<M extends Mark = Mark> {
  /** The counts after the change, as `graph.count()` returns them. */
  readonly count: GraphCountOf<M>
}

/** Every event of the graph, by name, with its payload. `M` is the union of the marks. */
export interface GraphEvents<M extends Mark = Mark> {
  /**
   * A press released within 4 pixels of where it started, 10 for a touch, before the default
   * selection runs. An element that leaves the data during the press gets no click.
   */
  readonly click: GraphPointerEvent<M>
  /**
   * A double click. On a group it then folds or unfolds it, unless a handler calls
   * `originalEvent.preventDefault()`.
   */
  readonly doubleclick: GraphPointerEvent<M>
  /**
   * A secondary click, or the Menu key on the focused element, or on the background when no element
   * has the keyboard focus. It does not prevent the menu of the browser: call
   * `originalEvent.preventDefault()` to show your own.
   */
  readonly contextmenu: GraphPointerEvent<M>
  /**
   * The pointer moves over the graph, at most once per frame, with the element under it or `null`
   * over the background. While a node is dragged, the target is that node.
   */
  readonly pointermove: GraphPointerEvent<M>
  /** The pointer enters an element, or crosses the split of an edge into its other end. */
  readonly pointerenter: GraphTargetEvent<M>
  /** The pointer leaves an element, or crosses the split of an edge out of one end. */
  readonly pointerleave: GraphTargetEvent<M>
  /** A node drag starts, once the pointer has moved 4 pixels. */
  readonly dragstart: GraphDragEvent<M>
  /** Dragged nodes move. */
  readonly drag: GraphDragEvent<M>
  /** A node drag ends. */
  readonly dragend: GraphDragEvent<M>
  /** Nodes moved by a drag, by `positions.set` or by a layout run that ended. */
  readonly positionchange: GraphPositionEvent
  /** The selection changed, from the user or from code. */
  readonly selectionchange: GraphSelectionEvent<M>
  /** The keyboard focus moved to another element, or left. */
  readonly focuschange: GraphFocusEvent<M>
  /** Groups were folded or unfolded, from the user or from code. */
  readonly foldchange: GraphFoldEvent
  /**
   * Merged edges were opened or closed, from the user or from code. In controlled mode, only when
   * `update({ openMerges })` changes them.
   */
  readonly mergechange: GraphMergeEvent
  /** The view changed. In controlled mode, only when `update({ view })` moves it. */
  readonly viewchange: GraphViewEvent
  /** The graph moved to another surface, with `update({ surface })`, or back to its canvas. */
  readonly surfacechange: GraphSurfaceEvent
  /** The graph was suspended with `suspend` or resumed with `resume`. */
  readonly suspendchange: GraphSuspendEvent
  /** The time window changed. In controlled mode, only when `update({ time })` moves it. */
  readonly timechange: GraphTimeEvent
  /**
   * Layers were hidden or shown. In controlled mode, only when `update({ hiddenLayers })` changes
   * them.
   */
  readonly layerchange: GraphLayerEvent<M>
  /** The lens shows, moves, changes size or magnification, or hides. */
  readonly lenschange: GraphLensEvent
  /**
   * Problems appeared in the data or went away, once the change that caused them is applied. Fires
   * only when the set of problems changes.
   */
  readonly issueschange: GraphIssuesEvent<M>
  /**
   * The counts of `graph.count()` differ from the last ones this event reported, zero before the
   * first: data, folding, merging, zoom ranges, the time window, layers or `hide` states changed
   * them. Fires at most once per frame, and counts again no sooner than ten times the last count
   * took; the graph counts only while it has a listener.
   */
  readonly countchange: GraphCountEvent<M>
  /**
   * A wheel event without Cmd or Ctrl went to the page, in `'page'` wheel mode with zoom on: the
   * application can show how to zoom. Fires for every such event.
   */
  readonly zoomhint: GraphZoomHintEvent
  /** A layout run starts. Nodes that join a run do not start another. */
  readonly layoutstart: GraphLayoutEvent
  /** A layout run ends, is stopped, is replaced, is aborted or fails. */
  readonly layoutend: GraphLayoutEndEvent
  /**
   * The live sources of the definition start or finish loading, or one fails or recovers: the
   * payload is the new `data` of the store.
   */
  readonly loadingchange: GraphLoadingEvent
}

/** Name of a graph event. */
export type GraphEventName = keyof GraphEvents

/** Function that receives the payload of event `K`. `M` is the union of the marks. */
export type GraphEventHandler<K extends GraphEventName, M extends Mark = Mark> = (
  event: GraphEvents<M>[K],
) => void

/** Options of `graph.on`, and of `on` on a shape editor. */
export interface GraphEventOptions {
  /** Unsubscribes the handler when this signal aborts. A signal already aborted subscribes nothing. */
  readonly signal?: AbortSignal | undefined
}

export class Emitter {
  readonly #handlers = new Map<GraphEventName, Set<(event: never) => void>>()

  on<K extends GraphEventName>(name: K, handler: GraphEventHandler<K>): () => void {
    let set = this.#handlers.get(name)
    if (!set) {
      set = new Set()
      this.#handlers.set(name, set)
    }
    const entry = handler as (event: never) => void
    set.add(entry)
    return () => {
      set.delete(entry)
    }
  }

  has(name: GraphEventName): boolean {
    return (this.#handlers.get(name)?.size ?? 0) > 0
  }

  emit<K extends GraphEventName>(name: K, event: GraphEvents[K]): void {
    const set = this.#handlers.get(name) as Set<GraphEventHandler<K>> | undefined
    if (!set) return
    for (const handler of [...set]) {
      if (!set.has(handler)) continue
      try {
        handler(event)
      } catch (error) {
        report(error)
      }
    }
  }

  clear(): void {
    for (const set of this.#handlers.values()) set.clear()
    this.#handlers.clear()
  }
}
