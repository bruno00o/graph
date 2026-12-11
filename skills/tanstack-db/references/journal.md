# Read a journal of changes from a collection

A collection of changes, one row per change with the key of an element, a moment and the fields it sets, becomes the `history` of a mark. The nodes then read as their items plus the values of the rows up to the end of the time window (time skill).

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

- Inserts, updates and deletes of the collection apply at the next frame: a new row changes the elements it names from its moment on, a delete takes its values back, and the scales of the journal extend for a new value without moving the others.
- The status of the collection counts like that of a mark: `data.loading`, `await graph.loaded()` and `waitForData` wait for the journal too, so the first layout and fit wait for the first entries.
- Make the `historyFrom` call once and keep it across definitions; a new call at each render indexes the journal again.

## Rows that say when an element is there

A collection whose rows open and close elements (`true` or `false` in a field) gives them periods of presence. Name the field with `present`; a collection of presences only gives no `values`:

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

The presence comes from every row, whatever the window: the first `true` of an element means it was not there before, the first `false` that it was. A new row moves the periods of its element at the next frame (time skill, `references/history.md`).

## Rows kept in their latest state, with a journal of before and after

When the collection of items holds each row in its latest state, with its fields in an object, and the journal gives the values before and after each change, read the journal with `into` and `before`: the nodes show the row as it was before its first change, take the values after at each change, and end on the row itself.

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

- `into` names the field of the rows that holds the object the values go into, and `before` the field or function of the journal rows that holds the values before. Each field takes the `before` value of the first row that changes it.
- A row of the journal that arrives, changes or is deleted reads its element again whatever the window, since the start of an element depends on all its rows.
- Read the fields with functions (`row.data.state`): a field name such as `'state'` looks at the row, not at `data` (time skill, `references/history.md`).
