import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { nodeLook } from '../export/look'
import { nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import { themeColor } from '../theme/tokens'
import type { StateStyle } from '../types'
import { labelLevel } from '../webgl/label-levels'
import { takeSnapshot } from './export-source'
import { createGraphHost } from './mount-graph'

const items = [
  { id: 'a', x: -100, y: 0 },
  { id: 'b', x: 100, y: 0 },
]

let dom: FakeDom

function mount(states: Readonly<Record<string, StateStyle>> = {}) {
  const container = document.createElement('div')
  document.body.append(container)
  const definition = defineGraph({
    marks: [nodes(items, { x: 'x', y: 'y', label: 'id' })],
    states,
    layout: null,
  })
  const graph = createGraphHost(container, { definition, ariaLabel: 'graph' }, fakeRenderer)
  dom.flushFrames()
  return graph
}

function hover(graph: ReturnType<typeof mount>, key: string) {
  const at = graph.view.toScreen(graph.positions.get(key) ?? { x: 0, y: 0 })
  const init = { clientX: at.x, clientY: at.y, pointerId: 1, bubbles: true }
  graph.element.querySelector('canvas')?.dispatchEvent(new PointerEvent('pointermove', init))
}

function drawn(graph: ReturnType<typeof mount>, index: number) {
  dom.flushFrames()
  const { scene, states } = takeSnapshot(graph)
  const look = nodeLook(scene.nodes, states, index)
  return {
    outline: look.outline,
    outlineWidth: look.outlineWidth,
    ink: scene.palette.id(themeColor('ink')),
    label: labelLevel(states.nodeMask[index] ?? 0, states.labelFlags, states.others('nodes')),
    opacity: look.opacity,
    stroke: look.stroke,
    ring: scene.palette.id(themeColor('focus-ring')),
  }
}

describe('the default style of the focused node', () => {
  beforeEach(() => {
    dom = installDom()
  })

  afterEach(() => {
    dom.restore()
  })

  it('draws an ink ring outside the node and always shows its label', () => {
    const graph = mount()
    graph.focus.set({ kind: 'node', key: 'a' })
    const look = drawn(graph, 0)
    expect(look.outline).toBe(look.ink)
    expect(look.outlineWidth).toBe(3)
    expect(look.label).toBe(2)
    expect(drawn(graph, 1).outlineWidth).toBe(0)
  })

  it('tells the focused node apart inside a selection, label included', () => {
    const graph = mount()
    graph.selection.set({ nodes: ['a', 'b'] })
    graph.focus.set({ kind: 'node', key: 'a' })
    const look = drawn(graph, 0)
    expect(look.outline).toBe(look.ink)
    expect(look.outlineWidth).toBe(3)
    expect(look.label).toBe(2)
    expect(drawn(graph, 1)).toMatchObject({ outlineWidth: 0, label: 1 })
  })

  it('gives the ring and the label up to the definition', () => {
    const graph = mount({ focused: { outlineWidth: 0, label: true } })
    graph.focus.set({ kind: 'node', key: 'a' })
    expect(drawn(graph, 0)).toMatchObject({ outlineWidth: 0, label: 1 })
  })

  it('stays opaque in a state that fades its members', () => {
    const graph = mount({ idle: { opacity: 0.25, label: false } })
    graph.states.set('idle', { nodes: ['a', 'b'] })
    expect(drawn(graph, 0)).toMatchObject({ opacity: 0.25, label: 0 })
    graph.focus.set({ kind: 'node', key: 'a' })
    expect(drawn(graph, 0)).toMatchObject({ opacity: 1, label: 2 })
    expect(drawn(graph, 1)).toMatchObject({ opacity: 0.25, label: 0 })
  })

  it.each(['selected', 'hovered', 'path'] as const)(
    'keeps its ring and its label outside %s, whatever the style of the others',
    (name) => {
      const others = {
        opacity: 0.25,
        label: false,
        stroke: 'red',
        strokeWidth: 0,
        outline: 'red',
        outlineWidth: 0,
      }
      const graph = mount({ [name]: { others } })
      if (name === 'selected') graph.selection.set({ nodes: ['b'] })
      else if (name === 'hovered') hover(graph, 'b')
      else graph.states.set(name, { nodes: ['b'] })
      expect(drawn(graph, 0)).toMatchObject({ opacity: 0.25, label: 0, outlineWidth: 0 })
      graph.focus.set({ kind: 'node', key: 'a' })
      const look = drawn(graph, 0)
      expect(look).toMatchObject({ opacity: 1, label: 2, outlineWidth: 3 })
      expect(look.outline).toBe(look.ink)
      expect(look.stroke).toBe(look.ring)
      graph.focus.set(null)
      expect(drawn(graph, 0)).toMatchObject({ opacity: 0.25, label: 0, outlineWidth: 0 })
    },
  )

  it('fades when the definition says so', () => {
    const graph = mount({ focused: { opacity: 0.5 }, idle: { opacity: 0.25 } })
    graph.states.set('idle', { nodes: ['a'] })
    graph.focus.set({ kind: 'node', key: 'a' })
    expect(drawn(graph, 0).opacity).toBe(0.5)
  })
})
