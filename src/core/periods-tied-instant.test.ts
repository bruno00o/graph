import { describe, expect, it } from 'vitest'
import { intersectPeriods, intersectThree } from './periods'

describe('non-strict intersection at a tied end', () => {
  it('keeps the instant at the tied end', () => {
    expect(
      Array.from(intersectPeriods(Float64Array.of(3, 15), Float64Array.of(8, 15, 15, 15))),
    ).toEqual([8, 15, 15, 15])
  })

  it('keeps the instant at the tied end in a three-list intersection', () => {
    const a = Float64Array.of(0, 14, 20, 32, 52, 56)
    const b = Float64Array.of(Number.NEGATIVE_INFINITY, 56, 56, 56)
    const c = Float64Array.of(Number.NEGATIVE_INFINITY, 46, 53, 63)
    expect(Array.from(intersectThree(a, b, c))).toEqual([0, 14, 20, 32, 53, 56, 56, 56])
  })

  it('gives the same result whatever the order of the lists', () => {
    const a = Float64Array.of(3, 15)
    const b = Float64Array.of(8, 15, 15, 15)
    expect(Array.from(intersectPeriods(a, b))).toEqual(Array.from(intersectPeriods(b, a)))
  })
})
