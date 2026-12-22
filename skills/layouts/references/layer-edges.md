# Constrain `layers` with ranks and edges

## Contents

- Layers from the data: `rank`
- Reading the edges: `edgeSpan`, `edgeWeight`, `edgeRanked`, `last`
- A layout of your own that reads edges
- Mistakes

## Layers from the data

`rank` (a field name or a function of the item) takes the layers from the data instead of the edges. Inside `defineGraph`, write `layers<Step>({ rank })`.

- The smallest value goes on the first layer, the next distinct one on the second. Only the order counts, so gaps leave no empty layer. Nodes without a finite value share one more layer after the last.
- An edge against the order is laid out turned around and still drawn to its target. An edge inside one layer is left out of the layout and drawn straight.
- Components share the layers instead of sitting side by side, and `root`, `edgeSpan`, `edgeRanked` and `last` are ignored. `edgeWeight` still keeps heavy edges straighter.
- Give it at most a few hundred distinct values: the cost grows with the layers an edge crosses. Bin continuous values first: 2,000 nodes with all-distinct ranks take about 3 s, against 0.3 s at most with 100 ranks. A development build warns past a limit.

## Reading the edges

`edgeSpan`, `edgeWeight` and `edgeRanked` take a field name or a function of the edge item; `last` takes a key or a list of keys, as `root`. Write the item types on the call, `layers<Item, Link>(…)`, so that field names and functions are checked against your items.

```ts
import { defineGraph, edges, nodes } from '@bruno00o/graph'
import { layers } from '@bruno00o/graph/layouts'

type Step = { id: string; title: string }
type Link = { id: string; from: string; to: string; hop: number; weight: number; optional: boolean }

declare const steps: Step[]
declare const links: Link[]

const definition = defineGraph({
  marks: [
    edges(links, { source: 'from', target: 'to', arrow: 'target' }),
    nodes(steps, { label: 'title' }),
  ],
  layout: layers<Step, Link>({
    direction: 'right',
    root: 'start',
    edgeSpan: 'hop',
    edgeWeight: 'weight',
    edgeRanked: (link) => !link.optional,
    last: ['done', 'failed'],
  }),
})
```

- **`edgeSpan`**: the minimum number of layers between the source and the target, `1` by default. `0` lets both ends share a layer: the edge is then drawn straight along the layer, over the nodes in between if there are any. A value that is not a non-negative integer falls back to `1`.
- **`edgeWeight`**: heavy edges are kept shorter and straighter. `0` is allowed, a negative or non-finite value falls back to `1`. A weight a million times smaller than the largest may count as 0.
- **`edgeRanked`**: `false` leaves the edge out of the layer assignment and of the cycle breaking. It is still drawn, still counts in the order inside a layer, and may point back.
- **`last`**: forces nodes onto the last layer of their component, the counterpart of `root`. Edges out of them are turned around, and edges between two of them are left out. A node in both `root` and `last` goes on the first layer.
- An edge merged with others by `merge` (groups skill) is read once, and its item is the `AggregateEdge`, not one of your items: a function that reads a field of `Link` gets `undefined` there, which falls back to the default. Read `aggregate.count` or `aggregate.data` when merged edges matter.

## A layout of your own that reads edges

A custom layout reads the edge items through `graph.edgeDatum?.(edge)` of the `LayoutGraph`, edge number `edge` being the pair `edges[2 * edge]`, `edges[2 * edge + 1]`. The pairs come from the drawn scene, so a merged edge appears once and gives its `AggregateEdge`. The member is optional and experimental: check that it exists.

```ts
import type { Layout } from '@bruno00o/graph'

type Link = { weight: number }

const heavyFirst: Layout = {
  name: 'heavy-first',
  options: {},
  start(graph, listener) {
    const xy = graph.xy.slice()
    for (let edge = 0; edge < graph.edges.length / 2; edge++) {
      const link = graph.edgeDatum?.(edge) as Link | undefined
      if (!link || link.weight < 10) continue
      const source = graph.edges[2 * edge] ?? 0
      const target = graph.edges[2 * edge + 1] ?? 0
      if (graph.movable[target]) {
        xy[2 * target] = (xy[2 * source] ?? 0) + 40
        xy[2 * target + 1] = xy[2 * source + 1] ?? 0
      }
    }
    listener.end(xy)
    return { pin: () => {}, stop: () => {} }
  },
}
```

## Mistakes

### MEDIUM Field names on `layers` without the edge type

Without the type arguments, the edge item is `unknown`: `edgeSpan: 'hpo'` compiles and reads nothing, so every edge spans one layer. Write `layers<Step, Link>(…)`.

### MEDIUM Expecting `edgeSpan` or `last` to act with `rank`

With `rank`, the layers come from the data. `edgeSpan`, `edgeRanked` and `last` do nothing; only `edgeWeight` still keeps heavy edges straighter.
