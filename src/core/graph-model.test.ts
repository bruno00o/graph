import { describe, expect, it, vi } from 'vitest'
import { edges, nodes } from '../marks'
import type { Key, LiveSource, SourceChange } from '../types'
import { createGraphModel, type ElementRef, type GraphIssue, type GraphModel } from './graph-model'

type Item = { id: string; group: string }
type Link = { id: string; from: string; to: string }

const item = (id: string, group = 'a'): Item => ({ id, group })
const link = (id: string, from: string, to: string): Link => ({ id, from, to })
const keys = (refs: readonly ElementRef[]): Key[] => refs.map((ref) => ref.key)

const linkOptions = { source: 'from', target: 'to' } as const

function issuesOf(model: GraphModel): GraphIssue[] {
  const found: GraphIssue[] = []
  model.collectIssues(found)
  return found
}

function createLiveSource<T>(initial: SourceChange<T>[] = []) {
  let listener: ((changes: ReadonlyArray<SourceChange<T>>) => void) | null = null
  const source: LiveSource<T> = {
    subscribeChanges(callback, options) {
      listener = callback
      if (options?.includeInitialState) callback(initial)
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
    get subscribed() {
      return listener !== null
    },
  }
}

describe('createGraphModel', () => {
  it('adds nodes and edges with dense indices', () => {
    const model = createGraphModel()
    model.setMarks([
      nodes([item('a'), item('b'), item('c')]),
      edges([link('ab', 'a', 'b'), link('bc', 'b', 'c')], linkOptions),
    ])
    const changes = model.flush()
    expect(changes.nodes.added).toEqual([
      { key: 'a', index: 0 },
      { key: 'b', index: 1 },
      { key: 'c', index: 2 },
    ])
    expect(changes.edges.added).toEqual([
      { key: 'ab', index: 0 },
      { key: 'bc', index: 1 },
    ])
    expect(model.edge('ab')).toMatchObject({ source: 'a', target: 'b' })
    expect([...model.nodes()].map((node) => node.key)).toEqual(['a', 'b', 'c'])
  })

  it('reconciles new data by key and keeps indices', () => {
    const model = createGraphModel()
    const b = item('b')
    model.setMarks([nodes([item('a'), b, item('c')])])
    model.flush()
    model.setMarks([nodes([b, item('c', 'z'), item('d')])])
    const changes = model.flush()
    expect(keys(changes.nodes.removed)).toEqual(['a'])
    expect(changes.nodes.updated).toEqual([{ key: 'c', index: 2 }])
    expect(keys(changes.nodes.added)).toEqual(['d'])
    expect(model.node('b')?.index).toBe(1)
  })

  it('reports nothing when a definition is rebuilt from the same data', () => {
    const model = createGraphModel()
    const data = [item('a'), item('b')]
    const links = [link('ab', 'a', 'b')]
    model.setMarks([nodes(data, { color: 'group' }), edges(links, linkOptions)])
    model.flush()
    const nodeMark = nodes(data, { color: 'group' })
    model.setMarks([nodeMark, edges(links, linkOptions)])
    const changes = model.flush()
    expect(changes.nodes).toEqual({ added: [], updated: [], removed: [] })
    expect(changes.edges).toEqual({ added: [], updated: [], removed: [], pending: [] })
    expect(model.node('a')?.mark).toBe(nodeMark)
  })

  it('reads no key again when a rebuilt mark holds the same array and key', () => {
    const model = createGraphModel()
    const read = vi.fn((datum: Item | Link) => datum.id)
    const data = [item('a'), item('b')]
    const links = [link('ab', 'a', 'b')]
    const marks = (color: 'group' | 'id') => [
      nodes(data, { key: read, color }),
      edges(links, { ...linkOptions, key: read }),
    ]
    model.setMarks(marks('group'))
    model.setMarks(marks('group'))
    model.flush()
    expect(read).toHaveBeenCalledTimes(3)
    model.setMarks(marks('group'))
    expect(model.flush().nodes).toEqual({ added: [], updated: [], removed: [] })
    model.setMarks(marks('id'))
    const restyled = model.flush()
    expect(keys(restyled.nodes.updated)).toEqual(['a', 'b'])
    expect(restyled.edges.updated).toEqual([])
    expect(read).toHaveBeenCalledTimes(3)
  })

  it('reads one array again under another key', () => {
    const model = createGraphModel()
    const data = [item('a', 'x'), item('b', 'y')]
    model.setMarks([nodes(data)])
    model.flush()
    model.setMarks([nodes(data, { key: 'group' })])
    const byGroup = model.flush().nodes
    expect(keys(byGroup.added)).toEqual(['x', 'y'])
    expect(keys(byGroup.removed)).toEqual(['a', 'b'])
    let suffix = '1'
    const marks = () => {
      const end = suffix
      return [nodes(data, { key: (datum) => `${datum.id}${end}` })]
    }
    model.setMarks(marks())
    expect(keys(model.flush().nodes.added)).toEqual(['a1', 'b1'])
    suffix = '2'
    model.setMarks(marks())
    expect(keys(model.flush().nodes.added)).toEqual(['a2', 'b2'])
  })

  it('reads an iterable that is not an array again in each new mark', () => {
    const model = createGraphModel()
    const rows = new Map([['a', item('a')]])
    const data: Iterable<Item> = { [Symbol.iterator]: () => rows.values() }
    const set = new Set([link('ab', 'a', 'b')])
    model.setMarks([nodes(data), edges(set, linkOptions)])
    model.flush()
    rows.set('b', item('b'))
    set.add(link('ba', 'b', 'a'))
    model.setMarks([nodes(data), edges(set, linkOptions)])
    const changes = model.flush()
    expect(keys(changes.nodes.added)).toEqual(['b'])
    expect(keys(changes.edges.added).toSorted()).toEqual(['ab', 'ba'])
  })

  it('reads a new array, not one changed in place, and warns about its length once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const model = createGraphModel()
    const data = [item('a'), item('b')]
    model.setMarks([nodes(data)])
    model.flush()
    data[1] = item('b', 'changed')
    model.setMarks([nodes(data)])
    expect(model.flush().nodes).toEqual({ added: [], updated: [], removed: [] })
    expect(warn).not.toHaveBeenCalled()
    data.push(item('c'))
    model.setMarks([nodes(data)])
    model.setMarks([nodes(data)])
    expect(model.flush().nodes).toEqual({ added: [], updated: [], removed: [] })
    expect(warn.mock.calls).toEqual([
      [
        'graph: the array of a nodes() mark changed in place, which is not read again: pass a new array',
      ],
    ])
    model.setMarks([nodes([...data])])
    const changes = model.flush().nodes
    expect(keys(changes.added)).toEqual(['c'])
    expect(keys(changes.updated)).toEqual(['b'])
    warn.mockRestore()
  })

  it('keeps the problems of an array through rebuilt and reordered marks', () => {
    const schedule = vi.fn()
    const model = createGraphModel({ schedule })
    const unkeyed = { group: 'x' } as unknown as Item
    const left = [item('a', 'left'), item('a', 'again'), unkeyed]
    const right = [item('a', 'right'), item('b')]
    model.setMarks([nodes(left), nodes(right)])
    model.flush()
    const problems = issuesOf(model)
    expect(problems.map((issue) => issue.type)).toEqual([
      'duplicate-key',
      'missing-key',
      'duplicate-key',
    ])
    const version = model.issueVersion
    schedule.mockClear()
    model.setMarks([nodes(left), nodes(right)])
    model.flush()
    expect(model.issueVersion).toBe(version)
    expect(schedule).not.toHaveBeenCalled()
    expect(issuesOf(model)).toEqual(problems)
    model.setMarks([nodes(right), nodes(left)])
    expect(keys(model.flush().nodes.updated).toSorted()).toEqual(['a', 'b'])
    expect(model.node('a')?.datum).toBe(right[0])
    expect(issuesOf(model)).toHaveLength(3)
    model.setMarks([nodes(right)])
    model.flush()
    expect(issuesOf(model)).toEqual([])
  })

  it('reports nothing when a rebuilt mark sets options to undefined', () => {
    const model = createGraphModel()
    const data = [item('a'), item('b')]
    const links = [link('ab', 'a', 'b')]
    model.setMarks([nodes(data, { color: 'group' }), edges(links, linkOptions)])
    model.flush()
    model.setMarks([
      nodes(data, { color: 'group', size: undefined, label: undefined }),
      edges(links, { ...linkOptions, width: undefined, merge: undefined, aggregate: undefined }),
    ])
    const changes = model.flush()
    expect(changes.nodes).toEqual({ added: [], updated: [], removed: [] })
    expect(changes.edges).toEqual({ added: [], updated: [], removed: [], pending: [] })
  })

  it('updates every element of a mark whose options change', () => {
    const model = createGraphModel()
    const data = [item('a'), item('b')]
    model.setMarks([nodes(data, { color: 'group' })])
    model.flush()
    model.setMarks([nodes(data, { color: 'id' })])
    expect(keys(model.flush().nodes.updated)).toEqual(['a', 'b'])
  })

  it('keeps an edge pending until both endpoints exist', () => {
    const model = createGraphModel()
    const links = edges([link('ab', 'a', 'b')], linkOptions)
    model.setMarks([nodes([item('a')]), links])
    const first = model.flush()
    expect(first.edges.added).toEqual([])
    expect(first.edges.pending).toEqual(['ab'])
    expect(model.pendingEdges()).toEqual(['ab'])
    expect(model.edge('ab')).toBeUndefined()

    model.setMarks([nodes([item('a'), item('b')]), links])
    const second = model.flush()
    expect(second.edges.added).toEqual([{ key: 'ab', index: 0 }])
    expect(second.edges.pending).toEqual([])
    expect(model.pendingEdges()).toEqual([])
  })

  it('makes edges pending when an endpoint disappears', () => {
    const model = createGraphModel()
    const links = edges([link('ab', 'a', 'b'), link('bb', 'b', 'b')], linkOptions)
    model.setMarks([nodes([item('a'), item('b')]), links])
    model.flush()
    model.setMarks([nodes([item('a')]), links])
    const changes = model.flush()
    expect(keys(changes.nodes.removed)).toEqual(['b'])
    expect(keys(changes.edges.removed)).toEqual(['ab', 'bb'])
    expect(changes.edges.pending).toEqual(['ab', 'bb'])
    expect(model.edgesOf('a')).toEqual([])
  })

  it('moves an edge whose endpoints change', () => {
    const model = createGraphModel()
    const data = nodes([item('a'), item('b'), item('c')])
    model.setMarks([data, edges([link('e', 'a', 'b')], linkOptions)])
    model.flush()
    model.setMarks([data, edges([link('e', 'a', 'c')], linkOptions)])
    const changes = model.flush()
    expect(changes.edges.updated).toEqual([{ key: 'e', index: 0 }])
    expect(model.endpoints('e')).toEqual({ source: 'a', target: 'c' })
    expect(model.neighbors('b')).toEqual([])
    expect(model.neighbors('c')).toEqual(['a'])
  })

  it('keeps missing and duplicate keys while they are present, and the first owner', () => {
    const model = createGraphModel()
    const first = item('a', 'first')
    const unkeyed = { group: 'x' } as unknown as Item
    const data = nodes([first, item('a', 'second'), item('a', 'again'), unkeyed])
    model.setMarks([data, nodes([item('a', 'third')])])
    const version = model.issueVersion
    model.flush()
    expect(issuesOf(model)).toEqual([
      { type: 'duplicate-key', kind: 'nodes', key: 'a' },
      { type: 'missing-key', kind: 'nodes', datum: unkeyed },
      { type: 'duplicate-key', kind: 'nodes', key: 'a' },
    ])
    expect(model.issueVersion).toBeGreaterThan(version)
    expect(model.node('a')?.datum).toBe(first)
    const settled = model.issueVersion
    model.flush()
    expect(model.issueVersion).toBe(settled)
    expect(issuesOf(model)).toHaveLength(3)
    model.setMarks([data])
    model.flush()
    expect(issuesOf(model)).toEqual([
      { type: 'duplicate-key', kind: 'nodes', key: 'a' },
      { type: 'missing-key', kind: 'nodes', datum: unkeyed },
    ])
    model.setMarks([nodes([first])])
    model.flush()
    expect(issuesOf(model)).toEqual([])
  })

  it('schedules a flush when only the issues change', () => {
    const schedule = vi.fn()
    const model = createGraphModel({ schedule })
    const first = item('a')
    model.setMarks([nodes([first, item('a', 'second')])])
    model.flush()
    schedule.mockClear()
    model.setMarks([nodes([first])])
    expect(schedule).toHaveBeenCalled()
    model.flush()
    expect(issuesOf(model)).toEqual([])
  })

  it('keeps a duplicate key across live sources until one of them drops it', () => {
    const left = createLiveSource<Item>([{ type: 'insert', key: 'a', value: item('a') }])
    const right = createLiveSource<Item>([{ type: 'insert', key: 'a', value: item('a', 'b') }])
    const model = createGraphModel()
    model.setMarks([nodes(left.source), nodes(right.source)])
    model.flush()
    expect(issuesOf(model)).toEqual([{ type: 'duplicate-key', kind: 'nodes', key: 'a' }])
    right.emit([{ type: 'delete', key: 'a', value: item('a', 'b') }])
    model.flush()
    expect(issuesOf(model)).toEqual([])
  })

  it('counts edges with both ends and edges that wait', () => {
    const model = createGraphModel()
    model.setMarks([
      nodes([item('a'), item('b')]),
      edges([link('ab', 'a', 'b'), link('ac', 'a', 'c'), link('bb', 'b', 'b')], linkOptions),
    ])
    model.flush()
    expect([model.nodeCount, model.edgeCount, model.pendingCount]).toEqual([2, 2, 1])
    model.setMarks([
      nodes([item('a'), item('c')]),
      edges([link('ab', 'a', 'b'), link('ac', 'a', 'c'), link('bb', 'b', 'b')], linkOptions),
    ])
    model.flush()
    expect([model.nodeCount, model.edgeCount, model.pendingCount]).toEqual([2, 1, 2])
    model.setMarks([nodes([item('a'), item('c')]), edges([link('ac', 'a', 'c')], linkOptions)])
    model.flush()
    expect([model.nodeCount, model.edgeCount, model.pendingCount]).toEqual([2, 1, 0])
  })

  it('never reuses an index inside the flush that frees it', () => {
    const model = createGraphModel()
    model.setMarks([nodes([item('a'), item('b')])])
    model.flush()
    model.setMarks([nodes([item('b'), item('c')])])
    expect(model.flush().nodes.added).toEqual([{ key: 'c', index: 2 }])
    model.setMarks([nodes([item('b'), item('c'), item('d')])])
    expect(model.flush().nodes.added).toEqual([{ key: 'd', index: 0 }])
  })

  it('answers neighborhood queries with loops and parallel edges', () => {
    const model = createGraphModel()
    model.setMarks([
      nodes([item('a'), item('b'), item('c')]),
      edges(
        [link('ab', 'a', 'b'), link('ba', 'b', 'a'), link('aa', 'a', 'a'), link('ax', 'a', 'x')],
        linkOptions,
      ),
    ])
    model.flush()
    expect(model.neighbors('a').sort()).toEqual(['a', 'b'])
    expect(model.edgesOf('a').sort()).toEqual(['aa', 'ab', 'ba'])
    expect(model.endpoints('ba')).toEqual({ source: 'b', target: 'a' })
    expect(model.endpoints('ax')).toBeUndefined()
    expect([...model.edges()].map((edge) => edge.key)).toEqual(['ab', 'ba', 'aa'])
  })

  it('applies live changes on flush only', () => {
    const model = createGraphModel()
    const live = createLiveSource<Item>([{ type: 'insert', key: 'a', value: item('a') }])
    model.setMarks([nodes(live.source)])
    expect(model.node('a')).toBeUndefined()
    expect(keys(model.flush().nodes.added)).toEqual(['a'])

    live.emit([
      { type: 'insert', key: 'b', value: item('b') },
      { type: 'update', key: 'a', value: item('a', 'z') },
    ])
    expect(model.node('b')).toBeUndefined()
    const changes = model.flush()
    expect(keys(changes.nodes.added)).toEqual(['b'])
    expect(keys(changes.nodes.updated)).toEqual(['a'])

    live.emit([{ type: 'delete', key: 'a', value: item('a', 'z') }])
    expect(keys(model.flush().nodes.removed)).toEqual(['a'])
  })

  it('keeps a live subscription when the definition is rebuilt', () => {
    const model = createGraphModel()
    const live = createLiveSource<Item>()
    const subscribe = vi.spyOn(live.source, 'subscribeChanges')
    model.setMarks([nodes(live.source, { color: 'group' })])
    model.setMarks([nodes(live.source, { color: 'group' })])
    expect(subscribe).toHaveBeenCalledTimes(1)
  })

  it('unsubscribes a live source that leaves the definition', () => {
    const model = createGraphModel()
    const live = createLiveSource<Item>([{ type: 'insert', key: 'a', value: item('a') }])
    model.setMarks([nodes(live.source)])
    model.flush()
    model.setMarks([nodes([item('b')])])
    expect(live.subscribed).toBe(false)
    const changes = model.flush()
    expect(keys(changes.nodes.removed)).toEqual(['a'])
    expect(keys(changes.nodes.added)).toEqual(['b'])
  })

  it('reports only what differs when a live source replaces another', () => {
    const model = createGraphModel()
    const a = item('a')
    const b = item('b')
    const c = item('c')
    const first = createLiveSource<Item>([
      { type: 'insert', key: 'a', value: a },
      { type: 'insert', key: 'b', value: b },
    ])
    model.setMarks([nodes(first.source), edges([link('bc', 'b', 'c')], linkOptions)])
    const initial = model.flush()
    const index = model.node('a')?.index
    expect(initial.edges.pending).toEqual(['bc'])

    const second = createLiveSource<Item>([
      { type: 'insert', key: 'a', value: a },
      { type: 'insert', key: 'c', value: c },
    ])
    model.setMarks([nodes(second.source), edges([link('bc', 'b', 'c')], linkOptions)])
    expect(first.subscribed).toBe(false)
    const changes = model.flush()
    expect(keys(changes.nodes.added)).toEqual(['c'])
    expect(keys(changes.nodes.removed)).toEqual(['b'])
    expect(changes.nodes.updated).toEqual([])
    expect(changes.edges.added).toEqual([])
    expect(model.node('a')?.index).toBe(index)
  })

  it('keeps the rows of an unflushed array that a live source replaces', () => {
    const model = createGraphModel()
    const a = item('a')
    const b = item('b')
    model.setMarks([nodes([a, b])])
    const live = createLiveSource<Item>([
      { type: 'insert', key: 'a', value: a },
      { type: 'insert', key: 'b', value: b },
    ])
    model.setMarks([nodes(live.source)])
    const changes = model.flush()
    expect(keys(changes.nodes.added).sort()).toEqual(['a', 'b'])
    expect(model.node('b')?.datum).toBe(b)
  })

  it('subscribes the next live source before releasing the previous one', () => {
    const model = createGraphModel()
    const order: string[] = []
    const tracked = (name: string): LiveSource<Item> => ({
      subscribeChanges() {
        order.push(`subscribe ${name}`)
        return { unsubscribe: () => order.push(`unsubscribe ${name}`) }
      },
    })
    model.setMarks([nodes(tracked('first'))])
    model.setMarks([nodes(tracked('second'))])
    expect(order).toEqual(['subscribe first', 'subscribe second', 'unsubscribe first'])
  })

  it('diffs against the last flushed source after several replacements', () => {
    const schedule = vi.fn()
    const model = createGraphModel({ schedule })
    const a = item('a')
    model.setMarks([nodes(createLiveSource<Item>([{ type: 'insert', key: 'a', value: a }]).source)])
    model.flush()
    schedule.mockClear()
    const empty = createLiveSource<Item>()
    model.setMarks([nodes(empty.source)])
    expect(schedule).toHaveBeenCalled()
    model.setMarks([nodes(createLiveSource<Item>([{ type: 'insert', key: 'a', value: a }]).source)])
    expect(model.flush().nodes).toEqual({ added: [], updated: [], removed: [] })
    model.setMarks([nodes(empty.source)])
    expect(keys(model.flush().nodes.removed)).toEqual(['a'])
  })

  it('updates every element when a live source is replaced with new options', () => {
    const model = createGraphModel()
    const a = item('a')
    const live = () => createLiveSource<Item>([{ type: 'insert', key: 'a', value: a }]).source
    model.setMarks([nodes(live(), { color: 'group' })])
    model.flush()
    model.setMarks([nodes(live(), { label: 'id' })])
    const changes = model.flush()
    expect(keys(changes.nodes.updated)).toEqual(['a'])
    expect(model.node('a')?.mark.options).toEqual({ label: 'id' })
  })

  it('reads the current mark of a rebuilt definition without touching its elements', () => {
    const model = createGraphModel()
    const list = [item('a'), item('b')]
    model.setMarks([nodes(list, { color: 'group' })])
    model.flush()
    const mark = nodes(list, { color: 'group' })
    model.setMarks([mark])
    expect(model.flush().nodes.updated).toEqual([])
    expect(model.node('b')?.mark).toBe(mark)
  })

  it('restyles a key that leaves and comes back under new options before the flush', () => {
    const model = createGraphModel()
    const a = item('a')
    const b = item('b')
    model.setMarks([nodes([a, b], { color: 'group' })])
    model.flush()
    model.setMarks([nodes([a], { color: 'id' })])
    model.setMarks([nodes([a, b], { color: 'id' })])
    expect(keys(model.flush().nodes.updated).sort()).toEqual(['a', 'b'])
  })

  it('restyles the rows of a replaced live source whose options change before the flush', () => {
    const model = createGraphModel()
    const a = item('a')
    const rows = () => createLiveSource<Item>([{ type: 'insert', key: 'a', value: a }]).source
    model.setMarks([nodes(rows(), { color: 'group' })])
    model.flush()
    const next = rows()
    model.setMarks([nodes(next, { color: 'group' })])
    model.setMarks([nodes(next, { color: 'id' })])
    expect(keys(model.flush().nodes.updated)).toEqual(['a'])
  })

  it('restyles the rows when an array with new options replaces a live source', () => {
    const model = createGraphModel()
    const a = item('a')
    const ab = link('ab', 'a', 'b')
    const live = createLiveSource<Item>([{ type: 'insert', key: 'a', value: a }])
    const liveLinks = createLiveSource<Link>([{ type: 'insert', key: 'ab', value: ab }])
    const others = nodes([item('b')])
    model.setMarks([
      others,
      nodes(live.source, { color: 'group' }),
      edges(liveLinks.source, linkOptions),
    ])
    model.flush()
    model.setMarks([others, nodes([a], { color: 'id' }), edges([ab], { ...linkOptions, width: 4 })])
    const changes = model.flush()
    expect(keys(changes.nodes.updated)).toEqual(['a'])
    expect(keys(changes.edges.updated)).toEqual(['ab'])
  })

  it('restyles nothing when options change and change back before the flush', () => {
    const model = createGraphModel()
    const data = [item('a')]
    model.setMarks([nodes(data, { color: 'group' })])
    model.flush()
    model.setMarks([nodes(data, { color: 'id' })])
    model.setMarks([nodes(data, { color: 'group' })])
    expect(model.flush().nodes.updated).toEqual([])
  })

  it('compares nested options by content and functions by identity', () => {
    const model = createGraphModel()
    const data = [item('a')]
    const links = [link('aa', 'a', 'a')]
    const color = (datum: Item) => datum.group
    const marks = (size: number, read: (datum: Item) => string) => [
      nodes(data, { label: { text: 'id', size }, image: { src: 'a.svg' }, color: read }),
      edges(links, { ...linkOptions, ends: { source: { width: 2, label: { text: 'id' } } } }),
    ]
    model.setMarks(marks(12, color))
    model.flush()
    model.setMarks(marks(12, color))
    const same = model.flush()
    expect(same.nodes.updated).toEqual([])
    expect(same.edges.updated).toEqual([])
    model.setMarks(marks(14, color))
    expect(keys(model.flush().nodes.updated)).toEqual(['a'])
    model.setMarks(marks(14, (datum) => datum.group))
    expect(keys(model.flush().nodes.updated)).toEqual(['a'])
  })

  it('reads the mark of the last flush for the records of a mark that left', () => {
    const model = createGraphModel()
    const second = nodes([item('b')])
    model.setMarks([nodes([item('a')]), second])
    model.flush()
    model.setMarks([nodes([item('a')])])
    expect(model.node('b')?.mark).toBe(second)
    model.flush()
    expect(model.node('b')).toBeUndefined()
  })

  it('reports live changes without a valid key and keeps flushing', () => {
    const schedule = vi.fn()
    const model = createGraphModel({ schedule })
    const unkeyed = item('x')
    const live = createLiveSource<Item>([
      { type: 'insert', key: undefined as unknown as Key, value: unkeyed },
      { type: 'insert', key: 'b', value: item('b') },
    ])
    model.setMarks([nodes(live.source)])
    expect(() => model.flush()).not.toThrow()
    expect(model.node('b')).toBeDefined()
    expect(issuesOf(model)).toEqual([{ type: 'missing-key', kind: 'nodes', datum: unkeyed }])
    schedule.mockClear()
    const version = model.issueVersion
    live.emit([{ type: 'update', key: Number.NaN, value: unkeyed }])
    expect(schedule).toHaveBeenCalled()
    expect(() => model.flush()).not.toThrow()
    expect(model.issueVersion).toBeGreaterThan(version)
    expect(issuesOf(model)).toHaveLength(2)
    live.emit([
      { type: 'delete', key: undefined as unknown as Key, value: unkeyed },
      { type: 'delete', key: Number.NaN, value: unkeyed },
    ])
    model.flush()
    expect(issuesOf(model)).toEqual([])
    expect(model.node('b')).toBeDefined()
  })

  it('leaves its sources as they were when a live source fails to subscribe', () => {
    const model = createGraphModel()
    const kept = createLiveSource<Item>([{ type: 'insert', key: 'a', value: item('a') }])
    const fresh = createLiveSource<Item>()
    const failing = <T>(): LiveSource<T> => ({
      subscribeChanges() {
        throw new Error('offline')
      },
    })
    model.setMarks([nodes(kept.source), edges([link('ab', 'a', 'b')], linkOptions)])
    model.flush()
    expect(() => model.setMarks([nodes(fresh.source), nodes(failing<Item>())])).toThrow('offline')
    expect(fresh.subscribed).toBe(false)
    expect(kept.subscribed).toBe(true)
    expect(() =>
      model.setMarks([nodes(fresh.source), edges(failing<Link>(), linkOptions)]),
    ).toThrow('offline')
    expect(fresh.subscribed).toBe(false)
    kept.emit([{ type: 'insert', key: 'b', value: item('b') }])
    const changes = model.flush()
    expect(keys(changes.nodes.added)).toEqual(['b'])
    expect(keys(changes.edges.added)).toEqual(['ab'])
  })

  it('schedules a flush whenever work is queued', () => {
    const schedule = vi.fn()
    const model = createGraphModel({ schedule })
    const live = createLiveSource<Item>()
    const mark = nodes(live.source)
    model.setMarks([mark])
    expect(schedule).not.toHaveBeenCalled()
    live.emit([{ type: 'insert', key: 'a', value: item('a') }])
    expect(schedule).toHaveBeenCalledTimes(1)
    model.flush()
    model.setMarks([mark])
    expect(schedule).toHaveBeenCalledTimes(1)
  })

  it('keeps adjacency, indices and pending edges consistent through random batches', () => {
    let state = 7
    const next = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0
      return state / 4294967296
    }
    const pick = (count: number) => Math.floor(next() * count)
    const randomNodes = () =>
      Array.from({ length: pick(12) }, () => item(`n${pick(16)}`, `g${pick(3)}`))
    const randomEdges = () =>
      Array.from({ length: pick(20) }, () => link(`e${pick(30)}`, `n${pick(18)}`, `n${pick(18)}`))
    const model = createGraphModel()
    const live = createLiveSource<Item>()
    const liveItems = new Map<string, Item>()
    const liveMark = nodes(live.source)
    let firstItems: Item[] = []
    let secondItems: Item[] = []
    let links: Link[] = []
    let moreLinks: Link[] = []
    let first = nodes(firstItems)
    let second = nodes(secondItems)
    let linkMark = edges(links, linkOptions)
    let moreLinkMark = edges(moreLinks, linkOptions)
    const apply = () => model.setMarks([first, second, liveMark, linkMark, moreLinkMark])
    apply()
    for (let round = 0; round < 300; round++) {
      for (let batch = 0; batch < 1 + pick(2); batch++) {
        const roll = next()
        if (roll < 0.3) {
          firstItems = randomNodes()
          first = nodes(firstItems)
        } else if (roll < 0.45) {
          secondItems = randomNodes()
          second = nodes(secondItems)
        } else if (roll < 0.75) {
          links = randomEdges()
          linkMark = edges(links, linkOptions)
        } else if (roll < 0.85) {
          moreLinks = randomEdges()
          moreLinkMark = edges(moreLinks, linkOptions)
        } else {
          const key = `n${pick(16)}`
          const known = liveItems.get(key)
          if (known && next() < 0.5) {
            live.emit([{ type: 'delete', key, value: known }])
            liveItems.delete(key)
          } else {
            const value = item(key, `g${pick(3)}`)
            live.emit([{ type: known ? 'update' : 'insert', key, value }])
            liveItems.set(key, value)
          }
        }
        if (next() < 0.5) {
          secondItems = [...secondItems]
          second = nodes(secondItems)
        }
        if (next() < 0.5) {
          links = [...links]
          linkMark = edges(links, linkOptions)
        }
        apply()
      }
      model.flush()
      const present = new Map<string, Item>()
      for (const list of [firstItems, secondItems, liveItems.values()]) {
        for (const each of list) if (!present.has(each.id)) present.set(each.id, each)
      }
      const known = new Map<string, Link>()
      for (const list of [links, moreLinks]) {
        for (const each of list) if (!known.has(each.id)) known.set(each.id, each)
      }
      const visible = [...known.values()].filter(
        (each) => present.has(each.from) && present.has(each.to),
      )
      expect(new Set([...model.nodes()].map((node) => node.key))).toEqual(new Set(present.keys()))
      for (const node of model.nodes()) expect(model.nodeAt(node.index)).toBe(node)
      expect(new Set([...model.edges()].map((edge) => edge.key))).toEqual(
        new Set(visible.map((each) => each.id)),
      )
      const pending = [...known.keys()].filter((key) => !visible.some((each) => each.id === key))
      expect(new Set(model.pendingEdges())).toEqual(new Set(pending))
      for (const edge of model.edges()) {
        expect(model.edgeAt(edge.index)).toBe(edge)
        expect(edge.sourceIndex).toBe(model.node(edge.source)?.index)
        expect(edge.targetIndex).toBe(model.node(edge.target)?.index)
      }
      for (const key of present.keys()) {
        const touching = visible.filter((each) => each.from === key || each.to === key)
        expect(model.edgesOf(key).sort()).toEqual(touching.map((each) => each.id).sort())
        const around = new Set(touching.map((each) => (each.from === key ? each.to : each.from)))
        expect(model.neighbors(key).sort()).toEqual([...around].sort())
      }
    }
  })

  it('loads a single array per kind like any other batch', () => {
    let state = 5
    const next = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0
      return state / 4294967296
    }
    const pick = (count: number) => Math.floor(next() * count)
    const randomNodes = () =>
      Array.from({ length: pick(40) }, () =>
        next() < 0.05 ? ({ group: 'x' } as unknown as Item) : item(`n${pick(30)}`, `g${pick(3)}`),
      )
    const randomEdges = () =>
      Array.from({ length: pick(60) }, () =>
        next() < 0.05
          ? ({ id: `e${pick(80)}`, from: 'n1' } as unknown as Link)
          : link(`e${pick(80)}`, `n${pick(34)}`, `n${pick(34)}`),
      )
    const snapshot = (model: ReturnType<typeof createGraphModel>, changes: unknown) => ({
      changes,
      nodes: [...model.nodes()].map((node) => [node.key, node.index]),
      edges: [...model.edges()].map((edge) => [edge.key, edge.sourceIndex, edge.targetIndex]),
      pending: model.pendingEdges().sort(),
      around: Array.from({ length: 34 }, (_, n) => [
        model.edgesOf(`n${n}`).sort(),
        model.neighbors(`n${n}`).sort(),
      ]),
    })
    for (let run = 0; run < 60; run++) {
      const alone = createGraphModel()
      const shared = createGraphModel()
      const empty = nodes<Item>([])
      const none = edges<Link>([], linkOptions)
      for (let round = 0; round < 4; round++) {
        const nodeMark = nodes(randomNodes())
        const edgeMark = edges(randomEdges(), linkOptions)
        alone.setMarks([nodeMark, edgeMark])
        shared.setMarks([nodeMark, empty, edgeMark, none])
        expect(snapshot(alone, alone.flush())).toEqual(snapshot(shared, shared.flush()))
      }
    }
  })

  it('releases everything on destroy', () => {
    const model = createGraphModel()
    const live = createLiveSource<Item>()
    model.setMarks([nodes(live.source), nodes([item('a')])])
    model.flush()
    model.destroy()
    expect(live.subscribed).toBe(false)
    expect([...model.nodes()]).toEqual([])
  })
})
