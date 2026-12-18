# Part of a merged edge in a state

An aggregated edge takes a state as soon as one of its merged edges is in it, and hides with one only when all of them do. `partial`, on the style of the edges of a free state, draws the case in between: the look of an aggregated edge whose members are partly in the state, placed over the style of the state for its edges. A property left out keeps the value the state gives.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
type Link = { id: string; from: string; to: string }

declare const items: Item[]
declare const links: Link[]

const definition = defineGraph({
  marks: [edges(links, { source: 'from', target: 'to', merge: true }), nodes(items)],
  states: {
    down: {
      edges: { stroke: 'var(--graph-cat-3)', strokeWidth: 4, partial: { opacity: 0.4, strokeWidth: 1.5 } },
    },
  },
})

export const graph = mountGraph(document.body, { definition, ariaLabel: 'Links' })
graph.states.set('down', { edges: ['e1'] })
```

## Rules

- A merged edge whose members all are in the state takes the style of the state alone, and so does a plain edge: `partial` never applies to them.
- Each half of a two-way line (`halves`, groups skill) judges its own members: one half can be partial while the other is plain.
- `partial` takes every property of a state look except `hide`, and counts as a member for `others`: a partly styled merged edge is not dimmed, and hides only when all its members do.
- `partial` takes a bit of the 29 the free states have, and belongs to the edges of a free state: `defineGraph` throws a `RangeError` when the states and their partial looks go over, and a `TypeError` for `nodes`, `shapes`, `others` and the built-in states.
- The library draws no text of its own: read the share from `aggregate.keys` of a picked edge and `graph.states.has`, as the [Partly in a state example](https://bruno00o.github.io/graph/examples/partial-merged-edges) does.

## Common mistakes

### MEDIUM Putting `partial` where edges cannot take it

The types carry `partial` on every style but `others`, so a partial on the nodes, the shapes or a built-in state compiles, and `defineGraph` throws a `TypeError` when it reads the definition. `others` and `partial: { hide: true }` do not compile. Give `partial` to the edges of a free state only.

```ts expect-error=TS2353
import { defineGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
const items: Item[] = []

defineGraph({
  marks: [nodes(items)],
  states: { down: { edges: { partial: { hide: true } } } },
})
```

### MEDIUM Dashing the edges of a state

A state look has no `dash`: the types refuse it, and only `flow` moves dashes along edges. Give the mark its `dash` pattern, and a state `flow: true` to set the dashes in motion.

```ts expect-error=TS2353
import { defineGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
const items: Item[] = []

defineGraph({
  marks: [nodes(items)],
  states: { down: { edges: { dash: 'dashed' } } },
})
```
