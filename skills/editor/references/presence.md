# Show who else is editing

`showPresence(graph, options)` from `@bruno00o/graph/db` shows the other people working on the same graph: a cursor at the pointer of each, and their selections in free states. It works on any graph, with or without a shape editor. The library sends nothing: you give it a TanStack DB collection with one row per person, and your collection carries the rows between clients.

## Contents

- Setup
- Rows
- Selections and cursors
- In React
- Common mistakes

## Setup

```ts
import { defineGraph, mountGraph, nodes, type Point, type StateKindStyles } from '@bruno00o/graph'
import { type PresenceSelection, showPresence } from '@bruno00o/graph/db'
import type { Collection } from '@tanstack/db'

type Item = { id: string; x: number; y: number }
type Seen = {
  id: string
  name: string
  pointer: Point | null
  selection: PresenceSelection | null
  time: number
  surface: string
}

declare const items: Item[]
declare const crowd: Collection<Seen, string>
declare const me: string
declare const myName: string

const look = (color: string): StateKindStyles => ({
  nodes: { outline: color, outlineWidth: 3 },
  shapes: { stroke: color, strokeWidth: 4 },
})

const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [nodes(items, { x: 'x', y: 'y' })],
    states: {
      presence1: look('var(--graph-cat-1)'),
      presence2: look('var(--graph-cat-2)'),
      presence3: look('var(--graph-cat-3)'),
    },
  }),
  ariaLabel: 'Shared graph',
})

const presence = showPresence(graph, {
  collection: crowd,
  me,
  create: (id, values) => ({ id, name: myName, ...values }),
})
presence.store.subscribe(() => console.log(presence.store.state.length))
presence.stop()
```

## Rows

- A row holds `pointer` (world units, `null` off the graph), `selection` (`{ nodes, edges, shapes }`, or `null`), `time` (milliseconds since the epoch) and `surface` (`'canvas'` or `'map'`); `fields` renames them. `me` is the key of the local row.
- `create` builds the local row the first time, from the four values and your own fields: spread `values` to keep them all.
- The local row is written at most every `wait` ms (50) and rewritten now and then while idle. Rows older than `expire` (30,000 ms) no longer count. Selections are cut to `maxSelection` keys per kind (500).
- `presence.stop()`, destroying the graph or closing the page removes the local row, the cursors and the states. Rows of tabs closed abruptly stay in the collection, ignored once expired: the library never deletes the rows of others.
- To try it with two tabs of one browser, use `localStorageCollectionOptions` from `@tanstack/db`. `localOnlyCollectionOptions` stays in one tab.

## Selections and cursors

- Selections show in the free states `presence1` to `presence8` that the definition declares, or in the list given in `states`. A person keeps a state while present; beyond their number, people share them. These states belong to `showPresence`: do not set them yourself.
- `outline` styles nodes only: give shapes a `stroke` through a style by kind, as above.
- A cursor is a colored dot without text by default (`colors` changes the colors), an element of your own made by `cursor(participant)`, or nothing with `cursor: false`.
- `presence.store` lists the other people (`id`, `slot`, `state`) and changes only when one joins or leaves.
- What another person draws is not previewed: with `persistShapes` and `live`, moved shapes already move on every screen.

## In React

Start it in an effect once the graph exists, and stop it in the cleanup:

```tsx
import type { GraphInstance, Point } from '@bruno00o/graph'
import { type PresenceSelection, showPresence } from '@bruno00o/graph/db'
import type { Collection } from '@tanstack/db'
import { useEffect } from 'react'

type Seen = {
  id: string
  pointer: Point | null
  selection: PresenceSelection | null
  time: number
  surface: string
}
type Props = { graph: GraphInstance | null; crowd: Collection<Seen, string>; me: string }

export function Presence({ graph, crowd, me }: Props) {
  useEffect(() => {
    if (!graph) return
    const shown = showPresence(graph, {
      collection: crowd,
      me,
      create: (id, values) => ({ id, ...values }),
    })
    return () => shown.stop()
  }, [graph, crowd, me])
  return null
}
```

## Common mistakes

### MEDIUM Selections of others that never show

`showPresence` shows selections only in free states that the definition declares: with none declared, only cursors show. Declare `presence1` and the following with a style by kind.

### MEDIUM Cursors that land in different places or on the wrong surface

Two clients see a cursor at the same place only when their elements have the same positions: positions in the data, a map, or a deterministic layout. A cursor also shows only to people on the same surface, canvas or map; a `create` that drops `surface` shows it on every surface, on the wrong side.
