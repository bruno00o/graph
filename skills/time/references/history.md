# History: latest state, presence, scales, React and costs

The journal behind `history` is read once and indexed by element. This page covers what the main skill leaves out.

## Contents

- Items in their latest state
- When elements are there
- Scales cover the whole journal
- The legend
- Entries that arrive later
- React
- Costs
- Mistakes

## Items in their latest state

Data often keeps each item in its latest state, its fields in an object, with a journal that gives the fields before and after each change. `into` names the field of the items that holds the object: the values go into that object. `before` names the field of the entries (or a function of the entry) that holds the values before the change.

```ts
import { defineGraph, nodes } from '@bruno00o/graph'
import { historyFrom } from '@bruno00o/graph/history'

type State = { state: 'idle' | 'active'; level: number }
type Item = { id: string; data: State }
type Change = {
  node: string
  time: Date
  before: Partial<State> | null
  after: Partial<State>
}
declare const latest: Item[]
declare const changes: Change[]

const history = historyFrom(changes, { key: 'node', values: 'after', before: 'before', into: 'data' })

export const definition = defineGraph({
  marks: [
    nodes(latest, {
      color: (item) => item.data.state,
      size: (item) => item.data.level,
      history,
    }),
  ],
})
```

- Read the fields with functions, as here: a channel written as a field name reads the item, not the object that `into` fills.
- `into` is one field name, not a path. The element reads a copy of its item with a copy of that object only. An item with no object in that field gets a new one.
- With `before`, each field goes back to the value its first change gives before, then the entries apply from there: before its first change a node shows its old values, after the last one its item. Entries that name only the fields they change are enough. A field whose first change gives no value before keeps the item's value.
- `graph.history.of` lists `before` on each entry; with `into`, `values` and `before` are listed under the field, as `{ data: { … } }`.
- To type a history made elsewhere, `HistorySource<HistoryInto<'data', V>>`.

## When elements are there

An entry with `present: true` or `false` (or the field or function named by the `present` option) says whether its element is there from its moment on. The journal then gives each element periods of presence, whatever the window, like a list of periods in `time`:

```ts
import { edges } from '@bruno00o/graph'
import { historyFrom } from '@bruno00o/graph/history'

type Link = { id: string; from: string; to: string }
type Opening = { id: string; time: Date; link: string; open: boolean }
declare const links: Link[]
declare const openings: Opening[]

const history = historyFrom(openings, { key: 'link', present: 'open' })
export const roads = edges(links, { source: 'from', target: 'to', history })
```

- The first `true` of an element means it was not there before, the first `false` that it was. After its last entry it stays as that entry left it. An element without any presence keeps the `time` of its mark.
- The element exists when both its presence and the `time` of its mark say so. It always reads as a copy of its item.
- An entry may give values, a presence, or both.

## Scales cover the whole journal

A mark with a `history` gives its scales every value its elements take over the whole journal, so a step of the cursor never rescales or rewrites elements it does not cross.

- A numeric scale spans the smallest and largest value of the journal.
- A categorical color lists the values of `domain`, then those of the items, then those of the entries by the date of their first appearance. Colors are the same whatever moment is shown first.
- Aggregated edges, folded groups and group containers read the values of the moment and do not enter the scales. Marks without a history keep scales on their current values.
- To bound a scale, give it a `domain`:

```ts
import { defineGraph, nodes } from '@bruno00o/graph'
import { historyFrom } from '@bruno00o/graph/history'

type Item = { id: string; level: number }
type Change = { key: string; time: number; values: { level: number } }
declare const items: Item[]
declare const changes: Change[]

const history = historyFrom(changes)

export const definition = defineGraph({
  marks: [nodes(items, { size: 'level', history })],
  scales: { size: { domain: [0, 10], range: [8, 32] } },
})
```

## The legend

The legend lists the categories of the whole journal and counts the elements drawn at the moment, so a value that no element shows now has a count of zero. `createLegend(graph, { empty: 'hide' })` (also on `<Legend>` and `useLegend`) leaves them out. Code that reads the counts must not assume they are above zero.

## Entries that arrive later

- Inserts, updates and deletes of a live source of entries apply at the next frame. An entry later than the cursor still enters the scales, so it may extend them without moving the cursor.
- An invalid entry (no key, a time that is not valid, neither values nor presence) is ignored with one warning per history in development, and does not appear in `graph.issues()`.

## React

Make the history once and share it with every render:

```tsx
import { defineGraph, nodes } from '@bruno00o/graph'
import { historyFrom } from '@bruno00o/graph/history'
import { Graph, useGraphState } from '@bruno00o/graph/react'
import { useMemo } from 'react'

type Item = { id: string; state: string }
type Change = { key: string; time: number; values: { state: string } }
declare const items: Item[]

function Moment() {
  const window = useGraphState((state) => state.time)
  return <output>{window?.end ?? 'latest'}</output>
}

export function Replay({ changes }: { changes: Change[] }) {
  const definition = useMemo(
    () => defineGraph({ marks: [nodes(items, { color: 'state', history: historyFrom(changes) })] }),
    [changes],
  )
  return (
    <Graph definition={definition} ariaLabel="Sample graph" style={{ height: 480 }}>
      <Moment />
    </Graph>
  )
}
```

- Call `graph.history.of` and `history.instant()` in an event handler or an effect, not while rendering: they apply pending data, which notifies the store.
- To follow the moment in a component, read `time` from the store as above: the values are those at the end of that window.

## Costs

At 100,000 nodes with a million entries, the first frame takes about 0.4 s more, and about 0.3 s more again with `before`. Playing by the hour stays smooth, a step of a day takes two or three frames, and a jump over weeks about 0.2 s. A step where the items, the marks or the journal change at the same time costs more, and a history made again is indexed again (about half a second).

## Mistakes

### MEDIUM A journal of presences without the `present` option

A journal of presences only must name `present`, even when the field is called `present`:

```ts expect-error=TS2769
import { historyFrom } from '@bruno00o/graph/history'

type Seen = { key: string; time: number; present: boolean }
declare const seen: Seen[]

historyFrom(seen)
```

Write `historyFrom(seen, { present: 'present' })`, which returns a `HistorySource<NoValues>`.
