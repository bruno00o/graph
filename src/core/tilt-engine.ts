import type { Key, Point, View } from '../types'
import type { NodeColumns } from './columns'
import type { GraphModel } from './graph-model'
import type { MarkLayers } from './mark-layers'
import type { PickHit, PickIndex, PickSource } from './pick-index'
import type { PositionReader, Positions } from './positions'
import type { Layer } from './scene'
import type { Bounds, PanLimits, Sides, ViewProjection, Viewport, ZoomLimits } from './view'
import type { Sight } from './visibility'

export interface TiltPlane {
  readonly height: number
  readonly name: string
  readonly hidden: boolean
  readonly fill: string
  readonly stroke: string
  readonly label: string | null
}

export interface TiltLayout {
  readonly engine: TiltEngine
  readonly gap: number
  readonly bounds: Bounds | null
  readonly planeBounds?: ReadonlyMap<number, Bounds> | null
  readonly layerHeights: Float32Array
  readonly nodeHeights: Float32Array
  readonly planes: readonly TiltPlane[] | null
}

export interface TiltWaypointBox {
  readonly source: number
  readonly target: number
  readonly bounds: Bounds
}

export interface TiltLayoutBounds {
  readonly bounds: Bounds | null
  readonly waypoints?: readonly TiltWaypointBox[] | null
}

export interface TiltPick {
  readonly layout: TiltLayout
  readonly projection: ViewProjection
  readonly sceneVersion?: number
  readonly pathsVersion?: number
}

export interface TiltWarningState {
  readonly groups: boolean
  readonly hulls: boolean
  readonly shapes: boolean
  readonly bundling: boolean
  readonly routing: boolean
  readonly waypoints: boolean
  readonly crossing: boolean
  readonly bridges: boolean
  readonly density: boolean
}

export interface TiltFramePlane {
  readonly height: number
  readonly fill: readonly number[]
  readonly stroke: readonly number[]
}

export interface TiltFrame {
  readonly layout: TiltLayout
  readonly planes: readonly TiltFramePlane[] | null
}

export interface TiltExportSnapshot {
  readonly view: View
  readonly tilt: TiltLayout | null
}

export interface TiltDrawContext {
  readonly layout: TiltLayout
  readonly view: View
  readonly planes: readonly TiltFramePlane[] | null
  readonly originX: number
  readonly originY: number
  readonly marks: readonly Layer[]
  pass(height: number | null, kind: number): void
  drawMark(mark: Layer): void
  drawLabels(): void
  drawPlaneLabels(): void
  drawOverlays(): void
}

export interface TiltLayer {
  draw(context: TiltDrawContext): void
  destroy(): void
}

export interface TiltLabelAnchor {
  readonly x: number
  readonly y: number
  readonly ax: number
  readonly ay: number
}

export interface TiltLabelMaskFrame {
  readonly layout: TiltLayout
  readonly projection: ViewProjection
  readonly nodes: NodeColumns
  readonly positions: Positions
  readonly sight: Sight
  readonly cols: number
  readonly rows: number
  readonly cell: number
  outline(index: number): number
}

export interface TiltLabelMask {
  begin(frame: TiltLabelMaskFrame | null): void
  crossed(
    anchor: TiltLabelAnchor,
    half: number,
    low: number,
    high: number,
    sourceHeight: number,
    targetHeight: number,
  ): boolean
}

export interface TiltPointerPolicy {
  readonly lassoScreen: boolean
}

export interface TiltFocusPolicy {
  readonly center: Point
  readonly project: ((index: number) => Point) | undefined
  origin(point: Point, height: number): Point
}

export interface TiltGestureTarget {
  readonly kind: 'node' | 'edge' | 'shape'
  readonly key: Key
}

export interface TiltGesturePointer {
  readonly event: PointerEvent
  readonly point: Point
  readonly hit: TiltGestureTarget | null
}

export interface PinchFlags {
  readonly zoom: boolean
  readonly pan: boolean
}

export interface PinchControl {
  move(points: ReadonlyMap<number, Point>): void
  end(cancelled: boolean): void
}

export interface TiltGesture {
  down(pointer: TiltGesturePointer): boolean
  move(pointer: TiltGesturePointer): void
  up(pointer: TiltGesturePointer, cancelled: boolean): boolean
  cursor(pointer: TiltGesturePointer): string | null
  doubleClick?(): boolean
  key(event: KeyboardEvent): boolean
  pinch?(view: View, flags: PinchFlags, points: ReadonlyMap<number, Point>): PinchControl | null
}

export interface TiltGestureCenter {
  readonly point: Point
  readonly height: number
  readonly bounds: Bounds
  readonly low: number
  readonly high: number
  readonly reach: number
  readonly overlay: number
  readonly growth: (zoom: number) => number
}

export interface TiltGestureCenterSource {
  readonly layout: TiltLayout
  readonly nodes: NodeColumns
  readonly positions: Positions
  readonly shown: object
  readonly keys: readonly Key[]
  readonly version: number
  index(key: Key): number
}

export interface TiltGestureContext {
  view(): View
  viewport(): Viewport
  limits(): ZoomLimits
  keyboardEnabled(): boolean
  layout(force?: boolean, view?: View): TiltLayout | null
  center(view: View): TiltGestureCenter | null
  commit(view: View): boolean
  animate(view: View, duration: number): void
}

export interface TiltEngine {
  layout(layers: MarkLayers, input: TiltLayoutBounds, scale?: number): TiltLayout
  frame(layout: TiltLayout, palette: number, color: (css: string) => readonly number[]): TiltFrame
  labelMask(): TiltLabelMask
  pick(
    index: PickIndex,
    source: PickSource,
    x: number,
    y: number,
    sight: Sight,
    tolerance: number,
    tilt: TiltPick,
  ): PickHit | null
  layer(gl: WebGL2RenderingContext, blocks: Readonly<Record<string, number>>): TiltLayer
  shader?(source: string): string
  fitBounds(layout: TiltLayout, bounds: Bounds | null, whole: boolean): Bounds | null
  fitHeights(
    layout: TiltLayout,
    nodes: NodeColumns,
    indices: () => Iterable<number> | null,
  ): readonly number[]
  hostLayout(
    cache: object,
    surface: object,
    sceneVersion: number,
    positionsVersion: number,
    layers: MarkLayers,
    active: boolean,
    bounds: () => TiltLayoutBounds,
    pitch?: number,
  ): TiltLayout | null
  measure(
    layout: TiltLayout,
    whole: boolean,
    indices: (representatives: boolean) => Iterable<number> | null,
    bounds: (
      indices: Iterable<number> | null,
      reader: PositionReader,
      includeContainers: boolean,
    ) => Bounds | null,
    reader: PositionReader,
  ): Bounds | null
  constrain?(view: View, viewport: Viewport, limits: ZoomLimits, pan: PanLimits | null): View | null
  fit?(
    bounds: Bounds,
    viewport: Viewport,
    padding: Sides,
    limits: ZoomLimits,
    view: View,
    heights: readonly number[] | undefined,
  ): View
  glide?(from: View, to: View, viewport: Viewport, anchor: Point, t: number): View | null
  interpolate?(from: View, to: View, t: number): View | null
  pointer?(layout: TiltLayout | null): TiltPointerPolicy | null
  focus?(
    layout: TiltLayout | null,
    view: View,
    viewport: Viewport,
    positions: Positions,
    height: (index: number) => number,
  ): TiltFocusPolicy | null
  gesture?(context: TiltGestureContext): TiltGesture | null
  center?(source: TiltGestureCenterSource): TiltGestureCenter | null
  height(layout: TiltLayout, nodes: NodeColumns, index: number): number
  focusHeight(
    layout: TiltLayout,
    kind: 'node' | 'edge' | 'shape',
    key: Key,
    model: GraphModel,
    nodes: NodeColumns,
  ): number
  screen(
    layout: TiltLayout,
    projection: ViewProjection,
    nodes: NodeColumns,
    index: number,
    point: Point,
    out: { x: number; y: number },
  ): void
  writeFrame(
    block: Float32Array,
    offset: number,
    heights: number,
    end: number,
    frame: TiltFrame | null,
    view: View,
    sent: boolean,
    send: number,
  ): number
  flatten?<S extends TiltExportSnapshot>(snapshot: S, owner: object): S
  warnings(state: TiltWarningState, owner: object): readonly (readonly [string, string])[]
}

export interface TiltEngineFactory {
  create(marks: readonly object[]): TiltEngine
}

const brand: unique symbol = Symbol('graph.tilt')

export interface TiltDefinition {
  readonly [brand]: true
}

const factories = new WeakMap<object, TiltEngineFactory>()

export function registerTiltEngine(factory: TiltEngineFactory): TiltDefinition {
  const definition = Object.freeze({ [brand]: true }) as TiltDefinition
  factories.set(definition, factory)
  return definition
}

export function tiltEngineOf(definition: object): TiltEngineFactory | undefined {
  return factories.get(definition)
}
