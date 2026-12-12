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

- `count`, `keys`, `data`, `forward` and `backward` of the aggregated edge, so the width, color and label computed from them.
- A click selects the edges in the window only and `target.key` is the first of them; hover, states and `hide` read those edges; `graph.shown()`, `graph.isShown`, the legend (`legend.keys`) and the agent bridge count them alone.
- An aggregated edge with no edge in the window is hidden. Its `time` is the union of the periods of its edges, so the timeline counts it the same wherever the window is.
- `aggregate.id` stays the same while the window moves. `merge.min` counts every edge, not only those in the window: a pair joined by two edges with `min: 3` stays apart even with one in the window.
- A channel that `aggregate` leaves out reads the first edge in the window, and labels show when one edge is in the window.
- `paths({ visible: true })` takes a member of a merged edge only when the merged edge is shown and its own time meets the window, with or without the option; a member hidden alone by a `hide` state in a shown merged edge stays usable.

## Limits

- An edge is judged by its own `time`, not by the time of its ends.
- An export with a `window` other than the one on screen keeps the aggregated edges of the view (counts, labels, widths), with a development warning once per graph. Set the graph window with `graph.time.set` first for an export whose counts match.
- A point window with a fade at the junction of two periods that touch can leave an aggregated edge with a `count` of 0.
- At 100,000 edges in 10,000 aggregated edges, a one-day step costs 7 to 8 ms a frame (3.4 ms for the graph), a 20-day jump 16 to 17 ms, and the first frame 225 ms instead of 180. Without the option nothing changes.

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

The export draws elements for its own `window`, but an aggregated edge keeps the members of the view. Move the graph window first.
