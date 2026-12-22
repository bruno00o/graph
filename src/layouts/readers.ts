import { failedOn, guardedAccessor } from '../core/guarded'
import type { Accessor, LayoutGraph } from '../types'

function blame(read: object, datum: unknown, error: unknown): void {
  if (datum !== undefined) failedOn(read, datum, error)
}

export function attempt<T, A extends readonly unknown[], V>(
  read: (datum: T, ...rest: A) => V,
): (datum: T, ...rest: A) => V | undefined {
  return (datum, ...rest) => {
    try {
      return read(datum, ...rest)
    } catch (error) {
      blame(read, datum, error)
      return undefined
    }
  }
}

export function reader<T>(channel: string | Accessor<T, unknown>): Accessor<T, unknown> {
  return typeof channel === 'function' ? attempt(channel) : guardedAccessor(channel)
}

export function sortNodes<T, N extends number[] | Int32Array>(
  graph: LayoutGraph,
  nodes: N,
  order: (a: T, b: T) => number,
): N {
  const item = (index: number) => graph.datum(index) as T
  const compare = (a: number, b: number) => order(item(a), item(b)) || a - b
  const given = nodes.slice()
  try {
    nodes.sort(compare)
    return nodes
  } catch {
    for (let at = 0; at < given.length; at++) nodes[at] = given[at] ?? 0
  }
  const unread = new Set<number>()
  for (const index of given) {
    try {
      order(item(index), item(index))
    } catch (error) {
      unread.add(index)
      blame(order, item(index), error)
    }
  }
  nodes.sort((a, b) => {
    const last = Number(unread.has(a)) - Number(unread.has(b))
    if (last !== 0) return last
    if (unread.has(a)) return a - b
    try {
      return compare(a, b)
    } catch (error) {
      blame(order, item(a), error)
      return a - b
    }
  })
  return nodes
}
