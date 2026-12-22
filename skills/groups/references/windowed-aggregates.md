# Aggregated edges that follow the time window

An aggregated edge holds every merged edge by default: its `count` does not change while the time window moves, and it shows while one of them exists. `aggregateMembers: 'window'` on `edges()` makes it hold only the edges the window shows, each judged by its own `time` (a `time` channel or the `present` of a history).

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
type Link = { id: string; from: string; to: string; time: number }

declare const items: Item[]
declare const links: Link[]

const definition = defineGraph({
  marks: [
    edges(links, {
      source: 'from',
      target: 'to',
      time: 'time',
      merge: true,
      aggregateMembers: 'window',
      aggregate: {
        width: (aggregate) => aggregate.count,
        label: (aggregate) => String(aggregate.count),
      },
    }),
    nodes(items),
  ],
})

export const graph = mountGraph(document.body, { definition, ariaLabel: 'Merged links in time' })
graph.time.set({ start: 0, end: 10 })
```

## What follows the window

- `count`, `keys`, `data`, `forward` and `backward`, so the width, color and label computed from them. A channel that `aggregate` leaves out reads the first edge in the window, and labels show when one edge is in the window.
- Clicks, hover, states and `hide` read the edges in the window only, and `target.key` is the first of them. `graph.shown()`, `graph.isShown`, the legend and the agent bridge count them alone.
- An aggregated edge with no edge in the window is hidden.

## What does not

- `aggregate.id` stays the same while the window moves.
- `merge.min` counts every edge: a pair joined by two edges with `min: 3` stays apart even with one in the window.
- Its `time` is the union of the periods of its edges, so the timeline counts it the same wherever the window is.

With or without the option, `paths({ visible: true })` takes a merged edge only when it is shown, and each member only when its own time meets the window. A member hidden alone by a `hide` state stays usable.

## Limits

- An edge is judged by its own `time`, not by the time of its ends.
- A point window with a fade, at the junction of two periods that touch, can leave an aggregated edge with a `count` of 0.

## Common mistakes

### MEDIUM Expecting `count` to follow the window by default

Without `aggregateMembers: 'window'` an aggregated edge counts every merged edge whatever the window, so a width or a label that reads `count` never moves while the window plays. Add the option to the mark.

```ts
import { edges } from '@bruno00o/graph'

type Link = { id: string; from: string; to: string; time: number }

declare const links: Link[]

export const mark = edges(links, {
  source: 'from',
  target: 'to',
  time: 'time',
  merge: true,
  aggregateMembers: 'window',
  aggregate: { width: (aggregate) => aggregate.count },
})
```

### MEDIUM Exporting another window and expecting its counts

An export with its own `window` draws the elements of that window, but an aggregated edge keeps the members of the view (counts, labels, widths), with a development warning once per graph. Set the window of the graph with `graph.time.set` first.
