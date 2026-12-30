---
name: layouts
description: >
  Use when placing @bruno00o/graph nodes that have no coordinates: choosing and
  adding a force layout, layers for a hierarchy or flow (with edges that skip
  layers, weigh more or stay out, and last-layer nodes), a tree with centered
  parents, a mind map or an indented tree like a file browser, a grid, rings, a
  radial tree or a geographic layout, running or stopping a layout from code,
  following its progress, framing the result, keeping dragged or data-given
  positions, saving and restoring positions, giving each group a layout of its
  own and arranging a group as it unfolds, layers fixed by a field, positions
  computed by your own code, writing a custom layout, or finding why nodes do
  not move or pile up.
metadata:
  purpose: >
    Where nodes go: the ready-made layouts and when to pick each, the
    definition and run-time ways to start a layout, a layout for each group,
    which nodes a layout may move, positions from data and from code, saving and
    restoring them, and the mistakes that leave nodes on a spiral or still.
  type: sub-skill
  library: '@bruno00o/graph'
sources:
  - src/layouts/index.ts
  - src/layouts/force/index.ts
  - src/layouts/layers/index.ts
  - src/layouts/tree.ts
  - src/layouts/indented-tree.ts
  - src/layouts/grid.ts
  - src/layouts/rings.ts
  - src/layouts/radial.ts
  - src/layouts/geo.ts
  - src/layouts/placed.ts
  - src/layouts/chains/index.ts
  - src/types.ts
  - src/host/graph-instance.ts
  - src/host/layout-session.ts
  - src/host/layout-graph.ts
  - src/core/layout-slots.ts
  - src/layouts/scopes.ts
  - src/host/data-status.ts
  - docs/content/docs/(guide)/layout.mdx
  - docs/content/docs/(guide)/positions.mdx
  - docs/content/docs/api/force.mdx
  - docs/content/docs/api/layouts.mdx
  - docs/content/docs/api/chains.mdx
requires:
  - core
---

# Place nodes with a layout

Load the core skill first (`intent load @bruno00o/graph#core`): data, marks and the instance are the same. Without a layout, nodes with no `x` and `y` start in a compact spiral, or next to their placed neighbors; that is a starting point, not a drawing. A layout is an object passed as `layout` to `defineGraph`, or to `graph.layout.run` for one run.

## Choose a layout

| Need                                                   | Layout         | Import                           |
| ------------------------------------------------------ | -------------- | -------------------------------- |
| General network, clusters from the links               | `force`        | `@bruno00o/graph/layouts/force`  |
| Directed flow, hierarchy, DAG, dependencies            | `layers`       | `@bruno00o/graph/layouts`        |
| Tree with centered parents, org chart, mind map        | `tree`         | `@bruno00o/graph/layouts`        |
| Tree as an indented list, one node per row             | `indentedTree` | `@bruno00o/graph/layouts`        |
| Rows of equal places, sorted by a field                | `grid`         | `@bruno00o/graph/layouts`        |
| One hub in the middle, the rest in rings by rank       | `rings`        | `@bruno00o/graph/layouts`        |
| Tree or distance from a root, drawn in rings           | `radial`       | `@bruno00o/graph/layouts`        |
| Places with longitude and latitude, no basemap         | `geo`          | `@bruno00o/graph/layouts`        |
| Positions your own code computed                       | `placed`       | `@bruno00o/graph/layouts`        |
| Chains between exits drawn as arcs, branches in fans   | `chains`       | `@bruno00o/graph/layouts/chains` |

- `force` animates while it settles, in a Web Worker, and handles hundreds of thousands of nodes. The others report their result at once, on the main thread, and nodes glide to it.
- `force` places only the new nodes when nodes arrive later; the others lay out every free node again. `layers({ keepPositions: true })` does so while moving the placed nodes as little as it can, and `tree` and `indentedTree` keep their new drawing close to the old one.
- Read [references/chains.md](references/chains.md) to use `chains`, and [references/custom-layout.md](references/custom-layout.md) to write a layout of your own.

## Setup

Pass the layout to `defineGraph`. It runs on the first batch of nodes.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'
import { force } from '@bruno00o/graph/layouts/force'

type Item = { id: string; label: string; group: string }
type Link = { id: string; from: string; to: string }

const items: Item[] = []
const links: Link[] = []

const definition = defineGraph({
  marks: [
    edges(links, { source: 'from', target: 'to' }),
    nodes(items, { color: 'group', label: 'label' }),
  ],
  layout: force({ edgeLength: 60 }),
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Sample graph' })
```

The view keeps the graph framed while it settles, until the user pans or zooms.

Options of `force`, where a negative or non-finite value falls back to the default ([force API](https://bruno00o.github.io/graph/docs/api/force)):

- `edgeLength` 40, `repulsion` 80, `gravity` 0.04, `spacing` 6, `steps` 300. With unfolded groups, `cohesion` 0.5 and `groupSpacing` 16.
- `engine` `'auto'` picks the GPU or the CPU. `multilevel` `'auto'` works in levels from 100 moving nodes, on runs that move at least half of them.
- `untangle` `true`: once the forces settle, a pass turns branches and moves nodes to remove edge crossings, then nodes glide there. It is skipped above 4 crossings per edge and with unfolded groups. `{ work }` limits it by an amount of work, 42,000,000 by default (about 0.3 s on a fast laptop), with the same result on every machine; `{ budget }` limits it in milliseconds, which makes the result depend on the machine. `false` keeps the result of the forces.

## Core Patterns

### Layers for a flow

```ts
import { defineGraph, edges, nodes } from '@bruno00o/graph'
import { layers } from '@bruno00o/graph/layouts'

type Step = { id: string; title: string }
type Dependency = { id: string; before: string; after: string }

const steps: Step[] = []
const dependencies: Dependency[] = []

const definition = defineGraph({
  marks: [
    edges(dependencies, { source: 'before', target: 'after', arrow: 'target' }),
    nodes(steps, { label: 'title' }),
  ],
  layout: layers({ direction: 'right', root: 'start', layerSpacing: 80, nodeSpacing: 16 }),
})
```

- Every edge points from one layer to a later one, in `direction`: `'down'` (default, first layer at the top), `'up'`, `'right'` or `'left'`. Edges that close a cycle are turned around, as few as possible, and still drawn.
- `root` (a key, or a list of keys) forces nodes onto the first layer; edges into them are turned around.
- `layerSpacing` and `nodeSpacing` are gaps between node borders, in world units. Defaults: twice the largest diameter (at least diameter plus 24) between layers, the largest diameter (at least 8) inside a layer.
- Separate components and lone nodes sit side by side, the largest first. The same graph always gives the same result.
- `keepPositions: true` keeps placed nodes close to where they are when others arrive, for a graph unfolded step by step. Crossings add up over arrivals: call `graph.layout.run()` for a new drawing. A group that unfolds opens where its folded node was. Give folded groups the `size` of the nodes: a larger one changes the thickness of its layer when it unfolds, and what is around it moves. It has no effect when a group has a layout of its own.
- `rank` takes the layers from a field or a function of the item instead of the edges. `edgeSpan`, `edgeWeight`, `edgeRanked` and `last` read the edges: layers to skip, heavy edges kept short, edges left out, nodes forced onto the last layer. Read [references/layer-edges.md](references/layer-edges.md) before using any of them.
- With unfolded groups, `layers` keeps room beside a container for a label on its left or right, at the width it is drawn with. Without a page, that width depends on `measureText` (headless skill).

### Trees and mind maps

`tree({ root: 'start' })` centers each node on its children, in the order of their edges, where `layers` is more compact but lets parents drift. `tree({ direction: 'right', bothSides: true })` draws a mind map. `indentedTree()` puts one node per row, each branch under its parent and further right, like the folders of a file browser: pair it with `elbowRouting` (edges skill), and prefer it for a narrow panel and up to about a hundred visible nodes. Without `root`, each separate part starts from its only node that no edge leads into. Read [references/trees.md](references/trees.md) for corners on the edges, sorting children, arrivals and fixed roots.

### Grid, rings, radial

```ts
import { defineGraph, edges, nodes } from '@bruno00o/graph'
import { grid, radial, rings } from '@bruno00o/graph/layouts'

type Item = { id: string; label: string; group: string }
type Link = { id: string; from: string; to: string }

const items: Item[] = []
const links: Link[] = []

const marks = [
  edges(links, { source: 'from', target: 'to' }),
  nodes(items, { label: 'label' }),
]

const sorted = defineGraph({
  marks,
  layout: grid<Item>({ columns: 6, order: (a, b) => a.group.localeCompare(b.group) }),
})
const ranked = defineGraph({ marks, layout: rings({ center: 'hub', order: 'degree' }) })
const tree = defineGraph({ marks, layout: radial({ root: 'hub', spacing: 32 }) })
```

- `grid`: rows from the top left, as many columns as rows unless `columns` says otherwise. `spacing: { rows, columns }` sets one gap for each direction, for room under the nodes for labels.
- `rings`: the first node of `order` in the middle (or `center`), then rings outward, filled by count.
- `rings({ rank, ranks })` makes one ring per value of a field or a function of the item, a number or a string: `rings<Item>({ rank: 'group', ranks: ['core'] })`.
  - Rings go outward in this order: the values of `ranks`, numbers ascending, strings in order of first appearance, then one ring for the nodes without a value. A value no node has gets no ring.
  - A lone node on the first ring sits in the middle, and the `center` node stays out of the rings. A crowded ring grows.
  - `ranks` takes an array or another iterable object, not a bare string.
- `radial`: a breadth-first walk from `root` (a key, a list of keys, or by default the busiest node), each node on the ring of its distance, each branch with a slice of the circle in proportion to its size. Unreachable nodes go on an outer ring.
- `spacing` is a gap between the borders of the largest nodes. Default: the largest diameter, at least 24. `0` is allowed.
- `order` is `'degree'` (busiest first) or a comparator of two items. Inside `defineGraph` the types of `marks` do not reach the layout: write `grid<Item>(...)`. `graph.layout.run` infers them.

### Geography without a basemap

```ts
import { defineGraph, nodes } from '@bruno00o/graph'
import { geo } from '@bruno00o/graph/layouts'

type Place = { id: string; name: string; lng: number; lat: number }
const places: Place[] = []

const definition = defineGraph({
  marks: [nodes(places, { label: 'name' })],
  layout: geo<Place>({ longitude: 'lng', latitude: 'lat', center: { longitude: 2.35, latitude: 48.86 }, scale: 4096 }),
})
```

- `geo` places nodes in the Web Mercator world of a map (512 units wide, times `scale`), then moves apart the ones that would overlap. A node whose spot is free stays exactly there; one without coordinates goes next to its placed neighbors.
- `longitude` and `latitude` default to the fields of those names.
- Without `scale` and `center`, both follow the data, so new nodes can move the others: give both to keep positions steady.
- The `longitude` and `latitude` channels of `nodes()` pin nodes to their place and do not separate them; use `geo` when overlap matters.

### Run a layout from code

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'
import { force } from '@bruno00o/graph/layouts/force'
import { grid, rings } from '@bruno00o/graph/layouts'

type Item = { id: string; label: string }
type Link = { id: string; from: string; to: string }

const items: Item[] = []
const links: Link[] = []

const definition = defineGraph({
  marks: [edges(links, { source: 'from', target: 'to' }), nodes(items, { label: 'label' })],
  layout: force(),
  view: { autoFit: 'layouts' },
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Sample graph' })

const completed = await graph.layout.run()
await graph.layout.run(undefined, { keys: graph.selection.get().nodes })
await graph.layout.run(force({ edgeLength: 100 }), { fit: true })
await graph.layout.run(grid(), { fit: { padding: 48 }, duration: 600 })
await graph.layout.run(rings(), { duration: 0 })
await graph.layout.run(force(), { keys: graph.shown().nodes, others: 'ignored', fit: true })
await graph.layout.run(force(), { signal: AbortSignal.timeout(2000) })
graph.layout.stop()
console.log(completed)
```

- `run()` lays out every free node with the layout of the definition, from where nodes are, after applying pending data changes. A layout passed to `run` serves that run only.
- `keys` limits the run to those nodes. The run starts with less energy and without the pull to the center, so moved nodes stay near the rest.
- `others` says what the nodes left out of `keys` are:
  - `'anchors'` (default): they stay in the graph the layout reads, still.
  - `'ignored'`: they are left out with their edges, and the keys are laid out as a whole graph of their own. Use it for what a filter leaves on screen (`graph.shown().nodes`).
- `fit` frames the result: `true`, or fit options (`nodes`, `edges`, `padding`, `maxZoom`, `duration`). It aims at the final positions, so the view moves with the nodes.
- `duration` is the glide of a result reported at once, in milliseconds; default `transitions.layout` (400). It does not affect `force`, which animates by itself.
- `stop()`, or an aborted `signal`, ends the run and leaves every node where it is.

The promise:

- `true` when the run ends, `false` when it is stopped, aborted or replaced, when the graph is destroyed or when the layout throws. A throw goes to the `error` of `layoutend` and to `reportError`, or `console.error` in Node, Deno and Bun, and nodes stay where they were.
- A function option (`order`, `rank`, `longitude`, `edgeWeight`, `exits`, the function of `placed`) that throws on an item does not fail the run: the item counts as one without a value, last for `order` and `rank`, and the error is reported once.
- It rejects when there is no layout to run, on a map, or when an option is not valid.

`graph.store.get().layout` holds `running` and `progress`, and `layoutstart` and `layoutend` fire around a run: a typed progress bar is in [references/progress.md](references/progress.md).

### Positions computed by your code

When the app computes its own arrangement (by kind, along a chain, from a place), run it with `placed`: it behaves like any layout, with the promise, events, glide, `fit` and `persistPositions`. `graph.layout.compute` gives the result of a layout by key without moving anything, to combine with your own placement.

```ts
import type { GraphInstance, Key, Point } from '@bruno00o/graph'
import { layers, placed } from '@bruno00o/graph/layouts'

export async function sideBySide(graph: GraphInstance, parts: readonly (readonly Key[])[]) {
  const positions = new Map<Key, Point>()
  let offset = 0
  for (const keys of parts) {
    const part = await graph.layout.compute(layers(), { keys, others: 'ignored' })
    const xs = [...part.values()].map((point) => point.x)
    const shift = offset - Math.min(...xs)
    for (const [key, point] of part) positions.set(key, { x: point.x + shift, y: point.y })
    offset += Math.max(...xs) - Math.min(...xs) + 120
  }
  return graph.layout.run(placed(positions), { fit: true, duration: 500 })
}
```

- `placed(positions)` takes entries of key and point (a `Map`, `positions.snapshot()`, a `compute` result), or a function of the item that returns a point, `null` or `undefined`: `placed<Item>((item) => item.home ?? null)`. Positions are in world units. A `Map` is used as it is, so leave it alone after the call.
- A free node without a finite position stays where it is.
- `compute(layout?, { keys, others, signal })` resolves to a `Map` of the nodes it lays out, empty when no node is free. It applies pending data first, starts from where nodes are and leaves a run in progress going.
- It rejects without a layout, on a map, when `signal` aborts, when the layout throws and when the graph is destroyed.

### Decide when layouts run again

- **First batch of nodes**: the whole layout runs. With live sources that report their loading, it waits for all their rows (`waitForData`, core skill).
- **Nodes added later**: with `force`, only the new nodes run, next to their placed neighbors, while the rest stays still. With the other layouts every free node is laid out again. An array that grows in batches therefore ends up different from one given at once: when it is complete, call `graph.layout.run()`.
- **Another layout, or other options**: every free node is laid out again on the next frame. Options are compared one by one, a list of keys, names or numbers by its content, so `force({ edgeLength: 60 })` or `layers({ last: ['a', 'b'] })` built again in a render restarts nothing. Functions and other objects are compared by identity: declare them once.
- **`layout: null`** (the default) stops an automatic run and leaves nodes where they are.
- **A fold, an unfold, a change of `groups()` or `merge`**: nodes never shown before count as nodes added later, so only `force` leaves the others still, and nothing runs without such nodes. `relayout: true` in the definition runs the whole layout again. `groupRoom: true` makes room for a group that grows (groups skill).
- **The view** follows only the first run. `view: { autoFit: 'layouts' }` frames every run, until the user pans or zooms.
- **Without a page** (`createGraph`), layouts run on the calling thread, without a Web Worker or a GPU: `await graph.settled()` waits for the end (headless skill).

### Which nodes move

- Positions from data win. A mark with `x` and `y` channels pins every node whose values are finite. It still pushes and pulls the others, so free nodes settle around it. A node whose `x` or `y` is `null` is free.
- A node dragged during a run, or set with `graph.positions.set`, stays pinned until the run ends.
- `layers` moves a free node aside along its layer when it would sit closer to a fixed one than `nodeSpacing`; the order of the layer stays. With unfolded groups, overlaps can remain where fixed nodes leave too little room.
- `grid`, `rings` and `radial` give fixed nodes no place, so holes can remain where fixed nodes sit.
- A node moves with its data only when its own `x` or `y` changes: a node the user dragged does not jump back when another field changes. `graph.positions.reset(keys?, { duration })` puts nodes back where their data places them.

### Give a group a layout of its own

`container.layout` on `nodes()` or `groups()` (a layout, `null`, or a function of the group item) lays the members of an unfolded group out together. The layout of the definition then places the group as one block.

- `graph.layout.run()` works with group layouts only, without a layout in the definition.
- A group arranges its members as it unfolds, and the nodes around make room.
- Members placed by `x` and `y` in the data stay, and members arranged by a group layout are not spread.

Read [references/group-layouts.md](references/group-layouts.md) for a typed example, the order of runs, what reruns when, and the limits.

### Move, save and restore positions

```ts
import { type GraphDefinition, type GraphInstance, type Key, mountGraph, type Point } from '@bruno00o/graph'

export function savePositions(graph: GraphInstance) {
  const saved = graph.positions.snapshot()
  localStorage.setItem('positions', JSON.stringify([...saved]))
}

export function mountRestored(container: HTMLElement, definition: GraphDefinition) {
  const stored = localStorage.getItem('positions')
  const entries: [Key, Point][] = stored ? JSON.parse(stored) : []
  return mountGraph(container, { definition, ariaLabel: 'Sample graph', initialPositions: entries })
}

export function arrange(graph: GraphInstance) {
  graph.positions.set([
    ['n1', { x: 0, y: 0 }],
    ['n2', { x: 80, y: 0 }],
  ])
  return graph.positions.get('n1')
}
```

Restoring with `initialPositions` (on `mountGraph`, `mountMapGraph`, `<Graph>` and `<MapGraph>`):

- Nodes with an entry are drawn there and count as laid out: no layout run, no `positionchange`, nothing for `persistPositions` to write. They are not pinned.
- A node without an entry is an arrival: `force` places it next to its placed neighbors, the other layouts lay out every free node again, the restored ones included.
- Positions from the data win, and entries that are not finite are skipped. The entries serve only the first data: the first batch, or the rows that arrive while a live source loads.
- A snapshot belongs to one surface: positions read on a map go back to a map graph. A graph that moves between its canvas and a map keeps each side's positions by itself (map skill).

Moving and reading:

- `positions.set` moves a node even when its position comes from data channels; it stays there until its own `x` or `y` changes in the data. A point that is not finite is skipped, with a warning in development.
- `snapshot()` reads a node still gliding where it is going; `snapshot({ settled: false })` reads where it is drawn at that moment.
- `positionchange` fires after a drag, `positions.set` or a finished run, with `origin` `'drag'`, `'api'`, `'layout'` or `'agent'` (agent bridge). Moves that come from the data do not emit it, so writing positions back to the data does not loop. A stopped run emits nothing.

To keep a layout as data, write the result into the items and read it back with the `x` and `y` channels: those nodes then keep their place for every later run. With TanStack DB, `persistPositions` does this (tanstack-db skill). To let the user save a whole arrangement as one record, or to save degrees across surfaces, read [references/saving-arrangements.md](references/saving-arrangements.md).

## Common Mistakes

### HIGH Importing `force` from the layouts entry point

`force` is only in `@bruno00o/graph/layouts/force`, so that a graph without it carries none of its code.

```ts expect-error=TS2305
import { force } from '@bruno00o/graph/layouts'

force()
```

### HIGH Expecting a layout to move nodes that have `x` and `y`

Channels `x` and `y` on the node mark pin every node with finite values. A graph whose every node has coordinates never moves, and a layout in its definition does nothing. Leave the channels out, or return `null` for the nodes that should be free.

### HIGH Running a layout on a map

Layouts do not run while the graph is on a map: positions come from `longitude` and `latitude`, nodes without them stay near their neighbors, a layout in the definition or in a group logs a warning in development and `graph.layout.run` rejects. They run again once the graph is back on its canvas. Use `geo` on a graph without a map to get the same projection.

### MEDIUM Restoring positions with `positions.set` after mount

`positions.set` right after mounting applies the pending data first, which starts the first layout run on every node, then pins the nodes and emits `positionchange` (so `persistPositions` writes the positions back). Pass the snapshot as `initialPositions` instead.

```ts no-check
const again = mountGraph(container, { definition, ariaLabel: 'Sample graph' })
again.positions.set(saved)
```

```ts no-check
const again = mountGraph(container, { definition, ariaLabel: 'Sample graph', initialPositions: saved })
```

### MEDIUM `rank` inside `defineGraph` without the item type

Like `order`, `rank` reads items that TypeScript does not pass to a layout in the same object: a function gets `unknown`, and a field name has no field to match. Write `layers<Step>({ rank: 'level' })`.

```ts expect-error=TS2322
import { defineGraph, nodes } from '@bruno00o/graph'
import { layers } from '@bruno00o/graph/layouts'

type Step = { id: string; level: number }
const steps: Step[] = []

defineGraph({
  marks: [nodes(steps)],
  layout: layers({ rank: 'level' }),
})
```

### MEDIUM Laying out a subset next to nodes that stay as anchors

`run({ keys })` keeps the other nodes in the graph the layout reads, so a subset laid out beside hidden or filtered nodes stays loose around them. When the keys are the whole picture, ignore the others:

```ts
import type { GraphInstance } from '@bruno00o/graph'
import { force } from '@bruno00o/graph/layouts/force'

export function layOutShown(graph: GraphInstance) {
  return graph.layout.run(force(), { keys: graph.shown().nodes, others: 'ignored', fit: true })
}
```

### MEDIUM Expecting `layout.compute` to move nodes

`compute` resolves to the positions by key and moves nothing, emits nothing and changes no store. Give the result to `placed` to run it, or to `positions.set`.

```ts
import type { GraphInstance } from '@bruno00o/graph'
import { grid, placed } from '@bruno00o/graph/layouts'

export async function arrange(graph: GraphInstance) {
  const result = await graph.layout.compute(grid())
  return graph.layout.run(placed(result), { fit: true })
}
```

### MEDIUM Computing many small parts without ignoring the rest

Each `compute({ keys })` with the default `others: 'anchors'` reads the whole graph, so a loop over many small structures costs the graph each time. With `others: 'ignored'`, a call costs what its keys cost. This holds for `compute` only, and not for groups with `container.layout`: `run({ keys })` always reads the whole graph.

### MEDIUM `grid` or `rings` with `order` inside `defineGraph`

TypeScript does not pass the item type of `marks` to a layout in the same object, so a comparator's parameters are `unknown`. Give the type argument: `grid<Item>({ order })`.

```ts expect-error=TS18046
import { defineGraph, nodes } from '@bruno00o/graph'
import { grid } from '@bruno00o/graph/layouts'

type Item = { id: string; label: string }
const items: Item[] = []

defineGraph({
  marks: [nodes(items, { label: 'label' })],
  layout: grid({ order: (a, b) => a.label.localeCompare(b.label) }),
})
```

### MEDIUM Expecting an instant layout to be incremental

`layers`, `tree`, `indentedTree`, `grid`, `rings`, `radial` and `geo` lay out every free node again when nodes arrive, so a streaming graph rearranges whole. For one that must not rearrange, use `force`, `layers({ keepPositions: true })`, or give nodes coordinates.

### MEDIUM Expecting `layers` to draw an undirected graph well

`layers` needs a direction: it puts the nodes without incoming edges first. For an undirected network use `force`, or choose the first layer with `root`.

### MEDIUM Drawing a graph with many cross edges as a `tree`

`tree` follows one parent per node and gives the other edges no room, so they cross nodes and labels. When many nodes have several parents, use `layers`, which places every edge.

### MEDIUM Awaiting `layout.run()` with nothing to run

`run()` without a layout in the definition, in a group or as an argument rejects ("no layout to run"). Pass the layout to `run`, or set `layout` in the definition.

### MEDIUM A group layout with a new function option on every render

`grid({ order: (a, b) => a.rank - b.rank })` in a definition rebuilt in render has a new function each time, so every update runs the layout of every group again. Declare the function once (`const byRank = …`) and pass `grid<Item>({ order: byRank })`.

### MEDIUM Writing positions back on every drag move

`positionchange` fires on every pointer move during a drag. Saving each one floods the store. Listen to `dragend`, or pace the writes.

## Completion

The task is done when:

- nodes with data coordinates are the only fixed ones;
- the graph is framed after the run (automatic for the first; `autoFit: 'layouts'` or `fit` for later ones);
- code that waits for the result awaits `graph.layout.run()` and handles `false`;
- positions saved by a previous mount come back through `initialPositions`, not `positions.set`;
- `tsc` passes with no cast on layouts or positions.

## References

Every page has a Markdown version: add `.md` to its URL. The site documents the latest release.

- Guides: [Layouts](https://bruno00o.github.io/graph/docs/layout), [Positions](https://bruno00o.github.io/graph/docs/positions), [Restore at mount](https://bruno00o.github.io/graph/docs/positions#restore-at-mount)
- API: [force](https://bruno00o.github.io/graph/docs/api/force), [layers, tree, indentedTree, grid, rings, radial, geo, placed](https://bruno00o.github.io/graph/docs/api/layouts), [chains](https://bruno00o.github.io/graph/docs/api/chains)
- Examples: [force layout](https://bruno00o.github.io/graph/examples/force-layout), [force parameters](https://bruno00o.github.io/graph/examples/force-parameters), [layer direction and spacing](https://bruno00o.github.io/graph/examples/layer-spacing), [keep nodes in place](https://bruno00o.github.io/graph/examples/keep-positions), [tree and mind map](https://bruno00o.github.io/graph/examples/tree-and-mind-map), [indented tree](https://bruno00o.github.io/graph/examples/indented-tree), [sorted grid](https://bruno00o.github.io/graph/examples/sorted-grid), [rings](https://bruno00o.github.io/graph/examples/ranked-rings), [radial tree](https://bruno00o.github.io/graph/examples/radial-tree), [geo layout](https://bruno00o.github.io/graph/examples/geo-layout), [fixed and free nodes](https://bruno00o.github.io/graph/examples/fixed-and-free-nodes), [save positions](https://bruno00o.github.io/graph/examples/save-positions), [custom layout](https://bruno00o.github.io/graph/examples/custom-layout), [layers fixed by the data](https://bruno00o.github.io/graph/examples/ranked-layers), [layer edge constraints](https://bruno00o.github.io/graph/examples/layer-constraints), [positions computed by the app](https://bruno00o.github.io/graph/examples/computed-positions)
- Groups in layouts: [how each layout keeps unfolded groups whole](https://bruno00o.github.io/graph/docs/layout#groups), [a layout per group](https://bruno00o.github.io/graph/docs/layout#a-layout-per-group), example [layouts per group](https://bruno00o.github.io/graph/examples/group-layouts)
- Saving: [Save a whole arrangement](https://bruno00o.github.io/graph/docs/positions#save-a-whole-arrangement)
