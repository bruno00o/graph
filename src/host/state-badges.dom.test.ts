import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StateBuffers } from '../core/state-buffers'
import { defineGraph } from '../define-graph'
import { exportPng, exportSvg } from '../export'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { Badge, NodeStateStyle, StateKindStyles } from '../types'
import { takeSnapshot } from './export-source'
import { internalsOf } from './internals'
import { createGraphHost, type GraphInstance } from './mount-graph'
import type { Renderer, RenderInput } from './renderer'

vi.mock('@mapbox/tiny-sdf', () => ({
  default: class {
    draw() {
      return {
        data: new Uint8ClampedArray(30 * 34),
        width: 30,
        height: 34,
        glyphWidth: 24,
        glyphHeight: 28,
        glyphTop: 20,
        glyphLeft: 0,
        glyphAdvance: 12,
      }
    }
  },
}))

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly parent?: string
  readonly count?: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

const items: Item[] = [
  { id: 'a', x: -100, y: 0, count: 3 },
  { id: 'b', x: 100, y: 0 },
  { id: 'c', x: 0, y: 100, parent: 'g' },
  { id: 'd', x: 40, y: 100, parent: 'g' },
  { id: 'g', x: 0, y: 0 },
]
const links: Link[] = [{ id: 'ab', from: 'a', to: 'b' }]

type Styles = Readonly<Record<string, NodeStateStyle | StateKindStyles>>

let dom: FakeDom
let graph: GraphInstance<string> | null = null
const exported: RenderInput[] = []

function fakeGl(canvas: HTMLCanvasElement): object {
  return {
    MAX_VIEWPORT_DIMS: 1,
    MAX_RENDERBUFFER_SIZE: 2,
    getParameter: (name: number) => (name === 1 ? new Int32Array([8192, 8192]) : 8192),
    get drawingBufferWidth() {
      return canvas.width
    },
    get drawingBufferHeight() {
      return canvas.height
    },
    readPixels: () => {},
    isContextLost: () => false,
  }
}

function mount(states: Styles): GraphInstance<string> {
  const container = document.createElement('div')
  document.body.append(container)
  let made = 0
  const definition = defineGraph({
    marks: [
      edges(links, { source: 'from', target: 'to' }),
      nodes(items, {
        x: 'x',
        y: 'y',
        size: 40,
        parent: 'parent',
        badges: {
          topRight: (item) => (item.count ? { text: item.count } : null),
          bottomLeft: (item) => (item.id === 'a' ? { text: 'own' } : null),
        },
      }),
    ],
    states,
    layout: null,
  })
  const created = createGraphHost(container, { definition, ariaLabel: 'graph' }, (): Renderer => {
    made++
    if (made === 1) return fakeRenderer()
    return { ...fakeRenderer(), sync: (input: RenderInput) => exported.push(input) }
  }) as unknown as GraphInstance<string>
  created.view.set({ x: 0, y: 0, zoom: 1 })
  dom.flushFrames()
  graph = created
  return created
}

function texts(graph: GraphInstance<string>, key: string): (string | null)[] {
  const index = internalsOf(graph, 'test').indexOf('nodes', key)
  const { scene, states } = takeSnapshot(graph)
  const own = scene.nodes.badges[index] ?? null
  return (states.nodeBadges(index, own) ?? []).map((badge) => `${badge.corner}:${badge.text}`)
}

function badge(text: string, extra: Badge = {}): Badge {
  return { text, ...extra }
}

beforeEach(() => {
  dom = installDom()
  exported.length = 0
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
    kind: string,
  ) {
    return (kind === 'webgl2' ? fakeGl(this) : null) as RenderingContext | null
  } as HTMLCanvasElement['getContext'])
})

afterEach(() => {
  graph?.destroy()
  graph = null
  vi.restoreAllMocks()
  dom.restore()
})

describe('badges of a state', () => {
  it('adds its badges to the badges of the node, and wins at the same corner', () => {
    const graph = mount({ alert: { badges: { topLeft: badge('A'), topRight: badge('!') } } })
    expect(texts(graph, 'a')).toEqual(['1:3', '2:own'])
    graph.states.set('alert', { nodes: ['a', 'b'] })
    expect(texts(graph, 'a')).toEqual(['0:A', '1:!', '2:own'])
    expect(texts(graph, 'b')).toEqual(['0:A', '1:!'])
    graph.states.clear('alert')
    expect(texts(graph, 'a')).toEqual(['1:3', '2:own'])
    expect(texts(graph, 'b')).toEqual([])
  })

  it('takes the badge of the first state at a corner, and null removes the badge there', () => {
    const graph = mount({
      selected: { badges: { topLeft: badge('S') } },
      first: { badges: { topLeft: badge('1'), bottomRight: badge('x') } },
      second: { badges: { topLeft: badge('2'), bottomRight: null, bottomLeft: null } },
    })
    graph.states.set('second', { nodes: ['a'] })
    expect(texts(graph, 'a')).toEqual(['0:2', '1:3'])
    graph.states.set('first', { nodes: ['a'] })
    expect(texts(graph, 'a')).toEqual(['0:1', '1:3', '3:x'])
    graph.selection.set({ nodes: ['a'] })
    expect(texts(graph, 'a')).toEqual(['0:S', '1:3', '3:x'])
    graph.states.clear('first')
    expect(texts(graph, 'a')).toEqual(['0:S', '1:3'])
  })

  it('reads badges in a style for every kind and in the nodes of a style by kind', () => {
    const graph = mount({
      every: { opacity: 0.5, badges: { topLeft: badge('E') } },
      kinds: { nodes: { badges: { bottomRight: badge('K') } }, edges: { opacity: 0.2 } },
    })
    graph.states.set('every', { nodes: ['b'], edges: ['ab'] })
    graph.states.set('kinds', { nodes: ['b'] })
    expect(texts(graph, 'b')).toEqual(['0:E', '3:K'])
  })

  it('shows the badges of the states of a group, folded or unfolded', () => {
    const graph = mount({
      alert: { badges: { topLeft: badge('A') } },
      selected: { badges: { bottomRight: badge('S') } },
    })
    graph.states.set('alert', { nodes: ['g', 'c'] })
    expect(texts(graph, 'g')).toEqual(['0:A'])
    graph.groups.fold(['g'])
    dom.flushFrames()
    expect(texts(graph, 'g')).toEqual(['0:A'])
    graph.selection.set({ nodes: ['d'] })
    dom.flushFrames()
    expect(texts(graph, 'g')).toEqual(['0:A', '3:S'])
  })

  it('costs nothing while no state has badges', () => {
    const graph = mount({ near: { outline: 'red', others: { opacity: 0.2 } } })
    graph.states.set('near', { nodes: ['a', 'b'] })
    graph.selection.set({ nodes: ['a'] })
    const states = takeSnapshot(graph).states
    expect(states.nodeBadgeBits).toBe(0)
    expect(states.badgeVersion).toBe(0)
    expect(states.badgedNodes.size).toBe(0)
  })

  it('counts a node only when a state with badges joins or leaves its mask', () => {
    const graph = mount({ alert: { badges: { topLeft: badge('A') } }, near: { opacity: 0.5 } })
    const states = takeSnapshot(graph).states
    const before = states.badgeVersion
    graph.states.set('near', { nodes: ['a', 'b'] })
    expect(states.badgeVersion).toBe(before)
    graph.states.set('alert', { nodes: ['a'] })
    expect(states.badgeVersion).toBe(before + 1)
    expect([...states.badgedNodes]).toEqual([internalsOf(graph, 'test').indexOf('nodes', 'a')])
  })

  it('keeps the badges of a state when the definition is rebuilt the same', () => {
    const states: Styles = { alert: { badges: { topLeft: badge('A', { fill: 'red' }) } } }
    const graph = mount(states)
    graph.states.set('alert', { nodes: ['a'] })
    const buffers = takeSnapshot(graph).states
    const version = buffers.badgeStyleVersion
    graph.update({
      definition: defineGraph({
        marks: [nodes(items, { x: 'x', y: 'y', size: 40 })],
        states: { alert: { badges: { topLeft: badge('A', { fill: 'red' }) } } },
      }),
    })
    dom.flushFrames()
    expect(buffers.badgeStyleVersion).toBe(version)
    graph.update({
      definition: defineGraph({
        marks: [nodes(items, { x: 'x', y: 'y', size: 40 })],
        states: { alert: { badges: { topLeft: badge('B') } } },
      }),
    })
    dom.flushFrames()
    expect(buffers.badgeStyleVersion).toBe(version + 1)
    expect(texts(graph, 'a')).toEqual(['0:B'])
  })

  it('writes the badges of the states into the SVG, unless badges are left out', async () => {
    const graph = mount({ alert: { badges: { topLeft: badge('Alert') } } })
    expect(await exportSvg(graph)).not.toContain('>Alert</text>')
    graph.states.set('alert', { nodes: ['b'] })
    const svg = await exportSvg(graph)
    expect(svg).toContain('>Alert</text>')
    expect(svg).toContain('>own</text>')
    expect(await exportSvg(graph, { badges: false })).not.toContain('>Alert</text>')
  })

  it('reads the icons of the state badges for the SVG, and leaves hidden members out', async () => {
    const graph = mount({ alert: { badges: { topLeft: { image: 'bell.svg' } } } })
    graph.groups.fold(['g'])
    graph.states.set('alert', { nodes: ['c'] })
    const read: string[] = []
    const images = (src: string) => {
      read.push(src)
      return { href: src, width: 10, height: 10 }
    }
    expect(await exportSvg(graph, { images })).not.toContain('bell.svg')
    expect(read).toEqual([])
    graph.states.set('alert', { nodes: ['b'] })
    expect(await exportSvg(graph, { images })).toContain('bell.svg')
    expect(read).toEqual(['bell.svg'])
  })

  it('hands the badges of the states to the PNG renderer', async () => {
    const graph = mount({ alert: { badges: { topLeft: { image: 'bell.svg', text: 'A' } } } })
    graph.states.set('alert', { nodes: ['b'] })
    await exportPng(graph, { pixelRatio: 1 })
    const input = exported[0]
    if (!input) throw new Error('no PNG renderer')
    const index = internalsOf(graph, 'test').indexOf('nodes', 'b')
    const badges = input.states.nodeBadges(index, input.scene.nodes.badges[index] ?? null)
    expect(badges?.map((badge) => [badge.corner, badge.text, badge.image])).toEqual([
      [0, 'A', 'bell.svg'],
    ])
    expect(input.states.badgedNodes.has(index)).toBe(true)
  })
})

describe('badges in a state definition', () => {
  const marks = [nodes(items, { x: 'x', y: 'y' })]

  it('refuses badges on edges, shapes and others', () => {
    expect(() =>
      defineGraph({
        marks,
        // @ts-expect-error
        states: { lit: { edges: { badges: { topLeft: {} } } } },
      }),
    ).toThrow(TypeError)
    expect(() =>
      defineGraph({
        marks,
        // @ts-expect-error
        states: { lit: { shapes: { badges: { topLeft: {} } } } },
      }),
    ).toThrow(TypeError)
    expect(() =>
      defineGraph({
        marks,
        // @ts-expect-error
        states: { lit: { others: { badges: { topLeft: {} } } } },
      }),
    ).toThrow(TypeError)
    expect(() =>
      defineGraph({
        marks,
        // @ts-expect-error
        states: { lit: { nodes: { others: { badges: { topLeft: {} } } } } },
      }),
    ).toThrow(TypeError)
  })

  it('refuses an unknown corner, a badge that is not an object, and invalid sizes', () => {
    expect(() =>
      // @ts-expect-error
      defineGraph({ marks, states: { lit: { badges: { top: {} } } } }),
    ).toThrow(TypeError)
    expect(() =>
      // @ts-expect-error
      defineGraph({ marks, states: { lit: { badges: { topLeft: 'A' } } } }),
    ).toThrow(TypeError)
    expect(() =>
      defineGraph({ marks, states: { lit: { badges: { topLeft: { strokeWidth: -1 } } } } }),
    ).toThrow(RangeError)
    expect(() =>
      defineGraph({ marks, states: { lit: { badges: { topLeft: { minSize: Number.NaN } } } } }),
    ).toThrow(RangeError)
    expect(() =>
      defineGraph({
        marks,
        states: { lit: { badges: { topLeft: { image: { src: 'a.svg', scale: -2 } } } } },
      }),
    ).toThrow(RangeError)
  })

  it('freezes the badges of a state', () => {
    const definition = defineGraph({
      marks,
      states: { lit: { badges: { topLeft: { text: 'A', image: { src: 'a.svg' } } } } },
    })
    const style = (definition as unknown as { states: { lit: NodeStateStyle } }).states.lit
    expect(Object.isFrozen(style.badges)).toBe(true)
    expect(Object.isFrozen(style.badges?.topLeft)).toBe(true)
  })
})

describe('StateBuffers.nodeBadges', () => {
  it('returns the badges of the node itself while no state of its mask has badges', () => {
    const buffers = new StateBuffers()
    buffers.reserve(4, 0)
    const own = [{ ...ownBadge, corner: 1 }]
    buffers.setNode(0, 0b10)
    expect(buffers.nodeBadges(0, own)).toBe(own)
    buffers.setBadges(3, [{ ...ownBadge, text: 'S' }, undefined, undefined, undefined])
    expect(buffers.nodeBadges(0, own)).toBe(own)
    buffers.setNode(0, 0b1010)
    expect(buffers.nodeBadges(0, own)?.map((badge) => badge.text)).toEqual(['S', 'own'])
    expect([...buffers.badgedNodes]).toEqual([0])
    buffers.setBadges(3, null)
    expect(buffers.nodeBadgeBits).toBe(0)
    expect(buffers.badgedNodes.size).toBe(0)
    expect(buffers.nodeBadges(0, own)).toBe(own)
  })

  it('copies the badges of the states', () => {
    const buffers = new StateBuffers()
    buffers.reserve(2, 0)
    buffers.setBadges(4, [undefined, undefined, { ...ownBadge, corner: 2, text: 'C' }, undefined])
    buffers.setNode(1, 1 << 4)
    const copy = buffers.copy()
    buffers.setNode(1, 0)
    expect(copy.nodeBadges(1, null)?.map((badge) => badge.text)).toEqual(['C'])
    expect(copy.badgedNodes.has(1)).toBe(true)
  })
})

const ownBadge = {
  corner: 0,
  text: 'own',
  fill: 0,
  color: 0,
  ring: 0,
  ringWidth: 1.5,
  image: null,
  imageScale: 0.7,
  imageColor: 0,
  minSize: 10,
}
