import { describe, expect, it } from 'vitest'
import { noPeriods, readBounds, readPeriods, readSpan } from './time-range'

function random(seed: number): () => number {
  let state = seed >>> 0 || 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
}

function number(next: () => number): number {
  const r = next()
  if (r < 0.04) return Number.NaN
  if (r < 0.06) return Number.POSITIVE_INFINITY
  if (r < 0.08) return Number.NEGATIVE_INFINITY
  if (r < 0.15) return 1e38
  if (r < 0.2) return -1e38
  if (r < 0.5) return Math.floor(next() * 12)
  if (r < 0.6) return Math.floor(next() * 12) + 0.1
  return Math.floor(next() * 1e12) + 1.7e12
}

function bound(next: () => number): unknown {
  const r = next()
  if (r < 0.12) return null
  if (r < 0.2) return undefined
  if (r < 0.3) return new Date(number(next))
  if (r < 0.34) return 'x'
  return number(next)
}

function single(next: () => number): unknown {
  const r = next()
  if (r < 0.2) return number(next)
  if (r < 0.3) return new Date(number(next))
  if (r < 0.35) return null
  if (r < 0.4) return undefined
  if (r < 0.45) return 'text'
  if (r < 0.95) return { start: bound(next), end: bound(next) }
  return {}
}

function read(value: unknown): { count: number; bounds: number[] } {
  const count = readPeriods(value)
  return { count, bounds: count > 0 ? Array.from(readBounds(count)) : [] }
}

describe('readPeriods on a single period', () => {
  it('matches readSpan for a value that is not a list', () => {
    const next = random(11)
    let valid = 0
    let wrong = 0
    for (let round = 0; round < 20_000; round++) {
      const value = single(next)
      const span = readSpan(value)
      const got = read(value)
      if (span) {
        valid++
        if (got.count !== 1 || got.bounds[0] !== span[0] || got.bounds[1] !== span[1]) wrong++
      } else if (got.count !== noPeriods) wrong++
    }
    expect(valid).toBeGreaterThan(5_000)
    expect(wrong).toBe(0)
  })

  it('gives the same periods as the merge of the value written twice', () => {
    const next = random(23)
    let wrong = 0
    for (let round = 0; round < 20_000; round++) {
      const value = single(next)
      const alone = read(value)
      if (alone.count !== 1) continue
      const doubled = read([value, value])
      const listed = read([value])
      if (doubled.count !== 1 || listed.count !== 1) wrong++
      else if (
        JSON.stringify(doubled.bounds) !== JSON.stringify(alone.bounds) ||
        JSON.stringify(listed.bounds) !== JSON.stringify(alone.bounds)
      ) {
        wrong++
      }
    }
    expect(wrong).toBe(0)
  })

  it('keeps empty, invalid and open items as before', () => {
    expect(readPeriods([])).toBe(0)
    expect(readPeriods([Number.NaN])).toBe(0)
    expect(readPeriods([null, 'x'])).toBe(0)
    expect(readPeriods([{}])).toBe(noPeriods)
    expect(readPeriods([{ start: null, end: null }, 4])).toBe(noPeriods)
    expect(readPeriods({ start: 5, end: 2 })).toBe(1)
    expect(Array.from(readBounds(1))).toEqual([5, 5])
    expect(readPeriods(new Set([3]))).toBe(1)
    expect(Array.from(readBounds(1))).toEqual([3, 3])
  })
})
