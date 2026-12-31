import { defineGraph, edges, type Key, nodes } from '@bruno00o/graph'
import { force } from '@bruno00o/graph/layouts/force'
import { Graph, type GraphInstance, type GraphOf } from '@bruno00o/graph/react'
import { type Ref, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { messages } from './messages'
import { type Item, items, type Link, links } from './recipes'
import '../shared/overlays.css'
import './table.css'

type Column = 'name' | 'kind' | 'links'

interface Order {
  readonly column: Column
  readonly descending: boolean
}

interface Visit {
  readonly keys: readonly Key[]
  readonly read: boolean
}

const columns: readonly Column[] = ['name', 'kind', 'links']
const recipeCount = items.filter((item) => item.kind === 'recipe').length
const byKey = new Map<Key, Item>(items.map((item) => [item.id, item]))

const linked = (key: Key): string[] =>
  links
    .filter((link) => link.recipe === key || link.ingredient === key)
    .map((link) => (link.recipe === key ? link.ingredient : link.recipe))
    .sort()

const definition = defineGraph({
  marks: [
    edges<Link>(links, { source: 'recipe', target: 'ingredient' }),
    nodes<Item>(items, {
      color: 'kind',
      shape: (item) => (item.kind === 'recipe' ? 'square' : 'circle'),
      size: 'links',
      label: 'name',
    }),
  ],
  scales: { size: { range: [8, 20] } },
  states: { off: { hide: true } },
  interaction: { select: 'single' },
  layout: force(),
})

type Instance = GraphOf<typeof definition>

function search(query: string): ReadonlySet<Key> {
  const wanted = query.trim().toLowerCase()
  const found = items.filter((item) => item.name.toLowerCase().includes(wanted))
  return new Set(found.flatMap((item) => [item.id, ...linked(item.id)]))
}

function sort(shown: ReadonlySet<Key>, { column, descending }: Order): Item[] {
  const direction = descending ? -1 : 1
  return items
    .filter((item) => shown.has(item.id))
    .sort((a, b) => {
      const order =
        column === 'links' ? a.links - b.links : a[column].localeCompare(b[column], 'en')
      return order * direction || a.name.localeCompare(b.name, 'en')
    })
}

export function Example({ ref }: { readonly ref: Ref<GraphInstance | null> }) {
  const [graph, setGraph] = useState<Instance | null>(null)
  const [query, setQuery] = useState('flour')
  const [order, setOrder] = useState<Order>({ column: 'name', descending: false })
  const [chosen, setChosen] = useState<Key | null>('Bread')
  const [visit, setVisit] = useState<Visit | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const row = useRef<HTMLTableRowElement>(null)
  const title = useRef<HTMLHeadingElement>(null)

  const shown = useMemo(() => search(query), [query])
  const rows = useMemo(() => sort(shown, order), [shown, order])
  const item = chosen === null ? undefined : byKey.get(chosen)

  const attach = useCallback(
    (instance: Instance | null) => {
      setGraph(instance)
      if (typeof ref === 'function') ref(instance)
      else if (ref) ref.current = instance
    },
    [ref],
  )

  useEffect(() => {
    const hidden = items.filter((other) => !shown.has(other.id)).map((other) => other.id)
    graph?.states.set('off', { nodes: hidden })
  }, [graph, shown])

  useEffect(() => {
    if (!graph || !visit) return
    graph.view.fit({ nodes: visit.keys, padding: 40, maxZoom: 2, duration: 400 })
    if (visit.read) title.current?.focus()
  }, [graph, visit])

  useEffect(() => {
    const box = scroller.current
    const line = row.current
    if (chosen === null || !box || !line) return
    const head = box.querySelector('thead')?.offsetHeight ?? 0
    const above = line.offsetTop - head
    const below = line.offsetTop + line.offsetHeight - box.clientHeight
    if (box.scrollTop > above) box.scrollTop = above
    else if (box.scrollTop < below) box.scrollTop = below
  }, [chosen])

  const filter = (text: string) => {
    setQuery(text)
    setVisit({ keys: [...search(text)], read: false })
  }

  const choose = (key: Key, read: boolean) => {
    const near = [key, ...linked(key)]
    const inside = shown.has(key)
    if (!inside) setQuery('')
    setChosen(key)
    setVisit({ keys: inside ? near.filter((other) => shown.has(other)) : near, read })
  }

  const sortBy = (column: Column) =>
    setOrder((current) => ({
      column,
      descending: current.column === column ? !current.descending : column === 'links',
    }))

  return (
    <div className="graph-table">
      <Graph
        ref={attach}
        className="example-graph"
        definition={definition}
        ariaLabel={messages.graphLabel(recipeCount, items.length - recipeCount)}
        selection={{ nodes: chosen === null ? [] : [chosen] }}
        onSelectionChange={({ selection }) => setChosen(selection.nodes.at(-1) ?? null)}
        onLayoutEnd={() => setVisit({ keys: [...shown], read: false })}
      />
      <div className="graph-table-side">
        <div className="graph-table-search">
          <label>
            {messages.search}
            <input
              type="search"
              autoComplete="off"
              placeholder={messages.placeholder}
              value={query}
              onChange={(event) => filter(event.target.value)}
            />
          </label>
          <output>
            {rows.length === 0 ? messages.none : messages.shown(rows.length, items.length)}
          </output>
        </div>
        <div className="graph-table-rows" ref={scroller}>
          <table aria-label={messages.table}>
            <thead>
              <tr>
                {columns.map((column) => {
                  const active = order.column === column
                  const direction = order.descending ? 'descending' : 'ascending'
                  return (
                    <th key={column} scope="col" aria-sort={active ? direction : undefined}>
                      <button type="button" onClick={() => sortBy(column)}>
                        {messages.columns[column]}
                      </button>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ id, name, kind, links: count }) => (
                <tr key={id} ref={id === chosen ? row : undefined}>
                  <th scope="row">
                    <button
                      type="button"
                      aria-current={id === chosen ? 'true' : undefined}
                      onClick={() => choose(id, false)}
                    >
                      {name}
                    </button>
                  </th>
                  <td data-kind={kind}>{messages.kinds[kind]}</td>
                  <td>{messages.links(count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <section className="graph-table-links">
          <h3 ref={title} tabIndex={-1}>
            {item ? messages.linked(item.name, item.kind) : messages.nothingChosen}
          </h3>
          {item && (
            <ul>
              {linked(item.id).map((name) => (
                <li key={name}>
                  <button type="button" onClick={() => choose(name, true)}>
                    {name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
