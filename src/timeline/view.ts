import { wheelPixels } from '../core/view'
import { listenPinch } from '../dom/gestures'
import { themeColor } from '../theme/tokens'
import type { TimeWindow } from '../types'
import type { TimeUnit } from './calendar'
import type { Timeline, TimelineBin, TimelineEnd, TimelineKind, TimelineState } from './index'

/**
 * Text of a time: `'tick'` for a tick of the bar, `'value'` for the value of a handle read by
 * assistive technologies. `unit` is the calendar unit of the ticks, or of the bins for a value.
 */
export type TimelineFormat = (time: number, unit: TimeUnit, use: 'tick' | 'value') => string

/** Accessible names of the controls of a timeline. The timeline writes no text of its own. */
export interface TimelineLabels {
  /** Name of the play button. */
  readonly play?: string | undefined
  /** Name of the handle of the start of the window. */
  readonly start?: string | undefined
  /** Name of the handle of the end of the window. */
  readonly end?: string | undefined
  /** Name of the window, which moves both ends at once. */
  readonly window?: string | undefined
  /** Name of the cursor, the handle of the moment with `instant`. */
  readonly cursor?: string | undefined
  /** Name of the group of buttons that hide or show the kinds of events. */
  readonly kinds?: string | undefined
  /**
   * Text of the window for assistive technologies, from the texts of its ends. Defaults to both
   * texts separated by a comma.
   */
  readonly range?: ((start: string, end: string) => string) | undefined
}

/** Options of `mountTimeline`. */
export interface TimelineViewOptions {
  /** Accessible names of the controls. */
  readonly labels?: TimelineLabels | undefined
  /** Accessible name of the whole timeline. */
  readonly ariaLabel?: string | undefined
  /**
   * Text of ticks and values. Defaults to dates and times written by `Intl.DateTimeFormat` for the
   * language of the page, as precise as the unit.
   */
  readonly format?: TimelineFormat | undefined
  /**
   * Height of the histogram, in CSS pixels.
   * @default 48
   */
  readonly height?: number | undefined
  /**
   * The wheel and a trackpad pinch zoom the bar around the pointer, and Shift with the wheel or a
   * horizontal swipe pans it.
   * @default true
   */
  readonly wheel?: boolean | undefined
  /**
   * Brushing and dragging snap the ends of the window to the bins. Alt turns snapping off for the
   * time of a gesture.
   * @default true
   */
  readonly snap?: boolean | undefined
  /**
   * Shows a button for each kind of event, which hides or shows it, when the events have more
   * than one kind.
   * @default true
   */
  readonly legend?: boolean | undefined
  /** Text of a kind of event in the buttons of the kinds. Defaults to the kind itself. */
  readonly kindText?: ((kind: string) => string) | undefined
}

/** A timeline in the page, made by `mountTimeline`. */
export interface TimelineView {
  /** The element of the timeline, for the application to place. */
  readonly element: HTMLElement
  /**
   * Changes the options: an option left out keeps its current value, an option set to `undefined`
   * returns to its default.
   */
  update(options?: TimelineViewOptions): void
  /** Removes the element. The timeline itself stays. */
  destroy(): void
}

const svgNamespace = 'http://www.w3.org/2000/svg'
const viewWidth = 1000
const dragSlop = 3
const pageStep = 10
const wheelScale = 300
const targetSize = 24
const trackGap = 8
const handleReach = 4
let clips = 0
const border = `color-mix(in srgb, ${themeColor('ink')} 16%, transparent)`
const rootStyle = `display:grid;grid-template-columns:auto 1fr;column-gap:8px;row-gap:2px;align-items:center;box-sizing:border-box;padding:6px 10px;border:1px solid ${border};border-radius:4px;background:${themeColor('paper-raised')};color:${themeColor('ink')};font:11px/1.3 ${themeColor('font')};max-width:100%;user-select:none;-webkit-user-select:none`
const buttonStyle = `display:grid;place-items:center;width:28px;height:28px;padding:0;border:1px solid ${border};border-radius:50%;background:none;color:inherit;cursor:pointer`
const trackStyle = 'position:relative;touch-action:none;cursor:crosshair;min-width:0'
const brushStyle = `position:absolute;top:0;bottom:0;box-sizing:border-box;min-width:2px;border-inline:1px solid ${themeColor('accent')};background:color-mix(in srgb, ${themeColor('accent')} 10%, transparent);cursor:grab;outline-offset:1px;forced-color-adjust:none`
const wholeStyle = 'position:absolute;inset:0;pointer-events:none;outline-offset:1px'
const handleStyle = `position:absolute;top:50%;width:8px;height:22px;margin-left:-4px;transform:translateY(-50%);box-sizing:border-box;border:1px solid ${themeColor('accent')};border-radius:3px;background:${themeColor('paper-raised')};cursor:ew-resize;outline-offset:1px;forced-color-adjust:none`
const cursorStyle = `position:absolute;top:0;bottom:0;width:12px;margin-left:-6px;background:linear-gradient(${themeColor('accent')},${themeColor('accent')}) center/2px 100% no-repeat;cursor:ew-resize;outline-offset:1px;forced-color-adjust:none`
const gripStyle = `position:absolute;width:${targetSize}px;height:${targetSize}px`
const targetStyle = `min-width:${targetSize}px;min-height:${targetSize}px`
const legendStyle = 'grid-column:2;display:flex;flex-wrap:wrap;gap:2px 10px'
const kindStyle =
  'display:inline-flex;align-items:center;gap:4px;padding:1px 2px;border:0;background:none;color:inherit;font:inherit;cursor:pointer'
const swatchStyle =
  'display:inline-block;width:8px;height:8px;border-radius:2px;forced-color-adjust:none'
const ticksStyle = `grid-column:2;position:relative;height:14px;overflow:hidden;color:${themeColor('ink-muted')}`
const tickStyle = `position:absolute;top:0;padding-left:3px;border-left:1px solid ${border};white-space:nowrap`
const fills = {
  nodes: `color-mix(in srgb, ${themeColor('ink')} 30%, transparent)`,
  edges: `color-mix(in srgb, ${themeColor('ink')} 12%, transparent)`,
  nodesInside: themeColor('accent'),
  edgesInside: `color-mix(in srgb, ${themeColor('accent')} 38%, transparent)`,
}
const faded = (color: string) => `color-mix(in srgb, ${color} 35%, transparent)`
const playIcon = 'M5 3.5v9l8-4.5z'
const pauseIcon = 'M4.5 3.5h2.5v9H4.5zM9 3.5h2.5v9H9z'

const formats = new Map<string, Intl.DateTimeFormat>()

function formatter(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const language = document.documentElement.lang || undefined
  const key = `${language ?? ''}|${JSON.stringify(options)}`
  let format = formats.get(key)
  if (!format) {
    format = new Intl.DateTimeFormat(language, options)
    formats.set(key, format)
  }
  return format
}

function tickOptions(time: number, unit: TimeUnit): Intl.DateTimeFormatOptions {
  const date = new Date(time)
  if (unit === 'year') return { year: 'numeric' }
  if (unit === 'month') return date.getMonth() === 0 ? { year: 'numeric' } : { month: 'short' }
  if (unit === 'week' || unit === 'day') return { day: 'numeric', month: 'short' }
  if (unit === 'hour' || unit === 'minute') {
    return date.getHours() === 0 && date.getMinutes() === 0
      ? { day: 'numeric', month: 'short' }
      : { hour: '2-digit', minute: '2-digit' }
  }
  if (unit === 'second') return { hour: '2-digit', minute: '2-digit', second: '2-digit' }
  return { minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3 }
}

function valueOptions(unit: TimeUnit): Intl.DateTimeFormatOptions {
  if (unit === 'year') return { year: 'numeric' }
  if (unit === 'month') return { month: 'long', year: 'numeric' }
  if (unit === 'week' || unit === 'day') return { dateStyle: 'long' }
  if (unit === 'hour' || unit === 'minute') return { dateStyle: 'long', timeStyle: 'short' }
  if (unit === 'second') return { dateStyle: 'long', timeStyle: 'medium' }
  return { hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3 }
}

function defaultFormat(time: number, unit: TimeUnit, use: 'tick' | 'value'): string {
  return formatter(use === 'tick' ? tickOptions(time, unit) : valueOptions(unit)).format(time)
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  style: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.style.cssText = style
  return node
}

function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Readonly<Record<string, string | number>> = {},
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(svgNamespace, tag)
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value))
  return node
}

function gripOf(node: HTMLElement): HTMLElement {
  const grip = element('div', gripStyle)
  node.append(grip)
  return grip
}

type Drag =
  | { readonly kind: 'cursor' }
  | { readonly kind: 'start'; readonly other: number | null }
  | { readonly kind: 'end'; readonly other: number | null }
  | { readonly kind: 'move'; readonly from: number; readonly window: TimeWindow }
  | { readonly kind: 'brush'; readonly from: number; readonly x: number; moved: boolean }

/**
 * Renders a timeline in a plain element styled by the `--graph-…` tokens: a play button, a
 * histogram of nodes and edges over time, or of events stacked by kind, the window as a brush with
 * two handles or the moment as a cursor, and ticks. The window moves by pointer and keyboard, which
 * also creates it with the arrows and removes it with Delete; the wheel zooms the bar.
 */
export function mountTimeline<E>(
  timeline: Timeline<E>,
  options: TimelineViewOptions = {},
): TimelineView {
  let settings = options
  let destroyed = false
  let drag: Drag | null = null
  let shownBins: readonly TimelineBin[] | null = null
  let shownTicks: TimelineState['ticks'] | null = null
  let shownKinds: readonly TimelineKind[] | null = null
  let kindButtons: HTMLButtonElement[] = []
  let spread: HTMLElement | null = null
  const clipId = `graph-timeline-clip-${++clips}`

  const root = element('div', rootStyle)
  root.setAttribute('data-graph-timeline', '')
  root.setAttribute('role', 'group')
  const button = element('button', buttonStyle)
  button.type = 'button'
  const icon = svg('svg', { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': 'true' })
  const iconPath = svg('path', { d: playIcon, fill: 'currentColor' })
  icon.append(iconPath)
  button.append(icon)
  const track = element('div', trackStyle)
  const chart = svg('svg', {
    viewBox: `0 0 ${viewWidth} 100`,
    preserveAspectRatio: 'none',
    'aria-hidden': 'true',
  })
  chart.style.cssText = 'display:block;width:100%;height:100%;forced-color-adjust:none'
  const clip = svg('clipPath', { id: clipId })
  const clipRect = svg('rect', { x: 0, y: 0, width: viewWidth, height: 100 })
  clip.append(clipRect)
  const base = svg('g')
  const inside = svg('g', { 'clip-path': `url(#${clipId})` })
  chart.append(clip, base, inside)
  const brush = element('div', brushStyle)
  const startHandle = element('div', handleStyle)
  const endHandle = element('div', handleStyle)
  for (const node of [brush, startHandle, endHandle]) {
    node.tabIndex = 0
    node.setAttribute('role', 'slider')
    node.setAttribute('aria-orientation', 'horizontal')
  }
  const cursor = element('div', cursorStyle)
  const startGrip = gripOf(startHandle)
  const endGrip = gripOf(endHandle)
  const cursorGrip = gripOf(cursor)
  cursor.tabIndex = 0
  cursor.setAttribute('role', 'slider')
  cursor.setAttribute('aria-orientation', 'horizontal')
  cursor.setAttribute('data-part', 'cursor')
  const sliders = [brush, startHandle, endHandle, cursor]
  brush.setAttribute('data-part', 'window')
  startHandle.setAttribute('data-part', 'start')
  endHandle.setAttribute('data-part', 'end')
  track.append(chart, brush, startHandle, endHandle, cursor)
  const ticks = element('div', ticksStyle)
  ticks.setAttribute('aria-hidden', 'true')
  const legend = element('div', legendStyle)
  legend.setAttribute('role', 'group')
  legend.setAttribute('data-part', 'kinds')
  legend.hidden = true
  root.append(button, track, ticks, legend)

  function format(time: number, unit: TimeUnit, use: 'tick' | 'value'): string {
    return (settings.format ?? defaultFormat)(time, unit, use)
  }

  function share(time: number, state: TimelineState): number {
    const range = state.range
    if (!range) return 0
    return (time - range.start) / (range.end - range.start)
  }

  function drawEvents(state: TimelineState): void {
    let most = 0
    for (const bin of state.bins) most = Math.max(most, bin.events)
    if (most === 0) return
    for (const bin of state.bins) {
      const x = share(bin.start, state) * viewWidth
      const width = Math.max(0, (share(bin.end, state) - share(bin.start, state)) * viewWidth)
      const gap = width > 4 ? width * 0.12 : 0
      let top = 100
      state.kinds.forEach((kind, id) => {
        const count = bin.kinds[id] ?? 0
        if (kind.hidden || count === 0) return
        const height = (count / most) * 100
        top -= height
        const bar = (color: string) => {
          const rect = svg('rect', {
            x: x + gap / 2,
            y: top,
            width: Math.max(0, width - gap),
            height,
            fill: 'currentColor',
          })
          rect.style.color = color
          return rect
        }
        base.append(bar(faded(kind.color)))
        inside.append(bar(kind.color))
      })
    }
  }

  function drawBins(state: TimelineState): void {
    base.replaceChildren()
    inside.replaceChildren()
    if (state.kinds.length > 0) {
      drawEvents(state)
      return
    }
    let most = 0
    for (const bin of state.bins) most = Math.max(most, bin.nodes + bin.edges)
    if (most === 0) return
    for (const bin of state.bins) {
      const x = share(bin.start, state) * viewWidth
      const width = Math.max(0, (share(bin.end, state) - share(bin.start, state)) * viewWidth)
      const nodes = (bin.nodes / most) * 100
      const edges = (bin.edges / most) * 100
      const gap = width > 4 ? width * 0.12 : 0
      const bar = (y: number, height: number, fill: string) =>
        svg('rect', { x: x + gap / 2, y, width: Math.max(0, width - gap), height, fill })
      if (edges > 0) {
        base.append(bar(100 - nodes - edges, edges, fills.edges))
        inside.append(bar(100 - nodes - edges, edges, fills.edgesInside))
      }
      if (nodes > 0) {
        base.append(bar(100 - nodes, nodes, fills.nodes))
        inside.append(bar(100 - nodes, nodes, fills.nodesInside))
      }
    }
  }

  function drawTicks(state: TimelineState): void {
    ticks.replaceChildren()
    for (const tick of state.ticks) {
      const label = element('span', tickStyle)
      label.style.left = `${share(tick.time, state) * 100}%`
      label.textContent = format(tick.time, tick.unit, 'tick')
      ticks.append(label)
    }
  }

  function setValue(node: HTMLElement, now: number, min: number, max: number, text: string): void {
    node.setAttribute('aria-valuemin', String(Math.round(min)))
    node.setAttribute('aria-valuemax', String(Math.round(max)))
    node.setAttribute('aria-valuenow', String(Math.round(now)))
    node.setAttribute('aria-valuetext', text)
  }

  function label(node: HTMLElement, name: string | undefined): void {
    if (name) node.setAttribute('aria-label', name)
    else node.removeAttribute('aria-label')
  }

  function drawKinds(state: TimelineState): void {
    const kinds = state.kinds
    legend.hidden = settings.legend === false || kinds.length < 2
    const previous = shownKinds
    shownKinds = kinds
    const same =
      previous !== null &&
      previous.length === kinds.length &&
      previous.every((entry, index) => entry.kind === kinds[index]?.kind)
    if (!same) {
      kindButtons = kinds.map((entry) => {
        const node = element('button', `${kindStyle};${targetStyle}`)
        node.type = 'button'
        node.setAttribute('data-kind', entry.kind)
        const swatch = element('span', swatchStyle)
        swatch.setAttribute('aria-hidden', 'true')
        const text = element('span', '')
        text.textContent = settings.kindText ? settings.kindText(entry.kind) : entry.kind
        node.append(swatch, text)
        return node
      })
      legend.replaceChildren(...kindButtons)
    }
    kinds.forEach((entry, index) => {
      const node = kindButtons[index]
      if (!node) return
      node.setAttribute('aria-pressed', String(!entry.hidden))
      node.style.opacity = entry.hidden ? '0.5' : ''
      const swatch = node.firstElementChild as HTMLElement | null
      if (swatch) swatch.style.backgroundColor = entry.color
    })
  }

  function show(shown: readonly HTMLElement[]): void {
    const active = (root.getRootNode() as Partial<DocumentOrShadowRoot>).activeElement
    const main = shown[0]
    let lost = false
    for (const node of sliders) {
      node.hidden = !shown.includes(node)
      if (node.hidden && node === active) lost = true
    }
    if (lost) main?.focus({ preventScroll: true })
  }

  function spreadOver(node: HTMLElement | null): void {
    if (node === spread) return
    if (spread) spread.style.cssText = spread === cursor ? cursorStyle : brushStyle
    if (node) node.style.cssText = wholeStyle
    spread = node
  }

  function paint(state: TimelineState): void {
    const pressed = String(state.playing)
    if (button.getAttribute('aria-pressed') !== pressed) {
      button.setAttribute('aria-pressed', pressed)
      iconPath.setAttribute('d', state.playing ? pauseIcon : playIcon)
    }
    button.disabled = state.extent === null
    const window = state.window
    const range = state.range
    const extent = state.extent
    const low = range && extent ? Math.min(extent.start, range.start) : 0
    const high = range && extent ? Math.max(extent.end, range.end) : 0
    const valueText = (time: number) => format(time, state.unit, 'value')
    const join = settings.labels?.range ?? ((a: string, b: string) => `${a}, ${b}`)
    if (!window || !range || !extent) {
      clipRect.setAttribute('x', '0')
      clipRect.setAttribute('width', String(viewWidth))
      const whole = range && extent ? (state.instant ? cursor : brush) : null
      spreadOver(whole)
      show(whole ? [whole] : [])
      if (whole) setValue(whole, low, low, high, join(valueText(low), valueText(high)))
      return
    }
    spreadOver(null)
    if (state.instant) {
      show([cursor])
      const at = window.start ?? window.end ?? range.start
      const to = Math.max(0, Math.min(1, share(at, state)))
      clipRect.setAttribute('x', '0')
      clipRect.setAttribute('width', String(to * viewWidth))
      cursor.style.left = `${to * 100}%`
      setValue(cursor, at, low, high, valueText(at))
      return
    }
    const from = Math.max(0, Math.min(1, window.start === null ? 0 : share(window.start, state)))
    const to = Math.max(from, Math.min(1, window.end === null ? 1 : share(window.end, state)))
    clipRect.setAttribute('x', String(from * viewWidth))
    clipRect.setAttribute('width', String((to - from) * viewWidth))
    show([
      brush,
      ...(window.start === null ? [] : [startHandle]),
      ...(window.end === null ? [] : [endHandle]),
    ])
    brush.style.left = `${from * 100}%`
    brush.style.width = `${(to - from) * 100}%`
    startHandle.style.left = `${from * 100}%`
    endHandle.style.left = `${to * 100}%`
    const start = window.start ?? low
    const end = window.end ?? high
    const startText = valueText(start)
    const endText = valueText(end)
    setValue(startHandle, start, low, end, startText)
    setValue(endHandle, end, start, high, endText)
    setValue(brush, start, low, high, join(startText, endText))
  }

  function placeGrips(state: TimelineState): void {
    const window = state.window
    if (!window || !state.range) return
    const within = (time: number | null, open: number) =>
      time === null ? open : Math.max(0, Math.min(1, share(time, state)))
    const from = within(window.start, 0)
    const to = within(window.end, 1)
    const width = from < 0.1 || to > 0.9 ? track.clientWidth : Number.POSITIVE_INFINITY
    const lack = (reach: number, room: number) => Math.max(0, reach - trackGap - room * width)
    const inward = Math.max(0, ((to - from) * width) / 3 - handleReach)
    const place = (grip: HTMLElement, side: 'left' | 'right', room: number) => {
      const missing = lack(targetSize - handleReach, room)
      const pulled = Math.min(inward, missing)
      grip.style.cssText = `${gripStyle};top:-2px`
      grip.style.width = `${targetSize - missing + pulled}px`
      grip.style[side] = `${-1 - pulled}px`
    }
    place(startGrip, 'right', from)
    place(endGrip, 'left', 1 - to)
    const half = targetSize / 2
    const shift = lack(half, from) - lack(half, 1 - from)
    cursorGrip.style.cssText = `${gripStyle};height:100%;left:${shift - half + 6}px`
  }

  const onEnter = () => placeGrips(timeline.store.state)

  function render(): void {
    if (destroyed) return
    const state = timeline.store.state
    if (state.bins !== shownBins) {
      shownBins = state.bins
      drawBins(state)
    }
    if (state.ticks !== shownTicks) {
      shownTicks = state.ticks
      drawTicks(state)
    }
    if (state.kinds !== shownKinds) drawKinds(state)
    paint(state)
    placeGrips(state)
  }

  function applySettings(): void {
    label(root, settings.ariaLabel)
    label(button, settings.labels?.play)
    label(startHandle, settings.labels?.start)
    label(endHandle, settings.labels?.end)
    label(brush, settings.labels?.window)
    label(cursor, settings.labels?.cursor)
    label(legend, settings.labels?.kinds)
    track.style.height = `${Math.max(8, settings.height ?? 48)}px`
  }

  function timeAt(clientX: number): number {
    const state = timeline.store.state
    const range = state.range
    if (!range) return 0
    const box = track.getBoundingClientRect()
    const ratio = box.width > 0 ? (clientX - box.left) / box.width : 0
    return range.start + Math.max(0, Math.min(1, ratio)) * (range.end - range.start)
  }

  function snapTime(time: number, free: boolean): number {
    if (free || settings.snap === false) return time
    const bins = timeline.store.state.bins
    let best = time
    let distance = Number.POSITIVE_INFINITY
    for (const bin of bins) {
      for (const edge of [bin.start, bin.end]) {
        const gap = Math.abs(edge - time)
        if (gap < distance) {
          best = edge
          distance = gap
        }
      }
    }
    return best
  }

  function partOf(target: EventTarget | null): string | null {
    const node = (target as HTMLElement | null)?.closest?.('[data-part]')
    return node && track.contains(node) ? node.getAttribute('data-part') : null
  }

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || !timeline.store.state.range) return
    const part = partOf(event.target)
    const window = timeline.store.state.window
    const time = timeAt(event.clientX)
    if (timeline.store.state.instant) {
      drag = { kind: 'cursor' }
      const at = snapTime(time, event.altKey)
      timeline.set({ start: at, end: at })
    } else if (window && part === 'start') {
      drag = { kind: 'start', other: window.end }
    } else if (window && part === 'end') {
      drag = { kind: 'end', other: window.start }
    } else if (window && part === 'window') {
      drag = { kind: 'move', from: time, window }
      brush.style.cursor = 'grabbing'
    } else {
      drag = { kind: 'brush', from: snapTime(time, event.altKey), x: event.clientX, moved: false }
    }
    track.setPointerCapture?.(event.pointerId)
    event.preventDefault()
  }

  function shifted(window: TimeWindow, by: number): TimeWindow {
    return {
      start: window.start === null ? null : window.start + by,
      end: window.end === null ? null : window.end + by,
    }
  }

  const onPointerMove = (event: PointerEvent) => {
    const current = drag
    if (!current) return
    const time = timeAt(event.clientX)
    const free = event.altKey
    if (current.kind === 'cursor') {
      const at = snapTime(time, free)
      timeline.set({ start: at, end: at })
    } else if (current.kind === 'start') {
      const at = snapTime(time, free)
      const other = current.other
      timeline.set({ start: other === null ? at : Math.min(at, other), end: other })
    } else if (current.kind === 'end') {
      const at = snapTime(time, free)
      const other = current.other
      timeline.set({ start: other, end: other === null ? at : Math.max(at, other) })
    } else if (current.kind === 'move') {
      const { window } = current
      const anchor = window.start ?? window.end ?? time
      timeline.set(shifted(window, snapTime(anchor + time - current.from, free) - anchor))
    } else {
      if (!current.moved && Math.abs(event.clientX - current.x) < dragSlop) return
      current.moved = true
      timeline.brush(current.from, snapTime(time, free))
    }
  }

  const onPointerUp = (event: PointerEvent) => {
    const current = drag
    drag = null
    brush.style.cursor = 'grab'
    if (track.hasPointerCapture?.(event.pointerId)) track.releasePointerCapture(event.pointerId)
    if (current?.kind !== 'brush' || current.moved) return
    const time = timeAt(event.clientX)
    const state = timeline.store.state
    const window = state.window
    if (window && window.start !== null && window.end !== null) {
      const half = (window.end - window.start) / 2
      timeline.set(shifted(window, snapTime(time - half, event.altKey) - window.start))
      return
    }
    const bin = state.bins.find((candidate) => time >= candidate.start && time < candidate.end)
    if (bin) timeline.brush(bin.start, bin.end)
  }

  const onWheel = (event: WheelEvent) => {
    if (settings.wheel === false || !timeline.store.state.range) return
    event.preventDefault()
    if (event.ctrlKey && pinchGestures.active) return
    const range = timeline.store.state.range
    const box = track.getBoundingClientRect()
    const deltaX = wheelPixels(event.deltaX, event.deltaMode, box.width)
    const deltaY = wheelPixels(event.deltaY, event.deltaMode, box.height)
    const horizontal = event.shiftKey || Math.abs(deltaX) > Math.abs(deltaY)
    if (horizontal) {
      const delta = event.shiftKey && deltaX === 0 ? deltaY : deltaX
      if (box.width > 0) timeline.pan((delta / box.width) * (range.end - range.start))
      return
    }
    timeline.zoom(2 ** (-deltaY / wheelScale), timeAt(event.clientX))
  }

  const pinchGestures = listenPinch(track, {
    start: () => settings.wheel !== false && timeline.store.state.range !== null,
    change: ({ factor, clientX }) =>
      timeline.zoom(factor, clientX === null ? undefined : timeAt(clientX)),
  })

  function keyEnd(part: string | null): TimelineEnd | null {
    if (part === 'start' || part === 'end') return part
    return part === 'window' || part === 'cursor' ? 'both' : null
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const end = keyEnd(partOf(event.target))
    if (!end) return
    const state = timeline.store.state
    const window = state.window
    const extent = state.extent
    let handled = true
    const forward = event.key === 'ArrowRight' || event.key === 'ArrowUp'
    const backward = event.key === 'ArrowLeft' || event.key === 'ArrowDown'
    if (event.shiftKey && end === 'both' && state.kinds.length > 0 && (forward || backward)) {
      timeline.stepEvent(forward ? 1 : -1)
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') timeline.nudge(end, 1)
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') timeline.nudge(end, -1)
    else if (event.key === 'PageUp') timeline.nudge(end, pageStep)
    else if (event.key === 'PageDown') timeline.nudge(end, -pageStep)
    else if (event.key === 'Delete' || event.key === 'Backspace') {
      if (window) timeline.clear()
      else handled = false
    } else if ((event.key === 'Home' || event.key === 'End') && extent) {
      const target = event.key === 'Home' ? extent.start : extent.end
      if (!window) timeline.nudge(end, event.key === 'Home' ? 1 : -1)
      else if (end === 'both') {
        const at = event.key === 'Home' ? window.start : window.end
        if (at !== null) timeline.set(shifted(window, target - at))
      } else if (end === 'start') {
        timeline.set({ start: Math.min(target, window.end ?? target), end: window.end })
      } else {
        timeline.set({ start: window.start, end: Math.max(target, window.start ?? target) })
      }
    } else handled = false
    if (handled) event.preventDefault()
  }

  const onClick = () => timeline.toggle()

  const onKind = (event: MouseEvent) => {
    const node = (event.target as Element | null)?.closest('[data-kind]') ?? null
    const kind = node?.getAttribute('data-kind')
    if (node && kind !== null && kind !== undefined && legend.contains(node)) {
      timeline.toggleKind(kind)
    }
  }

  track.addEventListener('pointerdown', onPointerDown)
  track.addEventListener('pointermove', onPointerMove)
  track.addEventListener('pointerup', onPointerUp)
  track.addEventListener('pointercancel', onPointerUp)
  track.addEventListener('wheel', onWheel, { passive: false })
  track.addEventListener('keydown', onKeyDown)
  root.addEventListener('pointerenter', onEnter)
  button.addEventListener('click', onClick)
  legend.addEventListener('click', onKind)
  const subscription = timeline.store.subscribe(render)

  applySettings()
  render()

  return {
    element: root,
    update(next = {}) {
      if (destroyed) return
      settings = { ...settings, ...next }
      shownBins = null
      shownTicks = null
      shownKinds = null
      applySettings()
      render()
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      subscription.unsubscribe()
      track.removeEventListener('pointerdown', onPointerDown)
      track.removeEventListener('pointermove', onPointerMove)
      track.removeEventListener('pointerup', onPointerUp)
      track.removeEventListener('pointercancel', onPointerUp)
      track.removeEventListener('wheel', onWheel)
      pinchGestures.stop()
      track.removeEventListener('keydown', onKeyDown)
      root.removeEventListener('pointerenter', onEnter)
      button.removeEventListener('click', onClick)
      legend.removeEventListener('click', onKind)
      root.remove()
    },
  }
}
