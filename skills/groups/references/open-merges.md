# Open one merged edge at a time

`interaction: { openMerges: true }` (off by default) lets a double-click on an aggregated edge open it: its merged edges draw one by one, on their own lanes, each with its own label, ends, states and picking, as if its mark did not merge them; a double-click on one of those edges draws the single line again. A `doubleclick` handler that calls `originalEvent.preventDefault()` keeps the click to the page. `graph.merges` opens and closes the same aggregates from code, whatever the option.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
type Link = { id: string; from: string; to: string; kind: string }

declare const items: Item[]
declare const links: Link[]

const definition = defineGraph({
  marks: [
    edges(links, { source: 'from', target: 'to', merge: { by: 'kind' } }),
    nodes(items),
  ],
  interaction: { openMerges: true },
})

export const graph = mountGraph(document.body, { definition, ariaLabel: 'Merged links' })
```

## The `merges` API

- `of(edgeKey)` gives the identifier of the aggregate that carries this edge now, or `null` when the edge is not merged. It reads any edge the aggregate merges, open or not, and answers the same identifier as `aggregate.id` of a pick target. Never build one by hand.
- An identifier stays while the aggregate exists, is kept when its edges leave the data, and opens the aggregate again when they come back.
- `members(id)` reads back the keys of the edges the aggregate merges now, in the order they reached the graph, as `AggregateEdge.keys` does: with `aggregateMembers: 'window'`, only the members the time window shows. An unknown identifier, or one whose aggregate is gone, answers an empty frozen list.
- `open(ids)` and `close(ids)` take lists of identifiers and keep the others as they are; `toggle(id)` takes one identifier; `set(ids)` replaces the open ones. `opened()` lists the open identifiers and `isOpen(id)` asks about one.
- The open ones sit in the store as `openMerges`, and `mergechange` carries `{ openMerges }` when they change, from the user or from code. In controlled mode it fires only when `update({ openMerges })` changes them.
- A destroyed graph reads its last open list and changes nothing.

## What opening does

- Only the edges involved redraw: no layout runs, positions stay, and the selection of the merged edges is kept through opening and closing.
- A line toward a folded group opens the same way, its edges drawn between the group and its other end. A folded group itself never opens through `merges`: `groups.unfold`, `toggle` or a double-click does.
- An aggregate with fewer edges than `merge.min` never draws as one line: it stays open whatever you do, and its identifier never needs to be in the open ones.

## Controlled mode

`initialOpenMerges` opens some at mount, by identifier. Passing `openMerges` makes them controlled for the life of the graph, as for the selection: requests go to `onMergeChange` and only `update({ openMerges })` applies them. Each request starts from the last one that `update({ openMerges })` has not answered yet.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
type Link = { id: string; from: string; to: string; kind: string }

declare const items: Item[]
declare const links: Link[]

let open: string[] = []
const definition = defineGraph({
  marks: [
    edges(links, { source: 'from', target: 'to', merge: { by: 'kind' } }),
    nodes(items),
  ],
})
const graph = mountGraph(document.body, {
  definition,
  ariaLabel: 'Merged links',
  openMerges: open,
  onMergeChange: ({ openMerges }) => {
    open = [...openMerges]
    graph.update({ openMerges: open })
  },
})
```

In React, give `<Graph>` or `<MapGraph>` the `initialOpenMerges`, `openMerges` and `onMergeChange` props, and read `useGraphState((state) => state.openMerges)` (react skill).

## Common mistakes

### MEDIUM Passing a string to `merges.open`, `close` or `set`

These take a list of identifiers (`KeyList<string>`) and `toggle` takes one: the types refuse a string given to the three, and a list given to `toggle`. In plain JavaScript a string is read as its characters and warns once in development, so `open` opens nothing and `set` replaces the open list with the characters.

Wrong:

```ts expect-error=TS2345
import type { GraphInstance } from '@bruno00o/graph'

export const wrong = (graph: GraphInstance) => graph.merges.open('l1')
```

Correct:

```ts
import type { GraphInstance } from '@bruno00o/graph'

export const right = (graph: GraphInstance) => graph.merges.open(['l1'])
export const toggled = (graph: GraphInstance, id: string) => graph.merges.toggle(id)
```

### MEDIUM Expecting `merges` to open a folded group

`merges` opens aggregated edges, never groups: `of` of a group key answers `null`, and opening that key changes nothing drawn. A folded group unfolds with `graph.groups.unfold`, `toggle` or `set`, or with a double-click on it (this skill and the interaction skill).
