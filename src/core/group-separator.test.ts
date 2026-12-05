import { afterEach, describe, expect, it, vi } from 'vitest'
import { toAccessor } from './accessor'
import { GroupIndex, groupKey, readGroupKey } from './group-index'

const sep = '\uE000'

type Item = { id: string; zone: string; area?: string }

const spec = (name = 'zone', withParent = false) => ({
  name,
  by: toAccessor<unknown, unknown>('zone'),
  key: toAccessor<unknown, unknown>('id'),
  parent: withParent ? toAccessor<unknown, unknown>('area') : null,
  min: 1,
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('group keys with the separator inside a name, value or parent', () => {
  it('keeps the key encoding unchanged', () => {
    expect(groupKey('g', 'a', 'b')).toBe(`${sep}g${sep}sa${sep}sb`)
    expect(readGroupKey(groupKey('g', 'a', 'b'))).toEqual({ name: 'g', value: 'a', parent: 'b' })
  })

  it('does not group an item whose by value contains the separator, and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const index = new GroupIndex<Item>(spec())
    index.add({ id: 'a', zone: `x${sep}sy` })
    index.add({ id: 'b', zone: `x${sep}sy` })
    index.add({ id: 'c', zone: 'plain' })
    expect(index.groupOf('a')).toBeUndefined()
    expect(index.groupOf('b')).toBeUndefined()
    expect(index.items().map((item) => item.value)).toEqual(['plain'])
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('does not group any item when the name contains the separator', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const index = new GroupIndex<Item>(spec(`bad${sep}name`))
    index.add({ id: 'a', zone: 'north' })
    index.add({ id: 'b', zone: 'north' })
    expect(index.items()).toEqual([])
    expect(index.groupOf('a')).toBeUndefined()
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('does not group an item whose parent contains the separator', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const index = new GroupIndex<Item>(spec('zone', true))
    index.add({ id: 'a', zone: 'north', area: `p${sep}q` })
    index.add({ id: 'b', zone: 'north', area: 'ok' })
    expect(index.groupOf('a')).toBeUndefined()
    expect(index.groupOf('b')).toBe(groupKey('zone', 'north', 'ok'))
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('accepts a group key as parent, separator included', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const region = groupKey('regions', 'R', undefined)
    const index = new GroupIndex<Item>(spec('zone', true))
    index.add({ id: 'a', zone: 'north', area: region })
    expect(index.groupOf('a')).toBe(groupKey('zone', 'north', region))
    expect(readGroupKey(groupKey('zone', 'north', region))).toEqual({
      name: 'zone',
      value: 'north',
      parent: region,
    })
  })

  it('warns only once per index', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const index = new GroupIndex<Item>(spec())
    index.add({ id: 'a', zone: `x${sep}` })
    index.set('a', { id: 'a', zone: `y${sep}` })
    index.add({ id: 'b', zone: `z${sep}` })
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('lets a refused item rejoin a group when its value is fixed', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const index = new GroupIndex<Item>(spec())
    index.add({ id: 'a', zone: `x${sep}` })
    expect(index.groupOf('a')).toBeUndefined()
    index.set('a', { id: 'a', zone: 'plain' })
    expect(index.groupOf('a')).toBe(groupKey('zone', 'plain', undefined))
  })
})
