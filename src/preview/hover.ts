import { createStore, type ReadonlyStore } from '@tanstack/store'
import type { AnchorAlign, AnchorOptions, AnchorSide } from '../host/anchors'
import type { GraphTarget } from '../host/events'
import type { GraphElement, GraphInstance } from '../host/graph-instance'
import { internalsOf } from '../host/internals'
import { isolateSubscribers } from '../host/isolate'
import { readonlyOf } from '../host/readonly-store'
import type { Key, Mark } from '../types'

/**
 * Side of its target where a preview sits: `'top'`, `'right'`, `'bottom'` or `'left'`.
 * @experimental
 */
export type HoverPreviewSide = Exclude<AnchorSide, 'center'>

/**
 * Delays of `createHoverPreview`, in milliseconds. Every delay must be finite: `Infinity` is
 * refused with a `RangeError`.
 * @experimental
 */
export interface HoverPreviewDelays {
  /**
   * Time the pointer or the keyboard focus rests on a target before the preview opens.
   * @default 350
   */
  readonly open?: number | undefined
  /**
   * Time after the pointer leaves both the target and the preview before the preview closes.
   * @default 300
   */
  readonly close?: number | undefined
  /**
   * Time the pointer or the focus rests on another target, while the preview is open, before
   * the preview moves to it.
   * @default 100
   */
  readonly switch?: number | undefined
}

/**
 * Options of `createHoverPreview`, but `element`, which stays. `M` is the union of the marks of
 * the graph.
 * @experimental
 */
export interface HoverPreviewSettings<M extends Mark = Mark> {
  /**
   * Graph drawn inside the element: resumed when the preview opens, suspended when it closes. The
   * element stays hidden after an opening until this graph has drawn a frame, so it never shows
   * what it drew for the previous target: mount it with `keepFrame: false`. `null`: none.
   */
  readonly inner?: GraphInstance | null | undefined
  /**
   * Tells whether a node or an edge under the pointer, with the focus, or tapped opens the
   * preview. Defaults to folded groups. Shapes never open it.
   */
  readonly accept?: ((target: GraphTarget<M>) => boolean) | undefined
  /**
   * Delays of opening, closing and moving to another target. Every delay must be finite: `Infinity`
   * is refused with a `RangeError`.
   */
  readonly delay?: HoverPreviewDelays | undefined
  /**
   * Side of the target where the preview sits; it moves to the opposite side when this one lacks
   * room, then slides along it to stay inside the graph: `'top'`, `'right'`, `'bottom'` or
   * `'left'`.
   * @default 'top'
   */
  readonly side?: HoverPreviewSide | undefined
  /**
   * Alignment along the side: `'start'`, `'center'` or `'end'`.
   * @default 'center'
   */
  readonly align?: AnchorAlign | undefined
  /**
   * Distance between the target and the preview, in screen pixels, at least 4.
   * @default 12
   */
  readonly gap?: number | undefined
}

/**
 * Options of `createHoverPreview`. `M` is the union of the marks of the graph.
 * @experimental
 */
export interface HoverPreviewOptions<M extends Mark = Mark> extends HoverPreviewSettings<M> {
  /**
   * Element shown next to the target, which the app styles and fills, such as with a graph. It
   * moves into the anchors of the graph at once and stays there, hidden while the preview is
   * closed. `destroy` takes it out.
   */
  readonly element: HTMLElement
}

/**
 * State of a preview.
 * @experimental
 */
export interface HoverPreviewState {
  /**
   * Node or edge previewed, or `null` while the preview is closed; `graph.datumOf(target)` gives
   * its item.
   */
  readonly target: GraphElement | null
  /**
   * `true` when a tap, a click or the keyboard focus opened the preview, or `open` with `pin`: it
   * stays until a press elsewhere, Escape, `close`, or the target goes away.
   */
  readonly pinned: boolean
}

/**
 * Options of `preview.open`.
 * @experimental
 */
export interface HoverPreviewOpenOptions {
  /**
   * Keeps the preview open until a press elsewhere, Escape or `close`.
   * @default false
   */
  readonly pin?: boolean | undefined
}

/**
 * A preview next to the node or edge under the pointer, made by `createHoverPreview`. `M` is the
 * union of the marks of the graph.
 * @experimental
 */
export interface HoverPreview<M extends Mark = Mark> {
  /** Read-only TanStack Store of the state of the preview. */
  readonly store: ReadonlyStore<HoverPreviewState>
  /**
   * Opens the preview on a node or an edge at once, or moves it there, whatever `accept` says.
   * Nothing happens for a key the graph does not show.
   */
  open(element: GraphElement, options?: HoverPreviewOpenOptions): void
  /** Closes the preview. */
  close(): void
  /**
   * Changes the options, merged with the current ones: a value left out is kept, and `undefined`
   * brings back its default.
   */
  update(settings: HoverPreviewSettings<M>): void
  /**
   * Stops following the graph, takes the element out of it, and leaves the inner graph as it
   * is. The destruction of the graph destroys the preview too.
   */
  destroy(): void
}

interface Point {
  x: number
  y: number
}

interface Press extends Point {
  readonly touch: boolean
}

interface Corridor extends Point {
  readonly rect: DOMRect
  distance: number
}

type Source = 'pointer' | 'focus' | 'press' | 'api'

type Opener = Extract<GraphTarget, { readonly kind: 'node' | 'edge' }>

const caller = 'createHoverPreview'

export const hoverDefaults = {
  open: 350,
  close: 300,
  switch: 100,
  side: 'top',
  align: 'center',
  gap: 12,
} as const

export function foldedGroup(graph: GraphInstance, target: Keyed): boolean {
  return (
    target.kind === 'node' &&
    graph.groups.isFolded(target.key) &&
    graph.groups.children(target.key).length > 0
  )
}
const previewed = new WeakSet<object>()
const sides: readonly HoverPreviewSide[] = ['top', 'right', 'bottom', 'left']
const aligns: readonly AnchorAlign[] = ['start', 'center', 'end']

function delayOf(name: string, value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !(value >= 0) || value === Number.POSITIVE_INFINITY) {
    throw new RangeError(`${caller}: delay.${name} must be a finite number of 0 or more`)
  }
  return value
}

interface Keyed {
  readonly kind: string
  readonly key: Key
}

function same(a: Keyed | null, b: Keyed | null): boolean {
  return a === b || (a !== null && b !== null && a.kind === b.kind && a.key === b.key)
}

function inTriangle(p: Point, a: Point, b: Point, c: Point): boolean {
  const side = (u: Point, v: Point) => (v.x - u.x) * (p.y - u.y) - (v.y - u.y) * (p.x - u.x)
  const ab = side(a, b)
  const bc = side(b, c)
  const ca = side(c, a)
  return (ab >= 0 && bc >= 0 && ca >= 0) || (ab <= 0 && bc <= 0 && ca <= 0)
}

function activeAround(node: HTMLElement): Element | null {
  return (node.getRootNode() as Partial<DocumentOrShadowRoot>).activeElement ?? null
}

function distanceTo(point: Point, rect: DOMRect): number {
  const dx = Math.max(rect.left - point.x, 0, point.x - rect.right)
  const dy = Math.max(rect.top - point.y, 0, point.y - rect.bottom)
  return Math.hypot(dx, dy)
}

function corners(from: Point, rect: DOMRect): readonly [Point, Point] {
  if (from.y >= rect.bottom) {
    return [
      { x: rect.left, y: rect.bottom },
      { x: rect.right, y: rect.bottom },
    ]
  }
  if (from.y <= rect.top) {
    return [
      { x: rect.left, y: rect.top },
      { x: rect.right, y: rect.top },
    ]
  }
  const x = from.x <= rect.left ? rect.left : rect.right
  return [
    { x, y: rect.top },
    { x, y: rect.bottom },
  ]
}

/**
 * Opens `element` next to the node or the edge under the pointer once it rests there, and closes
 * it once the pointer leaves both: the pointer can cross from the target to the preview, over
 * other targets, without closing it. A tap or a click opens it at once and pins it, the keyboard
 * focus opens it after the delay, Escape closes it wherever the focus is (before the graph sees
 * the key), and so does a press elsewhere. It closes as soon as its target goes away (data, folding, zoom, time, layers)
 * or leaves the screen, and when a drag, a lasso, a pan or a pinch starts on the graph. The
 * element sits on its side of the target, inside the graph, and takes the pointer. One preview
 * per graph: throws an `Error` for a second one, a `TypeError` for an unknown `side` or `align`,
 * and a `RangeError` for a negative or infinite delay, or a `gap` below 4.
 * @experimental
 */
export function createHoverPreview<S extends string, M extends Mark>(
  graph: GraphInstance<S, M>,
  options: HoverPreviewOptions<M>,
): HoverPreview<M> {
  const host = graph as unknown as GraphInstance
  const internals = internalsOf(graph, caller)
  if (previewed.has(graph)) {
    throw new Error(`${caller}: this graph has a preview already, destroy it first`)
  }
  const element = options.element
  let inner: GraphInstance | null = null
  let accept: (target: GraphTarget) => boolean = (target) => foldedGroup(host, target)
  let opening: number = hoverDefaults.open
  let closing: number = hoverDefaults.close
  let switching: number = hoverDefaults.switch
  let side: HoverPreviewSide = hoverDefaults.side
  let align: AnchorAlign = hoverDefaults.align
  let gap: number = hoverDefaults.gap

  const store = createStore<HoverPreviewState>({ target: null, pinned: false })
  const readonlyStore = isolateSubscribers(readonlyOf(store))
  let target: GraphElement | null = null
  let pinned = false
  let source: Source = 'api'
  let timer: ReturnType<typeof setTimeout> | undefined
  let waiting: Source | 'close' | null = null
  let ticket = 0
  let pointer: Point | null = null
  let exit: Point | null = null
  let opener: Opener | null = null
  let corridor: Corridor | null = null
  let inside = false
  let blocked = false
  const presses = new Map<number, Press>()
  let hovered = graph.store.state.hovered as GraphTarget | null
  let focused = graph.store.state.focused as GraphTarget | null
  let destroyed = false
  let unwatch: () => void = () => {}

  let given: HoverPreviewSettings<M> = options

  function settle(next: HoverPreviewSettings<M>): void {
    const sideGiven = next.side
    if (sideGiven !== undefined && !sides.includes(sideGiven)) {
      throw new TypeError(`${caller}: side must be 'top', 'right', 'bottom' or 'left'`)
    }
    const alignGiven = next.align
    if (alignGiven !== undefined && !aligns.includes(alignGiven)) {
      throw new TypeError(`${caller}: align must be 'start', 'center' or 'end'`)
    }
    const gapGiven = next.gap
    if (gapGiven !== undefined && !(gapGiven >= 4 && Number.isFinite(gapGiven))) {
      throw new RangeError(`${caller}: gap must be a finite number of 4 or more`)
    }
    const delay = next.delay
    const open = delayOf('open', delay?.open, hoverDefaults.open)
    const close = delayOf('close', delay?.close, hoverDefaults.close)
    const change = delayOf('switch', delay?.switch, hoverDefaults.switch)
    const acceptGiven =
      next.accept ?? ((previewTarget: GraphTarget) => foldedGroup(host, previewTarget))
    const innerGiven = next.inner === undefined ? null : next.inner
    side = sideGiven ?? hoverDefaults.side
    align = alignGiven ?? hoverDefaults.align
    gap = gapGiven ?? hoverDefaults.gap
    opening = open
    closing = close
    switching = change
    accept = acceptGiven as (previewTarget: GraphTarget) => boolean
    if (innerGiven !== inner) {
      const previous = inner
      inner = innerGiven
      previous?.suspend()
      if (target) reveal()
      else inner?.suspend()
    }
  }

  settle(given)
  previewed.add(graph)

  function placement(): AnchorOptions {
    const shift = gap - 4
    const offset =
      side === 'top'
        ? { x: 0, y: -shift }
        : side === 'bottom'
          ? { x: 0, y: shift }
          : side === 'left'
            ? { x: -shift, y: 0 }
            : { x: shift, y: 0 }
    const placed = { side, align, offset, keepInside: true, interactive: target !== null }
    const at = target ?? null
    if (at?.kind === 'edge') return { edge: at.key, ...placed }
    if (at?.kind === 'node') return { node: at.key, ...placed }
    return { point: { x: 0, y: 0 }, ...placed }
  }

  element.style.visibility = 'hidden'
  host.anchors.set(element, placement())

  function publish(): void {
    const state = store.state
    if (state.target === target && state.pinned === pinned) return
    store.setState(() => ({ target, pinned }))
  }

  function cancel(): void {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    waiting = null
  }

  function later(wait: number, kind: Source | 'close', run: () => void): void {
    cancel()
    waiting = kind
    timer = setTimeout(() => {
      timer = undefined
      waiting = null
      if (!destroyed) run()
    }, wait)
  }

  function show(given: GraphElement, pin: boolean, from: Source): void {
    cancel()
    corridor = null
    if (destroyed || (given.kind !== 'node' && given.kind !== 'edge')) return
    const next: GraphElement = { kind: given.kind, key: given.key }
    if (from === 'api' && !host.isShown(next)) return
    const fresh = target === null
    if (!fresh && same(next, target)) {
      if (pin && !pinned) {
        pinned = true
        source = from
        publish()
      }
      return
    }
    target = next
    pinned = pin
    source = from
    opener = from === 'api' ? null : (given as Opener)
    exit = null
    host.anchors.set(element, placement())
    publish()
    if (destroyed || target !== next) return
    if (fresh) reveal()
  }

  function reveal(): void {
    const shown = ++ticket
    const drawing = inner
    if (!drawing) {
      element.style.visibility = ''
      return
    }
    drawing.resume()
    drawing.drawn().then(
      () => {
        if (shown === ticket && target) element.style.visibility = ''
      },
      () => {},
    )
  }

  function close(): void {
    dismiss(element.contains(activeAround(element)))
  }

  function dismiss(refocus: boolean): void {
    cancel()
    corridor = null
    if (target === null) return
    target = null
    pinned = false
    ticket++
    element.style.visibility = 'hidden'
    host.anchors.set(element, placement())
    inner?.suspend()
    if (refocus && !host.destroyed) {
      host.element.focus({ preventScroll: true })
      if (waiting === 'focus') cancel()
    }
    publish()
  }

  function stillAccepted(at: GraphElement): boolean {
    const now =
      hovered && same(hovered, at) ? hovered : focused && same(focused, at) ? focused : opener
    return now !== null && same(now, at) && accept(now)
  }

  function accepted(next: GraphTarget | null): Opener | null {
    if (!next || next.kind === 'shape') return null
    return accept(next) ? next : null
  }

  function startCorridor(): void {
    const from = exit ?? pointer
    if (!from) return
    const rect = element.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    corridor = { x: from.x, y: from.y, rect, distance: distanceTo(pointer ?? from, rect) }
  }

  function expire(): void {
    corridor = null
    if (inside || target === null) return
    const next = accepted(hovered)
    if (next && same(next, target)) return
    if (next) show(next, false, 'pointer')
    else close()
  }

  function inCorridor(): boolean {
    if (!corridor || !pointer) return false
    const [a, b] = corners(corridor, corridor.rect)
    return inTriangle(pointer, corridor, a, b)
  }

  function follow(): void {
    if (destroyed || blocked || presses.size > 0) return
    const next = accepted(hovered)
    if (target === null) {
      if (next) later(opening, 'pointer', () => show(next, false, 'pointer'))
      else if (waiting === 'pointer') cancel()
      return
    }
    if (pinned || inside) return
    if (next && same(next, target)) {
      cancel()
      corridor = null
      return
    }
    if (inCorridor()) {
      later(closing, 'close', expire)
      return
    }
    corridor = null
    if (next) later(switching, 'pointer', () => show(next, false, 'pointer'))
    else later(closing, 'close', expire)
  }

  function onFocus(): void {
    if (destroyed) return
    const next = accepted(focused)
    if (next) {
      if (target && same(next, target)) {
        if (waiting === 'focus') cancel()
        return
      }
      later(target ? switching : opening, 'focus', () => show(next, true, 'focus'))
      return
    }
    if (waiting === 'focus') cancel()
    if (source !== 'focus' || target === null) return
    queueMicrotask(() => {
      if (source === 'focus' && target && !focused && activeAround(host.element) === host.element) {
        close()
      }
    })
  }

  const onBlur = (event: FocusEvent) => {
    if (source === 'focus' && target && !element.contains(event.relatedTarget as Node | null)) {
      close()
    }
  }

  const onFocusOut = (event: FocusEvent) => {
    const next = event.relatedTarget as Node | null
    if (source !== 'focus' || !target || !next) return
    if (!element.contains(next) && !host.element.contains(next)) dismiss(false)
  }

  const subscription = graph.store.subscribe((state) => {
    const nextHovered = state.hovered as GraphTarget | null
    const nextFocused = state.focused as GraphTarget | null
    if (!same(nextHovered, hovered)) {
      const left = target !== null && same(hovered, target)
      hovered = nextHovered
      if (left && !pinned && !inside) startCorridor()
      follow()
    }
    if (!same(nextFocused, focused)) {
      focused = nextFocused
      onFocus()
    }
  })

  const onClick = graph.on('click', (event) => {
    const next = accepted(event.target as GraphTarget | null)
    if (next) show(next, true, 'press')
    else close()
  })
  const onDrag = graph.on('dragstart', () => {
    blocked = true
    close()
  })
  const onSurface = graph.on('surfacechange', () => close())

  function within(rect: DOMRect, x: number, y: number): boolean {
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
  }

  function onGraph(event: PointerEvent): boolean {
    const node = event.target as Node | null
    if (!node) return false
    if (host.element.contains(node)) return true
    return (
      node instanceof HTMLCanvasElement &&
      within(host.element.getBoundingClientRect(), event.clientX, event.clientY)
    )
  }

  const onPointerDown = (event: PointerEvent) => {
    if (element.contains(event.target as Node)) return
    if (!onGraph(event)) {
      close()
      return
    }
    presses.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
      touch: event.pointerType === 'touch',
    })
    if (target === null || waiting !== 'close') cancel()
    if (presses.size > 1) {
      blocked = true
      close()
    }
  }

  const onPointerMove = (event: PointerEvent) => {
    if (target !== null && same(hovered, target)) exit = pointer
    pointer = { x: event.clientX, y: event.clientY }
    const press = presses.get(event.pointerId)
    if (press) {
      const reach = press.touch ? 10 : 4
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > reach) {
        blocked = true
        close()
      }
      return
    }
    if (!corridor || target === null || pinned || inside) return
    if (!inCorridor()) {
      corridor = null
      follow()
      return
    }
    const distance = distanceTo(pointer, corridor.rect)
    if (distance < corridor.distance) {
      corridor.distance = distance
      later(closing, 'close', expire)
    }
  }

  const onPointerUp = (event: PointerEvent) => {
    if (!presses.delete(event.pointerId) || presses.size > 0) return
    if (blocked) {
      blocked = false
      queueMicrotask(follow)
    }
  }

  const onEnter = () => {
    inside = true
    corridor = null
    if (target !== null && !pinned) cancel()
  }

  const onLeave = () => {
    inside = false
    follow()
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || target === null) return
    if (host.element.contains(event.target as Node)) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    close()
  }

  window.addEventListener('pointerdown', onPointerDown, true)
  window.addEventListener('pointermove', onPointerMove, { capture: true, passive: true })
  window.addEventListener('pointerup', onPointerUp, true)
  window.addEventListener('pointercancel', onPointerUp, true)
  element.addEventListener('pointerenter', onEnter)
  element.addEventListener('pointerleave', onLeave)
  element.addEventListener('focusout', onFocusOut)
  host.element.addEventListener('blur', onBlur)
  window.addEventListener('keydown', onKeyDown, true)

  function offScreen(at: GraphElement): boolean {
    const { width, height } = host.store.state
    const onScreen = (point: Point): boolean =>
      point.x >= 0 && point.y >= 0 && point.x <= width && point.y <= height
    if (at.kind === 'node') {
      const place = host.positions.get(at.key)
      if (!place) return true
      return !onScreen(host.view.toScreen(place))
    }
    if (at.kind === 'edge') {
      const index = internals.indexOf('edges', at.key)
      if (index < 0) return true
      const { edges } = internals.scene
      const { positions } = internals
      const from = edges.source[index] as number
      const to = edges.target[index] as number
      const middle = {
        x: (positions.x(from) + positions.x(to)) / 2,
        y: (positions.y(from) + positions.y(to)) / 2,
      }
      return !onScreen(host.view.toScreen(middle))
    }
    return false
  }

  unwatch = internals.watch({
    frame() {
      const at = target
      if (at === null) return
      if (!host.isShown(at) || offScreen(at) || (source !== 'api' && !stillAccepted(at))) close()
    },
    destroy: () => destroy(),
  })

  function destroy(): void {
    if (destroyed) return
    destroyed = true
    cancel()
    ticket++
    subscription.unsubscribe()
    onClick()
    onDrag()
    onSurface()
    unwatch()
    window.removeEventListener('pointerdown', onPointerDown, true)
    window.removeEventListener('pointermove', onPointerMove, true)
    window.removeEventListener('pointerup', onPointerUp, true)
    window.removeEventListener('pointercancel', onPointerUp, true)
    element.removeEventListener('pointerenter', onEnter)
    element.removeEventListener('pointerleave', onLeave)
    element.removeEventListener('focusout', onFocusOut)
    host.element.removeEventListener('blur', onBlur)
    window.removeEventListener('keydown', onKeyDown, true)
    previewed.delete(graph)
    host.anchors.remove(element)
    element.style.visibility = ''
    target = null
    pinned = false
    publish()
  }

  return {
    store: readonlyStore,
    open(next, openOptions) {
      show(next, openOptions?.pin === true, 'api')
    },
    close,
    update(settings) {
      if (destroyed) return
      const next: HoverPreviewSettings<M> = { ...given, ...settings }
      settle(next)
      given = next
      if (target) host.anchors.set(element, placement())
    },
    destroy,
  }
}
