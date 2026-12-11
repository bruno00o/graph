import { createCollection, localOnlyCollectionOptions } from '@tanstack/db'
import { describe, expectTypeOf, it } from 'vitest'
import {
  defineGraph,
  edges,
  type GraphInstance,
  groups,
  type HistoryEntry,
  type HistoryInto,
  type HistorySource,
  type HistoryValues,
  type NodeMark,
  nodes,
} from '../index'
import { historyFrom } from '.'

type Item = { id: string; name: string; status: string; weight: number }
type Link = { id: string; from: string; to: string }
type Change = { id: string; node: string; time: number; status?: string; flagged?: boolean }

const items: Item[] = []
const links: Link[] = []
const changes: Change[] = []

describe('history types', () => {
  it('reads the values of entries through a function', () => {
    const history = historyFrom(changes, {
      key: 'node',
      values: (change) => ({ status: change.status }),
    })
    expectTypeOf(history).toEqualTypeOf<HistorySource<{ status: string | undefined }>>()
    const mark = nodes(items, { label: 'name', history })
    expectTypeOf(mark).toEqualTypeOf<NodeMark<Item, undefined, undefined>>()
  })

  it('reads entries already shaped as history entries', () => {
    const entries: HistoryEntry<HistoryValues<Item>>[] = []
    const history = historyFrom(entries)
    expectTypeOf(history).toEqualTypeOf<HistorySource<HistoryValues<Item>>>()
    nodes(items, { history })
    nodes(items, { history: historyFrom([{ key: 'a', time: 1, values: { weight: 2 } }]) })
  })

  it('reads the values of entries from one field', () => {
    type Patch = { id: string; node: string; at: Date; patch: Partial<Item> }
    const patches: Patch[] = []
    const history = historyFrom(patches, { key: 'node', time: 'at', values: 'patch' })
    expectTypeOf(history).toEqualTypeOf<HistorySource<Partial<Item>>>()
    nodes(items, { history })
  })

  it('refuses values that do not belong to the items', () => {
    const wrongType = historyFrom(changes, { key: 'node', values: () => ({ weight: 'heavy' }) })
    // @ts-expect-error
    nodes(items, { history: wrongType })
    const unknownField = historyFrom(changes, { key: 'node', values: () => ({ color: 'red' }) })
    // @ts-expect-error
    nodes(items, { history: unknownField })
    // @ts-expect-error
    historyFrom(changes, { key: 'node', time: 'status', values: () => ({}) })
  })

  it('reads a journal that only gives a presence', () => {
    type Span = { id: string; link: string; time: number; open: boolean }
    const spans: Span[] = []
    const history = historyFrom(spans, { key: 'link', present: 'open' })
    edges(links, { source: 'from', target: 'to', history })
    nodes(items, { history: historyFrom(spans, { key: 'link', present: (span) => span.open }) })
    const both = historyFrom(changes, {
      key: 'node',
      values: (change) => ({ status: change.status }),
      present: 'flagged',
    })
    expectTypeOf(both).toEqualTypeOf<HistorySource<{ status: string | undefined }>>()
    // @ts-expect-error
    historyFrom(spans, { key: 'link' })
    nodes(items, {
      history: historyFrom([{ key: 'a', time: 1, values: {}, present: false }]),
    })
  })

  it('reads values that go into a field of the items', () => {
    type Record = { id: string; data: { status: string; weight: number }; extra?: { a: number } }
    type Journal = {
      id: string
      node: string
      time: number
      after: { status?: string }
      before: { status?: string } | null
      label: string
    }
    const records: Record[] = []
    const journal: Journal[] = []
    const history = historyFrom(journal, {
      key: 'node',
      values: 'after',
      before: 'before',
      into: 'data',
    })
    expectTypeOf(history).toEqualTypeOf<HistorySource<HistoryInto<'data', { status?: string }>>>()
    nodes(records, { history })
    edges(records, { source: 'id', target: 'id', history })
    const read = historyFrom(journal, {
      key: 'node',
      values: (entry) => entry.after,
      before: (entry) => entry.before,
      into: 'data',
    })
    nodes(records, { history: read })
    nodes(records, {
      history: historyFrom([{ key: 'a', time: 1, values: { weight: 2 } }], { into: 'data' }),
    })
    const elsewhere = historyFrom(journal, { key: 'node', values: 'after', into: 'extra' })
    // @ts-expect-error
    nodes(records, { history: elsewhere })
    const unknownField = historyFrom(journal, { key: 'node', values: 'after', into: 'nope' })
    // @ts-expect-error
    nodes(records, { history: unknownField })
    const top = historyFrom(journal, { key: 'node', values: 'after' })
    // @ts-expect-error
    nodes(records, { history: top })
    // @ts-expect-error
    historyFrom(journal, { key: 'node', values: 'after', before: 'label' })
    historyFrom(journal, { key: 'node', values: 'after', before: 'after' })
  })

  it('lets the ends of an edge change', () => {
    const history = historyFrom(changes, { key: 'node', values: () => ({ to: 'b' }) })
    edges(links, { source: 'from', target: 'to', history })
  })

  it('takes a live source of entries', () => {
    const collection = createCollection(
      localOnlyCollectionOptions<Change>({ getKey: (change) => change.id }),
    )
    const history = historyFrom(collection, {
      key: 'node',
      values: (change) => ({ status: change.status }),
    })
    expectTypeOf(history).toEqualTypeOf<HistorySource<{ status: string | undefined }>>()
    nodes(items, { history })
  })

  it('keeps history out of groups', () => {
    const history = historyFrom(changes, { key: 'node', values: () => ({}) })
    // @ts-expect-error
    groups(items, { by: 'status', history })
  })

  it('types the entries a graph reads', () => {
    const definition = defineGraph({
      marks: [nodes(items), edges(links, { source: 'from', target: 'to' })],
    })
    type Instance = GraphInstance<never, (typeof definition.marks)[number]>
    const read = (graph: Instance) => ({
      node: graph.history.of({ kind: 'node', key: 'a' }),
      edge: graph.history.of({ kind: 'edge', key: 'a' }),
      instant: graph.history.instant(),
    })
    expectTypeOf(read).returns.toEqualTypeOf<{
      node: readonly HistoryEntry<HistoryValues<Item>>[]
      edge: readonly HistoryEntry<HistoryValues<Link>>[]
      instant: number
    }>()
  })
})
