import { withoutUndefined } from '../core/without-undefined'
import type { Key, KeyList, Layout, LayoutGraph, LayoutListener, LayoutRun } from '../types'
import { inBlocks } from './blocks'
import { sortNodes } from './readers'
import { endWith, instantRun, registerScopeRun } from './scope-runs'
import { enableScopes } from './scopes'

/**
 * Order of the nodes: `'degree'` puts the nodes with the most edges first, a function compares the
 * items of two nodes, as given to `nodes()`. Ties keep the internal order, and an item the function
 * throws on goes last.
 */
export type NodeOrder<T> = 'degree' | ((a: T, b: T) => number)

export function listed<K extends Key>(value: KeyList<K> | undefined): readonly K[] | undefined
export function listed<K extends Key>(
  value: K | KeyList<K> | undefined,
): K | readonly K[] | undefined
export function listed<K extends Key>(
  value: K | KeyList<K> | undefined,
): K | readonly K[] | undefined {
  if (typeof value !== 'object' || value === null || !(Symbol.iterator in value)) return value
  return Object.freeze([...value])
}

export function rootKeys(root: Key | KeyList | undefined): readonly Key[] {
  if (root === undefined || root === null) return []
  return typeof root === 'object' ? [...root] : [root]
}

export function movers(graph: LayoutGraph): number[] {
  const indices: number[] = []
  for (let index = 0; index < graph.capacity; index++) {
    if (graph.alive[index] === 1 && graph.movable[index] === 1) indices.push(index)
  }
  return indices
}

export function degrees(graph: LayoutGraph): Uint32Array {
  const degree = new Uint32Array(graph.capacity)
  for (let at = 0; at < graph.edges.length; at++) {
    const index = graph.edges[at] ?? 0
    degree[index] = (degree[index] ?? 0) + 1
  }
  return degree
}

export function stepsOf(
  graph: LayoutGraph,
  indices: readonly number[],
  columns?: number,
  rows?: number,
): readonly [number, number] {
  const extents = graph.extents
  if (!extents) return [spacingOf(graph, indices, columns), spacingOf(graph, indices, rows)]
  let wide = 0
  let tall = 0
  let largest = 0
  for (const index of indices) {
    const width = (extents[index * 2] ?? 0) * 2
    const height = (extents[index * 2 + 1] ?? 0) * 2
    wide = Math.max(wide, width)
    tall = Math.max(tall, height)
    if (isPlain(graph, index)) largest = Math.max(largest, Math.min(width, height))
  }
  const fallback = Math.max(largest, 24)
  return [wide + (gapOf(columns) ?? fallback), tall + (gapOf(rows) ?? fallback)]
}

function gapOf(spacing: number | undefined): number | null {
  return spacing !== undefined && Number.isFinite(spacing) && spacing >= 0 ? spacing : null
}

export function spacingOf(
  graph: LayoutGraph,
  indices: readonly number[],
  spacing?: number,
): number {
  let largest = 0
  let node = 0
  for (const index of indices) {
    const diameter = (graph.radius[index] ?? 0) * 2
    largest = Math.max(largest, diameter)
    if (isPlain(graph, index)) node = Math.max(node, diameter)
  }
  return largest + (gapOf(spacing) ?? Math.max(node, 24))
}

export function isPlain(graph: LayoutGraph, index: number): boolean {
  return !graph.blocks || (graph.blocks.size[index] ?? 0) === 0
}

export function centroid(
  graph: LayoutGraph,
  indices: readonly number[],
): readonly [number, number] {
  if (indices.length === 0) return [0, 0]
  let x = 0
  let y = 0
  for (const index of indices) {
    x += graph.xy[index * 2] ?? 0
    y += graph.xy[index * 2 + 1] ?? 0
  }
  return [x / indices.length, y / indices.length]
}

export function ordered<T>(
  graph: LayoutGraph,
  indices: readonly number[],
  order: NodeOrder<T> | undefined,
): number[] {
  const sorted = [...indices]
  if (order === 'degree') {
    const degree = degrees(graph)
    sorted.sort((a, b) => (degree[b] ?? 0) - (degree[a] ?? 0) || a - b)
  } else if (order) {
    sortNodes(graph, sorted, order)
  }
  return sorted
}

export function indexOfKey(graph: LayoutGraph, key: Key): number {
  for (let index = 0; index < graph.capacity; index++) {
    if (graph.alive[index] === 1 && graph.keys[index] === key) return index
  }
  return -1
}

export function instant(
  name: string,
  options: object,
  compute: (graph: LayoutGraph) => Float32Array,
  blocks: boolean | 'sized' = true,
  turns: Layout['turns'] = 'none',
): Layout {
  enableScopes()
  const place = (graph: LayoutGraph) =>
    blocks ? inBlocks(graph, compute, blocks === 'sized') : compute(graph)
  const layout: Layout = Object.freeze({
    name,
    options: Object.freeze(withoutUndefined(options)),
    incremental: false,
    turns,
    start(graph: LayoutGraph, listener: LayoutListener): LayoutRun {
      let stopped = false
      queueMicrotask(() => {
        if (!stopped) endWith(graph, listener, () => place(graph))
      })
      return {
        pin() {},
        stop() {
          stopped = true
        },
      }
    },
  })
  registerScopeRun(layout, (graph, listener) => instantRun(graph, () => place(graph), listener))
  return layout
}
