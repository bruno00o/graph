import { describe, expect, it, vi } from 'vitest'
import { createGraphModel, type GraphModel } from '../core/graph-model'
import type { HistoryCut } from '../core/history'
import { createScene } from '../core/scene'
import { defineGraph } from '../define-graph'
import { nodes } from '../marks'
import { resolvedOf } from '../resolved-definition'
import type { Key, LiveSource, SourceChange } from '../types'
import { historyFrom } from '.'
import { Track } from './track'

type Data = { status: string; weight: number; note?: string }
type Item = { id: string; data: Data; tags: string[] }
type Change = {
  id: string
  node: string
  at: number
  after?: Partial<Data>
  before?: Partial<Data>
  present?: boolean
}

const at = (time: number, inclusive = true): HistoryCut => ({ time, inclusive })

function datum(model: GraphModel, key: Key): unknown {
  return model.node(key)?.datum
}

function live<T>(initial: SourceChange<T>[] = []) {
  let listener: ((changes: ReadonlyArray<SourceChange<T>>) => void) | null = null
  const source: LiveSource<T> = {
    subscribeChanges(callback, options) {
      listener = callback
      if (options?.includeInitialState && initial.length > 0) callback(initial)
      return {
        unsubscribe() {
          listener = null
        },
      }
    },
  }
  return {
    source,
    emit(changes: SourceChange<T>[]) {
      listener?.(changes)
    },
  }
}

const tags = ['t']
const items: Item[] = [
  { id: 'a', data: { status: 'c', weight: 3 }, tags },
  { id: 'b', data: { status: 'z', weight: 9 }, tags },
]

describe('values into a field of the items', () => {
  const changes: Change[] = [
    { id: '1', node: 'a', at: 10, after: { status: 'b' } },
    { id: '2', node: 'a', at: 20, after: { weight: 7, note: 'n' } },
  ]

  it('merges the values into the object of the field and copies only that path', () => {
    const model = createGraphModel()
    model.readAt(at(15))
    model.setMarks([
      nodes(items, {
        history: historyFrom(changes, { key: 'node', time: 'at', values: 'after', into: 'data' }),
      }),
    ])
    model.flush()
    const shown = datum(model, 'a') as Item
    expect(shown).toEqual({ id: 'a', data: { status: 'b', weight: 3 }, tags })
    expect(shown).not.toBe(items[0])
    expect(shown.data).not.toBe(items[0]?.data)
    expect(shown.tags).toBe(tags)
    expect(items[0]?.data).toEqual({ status: 'c', weight: 3 })
    expect(datum(model, 'b')).toBe(items[1])
    model.readAt(at(30))
    model.flush()
    expect((datum(model, 'a') as Item).data).toEqual({ status: 'b', weight: 7, note: 'n' })
  })

  it('keeps the prototypes and frozen states, and makes the object when it is missing', () => {
    class Inner {
      constructor(readonly status: string) {}
    }
    class Row {
      constructor(
        readonly id: string,
        readonly data: Inner | null,
      ) {}
    }
    const rows = [
      Object.freeze(new Row('a', Object.freeze(new Inner('s0')))),
      new Row('b', null),
      Object.freeze(new Row('c', null)),
    ]
    const model = createGraphModel()
    model.setMarks([
      nodes(rows, {
        history: historyFrom(
          [
            { key: 'a', time: 1, values: { status: 's1' } },
            { key: 'b', time: 1, values: { status: 's2' } },
            { key: 'c', time: 1, values: { status: 's3' } },
          ],
          { into: 'data' },
        ),
      }),
    ])
    model.flush()
    const a = datum(model, 'a') as Row
    expect(a).toBeInstanceOf(Row)
    expect(a.data).toBeInstanceOf(Inner)
    expect(a.data?.status).toBe('s1')
    expect(Object.isFrozen(a)).toBe(true)
    expect(Object.isFrozen(a.data)).toBe(true)
    const b = datum(model, 'b') as Row
    expect(b.data).toEqual({ status: 's2' })
    expect(Object.isFrozen(b.data)).toBe(false)
    expect(Object.isFrozen((datum(model, 'c') as Row).data)).toBe(true)
  })

  it('writes any field of the object, the key field of the item never', () => {
    const rows = [{ id: 'a', data: { id: 'x', status: 's0' } }]
    const model = createGraphModel()
    model.setMarks([
      nodes(rows, {
        history: historyFrom([{ key: 'a', time: 1, values: { id: 'y', status: 's1' } }], {
          into: 'data',
        }),
      }),
    ])
    model.flush()
    expect(datum(model, 'a')).toEqual({ id: 'a', data: { id: 'y', status: 's1' } })
  })

  it('lists the entries with their values under the field', () => {
    const model = createGraphModel()
    model.setMarks([
      nodes(items, {
        history: historyFrom(changes, { key: 'node', time: 'at', values: 'after', into: 'data' }),
      }),
    ])
    model.flush()
    expect(model.history('nodes', 'a')?.[0]).toEqual({
      key: 'a',
      time: 10,
      values: { data: { status: 'b' } },
    })
  })

  it('refuses a field that is not a name', () => {
    expect(() => historyFrom([], { into: '' })).toThrow(TypeError)
    expect(() => historyFrom([], { into: 3 as never })).toThrow(TypeError)
  })
})

describe('values before the first change', () => {
  const history = (list: Change[]) =>
    historyFrom(list, { key: 'node', time: 'at', values: 'after', before: 'before' })
  const historyInto = (list: Change[]) =>
    historyFrom(list, { key: 'node', time: 'at', values: 'after', before: 'before', into: 'data' })
  const rows = [
    { id: 'a', status: 'c', weight: 3 },
    { id: 'b', status: 'z', weight: 9 },
  ]

  it('takes each field back to its value before its first change', () => {
    const changes: Change[] = [
      { id: '1', node: 'a', at: 10, before: { status: 'a' }, after: { status: 'b' } },
      { id: '2', node: 'a', at: 20, before: { weight: 1, status: 'b' }, after: { weight: 3 } },
      { id: '3', node: 'a', at: 30, before: { status: 'b' }, after: { status: 'c' } },
    ]
    const model = createGraphModel()
    model.readAt(at(5))
    model.setMarks([nodes(rows, { history: history(changes) })])
    model.flush()
    expect(datum(model, 'a')).toEqual({ id: 'a', status: 'a', weight: 1 })
    expect(datum(model, 'b')).toBe(rows[1])
    const first = datum(model, 'a')
    model.readAt(at(15))
    model.flush()
    expect(datum(model, 'a')).toEqual({ id: 'a', status: 'b', weight: 1 })
    model.readAt(at(25))
    model.flush()
    expect(datum(model, 'a')).toEqual({ id: 'a', status: 'b', weight: 3 })
    model.readAt(at(40))
    model.flush()
    expect(datum(model, 'a')).toEqual({ id: 'a', status: 'c', weight: 3 })
    model.readAt(at(0))
    model.flush()
    expect(datum(model, 'a')).toBe(first)
  })

  it('keeps the item value of a field whose first change gives none before', () => {
    const changes: Change[] = [
      { id: '1', node: 'a', at: 10, after: { status: 'b' } },
      { id: '2', node: 'a', at: 20, before: { status: 'b', weight: 1 }, after: { status: 'c' } },
    ]
    const model = createGraphModel()
    model.readAt(at(5))
    model.setMarks([nodes(rows, { history: history(changes) })])
    model.flush()
    expect(datum(model, 'a')).toEqual({ id: 'a', status: 'c', weight: 1 })
  })

  it('never takes the key field from the values before', () => {
    const model = createGraphModel()
    model.readAt(at(5))
    model.setMarks([
      nodes(rows, {
        history: historyFrom(
          [{ key: 'a', time: 10, values: {}, before: { id: 'q', status: 'a' } }],
          {
            before: 'before',
          },
        ),
      }),
    ])
    model.flush()
    expect(datum(model, 'a')).toEqual({ id: 'a', status: 'a', weight: 3 })
  })

  it('reads the values before into a field', () => {
    const changes: Change[] = [
      { id: '1', node: 'a', at: 10, before: { status: 'a' }, after: { status: 'c' } },
    ]
    const model = createGraphModel()
    model.readAt(at(5))
    model.setMarks([nodes(items, { history: historyInto(changes) })])
    model.flush()
    const shown = datum(model, 'a') as Item
    expect(shown).toEqual({ id: 'a', data: { status: 'a', weight: 3 }, tags })
    expect(shown.tags).toBe(tags)
    expect(model.history('nodes', 'a')?.[0]).toEqual({
      key: 'a',
      time: 10,
      values: { data: { status: 'c' } },
      before: { data: { status: 'a' } },
    })
  })

  it('reads the values before of entries that give a presence', () => {
    const changes: Change[] = [
      { id: '1', node: 'a', at: 10, present: true, before: { status: 'new' } },
      { id: '2', node: 'a', at: 20, present: false },
    ]
    const model = createGraphModel()
    model.readAt(at(5))
    model.setMarks([
      nodes(rows, {
        history: historyFrom(changes, {
          key: 'node',
          time: 'at',
          values: 'after',
          before: 'before',
          present: 'present',
        }),
      }),
    ])
    model.flush()
    expect(datum(model, 'a')).toEqual({ id: 'a', status: 'new', weight: 3 })
    expect(model.history('nodes', 'a')).toEqual([
      { key: 'a', time: 10, values: {}, present: true, before: { status: 'new' } },
      { key: 'a', time: 20, values: {}, present: false },
    ])
  })

  it('reads again an element whose first change moves, before or after the cut', () => {
    const journal = live<Change>([
      {
        type: 'insert',
        key: '1',
        value: { id: '1', node: 'a', at: 20, before: { status: 'a' }, after: { status: 'c' } },
      },
    ])
    const model = createGraphModel()
    model.readAt(at(3))
    model.setMarks([
      nodes(rows, {
        history: historyFrom(journal.source, {
          key: 'node',
          time: 'at',
          values: 'after',
          before: 'before',
        }),
      }),
    ])
    model.flush()
    expect(datum(model, 'a')).toEqual({ id: 'a', status: 'a', weight: 3 })
    journal.emit([
      {
        type: 'insert',
        key: '0',
        value: { id: '0', node: 'a', at: 10, before: { status: 'q' }, after: { status: 'a' } },
      },
    ])
    const changes = model.flush()
    expect(changes.nodes.updated.map((record) => record.key)).toEqual(['a'])
    expect(datum(model, 'a')).toEqual({ id: 'a', status: 'q', weight: 3 })
    journal.emit([
      {
        type: 'insert',
        key: '2',
        value: { id: '2', node: 'a', at: 30, before: { weight: 0 }, after: { weight: 3 } },
      },
    ])
    model.flush()
    expect(datum(model, 'a')).toEqual({ id: 'a', status: 'q', weight: 0 })
    journal.emit([{ type: 'delete', key: '0', value: {} as Change }])
    model.flush()
    expect(datum(model, 'a')).toEqual({ id: 'a', status: 'a', weight: 0 })
  })

  it('covers the values before in the scales', () => {
    const model = createGraphModel()
    const scene = createScene()
    const changes: Change[] = [
      { id: '1', node: 'a', at: 10, before: { status: 'old', weight: -4 }, after: { status: 'c' } },
    ]
    const definition = defineGraph({
      marks: [
        nodes(items, {
          color: (item) => item.data.status,
          size: (item) => item.data.weight,
          history: historyInto(changes),
        }),
      ],
    })
    model.setMarks(definition.marks)
    scene.setDefinition(resolvedOf(definition))
    scene.apply(model, model.flush())
    expect(scene.scales().size.extent).toEqual([-4, 9])
    expect([...scene.scales().color.scale.categories()]).toEqual(['old', 'z', 'c'])
  })
})

describe('cursor steps with values before and into a field', () => {
  it('stay on the direct path', () => {
    const spy = vi.spyOn(Track.prototype, 'datumAt')
    const changes: Change[] = [
      { id: '1', node: 'a', at: 10, before: { status: 'a' }, after: { status: 'b' } },
      { id: '2', node: 'b', at: 20, before: { weight: 1 }, after: { weight: 9 } },
    ]
    const model = createGraphModel()
    model.readAt(at(5))
    model.setMarks([
      nodes(items, {
        history: historyFrom(changes, {
          key: 'node',
          time: 'at',
          values: 'after',
          before: 'before',
          into: 'data',
        }),
      }),
    ])
    model.flush()
    spy.mockClear()
    model.readAt(at(15))
    const changed = model.flush()
    expect(spy).toHaveBeenCalledTimes(1)
    expect(changed.nodes.updated.map((record) => record.key)).toEqual(['a'])
    expect((datum(model, 'a') as Item).data.status).toBe('b')
    spy.mockRestore()
  })
})
