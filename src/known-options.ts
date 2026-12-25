import type {
  AggregateEdgeOptions,
  BackgroundOptions,
  Badge,
  BadgeImage,
  Bounds,
  BridgeOptions,
  ColorScale,
  ContainerOptions,
  EdgeEndOptions,
  EdgeEndsOptions,
  EdgeLabelOptions,
  EdgeMergeOptions,
  EdgeOptions,
  EdgeScalesOptions,
  FitPadding,
  FollowLaneOptions,
  GraphDefinitionOptions,
  GroupOptions,
  InteractionOptions,
  KeyboardOptions,
  LabelOptions,
  LassoOptions,
  LensOptions,
  NodeImage,
  NodeOptions,
  NodeScalesOptions,
  NodeStateStyle,
  NumberScale,
  ScalesOptions,
  ShapeLabelOptions,
  ShapeOptions,
  ShapeScalesOptions,
  SizeScale,
  SpreadOptions,
  StateBadges,
  StateHalo,
  StateKindStyles,
  StateLook,
  SupportStateOptions,
  TimeOptions,
  TransitionOptions,
  ViewBounds,
  ViewLimitOptions,
} from './types'

export type MarkMaker = 'nodes' | 'edges' | 'shapes' | 'groups'

export interface MadeMark {
  readonly maker: MarkMaker
  readonly options: object
}

type Names = { readonly [name: string]: Known }
type Known = 0 | Names | ((value: object) => Names)
type KeysOf<T> = T extends unknown ? keyof T : never
type NamesOf<T> = { readonly [K in KeysOf<T>]: Known }

const colorScale: NamesOf<Exclude<ColorScale, (...values: never) => unknown>> = {
  type: 0,
  domain: 0,
  range: 0,
}
const numberScale: NamesOf<Exclude<NumberScale, (...values: never) => unknown>> = {
  type: 0,
  domain: 0,
  range: 0,
}
const nodeScales: NamesOf<NodeScalesOptions> = { color: colorScale, size: numberScale }
const edgeScales: NamesOf<EdgeScalesOptions> = { color: colorScale, width: numberScale }
const shapeScales: NamesOf<ShapeScalesOptions> = { color: colorScale }
const scales: NamesOf<ScalesOptions> = { color: colorScale, size: numberScale, width: numberScale }
const sizeScale: NamesOf<SizeScale> = { zoom: 0, growth: 0, min: 0, max: 0 }

const edgeLabel: NamesOf<EdgeLabelOptions<unknown>> = {
  text: 0,
  background: 0,
  color: 0,
  size: 0,
  weight: 0,
  font: 0,
  maxWidth: 0,
}
const nodeLabel: NamesOf<LabelOptions<unknown>> = {
  ...edgeLabel,
  secondary: 0,
  placement: 0,
  minScreenSize: 0,
}
const shapeLabel: NamesOf<ShapeLabelOptions<unknown>> = {
  ...edgeLabel,
  wrap: 0,
  scale: 0,
  place: 0,
}

const image: NamesOf<NodeImage | BadgeImage> = { src: 0, scale: 0, color: 0 }
const badge: NamesOf<Badge> = {
  text: 0,
  image,
  fill: 0,
  color: 0,
  stroke: 0,
  strokeWidth: 0,
  minSize: 0,
}
const badges: NamesOf<StateBadges> = {
  topLeft: badge,
  topRight: badge,
  bottomLeft: badge,
  bottomRight: badge,
}

const container: NamesOf<ContainerOptions<unknown>> = {
  shape: 0,
  padding: 0,
  fill: 0,
  fillOpacity: 0,
  stroke: 0,
  strokeWidth: 0,
  spread: 0,
  gap: 0,
  drag: 0,
  label: nodeLabel,
  badges,
  layout: 0,
}
const nodes: NamesOf<NodeOptions<unknown>> = {
  name: 0,
  layer: 0,
  key: 0,
  color: 0,
  size: 0,
  label: nodeLabel,
  x: 0,
  y: 0,
  longitude: 0,
  latitude: 0,
  shape: 0,
  width: 0,
  cornerRadius: 0,
  fill: 0,
  stroke: 0,
  strokeWidth: 0,
  outline: 0,
  outlineWidth: 0,
  opacity: 0,
  order: 0,
  minZoom: 0,
  maxZoom: 0,
  time: 0,
  history: 0,
  image,
  badges,
  units: 0,
  sizeScale,
  parent: 0,
  container,
  drag: 0,
  spread: 0,
  scales: nodeScales,
}
const groups: NamesOf<GroupOptions<unknown>> = { ...nodes, by: 0, min: 0, folded: 0 }

const end: NamesOf<EdgeEndOptions<unknown>> = {
  color: 0,
  stroke: 0,
  width: 0,
  dash: 0,
  label: edgeLabel,
}
const ends: NamesOf<EdgeEndsOptions<unknown>> = { split: 0, source: end, target: end }
const aggregate: NamesOf<AggregateEdgeOptions<unknown>> = {
  color: 0,
  width: 0,
  widthScale: 0,
  minWidth: 0,
  label: edgeLabel,
  dash: 0,
  arrow: 0,
  stroke: 0,
  opacity: 0,
  minZoom: 0,
  maxZoom: 0,
  time: 0,
  history: 0,
  flow: 0,
  bundle: 0,
  route: 0,
  bridge: 0,
  geodesic: 0,
  waypoints: 0,
  ends,
  betweenGroups: 0,
}
const followLane: NamesOf<FollowLaneOptions> = { gap: 0, rank: 0 }
const merge: NamesOf<EdgeMergeOptions<unknown>> = {
  by: 0,
  directed: 0,
  halves: 0,
  foldedAsOne: 0,
  min: 0,
}
const edges: NamesOf<EdgeOptions<unknown>> = {
  ...aggregate,
  name: 0,
  layer: 0,
  key: 0,
  source: 0,
  target: 0,
  supportedBy: 0,
  follow: 0,
  followLane,
  merge,
  aggregate,
  aggregateMembers: 0,
  scales: edgeScales,
}

const shapes: NamesOf<ShapeOptions<unknown>> = {
  name: 0,
  layer: 0,
  key: 0,
  geometry: 0,
  color: 0,
  fill: 0,
  stroke: 0,
  strokeWidth: 0,
  widthScale: 0,
  minWidth: 0,
  dash: 0,
  opacity: 0,
  order: 0,
  minZoom: 0,
  maxZoom: 0,
  time: 0,
  history: 0,
  pick: 0,
  label: shapeLabel,
  node: 0,
  scales: shapeScales,
}

const halo: NamesOf<StateHalo> = { color: 0, width: 0 }
const look: NamesOf<StateLook> = {
  opacity: 0,
  fill: 0,
  stroke: 0,
  strokeWidth: 0,
  outline: 0,
  outlineWidth: 0,
  halo,
  label: 0,
  labelColor: 0,
  flow: 0,
  dash: 0,
  hide: 0,
}
const style: NamesOf<Omit<NodeStateStyle, keyof StateKindStyles>> = {
  ...look,
  raise: 0,
  partial: look,
  others: look,
  badges,
}
const kinds: NamesOf<StateKindStyles> = { nodes: style, edges: style, shapes: style }

function stateStyle(value: object): Names {
  const { nodes, edges, shapes } = value as StateKindStyles
  return nodes === undefined && edges === undefined && shapes === undefined ? style : kinds
}

function states(value: object): Names {
  return Object.fromEntries(Object.keys(value).map((name) => [name, stateStyle]))
}

const speed: NamesOf<{ readonly speed?: number }> = { speed: 0 }
const interaction: NamesOf<InteractionOptions> = {
  pan: 0,
  zoom: speed,
  wheel: 0,
  wheelGlide: 0,
  autoPan: speed,
  select: 0,
  drag: 0,
  lasso: { modifier: 0, edges: 0 } satisfies NamesOf<LassoOptions>,
  keyboard: { zoom: 0, fit: 0, clear: 0 } satisfies NamesOf<KeyboardOptions>,
  fold: 0,
  openMerges: 0,
  lens: { radius: 0, zoom: 0, key: 0 } satisfies NamesOf<LensOptions>,
}
const view: NamesOf<ViewLimitOptions> = {
  minZoom: 0,
  maxZoom: 0,
  bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0, margin: 0 } satisfies NamesOf<Bounds | ViewBounds>,
  padding: { top: 0, right: 0, bottom: 0, left: 0 } satisfies NamesOf<FitPadding>,
  fitLabels: 0,
  autoFit: 0,
  fitOnResize: 0,
}
const definition: NamesOf<GraphDefinitionOptions> = {
  marks: 0,
  scales,
  states,
  looks: 0,
  layout: 0,
  relayout: 0,
  groupRoom: 0,
  waitForData: 0,
  interaction,
  view,
  tilt: 0,
  transitions: { positions: 0, layout: 0 } satisfies NamesOf<TransitionOptions>,
  background: {
    grid: 0,
    spacing: 0,
    color: 0,
    majorColor: 0,
    adaptive: 0,
  } satisfies NamesOf<BackgroundOptions>,
  hulls: 0,
  bundling: 0,
  routing: 0,
  bridges: { shape: 0, size: 0, maxEdges: 0 } satisfies NamesOf<BridgeOptions>,
  spread: { gap: 0 } satisfies NamesOf<SpreadOptions>,
  time: { fade: 0 } satisfies NamesOf<TimeOptions>,
  support: { carriers: 0, carried: 0 } satisfies NamesOf<SupportStateOptions>,
  pixelRatio: 0,
}
const makers: Readonly<Record<MarkMaker, Names>> = { nodes, edges, shapes, groups }

const either = new Intl.ListFormat('en', { type: 'disjunction' })
const seen = new WeakSet<object>()
const told = new Set<string>()

function isOptions(value: unknown): value is Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null) return false
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function holders(names: Names, key: string): string[] {
  return Object.keys(names).filter((name) => {
    const inside = names[name]
    return typeof inside === 'object' && Object.hasOwn(inside, key)
  })
}

function advice(key: string, maker: string, trail: readonly Names[], path: readonly string[]) {
  const [own, around] = [trail.at(-1), trail.at(-2)]
  if (own) {
    const inside = holders(own, key)
    if (inside.length > 0) return `. Put ${key} in ${either.format(inside)}.`
  }
  if (around && Object.hasOwn(around, key)) {
    const where = path.length > 1 ? path.slice(0, -1).join('.') : `the options of ${maker}()`
    return `. Put ${key} next to ${path.at(-1)}, in ${where}.`
  }
  return ', which is not one of its options.'
}

function check(
  value: Readonly<Record<string, unknown>>,
  maker: string,
  trail: readonly Names[],
  path: readonly string[],
): void {
  const names = trail.at(-1) as Names
  for (const key of Object.keys(value)) {
    const entry = value[key]
    if (entry === undefined) continue
    if (!Object.hasOwn(names, key)) {
      const message = `graph: ${maker}() ignores ${[...path, key].join('.')}${advice(key, maker, trail, path)}`
      if (told.has(message)) continue
      told.add(message)
      console.warn(message)
      continue
    }
    const known = names[key]
    if (!known || !isOptions(entry)) continue
    const inside = typeof known === 'function' ? known(entry) : known
    check(entry, maker, [...trail, inside], [...path, key])
  }
}

export function warnUnknownOptions(options: object, marks: readonly MadeMark[]): void {
  for (const mark of marks) {
    if (seen.has(mark.options)) continue
    seen.add(mark.options)
    if (isOptions(mark.options)) check(mark.options, mark.maker, [makers[mark.maker]], [])
  }
  if (isOptions(options)) check(options, 'defineGraph', [definition], [])
}
