---
name: multilayer
description: >
  Use when several kinds of links join the same @bruno00o/graph nodes and each
  kind is a layer: putting marks in layers with the layer option, showing and
  hiding layers from code, a legend or React state, drawing the edges of each
  layer in their own band, declaring which edges carry other edges with
  supportedBy, walking carriers and carried edges with graph.support or
  createSupportFinder, lighting the support of a selection, and drilling down
  from one layer to the next.
metadata:
  purpose: >
    Layers, bands, support and drill down: layer on node, edge and shape marks,
    graph.layers and controlled hidden layers, supportedBy and the support
    walks, the support states of defineGraph, and the hide-state pattern for
    opening edges one level at a time.
  type: sub-skill
  library: '@bruno00o/graph'
sources:
  - src/support.ts
  - src/types.ts
  - src/host/graph-instance.ts
  - docs/content/docs/(guide)/multilayer.mdx
  - docs/content/docs/api/support.mdx
requires:
  - core
---

# Layers and support

Load the core skill first (`intent load @bruno00o/graph#core`). A layer is a name shared by any number of marks, node and shape marks included; marks without a `layer` belong to none and always show. Two features sit on layers: hiding and showing them at run time, and `supportedBy`, which says that an edge of one layer is carried by a path of edges of another (a route runs along paths, a path along segments).

## Setup

Give each kind of link its own edge mark and a `layer`. On the edges that are carried, declare `supportedBy`: a field or function that returns the key, or the list of keys, of the edges that carry the edge, in the order of the path they form.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Place = { id: string; name: string }
type Segment = { id: string; from: string; to: string }
type Path = { id: string; from: string; to: string; over: string[] }
type Route = { id: string; from: string; to: string; over: string[]; name: string }

const places: Place[] = []
const segments: Segment[] = []
const paths: Path[] = []
const routes: Route[] = []

const definition = defineGraph({
  marks: [
    edges(segments, { source: 'from', target: 'to', layer: 'segments' }),
    edges(paths, {
      source: 'from',
      target: 'to',
      layer: 'paths',
      supportedBy: 'over',
      stroke: 'var(--graph-cat-1)',
    }),
    edges(routes, {
      source: 'from',
      target: 'to',
      layer: 'routes',
      supportedBy: 'over',
      stroke: 'var(--graph-cat-2)',
      dash: 'dashed',
    }),
    nodes(places, { label: 'name' }),
  ],
})
const graph = mountGraph(document.body, {
  definition,
  ariaLabel: 'Layers',
  initialHiddenLayers: ['routes'],
})
```

Result: three edge layers over the same nodes, `routes` hidden at mount. With literal names, TypeScript knows the layers and `graph.layers` refuses a name no mark gives. `defineGraph` throws for an empty name, or for more than 128 node marks, 128 edge marks or 128 shape marks in layers.

## Core Patterns

### Show and hide layers

```ts
import type { GraphInstance } from '@bruno00o/graph'

export function toggleLayers(graph: GraphInstance) {
  console.log(graph.layers.names(), graph.layers.hidden(), graph.layers.isHidden('routes'))
  graph.layers.hide(['routes'])
  graph.layers.toggle('paths')
  graph.layers.show()
  graph.layers.set(['segments'])
  return graph.on('layerchange', ({ hiddenLayers }) => console.log(hiddenLayers))
}
```

- `names` lists layers in the order of the first mark of each. `hide` and `show` without a list act on every layer. A hidden name that no mark gives yet applies when a mark gives it.
- Each change emits `layerchange` (`{ hiddenLayers }`) and updates `hiddenLayers` in the store.
- The legend has a `layers` section with one toggle per layer, through `graph.layers` (tools skill).
- Toggling reads no data and costs about one frame however large the layer: prefer it to filtering arrays.
- A helper that takes any graph types it `GraphInstance`. To keep layer and state names checked in a helper, type the parameter `ReturnType<typeof mountMyGraph>`.

### Control the hidden layers from state

Pass `hiddenLayers` at mount to own them: `graph.layers` and the legend then call `onLayerChange`, each request starting from the last one not answered yet, and only `update({ hiddenLayers })` changes what shows. In React, pass both props to `<Graph>` from the first render (react skill).

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Place = { id: string }
type Segment = { id: string; from: string; to: string }
const places: Place[] = []
const segments: Segment[] = []

const definition = defineGraph({
  marks: [
    edges(segments, { source: 'from', target: 'to', layer: 'segments' }),
    nodes(places, { layer: 'places' }),
  ],
})

let hidden: ('segments' | 'places')[] = []
const graph = mountGraph(document.body, {
  definition,
  ariaLabel: 'Layers',
  hiddenLayers: hidden,
  onLayerChange: (event) => {
    hidden = [...event.hiddenLayers]
    graph.update({ hiddenLayers: hidden })
  },
})
```

### What a hidden layer is

- Hiding a layer hides its nodes, edges and shapes, and the edges of any layer that end on its nodes, but not the shapes of other layers.
- Hidden elements are not drawn, labeled, picked, reached by keyboard or lasso, nor exported. The legend, the minimap, hulls and `graph.paths` with `visible: true` leave them out, and a hovered or focused element that hides loses hover or focus.
- A hidden element stays in the data, the selection and the states. Layouts still place it and `view.fit` still frames it, so nothing moves when a layer toggles. To leave a layer out of the data, leave its mark out.

### Bands between the same nodes

Parallel edges from marks of different layers gather in one band per layer, in the order of the marks, with a gap between bands, so every pair of nodes shows its layers in the same order. Edges of marks without a layer form a band of their own, and a band keeps its place when another layer hides. Merged edges never mix layers.

### Walk the support

```ts
import type { GraphInstance } from '@bruno00o/graph'

export function trace(graph: GraphInstance) {
  const below = graph.support.carriers('route-7')
  const direct = graph.support.carriers('route-7', { maxDepth: 1 })
  const above = graph.support.carried('segment-12')
  console.log(below.edges, below.depths, below.nodes, direct.edges.length, above.edges.length)
  graph.states.set('trace', below)
}
```

- `carriers(key)` goes down: the edges that carry the edge, then the edges that carry those, down to edges nothing carries. `carried(key)` goes up the same way.
- Each walk returns `{ edges, depths, nodes }`: edge keys by depth then in path order, `depths[i]` the depth of `edges[i]` from 1, and the keys of their end nodes. Pass it to `graph.states.set(state, walk)` directly (declare `trace` as a free state).
- `maxDepth: 1` keeps the direct carriers or carried edges. Anything but a number of 0 or more throws a `RangeError`.
- Each edge appears once, at its first depth. A cycle of support stops where it comes back, and the start edge is never listed. An unknown start key gives an empty walk.
- Walks read data, not the screen: hidden edges are walked too.
- A key in `supportedBy` that names no edge is a `missing-carrier` in `graph.issues()`, and the edge waits for it.
- `createSupportFinder({ marks })`, from the main entry, runs the same walks without mounting a graph (a server, a worker, tests). `marks` is an array of marks or a definition. It subscribes to live sources and applies their changes at the next walk.
- `follow` (edges skill) reads the same key lists to draw an edge along its carriers. It neither lights nor walks the support, and the two options can sit on one mark.

### Light the support of a selection

`support` in `defineGraph` names two free states. When the selection holds edges, the graph gives the first to everything that carries them and the second to everything they carry, ends included, and keeps them current as the selection and the data change.

```ts
import { defineGraph, edges, nodes } from '@bruno00o/graph'

type Place = { id: string }
type Hop = { id: string; from: string; to: string; over: string[] }
const places: Place[] = []
const hops: Hop[] = []

const definition = defineGraph({
  marks: [
    edges(hops, { source: 'from', target: 'to', supportedBy: 'over' }),
    nodes(places),
  ],
  states: {
    carrier: { stroke: 'var(--graph-accent)', strokeWidth: 3, raise: true },
    carried: { stroke: 'var(--graph-cat-4)', strokeWidth: 3, raise: true },
  },
  support: { carriers: 'carrier', carried: 'carried' },
})
```

Leave one out, or pass `null`, to light one direction only. With `raise: true` the lit edges draw above the other marks.

### Drill down

To show the top layer alone and open one edge at a time, keep every edge in the graph and close the lower ones with a `hide: true` state: a hidden edge stays in the data, so `graph.support` still walks it.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'
import type { Key } from '@bruno00o/graph'

type Place = { id: string; x: number; y: number }
type Segment = { id: string; from: string; to: string }
type Path = { id: string; from: string; to: string; over: string[] }
type Route = { id: string; from: string; to: string; over: string[]; name: string }

const places: Place[] = []
const segments: Segment[] = []
const paths: Path[] = []
const routes: Route[] = []

const definition = defineGraph({
  marks: [
    edges(segments, { source: 'from', target: 'to', layer: 'segments' }),
    edges(paths, { source: 'from', target: 'to', layer: 'paths', supportedBy: 'over' }),
    edges(routes, { source: 'from', target: 'to', layer: 'routes', supportedBy: 'over', label: 'name' }),
    nodes(places, { x: 'x', y: 'y' }),
  ],
  states: {
    closed: { hide: true },
    open: { stroke: 'var(--graph-accent)', raise: true },
  },
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Drill down' })

const lower = [...paths, ...segments].map((edge) => edge.id)
const opened = new Set<Key>()

function reveal() {
  const revealed = new Set<Key>()
  for (const key of opened) {
    for (const carrier of graph.support.carriers(key, { maxDepth: 1 }).edges) revealed.add(carrier)
  }
  graph.states.set('closed', { edges: lower.filter((key) => !revealed.has(key)) })
  graph.states.set('open', { edges: [...opened] })
}

reveal()
graph.on('doubleclick', ({ target }) => {
  if (target?.kind !== 'edge') return
  if (opened.delete(target.key)) {
    for (const deeper of graph.support.carriers(target.key).edges) opened.delete(deeper)
  } else {
    opened.add(target.key)
  }
  reveal()
})
```

- Layers and states combine: an element shows only when neither hides it. A drill down usually shows every layer and lets states do the opening.
- Open with `carriers(key, { maxDepth: 1 })`, and close with `carriers(key)` so that closing an edge also closes what was opened under it.
- Write the states only on open, close and reset, not on hover.
- A double-click on an edge has no default effect (except on a merged edge with `openMerges`, groups skill). It arrives after the two clicks that select the edge.

## Common Mistakes

### HIGH Hiding a layer by filtering data you still want to walk

`graph.support` reads the data in the graph. With the lower edges removed from the marks, the walks cannot find them and `missing-carrier` is reported; a removed edge also leaves the selection, the states and the counts. Keep every edge and hide with a layer toggle or a `hide: true` state.

### HIGH Filling the support states yourself

The graph owns the two states named by `support` and replaces their members at each selection change, so a `graph.states.set('carrier', ...)` of your own is overwritten. Use another free state for your own highlights, such as `trace`.

### HIGH Declaring the support states in `support` but not in `states`

`support: { carriers: 'carrier' }` needs `carrier` declared in `states`, and it cannot be `selected`, `hovered` or `focused`. Otherwise `defineGraph` throws a `TypeError`, and TypeScript refuses an unknown name:

```ts expect-error=TS2322
import { defineGraph, edges, nodes } from '@bruno00o/graph'

type Place = { id: string }
type Hop = { id: string; from: string; to: string; over: string[] }
const places: Place[] = []
const hops: Hop[] = []

defineGraph({
  marks: [edges(hops, { source: 'from', target: 'to', supportedBy: 'over' }), nodes(places)],
  states: { lit: { stroke: 'var(--graph-accent)' } },
  support: { carriers: 'carrier' },
})
```

### MEDIUM Hiding a node layer and expecting its edges to stay

A hidden node layer hides the edges that end on its nodes, from every layer. To keep an edge layer visible, keep the layers of its end nodes visible, or give the nodes no layer.

### MEDIUM A layer name no mark gives

```ts expect-error=TS2345
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Place = { id: string }
type Segment = { id: string; from: string; to: string }
const places: Place[] = []
const segments: Segment[] = []

const definition = defineGraph({
  marks: [edges(segments, { source: 'from', target: 'to', layer: 'segments' }), nodes(places)],
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Layers' })

graph.layers.hide(['nope'])
```

With the item type written on the call (`edges<Segment>(segments, { layer: 'segments' })`), names become `string`: every string passes and a typo hides nothing. Type the arrays and let the call infer.

### MEDIUM Expecting toggling a layer to move the drawing

Layouts place hidden elements, `view.fit` frames them, and a band keeps its place. If the drawing should close the gap, filter the data. A hidden layer is left out of `graph.count().shown` and `graph.shown()`.

### MEDIUM Walking support on a key typed differently

`1` and `'1'` are different keys: a carrier that does not match is reported as `missing-carrier` and skipped, so a walk looks shorter than expected. Check `graph.issues()`.

### MEDIUM Switching to a controlled `hiddenLayers` after mount

Whether layers are controlled is decided at mount. A prop that starts `undefined` and is set later does not take control. Pass the initial array, or `initialHiddenLayers` for an uncontrolled start.

### MEDIUM Forgetting `destroy` on a support finder

`createSupportFinder` subscribes to live sources as soon as it is created. Call `destroy()` when the page or request ends; walks are empty afterwards.

## Completion

The task is done when:

- every layered mark has a literal `layer`, and layer names type-check against `graph.layers`;
- `graph.issues()` has no `missing-carrier` and support walks return the expected edges;
- support states named in `support` are declared free states that your code never fills;
- a drill down closes lower edges with a `hide` state and opens them with `maxDepth: 1`;
- `tsc` passes with no cast on layer names or walks.

## References

Every page has a Markdown version: add `.md` to its URL. The site documents the latest release.

- Guides: [Multilayer graphs](https://bruno00o.github.io/graph/docs/multilayer), [Transformations](https://bruno00o.github.io/graph/docs/transformations#hide-without-losing-state), [Paths](https://bruno00o.github.io/graph/docs/paths)
- API: [support](https://bruno00o.github.io/graph/docs/api/support), [edges](https://bruno00o.github.io/graph/docs/api/edges#layers-and-support), [GraphInstance](https://bruno00o.github.io/graph/docs/api/graph-instance)
- Examples: [multilayer](https://bruno00o.github.io/graph/examples/multilayer), [layers from React state](https://bruno00o.github.io/graph/examples/layer-toggles)
