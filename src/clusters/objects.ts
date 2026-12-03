import type { Key } from '../types'
import type { Hierarchy } from './hierarchy'
import type { ClusterEdge, ClusterNode } from './index'

export const mark: string = '\uE001'
export const fade: number = 2 ** 0.25
export const defaultRadius: number = 60

export function tagged(value: Key): string {
  return typeof value === 'number' ? `n${value}` : `s${value}`
}

export function positive(
  caller: string,
  name: string,
  value: number | undefined,
): number | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${caller}: ${name} must be a finite number above 0`)
  }
  return value
}

export function flag(
  caller: string,
  name: string,
  value: boolean | undefined,
  fallback: boolean,
): boolean {
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') throw new TypeError(`${caller}: ${name} must be a boolean`)
  return value
}

export interface Shared {
  readonly hierarchy: Hierarchy
  readonly nodeKeys: readonly Key[]
  readonly leafKeys: readonly Key[]
  readonly edgeKeys: readonly Key[]
  readonly source: Int32Array
  readonly target: Int32Array
  readonly directed: boolean
}

export class Group implements ClusterNode {
  readonly key: string
  readonly count: number
  readonly x: number
  readonly y: number
  declare readonly longitude?: number
  declare readonly latitude?: number
  readonly minZoom: number | null
  readonly maxZoom: number
  #shared: Shared
  #start: number
  #members: readonly Key[] | undefined

  constructor(
    shared: Shared,
    key: string,
    start: number,
    count: number,
    x: number,
    y: number,
    minZoom: number | null,
    maxZoom: number,
  ) {
    this.#shared = shared
    this.#start = start
    this.key = key
    this.count = count
    this.x = x
    this.y = y
    this.minZoom = minZoom
    this.maxZoom = maxZoom
  }

  get members(): readonly Key[] {
    this.#members ??= Object.freeze(
      this.#shared.leafKeys.slice(this.#start, this.#start + this.count),
    )
    return this.#members
  }

  static sameMembers(
    group: Group,
    leafKeys: readonly Key[],
    start: number,
    count: number,
  ): boolean {
    if (group.count !== count) return false
    const left = group.#shared.leafKeys
    const from = group.#start
    for (let at = 0; at < count; at++) {
      if (left[from + at] !== leafKeys[start + at]) return false
    }
    return true
  }

  static adopt(group: Group, shared: Shared, start: number): void {
    group.#shared = shared
    group.#start = start
  }
}

function spanOf(hierarchy: Hierarchy, nodes: number, element: number): number {
  return element < nodes ? 1 : (hierarchy.groupWeight[element - nodes] ?? 0)
}

function linkMembers(shared: Shared, a: number, b: number): readonly Key[] {
  const { hierarchy, source, target, directed, edgeKeys } = shared
  const nodes = shared.nodeKeys.length
  const { start, leaves, incident, incidentStart } = hierarchy
  const fromA = start[a] ?? 0
  const toA = fromA + spanOf(hierarchy, nodes, a)
  const fromB = start[b] ?? 0
  const toB = fromB + spanOf(hierarchy, nodes, b)
  const smallA = toA - fromA <= toB - fromB
  const walkFrom = smallA ? fromA : fromB
  const walkTo = smallA ? toA : toB
  const otherFrom = smallA ? fromB : fromA
  const otherTo = smallA ? toB : toA
  const found: number[] = []
  for (let at = walkFrom; at < walkTo; at++) {
    const node = leaves[at] ?? 0
    const end = incidentStart[node + 1] ?? 0
    for (let slot = incidentStart[node] ?? 0; slot < end; slot++) {
      const edge = incident[slot] ?? 0
      const from = source[edge] ?? 0
      const other = from === node ? (target[edge] ?? 0) : from
      const place = start[other] ?? 0
      if (place < otherFrom || place >= otherTo) continue
      if (directed) {
        const head = start[from] ?? 0
        if (head < fromA || head >= toA) continue
      }
      found.push(edge)
    }
  }
  found.sort((left, right) => left - right)
  return Object.freeze(found.map((edge) => edgeKeys[edge] as Key))
}

export class Link implements ClusterEdge {
  readonly key: string
  readonly source: Key
  readonly target: Key
  readonly count: number
  readonly minZoom: number | null
  readonly maxZoom: number
  #shared: Shared
  #a: number
  #b: number
  #members: readonly Key[] | undefined

  constructor(
    shared: Shared,
    a: number,
    b: number,
    key: string,
    source: Key,
    target: Key,
    count: number,
    minZoom: number | null,
    maxZoom: number,
  ) {
    this.#shared = shared
    this.#a = a
    this.#b = b
    this.key = key
    this.source = source
    this.target = target
    this.count = count
    this.minZoom = minZoom
    this.maxZoom = maxZoom
  }

  get members(): readonly Key[] {
    this.#members ??= linkMembers(this.#shared, this.#a, this.#b)
    return this.#members
  }

  static adopt(link: Link, shared: Shared, a: number, b: number): void {
    link.#shared = shared
    link.#a = a
    link.#b = b
  }
}
