# Read a journal of changes from a collection

A collection of changes, one row per change with the key of an element, a moment and the fields it sets, becomes the `history` of a mark. The nodes then read as their items plus the values of the rows up to the end of the time window. The time skill and its `references/history.md` have the rules; these are the recipes with collections.

## Contents

- A row per change
- Rows that say when an element is there
- Rows kept in their latest state, with a journal of before and after

## A row per change

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'
import { historyFrom } from '@bruno00o/graph/history'
import { createCollection, localOnlyCollectionOptions } from '@tanstack/db'

type Item = { id: string; state: 'idle' | 'active' }
type Change = { id: string; time: number; node: string; state: Item['state'] }

declare const items: Item[]

const changes = createCollection(
  localOnlyCollectionOptions({ getKey: (change: Change) => change.id, initialData: [] }),
)
const history = historyFrom(changes, {
  key: 'node',
  values: (change) => ({ state: change.state }),
})

const graph = mountGraph(document.body, {
  definition: defineGraph({ marks: [nodes(items, { color: 'state', history })] }),
  ariaLabel: 'Journal graph',
})

changes.insert({ id: 'c1', time: Date.now(), node: 'a', state: 'active' })
```

- Inserts, updates and deletes of the collection apply at the next frame.
- The journal counts in `data.loading`, `graph.loaded()` and `waitForData`, so the first layout and fit wait for it too.
- Make the `historyFrom` call once and keep it across definitions.

## Rows that say when an element is there

Name the field that says whether the element is there with `present`; a collection of presences only gives no `values`:

```ts
import { edges } from '@bruno00o/graph'
import { historyFrom } from '@bruno00o/graph/history'
import { createCollection, localOnlyCollectionOptions } from '@tanstack/db'

type Link = { id: string; from: string; to: string }
type Opening = { id: string; time: number; link: string; open: boolean }

declare const links: Link[]

const openings = createCollection(
  localOnlyCollectionOptions({ getKey: (row: Opening) => row.id, initialData: [] }),
)
const presence = historyFrom(openings, { key: 'link', present: 'open' })

export const roads = edges(links, { source: 'from', target: 'to', history: presence })
```

## Rows kept in their latest state, with a journal of before and after

`into` names the field of the items that holds the object the values go into, and `before` the values before each change. A node then shows its row as it was before its first change, and ends on the row itself.

```ts
import { defineGraph, nodes } from '@bruno00o/graph'
import { historyFrom } from '@bruno00o/graph/history'
import { createCollection, localOnlyCollectionOptions } from '@tanstack/db'

type State = { state: 'idle' | 'active'; level: number }
type Machine = { id: string; data: State }
type Update = {
  id: string
  time: number
  machine: string
  before: Partial<State> | null
  after: Partial<State>
}

const updates = createCollection(
  localOnlyCollectionOptions({ getKey: (row: Update) => row.id, initialData: [] }),
)
const machines = createCollection(
  localOnlyCollectionOptions({ getKey: (row: Machine) => row.id, initialData: [] }),
)
const history = historyFrom(updates, {
  key: 'machine',
  values: 'after',
  before: 'before',
  into: 'data',
})

export const definition = defineGraph({
  marks: [nodes(machines, { color: (row) => row.data.state, size: (row) => row.data.level, history })],
})
```

Read the fields with functions (`row.data.state`): a field name such as `'state'` looks at the row, not at `data`.
