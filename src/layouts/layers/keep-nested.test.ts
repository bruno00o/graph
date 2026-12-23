import { describe, expect, it } from 'vitest'
import { boxesOf, collisions } from '../../testing/groups'
import type { Key, LayoutGraph } from '../../types'
import { type LayersDirection, type LayersOptions, layers } from './index'

const { NaN: nowhere } = Number
const directions: readonly LayersDirection[] = ['down', 'up', 'right', 'left']
const keep: LayersOptions = { keepPositions: true }

interface World {
  readonly parent: number[]
  readonly group: boolean[]
  readonly edges: [number, number][]
  readonly open: Set<number>
}

interface Drawing {
  readonly graph: LayoutGraph
  readonly xy: Float32Array
}

interface Setting {
  readonly label?: number
  readonly round?: boolean
  readonly fixed?: readonly number[]
}

function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function worldOf(groups: number, leaves: number, next: () => number): World {
  const parent = Array.from({ length: groups }, (_, group) =>
    group > 1 && next() < 0.4 ? Math.floor(next() * 2) : -1,
  )
  const world: World = {
    parent,
    group: parent.map(() => true),
    edges: [],
    open: new Set(),
  }
  for (let leaf = 0; leaf < leaves; leaf++) {
    const home = leaf < groups ? leaf : next() < 0.15 ? -1 : Math.floor(next() * groups)
    const index = add(world, home)
    if (leaf === 0) continue
    world.edges.push([groups + Math.floor(next() * leaf), index])
    if (next() < 0.2) world.edges.push([groups + Math.floor(next() * leaf), index])
  }
  return world
}

function add(world: World, home: number, group = false): number {
  world.parent.push(home)
  world.group.push(group)
  return world.parent.length - 1
}

function shownAs(world: World, index: number): number {
  let shown = index
  for (let at = world.parent[index] ?? -1; at >= 0; at = world.parent[at] ?? -1) {
    if (!world.open.has(at)) shown = at
  }
  return shown
}

function graphOf(world: World, before: Drawing | null, setting: Setting = {}): LayoutGraph {
  const capacity = world.parent.length
  const alive = Uint8Array.from(world.parent, (_, index) =>
    shownAs(world, index) === index && !world.open.has(index) ? 1 : 0,
  )
  const depth = (index: number): number => {
    const above = world.parent[index] ?? -1
    return above < 0 ? 0 : depth(above) + 1
  }
  const order = [...world.open]
    .filter((group) => shownAs(world, group) === group)
    .sort((a, b) => depth(a) - depth(b) || a - b)
  const edges = new Map<string, readonly [number, number]>()
  for (const [from, to] of world.edges) {
    const pair = [shownAs(world, from), shownAs(world, to)] as const
    if (pair[0] !== pair[1]) edges.set(pair.join(), pair)
  }
  const xy = new Float32Array(capacity * 2)
  const placed = new Float32Array(capacity * 2).fill(nowhere)
  if (before) {
    const boxes = boxesOf(before.graph, before.xy)
    for (let index = 0; index < before.graph.capacity; index++) {
      const box = boxes.get(index)
      if (before.graph.alive[index] === 1) {
        placed.set(before.xy.subarray(index * 2, index * 2 + 2), index * 2)
      } else if (box) {
        placed.set([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], index * 2)
      }
    }
    xy.set(placed.map((value) => (Number.isNaN(value) ? 0 : value)))
  }
  const labelSpace = new Float32Array(capacity * 4)
  for (const group of order) labelSpace[group * 4] = setting.label ?? 0
  return {
    capacity,
    alive,
    movable: alive.map((value, index) => (setting.fixed?.includes(index) ? 0 : value)),
    xy,
    radius: new Float32Array(capacity).fill(6),
    edges: Uint32Array.from([...edges.values()].flat()),
    groups: {
      order: Uint32Array.from(order),
      parent: Int32Array.from(world.parent),
      padding: new Float32Array(capacity).fill(10),
      circle: new Uint8Array(capacity).fill(setting.round ? 1 : 0),
      labelSpace,
    },
    keys: Array.from({ length: capacity }, (_, index): Key => `n${index}`),
    datum: (index) => ({ tier: index % 4 }),
    ...(before ? { placed } : {}),
  }
}

async function draw(
  world: World,
  before: Drawing | null,
  options: LayersOptions,
  setting?: Setting,
): Promise<Drawing> {
  const graph = graphOf(world, before, setting)
  const xy = await new Promise<Float32Array>((resolve, reject) =>
    layers(options).start(graph, { progress: () => {}, end: resolve, fail: reject }),
  )
  return { graph, xy }
}

function nodesOf({ graph, xy }: Drawing): (readonly [number, number])[] {
  return Array.from(graph.alive.keys())
    .filter((index) => graph.alive[index] === 1)
    .map((index) => [xy[index * 2] ?? 0, xy[index * 2 + 1] ?? 0])
}

function movedOf(before: Drawing, after: Drawing): number {
  let moved = 0
  for (let index = 0; index < before.graph.capacity; index++) {
    if (before.graph.alive[index] !== 1 || after.graph.alive[index] !== 1) continue
    const dx = (after.xy[index * 2] ?? 0) - (before.xy[index * 2] ?? 0)
    const dy = (after.xy[index * 2 + 1] ?? 0) - (before.xy[index * 2 + 1] ?? 0)
    if (Math.hypot(dx, dy) > 12) moved++
  }
  return moved
}

function backward({ graph, xy }: Drawing, direction: LayersDirection): number {
  const axis = direction === 'down' || direction === 'up' ? 1 : 0
  const sign = direction === 'down' || direction === 'right' ? 1 : -1
  let count = 0
  for (let at = 0; at < graph.edges.length; at += 2) {
    const from = xy[(graph.edges[at] ?? 0) * 2 + axis] ?? 0
    const to = xy[(graph.edges[at + 1] ?? 0) * 2 + axis] ?? 0
    if ((to - from) * sign <= 0) count++
  }
  return count
}

function unfoldAll(world: World): void {
  world.group.forEach((group, index) => {
    if (group) world.open.add(index)
  })
}

function foldedOf(world: World): number[] {
  return world.group.flatMap((group, index) =>
    group && !world.open.has(index) && shownAs(world, index) === index ? [index] : [],
  )
}

describe('layers with keepPositions and groups', () => {
  it.each(directions)('moves nothing when the graph has not changed, %s', async (direction) => {
    for (const seed of [1, 2, 3, 4]) {
      const world = worldOf(6, 60, random(seed))
      unfoldAll(world)
      const before = await draw(world, null, { direction }, { label: 18 })
      const after = await draw(world, before, { ...keep, direction }, { label: 18 })
      expect(nodesOf(after)).toEqual(nodesOf(before))
    }
  })

  it('moves far fewer nodes than a new layout when neighbors arrive', async () => {
    let kept = 0
    let renewed = 0
    for (let seed = 1; seed <= 12; seed++) {
      const next = random(seed * 7)
      const world = worldOf(6, 80, next)
      unfoldAll(world)
      const before = await draw(world, null, {})
      const host = 6 + Math.floor(next() * 80)
      for (let k = 0; k < 4; k++) world.edges.push([host, add(world, world.parent[host] ?? -1)])
      kept += movedOf(before, await draw(world, before, keep))
      renewed += movedOf(before, await draw(world, before, {}))
    }
    expect(kept).toBeLessThan(renewed / 2)
  })

  it('moves far fewer nodes than a new layout when a group unfolds', async () => {
    let kept = 0
    let renewed = 0
    for (let seed = 1; seed <= 12; seed++) {
      const next = random(seed * 11)
      const world = worldOf(8, 60, next)
      for (const group of [0, 1, 2]) world.open.add(group)
      const before = await draw(world, null, {})
      const folded = foldedOf(world)
      world.open.add(folded[Math.floor(next() * folded.length)] ?? 0)
      kept += movedOf(before, await draw(world, before, keep))
      renewed += movedOf(before, await draw(world, before, {}))
    }
    expect(kept).toBeLessThan(renewed * 0.65)
  })

  it('unfolds a group nobody is linked to where it stood', async () => {
    const world: World = {
      parent: [-1, -1, 0, 0, 0, 1, 1, -1, -1],
      group: [true, true, false, false, false, false, false, false, false],
      edges: [
        [2, 3],
        [2, 4],
        [5, 6],
        [7, 8],
      ],
      open: new Set([1]),
    }
    const before = await draw(world, null, {})
    world.open.add(0)
    const after = await draw(world, before, keep)
    const box = boxesOf(after.graph, after.xy).get(0) ?? [0, 0, 0, 0]
    expect(collisions(after.graph, after.xy)).toEqual([])
    expect((box[1] + box[3]) / 2).toBeCloseTo(before.xy[1] ?? 0, 3)
    expect(box[0]).toBeLessThanOrEqual((before.xy[0] ?? 0) + 6)
    expect(movedOf(before, after)).toBeLessThanOrEqual(4)
  })

  it.each(directions)(
    'keeps containers apart and edges forward while the graph grows, %s',
    async (direction) => {
      for (let seed = 1; seed <= 8; seed++) {
        const next = random(seed * 101)
        const world = worldOf(8, 50, next)
        const setting = { label: seed % 2 === 0 ? 18 : 0 }
        const options = { ...keep, direction }
        let drawing = await draw(world, null, options, setting)
        for (let step = 0; step < 14; step++) {
          const folded = foldedOf(world)
          if (step % 2 === 0 && folded.length > 0) {
            world.open.add(folded[Math.floor(next() * folded.length)] ?? 0)
          } else {
            const host = 8 + Math.floor(next() * 50)
            const home = next() < 0.8 ? (world.parent[host] ?? -1) : -1
            for (let k = 0; k < 3; k++) world.edges.push([host, add(world, home)])
          }
          drawing = await draw(world, drawing, options, setting)
          expect(drawing.xy.every(Number.isFinite)).toBe(true)
          expect(collisions(drawing.graph, drawing.xy)).toEqual([])
          if (foldedOf(world).length === 0) expect(backward(drawing, direction)).toBe(0)
        }
      }
    },
  )

  it('keeps ranked layers and containers apart', async () => {
    const rank = (item: unknown) => (item as { readonly tier: number }).tier
    for (const seed of [1, 2, 3, 4, 5]) {
      const next = random(seed * 5)
      const world = worldOf(5, 40, next)
      unfoldAll(world)
      const before = await draw(world, null, { rank })
      for (let k = 0; k < 6; k++) {
        const host = 5 + Math.floor(next() * 40)
        world.edges.push([host, add(world, world.parent[host] ?? -1)])
      }
      const after = await draw(world, before, { ...keep, rank })
      expect(collisions(after.graph, after.xy)).toEqual([])
      const lines = new Set<string>()
      for (let index = 5; index < after.graph.capacity; index++) {
        lines.add(`${index % 4} ${Math.round(after.xy[index * 2 + 1] ?? 0)}`)
      }
      expect(lines.size).toBe(4)
    }
  })

  it('leaves fixed nodes alone', async () => {
    const world = worldOf(4, 30, random(9))
    unfoldAll(world)
    const setting = { fixed: [6, 7] }
    const before = await draw(world, null, {}, setting)
    for (let k = 0; k < 4; k++) world.edges.push([5, add(world, 1)])
    const after = await draw(world, before, keep, setting)
    expect(Array.from(after.xy.subarray(12, 16))).toEqual(Array.from(before.xy.subarray(12, 16)))
    expect(after.xy.every(Number.isFinite)).toBe(true)
  })

  it('keeps round containers apart', async () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const next = random(seed * 13)
      const world = worldOf(5, 30, next)
      world.parent.fill(-1, 0, 5)
      unfoldAll(world)
      const setting = { round: true }
      const before = await draw(world, null, {}, setting)
      for (let k = 0; k < 4; k++) world.edges.push([5, add(world, 0)])
      const { graph, xy } = await draw(world, before, keep, setting)
      const discs = [...boxesOf(graph, xy)].map(([group, box]) => {
        const x = (box[0] + box[2]) / 2
        const y = (box[1] + box[3]) / 2
        let reach = 0
        graph.groups?.parent.forEach((parent, index) => {
          if (parent !== group) return
          reach = Math.max(
            reach,
            Math.hypot((xy[index * 2] ?? 0) - x, (xy[index * 2 + 1] ?? 0) - y),
          )
        })
        return [x, y, reach + 6] as const
      })
      discs.forEach(([ax, ay, a], at) => {
        for (const [bx, by, b] of discs.slice(at + 1)) {
          expect(Math.hypot(ax - bx, ay - by)).toBeGreaterThan(a + b)
        }
      })
    }
  })

  it('does nothing without placed nodes', async () => {
    const world = worldOf(6, 60, random(21))
    unfoldAll(world)
    const fresh = await draw(world, null, {})
    expect((await draw(world, null, keep)).xy).toEqual(fresh.xy)
  })
})
