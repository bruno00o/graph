import { describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { groups, nodes } from '../marks'
import type { SizeScale } from '../types'
import { NodeColumns } from './columns'
import { drawnDiameter, nodeUnit, worldLength, worldUnit } from './node-shape'
import { SizeScales, sizeFactor, sizeRuleOf, sizeSlots } from './size-scale'

function factorOf(zoom: number, scale: SizeScale): number {
  const scales = new SizeScales()
  scales.set([scale])
  return scales.factor(1, zoom)
}

describe('sizeFactor', () => {
  it('multiplies the size by the growth per doubling of the zoom, between the bounds', () => {
    const scale = { zoom: 4, growth: 1.5, min: 0.25, max: 3 }
    expect(factorOf(4, scale)).toBe(1)
    expect(factorOf(8, scale)).toBeCloseTo(1.5, 6)
    expect(factorOf(16, scale)).toBeCloseTo(2.25, 6)
    expect(factorOf(2, scale)).toBeCloseTo(1 / 1.5, 6)
    expect(factorOf(1024, scale)).toBe(3)
    expect(factorOf(1 / 1024, scale)).toBe(0.25)
  })

  it('reads a map zoom as one doubling per level', () => {
    const scale = { zoom: 2 ** 10, growth: 1.2 }
    expect(factorOf(2 ** 12, scale)).toBeCloseTo(1.2 ** 2, 6)
    expect(factorOf(2 ** 7, scale)).toBeCloseTo(1.2 ** -3, 6)
  })

  it('defaults to a growth of 1.25 around zoom 1, between half and twice the size', () => {
    expect(factorOf(2, {})).toBeCloseTo(1.25, 6)
    expect(factorOf(0.5, {})).toBeCloseTo(0.8, 6)
    expect(factorOf(1e6, {})).toBe(2)
    expect(factorOf(1e-6, {})).toBe(0.5)
  })

  it('keeps the size with a growth of 1', () => {
    expect(factorOf(1e6, { growth: 1 })).toBe(1)
    expect(sizeFactor(0, 0, 0, 1, 1)).toBe(1)
  })
})

describe('SizeScales', () => {
  it('counts a version only when a rule changes', () => {
    const scales = new SizeScales()
    expect([scales.any, scales.factor(0, 8)]).toEqual([false, 1])
    expect(scales.set([undefined, undefined])).toBe(false)
    expect(scales.version).toBe(0)
    expect(scales.set([undefined, { growth: 2, max: 4 }])).toBe(true)
    expect([scales.version, scales.any]).toEqual([1, true])
    expect(scales.set([undefined, { growth: 2, max: 4 }])).toBe(false)
    expect(scales.factor(2, 2)).toBe(2)
    expect(scales.factor(1, 2)).toBe(1)
    expect(scales.factor(0, 2)).toBe(1)
    expect(scales.most(2)).toBe(2)
    expect(scales.most(64)).toBe(4)
    expect(scales.set([])).toBe(true)
    expect([scales.version, scales.any, scales.factor(2, 2), scales.most(64)]).toEqual([
      2,
      false,
      1,
      1,
    ])
  })

  it('gives a rule only to the first marks', () => {
    expect(sizeRuleOf(0, {})).toBe(1)
    expect(sizeRuleOf(sizeSlots - 1, {})).toBe(sizeSlots)
    expect(sizeRuleOf(sizeSlots, {})).toBe(0)
    expect(sizeRuleOf(0, undefined)).toBe(0)
  })
})

describe('node sizes', () => {
  const columns = (): NodeColumns => {
    const nodes = new NodeColumns()
    nodes.reserve(3)
    nodes.size.set([10, 10, 10])
    nodes.screenUnits.set([0, 1, 1])
    nodes.sizeRule.set([1, 0, 1])
    nodes.sizeScales.set([{ growth: 2, min: 0.25, max: 4 }])
    return nodes
  }

  it('scales nodes in screen units with a rule, and leaves the others alone', () => {
    const nodes = columns()
    expect([0, 1, 2].map((index) => drawnDiameter(nodes, index, 2))).toEqual([20, 10, 20])
    expect([0, 1, 2].map((index) => drawnDiameter(nodes, index, 0.5))).toEqual([5, 10, 5])
    expect([0, 1, 2].map((index) => nodeUnit(nodes, index, 4))).toEqual([4, 1, 4])
  })

  it('converts the drawn size to world units', () => {
    const nodes = columns()
    expect([0, 1, 2].map((index) => worldLength(nodes, index, 10, 2))).toEqual([10, 5, 10])
    expect([0, 1, 2].map((index) => worldUnit(nodes, index, 4))).toEqual([1, 0.25, 1])
    expect(worldLength(nodes, 2, 10, 1024)).toBe(10 * (4 / 1024))
  })
})

describe('sizeScale options', () => {
  const items = [{ id: 'a', group: 'g' }]

  it('refuses a scale that is not an object, and numbers out of range', () => {
    const bad = (scale: unknown) => () =>
      nodes(items, { units: 'screen', sizeScale: scale as SizeScale })
    expect(bad(2)).toThrow(TypeError)
    expect(bad(null)).toThrow(TypeError)
    expect(bad({ zoom: 0 })).toThrow(RangeError)
    expect(bad({ zoom: Number.POSITIVE_INFINITY })).toThrow(RangeError)
    expect(bad({ growth: -1 })).toThrow(RangeError)
    expect(bad({ growth: Number.NaN })).toThrow(RangeError)
    expect(bad({ min: 0 })).toThrow(RangeError)
    expect(bad({ min: 1.5 })).toThrow(RangeError)
    expect(bad({ max: 0.5 })).toThrow(RangeError)
    expect(bad({ max: Number.POSITIVE_INFINITY })).toThrow(RangeError)
    expect(bad({ zoom: 2 ** 10, growth: 1.2, min: 1, max: 1 })).not.toThrow()
    expect(() => groups(items, { by: 'group', sizeScale: { min: 2 } })).toThrow(
      'groups: sizeScale.min',
    )
  })

  it('scales the size of the first node marks only', () => {
    const many = Array.from({ length: sizeSlots }, () => nodes(items, { units: 'screen' }))
    expect(() =>
      defineGraph({ marks: [...many, nodes(items, { units: 'screen', sizeScale: {} })] }),
    ).toThrow(RangeError)
    expect(() => defineGraph({ marks: [...many, nodes(items, { units: 'screen' })] })).not.toThrow()
  })
})
