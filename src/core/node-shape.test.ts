import { describe, expect, it } from 'vitest'
import { boxShape, containerShape, NodeColumns, shapeCodes, triangleShape } from './columns'
import {
  boundingRadius,
  boxDistance,
  boxReach,
  endBox,
  halfWidthOf,
  insideEndBox,
  loopShift,
  nodeDistance,
  nodeTrim,
  placedShare,
  shapeExtent,
  textInside,
  triangleDistance,
  trimsAsBox,
  trimsByAngle,
} from './node-shape'

function columns(): NodeColumns {
  const nodes = new NodeColumns()
  nodes.reserve(4)
  nodes.alive.fill(1)
  nodes.size.set([20, 20, 20, 20])
  nodes.shape.set([boxShape, shapeCodes.circle, boxShape, shapeCodes.square])
  nodes.width.set([100, 0, 10, 0])
  nodes.corner.set([5, 0, 50, 0])
  nodes.screenUnits.set([0, 0, 1, 0])
  return nodes
}

describe('box geometry', () => {
  it('measures the signed distance to a rounded rectangle', () => {
    expect(boxDistance(0, 0, 50, 10, 5)).toBe(-10)
    expect(boxDistance(60, 0, 50, 10, 5)).toBe(10)
    expect(boxDistance(0, 15, 50, 10, 5)).toBe(5)
    expect(boxDistance(50, 10, 50, 10, 5)).toBeCloseTo(5 * Math.SQRT2 - 5, 9)
    expect(boxDistance(50, 10, 50, 10, 0)).toBe(0)
  })

  it('finds where a ray from the center leaves the box, corners included', () => {
    const box = { halfWidth: 50, halfHeight: 10, corner: 5 }
    expect(boxReach(box, 1, 0)).toBeCloseTo(50, 9)
    expect(boxReach(box, 0, -1)).toBeCloseTo(10, 9)
    for (let step = 0; step < 64; step++) {
      const angle = (step / 64) * Math.PI * 2
      const ux = Math.cos(angle)
      const uy = Math.sin(angle)
      const t = boxReach(box, ux, uy)
      expect(Math.abs(boxDistance(ux * t, uy * t, 50, 10, 5))).toBeLessThan(1e-9)
    }
    const square = { halfWidth: 10, halfHeight: 10, corner: 10 }
    expect(boxReach(square, Math.SQRT1_2, Math.SQRT1_2)).toBeCloseTo(10, 9)
  })

  it('reads the columns of a box at a zoom, and the radius of other shapes', () => {
    const nodes = columns()
    expect(halfWidthOf(nodes, 0)).toBe(50)
    expect(halfWidthOf(nodes, 1)).toBe(10)
    expect(boundingRadius(nodes, 0)).toBeCloseTo(Math.hypot(50, 10), 9)
    expect(boundingRadius(nodes, 1)).toBe(10)
    expect(nodeTrim(nodes, 0, 2, 1, 0)).toBeCloseTo(100, 9)
    expect(nodeTrim(nodes, 0, 2, 0, 1)).toBeCloseTo(20, 9)
    expect(nodeTrim(nodes, 1, 2, 1, 0)).toBe(20)
    expect(nodeTrim(nodes, 2, 2, 0, 1)).toBe(10)
    expect(nodeDistance(nodes, 0, 90, 0, 2)).toBeCloseTo(-10, 9)
    expect(nodeDistance(nodes, 1, 90, 0, 2)).toBeCloseTo(70, 9)
    expect(loopShift(nodes, 0, 1)).toBe(40)
    expect(loopShift(nodes, 1, 1)).toBe(0)
    expect(loopShift(nodes, 2, 1)).toBe(0)
  })

  it('caps the corner at half the smaller side', () => {
    const nodes = columns()
    expect(nodeDistance(nodes, 2, 0, 10, 1)).toBeCloseTo(0, 9)
    expect(nodeDistance(nodes, 2, 5, 0, 1)).toBeCloseTo(0, 9)
  })

  it('keeps text inside a box, and inside other shapes only when it fits', () => {
    const nodes = columns()
    expect(textInside(nodes, 0, 1, 500, 40)).toBe(true)
    expect(textInside(nodes, 1, 1, 12, 12)).toBe(true)
    expect(textInside(nodes, 1, 1, 30, 12)).toBe(false)
    expect(textInside(nodes, 1, 4, 30, 12)).toBe(true)
    expect(textInside(nodes, 3, 1, 17, 17)).toBe(true)
  })
})

describe('container ends', () => {
  function containers(): NodeColumns {
    const nodes = new NodeColumns()
    nodes.reserve(2)
    nodes.alive.fill(1)
    nodes.size.set([12, 12])
    nodes.shape.set([containerShape, containerShape])
    nodes.screenUnits.set([1, 0])
    return nodes
  }

  it('trims at the node size until the container boxes are known', () => {
    const nodes = containers()
    expect(trimsAsBox(nodes, 0)).toBe(false)
    expect(nodeTrim(nodes, 1, 2, 1, 0)).toBe(12)
    expect(insideEndBox(nodes, 0, 0, 0, 1)).toBe(false)
  })

  it('trims at the border of the box in world units, rectangle or circle', () => {
    const nodes = containers()
    nodes.containerBoxes = new Float32Array([40, 10, 4, 0, 25, 25, 25, 0])
    expect(trimsAsBox(nodes, 0)).toBe(true)
    expect(nodeTrim(nodes, 0, 2, 1, 0)).toBeCloseTo(80, 6)
    expect(nodeTrim(nodes, 0, 2, 0, -1)).toBeCloseTo(20, 6)
    expect(nodeTrim(nodes, 1, 1, Math.SQRT1_2, Math.SQRT1_2)).toBeCloseTo(25, 6)
    expect(endBox(nodes, 0, 0.5, { halfWidth: 0, halfHeight: 0, corner: 0 })).toEqual({
      halfWidth: 20,
      halfHeight: 5,
      corner: 2,
    })
  })

  it('tells a point inside the box of a container from one outside', () => {
    const nodes = containers()
    nodes.containerBoxes = new Float32Array([40, 10, 4, 0, 25, 25, 25, 0])
    expect(insideEndBox(nodes, 0, 39, 0, 1)).toBe(true)
    expect(insideEndBox(nodes, 0, 41, 0, 1)).toBe(false)
    expect(insideEndBox(nodes, 1, 18, 18, 1)).toBe(false)
    expect(insideEndBox(nodes, 1, 17, 17, 1)).toBe(true)
  })
})

describe('triangle geometry', () => {
  const corners = [
    [0, -15],
    [15 * (Math.sqrt(3) / 2), 7.5],
    [-15 * (Math.sqrt(3) / 2), 7.5],
  ] as const

  function measured(x: number, y: number): number {
    let nearest = Number.POSITIVE_INFINITY
    let inside = true
    corners.forEach(([ax, ay], k) => {
      const [bx, by] = corners[(k + 1) % 3] ?? [0, 0]
      const dx = bx - ax
      const dy = by - ay
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
      nearest = Math.min(nearest, Math.hypot(x - ax - dx * t, y - ay - dy * t))
      if (dx * (y - ay) - dy * (x - ax) < 0) inside = false
    })
    return inside ? -nearest : nearest
  }

  function triangle(): NodeColumns {
    const nodes = new NodeColumns()
    nodes.reserve(1)
    nodes.alive.fill(1)
    nodes.size.set([20])
    nodes.shape.set([triangleShape])
    return nodes
  }

  it('measures the signed distance to an equilateral triangle pointing up', () => {
    let worst = 0
    for (let x = -30; x <= 30; x += 1.5) {
      for (let y = -30; y <= 30; y += 1.5) {
        worst = Math.max(worst, Math.abs(triangleDistance(x, y, 10) - measured(x, y)))
      }
    }
    expect(worst).toBeLessThan(1e-9)
    expect(triangleDistance(0, 0, 10)).toBeCloseTo(-7.5, 9)
  })

  it('weighs about as much as the other shapes of the same size', () => {
    const [top, right, left] = corners
    const area = ((right[0] - left[0]) * (right[1] - top[1])) / 2
    expect(area / 100).toBeGreaterThan(2.88)
    expect(area / 100).toBeLessThan(2.96)
  })

  it('trims an edge at the side it leaves through, in every direction', () => {
    const nodes = triangle()
    expect(trimsByAngle(nodes, 0)).toBe(true)
    expect(trimsAsBox(nodes, 0)).toBe(false)
    let worst = 0
    for (let step = 0; step < 360; step++) {
      const ux = Math.cos((step / 180) * Math.PI)
      const uy = Math.sin((step / 180) * Math.PI)
      const trim = nodeTrim(nodes, 0, 1, ux, uy)
      worst = Math.max(worst, Math.abs(measured(ux * trim, uy * trim)))
    }
    expect(worst).toBeLessThan(1e-9)
    expect(nodeTrim(nodes, 0, 2, 0, -1)).toBeCloseTo(30, 9)
    expect(nodeTrim(nodes, 0, 2, 0, 1)).toBeCloseTo(15, 9)
  })

  it('reaches further up than down, and puts labels past its own sides', () => {
    expect(shapeExtent(triangleShape)).toEqual({
      side: 1.5 * (Math.sqrt(3) / 2),
      top: 1.5,
      bottom: 0.75,
    })
    expect(shapeExtent(shapeCodes.diamond)).toEqual({ side: 1, top: 1, bottom: 1 })
    expect(boundingRadius(triangle(), 0)).toBe(15)
    expect(placedShare(triangleShape, 0)).toBe(0.75)
    expect(placedShare(triangleShape, 1)).toBe(1.5)
  })

  it('keeps text inside only when all its corners fit', () => {
    const nodes = triangle()
    expect(textInside(nodes, 0, 1, 10, 10)).toBe(true)
    expect(textInside(nodes, 0, 1, 14, 10)).toBe(false)
    let wrong = 0
    for (let w = 1; w < 30; w++) {
      for (let h = 1; h < 30; h++) {
        const fits = measured(w / 2, -h / 2) <= 1e-9 && measured(w / 2, h / 2) <= 1e-9
        if (textInside(nodes, 0, 1, w, h) !== fits) wrong++
      }
    }
    expect(wrong).toBe(0)
  })
})
