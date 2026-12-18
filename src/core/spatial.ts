import type { Point } from '../types'
import type { NodeColumns } from './columns'
import type { Positions } from './positions'
import { nodeShown, type Sight } from './visibility'

const sideWeight = 2
const cone = 2

export type NodeProjection = (index: number) => Point

export function nearestNode(
  point: Point,
  nodes: NodeColumns,
  positions: Positions,
  sight?: Sight,
  project?: NodeProjection,
): number {
  let best = -1
  let bestDistance = Number.POSITIVE_INFINITY
  for (let index = 0; index < nodes.capacity; index++) {
    if (nodes.alive[index] !== 1) continue
    if (sight !== undefined && !nodeShown(nodes, index, sight)) continue
    const projected = project?.(index)
    const x = projected?.x ?? positions.x(index)
    const y = projected?.y ?? positions.y(index)
    const distance = Math.hypot(x - point.x, y - point.y)
    if (distance < bestDistance) {
      best = index
      bestDistance = distance
    }
  }
  return best
}

export function nodeToward(
  from: number,
  direction: Point,
  nodes: NodeColumns,
  positions: Positions,
  sight?: Sight,
  project?: NodeProjection,
): number {
  const origin = project?.(from)
  const x = origin?.x ?? positions.x(from)
  const y = origin?.y ?? positions.y(from)
  const length = Math.hypot(direction.x, direction.y)
  if (length === 0) return -1
  const dx = direction.x / length
  const dy = direction.y / length
  let best = -1
  let bestScore = Number.POSITIVE_INFINITY
  for (let index = 0; index < nodes.capacity; index++) {
    if (index === from || nodes.alive[index] !== 1) continue
    if (sight !== undefined && !nodeShown(nodes, index, sight)) continue
    const projected = project?.(index)
    const vx = (projected?.x ?? positions.x(index)) - x
    const vy = (projected?.y ?? positions.y(index)) - y
    const along = vx * dx + vy * dy
    if (along <= 0) continue
    const side = Math.abs(vx * dy - vy * dx)
    if (side > along * cone) continue
    const score = along + side * sideWeight
    if (score < bestScore) {
      best = index
      bestScore = score
    }
  }
  return best
}
