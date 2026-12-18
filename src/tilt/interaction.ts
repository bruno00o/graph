import type { NodeColumns } from '../core/columns'
import type { GraphModel } from '../core/graph-model'
import type { Positions } from '../core/positions'
import type { TiltFocusPolicy, TiltLayout, TiltPointerPolicy } from '../core/tilt-engine'
import { toScreen, type Viewport, viewProjection } from '../core/view'
import type { Key, Point, View } from '../types'
import { tiltHeight } from './frame'

const lassoScreenPolicy: TiltPointerPolicy = Object.freeze({ lassoScreen: true })

export function tiltPointerPolicy(layout: TiltLayout | null): TiltPointerPolicy | null {
  return layout === null ? null : lassoScreenPolicy
}

export function tiltFocusHeight(
  layout: TiltLayout,
  kind: 'node' | 'edge' | 'shape',
  key: Key,
  model: GraphModel,
  nodes: NodeColumns,
): number {
  const height = (index: number): number => tiltHeight(layout, nodes, index)
  if (kind === 'node') {
    const record = model.node(key)
    return record ? height(record.index) : 0
  }
  if (kind === 'edge') {
    const ends = model.endpoints(key)
    const a = ends ? model.node(ends.source) : null
    const b = ends ? model.node(ends.target) : null
    return a && b ? (height(a.index) + height(b.index)) / 2 : 0
  }
  return 0
}

export function tiltFocusPolicy(
  layout: TiltLayout | null,
  view: View,
  viewport: Viewport,
  positions: Positions,
  height: (index: number) => number,
): TiltFocusPolicy | null {
  if (layout === null) return null
  const projection = viewProjection(view, viewport)
  return {
    center: { x: viewport.width / 2, y: viewport.height / 2 },
    project: (index: number): Point =>
      toScreen(
        projection,
        { x: positions.x(index), y: positions.y(index) },
        { x: 0, y: 0 },
        height(index),
      ),
    origin: (point: Point, nodeHeight: number): Point =>
      toScreen(projection, point, { x: 0, y: 0 }, nodeHeight),
  }
}
