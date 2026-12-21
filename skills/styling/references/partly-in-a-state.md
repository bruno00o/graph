# Part of a merged edge in a state

An aggregated edge takes a state as soon as one of its merged edges is in it, and hides with one only when all of them do. `partial`, on the edge style of a free state, is the look of an aggregated edge whose members are partly in the state. It is placed over the style of the state: a property left out keeps the value the state gives.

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

- An edge whose members all are in the state takes the style of the state alone, and so does a plain edge.
- Each half of a two-way line (`halves`, groups skill) judges its own members.
- `partial` takes every property of a state look except `hide`. A partly styled edge counts as a member for `others`, so it is not dimmed.
- Free states and their partial looks share 29 bits: `defineGraph` throws a `RangeError` past that.
- To show the share, read `aggregate.keys` of a picked edge and `graph.states.has`, as the [Partly in a state example](https://bruno00o.github.io/graph/examples/partial-merged-edges) does.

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
