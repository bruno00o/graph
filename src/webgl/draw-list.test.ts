import { describe, expect, it } from 'vitest'
import { DrawList } from './draw-list'

function rig(ordered = false) {
  const list = new DrawList()
  const marks: number[] = []
  let sent = new Uint32Array(0)
  let uploads = 0
  let order: number[] = []
  const take = (values: Uint32Array | null) => {
    if (!values) return
    sent = values.slice()
    uploads++
  }
  return {
    list,
    marks,
    get uploads() {
      return uploads
    },
    set(index: number, slot: number) {
      if (index >= marks.length) {
        const capacity = Math.max(8, marks.length * 2, index + 1)
        while (marks.length < capacity) marks.push(-1)
        list.reserve(capacity)
      }
      marks[index] = slot
      list.set(index, slot)
    },
    settle() {
      take(list.settle())
    },
    follow(next: number[]) {
      order = next
      take(list.follow(Uint32Array.from(next), true))
    },
    instances(slot: number) {
      return [...sent.subarray(list.first(slot), list.first(slot) + list.count(slot))]
    },
    drawn(slot: number) {
      return this.instances(slot).filter((index) => marks[index] === slot)
    },
    expected(slot: number) {
      const all = ordered ? order : marks.map((_, index) => index)
      return all.filter((index) => marks[index] === slot)
    },
  }
}

function random(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

describe('draw list', () => {
  it('sends its indices once while a mark grows and loses nothing', () => {
    const rows = rig()
    for (let index = 0; index < 1000; index++) {
      rows.set(index, 0)
      rows.settle()
    }
    expect(rows.uploads).toBe(8)
    expect(rows.instances(0)).toEqual(rows.expected(0))
  })

  it('draws the elements of the asked mark only', () => {
    const rows = rig()
    for (let index = 0; index < 100; index++) rows.set(index, index % 4)
    rows.settle()
    for (let slot = 0; slot < 4; slot++) expect(rows.instances(slot)).toEqual(rows.expected(slot))
    expect(rows.list.count(4)).toBe(0)
  })

  it('leaves out removed elements once they are many', () => {
    const rows = rig()
    for (let index = 0; index < 100; index++) rows.set(index, 0)
    rows.settle()
    rows.set(99, -1)
    rows.settle()
    expect(rows.uploads).toBe(1)
    for (let index = 10; index < 100; index++) rows.set(index, -1)
    rows.settle()
    expect(rows.uploads).toBe(2)
    expect(rows.instances(0)).toEqual(rows.expected(0))
  })

  it('sends nothing when an element is replaced by one of the same mark', () => {
    const rows = rig()
    for (let index = 0; index < 100; index++) rows.set(index, index % 2)
    rows.settle()
    rows.set(40, -1)
    rows.settle()
    rows.set(40, 0)
    rows.settle()
    expect(rows.uploads).toBe(1)
    expect(rows.instances(0)).toEqual(rows.expected(0))
  })

  it('draws an element once when it comes back in its first mark', () => {
    const rows = rig()
    for (let index = 0; index < 100; index++) rows.set(index, index % 2)
    rows.settle()
    for (const slot of [-1, 1, -1, 0]) {
      rows.set(40, slot)
      rows.settle()
      expect(rows.drawn(0)).toEqual(rows.expected(0))
      expect(rows.drawn(1)).toEqual(rows.expected(1))
    }
  })

  it('follows a given order inside each mark', () => {
    const rows = rig(true)
    for (let index = 0; index < 10; index++) rows.set(index, index % 2)
    rows.follow([9, 8, 7, 6, 5, 4, 3, 2, 1, 0])
    expect(rows.instances(0)).toEqual([8, 6, 4, 2, 0])
    expect(rows.instances(1)).toEqual([9, 7, 5, 3, 1])
    rows.set(4, -1)
    rows.follow([9, 8, 7, 6, 5, 3, 2, 1, 0])
    expect(rows.instances(0)).toEqual([8, 6, 2, 0])
  })

  it('draws every living element once and in order after any changes', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const next = random(seed)
      const rows = rig()
      const slots = 1 + Math.floor(next() * 5)
      let discarded = 0
      for (let turn = 0; turn < 60; turn++) {
        const lot = Math.floor(next() ** 3 * 80)
        const removing = next()
        for (let change = 0; change < lot; change++) {
          const index = Math.floor(next() * (20 + turn * 4))
          rows.set(index, next() < removing ? -1 : Math.floor(next() * slots))
        }
        rows.settle()
        let instances = 0
        let living = 0
        for (let slot = 0; slot < slots; slot++) {
          expect(rows.drawn(slot)).toEqual(rows.expected(slot))
          instances += rows.instances(slot).length
          living += rows.expected(slot).length
        }
        discarded = Math.max(discarded, instances - living * 1.25)
      }
      expect(discarded).toBeLessThanOrEqual(0)
    }
  })
})
