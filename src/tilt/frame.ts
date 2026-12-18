import type { NodeColumns } from '../core/columns'
import type { TiltExportSnapshot, TiltFrame, TiltLayout } from '../core/tilt-engine'
import { tiltActive, type ViewProjection } from '../core/view'
import { dev } from '../dev'
import type { Point, View } from '../types'

const tiltedExports = new WeakSet<object>()

export function tiltHeight(layout: TiltLayout, nodes: NodeColumns, index: number): number {
  return layout.nodeHeights[nodes.slot[index] ?? -1] ?? 0
}

export function tiltScreen(
  layout: TiltLayout,
  projection: ViewProjection,
  nodes: NodeColumns,
  index: number,
  point: Point,
  out: { x: number; y: number },
): void {
  projection.screen(point, out, tiltHeight(layout, nodes, index))
}

export function writeTiltFrame(
  block: Float32Array,
  offset: number,
  heights: number,
  end: number,
  frame: TiltFrame | null,
  view: View,
  sent: boolean,
  send: number,
): number {
  if (frame) {
    const yaw = view.yaw ?? 0
    const pitch = view.pitch ?? 0
    block.set([Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)], offset)
    block.set(frame.layout.nodeHeights, heights)
    return end
  }
  if (sent) {
    block.set([1, 0, 1, 0], offset)
    block.fill(0, heights, end)
    return end
  }
  return send
}

export function flattenTilt<S extends TiltExportSnapshot>(snapshot: S, owner: object): S {
  if (!tiltActive(snapshot.view)) return snapshot
  if (dev && !tiltedExports.has(owner)) {
    tiltedExports.add(owner)
    console.warn('graph: exports stay flat while the view is tilted')
  }
  return { ...snapshot, view: { ...snapshot.view, yaw: 0, pitch: 0 }, tilt: null } as S
}
