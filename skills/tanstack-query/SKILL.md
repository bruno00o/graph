---
name: tanstack-query
description: >
  Use when exploring a large graph one neighborhood at a time with
  @bruno00o/graph and TanStack Query: expanding a node on double-click to fetch
  its neighbors, collapsing it to remove what nothing else holds, keeping
  roots, showing which nodes are expanded or loading, listing failed
  expansions and retrying them, caching neighborhoods with query options, and
  typing the nodes and edges that createExploration returns.
metadata:
  purpose: >
    The @bruno00o/graph/query entry point: createExploration, which turns
    neighborhood queries into two live sources and a store of expanded, loading
    and failed nodes, with the mistakes that lose typing, leave roots empty or
    hide errors.
  type: composition
  library: '@bruno00o/graph'
sources:
  - src/query/index.ts
  - src/host/data-status.ts
  - docs/content/docs/(guide)/tanstack-query.mdx
  - docs/content/docs/api/create-exploration.mdx
requires:
  - core
---

# Explore a graph with TanStack Query

Load the core skill first (`intent load @bruno00o/graph#core`): live sources, keys, states and instance events are as in core. This skill covers `createExploration` from `@bruno00o/graph/query`.

Install `@tanstack/query-core` (an optional peer, `^5`) or the adapter of your framework. Each expanded node is one `QueryObserver`, so caching, `staleTime`, retries and invalidation all come from TanStack Query.

## Setup

`createExploration(client, { roots, neighbors })` returns `nodes` and `edges` (live sources for `nodes()` and `edges()`), a `store`, and `expand`, `collapse`, `toggle`, `retry`, `reset` and `destroy`.

- `roots`: keys expanded at once and never removed.
- `neighbors(key)`: the query options for the neighborhood of a node. Its data is `{ nodes, edges }` and includes the node itself.
- Items are keyed by their `id` field. Pass `nodeKey` and `edgeKey` (a field name or a function) when they have none.

```ts
import { defineGraph, edges, type Key, mountGraph, nodes } from '@bruno00o/graph'
import { createExploration } from '@bruno00o/graph/query'
import { QueryClient } from '@tanstack/query-core'

type Person = { id: string; name: string; group: string }
type Relation = { id: string; from: string; to: string }

declare function fetchNeighbors(key: Key): Promise<{ nodes: Person[]; edges: Relation[] }>

const neighbors = (key: Key) => ({
  queryKey: ['neighbors', key],
  queryFn: () => fetchNeighbors(key),
  staleTime: Number.POSITIVE_INFINITY,
})

const exploration = createExploration<Person, Relation>(new QueryClient(), {
  roots: ['n1'],
  neighbors,
})

const definition = defineGraph({
  marks: [
    edges(exploration.edges, { source: 'from', target: 'to' }),
    nodes(exploration.nodes, { color: 'group', label: 'name' }),
  ],
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Explored graph' })

graph.on('doubleclick', ({ target }) => {
  if (target?.kind === 'node') exploration.toggle(target.key)
})
```

Result: the root's neighborhood appears, a double-click on a node fetches and adds its neighbors next to it, and a second one removes what only that expansion holds. Nothing is fetched until a mark subscribes to the sources, so creating an exploration has no side effect.

## Core Patterns

### Type the nodes and edges

TypeScript cannot infer the types from a plain query-options object: pass them as type arguments, as above. With `queryOptions` from a TanStack Query adapter (`@tanstack/react-query`, `@tanstack/vue-query`...), they are inferred, `select` included:

```ts
import { edges, type Key, nodes } from '@bruno00o/graph'
import { createExploration } from '@bruno00o/graph/query'
import { QueryClient, queryOptions } from '@tanstack/react-query'

type Row = { name: string; links: { id: string; to: string }[] }

declare function fetchRows(key: Key): Promise<Row[]>

const neighbors = (key: Key) =>
  queryOptions({
    queryKey: ['rows', key],
    queryFn: () => fetchRows(key),
    select: (rows) => ({
      nodes: rows.map((row) => ({ code: row.name, label: row.name })),
      edges: rows.flatMap((row) => row.links.map((link) => ({ ...link, from: row.name }))),
    }),
  })

const exploration = createExploration(new QueryClient(), {
  roots: ['a'],
  neighbors,
  nodeKey: 'code',
})

export const marks = [
  edges(exploration.edges, { source: 'from', target: 'to' }),
  nodes(exploration.nodes, { label: 'label' }),
]
```

The selected data must be `{ nodes, edges }`. An item whose key is not a string or a finite number is skipped and listed as `missing-key` in `graph.issues()`.

### Show what is expanded, loading or failed

`exploration.store` holds `{ expanded, loading, errors }`: the expanded keys, the keys whose query is fetching, and a `ReadonlyMap` from key to error. Mirror them into free states declared in the definition.

```ts
import { defineGraph, edges, type Key, mountGraph, nodes } from '@bruno00o/graph'
import { createExploration, type ExplorationState } from '@bruno00o/graph/query'
import { QueryClient } from '@tanstack/query-core'

type Person = { id: string; name: string }
type Relation = { id: string; from: string; to: string }

declare function fetchNeighbors(key: Key): Promise<{ nodes: Person[]; edges: Relation[] }>

const exploration = createExploration<Person, Relation>(new QueryClient(), {
  roots: ['n1'],
  neighbors: (key) => ({ queryKey: ['neighbors', key], queryFn: () => fetchNeighbors(key), retry: 1 }),
})

const definition = defineGraph({
  marks: [
    edges(exploration.edges, { source: 'from', target: 'to' }),
    nodes(exploration.nodes, { label: 'name' }),
  ],
  states: {
    expanded: { stroke: 'var(--graph-ink)', strokeWidth: 3 },
    loading: { opacity: 0.45 },
    failed: { outline: 'var(--graph-accent)', outlineWidth: 3 },
  },
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Explored graph' })

const mirror = (state: ExplorationState) => {
  graph.states.set('expanded', { nodes: state.expanded })
  graph.states.set('loading', { nodes: state.loading })
  graph.states.set('failed', { nodes: [...state.errors.keys()] })
}

mirror(exploration.store.state)
exploration.store.subscribe(mirror)
```

The store only notifies changes, so apply its current state once yourself, as above: the roots are already expanded when you subscribe.

### Wait for the data

The graph reads the loading of an exploration like that of any live source: `graph.store.get().data`, `loadingchange` and `await graph.loaded()` follow the queries, later expansions included, and `data.failed` lists the sources when an expansion failed. The first automatic layout and fit wait for the roots (`waitForData`, core skill), so the roots are laid out once, together.

### Retry a failed expansion

`retry(key)` fetches an expanded node's failed query again. It does nothing for a key that is not expanded or has not failed.

```ts
import type { GraphInstance } from '@bruno00o/graph'
import type { Exploration } from '@bruno00o/graph/query'

type Person = { id: string; name: string }
type Relation = { id: string; from: string; to: string }

export function wire(graph: GraphInstance, exploration: Exploration<Person, Relation>) {
  return graph.on('doubleclick', ({ target }) => {
    if (target?.kind !== 'node') return
    if (exploration.store.state.errors.has(target.key)) exploration.retry(target.key)
    else exploration.toggle(target.key)
  })
}
```

A double-click fires two `click` events before `doubleclick`. If you retry on click instead, retry only the keys in `errors`, and skip `toggle` for those keys in the `doubleclick` handler, or a double-click on a failed node retries it twice and collapses it.

### Collapse, reset and refresh

- `collapse(key)` removes the nodes and edges that no other expansion holds. A neighbor shared by two expansions stays until both are collapsed.
- `reset()` collapses everything, then expands the roots again.
- Invalidate `['neighbors', key]` in the QueryClient and the graph updates by difference.

### Seed with a first query, and clean up

A root does not have to be a node. To show a first query result (a start page, a search) and explore from it, use a sentinel root such as `'overview'` and let `neighbors` branch on the key.

```ts
import { defineGraph, edges, type Key, mountGraph, nodes } from '@bruno00o/graph'
import { createExploration } from '@bruno00o/graph/query'
import { QueryClient } from '@tanstack/query-core'

type Person = { id: string; name: string }
type Relation = { id: string; from: string; to: string }

declare function fetchStart(): Promise<{ nodes: Person[]; edges: Relation[] }>
declare function fetchNeighbors(key: Key): Promise<{ nodes: Person[]; edges: Relation[] }>

const exploration = createExploration<Person, Relation>(new QueryClient(), {
  roots: ['overview'],
  neighbors: (key) => ({
    queryKey: ['neighbors', key],
    queryFn: () => (key === 'overview' ? fetchStart() : fetchNeighbors(key)),
  }),
})

const definition = defineGraph({
  marks: [
    edges(exploration.edges, { source: 'from', target: 'to' }),
    nodes(exploration.nodes, { label: 'name' }),
  ],
})
const controller = new AbortController()
const graph = mountGraph(document.body, {
  definition,
  ariaLabel: 'Explored graph',
  signal: controller.signal,
})
const subscription = exploration.store.subscribe(() => {})

graph.on('doubleclick', ({ target }) => {
  if (target?.kind === 'node') exploration.toggle(target.key)
})

window.addEventListener(
  'pagehide',
  () => {
    subscription.unsubscribe()
    controller.abort()
    exploration.destroy()
  },
  { once: true },
)
```

Clean up in this order: the graph, the store subscription (`subscribe` returns an object with `unsubscribe()`, while `graph.on` returns a function), then `exploration.destroy()`.

### Use it in React

Create the exploration once with `useState(() => createExploration(...))`, build the definition from its sources in a `useMemo`, and mirror the store into states in effects:

```tsx
import { defineGraph, edges, type Key, nodes } from '@bruno00o/graph'
import { createExploration, type Exploration } from '@bruno00o/graph/query'
import { Graph, useGraph } from '@bruno00o/graph/react'
import { useQueryClient } from '@tanstack/react-query'
import { useSelector } from '@tanstack/react-store'
import { useEffect, useMemo, useState } from 'react'

type Person = { id: string; name: string }
type Relation = { id: string; from: string; to: string }

declare function fetchNeighbors(key: Key): Promise<{ nodes: Person[]; edges: Relation[] }>

const neighbors = (key: Key) => ({
  queryKey: ['neighbors', key],
  queryFn: () => fetchNeighbors(key),
})

function ExplorationStates({ exploration }: { exploration: Exploration<Person, Relation> }) {
  const graph = useGraph()
  const expanded = useSelector(exploration.store, (state) => state.expanded)
  const loading = useSelector(exploration.store, (state) => state.loading)
  useEffect(() => graph.states.set('expanded', { nodes: expanded }), [graph, expanded])
  useEffect(() => graph.states.set('loading', { nodes: loading }), [graph, loading])
  return null
}

export function Explorer() {
  const client = useQueryClient()
  const [exploration] = useState(() =>
    createExploration<Person, Relation>(client, { roots: ['n1'], neighbors }),
  )
  const definition = useMemo(
    () =>
      defineGraph({
        marks: [
          edges(exploration.edges, { source: 'from', target: 'to' }),
          nodes(exploration.nodes, { label: 'name' }),
        ],
        states: { expanded: { strokeWidth: 3 }, loading: { opacity: 0.45 } },
      }),
    [exploration],
  )
  return (
    <Graph
      definition={definition}
      ariaLabel="Explored graph"
      onDoubleClick={({ target }) => {
        if (target?.kind === 'node') exploration.toggle(target.key)
      }}
    >
      <ExplorationStates exploration={exploration} />
    </Graph>
  )
}
```

To explore a graph database, `neighbors` runs a Cypher query and returns `cypherGraph(result)` (cypher skill).

## Common Mistakes

### HIGH Expecting the types to be inferred from a plain query object

With `{ queryKey, queryFn }` and no type arguments, the nodes have the type `{ readonly id: Key }`, and every option that reads another field fails to compile:

```ts expect-error=TS2769
import { edges, type Key, nodes } from '@bruno00o/graph'
import { createExploration } from '@bruno00o/graph/query'
import { QueryClient } from '@tanstack/query-core'

type Person = { id: string; name: string }
type Relation = { id: string; from: string; to: string }

declare function fetchNeighbors(key: Key): Promise<{ nodes: Person[]; edges: Relation[] }>

const exploration = createExploration(new QueryClient(), {
  roots: ['n1'],
  neighbors: (key: Key) => ({ queryKey: ['neighbors', key], queryFn: () => fetchNeighbors(key) }),
})

nodes(exploration.nodes, { label: 'name' })
edges(exploration.edges, { source: 'from', target: 'to' })
```

Write `createExploration<Person, Relation>(...)`, or use the `queryOptions` of an adapter.

### HIGH Items without an `id` field and no key option

Give `nodeKey` or `edgeKey`, a field name or a function, and put `neighbors` before them in the options object so that the parameter of the function is typed.

### HIGH A neighborhood that does not contain the expanded node

Only the data of a response gives a node its position, label and color. If `neighbors(key)` returns only the neighbors, the root is not drawn and its edges wait. Return the node with its neighbors, and use an `OPTIONAL MATCH` or a left join so that a node with no neighbor is still returned.

### MEDIUM Creating the exploration in render

A new exploration on each render starts every expansion again and replaces both sources. Create it in `useState(() => ...)`, and key the `useMemo` of the definition on it.

### MEDIUM Writing states from the render

`graph.states.set` during a render makes React warn. Mirror the store in a subscription or an effect.

### MEDIUM Not handling errors

A failed expansion stays expanded and nothing marks it on screen. Show `errors` and give the user `retry(key)`. TanStack Query retries 3 times before a query fails: lower `retry` in the options of `neighbors` to show the error sooner.

### MEDIUM A `queryKey` that does not contain the node key

`queryKey: ['neighbors']` for every node returns the same cached neighborhood for all of them. Put the key in it.

### MEDIUM Forgetting to `destroy`

Call `exploration.destroy()` when the page or component goes away, after unmounting the graph.

## Completion

The task is done when:

- `createExploration` is created once, with type arguments or typed `queryOptions`, and `neighbors` returns `{ nodes, edges }` that includes the expanded node;
- expansion is wired to an event, and failures can be seen and retried;
- `expanded`, `loading` and failed states are declared and written from the store, outside render;
- the exploration is destroyed with the page;
- `tsc` accepts the code with no casts.

## References

Every page has a Markdown version: add `.md` to its URL.

- [TanStack Query guide](https://bruno00o.github.io/graph/docs/tanstack-query), [createExploration](https://bruno00o.github.io/graph/docs/api/create-exploration), [Cypher](https://bruno00o.github.io/graph/docs/cypher#explore-with-a-query)
- Examples: [neighborhood exploration](https://bruno00o.github.io/graph/examples/neighborhood-exploration), [loading and errors while exploring](https://bruno00o.github.io/graph/examples/exploration-errors), [expand on double-click](https://bruno00o.github.io/graph/examples/expand-on-double-click)
