import { type BridgeSet, bridgeRadiusAt } from '../core/bridges'
import type { LogCursor } from '../core/change-log'
import {
  boxShape,
  type EdgeColumns,
  type NodeColumns,
  noColor,
  triangleShape,
} from '../core/columns'
import { pathTextureWidth } from '../core/edge-paths'
import { arcSpan, arcStations, latitudeOf } from '../core/geo-arc'
import type { GlobeCamera } from '../core/globe'
import type { HullShape } from '../core/hull-layer'
import { atlasFontSize } from '../core/label-metrics'
import { type LayerFilter, maxLayerSlots } from '../core/mark-layers'
import type { Positions } from '../core/positions'
import type { ShapeLabelFrame, ShapeLayer } from '../core/shape-engine'
import { type SizeScales, sizeRuleShift, sizeSlots } from '../core/size-scale'
import { maxStates, noPaint, type StateBuffers, stateRow, stateRows } from '../core/state-buffers'
import type { TiltEngine, TiltLayer } from '../core/tilt-engine'
import { openTime, type TimeFilter, type TimeSpans } from '../core/time-range'
import { screenWidth, type WidthFloors, widthSlots } from '../core/width-scale'
import type { ZoomRanges } from '../core/zoom-range'
import type { ResolvedTheme } from '../dom/theme'
import type {
  LabelArea,
  LensFrame,
  Renderer,
  RenderFrame,
  RenderInput,
  TiltFrame,
} from '../host/renderer'
import type { View } from '../types'
import { arcVertex } from './arc-shaders'
import { createBackdrop } from './backdrop'
import { BufferCopies } from './buffer-copies'
import { createBundlePass } from './bundle-pass'
import { bundleCorners } from './bundle-shaders'
import { readCaps, warnLimit } from './caps'
import { DrawList } from './draw-list'
import { EdgeCover, layerCap } from './edge-cover'
import type { FlatDraws } from './flat-draws'
import {
  type Attribute,
  createBuffer,
  createProgram,
  createVertexArray,
  DataTexture,
  formats,
  type ProgramSource,
  startPrograms,
  type TextureFormat,
} from './gl'
import { GlState } from './gl-state'
import { atlasWidth, GlyphAtlas } from './glyph-atlas'
import { anchorAttributes, glyphAttributes } from './glyph-attributes'
import { ImageAtlas } from './image-atlas'
import {
  GlyphBuffer,
  glyphStride,
  hullLift,
  LabelLayer,
  LabelPlan,
  sortBySize,
  sortDescending,
  sortEdgesByWidth,
} from './label-layer'
import { freshenContexts, trackContext } from './live-contexts'
import { MarkSlices, SliceArrays, type Slices } from './mark-slices'
import {
  badgeFragment,
  badgeIconGlyph,
  badgeTextMin,
  badgeVertex,
  boxFlag,
  clippedEdgeFragment,
  cornerCurve,
  cornerEdge,
  cornerLabel,
  cornerNode,
  curveVertex,
  edgeFragmentOf,
  edgeVertex,
  edgeVertexOf,
  endHalvesFlag,
  endSplitFlag,
  endWidthUnit,
  labelFragment,
  labelVertex,
  labelVertexOf,
  lensFragment,
  lensVertex,
  nodeFragment,
  nodeVertex,
  triangleFlag,
  withEnds,
} from './shaders'
import { textureUnits } from './texture-units'

function blockBindings(
  gl: WebGL2RenderingContext,
  shared: boolean,
): { readonly Frame: number; readonly States: number } {
  if (!shared) return { Frame: 0, States: 1 }
  const count = gl.getParameter(gl.MAX_UNIFORM_BUFFER_BINDINGS) as number
  return { Frame: count - 2, States: count - 1 }
}
const paletteWidth = 256
const labelInterval = 120
const badgeStride = 40
const lensRing = 1.5
const lensShadow = 10
const lensMargin = 2
const statesBlockSize = stateRows * 48 + 48
const frameFloats = 80
const tiltFloats = frameFloats + widthSlots * 2 + sizeSlots * 4
const tiltHeightFloats = tiltFloats + 4
const tiltFrameFloats = tiltHeightFloats + maxLayerSlots

const units = textureUnits
const unitCount = Math.max(...Object.values(units)) + 1
export const shapeUnitCount = 27

const farZoom = 3e38
const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const noPlane = [0, 0, 0, 1]

interface LabelSet {
  readonly layer: LabelLayer
  readonly buffers: readonly [WebGLBuffer, WebGLBuffer, WebGLBuffer, WebGLBuffer]
  readonly main: WebGLVertexArrayObject
  readonly highlight: WebGLVertexArrayObject
  readonly edgeMain: WebGLVertexArrayObject
  readonly edgeHighlight: WebGLVertexArrayObject
  readonly hullGlyphs: WebGLBuffer
  readonly hullAnchors: WebGLBuffer
  readonly hulls: WebGLVertexArrayObject
  planeGlyphs: WebGLBuffer | null
  planeAnchors: WebGLBuffer | null
  planes: WebGLVertexArrayObject | null
  anchors: Float32Array
  stale: boolean
  moved: boolean
  time: number
  view: string
  duration: number
}

interface Target {
  readonly framebuffer: WebGLFramebuffer
  readonly color: WebGLTexture
  readonly depth: WebGLRenderbuffer
  readonly width: number
  readonly height: number
}

interface LensArea extends RenderFrame {
  readonly x0: number
  readonly y0: number
  readonly size: number
}

interface LensPass {
  readonly program: WebGLProgram
  readonly vao: WebGLVertexArrayObject
  readonly box: WebGLUniformLocation | null
  readonly canvas: WebGLUniformLocation | null
  readonly origin: WebGLUniformLocation | null
  readonly ring: WebGLUniformLocation | null
  readonly colors: WebGLUniformLocation | null
}

function waitOf(a: number, b: number): number {
  if (a < 0) return b
  if (b < 0) return a
  return Math.min(a, b)
}

export function timesShown(scene: RenderInput['scene'], used: boolean): boolean {
  const { nodes, edges, shapes } = scene
  return (used && nodes.time.count + edges.time.count > 0) || shapes.time.count > 0
}

function rgba(color: readonly number[]): readonly number[] {
  return color.map((channel) => channel / 255)
}

const softwareCrowd = 20_000

export function createWebglRenderer(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  invalidate: () => void = () => {},
  engine: TiltEngine | null = null,
): Renderer {
  freshenContexts()
  const context = (canvas as OffscreenCanvas).getContext('webgl2', {
    alpha: true,
    antialias: false,
    stencil: true,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
  })
  if (!context) throw new DOMException('graph: WebGL2 is not available', 'NotSupportedError')
  const renderer = createRenderer(context, invalidate, false, engine)
  const untrack = trackContext(context)
  const extension = context.getExtension('WEBGL_lose_context')
  const destroy = renderer.destroy
  renderer.destroy = (lose = true) => {
    untrack()
    destroy(lose)
  }
  renderer.suspend = () => {
    renderer.destroy()
    if (!extension) return null
    return {
      lost: () => context.isContextLost(),
      restore: () => {
        freshenContexts()
        extension.restoreContext()
      },
      lose: () => extension.loseContext(),
    }
  }
  return renderer
}

export function createSharedRenderer(
  gl: WebGL2RenderingContext,
  invalidate: () => void = () => {},
  engine: TiltEngine | null = null,
): Renderer {
  const state = new GlState(gl, unitCount)
  const inner = state.guard(() => createRenderer(gl, invalidate, true, engine))
  let palette: { readonly colors: Uint8Array; readonly count: number } | null = null
  const applyPalette = () => {
    if (!palette) return
    inner.setPalette(palette.colors, palette.count)
    palette = null
  }
  return {
    sync: (input) => {
      if (input.scene.shapes.any) state.widen(shapeUnitCount)
      state.guard(() => {
        applyPalette()
        inner.sync(input)
      })
    },
    setPalette: (colors, count) => {
      palette = { colors, count }
    },
    setTheme: (theme) => inner.setTheme(theme),
    render: (frame) =>
      state.guard(() => {
        applyPalette()
        return inner.render(frame)
      }),
    stats: () =>
      inner.stats?.() ?? {
        nodeLabels: 0,
        edgeLabels: 0,
        shapeLabels: 0,
        labelTime: 0,
        textureBytes: 0,
      },
    ready: () => inner.ready?.() ?? Promise.resolve(),
    holding: () => !!inner.holding?.(),
    destroy: (lose = true) => state.guard(() => inner.destroy(lose)),
  }
}

function createRenderer(
  gl: WebGL2RenderingContext,
  invalidate: () => void,
  shared: boolean,
  engine: TiltEngine | null,
): Renderer {
  const blocks = blockBindings(gl, shared)
  const shader = (source: string): string => engine?.shader?.(source) ?? source
  const capEdges = !shared && (gl.getContextAttributes()?.stencil ?? false)
  const format = formats(gl)
  const caps = readCaps(gl)
  const copies = caps.software ? new BufferCopies() : null
  let flat: FlatDraws | null = null
  let holding = caps.software
  let destroyed = false
  const flatLoad = copies
    ? import('./flat-draws')
        .then(({ FlatDraws }) => {
          if (destroyed || gl.isContextLost()) return
          flat = new FlatDraws(gl, copies, [edgeCorner, curveCorner])
          if (input) flat.arrows(input.scene.edges)
        })
        .catch(() => warnLimit('flat', 'the software drawing path failed to load'))
        .then(() => {
          holding = false
          if (!destroyed) invalidate()
        })
    : null
  const arrayBuffer = (data: ArrayBufferView, usage: number): WebGLBuffer => {
    const buffer = createBuffer(gl, data, usage)
    copies?.keep(buffer, data)
    return buffer
  }
  const arrayData = (buffer: WebGLBuffer, data: ArrayBufferView, usage: number): void => {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, data, usage)
    copies?.keep(buffer, data)
  }
  const vertexArray = (
    program: WebGLProgram,
    attributes: readonly Attribute[],
  ): WebGLVertexArrayObject => {
    const vao = createVertexArray(gl, program, attributes)
    copies?.arrays.set(vao, attributes)
    return vao
  }
  const dataLimit = caps.dataCapacity
  const floats = (texture: TextureFormat) =>
    new DataTexture(gl, texture, (length) => new Float32Array(length), caps.maxTextureSize)
  const words = (texture: TextureFormat) =>
    new DataTexture(gl, texture, (length) => new Uint32Array(length), caps.maxTextureSize)

  const nodePosition = floats(format.rg32f)
  const nodeStyle = floats(format.rgba32f)
  const nodePaint = words(format.rgba32ui)
  const nodeState = words(format.r32ui)
  const nodeDecor = words(format.rgba32ui)
  const nodeBox = floats(format.rgba32f)
  const edgeTopology = words(format.rgba32ui)
  const edgeStyle = floats(format.rgba32f)
  const edgeState = words(format.r32ui)
  const nodeZoom = floats(format.rgba32f)
  const edgeZoom = floats(format.rg32f)
  const nodeTime = floats(format.rgba32f)
  const edgeTime = floats(format.rgba32f)
  const edgeEnds = words(format.rgba32ui)
  const rangeTextures = [nodeZoom, edgeZoom, nodeTime, edgeTime, edgeEnds]
  let endsUsed = false
  let halvesUsed = false
  let zoomUsed = false
  let boxesSeen = false
  let timeUsed = false
  const swapCursors: (LogCursor | null)[] = [null, null]
  const nodeTextures = [nodePosition, nodeStyle, nodePaint, nodeState, nodeDecor, nodeBox]
  const images = new ImageAtlas(gl, invalidate, caps.maxArrayLayers)
  const floatBits = new Float32Array(1)
  const floatWord = new Uint32Array(floatBits.buffer)
  const edgeTextures = [edgeTopology, edgeStyle, edgeState]
  const cover = new EdgeCover()
  let coverStale = false

  const palette = gl.createTexture()
  let paletteRows = 0
  const atlasTexture = gl.createTexture()
  let atlasGeneration = -1
  let atlasRows = 0
  const bound: ReadonlyArray<readonly [number, WebGLTexture]> = [
    [units.palette, palette],
    [units.nodePosition, nodePosition.texture],
    [units.nodeStyle, nodeStyle.texture],
    [units.nodePaint, nodePaint.texture],
    [units.nodeState, nodeState.texture],
    [units.edgeTopology, edgeTopology.texture],
    [units.edgeStyle, edgeStyle.texture],
    [units.edgeState, edgeState.texture],
    [units.atlas, atlasTexture],
    [units.nodeDecor, nodeDecor.texture],
    [units.nodeBox, nodeBox.texture],
    [units.nodeZoom, nodeZoom.texture],
    [units.edgeZoom, edgeZoom.texture],
    [units.nodeTime, nodeTime.texture],
    [units.edgeTime, edgeTime.texture],
    [units.edgeEnds, edgeEnds.texture],
  ]
  const screenArea: { -readonly [K in keyof LabelArea]: LabelArea[K] } = {
    view: { x: 0, y: 0, zoom: 1 },
    width: 0,
    height: 0,
    mode: 'visible',
    globe: null,
    tilt: null,
  }
  const boundUnits = bound.map(([unit]) => unit)
  const boundTextures = bound.map(([, texture]) => texture)
  for (const texture of [palette, atlasTexture]) {
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const filter = texture === atlasTexture ? gl.LINEAR : gl.NEAREST
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
  }

  const frameBlock = new Float32Array(tiltFrameFloats).fill(
    screenWidth,
    frameFloats,
    frameFloats + widthSlots * 2,
  )
  frameBlock.set([1, 0, 1, 0], tiltFloats)
  const frameWords = new Uint32Array(frameBlock.buffer)
  const frameBuffer = gl.createBuffer()
  gl.bindBuffer(gl.UNIFORM_BUFFER, frameBuffer)
  gl.bufferData(gl.UNIFORM_BUFFER, frameBlock, gl.DYNAMIC_DRAW)
  let edgeFloorsSent: WidthFloors | null = null
  let shapeFloorsSent: WidthFloors | null = null
  let edgeFloorsVersion = -1
  let shapeFloorsVersion = -1
  let sizeScalesSent: SizeScales | null = null
  let sizeScalesVersion = -1
  let tiltSent = false
  gl.bindBufferBase(gl.UNIFORM_BUFFER, blocks.Frame, frameBuffer)
  const statesBlock = new ArrayBuffer(statesBlockSize)
  const statesBuffer = gl.createBuffer()
  gl.bindBuffer(gl.UNIFORM_BUFFER, statesBuffer)
  gl.bufferData(gl.UNIFORM_BUFFER, statesBlock.byteLength, gl.DYNAMIC_DRAW)
  gl.bindBufferBase(gl.UNIFORM_BUFFER, blocks.States, statesBuffer)
  let tableVersion = -1
  let highlightVersion = -1

  const [nodeProgram, edgeProgram, labelProgram, badgeProgram, plainLabelProgram] = startPrograms(
    gl,
    [
      [shader(nodeVertex), shader(nodeFragment)],
      [shader(edgeVertex), shader(clippedEdgeFragment)],
      [shader(labelVertex), shader(labelFragment)],
      [shader(badgeVertex), shader(badgeFragment)],
      ...(caps.software ? [[shader(labelVertexOf(false)), shader(labelFragment)] as const] : []),
    ],
    blocks,
  )()
  const glyphProgram = plainLabelProgram ?? labelProgram
  const programs = [nodeProgram, edgeProgram, labelProgram, badgeProgram]
  if (glyphProgram !== labelProgram) programs.push(glyphProgram)
  const locations = new Map<
    WebGLProgram,
    {
      readonly layerSlot: WebGLUniformLocation | null
      readonly overlay: WebGLUniformLocation | null
      readonly flowTime: WebGLUniformLocation | null
      readonly bundleMix: WebGLUniformLocation | null
      readonly pathLanes: WebGLUniformLocation | null
      readonly pathMeasured: WebGLUniformLocation | null
      readonly bridgeLook: WebGLUniformLocation | null
      readonly arcPiece: WebGLUniformLocation | null
      readonly edgeHalf: WebGLUniformLocation | null
      readonly tiltPass: WebGLUniformLocation | null
    }
  >()
  let arcPiece = 0
  let edgeHalf = 0
  let flowTime = 0
  let passHeight: number | null = null
  let passKind = 1
  const tiltPassPrograms = new WeakSet<WebGLProgram>()
  const endSources = new Map<WebGLProgram, readonly [string, string]>()
  const endPrograms = new Map<WebGLProgram, WebGLProgram>()
  function prepare(program: WebGLProgram, sources?: readonly [string, string]): void {
    if (sources) endSources.set(program, sources)
    gl.useProgram(program)
    for (const [name, unit] of Object.entries(units)) {
      const location = gl.getUniformLocation(program, name)
      if (location) gl.uniform1i(location, unit)
    }
    locations.set(program, {
      layerSlot: gl.getUniformLocation(program, 'layerSlot'),
      overlay: gl.getUniformLocation(program, 'overlay'),
      flowTime: gl.getUniformLocation(program, 'flowTime'),
      bundleMix: gl.getUniformLocation(program, 'bundleMix'),
      pathLanes: gl.getUniformLocation(program, 'pathLanes'),
      pathMeasured: gl.getUniformLocation(program, 'pathMeasured'),
      bridgeLook: gl.getUniformLocation(program, 'bridgeLook'),
      arcPiece: gl.getUniformLocation(program, 'arcPiece'),
      edgeHalf: gl.getUniformLocation(program, 'edgeHalf'),
      tiltPass: gl.getUniformLocation(program, 'tiltPass'),
    })
  }
  for (const program of programs) prepare(program)
  endSources.set(edgeProgram, [shader(edgeVertex), shader(clippedEdgeFragment)])
  function withEndsOf(program: WebGLProgram): WebGLProgram {
    const made = endPrograms.get(program)
    if (made) return made
    const sources = endSources.get(program)
    if (!sources) return program
    const created = createProgram(gl, withEnds(sources[0]), withEnds(sources[1]), blocks)
    prepare(created)
    programs.push(created)
    endPrograms.set(program, created)
    return created
  }
  for (const program of [labelProgram, glyphProgram]) {
    gl.useProgram(program)
    gl.uniform1f(gl.getUniformLocation(program, 'atlasFontSize'), atlasFontSize)
  }

  const backdrop = createBackdrop(gl, blocks)
  let shapeLayer: ShapeLayer | null = null
  let tiltLayer: TiltLayer | null = null
  let tiltEngine: TiltEngine | null = null
  function tiltLayerOf(engine: TiltEngine): TiltLayer {
    if (tiltEngine === engine && tiltLayer) return tiltLayer
    tiltLayer?.destroy()
    tiltEngine = engine
    tiltLayer = engine.layer(gl, blocks)
    return tiltLayer
  }
  let shapeLabelKey = ''
  let hullLabelVersion: number | undefined = -1
  let hullAnchorVersion = -1
  let shapeShift = 0
  const nodeCorner = arrayBuffer(cornerNode, gl.STATIC_DRAW)
  const edgeCorner = arrayBuffer(cornerEdge, gl.STATIC_DRAW)
  const curveCorner = arrayBuffer(cornerCurve, gl.STATIC_DRAW)
  const labelCorner = arrayBuffer(cornerLabel, gl.STATIC_DRAW)
  const nodeIndices = arrayBuffer(new Uint32Array(0), gl.DYNAMIC_DRAW)
  const edgeIndices = arrayBuffer(new Uint32Array(0), gl.DYNAMIC_DRAW)
  const nodeOverlayIndices = arrayBuffer(new Uint32Array(0), gl.DYNAMIC_DRAW)
  const edgeOverlayIndices = arrayBuffer(new Uint32Array(0), gl.DYNAMIC_DRAW)
  const curveIndices = arrayBuffer(new Uint32Array(0), gl.DYNAMIC_DRAW)
  const halfIndices = arrayBuffer(new Uint32Array(0), gl.DYNAMIC_DRAW)
  const containerIndices = arrayBuffer(new Uint32Array(0), gl.DYNAMIC_DRAW)
  const badgeBuffer = arrayBuffer(new Uint8Array(0), gl.DYNAMIC_DRAW)
  const badgeGlyphBuffer = arrayBuffer(new Uint8Array(0), gl.DYNAMIC_DRAW)
  const warmIndex = arrayBuffer(new Uint32Array(2), gl.STATIC_DRAW)
  const warmGlyph = arrayBuffer(new Uint8Array(glyphStride * 2), gl.STATIC_DRAW)
  const warmBadge = arrayBuffer(new Uint8Array(badgeStride * 2), gl.STATIC_DRAW)
  const buffers = [
    nodeCorner,
    edgeCorner,
    curveCorner,
    labelCorner,
    nodeIndices,
    edgeIndices,
    nodeOverlayIndices,
    edgeOverlayIndices,
    curveIndices,
    halfIndices,
    containerIndices,
    badgeBuffer,
    badgeGlyphBuffer,
    warmIndex,
    warmGlyph,
    warmBadge,
  ]

  const corner = (buffer: WebGLBuffer, size = 2): Attribute => ({
    name: 'corner',
    buffer,
    size,
    type: gl.FLOAT,
    divisor: 0,
  })
  const instance = (buffer: WebGLBuffer): Attribute => ({
    name: 'instance',
    buffer,
    size: 1,
    type: gl.UNSIGNED_INT,
    integer: true,
    divisor: 1,
  })
  const glyphs = (buffer: WebGLBuffer): Attribute[] => glyphAttributes(gl, labelCorner, buffer)
  const badgeField = (
    buffer: WebGLBuffer,
    name: string,
    offset: number,
    type: number = gl.UNSIGNED_INT,
    size = 1,
  ): Attribute => ({
    name,
    buffer,
    size,
    type,
    integer: type === gl.UNSIGNED_INT,
    divisor: 1,
    stride: badgeStride,
    offset,
  })
  const badgeAttributes = (buffer: WebGLBuffer): Attribute[] => [
    corner(nodeCorner),
    badgeField(buffer, 'badgeNode', 0),
    badgeField(buffer, 'badgeInfo', 4),
    badgeField(buffer, 'badgeFill', 8),
    badgeField(buffer, 'badgeRingColor', 12),
    badgeField(buffer, 'badgeText', 16, gl.FLOAT),
    badgeField(buffer, 'badgeImage', 20, gl.UNSIGNED_INT, 2),
    badgeField(buffer, 'badgeLook', 28, gl.FLOAT, 3),
  ]
  const slices = new SliceArrays(gl)
  const slicedArray = (
    program: WebGLProgram,
    corners: Attribute,
    indices: WebGLBuffer,
  ): WebGLVertexArrayObject =>
    slices.add(vertexArray(program, [corners, instance(indices)]), program, indices)
  const vertexArrays = {
    nodes: slicedArray(nodeProgram, corner(nodeCorner), nodeIndices),
    nodeOverlay: vertexArray(nodeProgram, [corner(nodeCorner), instance(nodeOverlayIndices)]),
    containers: vertexArray(nodeProgram, [corner(nodeCorner), instance(containerIndices)]),
    edges: slicedArray(edgeProgram, corner(edgeCorner, 3), edgeIndices),
    edgeOverlay: vertexArray(edgeProgram, [corner(edgeCorner, 3), instance(edgeOverlayIndices)]),
    edgeHalves: vertexArray(edgeProgram, [corner(edgeCorner, 3), instance(halfIndices)]),
    badges: vertexArray(badgeProgram, badgeAttributes(badgeBuffer)),
    badgeGlyphs: vertexArray(glyphProgram, glyphs(badgeGlyphBuffer)),
  }
  const vertexCounts = new Map<WebGLProgram, number>([
    [nodeProgram, cornerNode.length / 2],
    [edgeProgram, cornerEdge.length / 3],
    [labelProgram, cornerLabel.length / 2],
    [glyphProgram, cornerLabel.length / 2],
    [badgeProgram, cornerNode.length / 2],
  ])
  let warmed = caps.software
  let fence: WebGLSync | null = null
  const bundles = createBundlePass(
    gl,
    blocks,
    prepare,
    shader,
    edgeOverlayIndices,
    halfIndices,
    slices,
    caps.maxTextureSize,
  )
  const arcCorner = arrayBuffer(bundleCorners(arcStations), gl.STATIC_DRAW)
  const geodesicIndices = arrayBuffer(new Uint32Array(0), gl.DYNAMIC_DRAW)
  const spanIndices = arrayBuffer(new Uint32Array(0), gl.DYNAMIC_DRAW)
  buffers.push(arcCorner, geodesicIndices, spanIndices)
  let arcPass: {
    readonly program: WebGLProgram
    readonly geodesic: WebGLVertexArrayObject
    readonly spans: WebGLVertexArrayObject
    readonly overlay: WebGLVertexArrayObject
    readonly halves: WebGLVertexArrayObject
  } | null = null
  let spanOrder = new Uint32Array(0)
  let spanValues = new Float32Array(0)
  let spanSorted = new Float32Array(0)
  let spanLength = 0
  let spansStale = true
  const spanSlices = new MarkSlices()

  function sortSpans(): void {
    spansStale = false
    const scene = input?.scene
    const positions = input?.positions
    if (!scene || !positions) return
    const edges = scene.edges
    if (spanValues.length < edges.capacity) {
      spanValues = new Float32Array(edges.capacity)
      spanOrder = new Uint32Array(edges.capacity)
    }
    spanLength = 0
    for (let index = 0; index < edges.capacity; index++) {
      const source = edges.source[index] ?? 0
      const target = edges.target[index] ?? 0
      if (edges.alive[index] !== 1 || source === target || edges.geodesic[index] === 1) continue
      const ax = positions.x(source)
      const ay = positions.y(source)
      const dx = positions.x(target)
      const dy = positions.y(target)
      const span = Math.hypot(dx - ax, dy - ay) * Math.cos(latitudeOf((ay + dy) / 2))
      if (!(span > 0)) continue
      spanValues[index] = span
      spanOrder[spanLength++] = index
    }
    sortDescending(spanOrder, spanLength, spanValues)
    const sorted = spanSlices.sort(spanOrder.subarray(0, spanLength), slotOf)
    if (spanSorted.length < spanLength) spanSorted = new Float32Array(spanOrder.length)
    for (let at = 0; at < spanLength; at++) spanSorted[at] = spanValues[sorted[at] ?? 0] ?? 0
    arrayData(spanIndices, sorted, gl.DYNAMIC_DRAW)
  }

  function spanCount(threshold: number, slot: number): number {
    if (spansStale) sortSpans()
    const first = spanSlices.first(slot)
    let low = first
    let high = first + spanSlices.count(slot)
    while (low < high) {
      const middle = (low + high) >>> 1
      if ((spanSorted[middle] ?? 0) > threshold) low = middle + 1
      else high = middle
    }
    return low - first
  }

  function arcs(): NonNullable<typeof arcPass> {
    if (arcPass) return arcPass
    const program = createProgram(gl, arcVertex, clippedEdgeFragment, blocks)
    prepare(program, [arcVertex, clippedEdgeFragment])
    programs.push(program)
    vertexCounts.set(program, arcStations * 2)
    const strip = corner(arcCorner)
    arcPass = {
      program,
      geodesic: slicedArray(program, strip, geodesicIndices),
      spans: slicedArray(program, strip, spanIndices),
      overlay: vertexArray(program, [strip, instance(edgeOverlayIndices)]),
      halves: vertexArray(program, [strip, instance(halfIndices)]),
    }
    return arcPass
  }

  let curvePass: {
    readonly program: WebGLProgram
    readonly main: WebGLVertexArrayObject
    readonly overlay: WebGLVertexArrayObject
    readonly halves: WebGLVertexArrayObject
  } | null = null

  let bridgePass: {
    readonly program: WebGLProgram
    readonly main: WebGLVertexArrayObject
    readonly overlay: WebGLVertexArrayObject
    readonly halves: WebGLVertexArrayObject
  } | null = null
  let bridgeTexture: WebGLTexture | null = null
  let bridgeVersion = -1
  let bridgeSet: BridgeSet | null = null
  let bridgeRadius = 0
  let bridgeGap = 0
  let bridgeShown = 0
  let bridgeBytes = 0

  function bridged(): NonNullable<typeof bridgePass> {
    if (bridgePass) return bridgePass
    const vertex = edgeVertexOf(true)
    const fragment = edgeFragmentOf(true, true)
    const program = createProgram(gl, vertex, fragment, blocks)
    prepare(program, [vertex, fragment])
    programs.push(program)
    vertexCounts.set(program, cornerEdge.length / 3)
    bridgePass = {
      program,
      main: slicedArray(program, corner(edgeCorner, 3), edgeIndices),
      overlay: vertexArray(program, [corner(edgeCorner, 3), instance(edgeOverlayIndices)]),
      halves: vertexArray(program, [corner(edgeCorner, 3), instance(halfIndices)]),
    }
    return bridgePass
  }

  function syncBridges(set: BridgeSet | null | undefined): boolean {
    let next = set && set.count > 0 ? set : null
    if (next && next.data.length / 4 / pathTextureWidth > caps.maxTextureSize) {
      warnLimit('bridges', 'too many edge crossings for this device, bridges are not drawn')
      next = null
    }
    const radius = next ? next.size / 2 : 0
    const gap = next?.shape === 'gap' ? 1 : 0
    let changed = next !== bridgeSet || radius !== bridgeRadius || gap !== bridgeGap
    bridgeSet = next
    bridgeRadius = radius
    bridgeGap = gap
    if (next && next.version !== bridgeVersion) {
      bridgeVersion = next.version
      if (!bridgeTexture) {
        bridgeTexture = gl.createTexture()
        gl.bindTexture(gl.TEXTURE_2D, bridgeTexture)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
      }
      gl.bindTexture(gl.TEXTURE_2D, bridgeTexture)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      const rows = next.data.length / 4 / pathTextureWidth
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA32UI,
        pathTextureWidth,
        rows,
        0,
        gl.RGBA_INTEGER,
        gl.UNSIGNED_INT,
        next.data,
      )
      bridgeBytes = next.data.byteLength
      changed = true
    }
    return changed
  }

  function startCurves(): { readonly sources: ProgramSource; finish(): [WebGLProgram] } {
    const sources = [shader(curveVertex), shader(clippedEdgeFragment)] as const
    return { sources, finish: startPrograms(gl, [sources], blocks) }
  }

  function curves(started?: ReturnType<typeof startCurves>): NonNullable<typeof curvePass> {
    if (curvePass) return curvePass
    const { sources, finish } = started ?? startCurves()
    const [program] = finish()
    prepare(program, sources)
    programs.push(program)
    vertexCounts.set(program, cornerCurve.length / 3)
    curvePass = {
      program,
      main: slicedArray(program, corner(curveCorner, 3), curveIndices),
      overlay: vertexArray(program, [corner(curveCorner, 3), instance(edgeOverlayIndices)]),
      halves: vertexArray(program, [corner(curveCorner, 3), instance(halfIndices)]),
    }
    return curvePass
  }

  let nodeCapacity = 0
  let edgeCapacity = 0
  let shownPositions: Positions | null = null
  let positionsVersion = -1
  const uploadPositions = (first: number, last: number): void => {
    const xy = shownPositions?.xy
    if (!xy) return
    const end = Math.min((last + 1) * 2, xy.length, nodePosition.data.length)
    if (end <= first * 2) return
    nodePosition.data.set(xy.subarray(first * 2, end), first * 2)
    nodePosition.upload(first, end / 2 - 1)
  }
  let nodeOverlayCount = 0
  let containerCount = 0
  let containerVersion = -1
  let edgeOverlayCount = 0
  const slotOf = (index: number): number => input?.scene.edges.slot[index] ?? 0
  const curved = new Set<number>()
  const curvedSlices = new MarkSlices()
  let curvedFlags = new Uint8Array(0)
  let curvedChanged = false
  const geodesics = new Set<number>()
  const geodesicSlices = new MarkSlices()
  let geodesicChanged = false
  const halved = new Set<number>()
  let halvedChanged = false
  let input: RenderInput | null = null
  const atlas = new GlyphAtlas('system-ui, sans-serif', caps.maxTextureSize)
  const mainLabels = createLabelSet()
  let lensLabels: LabelSet | null = null
  const labelSets: LabelSet[] = [mainLabels]
  const labelPlan = new LabelPlan()
  let labelOrder = new Uint32Array(0)
  let labelOrderLength = 0
  let screenLabels = false
  let largestLabel = 0
  let edgeLabelOrder = new Uint32Array(0)
  let edgeLabelOrderLength = 0
  let largestEdgeLabel = 0
  let edgeOrderStale = true
  let originX = 0
  let originY = 0
  let orderStale = true
  const nodeList = new DrawList()
  const edgeList = new DrawList()
  let nodeOrderVersion = -1
  let contentVersion = 0
  let timeWindow: TimeFilter | null = null
  let layerFilter: LayerFilter | null = null
  let cachedVersion = -1
  let cachedKey = ''
  let cache: Target | null = null
  let lensTarget: Target | null = null
  let lensPass: LensPass | null = null
  const lensColors = new Float32Array(12)

  function createLabelSet(): LabelSet {
    const empty = () => arrayBuffer(new Uint8Array(0), gl.DYNAMIC_DRAW)
    const buffers = [empty(), empty(), empty(), empty()] as const
    const vao = (buffer: WebGLBuffer, program = glyphProgram) =>
      vertexArray(program, glyphs(buffer))
    const hullGlyphs = empty()
    const hullAnchors = empty()
    return {
      layer: new LabelLayer(),
      buffers,
      main: vao(buffers[0]),
      highlight: vao(buffers[1]),
      edgeMain: vao(buffers[2], labelProgram),
      edgeHighlight: vao(buffers[3], labelProgram),
      hullGlyphs,
      hullAnchors,
      hulls: vertexArray(glyphProgram, [
        ...glyphs(hullGlyphs),
        ...anchorAttributes(gl, hullAnchors),
      ]),
      planeGlyphs: null,
      planeAnchors: null,
      planes: null,
      anchors: new Float32Array(0),
      stale: true,
      moved: false,
      time: Number.NEGATIVE_INFINITY,
      view: '',
      duration: 0,
    }
  }

  function destroyLabelSet(set: LabelSet): void {
    shapeLayer?.forget(set)
    for (const buffer of [
      ...set.buffers,
      set.hullGlyphs,
      set.hullAnchors,
      set.planeGlyphs,
      set.planeAnchors,
    ]) {
      if (!buffer) continue
      copies?.buffers.delete(buffer)
      flat?.drop(buffer)
      gl.deleteBuffer(buffer)
    }
    for (const vao of [
      set.main,
      set.highlight,
      set.edgeMain,
      set.edgeHighlight,
      set.hulls,
      set.planes,
    ]) {
      if (!vao) continue
      copies?.arrays.delete(vao)
      flat?.forget(vao)
      gl.deleteVertexArray(vao)
    }
  }

  function planeTarget(set: LabelSet): {
    readonly glyphs: WebGLBuffer
    readonly anchors: WebGLBuffer
    readonly vao: WebGLVertexArrayObject
  } {
    const existing = set.planes
    if (existing && set.planeGlyphs && set.planeAnchors) {
      return { glyphs: set.planeGlyphs, anchors: set.planeAnchors, vao: existing }
    }
    const glyphBuffer = arrayBuffer(new Uint8Array(0), gl.DYNAMIC_DRAW)
    const anchorBuffer = arrayBuffer(new Uint8Array(0), gl.DYNAMIC_DRAW)
    const vao = vertexArray(glyphProgram, [
      ...glyphs(glyphBuffer),
      ...anchorAttributes(gl, anchorBuffer),
    ])
    set.planeGlyphs = glyphBuffer
    set.planeAnchors = anchorBuffer
    set.planes = vao
    return { glyphs: glyphBuffer, anchors: anchorBuffer, vao }
  }

  function writeHullAnchors(set: LabelSet): void {
    const glyphs = set.layer.hullMain
    const count = glyphs.count
    if (count === 0) return
    if (set.anchors.length < count * 6) {
      set.anchors = new Float32Array(Math.max(count * 6, set.anchors.length * 2))
    }
    const anchors = set.anchors
    const shown = new Map<number, HullShape>()
    for (const shape of input?.hulls?.shapes ?? [])
      if (shape.label) shown.set(shape.label.id, shape)
    const owners = new Uint32Array(glyphs.data, 0, count * (glyphStride / 4))
    for (let i = 0; i < count; i++) {
      const shape = shown.get(owners[i * (glyphStride / 4)] ?? 0)
      const label = shape?.label
      const width = label && label.width > 0 ? label.width : 0
      const at = i * 6
      anchors[at] = label?.x ?? 0
      anchors[at + 1] = label?.y ?? 0
      anchors[at + 2] = shape ? hullLift(shape) : 0
      anchors[at + 3] = shape && width > 0 ? 1 : 0
      anchors[at + 4] = label && width > 0 ? label.extent / width : 0
      anchors[at + 5] = shape && width > 0 ? (shape.padding * 2) / width : 0
    }
    arrayData(set.hullAnchors, anchors.subarray(0, count * 6), gl.DYNAMIC_DRAW)
  }

  function invalidateLabels(): void {
    for (const set of labelSets) set.stale = true
  }

  function moveLabels(): void {
    for (const set of labelSets) set.moved = true
  }

  function touch(): void {
    contentVersion++
  }
  const imageOf: (string | null)[] = []
  const badgeImageOf: (string[] | null)[] = []
  let badgeImageNodes = 0
  const badged = new Set<number>()
  const badgeGlyphs = new GlyphBuffer()
  let badgeData = new ArrayBuffer(badgeStride * 64)
  let badgeCount = 0
  let badgesStale = false
  let badgesOn = true
  let badgeGeneration = -1
  let stateBadgeVersion = 0
  let stateIconVersion = 0
  let stateIcons: string[] = []

  function packNode(nodes: NodeColumns, index: number): void {
    for (const set of labelSets) set.layer.forgetNode(index)
    nodeList.set(index, nodes.alive[index] === 1 ? (nodes.slot[index] ?? 0) : -1)
    const at = index * 4
    const shape = nodes.shape[index] ?? 0
    const boxed = shape === boxShape
    if (boxed) boxesSeen = true
    const flags =
      (boxed ? boxFlag : shape === triangleShape ? triangleFlag : shape) |
      ((nodes.screenUnits[index] ?? 0) << 2) |
      ((nodes.alive[index] ?? 0) << 3) |
      (Math.min(nodes.slot[index] ?? 0, maxLayerSlots) << 4) |
      ((nodes.sizeRule[index] ?? 0) << sizeRuleShift)
    nodeStyle.data[at] = nodes.size[index] ?? 0
    nodeStyle.data[at + 1] = nodes.strokeWidth[index] ?? 0
    nodeStyle.data[at + 2] = nodes.opacity[index] ?? 1
    nodeStyle.data[at + 3] = flags
    nodePaint.data[at] = nodes.fill[index] ?? 0
    nodePaint.data[at + 1] = nodes.stroke[index] ?? 0
    nodePaint.data[at + 2] = nodes.slot[index] ?? 0
    nodePaint.data[at + 3] = nodes.outline[index] ?? noColor
    const src = nodes.alive[index] === 1 ? (nodes.image[index] ?? null) : null
    const previous = imageOf[index] ?? null
    if (src !== previous) {
      if (previous) images.release(previous)
      if (src) images.acquire(src)
      imageOf[index] = src
    }
    floatBits[0] = nodes.imageScale[index] ?? 1
    nodeDecor.data[at] = src ? images.layer(src) + 1 : 0
    nodeDecor.data[at + 1] = nodes.imageColor[index] ?? noColor
    nodeDecor.data[at + 2] = floatWord[0] ?? 0
    floatBits[0] = nodes.outlineWidth[index] ?? 0
    nodeDecor.data[at + 3] = floatWord[0] ?? 0
    const badges = nodes.alive[index] === 1 ? nodes.badges[index] : null
    if (!badges && badged.size === 0) return
    if (badges || badged.has(index)) badgesStale = true
    if (badges) badged.add(index)
    else badged.delete(index)
    const sources = badges?.flatMap((badge) => (badge.image ? [badge.image] : [])) ?? []
    const icons = sources.length > 0 ? sources : null
    const held = badgeImageOf[index] ?? null
    if (!icons && !held) return
    for (const icon of icons ?? []) images.acquire(icon)
    for (const icon of held ?? []) images.release(icon)
    badgeImageNodes += (icons ? 1 : 0) - (held ? 1 : 0)
    badgeImageOf[index] = icons
  }

  function refreshImages(nodes: NodeColumns): void {
    const loaded = images.takeLoaded()
    if (!loaded) return
    if (badgeImageNodes > 0 || stateIcons.length > 0) badgesStale = true
    let first = Number.POSITIVE_INFINITY
    let last = -1
    for (let index = 0; index < nodes.capacity; index++) {
      const src = imageOf[index]
      if (!src || !loaded.has(src)) continue
      nodeDecor.data[index * 4] = images.layer(src) + 1
      first = Math.min(first, index)
      last = Math.max(last, index)
    }
    nodeDecor.upload(first, last)
    touch()
  }

  function rebuildBadges(): void {
    if (!input) return
    touch()
    const nodes = input.scene.nodes
    const generation = atlas.generation
    badgeGlyphs.clear()
    badgeCount = 0
    let words = new Uint32Array(badgeData)
    let floats = new Float32Array(badgeData)
    const order = nodes.order
    const states = input.states
    const stated = states.nodeBadgeBits !== 0 && states.badgedNodes.size > 0
    const all = stated ? new Set([...badged, ...states.badgedNodes]) : badged
    const listed =
      order.used && all.size > 1 ? [...all].sort((a, b) => order.rankOf(a) - order.rankOf(b)) : all
    for (const index of listed) {
      const own = nodes.badges[index] ?? null
      for (const badge of (stated ? states.nodeBadges(index, own) : own) ?? []) {
        if ((badgeCount + 1) * badgeStride > badgeData.byteLength) {
          const grown = new ArrayBuffer(badgeData.byteLength * 2)
          new Uint8Array(grown).set(new Uint8Array(badgeData))
          badgeData = grown
          words = new Uint32Array(badgeData)
          floats = new Float32Array(badgeData)
        }
        const line = badge.text ? atlas.line(badge.text, 500) : null
        const at = badgeCount * (badgeStride / 4)
        const icon = badge.image ? 8 : 0
        words[at] = index
        words[at + 1] = badge.corner | (line ? 4 : 0) | icon
        words[at + 2] = badge.fill
        words[at + 3] = badge.ring
        floats[at + 4] = line?.width ?? 0
        words[at + 5] = badge.image ? images.layer(badge.image) + 1 : 0
        words[at + 6] = badge.imageColor
        floats[at + 7] = badge.ringWidth
        floats[at + 8] = badge.imageScale
        floats[at + 9] = badge.minSize
        if (line) {
          const kind = 2 | (badge.corner << 2) | (icon ? badgeIconGlyph : 0)
          const shown = Math.max(badge.minSize, badgeTextMin)
          badgeGlyphs.push(index, kind, line, atlas.height, 0, 0, 1, badge.color, shown)
        }
        badgeCount++
      }
    }
    if (atlas.generation !== generation) {
      invalidateLabels()
      rebuildBadges()
      return
    }
    touch()
    badgesStale = false
    badgeGeneration = atlas.generation
    arrayData(badgeBuffer, new Uint8Array(badgeData, 0, badgeCount * badgeStride), gl.DYNAMIC_DRAW)
    arrayData(
      badgeGlyphBuffer,
      new Uint8Array(badgeGlyphs.data, 0, badgeGlyphs.count * glyphStride),
      gl.DYNAMIC_DRAW,
    )
  }

  function packEdge(edges: EdgeColumns, index: number): void {
    for (const set of labelSets) set.layer.forgetEdge(index)
    const at = index * 4
    const source = edges.source[index] ?? 0
    const target = edges.target[index] ?? 0
    const alive = edges.alive[index] === 1 && source < dataLimit && target < dataLimit ? 1 : 0
    const moved = edgeList.set(index, alive === 1 ? (edges.slot[index] ?? 0) : -1)
    if (moved) {
      bundles.moved(index)
      if (curvedFlags[index] === 1) curvedChanged = true
      if (geodesics.size > 0 && geodesics.has(index)) geodesicChanged = true
    }
    edgeTopology.data[at] = source
    edgeTopology.data[at + 1] = target
    edgeTopology.data[at + 2] = edges.color[index] ?? 0
    edgeTopology.data[at + 3] =
      (edges.dash[index] ?? 0) |
      ((edges.arrow[index] ?? 0) << 2) |
      (alive << 4) |
      ((edges.geodesic[index] ?? 0) << 5) |
      ((edges.slot[index] ?? 0) << 6)
    edgeStyle.data[at] = edges.width[index] ?? 0
    edgeStyle.data[at + 1] = edges.opacity[index] ?? 1
    const bend = edges.bend[index] ?? 0
    edgeStyle.data[at + 2] = bend
    edgeStyle.data[at + 3] = edges.flow[index] ?? 0
    if (capEdges) coverEdge(edges, index)
    const isCurved =
      edges.alive[index] === 1 && (bend !== 0 || edges.source[index] === edges.target[index])
    const isGeodesic = edges.alive[index] === 1 && edges.geodesic[index] === 1
    if (isGeodesic !== geodesics.has(index)) {
      if (isGeodesic) geodesics.add(index)
      else geodesics.delete(index)
      geodesicChanged = true
    }
    if (isCurved !== (curvedFlags[index] === 1)) {
      curvedFlags[index] = isCurved ? 1 : 0
      if (isCurved) curved.add(index)
      else curved.delete(index)
      curvedChanged = true
    }
    const isHalved = edges.alive[index] === 1 && edges.ends?.halves[index] === 1
    if (isHalved !== halved.has(index)) {
      if (isHalved) halved.add(index)
      else halved.delete(index)
      halvedChanged = true
    }
  }

  function coverEdge(edges: EdgeColumns, index: number): void {
    const ends = edges.ends
    const split = ends !== null && ends.styled[index] === 1
    cover.set(
      index,
      edges.alive[index] === 1,
      edges.opacity[index] ?? 1,
      split ? (ends.color[index * 2] ?? 0) : (edges.color[index] ?? 0),
      split ? (ends.color[index * 2 + 1] ?? 0) : (edges.color[index] ?? 0),
    )
  }

  function packEnds(edges: EdgeColumns, index: number): void {
    const data = edgeEnds.data
    const at = index * 4
    const ends = edges.ends
    const halves = ends?.halves[index] === 1 ? endHalvesFlag : 0
    if (ends?.styled[index] !== 1) {
      data[at] = 0
      data[at + 1] = 0
      data[at + 2] = 0
      data[at + 3] = halves ? (Math.round((ends?.split[index] ?? 0.5) * 65535) | halves) >>> 0 : 0
      return
    }
    const fixed = (width: number) => Math.min(65535, Math.max(0, Math.round(width * endWidthUnit)))
    data[at] = ends.color[index * 2] ?? 0
    data[at + 1] = ends.color[index * 2 + 1] ?? 0
    data[at + 2] =
      (fixed(ends.width[index * 2] ?? 0) | (fixed(ends.width[index * 2 + 1] ?? 0) << 16)) >>> 0
    data[at + 3] =
      (Math.round((ends.split[index] ?? 0.5) * 65535) |
        ((ends.dash[index * 2] ?? 0) << 16) |
        ((ends.dash[index * 2 + 1] ?? 0) << 18) |
        endSplitFlag |
        halves) >>>
      0
  }

  function syncEnds(next: RenderInput): void {
    const edges = next.scene.edges
    let full = next.full
    if (!endsUsed) {
      if (!edges.ends || edges.ends.styledCount + edges.ends.halvesCount === 0) return
      endsUsed = true
      full = true
    }
    const all = edgeEnds.reserve(edges.capacity) || full
    let first = all ? 0 : Number.POSITIVE_INFINITY
    let last = all ? edges.capacity - 1 : -1
    if (all) {
      for (let index = 0; index < edges.capacity; index++) packEnds(edges, index)
    } else {
      for (const index of next.dirty.edges.indices()) {
        packEnds(edges, index)
        first = Math.min(first, index)
        last = Math.max(last, index)
      }
    }
    edgeEnds.upload(first, last)
  }

  function syncNodes(next: RenderInput): void {
    const nodes = next.scene.nodes
    if (nodes.capacity > dataLimit) {
      warnLimit('nodes', `this device draws at most ${dataLimit} nodes, the others are hidden`)
    }
    const grown = nodeTextures.map((texture) => texture.reserve(nodes.capacity)).some(Boolean)
    if (nodes.capacity > nodeCapacity) {
      nodeCapacity = nodes.capacity
      nodeList.reserve(Math.min(nodeCapacity, dataLimit))
    }
    const order = nodes.order
    const reordered = order.used && order.version !== nodeOrderVersion
    if (reordered) {
      nodeOrderVersion = order.version
      if (badged.size + next.states.badgedNodes.size > 1) badgesStale = true
      touch()
    }
    let first = Number.POSITIVE_INFINITY
    let last = -1
    if (next.full || grown) {
      for (let index = 0; index < nodes.capacity; index++) packNode(nodes, index)
      first = 0
      last = nodes.capacity - 1
    } else {
      for (const index of next.dirty.nodes.indices()) {
        packNode(nodes, index)
        first = Math.min(first, index)
        last = Math.max(last, index)
      }
    }
    const drawn = order.used
      ? nodeList.follow(order.list.subarray(0, order.length), reordered)
      : nodeList.settle()
    if (drawn) arrayData(nodeIndices, drawn, gl.DYNAMIC_DRAW)
    nodeStyle.upload(first, last)
    nodePaint.upload(first, last)
    nodeDecor.upload(first, last)
    if (last >= first) touch()
    const positions = next.positions
    if (next.full || grown || positions !== shownPositions) {
      shownPositions = positions
      const xy = positions.xy
      nodePosition.data.set(xy.subarray(0, Math.min(xy.length, nodePosition.data.length)))
      nodePosition.upload(0, nodeCapacity - 1)
    } else if (positions.version !== positionsVersion) {
      positions.changedSince(positionsVersion, uploadPositions)
    }
    positionsVersion = positions.version
    const states = next.states
    const range = states.nodeDirty.take()
    if (next.full || grown) {
      nodeState.data.set(
        states.nodeMask.subarray(0, Math.min(states.nodeMask.length, nodeState.data.length)),
      )
      nodeState.upload(0, nodeCapacity - 1)
    } else if (range) {
      copyRange(nodeState, states.nodeMask, range)
      invalidateLabels()
      touch()
    }
    if (next.dirty.nodes.size > 0 || next.full) orderStale = true
    syncContainers(next, grown)
  }

  function packZoom(texture: DataTexture<Float32Array>, ranges: ZoomRanges, index: number): void {
    texture.data[index * 2] = ranges.min[index] ?? 0
    texture.data[index * 2 + 1] = Math.min(ranges.max[index] ?? farZoom, farZoom)
  }

  function packNodeZoom(nodes: NodeColumns, index: number): void {
    const data = nodeZoom.data
    data[index * 4] = nodes.zoom.min[index] ?? 0
    data[index * 4 + 1] = Math.min(nodes.zoom.max[index] ?? farZoom, farZoom)
    const boxed = nodes.shape[index] === boxShape
    data[index * 4 + 2] = boxed ? (nodes.width[index] ?? 0) : 0
    data[index * 4 + 3] = boxed ? (nodes.corner[index] ?? 0) : 0
  }

  function syncZoom(next: RenderInput): void {
    const { nodes, edges } = next.scene
    let full = next.full
    if (!zoomUsed) {
      if (nodes.zoom.count === 0 && edges.zoom.count === 0 && !boxesSeen) return
      zoomUsed = true
      full = true
    }
    const pairs = [
      [nodeZoom, nodes.zoom, nodes.capacity, next.dirty.nodes],
      [edgeZoom, edges.zoom, edges.capacity, next.dirty.edges],
    ] as const
    for (const [texture, ranges, capacity, dirty] of pairs) {
      const all = texture.reserve(capacity) || full
      let first = all ? 0 : Number.POSITIVE_INFINITY
      let last = all ? capacity - 1 : -1
      const pack = (index: number) =>
        texture === nodeZoom ? packNodeZoom(nodes, index) : packZoom(texture, ranges, index)
      if (all) {
        for (let index = 0; index < capacity; index++) pack(index)
      } else {
        for (const index of dirty.indices()) {
          pack(index)
          first = Math.min(first, index)
          last = Math.max(last, index)
        }
      }
      texture.upload(first, last)
      if (last >= first) touch()
    }
  }

  function packSpan(texture: DataTexture<Float32Array>, spans: TimeSpans, index: number): void {
    const at = index * 4
    const data = texture.data
    if (at + 3 < spans.packed.length) {
      data[at] = spans.packed[at] ?? -openTime
      data[at + 1] = spans.packed[at + 1] ?? 0
      data[at + 2] = spans.packed[at + 2] ?? openTime
      data[at + 3] = spans.packed[at + 3] ?? 0
    } else {
      data[at] = -openTime
      data[at + 1] = 0
      data[at + 2] = openTime
      data[at + 3] = 0
    }
  }

  function syncTime(next: RenderInput): void {
    const { nodes, edges } = next.scene
    let full = next.full
    if (!timeUsed) {
      if (nodes.time.count === 0 && edges.time.count === 0) return
      timeUsed = true
      full = true
    }
    const pairs = [
      [nodeTime, nodes.time, nodes.capacity, next.dirty.nodes, 0],
      [edgeTime, edges.time, edges.capacity, next.dirty.edges, 1],
    ] as const
    for (const [texture, spans, capacity, dirty, slot] of pairs) {
      const cursor = swapCursors[slot] ?? null
      const swapped = cursor ? spans.swaps.since(cursor) : null
      swapCursors[slot] = spans.swaps.cursor()
      const all = texture.reserve(capacity) || full || (cursor !== null && swapped === null)
      let first = all ? 0 : Number.POSITIVE_INFINITY
      let last = all ? capacity - 1 : -1
      if (all) {
        const length = Math.min(spans.packed.length, capacity * 4, texture.data.length)
        texture.data.set(spans.packed.subarray(0, length))
        for (let index = length / 4; index < capacity; index++) packSpan(texture, spans, index)
      } else {
        for (const index of dirty.indices()) {
          packSpan(texture, spans, index)
          first = Math.min(first, index)
          last = Math.max(last, index)
        }
        if (swapped) {
          for (const index of swapped) {
            if (index >= capacity) continue
            packSpan(texture, spans, index)
            first = Math.min(first, index)
            last = Math.max(last, index)
          }
        }
      }
      texture.upload(first, last)
    }
  }

  function windowFading(window: TimeFilter | null | undefined): boolean {
    if (!window || window.fade <= 0 || !input) return false
    return input.scene.nodes.time.count + input.scene.edges.time.count > 0
  }

  function syncContainers(next: RenderInput, grown: boolean): void {
    const containers = next.containers
    if (!containers || (containers.version === containerVersion && !grown && !next.full)) return
    containerVersion = containers.version
    const data = nodeBox.data
    data.set(containers.boxes.subarray(0, Math.min(containers.boxes.length, data.length)))
    nodeBox.upload(0, nodeCapacity - 1)
    containerCount = containers.count
    arrayData(containerIndices, containers.order.subarray(0, containerCount), gl.DYNAMIC_DRAW)
    moveLabels()
    touch()
  }

  function copyRange(
    texture: DataTexture<Uint32Array>,
    source: Uint32Array,
    range: readonly [number, number],
  ): void {
    const end = Math.min(range[1] + 1, texture.data.length, source.length)
    if (end <= range[0]) return
    texture.data.set(source.subarray(range[0], end), range[0])
    texture.upload(range[0], end - 1)
  }

  function packStates(states: StateBuffers, first: number, last: number): void {
    const data = edgeState.data
    const end = Math.min(last + 1, data.length / 2)
    const { edgeMask, edgeHalved, edgeNear, edgeFar } = states
    for (let index = first; index < end; index++) {
      const mask = edgeMask[index] ?? 0
      const halves = edgeHalved[index] === 1
      data[index * 2] = halves ? (edgeNear[index] ?? 0) : mask
      data[index * 2 + 1] = halves ? (edgeFar[index] ?? 0) : mask
    }
    edgeState.upload(first, end - 1)
  }

  function syncEdges(next: RenderInput): void {
    const edges = next.scene.edges
    if (edges.capacity > dataLimit) {
      warnLimit('edges', `this device draws at most ${dataLimit} edges, the others are hidden`)
    }
    const grown = edgeTextures.map((texture) => texture.reserve(edges.capacity)).some(Boolean)
    if (curvedFlags.length < edges.capacity) {
      const flags = new Uint8Array(edges.capacity)
      flags.set(curvedFlags)
      curvedFlags = flags
    }
    if (edges.capacity > edgeCapacity) {
      edgeCapacity = edges.capacity
      edgeList.reserve(Math.min(edgeCapacity, dataLimit))
    }
    let first = Number.POSITIVE_INFINITY
    let last = -1
    if (next.full || grown) {
      for (let index = 0; index < edges.capacity; index++) packEdge(edges, index)
      first = 0
      last = edges.capacity - 1
    } else {
      for (const index of next.dirty.edges.indices()) {
        packEdge(edges, index)
        first = Math.min(first, index)
        last = Math.max(last, index)
      }
    }
    const drawn = edgeList.settle()
    if (drawn) arrayData(edgeIndices, drawn, gl.DYNAMIC_DRAW)
    edgeTopology.upload(first, last)
    edgeStyle.upload(first, last)
    if (last >= first) {
      flat?.arrows(edges)
      touch()
    }
    if (curvedChanged) {
      curvedChanged = false
      const list = curvedSlices.sort(Uint32Array.from(curved), slotOf)
      arrayData(curveIndices, list, gl.DYNAMIC_DRAW)
    }
    if (geodesicChanged) {
      geodesicChanged = false
      const list = geodesicSlices.sort(Uint32Array.from(geodesics), slotOf)
      arrayData(geodesicIndices, list, gl.DYNAMIC_DRAW)
    }
    if (halvedChanged) {
      halvedChanged = false
      const list = Uint32Array.from(halved)
      arrayData(halfIndices, list, gl.DYNAMIC_DRAW)
      bundles.halve(Array.from(list))
    }
    const states = next.states
    const range = states.edgeDirty.take()
    let reformed = false
    if (!halvesUsed && states.halvesCount > 0) {
      halvesUsed = true
      edgeState.reformat(format.rg32ui)
      edgeState.reserve(edges.capacity)
      reformed = true
    }
    if (next.full || grown || reformed) {
      if (halvesUsed) packStates(states, 0, edgeCapacity - 1)
      else {
        edgeState.data.set(
          states.edgeMask.subarray(0, Math.min(states.edgeMask.length, edgeState.data.length)),
        )
        edgeState.upload(0, edgeCapacity - 1)
      }
    } else if (range) {
      if (halvesUsed) packStates(states, range[0], range[1])
      else copyRange(edgeState, states.edgeMask, range)
      invalidateLabels()
      touch()
    }
    if (next.dirty.edges.size > 0 || next.full) edgeOrderStale = true
    if (next.dirty.edges.size > 0 || next.full || next.positionsChanged) spansStale = true
  }

  function syncStateBadges(states: RenderInput['states']): void {
    if (states.badgeStyleVersion !== stateIconVersion) {
      stateIconVersion = states.badgeStyleVersion
      const icons: string[] = []
      for (const set of states.stateBadges()) {
        for (const badge of set ?? []) if (badge?.image) icons.push(badge.image)
      }
      for (const icon of icons) images.acquire(icon)
      for (const icon of stateIcons) images.release(icon)
      stateIcons = icons
    }
    if (states.badgeVersion === stateBadgeVersion) return
    stateBadgeVersion = states.badgeVersion
    badgesStale = true
  }

  function syncStates(next: RenderInput): void {
    const states = next.states
    syncStateBadges(states)
    if (states.tableVersion !== tableVersion || next.full) {
      tableVersion = states.tableVersion
      const rows = stateRows * 4
      new Float32Array(statesBlock, 0, rows).set(states.numbers)
      new Uint32Array(statesBlock, rows * 4, rows).set(states.paint)
      new Uint32Array(statesBlock, rows * 8, rows).set(states.labels)
      new Uint32Array(statesBlock, rows * 12, 12).set([
        states.nodeRaise,
        states.edgeRaise,
        states.nodeHide,
        states.edgeHide,
        states.others('nodes'),
        states.others('edges'),
        states.othersHidden('nodes'),
        states.othersHidden('edges'),
        states.shapeRaise,
        states.shapeHide,
        states.others('shapes'),
        states.othersHidden('shapes'),
      ])
      gl.bindBuffer(gl.UNIFORM_BUFFER, statesBuffer)
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, statesBlock)
      invalidateLabels()
      touch()
    }
    if (states.highlightVersion !== highlightVersion || next.full) {
      highlightVersion = states.highlightVersion
      nodeOverlayCount = states.highlightedNodes.length
      edgeOverlayCount = states.highlightedEdges.length
      arrayData(nodeOverlayIndices, Uint32Array.from(states.highlightedNodes), gl.DYNAMIC_DRAW)
      arrayData(edgeOverlayIndices, Uint32Array.from(states.highlightedEdges), gl.DYNAMIC_DRAW)
      bundles.highlight(states.highlightedEdges)
      invalidateLabels()
      touch()
    }
  }

  function syncAtlas(): void {
    if (atlas.generation !== atlasGeneration || atlas.height !== atlasRows) {
      atlasGeneration = atlas.generation
      atlasRows = atlas.height
      atlas.takeDirty()
      gl.bindTexture(gl.TEXTURE_2D, atlasTexture)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.R8,
        atlasWidth,
        atlas.height,
        0,
        gl.RED,
        gl.UNSIGNED_BYTE,
        atlas.pixels,
      )
      touch()
      return
    }
    const range = atlas.takeDirty()
    if (!range) return
    touch()
    gl.bindTexture(gl.TEXTURE_2D, atlasTexture)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      range[0],
      atlasWidth,
      range[1] - range[0] + 1,
      gl.RED,
      gl.UNSIGNED_BYTE,
      atlas.pixels.subarray(range[0] * atlasWidth, (range[1] + 1) * atlasWidth),
    )
  }

  function selectLabels(set: LabelSet, frame: LabelArea, now: number): number {
    if (!input) return -1
    const tilt = frame.tilt
    const planeKey =
      tilt?.planes?.map((plane) => `${plane.hidden ? 1 : 0}${plane.label ?? ''}`).join('|') ?? ''
    const key = `${frame.view.x},${frame.view.y},${frame.view.zoom},${frame.width},${frame.height},${frame.mode},${timeWindow?.serial ?? 0},${layerFilter?.serial ?? 0},${input.states.hide?.serial ?? 0},${frame.globe?.mix ?? 0}${tilt ? `,${frame.view.yaw ?? 0},${frame.view.pitch ?? 0},${tilt.gap},${tilt.nodeHeights.join(',')},${planeKey}` : ''}`
    if (!set.stale && !set.moved && key === set.view) return -1
    const wait = labelInterval - (now - set.time)
    if (!set.stale && wait > 0) return wait
    const nodes = input.scene.nodes
    if (orderStale) {
      if (labelOrder.length < nodes.capacity) labelOrder = new Uint32Array(nodes.capacity)
      const sorted = sortBySize(nodes, labelOrder, labelPlan)
      labelOrderLength = sorted.length
      screenLabels = sorted.screenLabels
      largestLabel = sorted.largest
      orderStale = false
    }
    const edges = input.scene.edges
    if (edgeOrderStale) {
      if (edgeLabelOrder.length < edges.capacity) edgeLabelOrder = new Uint32Array(edges.capacity)
      const sortedEdges = sortEdgesByWidth(edges, edgeLabelOrder)
      edgeLabelOrderLength = sortedEdges.length
      largestEdgeLabel = sortedEdges.largest
      edgeOrderStale = false
    }
    const generation = atlas.generation
    const layer = set.layer
    layer.select(
      {
        nodes,
        positions: input.positions,
        view: frame.view,
        sight: {
          zoom: frame.view.zoom,
          time: timeWindow,
          layers: layerFilter,
          hide: input.states.hide,
        },
        width: frame.width,
        height: frame.height,
        nodeMask: input.states.nodeMask,
        boxes: input.containers?.boxes ?? null,
        labelFlags: input.states.labelFlags,
        highlighted: input.states.highlightedNodes,
        raise: input.states.nodeRaise,
        others: input.states.others('nodes'),
        always: input.states.alwaysNodes,
        order: labelOrder,
        orderLength: labelOrderLength,
        plan: labelPlan,
        screenLabels,
        largestLabel,
        edges,
        edgeMask: input.states.edgeMask,
        edgeLabelFlags: input.states.edgeLabelFlags,
        highlightedEdges: input.states.highlightedEdges,
        edgeRaise: input.states.edgeRaise,
        edgeOthers: input.states.others('edges'),
        alwaysEdges: input.states.alwaysEdges,
        edgeOrder: edgeLabelOrder,
        edgeOrderLength: edgeLabelOrderLength,
        largestEdgeLabel,
        stateNumbers: input.states.numbers,
        statePaint: input.states.paint,
        mode: frame.mode,
        paths: input.bundles ?? null,
        globe: frame.globe && frame.globe.mix > 0 ? frame.globe : null,
        tilt: frame.tilt ?? null,
        shapes: shapeLabelFrame(input),
        hulls: input.hulls?.shapes ?? null,
      },
      atlas,
    )
    if (atlas.generation !== generation) {
      invalidateLabels()
      return selectLabels(set, frame, now)
    }
    syncAtlas()
    const uploads = [layer.main, layer.highlight, layer.edgeMain, layer.edgeHighlight] as const
    uploads.forEach((glyphs, at) => {
      const buffer = set.buffers[at]
      if (!buffer) return
      arrayData(buffer, new Uint8Array(glyphs.data, 0, glyphs.count * glyphStride), gl.DYNAMIC_DRAW)
    })
    shapeLayer?.labels(set, layer.shapeMain, layer.shapeHighlight)
    arrayData(
      set.hullGlyphs,
      new Uint8Array(layer.hullMain.data, 0, layer.hullMain.count * glyphStride),
      gl.DYNAMIC_DRAW,
    )
    writeHullAnchors(set)
    if (layer.planeMain.count > 0) {
      const target = planeTarget(set)
      arrayData(
        target.glyphs,
        new Uint8Array(layer.planeMain.data, 0, layer.planeMain.count * glyphStride),
        gl.DYNAMIC_DRAW,
      )
      arrayData(
        target.anchors,
        layer.planeAnchors.subarray(0, layer.planeMain.count * 6),
        gl.DYNAMIC_DRAW,
      )
    }
    set.stale = false
    set.moved = false
    set.time = now
    set.view = key
    set.duration = performance.now() - now
    if (set === mainLabels) touch()
    return -1
  }

  function shapeLabelFrame(next: RenderInput): ShapeLabelFrame | null {
    const store = next.scene.shapes
    if (!shapeLayer || !store.labels || store.labels.count === 0) return null
    const states = next.states
    return {
      store,
      mask: states.shapeMask,
      flags: states.shapeLabelFlags,
      highlighted: states.highlightedShapes,
      raise: states.shapeRaise,
      others: states.others('shapes'),
      always: states.alwaysShapes,
    }
  }

  function edgeLayerCap(zoom: number, filter: TimeFilter | null = timeWindow): number {
    if (!input || windowFading(filter)) return 0
    const edges = input.scene.edges
    if (input.scene.nodes.zoom.fading(zoom) || edges.zoom.fading(zoom)) return 0
    if (coverStale) {
      coverStale = false
      for (let index = 0; index < edges.capacity; index++) coverEdge(edges, index)
    }
    const states = input.states
    const { numbers, paint, edgeRaise } = states
    const others = states.others('edges')
    let opacity = 1
    let alpha = 1
    const lower = (row: number) => {
      const factor = numbers[row * 4] ?? -1
      if (factor >= 0) opacity = Math.min(opacity, factor)
      const stroke = paint[row * 4 + 1] ?? noPaint
      if (stroke !== noPaint) alpha = Math.min(alpha, cover.alphaOf(stroke))
    }
    for (let bit = 0; bit < maxStates; bit++) {
      if (((edgeRaise >>> bit) & 1) === 0) lower(stateRow('edges', bit, true))
      if (((others >>> bit) & 1) === 1) lower(stateRow('edges', bit, false))
    }
    return layerCap(cover.lowest() * opacity * alpha)
  }

  function textureBytes(): number {
    let bytes =
      paletteRows * paletteWidth * 4 +
      atlasRows * atlasWidth +
      images.bytes +
      bundles.bytes +
      bridgeBytes +
      (flat?.bytes ?? 0)
    for (const texture of [...nodeTextures, ...edgeTextures, ...rangeTextures]) {
      bytes += texture.data.byteLength
    }
    return bytes
  }

  function draw(
    program: WebGLProgram,
    vao: WebGLVertexArrayObject,
    count: number,
    slot: number,
    overlay: number,
    vertices: number = vertexCounts.get(program) ?? 4,
    first = 0,
  ): void {
    if (count === 0) return
    const used = endsUsed ? withEndsOf(program) : program
    const location = locations.get(used)
    gl.useProgram(used)
    gl.uniform1i(location?.layerSlot ?? null, slot)
    gl.uniform1i(location?.overlay ?? null, overlay)
    if (passHeight === null) {
      if (tiltPassPrograms.delete(used)) gl.uniform2f(location?.tiltPass ?? null, 0, 0)
    } else {
      gl.uniform2f(location?.tiltPass ?? null, passKind, passHeight)
      tiltPassPrograms.add(used)
    }
    if (location?.flowTime) gl.uniform1f(location.flowTime, flowTime)
    if (location?.bundleMix) gl.uniform1f(location.bundleMix, bundles.mix)
    if (location?.pathLanes) gl.uniform1f(location.pathLanes, bundles.lanes)
    if (location?.pathMeasured) gl.uniform1f(location.pathMeasured, bundles.measured)
    if (location?.bridgeLook) gl.uniform2f(location.bridgeLook, bridgeShown, bridgeGap)
    if (location?.arcPiece) gl.uniform1f(location.arcPiece, arcPiece)
    if (location?.edgeHalf) gl.uniform1i(location.edgeHalf, edgeHalf)
    if (flat?.handles(vao)) flat.draw(vao, used, vertices, count, first)
    else {
      gl.bindVertexArray(vao)
      slices.seek(vao, first)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, vertices, count)
    }
  }

  function drawMark(
    program: WebGLProgram,
    vao: WebGLVertexArrayObject,
    list: Slices,
    slot: number,
  ): void {
    draw(program, vao, list.count(slot), slot, 0, undefined, list.first(slot))
  }

  function warm(): void {
    const passes: Array<readonly [WebGLProgram, Attribute[]]> = [
      [nodeProgram, [corner(nodeCorner), instance(warmIndex)]],
      [edgeProgram, [corner(edgeCorner, 3), instance(warmIndex)]],
      [labelProgram, glyphs(warmGlyph)],
      [badgeProgram, badgeAttributes(warmBadge)],
    ]
    const box = shared ? (gl.getParameter(gl.SCISSOR_BOX) as Int32Array) : null
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(0, 0, 0, 0)
    for (const [program, attributes] of passes) {
      const vao = createVertexArray(gl, program, attributes)
      draw(program, vao, 1, 0, 0)
      gl.bindVertexArray(null)
      gl.deleteVertexArray(vao)
    }
    gl.disable(gl.SCISSOR_TEST)
    if (box) gl.scissor(box[0] ?? 0, box[1] ?? 0, box[2] ?? 0, box[3] ?? 0)
    warmed = true
  }

  function writeFrame(
    view: View,
    width: number,
    height: number,
    pixelRatio: number,
    all: boolean,
    globe: GlobeCamera | null,
    tilt: TiltFrame | null,
  ) {
    const viewX = view.x - originX
    const viewY = view.y - originY
    const centerX = Math.fround(viewX)
    const centerY = Math.fround(viewY)
    frameBlock[0] = centerX
    frameBlock[1] = centerY
    frameBlock[24] = viewX - centerX
    frameBlock[25] = viewY - centerY
    frameBlock[2] = width
    frameBlock[3] = height
    frameBlock[4] = view.zoom
    frameBlock[5] = pixelRatio
    frameBlock[26] =
      zoomUsed && input && input.scene.nodes.zoom.count + input.scene.edges.zoom.count > 0 ? 1 : 0
    frameBlock[27] = halvesUsed && halved.size > 0 ? 1 : 0
    frameBlock[6] = 6
    frameBlock[7] = all ? 0 : 8
    const timed = timeWindow !== null && input !== null && timesShown(input.scene, timeUsed)
    if (timeWindow) frameBlock.set(timeWindow.packed, 28)
    frameBlock[32] = timed ? 1 : 0
    frameBlock[33] = timeWindow?.fade ?? 0
    frameBlock[34] = timeWindow?.point ? 1 : 0
    frameBlock.set(globe ? globe.matrix : identity, 36)
    frameBlock.set(globe ? globe.plane : noPlane, 52)
    frameBlock[56] = globe ? (globe.view.x - view.x) * view.zoom + (width - globe.width) / 2 : 0
    frameBlock[57] = globe ? (globe.view.y - view.y) * view.zoom + (height - globe.height) / 2 : 0
    frameBlock[58] = globe?.width ?? width
    frameBlock[59] = globe?.height ?? height
    frameBlock[60] = originX
    frameBlock[61] = originY
    frameBlock[62] = globe?.mix ?? 0
    frameBlock[63] = globe?.depth ?? 1
    frameBlock[64] = globe?.scale ?? view.zoom
    frameBlock[65] = globe ? Math.min(arcSpan(globe), 3e38) : 3e38
    if (layerFilter) frameWords.set(layerFilter.masks.subarray(0, 8), 68)
    else frameWords.fill(0, 68, 76)
    let send = frameFloats + floorsToSend()
    const engine = tilt?.layout.engine ?? tiltEngine
    if (engine) {
      send = engine.writeFrame(
        frameBlock,
        tiltFloats,
        tiltHeightFloats,
        tiltFrameFloats,
        tilt,
        view,
        tiltSent,
        send,
      )
      tiltSent = tilt !== null
    }
    gl.bindBuffer(gl.UNIFORM_BUFFER, frameBuffer)
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, frameBlock, 0, send)
  }

  function floorsToSend(): number {
    const edges = input?.scene.edges.floors ?? null
    const shapes = input?.scene.shapes.floors ?? null
    let send = 0
    if (edges && (edges !== edgeFloorsSent || edges.version !== edgeFloorsVersion)) {
      frameBlock.set(edges.least, frameFloats)
      edgeFloorsSent = edges
      edgeFloorsVersion = edges.version
      send = widthSlots
    }
    if (shapes && (shapes !== shapeFloorsSent || shapes.version !== shapeFloorsVersion)) {
      frameBlock.set(shapes.least, frameFloats + widthSlots)
      shapeFloorsSent = shapes
      shapeFloorsVersion = shapes.version
      send = widthSlots * 2
    }
    const sizes = input?.scene.nodes.sizeScales ?? null
    if (sizes && (sizes !== sizeScalesSent || sizes.version !== sizeScalesVersion)) {
      frameBlock.set(sizes.rules, frameFloats + widthSlots * 2)
      sizeScalesSent = sizes
      sizeScalesVersion = sizes.version
      send = widthSlots * 2 + sizeSlots * 4
    }
    return send
  }

  function drawPiece(
    program: WebGLProgram,
    vao: WebGLVertexArrayObject,
    count: number,
    slot: number,
    overlay: number,
    vertices: number,
    piece: number,
    first = 0,
  ): void {
    arcPiece = piece
    draw(program, vao, count, slot, overlay, vertices, first)
    arcPiece = 0
  }

  function drawGeodesics(
    vao: WebGLVertexArrayObject,
    count: number,
    slot: number,
    overlay: number,
    globe: GlobeCamera | null,
    first = 0,
  ): void {
    const program = arcs().program
    draw(program, vao, count, slot, overlay, undefined, first)
    if (globe) return
    arcPiece = 1
    draw(program, vao, count, slot, overlay, undefined, first)
    arcPiece = 0
  }

  function drawEdgeList(
    name: 'overlay' | 'halves',
    count: number,
    slot: number,
    overlay: number,
    jumping: boolean,
    globe: GlobeCamera | null,
  ): void {
    if (count === 0) return
    const straight = name === 'overlay' ? vertexArrays.edgeOverlay : vertexArrays.edgeHalves
    if (jumping) draw(bridged().program, bridged()[name], count, slot, overlay)
    else draw(edgeProgram, straight, count, slot, overlay)
    if (curvePass && curved.size > 0) draw(curvePass.program, curvePass[name], count, slot, overlay)
    const run = (
      program: WebGLProgram,
      vao: WebGLVertexArrayObject,
      count: number,
      vertices: number,
      piece = 0,
    ) => drawPiece(program, vao, count, slot, overlay, vertices, piece)
    if (name === 'overlay') bundles.overlay(count, run, jumping, globe === null)
    else bundles.halves(count, run, jumping, globe === null)
    if (globe || geodesics.size > 0) drawGeodesics(arcs()[name], count, slot, overlay, globe)
  }

  function drawScene(frame: RenderFrame, set: LabelSet, all: boolean): void {
    passHeight = null
    passKind = 1
    const globe = frame.globe && frame.globe.mix > 0 ? frame.globe : null
    writeFrame(
      frame.view,
      frame.width,
      frame.height,
      frame.pixelRatio,
      all,
      globe,
      frame.tilt ?? null,
    )
    const span = globe ? arcSpan(globe) * 0.9 : 0
    let stencilClean = false
    const edgeLayers = capEdges ? edgeLayerCap(frame.view.zoom) : 0
    bridgeShown = bridgeRadiusAt(bridgeRadius * 2, frame.view.zoom)
    const jumping = bridgeSet !== null && bridgeShown > 0
    const tilt = frame.tilt
    if (!tilt) backdrop.drawGrid(frame)
    if (tilt) {
      const curve = curved.size > 0 ? curves() : null
      const marks = input?.scene.layers ?? []
      const label = set.layer
      const drawTilted = (mark: (typeof marks)[number]): void => {
        if (layerFilter && layerFilter[mark.kind][mark.slot] === 1) return
        if (mark.kind === 'nodes') {
          drawMark(nodeProgram, vertexArrays.nodes, nodeList, mark.slot)
          return
        }
        drawMark(edgeProgram, vertexArrays.edges, edgeList, mark.slot)
        if (curve) drawMark(curve.program, curve.main, curvedSlices, mark.slot)
        bundles.drawFixed(
          (program, vao, count, vertices, piece = 0, first = 0) =>
            drawPiece(program, vao, count, mark.slot, 0, vertices, piece, first),
          mark.slot,
          false,
        )
        if (halvesUsed && halved.size > 0) {
          edgeHalf = 1
          draw(edgeProgram, vertexArrays.edgeHalves, halved.size, mark.slot, 0)
          if (curve) draw(curve.program, curve.halves, halved.size, mark.slot, 0)
          bundles.halvesFixed(
            (program, vao, count, vertices, piece = 0) =>
              drawPiece(program, vao, count, mark.slot, 0, vertices, piece),
            false,
          )
          edgeHalf = 0
        }
      }
      const drawLabels = (): void => {
        if (badgesOn) {
          draw(badgeProgram, vertexArrays.badges, badgeCount, 0, 0)
          draw(glyphProgram, vertexArrays.badgeGlyphs, badgeGlyphs.count, 0, 0)
        }
        draw(labelProgram, set.edgeMain, label.edgeMain.count, 0, 0)
        draw(glyphProgram, set.main, label.main.count, 0, 0)
      }
      const drawOverlays = (): void => {
        draw(edgeProgram, vertexArrays.edgeOverlay, edgeOverlayCount, 0, 1)
        if (curve) draw(curve.program, curve.overlay, edgeOverlayCount, 0, 1)
        bundles.overlayFixed(
          (program, vao, count, vertices, piece = 0) =>
            drawPiece(program, vao, count, 0, 1, vertices, piece),
          false,
        )
        if (halvesUsed && halved.size > 0) {
          edgeHalf = 1
          draw(edgeProgram, vertexArrays.edgeOverlay, edgeOverlayCount, 0, 1)
          if (curve) draw(curve.program, curve.overlay, edgeOverlayCount, 0, 1)
          bundles.overlayFixed(
            (program, vao, count, vertices, piece = 0) =>
              drawPiece(program, vao, count, 0, 1, vertices, piece),
            false,
          )
          edgeHalf = 0
        }
        draw(nodeProgram, vertexArrays.nodeOverlay, nodeOverlayCount, 0, 1)
        if (nodeOverlayCount > 0 && badgesOn) {
          draw(badgeProgram, vertexArrays.badges, badgeCount, 0, 1)
          draw(glyphProgram, vertexArrays.badgeGlyphs, badgeGlyphs.count, 0, 1)
        }
        draw(labelProgram, set.edgeHighlight, label.edgeHighlight.count, 0, 1)
        draw(glyphProgram, set.highlight, label.highlight.count, 0, 1)
      }
      tiltLayerOf(tilt.layout.engine).draw({
        layout: tilt.layout,
        view: frame.view,
        planes: tilt.planes,
        originX,
        originY,
        marks,
        pass: (height, kind) => {
          passHeight = height
          passKind = kind
        },
        drawMark: drawTilted,
        drawLabels,
        drawPlaneLabels: () => {
          if (set.planes) draw(glyphProgram, set.planes, label.planeMain.count, 0, 0)
        },
        drawOverlays,
      })
      gl.bindVertexArray(null)
      return
    }
    shapeLayer?.draw(
      layerFilter,
      {
        x: frame.view.x,
        y: frame.view.y,
        zoom: frame.view.zoom,
        width: frame.width,
        height: frame.height,
        pixelRatio: frame.pixelRatio,
        globe: globe !== null,
      },
      set,
    )
    draw(nodeProgram, vertexArrays.containers, containerCount, 0, 2)
    backdrop.drawHulls()
    for (const layer of input?.scene.layers ?? []) {
      if (layerFilter && layerFilter[layer.kind][layer.slot] === 1) continue
      if (layer.kind === 'edges') {
        if (edgeLayers > 0) {
          if (!stencilClean) {
            gl.clearStencil(0)
            gl.clear(gl.STENCIL_BUFFER_BIT)
            stencilClean = true
          }
          gl.enable(gl.STENCIL_TEST)
          gl.stencilFunc(gl.GREATER, edgeLayers, 0xff)
          gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR)
        }
        if (jumping) drawMark(bridged().program, bridged().main, edgeList, layer.slot)
        else drawMark(edgeProgram, vertexArrays.edges, edgeList, layer.slot)
        if (curved.size > 0) {
          const pass = curves()
          drawMark(pass.program, pass.main, curvedSlices, layer.slot)
        }
        bundles.draw(
          (program, vao, count, vertices, piece = 0, first = 0) =>
            drawPiece(program, vao, count, layer.slot, 0, vertices, piece, first),
          layer.slot,
          jumping,
          globe === null,
        )
        const spans = globe ? spanCount(span, layer.slot) : 0
        if (spans > 0) {
          const { program, spans: vao } = arcs()
          draw(program, vao, spans, layer.slot, 0, undefined, spanSlices.first(layer.slot))
        }
        const great = geodesicSlices.count(layer.slot)
        if (great > 0) {
          const first = geodesicSlices.first(layer.slot)
          drawGeodesics(arcs().geodesic, great, layer.slot, 0, globe, first)
        }
        if (halvesUsed && halved.size > 0) {
          edgeHalf = 1
          drawEdgeList('halves', halved.size, layer.slot, 0, jumping, globe)
          edgeHalf = 0
        }
        if (edgeLayers > 0) gl.disable(gl.STENCIL_TEST)
      } else {
        drawMark(nodeProgram, vertexArrays.nodes, nodeList, layer.slot)
        stencilClean = false
      }
    }
    const layer = set.layer
    if (badgesOn) {
      draw(badgeProgram, vertexArrays.badges, badgeCount, 0, 0)
      draw(glyphProgram, vertexArrays.badgeGlyphs, badgeGlyphs.count, 0, 0)
    }
    shapeLayer?.drawLabels(set, 0, layerFilter)
    draw(glyphProgram, set.hulls, layer.hullMain.count, 0, 0)
    draw(labelProgram, set.edgeMain, layer.edgeMain.count, 0, 0)
    draw(glyphProgram, set.main, layer.main.count, 0, 0)
    drawEdgeList('overlay', edgeOverlayCount, 0, 1, jumping, globe)
    if (halvesUsed && halved.size > 0) {
      edgeHalf = 1
      drawEdgeList('overlay', edgeOverlayCount, 0, 1, jumping, globe)
      edgeHalf = 0
    }
    draw(nodeProgram, vertexArrays.nodeOverlay, nodeOverlayCount, 0, 1)
    if (nodeOverlayCount > 0 && badgesOn) {
      draw(badgeProgram, vertexArrays.badges, badgeCount, 0, 1)
      draw(glyphProgram, vertexArrays.badgeGlyphs, badgeGlyphs.count, 0, 1)
    }
    shapeLayer?.drawLabels(set, 1, layerFilter)
    draw(labelProgram, set.edgeHighlight, layer.edgeHighlight.count, 0, 1)
    draw(glyphProgram, set.highlight, layer.highlight.count, 0, 1)
    gl.bindVertexArray(null)
  }

  function createTarget(previous: Target | null, width: number, height: number): Target {
    if (previous && previous.width === width && previous.height === height) return previous
    if (previous) destroyTarget(previous)
    const color = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, color)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height)
    const depth = gl.createRenderbuffer()
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, width, height)
    const framebuffer = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depth)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.bindRenderbuffer(gl.RENDERBUFFER, null)
    return { framebuffer, color, depth, width, height }
  }

  function destroyTarget(target: Target): void {
    gl.deleteFramebuffer(target.framebuffer)
    gl.deleteTexture(target.color)
    gl.deleteRenderbuffer(target.depth)
  }

  function releaseLens(): void {
    if (cache) destroyTarget(cache)
    if (lensTarget) destroyTarget(lensTarget)
    cache = null
    lensTarget = null
    cachedVersion = -1
  }

  function lensProgram(): LensPass {
    if (lensPass) return lensPass
    const program = createProgram(gl, lensVertex, lensFragment, {})
    gl.useProgram(program)
    gl.uniform1i(gl.getUniformLocation(program, 'lensImage'), 0)
    lensPass = {
      program,
      vao: createVertexArray(gl, program, [corner(nodeCorner)]),
      box: gl.getUniformLocation(program, 'lensBox'),
      canvas: gl.getUniformLocation(program, 'lensCanvas'),
      origin: gl.getUniformLocation(program, 'lensOrigin'),
      ring: gl.getUniformLocation(program, 'lensRing'),
      colors: gl.getUniformLocation(program, 'lensColors'),
    }
    return lensPass
  }

  function fittedRatio(frame: RenderFrame, width: number, height: number): number {
    const ratio = frame.pixelRatio
    const wanted = Math.round(frame.width * ratio)
    const tall = Math.round(frame.height * ratio)
    if (wanted <= width + 1 && tall <= height + 1) return ratio
    return Math.max(Math.min(width / frame.width, height / frame.height), Number.MIN_VALUE)
  }

  function fittedLens(lens: LensFrame | null, ratio: number): LensFrame | null {
    if (!lens) return null
    const most = (caps.maxDrawingBuffer / 2 - lensMargin - 1) / ratio
    return lens.radius <= most ? lens : { ...lens, radius: Math.max(1, most) }
  }

  function lensFrame(lens: LensFrame, ratio: number): LensArea {
    const reach = Math.ceil(lens.radius * ratio) + lensMargin
    const size = reach * 2
    const x0 = Math.floor(lens.x * ratio) - reach
    const y0 = Math.floor(lens.y * ratio) - reach
    const zoom = lens.view.zoom
    return {
      view: {
        x: lens.view.x + ((x0 + reach) / ratio - lens.x) / zoom,
        y: lens.view.y + ((y0 + reach) / ratio - lens.y) / zoom,
        zoom,
      },
      width: size / ratio,
      height: size / ratio,
      pixelRatio: ratio,
      x0,
      y0,
      size,
    }
  }

  function drawLens(lens: LensFrame, ratio: number, area: LensArea, target: Target): void {
    const width = gl.drawingBufferWidth
    const height = gl.drawingBufferHeight
    const pass = lensProgram()
    const radius = lens.radius * ratio
    gl.useProgram(pass.program)
    gl.uniform4f(
      pass.box,
      lens.x * ratio,
      height - lens.y * ratio,
      radius,
      radius + lensShadow * ratio,
    )
    gl.uniform2f(pass.canvas, width, height)
    gl.uniform2i(pass.origin, area.x0, height - target.height - area.y0)
    gl.uniform2f(pass.ring, lensRing * ratio, 0.5 * ratio)
    gl.uniform4fv(pass.colors, lensColors)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, target.color)
    gl.bindVertexArray(pass.vao)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.bindVertexArray(null)
    gl.bindTexture(gl.TEXTURE_2D, palette)
  }

  return {
    sync(next) {
      originX = next.positions.originX
      originY = next.positions.originY
      input = next
      images.flush()
      syncNodes(next)
      refreshImages(next.scene.nodes)
      syncEdges(next)
      if (caps.software && next.scene.nodes.capacity + next.scene.edges.capacity > softwareCrowd) {
        warnLimit('software', 'WebGL runs in software here: frames slow down past 20,000 elements')
      }
      syncZoom(next)
      syncTime(next)
      syncEnds(next)
      syncStates(next)
      if (bundles.sync(next.bundles, next.scene.edges, next.positions)) {
        moveLabels()
        touch()
      }
      if (syncBridges(next.bridges)) touch()
      if (backdrop.sync(next)) touch()
      const hulls = next.hulls
      if (hulls && hulls.labelVersion !== hullLabelVersion) {
        hullLabelVersion = hulls.labelVersion
        invalidateLabels()
      }
      if (hulls && hulls.version !== hullAnchorVersion) {
        hullAnchorVersion = hulls.version
        for (const set of labelSets) writeHullAnchors(set)
      }
      const shapes = next.scene.shapes
      if (!shapeLayer && shapes.any && shapes.engine) {
        shapeLayer = shapes.engine.layer(gl, blocks)
      }
      if (shapeLayer?.sync({ store: shapes, states: next.states, originX, originY })) touch()
      if (shapeLayer && shapes.labels) {
        if (shapes.shiftVersion !== shapeShift) {
          shapeShift = shapes.shiftVersion
          moveLabels()
        }
        const key = `${shapes.version}:${shapes.styleVersion}:${shapes.labelVersion}:${next.states.shapeMaskVersion}`
        if (key !== shapeLabelKey) {
          shapeLabelKey = key
          invalidateLabels()
        }
      }
      const changed = next.dirty.nodes.size > 0 || next.dirty.edges.size > 0 || next.full
      if (changed) invalidateLabels()
      if (next.positionsChanged) moveLabels()
      if (changed || next.positionsChanged || next.dirty.layers) touch()
    },

    setPalette(colors, count) {
      touch()
      const rows = Math.min(caps.maxTextureSize, Math.max(1, Math.ceil(count / paletteWidth)))
      const data = new Uint8Array(rows * paletteWidth * 4)
      data.set(colors.subarray(0, Math.min(colors.length, data.length)))
      cover.setPalette(data, count)
      coverStale = capEdges
      gl.bindTexture(gl.TEXTURE_2D, palette)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      if (rows !== paletteRows) {
        paletteRows = rows
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA8,
          paletteWidth,
          rows,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          data,
        )
      } else {
        gl.texSubImage2D(
          gl.TEXTURE_2D,
          0,
          0,
          0,
          paletteWidth,
          rows,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          data,
        )
      }
    },

    setTheme(theme: ResolvedTheme) {
      touch()
      frameBlock.set(rgba(theme.halo), 8)
      frameBlock.set(rgba(theme.labelInk), 12)
      frameBlock.set(rgba(theme.labelMuted), 16)
      frameBlock.set(rgba(theme.labelHalo), 20)
      frameBlock.set(rgba(theme.labelPaper), 76)
      lensColors.set(rgba(theme.lensFill), 0)
      lensColors.set(rgba(theme.lensRing), 4)
      lensColors.set(rgba(theme.lensShadow), 8)
      if (atlas.setFont(theme.font)) invalidateLabels()
    },

    reloadFonts(families) {
      if (!atlas.reload(families)) return false
      touch()
      invalidateLabels()
      return true
    },

    render(given) {
      if (holding) return -1
      const width = gl.drawingBufferWidth
      const height = gl.drawingBufferHeight
      const ratio = fittedRatio(given, width, height)
      const frame = ratio === given.pixelRatio ? given : { ...given, pixelRatio: ratio }
      const lens = shared ? null : fittedLens(frame.lens ?? null, ratio)
      const window = frame.window ?? null
      if (window !== timeWindow) {
        timeWindow = window
        touch()
      }
      const layers = frame.layers ?? null
      if (layers !== layerFilter) {
        layerFilter = layers
        touch()
      }
      flowTime = frame.time ?? 0
      const badgeFlag = frame.badges !== false
      if (badgeFlag !== badgesOn) {
        badgesOn = badgeFlag
        touch()
      }
      const area: LabelArea = frame.labels
        ? { ...frame.labels, tilt: frame.tilt?.layout ?? null }
        : visibleArea(frame)
      const all = area.mode === 'all'
      gl.bindBufferBase(gl.UNIFORM_BUFFER, blocks.Frame, frameBuffer)
      gl.bindBufferBase(gl.UNIFORM_BUFFER, blocks.States, statesBuffer)
      if (badgesStale || badgeGeneration !== atlas.generation) rebuildBadges()
      const inLens = lens ? lensFrame(lens, ratio) : null
      if (inLens && !lensLabels) {
        lensLabels = createLabelSet()
        labelSets.push(lensLabels)
      }
      const generation = atlas.generation
      const now = performance.now()
      let wait = selectLabels(mainLabels, area, now)
      if (inLens && lensLabels) {
        wait = waitOf(
          wait,
          selectLabels(lensLabels, { ...inLens, mode: 'visible', tilt: null }, now),
        )
        if (mainLabels.stale) selectLabels(mainLabels, area, now)
      }
      if (atlas.generation !== generation) rebuildBadges()
      atlas.settle()
      syncAtlas()
      images.prepare()
      if (shared) {
        for (const capability of [gl.DEPTH_TEST, gl.STENCIL_TEST, gl.CULL_FACE, gl.SCISSOR_TEST])
          gl.disable(capability)
      }
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      bind()
      if (!warmed) {
        const started = curved.size > 0 ? startCurves() : null
        warm()
        if (started) curves(started)
      }
      if (!lens || !inLens) {
        if (cache || lensTarget) releaseLens()
        gl.viewport(0, 0, width, height)
        if (!shared) {
          gl.clearColor(0, 0, 0, 0)
          gl.clear(gl.COLOR_BUFFER_BIT)
        }
        drawScene(frame, mainLabels, all)
        fenceFrame()
        return wait
      }
      gl.clearColor(0, 0, 0, 0)
      cache = createTarget(cache, width, height)
      const key = `${frame.view.x},${frame.view.y},${frame.view.zoom},${frame.width},${frame.height},${ratio},${flowTime},${bundles.mix}`
      if (cachedVersion !== contentVersion || cachedKey !== key) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, cache.framebuffer)
        gl.viewport(0, 0, width, height)
        gl.clear(gl.COLOR_BUFFER_BIT)
        drawScene(frame, mainLabels, all)
        cachedVersion = contentVersion
        cachedKey = key
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, cache.framebuffer)
      gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST)
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
      lensTarget = createTarget(lensTarget, inLens.size, inLens.size)
      gl.bindFramebuffer(gl.FRAMEBUFFER, lensTarget.framebuffer)
      gl.viewport(0, 0, inLens.size, inLens.size)
      gl.clear(gl.COLOR_BUFFER_BIT)
      if (lensLabels) drawScene(inLens, lensLabels, false)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(0, 0, width, height)
      drawLens(lens, ratio, inLens, lensTarget)
      fenceFrame()
      return wait
    },

    busy() {
      if (!fence) return false
      if (gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.UNSIGNALED) return true
      gl.deleteSync(fence)
      fence = null
      return false
    },

    edgeDensityCap(zoom, filter) {
      if (!capEdges || !input) return 0
      const edges = input.scene.edges
      const count = Math.min(edges.capacity, dataLimit)
      for (let index = 0; index < count; index++) {
        if (edges.alive[index] === 1) return edgeLayerCap(zoom, filter)
      }
      return 0
    },

    limits() {
      return {
        drawingBuffer: caps.maxDrawingBuffer,
        pathPoints: dataLimit,
        software: caps.software,
      }
    },

    stats() {
      return {
        nodeLabels: mainLabels.layer.nodeLabels,
        edgeLabels: mainLabels.layer.edgeLabels,
        shapeLabels: mainLabels.layer.shapeLabels,
        labelTime: mainLabels.duration,
        textureBytes: textureBytes(),
      }
    },

    ready: () => Promise.all([images.settled(), flatLoad]).then(() => {}),

    holding: () => holding,

    destroy(lose = true) {
      if (fence) gl.deleteSync(fence)
      fence = null
      for (const texture of [...nodeTextures, ...edgeTextures, ...rangeTextures]) texture.destroy()
      gl.deleteTexture(palette)
      gl.deleteTexture(atlasTexture)
      images.destroy()
      backdrop.destroy()
      shapeLayer?.destroy()
      tiltLayer?.destroy()
      bundles.destroy()
      if (bridgeTexture) gl.deleteTexture(bridgeTexture)
      releaseLens()
      for (const set of labelSets) destroyLabelSet(set)
      destroyed = true
      flat?.destroy()
      for (const buffer of [...buffers, frameBuffer, statesBuffer]) gl.deleteBuffer(buffer)
      for (const vao of Object.values(vertexArrays)) gl.deleteVertexArray(vao)
      for (const pass of [curvePass, bridgePass]) {
        if (!pass) continue
        gl.deleteVertexArray(pass.main)
        gl.deleteVertexArray(pass.overlay)
        gl.deleteVertexArray(pass.halves)
      }
      if (arcPass) {
        gl.deleteVertexArray(arcPass.geodesic)
        gl.deleteVertexArray(arcPass.spans)
        gl.deleteVertexArray(arcPass.overlay)
        gl.deleteVertexArray(arcPass.halves)
      }
      if (lensPass) {
        gl.deleteVertexArray(lensPass.vao)
        gl.deleteProgram(lensPass.program)
      }
      for (const program of programs) gl.deleteProgram(program)
      if (lose && !shared && !gl.isContextLost())
        gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }

  function fenceFrame(): void {
    if (shared) return
    if (fence) gl.deleteSync(fence)
    fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
  }

  function visibleArea(frame: RenderFrame): LabelArea {
    screenArea.view = frame.view
    screenArea.width = frame.width
    screenArea.height = frame.height
    screenArea.globe = frame.globe ?? null
    screenArea.tilt = frame.tilt?.layout ?? null
    return screenArea
  }

  function bind(): void {
    for (let at = 0; at < boundUnits.length; at++) {
      gl.activeTexture(gl.TEXTURE0 + (boundUnits[at] ?? 0))
      gl.bindTexture(gl.TEXTURE_2D, boundTextures[at] ?? null)
    }
    bundles.bind()
    if (bridgeTexture) {
      gl.activeTexture(gl.TEXTURE0 + units.bridgeData)
      gl.bindTexture(gl.TEXTURE_2D, bridgeTexture)
    }
    gl.activeTexture(gl.TEXTURE0 + units.images)
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, images.texture)
  }
}
