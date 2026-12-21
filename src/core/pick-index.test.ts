import { describe, expect, it } from 'vitest'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { resolvedOf } from '../resolved-definition'
import type { NodeOptions } from '../types'
import { containerShape } from './columns'
import { loopCurve, loopMinimum, loopReach, pointOnCubic } from './edge-curve'
import { geoToWorld } from './geo'
import { geodesicPoint } from './geo-arc'
import { createGraphModel } from './graph-model'
import { PickIndex, type PickSource } from './pick-index'
import { Positions, placeNodes } from './positions'
import { createScene } from './scene'
import { sightOf } from './visibility'

type Item = { id: string; x: number; y: number; size?: number }
type Link = { id: string; from: string; to: string }

function setup(items: Item[], links: Link[], options: NodeOptions<Item> = {}) {
  const model = createGraphModel()
  const scene = createScene()
  const positions = new Positions()
  const definition = defineGraph({
    marks: [
      edges(links, { source: 'from', target: 'to' }),
      nodes(items, { x: 'x', y: 'y', ...options }),
    ],
    scales: { size: (value) => value },
  })
  model.setMarks(definition.marks)
  scene.setDefinition(resolvedOf(definition))
  const changes = model.flush()
  scene.apply(model, changes)
  placeNodes(model, positions, changes)
  const source: PickSource = {
    nodes: scene.nodes,
    edges: scene.edges,
    positions,
    order: (_kind, index) => index,
  }
  const index = new PickIndex()
  index.build(source)
  const keyOf = (hit: ReturnType<PickIndex['pick']>) =>
    hit === null
      ? null
      : hit.kind === 'node'
        ? scene.nodes.keys[hit.index]
        : scene.edges.keys[hit.index]
  return {
    pick: (x: number, y: number, zoom = 1) => keyOf(index.pick(source, x, y, sightOf(zoom), 4)),
    scene,
    nodeIndex: (key: string) => model.node(key)?.index ?? -1,
  }
}

describe('PickIndex', () => {
  it('picks parallel edges along their curve and loops around their node', () => {
    const { pick } = setup(
      [
        { id: 'a', x: 0, y: 0 },
        { id: 'b', x: 200, y: 0 },
      ],
      [
        { id: 'ab', from: 'a', to: 'b' },
        { id: 'ba', from: 'b', to: 'a' },
        { id: 'aa', from: 'a', to: 'a' },
      ],
    )
    expect(pick(100, -12)).toBe('ab')
    expect(pick(100, 12)).toBe('ba')
    expect(pick(100, 0)).toBeNull()
    expect(pick(14.1, -14.1)).toBe('aa')
    expect(pick(40, -40)).toBeNull()
  })

  it('stops an edge at the border of a container it ends on, straight or curved', () => {
    const { pick, scene, nodeIndex } = setup(
      [
        { id: 'g', x: 0, y: 0 },
        { id: 'b', x: 200, y: 0 },
      ],
      [
        { id: 'gb', from: 'g', to: 'b' },
        { id: 'bg', from: 'b', to: 'g' },
      ],
    )
    expect(pick(30, -8)).toBe('gb')
    const g = nodeIndex('g')
    scene.nodes.shape[g] = containerShape
    const boxes = new Float32Array(scene.nodes.capacity * 4)
    boxes.set([60, 40, 8], g * 4)
    scene.nodes.containerBoxes = boxes
    expect(pick(30, -8)).toBeNull()
    expect(pick(30, 8)).toBeNull()
    expect(pick(100, -10)).toBe('gb')
    expect(pick(100, 10)).toBe('bg')
  })

  const items: Item[] = [
    { id: 'a', x: 0, y: 0 },
    { id: 'b', x: 200, y: 0 },
    { id: 'c', x: 5, y: 0 },
  ]
  const links: Link[] = [{ id: 'ab', from: 'a', to: 'b' }]

  it('picks great circle edges along their path, on both sides of the antimeridian', () => {
    const model = createGraphModel()
    const scene = createScene()
    const positions = new Positions()
    const places = [
      { id: 'london', ...geoToWorld({ longitude: -0.13, latitude: 51.51 }) },
      { id: 'new-york', ...geoToWorld({ longitude: -74, latitude: 40.71 }) },
      { id: 'tokyo', ...geoToWorld({ longitude: 139.69, latitude: 35.69 }) },
      { id: 'san-francisco', ...geoToWorld({ longitude: -122.42, latitude: 37.77 }) },
    ]
    const definition = defineGraph({
      marks: [
        edges<Link>(
          [
            { id: 'atlantic', from: 'london', to: 'new-york' },
            { id: 'pacific', from: 'tokyo', to: 'san-francisco' },
          ],
          { source: 'from', target: 'to', geodesic: true },
        ),
        nodes(places, { x: 'x', y: 'y', size: () => 1 }),
      ],
    })
    model.setMarks(definition.marks)
    scene.setDefinition(resolvedOf(definition))
    const changes = model.flush()
    scene.apply(model, changes)
    placeNodes(model, positions, changes)
    const source: PickSource = {
      nodes: scene.nodes,
      edges: scene.edges,
      positions,
      order: (_kind, index) => index,
    }
    const index = new PickIndex()
    index.build(source)
    const pick = (point: { x: number; y: number }) => {
      const hit = index.pick(source, point.x, point.y, sightOf(64), 4)
      return hit?.kind === 'edge' ? scene.edges.keys[hit.index] : null
    }
    const atlantic = geoToWorld({ longitude: -41.29, latitude: 52.37 })
    expect(pick(atlantic)).toBe('atlantic')
    const chord = geoToWorld({ longitude: -41.29, latitude: 46.5 })
    expect(pick(chord)).toBeNull()
    const west = geodesicPoint(
      places[2]?.x ?? 0,
      places[2]?.y ?? 0,
      places[3]?.x ?? 0,
      places[3]?.y ?? 0,
      0.3,
      { x: 0, y: 0 },
    )
    const east = geodesicPoint(
      places[2]?.x ?? 0,
      places[2]?.y ?? 0,
      places[3]?.x ?? 0,
      places[3]?.y ?? 0,
      0.8,
      { x: 0, y: 0 },
    )
    expect(west.x).toBeLessThan(512)
    expect(east.x).toBeGreaterThan(512)
    expect(pick(west)).toBe('pacific')
    expect(pick({ x: east.x - 512, y: east.y })).toBe('pacific')
  })

  it('finds the topmost node under a point', () => {
    const { pick } = setup(items, links)
    expect(pick(3, 0)).toBe('c')
    expect(pick(198, 2)).toBe('b')
  })

  it('finds an edge between its endpoints within the tolerance', () => {
    const { pick } = setup(items, links)
    expect(pick(100, 3)).toBe('ab')
    expect(pick(100, 12)).toBeNull()
    expect(pick(100, 12, 0.25)).toBe('ab')
  })

  it('misses empty space', () => {
    const { pick } = setup(items, links)
    expect(pick(-500, -500)).toBeNull()
  })

  it('refreshes only what changed and picks like a full build', () => {
    const model = createGraphModel()
    const scene = createScene()
    const positions = new Positions()
    const source: PickSource = {
      nodes: scene.nodes,
      edges: scene.edges,
      positions,
      order: (_kind, index) => index,
    }
    const grid = (count: number): Item[] =>
      Array.from({ length: count }, (_, i) => ({
        id: `n${i}`,
        x: (i % 10) * 50,
        y: Math.floor(i / 10) * 50,
      }))
    const apply = (items: Item[], links: Link[]) => {
      const definition = defineGraph({
        marks: [edges(links, { source: 'from', target: 'to' }), nodes(items, { x: 'x', y: 'y' })],
      })
      model.setMarks(definition.marks)
      scene.setDefinition(resolvedOf(definition))
      const changes = model.flush()
      scene.apply(model, changes)
      const moves = placeNodes(model, positions, changes)
      moves.indices.forEach((index, i) => {
        positions.set(index, moves.to[i * 2] ?? 0, moves.to[i * 2 + 1] ?? 0)
      })
    }
    const before = grid(100)
    apply(before, [{ id: 'e', from: 'n0', to: 'n1' }])
    const index = new PickIndex()
    index.build(source)

    const after = [
      ...before.slice(2).map((node) => (node.id === 'n55' ? { ...node, x: 1000, y: 1000 } : node)),
      { id: 'x', x: 225, y: 225 },
    ]
    apply(after, [
      { id: 'f', from: 'n55', to: 'n56' },
      { id: 'g', from: 'x', to: 'x' },
    ])
    index.refresh(source)
    const fresh = new PickIndex()
    fresh.build(source)
    const keyOf = (hit: ReturnType<PickIndex['pick']>) =>
      hit === null
        ? null
        : hit.kind === 'node'
          ? scene.nodes.keys[hit.index]
          : scene.edges.keys[hit.index]
    const probes = [
      [0, 0],
      [25, 0],
      [225, 225],
      [250, 250],
      [1000, 1000],
      [800, 786],
      [300, 250],
      [234, 216],
    ] as const
    for (const [x, y] of probes) {
      expect(keyOf(index.pick(source, x, y, sightOf(1), 4))).toBe(
        keyOf(fresh.pick(source, x, y, sightOf(1), 4)),
      )
    }
    expect(keyOf(index.pick(source, 1000, 1000, sightOf(1), 4))).toBe('n55')
    expect(keyOf(index.pick(source, 225, 225, sightOf(1), 4))).toBe('x')
    expect(keyOf(index.pick(source, 0, 0, sightOf(1), 4))).toBeNull()
    expect(keyOf(index.pick(source, 800, 786, sightOf(1), 4))).toBe('f')
  })

  it('picks long edges like a scan of every edge', () => {
    const side = 60
    const grid: Item[] = Array.from({ length: side * side }, (_, i) => ({
      id: `n${i}`,
      x: (i % side) * 10,
      y: Math.floor(i / side) * 10,
      size: 0.5,
    }))
    const long: Link[] = Array.from({ length: 3000 }, (_, i) => ({
      id: `e${i}`,
      from: `n${((i * 7919) % side) * side + (i % 6)}`,
      to: `n${((i * 104729 + 17) % side) * side + side - 1 - (i % 6)}`,
    })).filter(
      (each, at, all) =>
        all.findIndex((other) => other.from === each.from && other.to === each.to) === at,
    )
    const { pick } = setup(grid, long, { size: 'size' })
    const at = new Map(grid.map((node) => [node.id, node]))
    let state = 9
    const next = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0
      return state / 4294967296
    }
    let hits = 0
    for (let probe = 0; probe < 600; probe++) {
      const x = 5 + next() * 580
      const y = 5 + next() * 580
      let best: string | null = null
      let bestDistance = Number.POSITIVE_INFINITY
      long.forEach((each, order) => {
        const a = at.get(each.from)
        const b = at.get(each.to)
        if (!a || !b) return
        const dx = b.x - a.x
        const dy = b.y - a.y
        const length = Math.hypot(dx, dy)
        const along = ((x - a.x) * dx + (y - a.y) * dy) / length
        if (along < 2 || along > length - 2) return
        const distance = Math.abs((x - a.x) * dy - (y - a.y) * dx) / length
        if (distance > 4.75 || distance > bestDistance) return
        if (distance < bestDistance || order > long.findIndex((e) => e.id === best)) {
          best = each.id
          bestDistance = distance
        }
      })
      const near = grid.some((node) => Math.hypot(node.x - x, node.y - y) < 3)
      if (near) continue
      expect(pick(x, y)).toBe(best)
      if (best) hits++
    }
    expect(hits).toBeGreaterThan(100)
  })

  it('sizes screen-unit nodes by the zoom', () => {
    const { pick } = setup([{ id: 'a', x: 0, y: 0 }], [], { units: 'screen' })
    expect(pick(20, 0, 1)).toBeNull()
    expect(pick(3, 0, 2)).toBe('a')
    expect(pick(6, 0, 2)).toBeNull()
    expect(pick(30, 0, 0.25)).toBe('a')
    expect(pick(40, 0, 0.25)).toBeNull()
  })

  it('picks squares and diamonds by their drawn shape and outline', () => {
    const shaped: Item[] = [
      { id: 'diamond', x: 0, y: 0, size: 44 },
      { id: 'square', x: 200, y: 0, size: 30 },
      { id: 'ringed', x: 0, y: 200, size: 30 },
      { id: 'far', x: 400, y: 200, size: 10 },
    ]
    const shapes: Record<string, 'diamond' | 'square'> = {
      diamond: 'diamond',
      square: 'square',
      ringed: 'square',
    }
    const { pick } = setup(shaped, [{ id: 'link', from: 'square', to: 'far' }], {
      size: 'size',
      shape: (item) => shapes[item.id] ?? 'circle',
      outline: (item) => (item.id === 'ringed' ? '#000' : null),
      outlineWidth: 4,
    })
    expect(pick(23, 0)).toBe('diamond')
    expect(pick(0, -26.2)).toBe('diamond')
    expect(pick(27.5, 0)).toBeNull()
    expect(pick(16, 16)).toBeNull()
    expect(pick(213, 13)).toBe('square')
    expect(pick(215, 15)).toBe('link')
    expect(pick(200, 14)).toBeNull()
    expect(pick(15, 215)).toBe('ringed')
    expect(pick(18, 218)).toBeNull()
  })

  it('picks a triangle by its drawn shape, and an edge past its sides', () => {
    const { pick } = setup(
      [
        { id: 'triangle', x: 0, y: 0, size: 40 },
        { id: 'under', x: 0, y: 200, size: 10 },
        { id: 'over', x: 0, y: -200, size: 10 },
      ],
      [
        { id: 'down', from: 'triangle', to: 'under' },
        { id: 'up', from: 'over', to: 'triangle' },
      ],
      { size: 'size', shape: (item) => (item.id === 'triangle' ? 'triangle' : 'circle') },
    )
    expect(pick(0, -29)).toBe('triangle')
    expect(pick(0, -34)).toBe('up')
    expect(pick(24, 14)).toBe('triangle')
    expect(pick(18, -10)).toBeNull()
    expect(pick(0, 14)).toBe('triangle')
    expect(pick(0, 17)).toBe('down')
  })

  it('reaches the tip of a large diamond from a neighboring cell', () => {
    const row: Item[] = Array.from({ length: 21 }, (_, i) => ({
      id: `n${i}`,
      x: -100 + i * 10,
      y: 500,
      size: 2,
    }))
    const { pick } = setup([...row, { id: 'diamond', x: 33, y: 0, size: 44 }], [], {
      size: 'size',
      shape: (item) => (item.id === 'diamond' ? 'diamond' : 'circle'),
    })
    expect(pick(59, 0)).toBe('diamond')
    expect(pick(7, 0)).toBe('diamond')
  })

  it('reports the end of the edge under the point, along its visible length', () => {
    const model = createGraphModel()
    const scene = createScene()
    const positions = new Positions()
    const definition = defineGraph({
      marks: [
        edges<Link>(
          [
            { id: 'ab', from: 'a', to: 'b' },
            { id: 'cd', from: 'c', to: 'd' },
            { id: 'cc', from: 'c', to: 'c' },
          ],
          {
            source: 'from',
            target: 'to',
            ends: { split: (link) => (link.id === 'cd' ? 0.2 : 0.5) },
          },
        ),
        nodes<Item>(
          [
            { id: 'a', x: 0, y: 0, size: 20 },
            { id: 'b', x: 200, y: 0, size: 60 },
            { id: 'c', x: 0, y: 100, size: 20 },
            { id: 'd', x: 200, y: 100, size: 20 },
          ],
          { x: 'x', y: 'y', size: 'size' },
        ),
      ],
      scales: { size: (value) => value },
    })
    model.setMarks(definition.marks)
    scene.setDefinition(resolvedOf(definition))
    const changes = model.flush()
    scene.apply(model, changes)
    placeNodes(model, positions, changes)
    const source: PickSource = {
      nodes: scene.nodes,
      edges: scene.edges,
      positions,
      order: (_kind, index) => index,
    }
    const index = new PickIndex()
    index.build(source)
    const end = (x: number, y: number) => {
      const hit = index.pick(source, x, y, sightOf(1), 4)
      return hit?.kind === 'edge' ? `${scene.edges.keys[hit.index]}:${hit.end}` : null
    }
    expect(end(80, 0)).toBe('ab:source')
    expect(end(95, 0)).toBe('ab:target')
    expect(end(40, 100)).toBe('cd:source')
    expect(end(60, 100)).toBe('cd:target')
    const loop = loopCurve(0, 100, loopReach(10, 0, loopMinimum))
    const first = pointOnCubic(loop, 0.3)
    const last = pointOnCubic(loop, 0.7)
    expect(end(first.x, first.y)).toBe('cc:source')
    expect(end(last.x, last.y)).toBe('cc:target')
  })

  it('picks a box over its whole width, and edges and loops from its border', () => {
    const { pick } = setup(
      [
        { id: 'a', x: 0, y: 0, size: 20 },
        { id: 'b', x: 300, y: 0, size: 20 },
      ],
      [
        { id: 'ab', from: 'a', to: 'b' },
        { id: 'aa', from: 'a', to: 'a' },
      ],
      { size: 'size', shape: 'box', width: 160, cornerRadius: 0 },
    )
    expect(pick(75, 0)).toBe('a')
    expect(pick(75, 9)).toBe('a')
    expect(pick(75, 13)).toBeNull()
    expect(pick(0, -12)).toBeNull()
    expect(pick(95, 0)).toBe('ab')
    expect(pick(150, 0)).toBe('ab')
    const loop = loopCurve(70, 0, loopReach(10, 0, loopMinimum))
    const apex = pointOnCubic(loop, 0.5)
    expect(pick(apex.x, apex.y)).toBe('aa')
    expect(pick(apex.x - 70, apex.y)).toBeNull()
  })
})

describe('PickIndex with sizes out of range', () => {
  it('still picks every node when a size or a width is not finite', () => {
    const model = createGraphModel()
    const scene = createScene()
    const positions = new Positions()
    const items: Item[] = [
      { id: 'a', x: -100, y: 0 },
      { id: 'b', x: 0, y: 200 },
      { id: 'c', x: 100, y: 0 },
    ]
    const definition = defineGraph({
      marks: [
        edges<Link>([{ id: 'ab', from: 'a', to: 'b' }], { source: 'from', target: 'to' }),
        nodes(items, { x: 'x', y: 'y' }),
      ],
    })
    model.setMarks(definition.marks)
    scene.setDefinition(resolvedOf(definition))
    const changes = model.flush()
    scene.apply(model, changes)
    placeNodes(model, positions, changes)
    scene.nodes.size[model.node('a')?.index ?? -1] = Number.NaN
    scene.nodes.size[model.node('b')?.index ?? -1] = Number.POSITIVE_INFINITY
    scene.edges.width[model.edge('ab')?.index ?? -1] = Number.NaN
    const source: PickSource = {
      nodes: scene.nodes,
      edges: scene.edges,
      positions,
      order: (_kind, index) => index,
    }
    const index = new PickIndex()
    index.build(source)
    const hit = index.pick(source, 100, 0, sightOf(1), 4)
    expect(hit?.kind === 'node' ? scene.nodes.keys[hit.index] : null).toBe('c')
  })
})
