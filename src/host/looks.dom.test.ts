import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { noColor } from '../core/columns'
import type { Scene } from '../core/scene'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { EdgeLook, Key, LooksInput, Mark, NodeLook } from '../types'
import { internalsOf } from './internals'
import { createGraphHost, type GraphInstance } from './mount-graph'

type Item = {
  id: string
  parent: string | null
  kind: string
  w: number
  box: boolean
  x: number
  y: number
}
type Link = { id: string; from: string; to: string; kind: string; w: number; ends: boolean }

const names = ['a', 'b', 'c'] as const
type Name = (typeof names)[number]
const groupIds = ['g0', 'g1']
const leafIds = ['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8']
const kinds = ['k0', 'k1']

function generator(seed: number) {
  let state = seed >>> 0 || 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4_294_967_296
  }
}

interface World {
  items: Item[]
  links: Link[]
  merge: boolean
}

function definitionOf(world: World) {
  return defineGraph({
    marks: [
      nodes(world.items, {
        x: 'x',
        y: 'y',
        parent: 'parent',
        color: 'kind',
        size: 'w',
        label: 'id',
        shape: (item) => (item.box ? 'box' : 'circle'),
        outline: (item) => (item.kind === 'k1' ? 'teal' : null),
        badges: { topRight: (item) => (item.w > 5 ? { text: 'w' } : null) },
      }),
      edges(world.links, {
        source: 'from',
        target: 'to',
        color: 'kind',
        width: 'w',
        label: 'id',
        ends: (world.links.some((link) => link.ends)
          ? { source: { color: 'orange' }, target: { width: 3 } }
          : undefined) as never,
        merge: world.merge ? { min: 2 } : undefined,
      }),
    ],
    scales: { color: { domain: kinds } },
    looks: [...names],
  })
}

function mount(world: World, folded: readonly Key[]) {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    { definition: definitionOf(world), ariaLabel: 'graph', initialFolded: folded },
    () => fakeRenderer(),
  ) as unknown as GraphInstance<string, Mark, Name>
  dom.flushFrames()
  return graph
}

let dom: FakeDom

type Mutable<T> = { -readonly [K in keyof T]: T[K] }

function nodeLook(random: () => number): NodeLook {
  const look: Mutable<NodeLook> = {}
  const roll = () => random() < 0.35
  if (roll()) look.fill = random() < 0.5 ? 'red' : 'navy'
  if (roll()) look.stroke = 'gold'
  if (roll()) look.strokeWidth = Math.floor(random() * 4)
  if (roll()) look.outline = random() < 0.3 ? null : 'purple'
  if (roll()) look.outlineWidth = 1 + Math.floor(random() * 3)
  if (roll()) look.opacity = random()
  if (roll()) look.size = 4 + Math.floor(random() * 30)
  if (roll()) look.shape = random() < 0.5 ? 'square' : 'triangle'
  if (roll()) look.image = random() < 0.5 ? null : { src: 'icon.svg', color: 'white' }
  if (roll()) {
    look.label =
      random() < 0.3
        ? null
        : {
            text: random() < 0.5 ? 'over' : undefined,
            secondary: random() < 0.5 ? 'second' : undefined,
            color: random() < 0.5 ? 'green' : undefined,
            size: random() < 0.5 ? 20 : undefined,
            weight: random() < 0.5 ? 'bold' : undefined,
            background: random() < 0.5 ? true : 'pink',
          }
  }
  if (roll()) {
    look.badges = {
      topRight: random() < 0.4 ? null : { text: 'L', fill: 'black' },
      bottomLeft: random() < 0.5 ? { text: '!' } : undefined,
    }
  }
  return look
}

function edgeLook(random: () => number): EdgeLook {
  const look: Mutable<EdgeLook> = {}
  const roll = () => random() < 0.35
  if (roll()) look.stroke = random() < 0.5 ? 'crimson' : 'olive'
  if (roll()) look.width = Math.floor(random() * 6)
  if (roll()) look.dash = random() < 0.5 ? 'dashed' : 'dotted'
  if (roll()) look.arrow = random() < 0.5 ? 'none' : 'both'
  if (roll()) look.opacity = random()
  if (roll()) look.flow = random() < 0.3 ? false : 30
  if (roll()) {
    look.label = random() < 0.3 ? null : { text: 'edge', color: 'blue', background: true }
  }
  return look
}

function lookInput(random: () => number): LooksInput {
  const input: { nodes?: unknown; edges?: unknown } = {}
  const pick = (list: readonly string[]) => list.filter(() => random() < 0.4)
  if (random() < 0.8) {
    const keys = pick([...groupIds, ...leafIds, 'ghost'])
    const roll = random()
    if (roll < 0.4) input.nodes = new Map(keys.map((key) => [key, nodeLook(random)]))
    else if (roll < 0.7) input.nodes = { keys, look: nodeLook(random) }
    else {
      const red = nodeLook(random)
      const blue = nodeLook(random)
      input.nodes = {
        keys,
        look: (item: { kind?: string }) =>
          item.kind === 'k0' ? red : item.kind === undefined ? null : blue,
      }
    }
  }
  if (random() < 0.8) {
    const keys = pick(['e0', 'e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7'])
    const roll = random()
    if (roll < 0.5) input.edges = new Map(keys.map((key) => [key, edgeLook(random)]))
    else if (roll < 0.75) input.edges = { keys, look: edgeLook(random) }
    else {
      const thin = edgeLook(random)
      input.edges = { keys, look: (link: Link) => (link.kind === 'k0' ? thin : null) }
    }
  }
  return input as LooksInput
}

function randomWorld(random: () => number): World {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T
  const items: Item[] = groupIds.map((id) => ({
    id,
    parent: null,
    kind: pick(kinds),
    w: 1,
    box: false,
    x: 0,
    y: 0,
  }))
  for (const [at, id] of leafIds.entries()) {
    items.push({
      id,
      parent: random() < 0.5 ? pick(groupIds) : null,
      kind: pick(kinds),
      w: Math.floor(random() * 10),
      box: random() < 0.25,
      x: at * 40,
      y: Math.floor(random() * 100),
    })
  }
  const links: Link[] = []
  const ends = random() < 0.5
  for (let at = 0; at < 8; at++) {
    links.push({
      id: `e${at}`,
      from: pick(leafIds),
      to: pick(leafIds),
      kind: pick(kinds),
      w: Math.floor(random() * 5),
      ends,
    })
  }
  return { items, links, merge: random() < 0.6 }
}

function changed(world: World, random: () => number): World {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T
  return {
    ...world,
    items: world.items.map((item) => {
      if (random() > 0.3 || groupIds.includes(item.id)) return item
      return {
        ...item,
        kind: pick(kinds),
        w: Math.floor(random() * 10),
        parent: random() < 0.5 ? pick(groupIds) : null,
      }
    }),
    links: world.links.map((link) =>
      random() < 0.3 ? { ...link, kind: pick(kinds), w: Math.floor(random() * 5) } : link,
    ),
  }
}

const nodeColumns = [
  'size',
  'shape',
  'width',
  'fitLabel',
  'fill',
  'stroke',
  'strokeWidth',
  'outline',
  'outlineWidth',
  'opacity',
  'label',
  'secondary',
  'labelBackground',
  'labelColor',
  'labelSize',
  'labelWeight',
  'image',
  'imageScale',
  'imageColor',
  'badges',
] as const

const edgeColumns = [
  'color',
  'width',
  'dash',
  'arrow',
  'opacity',
  'flow',
  'label',
  'labelBackground',
  'labelColor',
  'labelSize',
  'labelWeight',
] as const

function colorOf(scene: Scene, id: number): string {
  return id === noColor ? 'none' : (scene.palette.colors[id] ?? `?${id}`)
}

function read(scene: Scene, column: unknown, index: number): unknown {
  if (column instanceof Uint32Array) return colorOf(scene, column[index] ?? noColor)
  if (ArrayBuffer.isView(column)) return (column as Float32Array)[index]
  const value = (column as unknown[])[index]
  if (Array.isArray(value)) {
    return value.map((badge) => ({
      ...badge,
      fill: colorOf(scene, badge.fill),
      color: colorOf(scene, badge.color),
      ring: colorOf(scene, badge.ring),
      imageColor: colorOf(scene, badge.imageColor),
    }))
  }
  return value
}

function columnsOf(graph: GraphInstance<string, Mark, Name>) {
  const internals = internalsOf(graph, 'test')
  const scene = internals.scene
  const out: Record<string, unknown> = {}
  for (const key of [...groupIds, ...leafIds]) {
    const index = internals.record('nodes', key)?.index ?? -1
    if (index < 0 || scene.nodes.alive[index] !== 1) {
      out[key] = null
      continue
    }
    const row: Record<string, unknown> = {}
    for (const name of nodeColumns) row[name] = read(scene, scene.nodes[name], index)
    out[key] = row
  }
  for (let at = 0; at < 8; at++) {
    const key = `e${at}`
    const index = internals.indexOf('edges', key)
    if (index < 0 || scene.edges.alive[index] !== 1) {
      out[key] = null
      continue
    }
    const row: Record<string, unknown> = {}
    for (const name of edgeColumns) row[name] = read(scene, scene.edges[name], index)
    const ends = scene.edges.ends
    if (ends && ends.styled[index] === 1) {
      row['ends'] = [0, 1].map((end) => ({
        color: colorOf(scene, ends.color[index * 2 + end] ?? noColor),
        width: ends.width[index * 2 + end],
        dash: ends.dash[index * 2 + end],
      }))
    }
    out[key] = row
  }
  out['flowCount'] = scene.edges.flowCount
  return out
}

function usesOf(graph: GraphInstance<string, Mark, Name>): Record<string, number> {
  const palette = internalsOf(graph, 'test').scene.palette
  const uses: Record<string, number> = {}
  for (const [id, color] of palette.colors.entries()) {
    const count = palette.uses(id)
    if (count === -1) uses[color] = -1
    else if (count !== 0) uses[color] = (uses[color] ?? 0) + count
  }
  return uses
}

describe('looks', () => {
  beforeEach(() => {
    dom = installDom()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
    dom.restore()
  })

  for (let block = 0; block < 6; block++) {
    it(`matches a graph mounted with the same looks, seeds ${block * 10 + 1} to ${block * 10 + 10}`, () => {
      let restyled = 0
      for (let seed = block * 10 + 1; seed <= block * 10 + 10; seed++) {
        const random = generator(seed)
        let world = randomWorld(random)
        let folded = new Set<Key>(groupIds.filter(() => random() < 0.3))
        const graph = mount(world, [...folded])
        const given = new Map<Name, LooksInput>()
        for (let step = 0; step < 14; step++) {
          const roll = random()
          const name = names[Math.floor(random() * names.length)] as Name
          if (roll < 0.45) {
            const input = lookInput(random)
            given.set(name, input)
            graph.looks.set(name, input)
          } else if (roll < 0.55) {
            given.delete(name)
            graph.looks.clear(name)
          } else if (roll < 0.75) {
            world = changed(world, random)
            graph.update({ definition: definitionOf(world) as never })
          } else if (roll < 0.9) {
            const group = groupIds[Math.floor(random() * groupIds.length)] as string
            if (folded.has(group)) {
              folded.delete(group)
              graph.groups.unfold([group])
            } else {
              folded.add(group)
              graph.groups.fold([group])
            }
          } else {
            const input = given.get(name)
            if (input) graph.looks.set(name, { ...input })
          }
          if (random() < 0.6) dom.flushFrames()
        }
        dom.flushFrames()
        folded = new Set(graph.groups.folded())
        const fresh = mount(world, [...folded])
        for (const [name, input] of given) fresh.looks.set(name, input)
        dom.flushFrames()
        expect(columnsOf(graph), `seed ${seed}`).toEqual(columnsOf(fresh))
        expect(usesOf(graph), `seed ${seed}`).toEqual(usesOf(fresh))
        graph.looks.clear()
        dom.flushFrames()
        const plain = mount(world, [...folded])
        if (JSON.stringify(columnsOf(fresh)) !== JSON.stringify(columnsOf(plain))) restyled++
        expect(columnsOf(graph), `seed ${seed} cleared`).toEqual(columnsOf(plain))
        expect(usesOf(graph), `seed ${seed} cleared`).toEqual(usesOf(plain))
        graph.destroy()
        fresh.destroy()
        plain.destroy()
      }
      expect(restyled).toBeGreaterThan(5)
    })
  }
})
