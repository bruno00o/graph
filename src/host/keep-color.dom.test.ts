import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { edgeLook, nodeLook } from '../export/look'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { NodeStateStyle, StateKindStyles } from '../types'
import { takeSnapshot } from './export-source'
import { internalsOf } from './internals'
import { createGraphHost, type GraphInstance } from './mount-graph'

interface Place {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly tone: string
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly tone: string
}

const placed: Place[] = [
  { id: 'a', x: -100, y: 0, tone: 'var(--graph-cat-1)' },
  { id: 'b', x: 100, y: 0, tone: 'var(--graph-cat-2)' },
]

const links: Link[] = [{ id: 'ab', from: 'a', to: 'b', tone: 'var(--graph-cat-3)' }]

let dom: FakeDom

function mount(states: Record<string, NodeStateStyle | StateKindStyles>): GraphInstance {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [
          edges<Link>(links, { source: 'from', target: 'to', color: 'tone' }),
          nodes<Place>(placed, { x: 'x', y: 'y', color: 'tone', stroke: (item) => item.tone }),
        ],
        states,
      }),
      ariaLabel: 'graph',
    },
    () => fakeRenderer(),
  )
  dom.flushFrames()
  return graph
}

function canvasOf(graph: GraphInstance): HTMLCanvasElement {
  const canvas = graph.element.querySelector('canvas')
  if (!canvas) throw new Error('no canvas')
  return canvas
}

function hover(graph: GraphInstance, at: { x: number; y: number }): void {
  canvasOf(graph).dispatchEvent(
    new PointerEvent('pointermove', {
      clientX: at.x,
      clientY: at.y,
      button: 0,
      pointerId: 1,
      bubbles: true,
    }),
  )
  dom.flushFrames()
}

function screenOf(graph: GraphInstance, key: string) {
  const position = graph.positions.get(key)
  if (!position) throw new Error(`no position for ${key}`)
  return graph.view.toScreen(position)
}

function looks(graph: GraphInstance) {
  const shot = takeSnapshot(graph)
  const test = internalsOf(graph, 'test')
  const nodeAt = test.indexOf('nodes', 'a')
  const edgeAt = test.indexOf('edges', 'ab')
  return {
    nodeStroke: nodeLook(shot.scene.nodes, shot.states, nodeAt).stroke,
    nodeMark: shot.scene.nodes.stroke[nodeAt] ?? -1,
    edgeStroke: edgeLook(shot.scene.edges, shot.states, edgeAt, 1).stroke,
    edgeMark: shot.scene.edges.color[edgeAt] ?? -1,
  }
}

describe('keeping the mark color in a state', () => {
  beforeEach(() => {
    dom = installDom()
  })

  afterEach(() => {
    dom.restore()
  })

  it('keeps the node and edge colors when the built-in hovered sets stroke to null', () => {
    const graph = mount({ hovered: { stroke: null } })
    hover(graph, screenOf(graph, 'a'))
    const node = looks(graph)
    expect(node.nodeStroke).toBe(node.nodeMark)
    const middle = graph.view.toScreen({ x: 0, y: 0 })
    hover(graph, middle)
    const edge = looks(graph)
    expect(edge.edgeStroke).toBe(edge.edgeMark)
    graph.destroy()
  })

  it('paints the built-in ink on nodes and edges without the null', () => {
    const graph = mount({})
    hover(graph, screenOf(graph, 'a'))
    const node = looks(graph)
    expect(node.nodeStroke).not.toBe(node.nodeMark)
    const middle = graph.view.toScreen({ x: 0, y: 0 })
    hover(graph, middle)
    const edge = looks(graph)
    expect(edge.edgeStroke).not.toBe(edge.edgeMark)
    expect(edge.edgeStroke).toBe(node.nodeStroke)
    graph.destroy()
  })

  it('keeps the fill of a node when a state sets fill to null', () => {
    const graph = mount({ chosen: { nodes: { fill: null } } })
    graph.states.set('chosen', { nodes: ['a'] })
    dom.flushFrames()
    const shot = takeSnapshot(graph)
    const nodeAt = internalsOf(graph, 'test').indexOf('nodes', 'a')
    const look = nodeLook(shot.scene.nodes, shot.states, nodeAt)
    expect(look.fill).toBe(shot.scene.nodes.fill[nodeAt])
    graph.destroy()
  })
})
