import { describe, expect, it } from 'vitest'
import type { Layout } from '../types'
import { sameLayout } from './layout-scopes'

const custom = (options: object, name = 'custom'): Layout => ({
  name,
  options,
  start: () => ({ pin() {}, stop() {} }) as never,
})

describe('sameLayout', () => {
  it('compares the names, and the options one by one', () => {
    const read = () => 1
    expect(sameLayout(custom({ gap: 4, read }), custom({ read, gap: 4 }))).toBe(true)
    expect(sameLayout(custom({ gap: 4 }), custom({ gap: 5 }))).toBe(false)
    expect(sameLayout(custom({ gap: 4 }), custom({ gap: 4 }, 'other'))).toBe(false)
    expect(sameLayout(custom({ read }), custom({ read: () => 1 }))).toBe(false)
    expect(sameLayout(null, null)).toBe(true)
    expect(sameLayout(custom({}), null)).toBe(false)
  })

  it('compares arrays of keys by content, in order', () => {
    expect(sameLayout(custom({ keys: ['a', 1] }), custom({ keys: ['a', 1] }))).toBe(true)
    expect(sameLayout(custom({ keys: ['a', 1] }), custom({ keys: [1, 'a'] }))).toBe(false)
    expect(sameLayout(custom({ keys: ['a', 1] }), custom({ keys: ['a', '1'] }))).toBe(false)
    expect(sameLayout(custom({ keys: ['a'] }), custom({ keys: ['a', 'b'] }))).toBe(false)
    expect(sameLayout(custom({ keys: [] }), custom({ keys: [] }))).toBe(true)
    expect(sameLayout(custom({ keys: ['a'] }), custom({ keys: 'a' }))).toBe(false)
  })

  it('compares other objects by identity, inside an array too', () => {
    const point = { x: 1, y: 2 }
    const points = [point]
    expect(sameLayout(custom({ points }), custom({ points }))).toBe(true)
    expect(sameLayout(custom({ points }), custom({ points: [point] }))).toBe(false)
    expect(sameLayout(custom({ point }), custom({ point: { ...point } }))).toBe(false)
    expect(sameLayout(custom({ map: new Map() }), custom({ map: new Map() }))).toBe(false)
  })
})
