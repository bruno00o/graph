# Read the edges in `layers`

`layers` reads the edges through four options: `edgeSpan`, `edgeWeight`, `edgeLayers` and `last`. The first three take a field name or a function of the edge item; `last` takes a key or a list of keys, as `root`. Write the item types on the call, `layers<Item, Link>(…)`, so that field names and functions are checked against your items.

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
    edgeLayers: (link) => !link.optional,
    last: ['done', 'failed'],
  }),
})
```

- **`edgeSpan`**: the minimum number of layers between the source and the target, `1` by default. `0` lets both ends share a layer: the edge is then left out of the order and drawn straight along the layer, over the nodes in between if there are any. A value that is not a non-negative integer falls back to `1`.
- **`edgeWeight`**: the layers minimize the sum of weight times length, and the order and the placement keep heavy edges straighter. `0` is allowed, a negative or non-finite value falls back to `1`. Weights that are not all integers are rounded to about a millionth of the largest one, so a weight a million times smaller than the largest counts as 0.
- **`edgeLayers`**: `false` leaves the edge out of the layer assignment and of the cycle breaking. It is still drawn and still counts in the order. An edge left out may point back, drawn as a turned-around edge is.
- **`last`**: forces nodes onto the last layer of their component (edges left out by `edgeLayers` still join a component), the pendant of `root`. Edges out of them are turned around, and edges between two of them are left out. A node in both `root` and `last` goes on the first layer.
- With `rank`, the layers come from the data: `edgeSpan`, `edgeLayers` and `last` are ignored, and `edgeWeight` only keeps heavy edges straighter.
- An edge merged with others by `merge` (groups skill) is read once, and its item is the `AggregateEdge`, not one of your items: a function that reads a field of `Link` gets `undefined` there, which falls back to the default. Read `aggregate.count` or `aggregate.data` when merged edges matter.
- Without any of these options, the result is the same as before them, to the byte.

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

With `rank`, the layers come from the data. `edgeSpan`, `edgeLayers` and `last` do nothing; only `edgeWeight` still keeps heavy edges straighter.
