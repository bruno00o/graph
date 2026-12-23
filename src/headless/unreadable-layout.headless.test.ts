import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { grid } from '../layouts'
import { force } from '../layouts/force'
import { ForceSimulation } from '../layouts/force/simulation'
import { nodes } from '../marks'
import type { Layout } from '../types'
import { createGraph } from './index'

interface Item {
  id: string
  info: { v: number } | null
}

const items: Item[] = [
  { id: 'a', info: { v: 3 } },
  { id: 'b', info: null },
  { id: 'c', info: { v: 1 } },
]

const byValue = () => (a: Item, b: Item) =>
  (a.info as { v: number }).v - (b.info as { v: number }).v

const quiet = { layout: 0, time: 0 }

let written: unknown[] = []

beforeEach(() => {
  written = []
  vi.spyOn(console, 'error').mockImplementation((error: unknown) => {
    written.push(error)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

async function turn() {
  await new Promise((resolve) => setTimeout(resolve, 5))
}

function mount(layout: Layout | null, container?: Layout) {
  return createGraph({
    definition: defineGraph({
      marks: [
        nodes(items, container ? { parent: () => 'box' } : {}),
        ...(container ? [nodes([{ id: 'box' }], { container: { layout: container } })] : []),
      ],
      layout,
      transitions: quiet,
    }),
  })
}

describe('a layout option that throws on a row, without a page', () => {
  it('ends the run, puts the row last and writes the error once', async () => {
    const graph = mount(grid<Item>({ columns: 1, order: byValue() }))
    const ended: object[] = []
    graph.on('layoutend', (event) => ended.push(event))
    await graph.settled()
    await turn()
    const y = (key: string) => graph.positions.get(key)?.y ?? Number.NaN
    expect(y('c')).toBeLessThan(y('a'))
    expect(y('a')).toBeLessThan(y('b'))
    expect(ended).toEqual([{ name: 'grid', completed: true }])
    expect(written).toEqual([expect.any(TypeError)])
    graph.destroy()
  })

  it('resolves run and compute, for the layout of a group too', async () => {
    const order = byValue()
    const graph = mount(null, grid<Item>({ columns: 1, order }))
    await graph.settled()
    expect(await graph.layout.run()).toBe(true)
    const computed = await graph.layout.compute(grid<Item>({ order }))
    expect(computed.size).toBeGreaterThan(0)
    await turn()
    expect(written).toHaveLength(1)
    graph.destroy()
  })
})

describe('a layout that fails, without a page', () => {
  const failure = new Error('broken layout')
  const starts: Layout = {
    name: 'starts',
    options: {},
    start() {
      throw failure
    },
  }
  const later: Layout = {
    name: 'later',
    options: {},
    start(_, listener) {
      setTimeout(() => listener.fail?.(failure))
      return { pin() {}, stop() {} }
    },
  }

  it.each([starts, later])('writes the error and fails the run: $name', async (layout) => {
    const graph = mount(null)
    const ended: object[] = []
    graph.on('layoutend', (event) => ended.push(event))
    expect(await graph.layout.run(layout)).toBe(false)
    await turn()
    expect(ended).toEqual([{ name: layout.name, completed: false, error: failure }])
    expect(written).toEqual([failure])
    await expect(graph.layout.compute(layout)).rejects.toBe(failure)
    expect(written).toEqual([failure])
    graph.destroy()
  })

  it('writes the error of the layout of a group', async () => {
    const graph = mount(null, starts)
    await graph.settled()
    await turn()
    expect(graph.store.get().layout.running).toBe(false)
    expect(written).toEqual([failure])
    graph.destroy()
  })

  it.each([false, true])('ends a force run that fails, multilevel: %s', async (multilevel) => {
    vi.spyOn(ForceSimulation.prototype, 'step').mockImplementation(() => {
      throw failure
    })
    const graph = mount(null)
    expect(await graph.layout.run(force({ multilevel, untangle: false }))).toBe(false)
    await turn()
    expect(written).toEqual([failure])
    graph.destroy()
  })
})
