import { describe, expect, it } from 'vitest'
import { MemberTimes } from './member-times'
import { type TimeFilter, TimeSpans, timeFilter } from './time-range'

function random(seed: number) {
  let state = seed >>> 0 || 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
}

function timeOf(next: () => number): unknown {
  const at = () => Math.floor(next() * 400) / 4
  const span = () => {
    const start = at()
    const roll = next()
    if (roll < 0.15) return start
    if (roll < 0.2) return { start: null, end: start }
    if (roll < 0.25) return { start }
    return { start, end: start + Math.floor(next() * 40) / 4 }
  }
  const roll = next()
  if (roll < 0.05) return undefined
  if (roll < 0.2) return [span(), span(), span()]
  if (roll < 0.22) return []
  if (roll < 0.25) return [span(), { start: 3, end: 5 }, 5]
  return span()
}

interface Alone {
  readonly value: unknown
  readonly spans: TimeSpans
}

function alone(value: unknown): Alone {
  const spans = new TimeSpans()
  spans.reserve(1)
  spans.read(0, value)
  return { value, spans }
}

function naive({ spans }: Alone, filter: TimeFilter | null): boolean {
  return !filter || spans.opacity(0, filter) > 0
}

describe('MemberTimes', () => {
  it.each([1, 11, 21, 31])(
    'tells which members the window shows as it moves, seeds from %i',
    (from) => {
      const failures: string[] = []
      for (let seed = from; seed < from + 10 && failures.length === 0; seed++) {
        const next = random(seed * 104729)
        const times = new MemberTimes()
        const values = new Map<number, Alone>()
        const fade = next() < 0.3 ? 2 : 0
        let width = 1 + Math.floor(next() * 10)
        let start = 0
        let filter: TimeFilter | null = timeFilter({ start, end: start + width }, fade)
        times.window(filter, () => {})
        const drawn = Array.from({ length: 600 }, () => timeOf(next))
        for (const [index, value] of drawn.entries()) times.track(index, value)
        for (const [index, value] of drawn.entries()) values.set(index, alone(value))
        const shown = new Map<number, boolean>()
        for (const index of values.keys()) shown.set(index, times.shown(index))
        for (let step = 0; step < 120 && failures.length === 0; step++) {
          const roll = next()
          if (roll < 0.15) {
            const index = Math.floor(next() * 700)
            const value = timeOf(next)
            values.set(index, alone(value))
            times.track(index, value)
            shown.set(index, times.shown(index))
          } else if (roll < 0.2) {
            const index = Math.floor(next() * 700)
            values.delete(index)
            times.forget(index)
            shown.delete(index)
          }
          const move = next()
          if (move < 0.05) filter = null
          else {
            if (move < 0.1) width = next() < 0.2 ? 0 : 1 + Math.floor(next() * 10)
            start += move < 0.7 ? 0.25 : move < 0.95 ? -1 : 30 * (next() - 0.5)
            filter = timeFilter({ start, end: start + width }, fade)
          }
          const flipped = new Set<number>()
          times.window(filter, (index) => flipped.add(index))
          for (const [index, member] of values) {
            const again = (index + step) % 40 === 0
            const want = naive(again ? alone(member.value) : member, filter)
            const got = times.shown(index)
            const before = shown.get(index)
            if (got !== want || flipped.has(index) !== (before !== want)) {
              failures.push(
                `seed ${seed} step ${step} index ${index} ${JSON.stringify(member.value)} window ${filter?.start}-${filter?.end} want ${want} got ${got}`,
              )
              break
            }
            shown.set(index, want)
          }
        }
      }
      expect(failures[0]).toBeUndefined()
    },
  )

  it('shows every member it does not track', () => {
    const times = new MemberTimes()
    expect(times.shown(3)).toBe(true)
    times.window(timeFilter({ start: 0, end: 1 }, 0), () => {})
    times.track(3, { start: 5, end: 6 })
    expect(times.shown(3)).toBe(false)
    times.forget(3)
    expect(times.shown(3)).toBe(true)
    expect(times.size).toBe(0)
  })
})
