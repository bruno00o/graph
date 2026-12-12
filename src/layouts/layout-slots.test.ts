import { describe, expect, it } from 'vitest'
import { type SlotIndexed, slotIndices } from '../core/layout-slots'
import type { Key, Layout, LayoutGraph, LayoutGroups } from '../types'
import { chains } from './chains'
import { force } from './force'
import { grid, layers } from './index'

function lcg(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

interface Sparse {
  readonly graph: LayoutGraph
  readonly members: readonly number[]
}

function sparse(seed: number, count: number, capacity: number, grouped: boolean): Sparse {
  const random = lcg(seed)
  const taken = new Set<number>()
  while (taken.size < count + (grouped ? 2 : 0)) taken.add(Math.floor(random() * capacity))
  const members = [...taken].sort((a, b) => a - b)
  const containers = grouped ? [members[3] ?? 0, members[members.length - 4] ?? 0] : []
  const nodes = members.filter((index) => !containers.includes(index))
  const alive = new Uint8Array(capacity)
  const movable = new Uint8Array(capacity)
  const xy = new Float32Array(capacity * 2)
  const radius = new Float32Array(capacity)
  const keys: (Key | undefined)[] = new Array(capacity)
  for (const index of members) keys[index] = `k${index}`
  nodes.forEach((index, at) => {
    alive[index] = 1
    movable[index] = at % 9 === 0 ? 0 : 1
    const stacked = grouped && at % 5 === 0
    xy[index * 2] = stacked ? 10 : Math.round(random() * 400)
    xy[index * 2 + 1] = stacked ? 10 : Math.round(random() * 400)
    radius[index] = 4 + (at % 4)
  })
  const pairs: number[] = []
  for (let at = 0; at < count * 1.4; at++) {
    const a = Math.floor(random() * nodes.length)
    const b = Math.min(nodes.length - 1, a + 1 + Math.floor(random() * 6))
    if (a !== b) pairs.push(nodes[a] ?? 0, nodes[b] ?? 0)
  }
  let groups: LayoutGroups | undefined
  if (grouped) {
    const parent = new Int32Array(capacity).fill(-1)
    const [outer = 0, inner = 0] = containers
    parent[inner] = outer
    nodes.forEach((index, at) => {
      if (at % 3 === 0) parent[index] = inner
      else if (at % 3 === 1) parent[index] = outer
    })
    groups = {
      order: Uint32Array.from([outer, inner]),
      parent,
      padding: new Float32Array(capacity).fill(6),
      circle: new Uint8Array(capacity),
    }
  }
  const graph: LayoutGraph = {
    capacity,
    alive,
    movable,
    xy,
    radius,
    edges: Uint32Array.from(pairs),
    ...(groups ? { groups } : {}),
    keys,
    datum: () => undefined,
  }
  return { graph, members }
}

function compact({ graph, members }: Sparse, slotted: boolean): LayoutGraph {
  const local = new Map(members.map((index, slot) => [index, slot]))
  const at = (index: number) => local.get(index) ?? 0
  const size = members.length
  const pick = <A extends Uint8Array | Float32Array>(from: A, to: A, width: number) => {
    members.forEach((index, slot) => {
      for (let k = 0; k < width; k++) to[slot * width + k] = from[index * width + k] ?? 0
    })
    return to
  }
  const groups = graph.groups
  const compactGroups: LayoutGroups | undefined = groups && {
    order: Uint32Array.from(groups.order, at),
    parent: Int32Array.from(members, (index) => {
      const above = groups.parent[index] ?? -1
      return above < 0 ? -1 : at(above)
    }),
    padding: pick(groups.padding, new Float32Array(size), 1),
    circle: pick(groups.circle, new Uint8Array(size), 1),
  }
  const compacted: LayoutGraph & SlotIndexed = {
    capacity: size,
    alive: pick(graph.alive, new Uint8Array(size), 1),
    movable: pick(graph.movable, new Uint8Array(size), 1),
    xy: pick(graph.xy, new Float32Array(size * 2), 2),
    radius: pick(graph.radius, new Float32Array(size), 1),
    edges: Uint32Array.from(graph.edges, at),
    ...(compactGroups ? { groups: compactGroups } : {}),
    keys: members.map((index) => graph.keys[index]),
    datum: () => undefined,
    ...(slotted ? { [slotIndices]: Uint32Array.from(members) } : {}),
  }
  return compacted
}

function run(layout: Layout, graph: LayoutGraph): Promise<Map<Key | undefined, string>> {
  return new Promise((resolve, reject) => {
    layout.start(graph, {
      progress: () => {},
      end: (xy) => {
        const placed = new Map<Key | undefined, string>()
        for (let index = 0; index < graph.capacity; index++) {
          if (graph.alive[index] !== 1) continue
          placed.set(graph.keys[index], `${xy[index * 2]},${xy[index * 2 + 1]}`)
        }
        resolve(placed)
      },
      fail: reject,
    })
  })
}

describe('a compact layout graph with the slots of the nodes', () => {
  it('gives force, its untangling pass and chains the positions of the graph with gaps', async () => {
    let moved = 0
    for (let seed = 1; seed <= 6; seed++) {
      const source = sparse(seed, 80, 320, false)
      const exits = source.members.filter((_, at) => at % 11 === 0).map((index) => `k${index}`)
      for (const layout of [
        force({ multilevel: false }),
        force(),
        chains({ exits, heart: force() }),
      ]) {
        const whole = await run(layout, source.graph)
        expect(await run(layout, compact(source, true))).toEqual(whole)
        const bare = await run(layout, compact(source, false))
        if ([...bare].some(([key, at]) => whole.get(key) !== at)) moved++
      }
    }
    expect(moved).toBeGreaterThan(0)
  })

  it('gives the layouts that separate groups the positions of the graph with gaps', async () => {
    let moved = 0
    for (let seed = 1; seed <= 6; seed++) {
      const source = sparse(seed, 60, 240, true)
      for (const layout of [grid(), layers(), force()]) {
        const whole = await run(layout, source.graph)
        expect(await run(layout, compact(source, true))).toEqual(whole)
        const bare = await run(layout, compact(source, false))
        if ([...bare].some(([key, at]) => whole.get(key) !== at)) moved++
      }
    }
    expect(moved).toBeGreaterThan(0)
  })
})
