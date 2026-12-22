import type { EdgeColumns, NodeColumns } from '../core/columns'
import type { EdgePaths } from '../core/edge-paths'
import type { HullShape } from '../core/hull-layer'
import { atlasFontSize, labelGap } from '../core/label-metrics'
import { placedShare } from '../core/node-shape'
import type { Positions } from '../core/positions'
import type { ShapeStore } from '../core/shape-store'
import type { StateBuffers } from '../core/state-buffers'
import type { TiltLayout } from '../core/tilt-engine'
import { viewProjection } from '../core/view'
import type { LabelMode } from '../host/renderer'
import {
  type EdgeAnchor,
  LabelLayer,
  type LabelSink,
  type PlacedLabel,
  sortBySize,
  sortEdgesByWidth,
  stateOutline,
  stateStroke,
  type TextMeasure,
} from '../webgl/label-layer'
import { edgeLabelGap } from '../webgl/shaders'
import { type ExportFrame, frameSight, screenExtent } from './frame'

export interface LabelSource {
  readonly nodes: NodeColumns
  readonly edges: EdgeColumns
  readonly positions: Positions
  readonly states: StateBuffers
  readonly boxes?: Float32Array | null
  readonly bundles?: EdgePaths | null
  readonly shapes?: ShapeStore | null
  readonly hulls?: readonly HullShape[] | null
}

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

const haloUnits = 1.6

export const placementDirections: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [0, -1],
  [1, 0],
  [-1, 0],
  [0, 0],
]

export function selectLabels(
  source: LabelSource,
  frame: ExportFrame,
  mode: LabelMode,
  measure: TextMeasure,
  sink: LabelSink,
  tilt: TiltLayout | null = null,
): void {
  if (mode === 'none') return
  const { nodes, edges, positions, states } = source
  const order = new Uint32Array(nodes.capacity)
  const sorted = sortBySize(nodes, order)
  const edgeOrder = new Uint32Array(edges.capacity)
  const sortedEdges = sortEdgesByWidth(edges, edgeOrder)
  new LabelLayer().select(
    {
      nodes,
      positions,
      boxes: source.boxes ?? null,
      view: frame.view,
      tilt,
      sight: frameSight(frame),
      width: frame.width,
      height: frame.height,
      nodeMask: states.nodeMask,
      labelFlags: states.labelFlags,
      highlighted: states.highlightedNodes,
      raise: states.nodeRaise,
      others: states.others('nodes'),
      always: states.alwaysNodes,
      order,
      orderLength: sorted.length,
      screenLabels: sorted.screenLabels,
      largestLabel: sorted.largest,
      edges,
      edgeMask: states.edgeMask,
      edgeLabelFlags: states.edgeLabelFlags,
      highlightedEdges: states.highlightedEdges,
      edgeRaise: states.edgeRaise,
      edgeOthers: states.others('edges'),
      alwaysEdges: states.alwaysEdges,
      edgeOrder,
      edgeOrderLength: sortedEdges.length,
      largestEdgeLabel: sortedEdges.largest,
      stateNumbers: states.numbers,
      statePaint: states.paint,
      mode,
      sink,
      hulls: source.hulls ?? null,
      paths: source.bundles ?? null,
      shapes:
        source.shapes?.labels && source.shapes.engine
          ? {
              store: source.shapes,
              mask: states.shapeMask,
              flags: states.shapeLabelFlags,
              highlighted: states.highlightedShapes,
              raise: states.shapeRaise,
              others: states.others('shapes'),
              always: states.alwaysShapes,
            }
          : null,
    },
    measure,
  )
}

export function labelBox(label: PlacedLabel, out: Box): Box {
  const plate = label.plate
  if (plate) {
    out.left = plate.cx - plate.hx
    out.right = plate.cx + plate.hx
    out.top = plate.cy - plate.hy
    out.bottom = plate.cy + plate.hy
    return out
  }
  const half = label.block.width / 2
  out.left = label.shift + (label.align - 1) * half - haloUnits
  out.right = label.shift + (label.align + 1) * half + haloUnits
  out.top = label.top - haloUnits
  out.bottom = label.top + label.block.height + haloUnits
  return out
}

function grow(box: Box, x: number, y: number): void {
  box.left = Math.min(box.left, x)
  box.right = Math.max(box.right, x)
  box.top = Math.min(box.top, y)
  box.bottom = Math.max(box.bottom, y)
}

export function fitLabels(
  source: LabelSource,
  frame: ExportFrame,
  mode: LabelMode,
  measure: TextMeasure,
  padding: number,
): ExportFrame {
  const { nodes, edges, states } = source
  const { view, width, height } = frame
  const others = states.others('nodes')
  const edgeOthers = states.others('edges')
  const zoom = view.zoom
  const bounds: Box = {
    left: padding,
    top: padding,
    right: width - padding,
    bottom: height - padding,
  }
  const local: Box = { left: 0, top: 0, right: 0, bottom: 0 }
  const around = (label: PlacedLabel, ox: number, oy: number) => {
    const scale = label.pixels / atlasFontSize
    labelBox(label, local)
    grow(bounds, ox + local.left * scale, oy + local.top * scale)
    grow(bounds, ox + local.right * scale, oy + local.bottom * scale)
  }
  const projection = viewProjection(view, frame)
  const input = { x: 0, y: 0 }
  const projected = { x: 0, y: 0 }
  const at = (index: number) => {
    input.x = source.positions.x(index)
    input.y = source.positions.y(index)
    return projection.screen(input, projected)
  }
  selectLabels(source, frame, mode, measure, {
    node: (index, label) => {
      const scale = label.pixels / atlasFontSize
      const [dx, dy] = placementDirections[label.placement] ?? [0, 1]
      const reach =
        label.placement === 4
          ? 0
          : screenExtent(nodes, source.boxes, index, zoom, dx !== 0 ? 0 : 1) *
              placedShare(nodes.shape[index], label.placement) +
            stateOutline(
              states.paint,
              states.nodeMask[index] ?? 0,
              others,
              nodes.outlineWidth[index] ?? 0,
            ) +
            labelGap
      const point = at(index)
      const ox = point.x + dx * reach
      const oy = point.y + dy * reach
      labelBox(label, local)
      grow(bounds, ox + local.left * scale, oy + local.top * scale)
      grow(bounds, ox + local.right * scale, oy + local.bottom * scale)
    },
    edge: (index, label, anchor: Readonly<EdgeAnchor>) => {
      const scale = label.pixels / atlasFontSize
      const base =
        label.end === 0 ? edges.width[index] : edges.ends?.width[index * 2 + label.end - 1]
      const width = edges.floors.drawn(
        stateStroke(states.numbers, states.edgeMask[index] ?? 0, edgeOthers, base ?? 0),
        edges.slot[index] ?? 0,
        zoom,
      )
      const lift = label.plate ? 0 : Math.max(width, 0.5) / 2 + edgeLabelGap
      labelBox(label, local)
      for (const along of [local.left, local.right]) {
        for (const across of [local.top, local.bottom]) {
          const u = along * scale
          const v = across * scale - lift
          grow(
            bounds,
            anchor.x + anchor.ax * u - anchor.ay * v,
            anchor.y + anchor.ay * u + anchor.ax * v,
          )
        }
      }
    },
    shape: (_index, label, ox, oy) => around(label, ox, oy),
    hull: (_shape, label, ox, oy) => around(label, ox, oy),
  })
  const left = bounds.left - padding
  const top = bounds.top - padding
  const right = bounds.right + padding
  const bottom = bounds.bottom + padding
  const center = projection.world({ x: (left + right) / 2, y: (top + bottom) / 2 }, { x: 0, y: 0 })
  return {
    ...frame,
    view: {
      x: center.x,
      y: center.y,
      zoom,
    },
    width: right - left,
    height: bottom - top,
  }
}
