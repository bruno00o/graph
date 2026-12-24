import type { LayoutGraph } from '../types'
import { degrees } from './shared'

export interface Links {
  readonly offsets: Uint32Array
  readonly neighbors: Uint32Array
}

export interface Walk {
  readonly level: Int32Array
  readonly parent: Int32Array
  readonly order: Int32Array
  reached: number
}

export function linksOf(graph: LayoutGraph): Links {
  const { capacity, edges } = graph
  const degree = degrees(graph)
  const offsets = new Uint32Array(capacity + 1)
  for (let index = 0; index < capacity; index++) {
    offsets[index + 1] = (offsets[index] ?? 0) + (degree[index] ?? 0)
  }
  const fill = offsets.slice(0, capacity)
  const neighbors = new Uint32Array(edges.length)
  for (let at = 0; at < edges.length; at += 2) {
    const a = edges[at] ?? 0
    const b = edges[at + 1] ?? 0
    const atA = fill[a] ?? 0
    const atB = fill[b] ?? 0
    neighbors[atA] = b
    neighbors[atB] = a
    fill[a] = atA + 1
    fill[b] = atB + 1
  }
  return { offsets, neighbors }
}

export function emptyWalk(capacity: number): Walk {
  return {
    level: new Int32Array(capacity).fill(-1),
    parent: new Int32Array(capacity).fill(-1),
    order: new Int32Array(capacity),
    reached: 0,
  }
}

export function walkFrom(
  graph: LayoutGraph,
  roots: readonly number[],
  { offsets, neighbors }: Links,
  walk: Walk,
): void {
  const { level, parent, order } = walk
  let tail = walk.reached
  let head = tail
  for (const root of roots) {
    level[root] = 0
    order[tail++] = root
  }
  for (; head < tail; head++) {
    const node = order[head] ?? 0
    for (let at = offsets[node] ?? 0; at < (offsets[node + 1] ?? 0); at++) {
      const next = neighbors[at] ?? 0
      if (graph.movable[next] !== 1 || (level[next] ?? 0) >= 0) continue
      level[next] = (level[node] ?? 0) + 1
      parent[next] = node
      order[tail++] = next
    }
  }
  walk.reached = tail
}
