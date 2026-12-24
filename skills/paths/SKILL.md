---
name: paths
description: >
  Use when finding the shortest path between two @bruno00o/graph nodes,
  weighted by an edge field or a function and following or ignoring edge
  direction, listing every node within a number of hops or a cost budget of one
  node, keeping a search out of some nodes or edges, searching the graph as
  drawn with folded groups, highlighting the result with a state, framing it,
  or running path queries with no mounted graph on a server, in a worker or in
  a test, or finding which nodes have two ways out to two exits, the chains
  between exits and the weak points, or measuring connected and strongly
  connected components, communities (clusters found from the edges), k-cores
  and node rank to color, size or group nodes.
metadata:
  purpose: >
    The path queries of @bruno00o/graph: shortest and reach on a mounted graph
    or on marks alone, their options (weight, direction, nodes, edges, visible,
    maxCost), their results, and how to highlight a result, the ways out to
    exits of the ways subpath, the measures of the analysis subpath, with the
    mistakes that give no path, a thrown error or a wrong cost.
  type: sub-skill
  library: '@bruno00o/graph'
sources:
  - src/paths.ts
  - src/ways/index.ts
  - src/types.ts
  - docs/content/docs/(guide)/paths.mdx
  - docs/content/docs/api/paths.mdx
  - docs/content/docs/api/ways.mdx
  - src/analysis/index.ts
  - docs/content/docs/(guide)/analysis.mdx
  - docs/content/docs/api/analysis.mdx
requires:
  - core
---

# Find paths and reachable nodes

Load the core skill first (`intent load @bruno00o/graph#core`): paths read the keys of your data and put their results in states. Choose the query:

| You want | Use |
| --- | --- |
| The cheapest path between two nodes | `graph.paths.shortest` |
| Every node within some hops or a cost | `graph.paths.reach` |
| The same with no mounted graph | `createPathFinder({ marks })` |
| Nodes with two separate ways to an exit, chains, weak points | `ways` and `twoWays`: [references/ways-out.md](references/ways-out.md) |
| Connected components, communities, k-cores, node rank | `components`, `communities`, `cores`, `nodeRank`: [references/analysis.md](references/analysis.md) |

## Setup

`graph.paths` exists on every mounted graph. Both queries take node keys and return keys. They apply pending data changes first and are synchronous.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; label: string }
type Link = { id: string; from: string; to: string; distance: number }

const items: Item[] = [
  { id: 'a', label: 'A' },
  { id: 'b', label: 'B' },
  { id: 'c', label: 'C' },
]
const links: Link[] = [
  { id: 'ab', from: 'a', to: 'b', distance: 4 },
  { id: 'bc', from: 'b', to: 'c', distance: 1 },
]

const definition = defineGraph({
  marks: [
    edges(links, { source: 'from', target: 'to', arrow: 'target' }),
    nodes(items, { label: 'label' }),
  ],
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Sample graph' })

const path = graph.paths.shortest('a', 'c', { weight: 'distance', direction: 'forward' })
console.log(path?.nodes, path?.edges, path?.cost)
```

`shortest` returns `null` or `{ nodes, edges, costs, cost }`:

- `nodes` are the keys along the path, from the start to the end; `edges` the keys of the edges between them, one fewer; `costs` the cost from the start to each node; `cost` the total.
- The arrays are `readonly`: declare return types that hold them the same way.
- From a node to itself the path is that node alone at cost 0.

## Core Patterns

### Decide the cost and the direction

- Without options every edge costs 1 and edges are crossed both ways: the path has the fewest edges.
- `weight` is a field of the edge items or a function of an item, and the path has the lowest sum. A missing value blocks the edge, so an optional field needs no fallback.
- `direction: 'forward'` crosses edges from source to target only, `'backward'` from target to source only, so it goes upstream. `'both'` is the default.

```ts
import { createPathFinder, edges, nodes } from '@bruno00o/graph'

type Item = { id: string }
type Link = { id: string; from: string; to: string; delay: number; wait: number }

const items: Item[] = []
const links: Link[] = []

const finder = createPathFinder({
  marks: [nodes(items), edges(links, { source: 'from', target: 'to' })],
})

finder.shortest('a', 'f', { weight: (link) => link.delay + link.wait })
finder.shortest('a', 'f', { weight: 'delay', direction: 'forward' })
finder.destroy()
```

### Keep the search to some nodes and edges

`nodes` and `edges` are predicates over the item and its key. The search enters only nodes that pass `nodes`, both ends included, and crosses only edges that pass `edges`.

```ts
import { createPathFinder, edges, nodes } from '@bruno00o/graph'

type Item = { id: string; status: string }
type Link = { id: string; from: string; to: string }

const items: Item[] = []
const links: Link[] = []
const blocked = new Set<string | number>()

const finder = createPathFinder({
  marks: [nodes(items), edges(links, { source: 'from', target: 'to' })],
})

finder.shortest('a', 'f', {
  nodes: (item) => item.status !== 'closed',
  edges: (link, key) => !blocked.has(key),
})
finder.destroy()
```

### List what is within reach

`reach(from, options)` returns `{ nodes, costs, edges }`: the nodes the start leads to, the start first, by increasing cost, and the edges between two reached nodes that the search may cross. It takes the options of `shortest` plus `maxCost`.

- Without `weight`, `maxCost` counts edges: `{ maxCost: 1 }` is the start and its neighbors.
- Without `maxCost`, the result is everything the start leads to, or with `'backward'` everything that leads to it. On a graph of hundreds of thousands of nodes this takes a visible fraction of a second: give `maxCost` in interactive code. `shortest` stays within milliseconds.

### Highlight a result

A result has the shape that `graph.states.set` and `graph.view.fit` take.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; label: string }
type Link = { id: string; from: string; to: string }

const items: Item[] = []
const links: Link[] = []

const definition = defineGraph({
  marks: [edges(links, { source: 'from', target: 'to' }), nodes(items, { label: 'label' })],
  states: {
    path: {
      flow: true,
      stroke: 'var(--graph-accent)',
      strokeWidth: 2.5,
      label: true,
      raise: true,
      others: { opacity: 0.15, label: false },
    },
  },
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Sample graph' })

graph.on('selectionchange', ({ selection }) => {
  const [from, to] = selection.nodes
  const path = from !== undefined && to !== undefined ? graph.paths.shortest(from, to) : null
  if (!path) return graph.states.clear('path')
  graph.states.set('path', path)
  graph.view.fit(path)
})
```

With the default `'multiple'` selection, a user clicks the first node and Shift-clicks the second. Selection keys come in the order they joined, so the first is the start, which matters with a `direction`.

### Search the graph as drawn

By default queries run on the data, folds and time window ignored. `visible: true` runs them on the graph as drawn:

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
type Link = { id: string; from: string; to: string }

const items: Item[] = []
const links: Link[] = []
const definition = defineGraph({
  marks: [edges(links, { source: 'from', target: 'to' }), nodes(items)],
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Sample graph' })

const shown = graph.paths.shortest('a', 'f', { visible: true })
const everything = graph.paths.shortest('a', 'f')
console.log(shown?.cost, everything?.cost)
```

- Nodes and edges that are hidden (time window, zoom range, layer, `hide` state) are left out.
- A folded group stands for the nodes it hides, and the edges inside it are left out.
- A merged edge is reported by the key of one of its members: a state set on that key shows on the merged edge. With a time window, a member counts only when its own `time` meets the window.

### Search without a graph

`createPathFinder({ marks })` runs the same queries on marks, with no element and no browser: on a server, in a worker, in a test. It reads arrays, and follows live sources until `destroy()`. `visible` has no effect there.

## Common Mistakes

### HIGH Weights that are missing or negative

A weight that is missing, not a number or infinite makes the edge impossible to cross, a number stored as a string included. A negative weight throws a `RangeError`. When a path is unexpectedly `null` or long, check the weights on the way, and convert them in the data or in a function.

### HIGH Reading `null` or an empty result as a bug

`shortest` returns `null` when no path joins the two nodes, when a key is unknown, and when an end fails the `nodes` predicate. Keys are compared as given: `1` and `'1'` differ. `reach` gives an empty result for an unknown key, never `null`.

### HIGH Expecting a directed search by default

An arrow on an edge does not make the search directed. Pass `direction: 'forward'` to follow arrows and `'backward'` to go upstream.

```ts expect-error=TS2322
import { createPathFinder, edges, nodes } from '@bruno00o/graph'

type Item = { id: string }
type Link = { id: string; from: string; to: string }
const items: Item[] = []
const links: Link[] = []
const finder = createPathFinder({
  marks: [nodes(items), edges(links, { source: 'from', target: 'to' })],
})

finder.shortest('a', 'b', { direction: 'downstream' })
```

### MEDIUM A weight field that does not exist

`weight` is checked against the edge items of the marks, so a misspelled field does not compile:

```ts expect-error=TS2820
import { createPathFinder, edges, nodes } from '@bruno00o/graph'

type Item = { id: string }
type Link = { id: string; from: string; to: string; distance: number }
const items: Item[] = []
const links: Link[] = []
const finder = createPathFinder({
  marks: [nodes(items), edges(links, { source: 'from', target: 'to' })],
})

finder.shortest('a', 'b', { weight: 'distnace' })
```

### MEDIUM A negative or NaN `maxCost`

`reach` throws a `RangeError`. Omit `maxCost` for no limit rather than passing `-1`.

### MEDIUM Searching the data and expecting what is drawn

Without `visible: true` a path may run through nodes hidden in a folded group or outside the time window, and highlighting it puts states on elements that are not on screen.

### MEDIUM Forgetting `destroy()` on a path finder

A finder subscribes to live sources when created, and keeps listening until `destroy()`.

## Completion

The task is done when:

- every `shortest` call handles `null`;
- weights are finite numbers of 0 or more, or deliberately absent to block an edge, and `direction` is set whenever arrows matter;
- `reach` in interactive code has a `maxCost`;
- a highlighted result goes through a declared state, and is cleared when it no longer applies;
- `visible: true` is used when the path must follow folds, time and zoom;
- a finder is destroyed when finished;
- `tsc` accepts the code.

## References

Every page has a Markdown version: add `.md` to its URL.

- [Paths guide](https://bruno00o.github.io/graph/docs/paths), [Paths API](https://bruno00o.github.io/graph/docs/api/paths)
- [Measures guide](https://bruno00o.github.io/graph/docs/analysis), [analysis API](https://bruno00o.github.io/graph/docs/api/analysis), example [graph measures](https://bruno00o.github.io/graph/examples/graph-measures)
- [Two ways out](https://bruno00o.github.io/graph/docs/paths#two-ways-out), [ways and twoWays API](https://bruno00o.github.io/graph/docs/api/ways), example [rings and branches](https://bruno00o.github.io/graph/examples/rings-and-branches)
- Examples: [path costs](https://bruno00o.github.io/graph/examples/weighted-path), [upstream and downstream](https://bruno00o.github.io/graph/examples/upstream-downstream), [detour around blocked nodes](https://bruno00o.github.io/graph/examples/detour), [neighborhood by hops](https://bruno00o.github.io/graph/examples/k-hop-neighborhood), [within a cost budget](https://bruno00o.github.io/graph/examples/cost-budget), [connected components](https://bruno00o.github.io/graph/examples/connected-components), [path through waypoints](https://bruno00o.github.io/graph/examples/waypoints)
