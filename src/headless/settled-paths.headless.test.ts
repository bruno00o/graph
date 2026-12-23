import { describe, expect, it } from 'vitest'
import { densityBundling } from '../bundling'
import { raw } from '../core/raw'
import { defineGraph } from '../define-graph'
import { exportSvg } from '../export'
import type { GraphCore } from '../host/graph-instance'
import { hull } from '../hulls'
import { edges, nodes } from '../marks'
import { orthogonalRouting } from '../routing'
import { createGraph } from './index'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly size?: number
  readonly time?: number
  readonly parent?: string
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
  { id: 'c', x: 0, y: 200 },
  { id: 'd', x: 400, y: 200 },
  { id: 'e', x: 200, y: -100 },
  { id: 'f', x: 200, y: 300 },
  { id: 'wall', x: 200, y: 100, size: 90, time: 5 },
  { id: 'late', x: 100, y: 100, size: 40, time: 5 },
  { id: 'box', x: 300, y: 60 },
  { id: 'low', x: 290, y: 40, parent: 'box' },
  { id: 'high', x: 330, y: 70, parent: 'box' },
]

const links: Link[] = [
  { id: 'ad', from: 'a', to: 'd' },
  { id: 'bc', from: 'b', to: 'c' },
  { id: 'ef', from: 'e', to: 'f' },
  { id: 'cd', from: 'c', to: 'd' },
  { id: 'cl', from: 'c', to: 'low' },
  { id: 'ch', from: 'c', to: 'high' },
]

const carried: Link[] = [{ id: 'over', from: 'a', to: 'f', over: ['ad', 'ef'] }]

const drawings = {
  routing: { routing: orthogonalRouting() },
  bundling: { bundling: densityBundling() },
  bridges: { bridges: true },
  'routing with bridges': { routing: orthogonalRouting(), bridges: true },
  'followed edges': {},
  hulls: { hulls: [hull({ nodes: ['a', 'b', 'e'] })] },
} as const

type Drawing = keyof typeof drawings

function spots(name: string, drawn: readonly Item[]) {
  return nodes<Item>(drawn, {
    name,
    layer: name,
    x: 'x',
    y: 'y',
    size: raw((item: Item) => item.size ?? 20),
    units: name === 'walls' ? 'screen' : 'world',
    parent: 'parent',
    time: 'time',
  } as never)
}

function definition(drawing: Drawing, given: readonly Item[] = items, drawn = links) {
  return defineGraph({
    marks: [
      edges<Link>(drawn, { name: 'links', source: 'from', target: 'to' }),
      edges<Link>(drawing === 'followed edges' ? carried : [], {
        name: 'carried',
        source: 'from',
        target: 'to',
        follow: 'over',
      }),
      spots(
        'spots',
        given.filter((item) => item.size === undefined),
      ),
      spots(
        'walls',
        given.filter((item) => item.size !== undefined),
      ),
    ],
    states: { gone: { hide: true } },
    ...drawings[drawing],
  } as never)
}

const moved = items.map((item) => (item.id === 'd' ? { ...item, x: 500, y: -150 } : item))
const grown = items.map((item) => (item.id === 'wall' ? { ...item, size: 160 } : item))
const grouped = items.map((item) =>
  item.id === 'wall' || item.id === 'late' ? { ...item, parent: 'e' } : item,
)

const changes: Record<string, (graph: GraphCore, drawing: Drawing) => void> = {
  'positions.set': (graph) => graph.positions.set([['d', { x: 500, y: -150 }]]),
  'positions.reset': (graph) => graph.positions.reset(),
  'new positions in the data': (graph, drawing) =>
    graph.update({ definition: definition(drawing, moved) }),
  'new sizes': (graph, drawing) => graph.update({ definition: definition(drawing, grown) }),
  'a new edge': (graph, drawing) =>
    graph.update({
      definition: definition(drawing, items, [...links, { id: 'af', from: 'a', to: 'f' }]),
    }),
  'a hidden node': (graph) => graph.states.set('gone', { nodes: ['wall', 'e'] }),
  'a hidden layer': (graph) => graph.layers.set(['walls']),
  'a time window': (graph) => graph.time.set({ start: 0, end: 1 }),
  'a folded group': (graph) => graph.groups.fold(['box']),
  'a new zoom': (graph) => graph.view.set({ x: 200, y: 100, zoom: 0.4 }),
  'new groups': (graph, drawing) => graph.update({ definition: definition(drawing, grouped) }),
}

const cases = (Object.keys(drawings) as Drawing[]).flatMap((drawing) =>
  Object.keys(changes).map((change) => ({ drawing, change })),
)

function draw(graph: GraphCore): Promise<string> {
  return exportSvg(graph, { region: 'view' })
}

describe('settled after a change', () => {
  it.each(cases)('waits for $drawing after $change', async ({ drawing, change }) => {
    const graph = createGraph({
      definition: definition(drawing),
      initialView: { x: 200, y: 100, zoom: 1 },
    }) as GraphCore
    await graph.settled()
    if (change === 'positions.reset') {
      graph.positions.set([['d', { x: 500, y: -150 }]])
      await graph.settled()
      await new Promise((resolve) => setTimeout(resolve, 20))
      await graph.settled()
    }
    changes[change]?.(graph, drawing)
    await graph.settled()
    const first = await draw(graph)
    await new Promise((resolve) => setTimeout(resolve, 30))
    await graph.settled()
    expect(first === (await draw(graph))).toBe(true)
    graph.destroy()
  })

  it('ends after a node in a group moved under a followed edge', async () => {
    const graph = createGraph({ definition: definition('followed edges') }) as GraphCore
    await graph.settled()
    graph.positions.set([['low', { x: 500, y: 300 }]])
    await new Promise((resolve) => setTimeout(resolve, 30))
    await expect(graph.settled()).resolves.toBeUndefined()
    graph.destroy()
  })
})
