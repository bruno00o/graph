import { describe, expect, it } from 'vitest'
import { triangleShape } from '../core/columns'
import { triangleDistance } from '../core/node-shape'
import type { Outline } from '../core/route-shape'
import { FollowChain } from './follow-chain'

function triangle(x: number, y: number, radius: number): Outline {
  return {
    x,
    y,
    shape: triangleShape,
    radius,
    halfWidth: radius * 1.299,
    halfHeight: radius * 1.5,
    corner: 0,
    trim: radius,
  }
}

function lane(offset: number, toX: number, toY: number) {
  const chain = new FollowChain()
  const start = triangle(0, 0, 20)
  const end = triangle(toX, toY, 30)
  chain.push(0, 0, 0)
  chain.push(toX, toY, 0)
  chain.shape(12, start, end)
  chain.offset(new Float64Array([offset]))
  chain.land(start, end)
  const last = chain.laneCount - 1
  return {
    first: triangleDistance(chain.lane[0] ?? 0, chain.lane[1] ?? 0, 20),
    last: triangleDistance(
      (chain.lane[last * 2] ?? 0) - toX,
      (chain.lane[last * 2 + 1] ?? 0) - toY,
      30,
    ),
  }
}

describe('FollowChain', () => {
  it('starts and ends the lanes of a line on the sides of triangles', () => {
    for (const offset of [-6, 6]) {
      for (const [x, y] of [
        [300, 0],
        [0, 300],
        [0, -300],
        [-200, 180],
      ] as const) {
        const { first, last } = lane(offset, x, y)
        expect(Math.abs(first)).toBeLessThan(1e-3)
        expect(Math.abs(last)).toBeLessThan(1e-3)
      }
    }
  })
})
