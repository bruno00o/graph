import { act, StrictMode, useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { nodes } from '../marks'
import { Graph, type GraphInstance } from '../react'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { type Subgraph, subgraphOf } from './index'
import { type UseHoverPreviewResult, useHoverPreview } from './react'

vi.mock('../webgl/renderer', () => ({ createWebglRenderer: () => fakeRenderer() }))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

interface Item {
  readonly id: string
  readonly parent?: string
  readonly x?: number
  readonly y?: number
}

const items: Item[] = [
  { id: 'g' },
  { id: 'a', parent: 'g', x: 0, y: 0 },
  { id: 'b', parent: 'g', x: 20, y: 0 },
  { id: 'e', x: 200, y: 0 },
]

const definition = defineGraph({
  marks: [nodes(items, { x: 'x', y: 'y', parent: 'parent' })],
  layout: null,
})

let dom: FakeDom
let root: Root
let container: HTMLElement
let seen: UseHoverPreviewResult | null = null
let outer: GraphInstance | null = null
let inner: GraphInstance | null = null

function Content({ graph }: { graph: GraphInstance }) {
  const [held, setHeld] = useState<GraphInstance | null>(null)
  const preview = useHoverPreview({ inner: held, side: 'right' })
  seen = preview
  inner = held
  const key = preview.state.target?.key
  const [sub, setSub] = useState<Subgraph | null>(null)
  useLayoutEffect(() => {
    setSub(key === undefined ? null : subgraphOf(graph, [key]))
  }, [graph, key])
  return (
    <>
      {preview.element
        ? createPortal(
            <Graph
              ref={setHeld}
              definition={definition}
              ariaLabel="preview"
              keepFrame={false}
              initialFolded={[]}
            >
              <span data-members={sub?.nodes.map((node) => node.key).join(',') ?? ''} />
            </Graph>,
            preview.element,
          )
        : null}
    </>
  )
}

function App() {
  const [graph, setGraph] = useState<GraphInstance | null>(null)
  outer = graph
  return (
    <Graph ref={setGraph} definition={definition} ariaLabel="graph" initialFolded={['g']}>
      {graph ? <Content graph={graph} /> : null}
    </Graph>
  )
}

beforeEach(() => {
  dom = installDom()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  dom.restore()
})

describe('useHoverPreview', () => {
  it('renders the preview content into its element, and suspends the inner graph while closed', () => {
    act(() => {
      root.render(
        <StrictMode>
          <App />
        </StrictMode>,
      )
    })
    act(() => dom.flushFrames())
    expect(outer).not.toBeNull()
    expect(inner).not.toBeNull()
    expect(seen?.preview).not.toBeNull()
    expect(seen?.element?.parentElement?.hasAttribute('data-graph-anchor')).toBe(true)
    expect(inner?.store.state.suspended).toBe(true)
    act(() => seen?.preview?.open({ kind: 'node', key: 'g' }))
    expect(seen?.state.target?.key).toBe('g')
    expect(inner?.store.state.suspended).toBe(false)
    expect(seen?.element?.querySelector('[data-members]')?.getAttribute('data-members')).toBe('a,b')
    act(() => seen?.preview?.close())
    expect(inner?.store.state.suspended).toBe(true)
    expect(container.querySelectorAll('[data-graph-anchor]')).toHaveLength(1)
  })

  it('renders on the server, without document, with a null element', () => {
    function Server() {
      const { element, preview, state } = useHoverPreview({ graph: null })
      return (
        <span>
          {element === null && preview === null && state.target === null ? 'closed' : 'open'}
        </span>
      )
    }
    vi.stubGlobal('document', undefined)
    try {
      expect(renderToString(<Server />)).toBe('<span>closed</span>')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('asks for a graph outside <Graph>', () => {
    function Lost() {
      useHoverPreview()
      return null
    }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => act(() => root.render(<Lost />))).toThrow(/pass a graph/)
  })
})
