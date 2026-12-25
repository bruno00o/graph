import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { createPortal } from 'react-dom'
import { shallowEqual } from '../core/shallow-equal'
import type { AnchorOptions } from '../host/anchors'
import type { GraphEventName, GraphEvents } from '../host/events'
import type { GraphCore } from '../host/graph-instance'
import type { GraphInstance, GraphState, GraphStore } from '../host/mount-graph'
import {
  createLegend,
  type Legend as LegendInstance,
  type LegendOptions,
  type LegendState,
  type LegendView,
  type LegendViewOptions,
  mountLegend,
} from '../legend/index'
import {
  type Minimap as MinimapInstance,
  type MinimapOptions,
  mountMinimap,
} from '../minimap/index'
import {
  createTimeline,
  mountTimeline,
  type TimelineEvent,
  type Timeline as TimelineInstance,
  type TimelineOptions,
  type TimelineState,
  type TimelineView,
  type TimelineViewOptions,
} from '../timeline/index'
import type { Mark } from '../types'
import { GraphContext, useGraphOf, useLatest } from './context'

type Known<T> = Readonly<Record<keyof T, true>>

function pick<T extends object>(keys: Known<T>, props: T): T {
  const options: Record<string, unknown> = {}
  for (const key of Object.keys(keys)) options[key] = (props as Record<string, unknown>)[key]
  return options as T
}

const minimapKeys: Known<MinimapOptions> = {
  corner: true,
  width: true,
  height: true,
  margin: true,
  padding: true,
  maxEdges: true,
  maxShapePoints: true,
  nodeSize: true,
  nodeColor: true,
  selectionColor: true,
  background: true,
  mask: true,
  viewColor: true,
  pan: true,
  zoom: true,
}

const legendViewKeys: Known<LegendViewOptions> = {
  titles: true,
  sections: true,
  format: true,
  lookText: true,
  markTitle: true,
  layerText: true,
  toggle: true,
  ariaLabel: true,
}

const timelineKeys: Known<TimelineOptions> = {
  bins: true,
  ticks: true,
  speed: true,
  mode: true,
  loop: true,
  extent: true,
  events: true,
  eventTime: true,
  eventKind: true,
  kinds: true,
  kindColors: true,
  hiddenKinds: true,
  instant: true,
}

const timelineViewKeys: Known<TimelineViewOptions> = {
  labels: true,
  ariaLabel: true,
  format: true,
  height: true,
  wheel: true,
  snap: true,
  legend: true,
  kindText: true,
}

/**
 * Instance of the enclosing `<Graph>` or `<MapGraph>`. Throws outside them. To type the
 * instance, give the variable the type `GraphOf<typeof definition>`, or pass the state names, the
 * marks and the look names of the definition as type arguments.
 */
export function useGraph<
  S extends string = string,
  M extends Mark = Mark,
  L extends string = string,
>(): GraphInstance<S, M, L> {
  const graph = useContext(GraphContext)
  if (!graph) throw new Error('useGraph: call it inside <Graph> or <MapGraph>')
  return graph as unknown as GraphInstance<S, M, L>
}

interface Selected<T, S extends string, M extends Mark> {
  readonly graph: GraphCore<S, M>
  readonly state: GraphState<S, M>
  readonly selector: (state: GraphState<S, M>) => T
  readonly value: T
}

/** Options of `useGraphState`. */
export interface UseGraphStateOptions<T, S extends string = string, M extends Mark = Mark> {
  /**
   * Tells whether two slices are equal. Pass `shallow` from `@tanstack/store` for selectors that
   * build objects or arrays.
   * @default Object.is
   */
  readonly compare?: ((a: T, b: T) => boolean) | undefined
  /**
   * Graph to read, which types the state. Defaults to the graph of the enclosing `<Graph>` or
   * `<MapGraph>`. Pass `null` while the graph does not exist yet, as with the `ref` of `<Graph>`:
   * the hook then returns `undefined`. A graph made by `createGraph` works too.
   */
  readonly graph?: GraphCore<S, M> | null | undefined
}

/**
 * Subscribes to the state of a graph and returns the selected slice. The component renders again
 * only when the slice changes. Without `graph`, it reads the enclosing `<Graph>` or `<MapGraph>`
 * and throws outside them. With `graph` set to `null`, it returns `undefined` until a graph is
 * given, and follows a graph that changes. Annotate the parameter of the selector as
 * `GraphState<S, M>` to type the targets, or pass a typed `graph`.
 */
export function useGraphState<T, S extends string = string, M extends Mark = Mark>(
  selector: (state: GraphState<S, M>) => T,
  options: UseGraphStateOptions<T, S, M> & { readonly graph: GraphCore<S, M> },
): T
export function useGraphState<T, S extends string = string, M extends Mark = Mark>(
  selector: (state: GraphState<S, M>) => T,
  options: UseGraphStateOptions<T, S, M> & { readonly graph: GraphCore<S, M> | null },
): T | undefined
export function useGraphState<T, S extends string = string, M extends Mark = Mark>(
  selector: (state: GraphState<S, M>) => T,
  options?: UseGraphStateOptions<T, S, M> & { readonly graph?: undefined },
): T
export function useGraphState<T, S extends string = string, M extends Mark = Mark>(
  selector: (state: GraphState<S, M>) => T,
  options: UseGraphStateOptions<T, S, M>,
): T | undefined
export function useGraphState<T, S extends string = string, M extends Mark = Mark>(
  selector: (state: GraphState<S, M>) => T,
  options: UseGraphStateOptions<T, S, M> = {},
): T | undefined {
  const compare = options.compare ?? Object.is
  const graph = useGraphOf<GraphCore<S, M>>(options.graph, 'useGraphState')
  const cache = useRef<Selected<T, S, M> | null>(null)
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!graph) return () => {}
      const subscription = graph.store.subscribe(() => notify())
      return () => subscription.unsubscribe()
    },
    [graph],
  )
  const snapshot = (): T | undefined => {
    if (!graph) return undefined
    const state = graph.store.get()
    const cached = cache.current
    if (
      cached &&
      cached.graph === graph &&
      cached.state === state &&
      cached.selector === selector
    ) {
      return cached.value
    }
    const value = selector(state)
    const kept =
      cached && cached.graph === graph && compare(cached.value, value) ? cached.value : value
    cache.current = { graph, state, selector, value: kept }
    return kept
  }
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

/** Options of `useGraphEvent`. */
export interface UseGraphEventOptions<S extends string = string, M extends Mark = Mark> {
  /**
   * Graph to listen to, which types the payload. Defaults to the graph of the enclosing `<Graph>`
   * or `<MapGraph>`. Pass `null` while the graph does not exist yet: nothing is subscribed. A graph
   * made by `createGraph` works too.
   */
  readonly graph?: GraphCore<S, M> | null | undefined
}

/**
 * Subscribes to an event of a graph while the component is mounted. The latest handler is always
 * called, without subscribing again. Without `graph`, it listens to the enclosing `<Graph>` or
 * `<MapGraph>` and throws outside them; with `graph` set to `null`, it waits for a graph. Annotate
 * the parameter of the handler with the payload type, such as `GraphPointerEvent<M>`, or pass a
 * typed `graph`, to type the targets.
 */
export function useGraphEvent<K extends GraphEventName, S extends string, M extends Mark>(
  name: K,
  handler: (event: GraphEvents<M>[K]) => void,
  options: UseGraphEventOptions<S, M> & { readonly graph: GraphCore<S, M> | null },
): void
export function useGraphEvent<K extends GraphEventName, E extends GraphEvents[K] = GraphEvents[K]>(
  name: K,
  handler: (event: E) => void,
  options?: UseGraphEventOptions,
): void
export function useGraphEvent(
  name: GraphEventName,
  handler: (event: never) => void,
  options: UseGraphEventOptions = {},
): void {
  const graph = useGraphOf(options.graph, 'useGraphEvent')
  const latest = useLatest(handler)
  useEffect(() => {
    if (!graph) return
    return graph.on(name, (event) => latest.current(event as never))
  }, [graph, name, latest])
}

/**
 * Props of `Anchor`: where to pin the children, as in `graph.anchors.set`, the children, and the
 * graph.
 */
export type AnchorProps<S extends string = string> = AnchorOptions<S> & {
  /** Content pinned to the target. */
  readonly children?: ReactNode | undefined
  /**
   * Graph to pin the children in. Defaults to the graph of the enclosing `<Graph>` or `<MapGraph>`.
   * With `null`, nothing is rendered until a graph is given.
   */
  readonly graph?: GraphInstance | null | undefined
}

/**
 * Pins its children to a node, a set of nodes, a state, an edge or a world point. The children
 * follow the view and the nodes without rendering again. Without `graph`, it pins to the enclosing
 * `<Graph>`; with `graph`, it works anywhere in the tree.
 */
export function Anchor<S extends string = string>(props: AnchorProps<S>): ReactNode {
  const { children, graph: given, ...options } = props
  const graph = useGraphOf<GraphInstance>(given, 'Anchor')
  const [element] = useState(() => document.createElement('div'))
  useLayoutEffect(() => {
    if (!graph) return
    return () => graph.anchors.remove(element)
  }, [graph, element])
  useLayoutEffect(() => {
    graph?.anchors.set(element, options as AnchorOptions)
  })
  return graph ? createPortal(children, element) : null
}

/**
 * Props of `Minimap`: the options of `mountMinimap`, and the graph. A prop that goes away returns
 * to its default.
 */
export interface MinimapProps extends MinimapOptions {
  /**
   * Graph to follow. Defaults to the graph of the enclosing `<Graph>`. With `null`, nothing is drawn
   * until a graph is given.
   */
  readonly graph?: GraphInstance | null | undefined
}

/**
 * Draws a minimap of a graph, in a corner of the graph, or where the component stands when
 * `corner` is `null`. Without `graph`, it follows the enclosing `<Graph>`; with `graph` set to
 * `null`, it draws nothing yet.
 */
export function Minimap(props: MinimapProps): ReactNode {
  const options = pick<MinimapOptions>(minimapKeys, props)
  const graph = useGraphOf(props.graph, 'Minimap')
  const slot = useRef<HTMLDivElement>(null)
  const minimap = useRef<MinimapInstance | null>(null)
  const applied = useRef<MinimapOptions>(options)
  const latest = useLatest(options)
  useLayoutEffect(() => {
    if (!graph) return
    const created = mountMinimap(graph, latest.current)
    applied.current = latest.current
    minimap.current = created
    return () => {
      created.destroy()
      minimap.current = null
    }
  }, [graph, latest])
  useLayoutEffect(() => {
    const current = minimap.current
    if (!current) return
    if (!shallowEqual(applied.current, options)) {
      applied.current = options
      current.update(options)
    }
    const host = slot.current
    if (props.corner === null && host && current.element.parentElement !== host) {
      host.append(current.element)
    }
  })
  return props.corner === null ? <div ref={slot} /> : null
}

/** What `useLegend` returns. `M` types the looks. */
export interface UseLegendResult<S extends string = string, M extends Mark = Mark> {
  /** State of the legend, empty until the first layout effect. */
  readonly state: LegendState<M>
  /** The legend, to hover or switch items, or `null` until the first layout effect. */
  readonly legend: LegendInstance<S, M> | null
}

const emptyLegend: LegendState = {
  color: null,
  size: null,
  width: null,
  marks: [],
  looks: [],
  layers: [],
  entries: [],
  hovered: null,
  off: [],
}

/** Options of `useLegend`: the options of `createLegend`, and the graph. */
export interface UseLegendOptions<S extends string = string, M extends Mark = Mark>
  extends LegendOptions<S, M> {
  /**
   * Graph to read, which types the looks. Defaults to the graph of the enclosing `<Graph>` or
   * `<MapGraph>`. With `null`, the state stays empty and `legend` is `null` until a graph is given.
   * A graph made by `createGraph` works too.
   */
  readonly graph?: GraphCore<S, M> | null | undefined
}

function useLegendInstance<S extends string, M extends Mark>(
  given: GraphCore<S, M> | null | undefined,
  options: LegendOptions<S, M>,
  caller: string,
): LegendInstance<S, M> | null {
  const graph = useGraphOf(given, caller)
  const [legend, setLegend] = useState<LegendInstance<S, M> | null>(null)
  const latest = useLatest(options)
  useLayoutEffect(() => {
    if (!graph) return
    const created = createLegend(graph, latest.current)
    setLegend(created)
    return () => {
      created.destroy()
      setLegend(null)
    }
  }, [graph, latest])
  const highlight = options.highlight ?? null
  const hidden = options.hidden ?? null
  const empty = options.empty
  const entries = options.entries
  useLayoutEffect(() => {
    legend?.update({ highlight, hidden, empty, entries })
  }, [legend, highlight, hidden, empty, entries])
  return legend
}

/**
 * Reads a legend of a graph and renders again when it changes, for a legend drawn by the
 * application. Without `graph`, it reads the enclosing `<Graph>` or `<MapGraph>`: pass the state
 * names and the marks as type arguments to type the looks.
 */
export function useLegend<S extends string = string, M extends Mark = Mark>(
  options: UseLegendOptions<S, M> = {},
): UseLegendResult<S, M> {
  const { graph, highlight, hidden, empty, entries } = options
  const legend = useLegendInstance<S, M>(graph, { highlight, hidden, empty, entries }, 'useLegend')
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!legend) return () => {}
      const subscription = legend.store.subscribe(() => notify())
      return () => subscription.unsubscribe()
    },
    [legend],
  )
  const snapshot = (): LegendState<M> => legend?.store.state ?? (emptyLegend as LegendState<M>)
  const state = useSyncExternalStore(subscribe, snapshot, snapshot)
  return { state, legend }
}

/**
 * Props of `Legend`: the options of `createLegend` and of `mountLegend`, and the graph. A prop that
 * goes away returns to its default.
 */
export interface LegendProps<S extends string = string, M extends Mark = Mark>
  extends UseLegendOptions<S, M>,
    LegendViewOptions<M> {}

/**
 * Renders the default legend of a graph where the component stands. Without `graph`, it reads the
 * enclosing `<Graph>` or `<MapGraph>`.
 */
export function Legend<S extends string = string, M extends Mark = Mark>(
  props: LegendProps<S, M>,
): ReactNode {
  const { highlight, hidden, empty, entries } = props
  const view = pick<LegendViewOptions<M>>(legendViewKeys, props)
  const legend = useLegendInstance<S, M>(
    props.graph,
    { highlight: highlight ?? null, hidden: hidden ?? null, empty, entries },
    'Legend',
  )
  const slot = useRef<HTMLDivElement>(null)
  const mounted = useRef<{ readonly view: LegendView<M>; options: object } | null>(null)
  const latest = useLatest(view)
  useLayoutEffect(() => {
    if (!legend || !slot.current) return
    const created = mountLegend(legend, latest.current)
    mounted.current = { view: created, options: latest.current }
    slot.current.append(created.element)
    return () => {
      created.destroy()
      mounted.current = null
    }
  }, [legend, latest])
  useLayoutEffect(() => {
    const current = mounted.current
    if (!current || shallowEqual(current.options, view)) return
    current.options = view
    current.view.update(view)
  })
  return <div ref={slot} />
}

/** What `useTimeline` returns. */
export interface UseTimelineResult<E = TimelineEvent> {
  /** State of the timeline, empty until the first layout effect. */
  readonly state: TimelineState
  /** The timeline, to brush, step or play, or `null` until the first layout effect. */
  readonly timeline: TimelineInstance<E> | null
}

const emptyTimeline: TimelineState = {
  extent: null,
  range: null,
  bins: [],
  unit: 'day',
  step: 1,
  ticks: [],
  window: null,
  playing: false,
  speed: 0,
  mode: 'slide',
  loop: false,
  instant: false,
  kinds: [],
}

/** Options of `useTimeline`: the options of `createTimeline`, and the graph. */
export interface UseTimelineOptions<E = TimelineEvent> extends TimelineOptions<E> {
  /**
   * Graph to follow. Defaults to the graph of the enclosing `<Graph>` or `<MapGraph>`. With
   * `null`, the state stays empty and `timeline` is `null` until a graph is given. With `false`,
   * the timeline follows no graph: it counts `events` and keeps its window in its state. A graph
   * made by `createGraph` works too.
   */
  readonly graph?: GraphCore | null | false | undefined
}

function useTimelineInstance<E>(
  props: UseTimelineOptions<E>,
  caller: string,
  wanted = true,
): TimelineInstance<E> | null {
  const options = pick<TimelineOptions<E>>(timelineKeys, props)
  const alone = wanted && props.graph === false
  const graph = useGraphOf(wanted && props.graph !== false ? props.graph : null, caller)
  const [timeline, setTimeline] = useState<TimelineInstance<E> | null>(null)
  const latest = useLatest(options)
  const applied = useRef(options)
  useLayoutEffect(() => {
    if (!graph && !alone) return
    const created = graph ? createTimeline(graph, latest.current) : createTimeline(latest.current)
    applied.current = latest.current
    setTimeline(created)
    return () => {
      created.destroy()
      setTimeline(null)
    }
  }, [graph, alone, latest])
  useLayoutEffect(() => {
    if (!timeline || shallowEqual(applied.current, options)) return
    applied.current = options
    timeline.update(options)
  })
  return timeline
}

/**
 * Reads a timeline of a graph and renders again when it changes, for a timeline drawn by the
 * application. Without `graph`, it follows the enclosing `<Graph>` or `<MapGraph>`.
 */
export function useTimeline<E = TimelineEvent>(
  options: UseTimelineOptions<E> = {},
): UseTimelineResult<E> {
  const timeline = useTimelineInstance(options, 'useTimeline')
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!timeline) return () => {}
      const subscription = timeline.store.subscribe(() => notify())
      return () => subscription.unsubscribe()
    },
    [timeline],
  )
  const snapshot = (): TimelineState => timeline?.store.state ?? emptyTimeline
  const state = useSyncExternalStore(subscribe, snapshot, snapshot)
  return { state, timeline }
}

/**
 * Props of `Timeline`: the options of `createTimeline` and of `mountTimeline`, and the graph. A
 * prop that goes away returns to its default.
 */
export interface TimelineProps<E = TimelineEvent>
  extends UseTimelineOptions<E>,
    TimelineViewOptions {
  /**
   * A timeline to render, such as the one `useTimeline` returns, instead of one of its own: the
   * options of `createTimeline` and `graph` are then left to it. `null` renders nothing yet.
   */
  readonly timeline?: TimelineInstance<E> | null | undefined
}

/**
 * Renders the default timeline of a graph where the component stands. Without `graph`, it follows
 * the enclosing `<Graph>` or `<MapGraph>`.
 */
export function Timeline<E = TimelineEvent>(props: TimelineProps<E>): ReactNode {
  const view = pick<TimelineViewOptions>(timelineViewKeys, props)
  const given = props.timeline
  const own = useTimelineInstance(props, 'Timeline', given === undefined)
  const timeline = given === undefined ? own : given
  const slot = useRef<HTMLDivElement>(null)
  const mounted = useRef<{ readonly view: TimelineView; options: object } | null>(null)
  const latest = useLatest(view)
  useLayoutEffect(() => {
    if (!timeline || !slot.current) return
    const created = mountTimeline(timeline, latest.current)
    mounted.current = { view: created, options: latest.current }
    slot.current.append(created.element)
    return () => {
      created.destroy()
      mounted.current = null
    }
  }, [timeline, latest])
  useLayoutEffect(() => {
    const current = mounted.current
    if (!current || shallowEqual(current.options, view)) return
    current.options = view
    current.view.update(view)
  })
  return <div ref={slot} />
}

export type {
  AnchorAlign,
  AnchorEdgeTarget,
  AnchorNodesTarget,
  AnchorNodeTarget,
  AnchorOptions,
  AnchorPlacement,
  AnchorPointTarget,
  AnchorSide,
  AnchorStateTarget,
  AnchorTarget,
} from '../host/anchors'
export type { GraphOf } from '../host/mount-graph'
export { Graph, type GraphEventProps, type GraphProps } from './graph'
export type { GraphInstance, GraphState, GraphStore }
