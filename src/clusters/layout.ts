import type { Key, Layout, LayoutGraph, LayoutGroups, LayoutListener, LayoutRun } from '../types'

type IsCluster = (key: Key | undefined) => boolean

function filtered<T>(graph: LayoutGraph<T>, isCluster: IsCluster): LayoutGraph<T> {
  const { capacity, keys } = graph
  let found = false
  for (let index = 0; index < capacity; index++) {
    if (graph.alive[index] === 1 && isCluster(keys[index])) {
      found = true
      break
    }
  }
  if (!found) return graph
  const alive = graph.alive.slice()
  for (let index = 0; index < capacity; index++) {
    if (alive[index] === 1 && isCluster(keys[index])) alive[index] = 0
  }
  const pairs = graph.edges
  let count = 0
  for (let at = 0; at < pairs.length; at += 2) {
    if (alive[pairs[at] ?? 0] === 1 && alive[pairs[at + 1] ?? 0] === 1) count++
  }
  const edges = new Uint32Array(count * 2)
  const origin = new Uint32Array(count)
  let kept = 0
  for (let at = 0; at < pairs.length; at += 2) {
    const source = pairs[at] ?? 0
    const target = pairs[at + 1] ?? 0
    if (alive[source] !== 1 || alive[target] !== 1) continue
    edges[kept * 2] = source
    edges[kept * 2 + 1] = target
    origin[kept++] = at / 2
  }
  const edgeDatum = graph.edgeDatum
  return {
    ...graph,
    alive,
    edges,
    datum: (index) => graph.datum(index),
    ...(edgeDatum ? { edgeDatum: (edge: number) => edgeDatum(origin[edge] ?? 0) } : {}),
  }
}

interface Memory {
  readonly capacity: number
  readonly alive: Uint8Array
  readonly movable: Uint8Array
  readonly radius: Float32Array
  readonly extents: Float32Array | undefined
  readonly edges: Uint32Array
  readonly keys: readonly (Key | undefined)[]
  readonly data: readonly unknown[]
  readonly edgeData: readonly unknown[] | null
  readonly groups: LayoutGroups | undefined
  readonly xy: Float32Array
}

function sameArray(
  left: ArrayLike<unknown> | undefined,
  right: ArrayLike<unknown> | undefined,
): boolean {
  if (left === right) return true
  if (!left || !right || left.length !== right.length) return false
  for (let at = 0; at < left.length; at++) if (!Object.is(left[at], right[at])) return false
  return true
}

function sameGroups(left: LayoutGroups | undefined, right: LayoutGroups | undefined): boolean {
  if (left === right) return true
  if (!left || !right) return false
  return (
    sameArray(left.order, right.order) &&
    sameArray(left.parent, right.parent) &&
    sameArray(left.padding, right.padding) &&
    sameArray(left.circle, right.circle) &&
    sameArray(left.labelSpace, right.labelSpace)
  )
}

function readData<T>(graph: LayoutGraph<T>): unknown[] {
  const data: unknown[] = []
  for (let index = 0; index < graph.capacity; index++) {
    data.push(graph.alive[index] === 1 ? graph.datum(index) : undefined)
  }
  return data
}

function readEdgeData<T>(graph: LayoutGraph<T>): unknown[] | null {
  const edgeDatum = graph.edgeDatum
  if (!edgeDatum) return null
  const data: unknown[] = []
  for (let edge = 0; edge < graph.edges.length / 2; edge++) data.push(edgeDatum(edge))
  return data
}

function sameInput<T>(memory: Memory, graph: LayoutGraph<T>): boolean {
  if (graph.blocks || graph.container) return false
  const capacity = Math.max(memory.capacity, graph.capacity)
  for (let index = 0; index < capacity; index++) {
    const alive = graph.alive[index] ?? 0
    if (alive !== (memory.alive[index] ?? 0)) return false
    if (alive !== 1) continue
    if (
      graph.movable[index] !== memory.movable[index] ||
      graph.radius[index] !== memory.radius[index] ||
      graph.keys[index] !== memory.keys[index] ||
      graph.xy[index * 2] !== memory.xy[index * 2] ||
      graph.xy[index * 2 + 1] !== memory.xy[index * 2 + 1]
    ) {
      return false
    }
  }
  return (
    sameArray(graph.edges, memory.edges) &&
    sameArray(graph.extents, memory.extents) &&
    sameGroups(graph.groups, memory.groups) &&
    sameArray(readData(graph), memory.data) &&
    sameArray(readEdgeData(graph) ?? undefined, memory.edgeData ?? undefined)
  )
}

function remember<T>(graph: LayoutGraph<T>, xy: Float32Array): Memory {
  return {
    capacity: graph.capacity,
    alive: graph.alive.slice(),
    movable: graph.movable.slice(),
    radius: graph.radius.slice(),
    extents: graph.extents?.slice(),
    edges: graph.edges.slice(),
    keys: graph.keys.slice(),
    data: readData(graph),
    edgeData: readEdgeData(graph),
    groups: graph.groups,
    xy: xy.slice(),
  }
}

function skipped(xy: Float32Array, listener: LayoutListener): LayoutRun {
  let stopped = false
  queueMicrotask(() => {
    if (!stopped) listener.end(xy)
  })
  return {
    pin() {},
    stop() {
      stopped = true
    },
  }
}

export function clusterLayout<T>(inner: Layout<T>, isCluster: IsCluster): Layout<T> {
  const rerun = inner.incremental === false
  let memory: Memory | null = null
  const follow = inner.follow
  return Object.freeze({
    name: inner.name,
    options: inner.options,
    ...(inner.incremental === undefined ? {} : { incremental: inner.incremental }),
    ...(inner.turns === undefined ? {} : { turns: inner.turns }),
    start(graph: LayoutGraph<T>, listener: LayoutListener): LayoutRun {
      const seen = filtered(graph, isCluster)
      if (rerun && memory && sameInput(memory, seen)) return skipped(seen.xy.slice(), listener)
      memory = null
      return inner.start(seen, {
        progress: (xy, progress) => listener.progress(xy, progress),
        end: (xy, options) => {
          if (rerun) memory = remember(seen, xy)
          listener.end(xy, options)
        },
        ...(listener.fail
          ? {
              fail: (error: unknown) => {
                listener.fail?.(error)
              },
            }
          : {}),
      })
    },
    ...(follow
      ? {
          follow(graph: LayoutGraph<T>, held: readonly number[], pixel: number) {
            const seen = filtered(graph, isCluster)
            const kept = held.filter((index) => seen.alive[index] === 1)
            return kept.length > 0 ? follow.call(inner, seen, kept, pixel) : null
          },
        }
      : {}),
  })
}

function sameOptions(left: object, right: object): boolean {
  if (left === right) return true
  const defined = (value: object): string[] =>
    Object.keys(value).filter((key) => (value as Record<string, unknown>)[key] !== undefined)
  const keys = defined(left)
  if (keys.length !== defined(right).length) return false
  return keys.every(
    (key) =>
      Object.hasOwn(right, key) &&
      Object.is((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key]),
  )
}

export function sameInner(left: Layout<never>, right: Layout<never>): boolean {
  return (
    left === right ||
    (left.name === right.name &&
      left.incremental === right.incremental &&
      left.turns === right.turns &&
      sameOptions(left.options, right.options))
  )
}
