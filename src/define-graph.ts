import { checkOptions } from './check-options'
import { badgeCorners } from './core/badges'
import { dashCodes } from './core/columns'
import { historyEngineOf } from './core/history'
import { maxLooks } from './core/looks'
import { maxLayerSlots } from './core/mark-layers'
import { shapeEngineOf } from './core/shape-engine'
import { type SizeScaleOptions, sizeSlots } from './core/size-scale'
import { spreadGap } from './core/spread'
import {
  byKind,
  freeStateNames,
  isBuiltInState,
  maxFreeStates,
  partialStateNames,
} from './core/state-names'
import { type TiltDefinition, type TiltEngine, tiltEngineOf } from './core/tilt-engine'
import { resolvePadding } from './core/view'
import { leastWidth, type WidthScaleOptions, widthSlots } from './core/width-scale'
import { withoutUndefined } from './core/without-undefined'
import { dev } from './dev'
import type {
  ResolvedBackground,
  ResolvedBridges,
  ResolvedDefinition,
  ResolvedInteraction,
  ResolvedLens,
  ResolvedPadding,
  ResolvedSpread,
  ResolvedSupportStates,
  ResolvedTimeOptions,
  ResolvedTransitions,
  ResolvedViewLimits,
} from './resolved-definition'
import { themeColor } from './theme/tokens'
import type {
  AutoFit,
  BackgroundOptions,
  Badge,
  BadgeCorner,
  BridgeOptions,
  EdgeMark,
  FitPadding,
  GraphDefinition,
  GraphDefinitionOptions,
  InteractionOptions,
  KeyboardOptions,
  LassoOptions,
  LensOptions,
  Mark,
  NodeStateStyle,
  PixelRatioOption,
  SpreadOptions,
  StateBadges,
  StateKindStyles,
  StateLook,
  StateStyle,
  StateStyles,
  SupportStateOptions,
  TimeOptions,
  TransitionOptions,
  ViewBounds,
  ViewLimitOptions,
  WheelMode,
} from './types'

const defaultZoomSpeed = 1
const defaultAutoPanSpeed = 1
const defaultMinZoom = 1e-3
const defaultMaxZoom = 64
const wheelModes: readonly WheelMode[] = ['zoom', 'pan', 'page']
const autoFits: readonly AutoFit[] = ['first', 'layouts', 'never']
const defaultPadding = 32
export const defaultViewPadding: ResolvedPadding = Object.freeze({
  top: defaultPadding,
  right: defaultPadding,
  bottom: defaultPadding,
  left: defaultPadding,
})
const defaultPositionTransition = 120
const defaultLayoutTransition = 400
const defaultGridSpacing = 16
const defaultWheelGlide = 200
const defaultLensRadius = 120
const defaultLensZoom = 3
const defaultLensKey = 'Alt'
const defaultBridgeSize = 8
const defaultBridgeEdges = 100_000
const defaultDataWait = 10_000
const noLooks: readonly string[] = Object.freeze([])

function atLeastZero(value: number, name: string): number {
  if (!(value >= 0) || !Number.isFinite(value)) {
    throw new RangeError(`defineGraph: ${name} must be a finite number, 0 or more`)
  }
  return value
}

function positive(value: number, name: string): number {
  if (!(value > 0) || !Number.isFinite(value)) {
    throw new RangeError(`defineGraph: ${name} must be a positive number`)
  }
  return value
}

function resolveWait(option: boolean | number | undefined): number {
  if (option === undefined) return defaultDataWait
  if (option === true) return Number.POSITIVE_INFINITY
  if (option === false) return 0
  if (option === Number.POSITIVE_INFINITY) return option
  return atLeastZero(option, 'waitForData')
}

function resolveRatio(option: PixelRatioOption | undefined): PixelRatioOption {
  if (option === undefined || option === 'auto' || option === 'device') return option ?? 'auto'
  if (typeof option === 'number') return positive(option, 'pixelRatio')
  throw new TypeError("defineGraph: pixelRatio must be 'auto', 'device' or a number")
}

function resolveSpeed(
  option: boolean | { readonly speed?: number | undefined },
  fallback: number,
  name: string,
): false | { readonly speed: number } {
  if (option === false) return false
  const speed = (option === true ? undefined : option.speed) ?? fallback
  return Object.freeze({ speed: atLeastZero(speed, `interaction.${name}.speed`) })
}

function resolveInteraction(options: InteractionOptions = {}): ResolvedInteraction {
  const wheel = options.wheel ?? 'zoom'
  if (!wheelModes.includes(wheel)) {
    throw new TypeError("defineGraph: interaction.wheel must be 'zoom', 'pan' or 'page'")
  }
  return Object.freeze({
    pan: options.pan ?? true,
    zoom: resolveSpeed(options.zoom ?? true, defaultZoomSpeed, 'zoom'),
    wheel,
    wheelGlide: atLeastZero(options.wheelGlide ?? defaultWheelGlide, 'interaction.wheelGlide'),
    autoPan: resolveSpeed(options.autoPan ?? true, defaultAutoPanSpeed, 'autoPan'),
    select: options.select ?? 'multiple',
    drag: resolveDrag(options.drag ?? true),
    ...resolveLasso(options.lasso ?? false),
    ...resolveKeyboard(options.keyboard ?? true),
    fold: options.fold ?? true,
    openMerges: options.openMerges === true,
    lens: resolveLens(options.lens ?? false),
  })
}

function resolveDrag(drag: boolean | 'elastic'): boolean | 'elastic' {
  if (drag !== true && drag !== false && drag !== 'elastic') {
    throw new TypeError("defineGraph: interaction.drag must be true, false or 'elastic'")
  }
  return drag
}

function resolveKeyboard(
  options: boolean | KeyboardOptions,
): Pick<ResolvedInteraction, 'keyboard' | 'keyboardZoom' | 'keyboardFit' | 'keyboardClear'> {
  const given = typeof options === 'object' ? options : {}
  return {
    keyboard: options !== false,
    keyboardZoom: given.zoom !== false,
    keyboardFit: given.fit !== false,
    keyboardClear: given.clear !== false,
  }
}

function resolveLasso(
  options: boolean | LassoOptions,
): Pick<ResolvedInteraction, 'lasso' | 'lassoModifier' | 'lassoEdges'> {
  const given = typeof options === 'object' ? options : {}
  const modifier = given.modifier === undefined ? 'Shift' : given.modifier
  if (modifier !== 'Shift' && modifier !== null) {
    throw new TypeError("defineGraph: interaction.lasso.modifier must be 'Shift' or null")
  }
  return { lasso: options !== false, lassoModifier: modifier, lassoEdges: given.edges === true }
}

function resolveLens(options: boolean | LensOptions): ResolvedLens {
  const given = typeof options === 'object' ? options : {}
  const radius = given.radius ?? defaultLensRadius
  const zoom = given.zoom ?? defaultLensZoom
  if (!(radius > 0) || !Number.isFinite(radius)) {
    throw new RangeError('defineGraph: interaction.lens.radius must be a positive number')
  }
  if (!(zoom >= 1) || !Number.isFinite(zoom)) {
    throw new RangeError('defineGraph: interaction.lens.zoom must be a number of at least 1')
  }
  const key = options === false ? null : given.key === undefined ? defaultLensKey : given.key
  return Object.freeze({ radius, zoom, key })
}

function resolveBounds(bounds: ViewBounds | null): ViewBounds | null {
  if (bounds === null) return null
  if ('margin' in bounds) {
    if (!Number.isFinite(bounds.margin)) {
      throw new RangeError('defineGraph: view.bounds.margin must be a finite number')
    }
    return Object.freeze({ margin: bounds.margin })
  }
  const { minX, minY, maxX, maxY } = bounds
  if (![minX, minY, maxX, maxY].every(Number.isFinite) || minX > maxX || minY > maxY) {
    throw new RangeError('defineGraph: view.bounds must be finite and not inverted')
  }
  return Object.freeze({ minX, minY, maxX, maxY })
}

function resolveViewPadding(padding: number | FitPadding | undefined): ResolvedPadding {
  const sides =
    padding === undefined || typeof padding === 'number'
      ? [padding]
      : [padding.top, padding.right, padding.bottom, padding.left]
  if (!sides.every((side) => side === undefined || Number.isFinite(side))) {
    throw new RangeError('defineGraph: view.padding must be finite numbers')
  }
  return Object.freeze({ ...resolvePadding(padding, defaultViewPadding) })
}

function resolveView(options: ViewLimitOptions = {}): ResolvedViewLimits {
  const minZoom = options.minZoom ?? defaultMinZoom
  const maxZoom = options.maxZoom ?? defaultMaxZoom
  if (!(minZoom > 0) || !Number.isFinite(maxZoom) || !(minZoom <= maxZoom)) {
    throw new RangeError('defineGraph: view zoom limits must be positive, with minZoom ≤ maxZoom')
  }
  const autoFit = options.autoFit ?? 'first'
  if (!autoFits.includes(autoFit)) {
    throw new TypeError("defineGraph: view.autoFit must be 'first', 'layouts' or 'never'")
  }
  return Object.freeze({
    minZoom,
    maxZoom,
    bounds: resolveBounds(options.bounds ?? null),
    padding: resolveViewPadding(options.padding),
    fitLabels: options.fitLabels ?? false,
    autoFit,
    fitOnResize: options.fitOnResize ?? false,
  })
}

function resolveBackground(
  options: BackgroundOptions | null | undefined,
): ResolvedBackground | null {
  if (!options) return null
  if (options.grid !== 'lines' && options.grid !== 'dots') {
    throw new TypeError("defineGraph: background.grid must be 'lines' or 'dots'")
  }
  return Object.freeze({
    grid: options.grid,
    spacing: positive(options.spacing ?? defaultGridSpacing, 'background.spacing'),
    color: options.color ?? themeColor('grid'),
    majorColor: options.majorColor ?? themeColor('grid-major'),
    adaptive: options.adaptive !== false,
  })
}

function resolveBridges(
  options: BridgeOptions | boolean | null | undefined,
): ResolvedBridges | null {
  if (!options) return null
  const given = options === true ? {} : options
  const shape = given.shape ?? 'arc'
  if (shape !== 'arc' && shape !== 'gap') {
    throw new TypeError("defineGraph: bridges.shape must be 'arc' or 'gap'")
  }
  const maxEdges = given.maxEdges ?? defaultBridgeEdges
  if (!(maxEdges >= 0)) throw new RangeError('defineGraph: bridges.maxEdges must be 0 or more')
  return Object.freeze({
    shape,
    size: positive(given.size ?? defaultBridgeSize, 'bridges.size'),
    maxEdges: Math.floor(Math.min(maxEdges, 2 ** 31)),
  })
}

function resolveSpread(options: SpreadOptions | boolean | null | undefined): ResolvedSpread | null {
  if (!options) return null
  const given = options === true ? {} : options
  return Object.freeze({ gap: atLeastZero(given.gap ?? spreadGap, 'spread.gap') })
}

function resolveTilt(
  options: TiltDefinition | false | null | undefined,
  marks: readonly Mark[],
): TiltEngine | null {
  if (options === undefined || options === null || options === false) return null
  const factory = typeof options === 'object' ? tiltEngineOf(options) : undefined
  if (!factory) {
    throw new TypeError('defineGraph: tilt must come from stackedLayers() of @bruno00o/graph/tilt')
  }
  return factory.create(marks)
}

function resolveTime(options: TimeOptions = {}): ResolvedTimeOptions {
  return Object.freeze({ fade: atLeastZero(options.fade ?? 0, 'time.fade') })
}

function resolveTransitions(options: TransitionOptions = {}): ResolvedTransitions {
  return Object.freeze({
    positions: atLeastZero(options.positions ?? defaultPositionTransition, 'transitions.positions'),
    layout: atLeastZero(options.layout ?? defaultLayoutTransition, 'transitions.layout'),
  })
}

function checkLayers(marks: readonly Mark[]): void {
  const slots = { nodes: 0, edges: 0, shapes: 0 }
  for (const mark of marks) {
    const slot = slots[mark.type]++
    const layer = (mark as { readonly layer?: unknown }).layer
    if (layer === undefined) continue
    if (typeof layer !== 'string' || layer === '') {
      throw new TypeError('defineGraph: a layer must be a non-empty string')
    }
    if (slot >= maxLayerSlots) {
      throw new RangeError(
        `defineGraph: only the first ${maxLayerSlots} node marks, edge marks and shape marks can join a layer`,
      )
    }
  }
}

function checkWidths(marks: readonly Mark[]): void {
  const slots = { nodes: 0, edges: 0, shapes: 0 }
  for (const mark of marks) {
    const slot = slots[mark.type]++
    if (mark.type === 'nodes' || slot < widthSlots) continue
    if (leastWidth((mark as { readonly options?: WidthScaleOptions }).options ?? {}) < 0) continue
    throw new RangeError(
      `defineGraph: only the first ${widthSlots} edge marks and shape marks can shrink their width`,
    )
  }
}

function checkSizes(marks: readonly Mark[]): void {
  let slot = 0
  for (const mark of marks) {
    if (mark.type !== 'nodes') continue
    if (slot++ < sizeSlots) continue
    if ((mark as { readonly options?: SizeScaleOptions }).options?.sizeScale === undefined) continue
    throw new RangeError(
      `defineGraph: only the first ${sizeSlots} node marks can scale their size with the zoom`,
    )
  }
}

function checkFollow(marks: readonly Mark[]): void {
  for (const mark of marks) {
    if (mark.type !== 'edges') continue
    const options = (mark as EdgeMark<unknown>).options
    if (options.followLane !== undefined && options.follow === undefined) {
      throw new TypeError('defineGraph: followLane requires follow on the same edge mark')
    }
    if (options.follow === undefined) continue
    if (options.waypoints !== undefined || options.merge) {
      throw new TypeError('defineGraph: an edge mark cannot combine follow with waypoints or merge')
    }
  }
}

function resolveSupport(
  options: SupportStateOptions | null | undefined,
  states: readonly string[],
): ResolvedSupportStates | null {
  if (!options) return null
  const name = (value: string | null | undefined): string | null => {
    if (value === undefined || value === null) return null
    if (!states.includes(value)) {
      throw new TypeError(`defineGraph: support state "${value}" must be a free state of states`)
    }
    return value
  }
  const carriers = name(options.carriers)
  const carried = name(options.carried)
  return carriers === null && carried === null ? null : Object.freeze({ carriers, carried })
}

function resolveLooks(looks: readonly string[] | undefined): readonly string[] {
  if (looks === undefined) return noLooks
  const names = [...looks]
  for (const name of names) {
    if (typeof name !== 'string' || name === '') {
      throw new TypeError('defineGraph: a look name must be a non-empty string')
    }
  }
  if (new Set(names).size !== names.length) {
    throw new TypeError('defineGraph: each look name must appear once')
  }
  if (names.length > maxLooks) {
    throw new RangeError(`defineGraph: at most ${maxLooks} looks`)
  }
  return Object.freeze(names)
}

function freezeLook<T extends StateLook>(style: T): T {
  const own = withoutUndefined(style)
  if (own.dash !== undefined && !Object.hasOwn(dashCodes, own.dash)) {
    throw new TypeError("defineGraph: the dash of a state must be 'solid', 'dashed' or 'dotted'")
  }
  const halo = own.halo
  if (typeof halo !== 'object') return own
  if (halo.width !== undefined) atLeastZero(halo.width, 'state halo.width')
  return { ...own, halo: Object.freeze(withoutUndefined(halo)) }
}

function freezeBadge(corner: string, badge: unknown): Badge | null {
  if (badge === null) return null
  if (typeof badge !== 'object') {
    throw new TypeError(`defineGraph: the ${corner} badge of a state must be a badge or null`)
  }
  const own = withoutUndefined(badge as Badge)
  if (own.strokeWidth !== undefined) atLeastZero(own.strokeWidth, 'state badge strokeWidth')
  if (own.minSize !== undefined) atLeastZero(own.minSize, 'state badge minSize')
  const image = own.image
  if (typeof image !== 'object') return Object.freeze(own)
  if (image.scale !== undefined) atLeastZero(image.scale, 'state badge image.scale')
  return Object.freeze({ ...own, image: Object.freeze(withoutUndefined(image)) })
}

function freezeBadges(badges: unknown): StateBadges {
  if (typeof badges !== 'object' || badges === null) {
    throw new TypeError('defineGraph: the badges of a state must be an object of corners')
  }
  const frozen: Partial<Record<BadgeCorner, Badge | null>> = {}
  for (const [corner, badge] of Object.entries(badges)) {
    if (!(badgeCorners as readonly string[]).includes(corner)) {
      throw new TypeError(
        `defineGraph: the badges of a state take the corners ${badgeCorners.join(', ')}, not "${corner}"`,
      )
    }
    if (badge !== undefined) frozen[corner as BadgeCorner] = freezeBadge(corner, badge)
  }
  return Object.freeze(frozen)
}

function freezePartial(name: string, partial: unknown): StateLook {
  if (typeof partial !== 'object' || partial === null) {
    throw new TypeError(`defineGraph: the partial look of state "${name}" must be a state look`)
  }
  const look = partial as StateLook
  if (look.hide !== undefined) {
    throw new TypeError('defineGraph: the partial look of a state takes no hide')
  }
  return Object.freeze(freezeLook(look))
}

function freezeStyle(
  style: NodeStateStyle | undefined,
  kind: 'nodes' | 'edges' | 'shapes' | null,
  name: string,
): NodeStateStyle {
  const { badges, partial, ...rest } = withoutUndefined(style ?? {})
  if (badges !== undefined && (kind === 'edges' || kind === 'shapes')) {
    throw new TypeError(`defineGraph: badges are for nodes, ${kind} of a state take none`)
  }
  if (partial !== undefined) {
    if (kind === 'nodes' || kind === 'shapes') {
      throw new TypeError(`defineGraph: partial is for edges, ${kind} of a state take none`)
    }
    if (isBuiltInState(name)) {
      throw new TypeError(
        `defineGraph: the built-in state "${name}" takes no partial, declare a free state`,
      )
    }
  }
  const look = freezeLook(rest)
  const own =
    badges === undefined && partial === undefined
      ? look
      : {
          ...look,
          ...(badges === undefined ? {} : { badges: freezeBadges(badges) }),
          ...(partial === undefined ? {} : { partial: freezePartial(name, partial) }),
        }
  const others = style?.others
  if (!others) return Object.freeze(own)
  if ((others as NodeStateStyle).badges !== undefined) {
    throw new TypeError('defineGraph: others of a state take no badges')
  }
  if ((others as NodeStateStyle).partial !== undefined) {
    throw new TypeError('defineGraph: others of a state take no partial')
  }
  return Object.freeze({ ...own, others: Object.freeze(freezeLook(others)) })
}

function freezeStates<S extends string>(states: StateStyles<S>): StateStyles<S> {
  const frozen: Record<string, NodeStateStyle | StateKindStyles> = {}
  for (const name of Object.keys(states)) {
    const style = (states as Record<string, NodeStateStyle | StateKindStyles | undefined>)[name]
    if (style && byKind(style)) {
      const kinds: { nodes?: NodeStateStyle; edges?: StateStyle; shapes?: StateStyle } = {}
      if (style.nodes) kinds.nodes = freezeStyle(style.nodes, 'nodes', name)
      if (style.edges) kinds.edges = freezeStyle(style.edges, 'edges', name)
      if (style.shapes) kinds.shapes = freezeStyle(style.shapes, 'shapes', name)
      frozen[name] = Object.freeze(kinds)
    } else {
      frozen[name] = freezeStyle(style, null, name)
    }
  }
  return Object.freeze(frozen) as StateStyles<S>
}

/**
 * Builds a frozen graph definition from marks, scales, states and options. The names of `states`
 * become the state names accepted by the instance, and the item types and names of the marks type
 * the targets of its events and state.
 */
export function defineGraph<
  S extends string = never,
  M extends Mark = never,
  L extends string = never,
>(options: GraphDefinitionOptions<S, M, L>): GraphDefinition<S, M, L> {
  for (const mark of options.marks) {
    if (mark?.type === 'shapes') {
      if (!shapeEngineOf(mark)) {
        throw new TypeError('defineGraph: every shape mark must come from shapes()')
      }
    } else if (mark?.type !== 'nodes' && mark?.type !== 'edges') {
      throw new TypeError('defineGraph: every mark must come from nodes(), edges() or shapes()')
    }
    const history = (mark as { readonly options?: { readonly history?: unknown } }).options?.history
    if (history !== undefined && !historyEngineOf(history)) {
      throw new TypeError('defineGraph: the history option of a mark must come from historyFrom()')
    }
  }
  for (const hull of options.hulls ?? []) {
    if (hull?.type !== 'hull') throw new TypeError('defineGraph: every hull must come from hull()')
  }
  const bundling = options.bundling ?? null
  if (bundling !== null && typeof bundling.start !== 'function') {
    throw new TypeError('defineGraph: bundling must have a start function')
  }
  const routing = options.routing ?? null
  if (routing !== null && typeof routing.start !== 'function') {
    throw new TypeError('defineGraph: routing must have a start function')
  }
  if (routing !== null && bundling !== null) {
    throw new TypeError('defineGraph: use bundling or routing, not both')
  }
  checkLayers(options.marks)
  checkWidths(options.marks)
  checkSizes(options.marks)
  checkFollow(options.marks)
  const interaction = resolveInteraction(options.interaction)
  const tilt = resolveTilt(options.tilt, options.marks)
  if (tilt && interaction.lasso && interaction.lassoModifier === 'Shift') {
    throw new TypeError(
      'defineGraph: tilt uses Shift+drag; disable interaction.lasso or set its modifier to null',
    )
  }
  const states = freezeStates(options.states ?? ({} as StateStyles<S>))
  const free = freeStateNames(states)
  const partial = partialStateNames(states)
  if (free.length + partial.size > maxFreeStates) {
    throw new RangeError(
      `defineGraph: at most ${maxFreeStates} states and partial looks besides selected, hovered and focused`,
    )
  }
  const definition: Omit<ResolvedDefinition<S, M>, keyof GraphDefinition> &
    Pick<GraphDefinition<S, M>, 'marks'> = Object.freeze({
    marks: Object.freeze([...options.marks]),
    scales: Object.freeze(withoutUndefined(options.scales ?? {})),
    states,
    looks: resolveLooks(options.looks),
    layout: options.layout ?? null,
    relayout: options.relayout ?? false,
    groupRoom: options.groupRoom ?? false,
    waitForData: resolveWait(options.waitForData),
    interaction,
    view: resolveView(options.view),
    tilt,
    transitions: resolveTransitions(options.transitions),
    background: resolveBackground(options.background),
    hulls: Object.freeze([...(options.hulls ?? [])]),
    bundling,
    routing,
    bridges: resolveBridges(options.bridges),
    spread: resolveSpread(options.spread),
    time: resolveTime(options.time),
    support: resolveSupport(options.support as SupportStateOptions | null | undefined, free),
    pixelRatio: resolveRatio(options.pixelRatio),
  })
  if (dev) checkOptions(options)
  return definition as unknown as GraphDefinition<S, M, L>
}
