import { act, type ReactNode, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { internalsOf } from '../host/internals'
import type { RenderInput } from '../host/renderer'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { LooksInput } from '../types'
import { Graph, type GraphInstance } from './index'

const written = vi.hoisted(() => ({ nodes: 0, edges: 0 }))

vi.mock('../webgl/renderer', () => ({
  createWebglRenderer: () => ({
    ...fakeRenderer(),
    sync: (input: RenderInput) => {
      written.nodes += input.dirty.nodes.size
      written.edges += input.dirty.edges.size
    },
  }),
}))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const items = ['a', 'b', 'c'].map((id, at) => ({ id, x: at * 50, y: 0 }))
const links = [{ id: 'ab', from: 'a', to: 'b' }]
const definition = defineGraph({
  marks: [nodes(items, { x: 'x', y: 'y' }), edges(links, { source: 'from', target: 'to' })],
  looks: ['live', 'loading'],
})

type Instance = GraphInstance<never, (typeof definition)['marks'][number], 'live' | 'loading'>

let dom: FakeDom
let root: Root
let graph: Instance | null = null

function render(element: ReactNode): void {
  act(() => {
    root.render(element)
  })
  act(() => {
    dom.flushFrames()
  })
}

function fill(key: string): string | null {
  const { scene, record } = internalsOf(graph as object, 'test')
  const index = record('nodes', key)?.index ?? -1
  return scene.palette.colors[scene.nodes.fill[index] ?? -1] ?? null
}

function Looked({
  live,
  loading,
}: {
  readonly live?: LooksInput | null
  readonly loading?: LooksInput | null
}) {
  return (
    <Graph
      definition={definition}
      ariaLabel="graph"
      ref={(instance) => {
        graph = instance
      }}
      looks={{ live, loading }}
    />
  )
}

beforeEach(() => {
  dom = installDom()
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  written.nodes = 0
  written.edges = 0
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
  graph = null
  dom.restore()
})

describe('<Graph looks>', () => {
  it('sets the looks of each name, and again only when their object changes', () => {
    const live: LooksInput = { nodes: new Map([['a', { fill: 'red' }]]) }
    render(<Looked live={live} />)
    expect(fill('a')).toBe('red')
    const set = vi.spyOn((graph as Instance).looks, 'set')
    render(<Looked live={live} />)
    expect(set).not.toHaveBeenCalled()
    written.nodes = 0
    render(<Looked live={{ nodes: new Map([['a', { fill: 'red' }]]) }} />)
    expect(set).toHaveBeenCalledTimes(1)
    expect(written.nodes).toBe(0)
    render(
      <Looked
        live={{
          nodes: new Map([
            ['a', { fill: 'red' }],
            ['b', { fill: 'red' }],
          ]),
        }}
      />,
    )
    expect(written.nodes).toBe(1)
    expect(fill('b')).toBe('red')
  })

  it('clears a name given null and leaves a name left out', () => {
    render(<Looked live={{ nodes: new Map([['a', { fill: 'red' }]]) }} />)
    ;(graph as Instance).looks.set('loading', { nodes: new Map([['c', { fill: 'blue' }]]) })
    render(<Looked live={null} />)
    expect(fill('a')).not.toBe('red')
    expect(fill('c')).toBe('blue')
  })

  it('applies the looks once under StrictMode', () => {
    render(
      <StrictMode>
        <Looked loading={{ edges: { keys: ['ab'], look: { dash: 'dashed' } } }} />
      </StrictMode>,
    )
    expect((graph as Instance).looks.get('loading').edges).toEqual(['ab'])
  })
})
