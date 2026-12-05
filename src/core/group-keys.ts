import type { Key } from '../types'
import type { GroupIndex } from './group-index'

export const groupSeparator = '\uE000'

const mark = groupSeparator

export function hasGroupSeparator(value: unknown): boolean {
  return typeof value === 'string' && value.includes(groupSeparator)
}

function tagged(value: Key): string {
  return typeof value === 'number' ? `n${value}` : `s${value}`
}

export function groupKey(name: string, value: Key, parent: Key | undefined): string {
  const own = `${mark}${name}${mark}${tagged(value)}`
  return parent === undefined ? own : `${own}${mark}${tagged(parent)}`
}

export interface GroupKeyParts {
  readonly name: string
  readonly value: Key
  readonly parent?: Key
}

function untagged(tag: string): Key {
  return tag.startsWith('n') ? Number(tag.slice(1)) : tag.slice(1)
}

export function readGroupKey(key: unknown): GroupKeyParts | null {
  if (typeof key !== 'string' || !key.startsWith(mark)) return null
  const nameEnd = key.indexOf(mark, 1)
  if (nameEnd < 0) return null
  const name = key.slice(1, nameEnd)
  const valueEnd = key.indexOf(mark, nameEnd + 1)
  if (valueEnd < 0) return { name, value: untagged(key.slice(nameEnd + 1)) }
  const value = untagged(key.slice(nameEnd + 1, valueEnd))
  return { name, value, parent: untagged(key.slice(valueEnd + 1)) }
}

export interface Grouping {
  readonly index: GroupIndex<unknown>
  readonly folded: boolean
}

const groupings = new WeakMap<object, Grouping>()

export function registerGrouping(owner: object, grouping: Grouping): void {
  groupings.set(owner, grouping)
}

export function groupingOf(owner: object): Grouping | undefined {
  return groupings.get(owner)
}
