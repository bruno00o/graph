import { containerShape } from '../core/columns'
import { boundingRadius, nodeUnit } from '../core/node-shape'
import type { TiltLabelMask, TiltLabelMaskFrame } from '../core/tilt-engine'
import { nodeShown } from '../core/visibility'
import { tiltNodeHeight } from './layout'

export function createTiltLabelMask(): TiltLabelMask {
  let cells: Array<number[] | null> = []
  let cols = 0
  let rows = 0
  let size = 8

  function prepare(frame: TiltLabelMaskFrame): void {
    const { layout, projection, nodes, positions, sight } = frame
    cols = frame.cols
    rows = frame.rows
    size = frame.cell
    cells.length = cols * rows
    cells.fill(null)
    const point = { x: 0, y: 0 }
    const projected = { x: 0, y: 0 }
    for (let index = 0; index < nodes.capacity; index++) {
      if (nodes.alive[index] !== 1 || nodes.shape[index] === containerShape) continue
      if (!nodeShown(nodes, index, sight)) continue
      const nodeHeight = tiltNodeHeight(layout, nodes.slot[index] ?? -1)
      point.x = positions.x(index)
      point.y = positions.y(index)
      projection.screen(point, projected, nodeHeight)
      const radius =
        boundingRadius(nodes, index) * nodeUnit(nodes, index, projection.view.zoom) +
        frame.outline(index)
      const c0 = Math.max(0, Math.floor((projected.x - radius) / size))
      const c1 = Math.min(cols - 1, Math.floor((projected.x + radius) / size))
      const r0 = Math.max(0, Math.floor((projected.y - radius) / size))
      const r1 = Math.min(rows - 1, Math.floor((projected.y + radius) / size))
      for (let row = r0; row <= r1; row++) {
        for (let col = c0; col <= c1; col++) {
          const at = row * cols + col
          let heights = cells[at]
          if (!heights) {
            heights = []
            cells[at] = heights
          }
          heights.push(nodeHeight)
        }
      }
    }
  }

  return {
    begin(frame) {
      cells = []
      cols = 0
      rows = 0
      if (frame) prepare(frame)
    },

    crossed(anchor, half, low, high, sourceHeight, targetHeight) {
      if (cells.length === 0 || sourceHeight === targetHeight) return false
      const minimum = Math.min(sourceHeight, targetHeight)
      const maximum = Math.max(sourceHeight, targetHeight)
      const { x, y, ax, ay } = anchor
      const reachX = Math.abs(ax) * half + Math.abs(ay) * Math.max(-low, high)
      const reachY = Math.abs(ay) * half + Math.abs(ax) * Math.max(-low, high)
      const c0 = Math.max(0, Math.floor((x - reachX) / size))
      const c1 = Math.min(cols - 1, Math.floor((x + reachX) / size))
      const r0 = Math.max(0, Math.floor((y - reachY) / size))
      const r1 = Math.min(rows - 1, Math.floor((y + reachY) / size))
      const margin = size / 2
      for (let row = r0; row <= r1; row++) {
        const dy = (row + 0.5) * size - y
        for (let col = c0; col <= c1; col++) {
          const heights = cells[row * cols + col]
          if (!heights) continue
          const dx = (col + 0.5) * size - x
          const along = dx * ax + dy * ay
          const across = dy * ax - dx * ay
          if (Math.abs(along) > half + margin) continue
          if (across < low - margin || across > high + margin) continue
          for (const height of heights) if (height > minimum && height < maximum) return true
        }
      }
      return false
    },
  }
}
