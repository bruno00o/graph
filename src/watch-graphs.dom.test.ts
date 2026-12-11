import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from './define-graph'
import { createGraphHost, type GraphCore } from './host/mount-graph'
import { nodes } from './marks'
import { type FakeDom, fakeRenderer, installDom } from './testing/dom'
import { watchGraphs } from './watch-graphs'

let dom: FakeDom

function mount() {
  const container = document.createElement('div')
  document.body.append(container)
  return createGraphHost(
    container,
    {
      definition: defineGraph({ marks: [nodes([{ id: 'a', x: 0, y: 0 }], { x: 'x', y: 'y' })] }),
      ariaLabel: 'graphe',
    },
    fakeRenderer,
  )
}

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  vi.unstubAllGlobals()
  dom.restore()
})

describe('watchGraphs', () => {
  it('replays the graphs alive, then follows new and destroyed ones until stopped', () => {
    const first = mount()
    const added: GraphCore[] = []
    const removed: { graph: GraphCore; nodes: number }[] = []
    const stop = watchGraphs({
      added: (graph) => added.push(graph),
      removed: (graph) => removed.push({ graph, nodes: graph.count().nodes }),
    })
    expect(added).toEqual([first])
    const second = mount()
    expect(added).toEqual([first, second])
    first.destroy()
    expect(removed).toEqual([{ graph: first, nodes: 0 }])
    stop()
    second.destroy()
    mount().destroy()
    expect(added).toHaveLength(2)
    expect(removed).toHaveLength(1)
  })

  it('reports an error of a callback and tells the other watchers', () => {
    const reported = vi.fn()
    vi.stubGlobal('reportError', reported)
    const seen: GraphCore[] = []
    const stopFailing = watchGraphs({
      added: () => {
        throw new Error('boom')
      },
    })
    const stop = watchGraphs({ added: (graph) => seen.push(graph) })
    const graph = mount()
    expect(seen).toEqual([graph])
    expect(reported).toHaveBeenCalledTimes(1)
    stopFailing()
    stop()
    graph.destroy()
  })
})
