---
name: tanstack-db
description: >
  Use when drawing a TanStack DB collection or live query with @bruno00o/graph
  and keeping the graph in step as rows are inserted, updated and deleted,
  knowing when the rows have loaded and showing a loading overlay, filtering
  one large collection with subset instead of a live query, loading rows on demand from the server for the visible nodes or the edges around
  chosen nodes, joining collections into nodes with a live query, or writing the
  positions of dragged or laid out nodes back to a collection, with optimistic
  writes, a pending state or a separate positions collection.
metadata:
  purpose: >
    The @bruno00o/graph integration with TanStack DB: collections and live
    queries as live sources, the subset helper, on-demand loading, and
    persistPositions, with the mistakes that rewrite every node, leave edges
    pointing at nothing or load a whole collection.
  type: composition
  library: '@bruno00o/graph'
sources:
  - src/db/index.ts
  - src/db/subset.ts
  - src/core/live-source.ts
  - src/host/data-status.ts
  - docs/content/docs/(guide)/tanstack-db.mdx
  - docs/content/docs/(guide)/data.mdx
  - docs/content/docs/api/subset.mdx
  - docs/content/docs/api/persist-positions.mdx
  - docs/content/docs/api/history.mdx
requires:
  - core
---

# Draw TanStack DB collections

Load the core skill first (`intent load @bruno00o/graph#core`): marks, channels, keys and `update` are as in core. This skill covers what changes when the data is a TanStack DB collection, and the `@bruno00o/graph/db` entry point.

Install `@tanstack/db` yourself (an optional peer, `^1.0.0-rc.1.3`).

Choose the source of a mark:

| You need | Pass |
| --- | --- |
| The whole collection | The collection |
| One collection with a filter, or an on-demand collection | `subset(collection, where)` |
| A join, `select` or ordering | A live query collection, with `getKey` |

## Setup

A collection or a live query collection goes straight into a mark. Inserted rows appear, updated rows restyle, deleted rows leave, in batches once per frame.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'
import { createCollection, localOnlyCollectionOptions } from '@tanstack/db'

type Item = { id: string; label: string; group: string; weight: number; x: number; y: number }
type Link = { id: string; from: string; to: string }

const items = createCollection(
  localOnlyCollectionOptions({
    getKey: (item: Item) => item.id,
    initialData: [{ id: 'n1', label: 'Node 1', group: 'A', weight: 4, x: 0, y: 0 }],
  }),
)
const links = createCollection(
  localOnlyCollectionOptions({ getKey: (link: Link) => link.id, initialData: [] }),
)

const definition = defineGraph({
  marks: [
    edges(links, { source: 'from', target: 'to' }),
    nodes(items, { x: 'x', y: 'y', color: 'group', size: 'weight', label: 'label' }),
  ],
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Collection graph' })

items.insert({ id: 'n2', label: 'Node 2', group: 'B', weight: 2, x: 40, y: 20 })
links.insert({ id: 'e1', from: 'n1', to: 'n2' })
items.update('n2', (draft) => {
  draft.weight = 9
})
items.delete('n1')
console.log(graph.count())
```

- The key of a node or edge is the key of its row: `getKey` of the collection decides, and the mark takes no `key` option. Edge `source` and `target` must hold those keys.
- An edge whose end is not loaded yet waits and appears when the node arrives. `graph.count().pending` counts waiting edges.
- With `x` and `y` channels, a row whose coordinates change moves its node, animated, and no layout moves it. Without them, nodes are placed by the layout.
- A row whose key is not a string or a finite number is skipped and listed as `missing-key` in `graph.issues()`.
- Do not call `graph.update` for row changes. Call it only to change the definition, such as a different filter.

## Core Patterns

### Know when the rows have loaded

The graph reads the `status` of a collection, with nothing to configure:

| TanStack DB | Graph |
| --- | --- |
| `'idle'` or `'loading'`: the sync has not called `markReady()` | loading |
| `'ready'` | loaded |
| `'error'` or `'crashed'` | failed: the source is listed in `data.failed`, the rows delivered stay drawn |
| a live query whose sources load | loading until the live query is ready |
| `subset` of an on-demand collection while `loadSubset` runs for its `where` | loading, then failed if `loadSubset` rejects |

- `graph.store.get().data` is `{ loading, failed }`, `loadingchange` fires when either changes, and `await graph.loaded()` resolves once the rows are in, also after a failure. In React, `useGraphState((state) => state.data.loading)`.
- A new filter is a new source, so `loading` is `true` again until its rows arrive.
- The first automatic layout and fit wait for the loading sources (`waitForData`, core skill), so a collection that syncs in several batches is laid out once. Do not call `graph.layout.run()` for that.

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'
import { force } from '@bruno00o/graph/layouts/force'
import { createCollection, localOnlyCollectionOptions } from '@tanstack/db'

type Item = { id: string; label: string }

const items = createCollection(
  localOnlyCollectionOptions({ getKey: (item: Item) => item.id, initialData: [] }),
)

const definition = defineGraph({
  marks: [nodes(items, { label: 'label' })],
  layout: force(),
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Collection graph' })

const overlay = document.createElement('p')
overlay.setAttribute('role', 'status')
overlay.textContent = 'Loading'
overlay.hidden = !graph.store.get().data.loading
document.body.append(overlay)

graph.on('loadingchange', ({ loading, failed }) => {
  overlay.hidden = !loading
  if (!loading && failed.length > 0) overlay.textContent = 'Some rows could not be loaded'
})
```

### Filter one collection with `subset`

Choose by what should happen to the nodes filtered out:

- Do not load or draw them: `subset`. A node that leaves the filter is removed and loses its place; when it comes back, it is placed as a new node, from its `x` and `y` or by the layout.
- Hide them and keep their places: leave the source as it is and put their keys in a state with `hide: true`, with `graph.states.set('off', { nodes: keys })`. Use this for a filter people switch back and forth.

`subset(collection, where)` is a live source of the rows that match `where`. The rows are the collection's own objects, so a new subset touches only the difference.

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'
import { subset } from '@bruno00o/graph/db'
import { createCollection, gte, localOnlyCollectionOptions } from '@tanstack/db'

type Item = { id: string; group: string; weight: number; x: number; y: number }

const items = createCollection(
  localOnlyCollectionOptions({ getKey: (item: Item) => item.id, initialData: [] }),
)

const heavy = (minimum: number) => subset(items, (item) => gte(item.weight, minimum))
const define = (minimum: number) =>
  defineGraph({
    marks: [nodes(heavy(minimum), { x: 'x', y: 'y', color: 'group', size: 'weight' })],
  })

const graph = mountGraph(document.body, { definition: define(40), ariaLabel: 'Heavy items' })

graph.update({ definition: define(60) })
```

- When the filter changes, build a new source and pass it in a new definition. Nodes in both stay untouched.
- The operators of `where` (`eq`, `gte`, `inArray`, `and`, `or`, ...) come from `@tanstack/db`.
- In React, build the source in a `useMemo` that depends on the filter, so a render that keeps the filter keeps its subscription.
- On large collections, index the field you filter on (`items.createIndex((item) => item.weight, { indexType: BTreeIndex })`).

### Use a live query for joins, select and ordering

A join keys its rows by the pair of joined keys, which edges cannot point to: always give it a `getKey` that returns the node key.

```ts
import { defineGraph, edges, nodes } from '@bruno00o/graph'
import {
  createCollection,
  createLiveQueryCollection,
  eq,
  gte,
  localOnlyCollectionOptions,
} from '@tanstack/db'

type Item = { id: string; label: string; x: number; y: number }
type Score = { node: string; score: number }
type Link = { id: string; from: string; to: string }

const items = createCollection(
  localOnlyCollectionOptions({ getKey: (item: Item) => item.id, initialData: [] }),
)
const scores = createCollection(
  localOnlyCollectionOptions({ getKey: (row: Score) => row.node, initialData: [] }),
)
const links: Link[] = []

const matching = createLiveQueryCollection({
  getKey: (row) => row.id,
  query: (q) =>
    q
      .from({ item: items })
      .innerJoin({ score: scores }, ({ item, score }) => eq(item.id, score.node))
      .where(({ score }) => gte(score.score, 50))
      .select(({ item, score }) => ({
        id: item.id,
        label: item.label,
        x: item.x,
        y: item.y,
        score: score.score,
      })),
})

export const definition = defineGraph({
  marks: [
    edges(links, { source: 'from', target: 'to' }),
    nodes(matching, { x: 'x', y: 'y', size: 'score', label: 'label' }),
  ],
})
```

- The rows of a live query are new objects, so a new live query restyles every node that stays.
- `graph.update` accepts a definition of the same row types. A `subset` and a live query with `select` have different ones: to switch between them, mount a second graph, or give both definitions one explicit union type.

### Load rows on demand

A collection with `syncMode: 'on-demand'` loads only what its subscribers ask for. Through `subset` the `where` reaches the `loadSubset` function of its sync, and TanStack DB calls `unloadSubset` when the graph lets go of the source. To load the edges around chosen nodes only:

```ts
import { defineGraph, edges, nodes } from '@bruno00o/graph'
import { subset } from '@bruno00o/graph/db'
import { type Collection, inArray, or } from '@tanstack/db'

type Item = { id: string; label: string }
type Link = { id: string; from: string; to: string }

declare const items: Collection<Item, string>
declare const links: Collection<Link, string>

const around = (keys: string[]) =>
  subset(links, (link) => or(inArray(link.from, keys), inArray(link.to, keys)))

export const define = (keys: string[]) =>
  defineGraph({
    marks: [edges(around(keys), { source: 'from', target: 'to' }), nodes(items, { label: 'label' })],
  })
```

- The next source is subscribed before the previous one is released: in your sync, do not delete a row on `unloadSubset` while another request still holds it.
- A `where` cannot read the result of a live query: pass the keys you already know.
- An edge whose other end is not loaded or is filtered out waits without being drawn.

### Write positions back with `persistPositions`

`persistPositions(graph, { collection })` writes `x` and `y` into the collection after each move. It returns `{ stop }`, whose `stop()` stops listening and writes the last pending move at once.

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'
import { persistPositions } from '@bruno00o/graph/db'
import { createCollection, localOnlyCollectionOptions, throttleStrategy } from '@tanstack/db'

type Item = { id: string; label: string; x: number; y: number }

const items = createCollection(
  localOnlyCollectionOptions({ getKey: (item: Item) => item.id, initialData: [] }),
)

const definition = defineGraph({
  marks: [nodes(items, { x: 'x', y: 'y', label: 'label' })],
  states: { saving: { outline: 'var(--graph-accent)', outlineWidth: 3 } },
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Saved positions' })

const { stop } = persistPositions(graph, {
  collection: items,
  mutationFn: async ({ transaction }) => {
    await fetch('/positions', { method: 'POST', body: JSON.stringify(transaction.mutations) })
  },
  strategy: throttleStrategy({ wait: 250, leading: true, trailing: true }),
  pendingState: 'saving',
})

stop()
```

- What is written: drags, `positions.set`, `positions.reset` and the result of each layout run. Moves that come from the collection, and `initialPositions`, write nothing.
- Without `mutationFn`, rows are updated with `collection.update` at most every 100 ms, and the collection persists them through its own handlers.
- With `mutationFn`, writes are optimistic and `strategy` paces your function (`throttleStrategy` of 100 ms by default). A failed mutation rolls back and the node follows its data again.
- `pendingState` names a free state held by each node whose write is pending.
- `collection` is the one that holds the rows, whatever the graph draws from, as long as node keys equal row keys.

In React, call it from an effect in a component under `<Graph>`, and return its `stop` method:

```tsx
import { persistPositions } from '@bruno00o/graph/db'
import { useGraph } from '@bruno00o/graph/react'
import type { Collection } from '@tanstack/db'
import { useEffect } from 'react'

type Item = { id: string; x: number; y: number }

export function SharedPositions({ items }: { items: Collection<Item, string> }) {
  const graph = useGraph()
  useEffect(() => persistPositions(graph, { collection: items }).stop, [graph, items])
  return null
}
```

Read [references/persist-positions.md](references/persist-positions.md) when positions live in their own collection, rows hold degrees, the graph moves between a canvas and a map, or nodes are grouped.

### Read a journal of changes, save shapes, show presence

- `historyFrom(collection, options)` takes a collection of changes as the `history` of a mark, so nodes read as they were at a moment (time skill). Recipes with collections: [references/journal.md](references/journal.md).
- `persistShapes` and `showPresence`, also from `@bruno00o/graph/db`, write the edits of a shape editor and show the other people: editor skill.

## Common Mistakes

### HIGH A join without `getKey`

Nodes then have keys like `["n1","n1"]`, and edges whose `source` is `'n1'` wait forever: `graph.count().pending` stays high while `issues()` stays empty. Give the live query `getKey: (row) => row.id`, and select the node key as `id`.

### HIGH Passing an on-demand collection as is

It subscribes without `where` and asks for every row, and the graph cannot track that load: `data.loading` and `loaded()` say nothing about its rows. Pass `subset(collection, where)`.

### MEDIUM A new live query where a `subset` would do

Each new live query collection hands out new row objects, so every node that stays is restyled, which takes seconds on hundreds of thousands of rows where `subset` takes a few frames. Keep live queries for joins, `select` and ordering.

### MEDIUM Mutating a source or its definition in place

Calling `subset` once and expecting its `where` to change does nothing. Build a new `subset` and pass a new definition to `graph.update`.

### MEDIUM A `key` option or a wrong field on a live mark

```ts expect-error=TS2769
import { nodes } from '@bruno00o/graph'
import { createCollection, localOnlyCollectionOptions } from '@tanstack/db'

type Item = { id: string; label: string }

const items = createCollection(
  localOnlyCollectionOptions({ getKey: (item: Item) => item.id, initialData: [] }),
)

nodes(items, { key: 'label', label: 'label' })
```

A field that is not on the row does not compile either, in `where` or in the mark options:

```ts expect-error=TS2551
import { subset } from '@bruno00o/graph/db'
import { createCollection, gte, localOnlyCollectionOptions } from '@tanstack/db'

type Item = { id: string; weight: number }

const items = createCollection(
  localOnlyCollectionOptions({ getKey: (item: Item) => item.id, initialData: [] }),
)

subset(items, (item) => gte(item.wieght, 3))
```

### MEDIUM `pendingState` that the definition does not declare

`persistPositions` throws when `pendingState` is not a free state of the graph, and a typed graph refuses the name. Declare it under `states` in `defineGraph`.

### MEDIUM Expecting positions from rows to follow a layout

Rows with `x` and `y` that the marks read are data positions, so a layout never moves them. Persisting a layout result makes the nodes fixed from then on. To lay out again, clear the coordinates in the collection or leave `x` and `y` out of the mark.

### MEDIUM Forgetting to stop `persistPositions`

Call `stop()` when the graph or its component goes away. In React, return the method, not the object: `useEffect(() => persistPositions(graph, options).stop, [graph])`.

## Completion

The task is done when:

- collections go into marks as is, with no `key` option, and edge ends hold the collection keys;
- filters that leave rows out use `subset` and are replaced through `graph.update`, filters that must keep the places use a state with `hide: true`; on-demand collections are only reached through `subset`;
- every join has a `getKey` that returns the node key;
- an overlay or a wait for the rows reads `data` or awaits `graph.loaded()`, and `data.failed` is checked;
- `graph.count().pending` is 0 once the nodes are loaded;
- `persistPositions` is stopped on cleanup;
- `tsc` accepts the code.

## References

Every page has a Markdown version: add `.md` to its URL.

- [TanStack DB guide](https://bruno00o.github.io/graph/docs/tanstack-db), [Data and live sources](https://bruno00o.github.io/graph/docs/data), [subset](https://bruno00o.github.io/graph/docs/api/subset), [persistPositions](https://bruno00o.github.io/graph/docs/api/persist-positions)
- Examples: [a collection as the source](https://bruno00o.github.io/graph/examples/collection-source), [live query with a join](https://bruno00o.github.io/graph/examples/live-query), [filter at scale](https://bruno00o.github.io/graph/examples/filter-at-scale), [collaboration](https://bruno00o.github.io/graph/examples/collaboration), [optimistic position writes](https://bruno00o.github.io/graph/examples/optimistic-positions), [a live source of your own](https://bruno00o.github.io/graph/examples/live-source)
