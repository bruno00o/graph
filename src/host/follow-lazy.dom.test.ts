import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { followState } from '../core/follow'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom, settleFrames } from '../testing/dom'
import { createGraphHost, type GraphInstance } from './mount-graph'
import type { RenderInput } from './renderer'

const gate = vi.hoisted(() => {
  let open: () => void = () => {}
  const opened = new Promise<void>((resolve) => {
    open = resolve
  })
  return { opened, open: () => open() }
})

vi.mock('./follow', async (importOriginal) => {
  await gate.opened
  return importOriginal()
})

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly over?: readonly string[]
}

const items: Item[] = [
  { id: 'a', x: 0, y: 0 },
  { id: 'b', x: 400, y: 0 },
  { id: 'c', x: 400, y: 300 },
]

const carriers: Link[] = [{ id: 'e1', from: 'a', to: 'b' }]

function definition(followed: Link[]) {
  return defineGraph({
    marks: [
      edges<Link>(carriers, { source: 'from', target: 'to' }),
      edges<Link>(followed, { source: 'from', target: 'to', follow: 'over', width: 2 }),
      nodes<Item>(items, { x: 'x', y: 'y', size: 6 }),
    ],
  })
}

let dom: FakeDom
let input: RenderInput | null = null

function mount(followed: Link[], into?: (next: RenderInput) => void): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: definition(followed),
      ariaLabel: 'graphe',
      initialView: { x: 200, y: 150, zoom: 4 },
    },
    () => ({
      ...fakeRenderer(),
      sync: (next) => {
        input = next
        into?.(next)
      },
    }),
  )
  dom.flushFrames()
  return graph
}

function fixedCount(of: RenderInput | null): number {
  const fixed = of?.bundles?.fixed
  if (!fixed) return 0
  let count = 0
  for (let index = 0; index < fixed.count.length; index++) {
    if ((fixed.count[index] ?? 0) > 0) count++
  }
  return count
}

beforeEach(() => {
  dom = installDom()
  input = null
})

afterEach(() => {
  dom.restore()
})

describe('the follow pass loads on demand', () => {
  it('draws chords until the chunk loads, holds arrivals and wakes every waiting graph', async () => {
    let mine: RenderInput | null = null
    let other: RenderInput | null = null
    const first = mount([{ id: 'f', from: 'a', to: 'c', over: ['e1'] }], (next) => {
      mine = next
    })
    const second = mount([{ id: 'f', from: 'a', to: 'c', over: ['e1'] }], (next) => {
      other = next
    })
    expect(followState.create).toBeNull()
    expect(fixedCount(mine)).toBe(0)
    expect(fixedCount(other)).toBe(0)
    let settled = false
    let tracedAtSettle = -1
    void first.settled().then(() => {
      settled = true
      tracedAtSettle = fixedCount(mine)
    })
    dom.flushFrames()
    await Promise.resolve()
    expect(settled).toBe(false)
    first.update({
      definition: definition([
        { id: 'f', from: 'a', to: 'c', over: ['e1'] },
        { id: 'g', from: 'a', to: 'c', over: ['e1'] },
      ]),
    })
    dom.flushFrames()
    expect(fixedCount(mine)).toBe(0)
    gate.open()
    await vi.waitFor(() => {
      dom.flushFrames()
      expect(settled).toBe(true)
    })
    expect(tracedAtSettle).toBe(2)
    await settleFrames(first, dom.flushFrames)
    await settleFrames(second, dom.flushFrames)
    expect(fixedCount(mine)).toBe(2)
    expect(fixedCount(other)).toBe(1)
    first.destroy()
    second.destroy()
  })

  it('creates the pass synchronously once the chunk is loaded', () => {
    const graph = mount([{ id: 'f', from: 'a', to: 'c', over: ['e1'] }])
    expect(followState.create).not.toBeNull()
    expect(fixedCount(input)).toBe(1)
    graph.destroy()
  })
})
