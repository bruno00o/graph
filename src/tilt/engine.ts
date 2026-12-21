import type { NodeColumns } from '../core/columns'
import type {
  TiltEngine,
  TiltEngineFactory,
  TiltFrame,
  TiltLayout,
  TiltLayoutBounds,
  TiltWarningState,
} from '../core/tilt-engine'
import type { Bounds } from '../core/view'
import { flattenTilt, tiltHeight, tiltScreen, writeTiltFrame } from './frame'
import { centerTiltGesture, createTiltGesture } from './gesture'
import { tiltFocusHeight, tiltFocusPolicy, tiltPointerPolicy } from './interaction'
import { createTiltLabelMask } from './labels'
import { createTiltLayer } from './layer'
import { resolveTiltLayout, tiltNodeHeight } from './layout'
import { type ResolvedTiltOptions, resolveTiltOptions, type TiltOptions } from './options'
import { pickTilted } from './picking'
import { tiltShader } from './shaders'
import { constrainTiltView, fitTiltBounds, glideTiltView, interpolateTiltView } from './view'

function warnings(state: TiltWarningState): readonly (readonly [string, string])[] {
  const entries: [string, string][] = []
  if (state.groups) entries.push(['groups', 'graph: groups and containers are hidden while tilted'])
  if (state.hulls) entries.push(['hulls', 'graph: hulls are hidden while tilted'])
  if (state.shapes) entries.push(['shapes', 'graph: shapes are hidden while tilted'])
  if (state.bundling) entries.push(['bundling', 'graph: bundled edges straighten while tilted'])
  if (state.routing) entries.push(['routing', 'graph: routed edges straighten while tilted'])
  if (state.crossing) {
    entries.push([
      'crossing',
      'graph: followed edges whose chain spans several heights straighten while tilted',
    ])
  }
  if (state.bridges) entries.push(['bridges', 'graph: edge bridges are not drawn while tilted'])
  if (state.density) {
    entries.push(['density', 'graph: the edge density cap is not applied while tilted'])
  }
  return entries
}

interface LayoutCache {
  readonly names: readonly string[]
  readonly nodeLayers: Int32Array
  readonly hidden: string
  readonly input: TiltLayoutBounds
  readonly scale: number
  readonly layout: TiltLayout
}

interface HostLayoutCache {
  readonly surface: object
  readonly sceneVersion: number
  readonly positionsVersion: number
  readonly names: readonly string[]
  readonly nodeLayers: Int32Array
  readonly hidden: string
  readonly active: boolean
  readonly pitch: number
  readonly input: TiltLayoutBounds | null
  readonly layout: TiltLayout | null
}

interface FrameCache {
  readonly layout: TiltLayout
  readonly palette: number
  readonly frame: TiltFrame
}

function sameBounds(a: Bounds | null, b: Bounds | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.minX === b.minX && a.minY === b.minY && a.maxX === b.maxX && a.maxY === b.maxY
}

function sameInput(a: TiltLayoutBounds, b: TiltLayoutBounds): boolean {
  if (!sameBounds(a.bounds, b.bounds)) return false
  const aw = a.waypoints ?? null
  const bw = b.waypoints ?? null
  if (aw === bw) return true
  if (!aw || !bw || aw.length !== bw.length) return false
  for (let at = 0; at < aw.length; at++) {
    const x = aw[at]
    const y = bw[at]
    if (!x || !y) return false
    if (x.source !== y.source || x.target !== y.target) return false
    if (!sameBounds(x.bounds, y.bounds)) return false
  }
  return true
}

const warned = new WeakMap<object, Set<string>>()

function createEngine(options: ResolvedTiltOptions): TiltEngine {
  let layoutCache: LayoutCache | null = null
  let frameCache: FrameCache | null = null
  const hostCaches = new WeakMap<object, HostLayoutCache>()
  const engine: TiltEngine = {
    layout(layers, input, scale = 1) {
      const hidden = layers.hiddenNames().join('\u0000')
      const cached = layoutCache
      if (
        cached?.names === layers.names &&
        cached.nodeLayers === layers.nodeLayers &&
        cached.hidden === hidden &&
        cached.scale === scale &&
        sameInput(cached.input, input)
      ) {
        return cached.layout
      }
      const layout = resolveTiltLayout(engine, options, layers, input, scale)
      layoutCache = {
        names: layers.names,
        nodeLayers: layers.nodeLayers,
        hidden,
        input,
        scale,
        layout,
      }
      return layout
    },
    frame(layout, palette, color) {
      const cached = frameCache
      if (cached?.layout === layout && cached.palette === palette) return cached.frame
      const planes = layout.planes
      const frame: TiltFrame = {
        layout,
        planes: planes
          ? planes.map((plane) => ({
              height: plane.height,
              fill: color(plane.fill),
              stroke: color(plane.stroke),
            }))
          : null,
      }
      frameCache = { layout, palette, frame }
      return frame
    },
    pick: pickTilted,
    labelMask: createTiltLabelMask,
    layer: createTiltLayer,
    shader: tiltShader,
    height: tiltHeight,
    focusHeight: tiltFocusHeight,
    screen: tiltScreen,
    writeFrame: writeTiltFrame,
    flatten: flattenTilt,
    pointer: tiltPointerPolicy,
    focus: tiltFocusPolicy,
    gesture: (context) => createTiltGesture(context, options),
    center: centerTiltGesture,
    constrain: constrainTiltView,
    fit: fitTiltBounds,
    glide: glideTiltView,
    interpolate: interpolateTiltView,
    fitBounds(layout: TiltLayout, bounds: Bounds | null, whole: boolean): Bounds | null {
      return whole ? (layout.bounds ?? bounds) : bounds
    },
    fitHeights(layout: TiltLayout, nodes: NodeColumns, indices: () => Iterable<number> | null) {
      const selected = indices()
      if (selected === null) return [0, ...layout.layerHeights, ...layout.nodeHeights]
      const heights = new Set<number>()
      for (const index of selected) heights.add(tiltNodeHeight(layout, nodes.slot[index] ?? -1))
      return [...heights]
    },
    hostLayout(cache, surface, sceneVersion, positionsVersion, layers, active, bounds, pitch = 0) {
      const hidden = layers.hiddenNames().join('\u0000')
      const cached = hostCaches.get(cache)
      const input = active ? bounds() : null
      if (
        cached?.surface === surface &&
        cached.sceneVersion === sceneVersion &&
        cached.positionsVersion === positionsVersion &&
        cached.names === layers.names &&
        cached.nodeLayers === layers.nodeLayers &&
        cached.hidden === hidden &&
        cached.active === active &&
        cached.pitch === pitch &&
        (input === null || (cached.input !== null && sameInput(cached.input, input)))
      ) {
        return cached.layout
      }
      const scale = options.maxPitch > 0 ? Math.min(1, Math.max(0, pitch) / options.maxPitch) : 0
      const layout = input === null ? null : this.layout(layers, input, scale)
      hostCaches.set(cache, {
        surface,
        sceneVersion,
        positionsVersion,
        names: layers.names,
        nodeLayers: layers.nodeLayers,
        hidden,
        active,
        pitch,
        input,
        layout,
      })
      return layout
    },
    measure(layout, whole, indices, bounds, reader) {
      const box = bounds(indices(false), reader, false)
      return this.fitBounds(layout, box, whole)
    },
    warnings(state, owner) {
      let seen = warned.get(owner)
      if (!seen) {
        seen = new Set<string>()
        warned.set(owner, seen)
      }
      return warnings(state).filter(([key]) => {
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
    },
  }
  return Object.freeze(engine)
}

export function createTiltEngineFactory(options: TiltOptions): TiltEngineFactory {
  return Object.freeze({
    create(marks: readonly object[]): TiltEngine {
      return createEngine(resolveTiltOptions(options, marks))
    },
  })
}
