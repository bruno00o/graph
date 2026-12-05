import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { grid } from '../layouts'
import { nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { LoadingSource } from '../testing/loading-source'
import { createGraphHost, type GraphInstance } from './mount-graph'

interface Item {
  readonly id: string
}

let dom: FakeDom

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  vi.restoreAllMocks()
  dom.restore()
})

function mount(waitForData: boolean | number): {
  graph: GraphInstance
  source: LoadingSource<Item>
} {
  const source = new LoadingSource<Item>()
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: defineGraph({ marks: [nodes(source)], layout: grid(), waitForData }),
      ariaLabel: 'g',
    },
    () => fakeRenderer(),
  )
  return { graph, source }
}

async function settledWithin(graph: GraphInstance, rounds = 20, pause = 25): Promise<boolean> {
  let done = false
  void graph.settled().then(
    () => {
      done = true
    },
    () => {
      done = true
    },
  )
  for (let round = 0; round < rounds && !done; round++) {
    dom.flushFrames()
    await new Promise((resolve) => setTimeout(resolve, pause))
  }
  return done
}

describe('settled with waitForData', () => {
  it('does not wait for a loading source when waitForData is false', async () => {
    const { graph, source } = mount(false)
    source.add({ id: 'a' }, { id: 'b' })
    dom.flushFrames()
    await new Promise((resolve) => setTimeout(resolve, 50))
    dom.flushFrames()
    expect(graph.store.state.data.loading).toBe(true)
    expect(graph.store.state.layout.progress).toBe(1)
    expect(Number.isFinite(graph.positions.get('a')?.x)).toBe(true)
    expect(await settledWithin(graph)).toBe(true)
    graph.destroy()
  })

  it('waits for a loading source within the waitForData window by default', async () => {
    const { graph, source } = mount(10_000)
    source.add({ id: 'a' }, { id: 'b' })
    dom.flushFrames()
    await new Promise((resolve) => setTimeout(resolve, 50))
    dom.flushFrames()
    expect(graph.store.state.data.loading).toBe(true)
    expect(graph.store.state.layout.running).toBe(false)
    expect(await settledWithin(graph, 8, 25)).toBe(false)
    graph.destroy()
  })
})
