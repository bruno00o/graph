---
name: edges
description: >
  Use when shaping how @bruno00o/graph draws edges beyond source and target:
  arrows, dashes, widths that shrink when zooming out and colors, edge labels,
  moving dashes (flows), a different look and label at each end of an edge,
  edges through waypoints or along GeoJSON lines, edges drawn along the trace
  of their carriers (follow), parallel edges and loops,
  bundling the edges of a dense graph, orthogonal routing around nodes, elbow
  lines for an indented tree, and bridges over crossings. Also for finding why
  edges stay straight, ignore bundling or routing, or lose their labels.
metadata:
  purpose: >
    Everything an edge mark can look like and how its geometry is computed: the
    channel and style options of edges(), per-end looks, waypoints, the
    automatic bend of parallel edges, and the bundling, routing and bridges of
    the definition, with their limits and the mistakes that leave edges
    straight or throw at definition time.
  type: sub-skill
  library: '@bruno00o/graph'
sources:
  - src/types.ts
  - src/marks.ts
  - src/core/width-scale.ts
  - src/waypoints.ts
  - src/host/follow.ts
  - src/bundling/index.ts
  - src/bundling/density.ts
  - src/routing/index.ts
  - src/routing/elbow.ts
  - docs/content/docs/(guide)/marks.mdx
  - docs/content/docs/(guide)/labels.mdx
  - docs/content/docs/(guide)/bundling.mdx
  - docs/content/docs/(guide)/routing.mdx
  - docs/content/docs/api/edges.mdx
  - docs/content/docs/api/bundling.mdx
  - docs/content/docs/api/routing.mdx
requires:
  - core
---

# Shape how edges are drawn

Load the core skill first (`intent load @bruno00o/graph#core`): keys, channels versus styles, marks and states work the same for edges. This skill covers what an `edges()` mark can do beyond `source`, `target` and a first `arrow`, and what the definition can apply to edges: bundling, routing and bridges.

## Setup

An edge mark takes channels (through a scale) and styles (final values):

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; label: string }
type Link = {
  id: string
  from: string
  to: string
  kind: string
  amount: number
  active: boolean
  name: string
}

const items: Item[] = []
const links: Link[] = []

const definition = defineGraph({
  marks: [
    edges(links, {
      source: 'from',
      target: 'to',
      color: 'kind',
      width: 'amount',
      arrow: 'target',
      dash: (link) => (link.active ? 'solid' : 'dashed'),
      opacity: 0.8,
      label: { text: 'name', size: 10, background: true },
    }),
    nodes(items, { label: 'label' }),
  ],
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Sample graph' })
```

- Channels: `color` (category or number), `width` (number, screen pixels, default range 1 to 6), `label`.
- Styles: `stroke` (a CSS color, wins over `color`), `dash` (`'solid'`, `'dashed'`, `'dotted'`), `arrow` (`'none'` default, `'source'`, `'target'`, `'both'`), `opacity`, `flow`, `minZoom`, `maxZoom`.
- A constant color goes in `stroke`, a constant width is a number literal (`width: 2`), and `raw()` makes a function skip the scale. Without options an edge is `--graph-edge` at 1.5 pixels.
- List edge marks before node marks: marks draw in order, so edges sit under the nodes.

Every option is in the [edges API](https://bruno00o.github.io/graph/docs/api/edges).

## Core Patterns

### Edge labels

`label` takes a field, a function, or `{ text, size, color, weight, font, maxWidth, background }`.

- The label sits halfway along the edge, turns with it and stays upright. Without `background` it sits just above the line; with one (a CSS color, or `true` for the theme plate) it is centered on the line.
- It shows only when it fits between the two nodes and is at least 8 pixels tall on screen.
- Node labels are placed first, then edge labels, widest edge first, at most 4,000 labels in all.

### Moving dashes

```ts
import { edges } from '@bruno00o/graph'

type Link = { id: string; from: string; to: string; rate: number }
const links: Link[] = []

edges(links, {
  source: 'from',
  target: 'to',
  flow: (link) => (link.rate > 0 ? link.rate : false),
})
```

- `true` is 40 screen pixels per second, a number is that speed, negative flows toward the source, and `false`, `0` and `null` stop it.
- A solid edge flows as dashes, a dashed edge moves its own pattern, and arrowheads stay still. `prefers-reduced-motion` freezes it.
- A state can start flows or change the pattern without touching data: `states: { path: { flow: true }, planned: { dash: 'dotted' } }`.
- An edge that flows keeps dashes even in a state with `dash: 'solid'`. Add `flow: false` to that state to draw a plain line.
- The graph draws frames only while a flowing edge is on screen.

### Widths that shrink when zooming out

An edge width is in screen pixels at every zoom, so far out, wide edges cover their nodes and each other. `widthScale: 'shrink'` multiplies the width by the zoom below 1 and stops at `minWidth` (0.75 pixels by default):

```ts
import { edges } from '@bruno00o/graph'

type Link = { id: string; from: string; to: string; weight: number }
const links: Link[] = []

edges(links, { source: 'from', target: 'to', width: 'weight', widthScale: 'shrink' })
edges(links, { source: 'from', target: 'to', width: 'weight', widthScale: 'shrink', minWidth: 0.5 })
```

Read [references/shrinking-widths.md](references/shrinking-widths.md) for the exact rule, its limits, and what follows the drawn width.

### Two looks for one edge: `ends`

`ends` splits an edge at `split` (a share of the visible length between the node borders, `0.5` by default, a constant or a function) into a source part and a target part, each with its own `color`, `stroke`, `width`, `dash` and `label`. An option an end leaves out keeps the edge's value.

```ts
import { edges } from '@bruno00o/graph'

type Exchange = { id: string; from: string; to: string; sent: number; received: number }
const exchanges: Exchange[] = []

edges(exchanges, {
  source: 'from',
  target: 'to',
  arrow: 'both',
  ends: {
    split: (exchange) => exchange.sent / (exchange.sent + exchange.received),
    source: { color: 'sent', width: 'sent', label: (exchange) => String(exchange.sent) },
    target: {
      color: 'received',
      width: 'received',
      label: { text: (exchange) => String(exchange.received), background: true },
    },
  },
})
```

- End `color` and `width` go through the scales of the mark, shared with the edge's own `color` and `width`: they widen the extent, take categories and appear in the legend. `stroke`, number literals and `raw()` skip the scale, as on the edge.
- Arrow heads take the color and width of their end; dash patterns and flows run on across the split.
- End labels sit near their node, past the arrow head, only when they fit. With a `background` they read as badges.
- States, selection and looks hold whole edges: a `stroke`, a width or a `dash` there applies to both ends. Read `target.end` (`'source'` or `'target'`) in a `pointerenter` handler to know which end is under the pointer.
- Every geometry splits the same way: curves, loops, bundled and routed paths, waypoints, great circles, and the exports.

### Waypoints

`waypoints` draws an edge through points of your own, in order from source to target. The ends stay on the nodes (they follow drags and layouts), only the points in between are fixed, and corners are sharp.

```ts
import { edges, lineWaypoints } from '@bruno00o/graph'
import type { LineGeometry } from '@bruno00o/graph'

type Road = { id: string; from: string; to: string; via: { x: number; y: number }[]; geometry: LineGeometry }
const roads: Road[] = []

const byHand = edges(roads, { source: 'from', target: 'to', waypoints: 'via' })
const byLine = edges(roads, {
  source: 'from',
  target: 'to',
  waypoints: (road) => lineWaypoints(road.geometry),
})
```

- A point is `{ x, y }` or `[x, y]` in world units (those of node positions), or `{ longitude, latitude }` in degrees, with or without a map.
- `lineWaypoints(geometry, { keepEnds })` reads a GeoJSON `LineString` or `MultiLineString`. It drops the first and last positions unless `keepEnds` is `true`, since they usually sit on the end nodes.
- `null`, `undefined` or an empty list draw a plain edge. Points that are not finite, or equal to the previous one, are skipped. Beyond 8,190 points an edge is thinned, with a warning in development.
- Style options, `ends`, labels, picking and exports follow the path.

### Follow other edges

`follow` draws an edge along the trace of the edges it runs over (its carriers): the channel gives their keys, in order from source to target. `followLane` spreads the lines that share a carrier into parallel lanes.

```ts
type Line = { id: string; from: string; to: string; over: string[] }
const lines: Line[] = []

const traced = edges(lines, { source: 'from', target: 'to', follow: 'over' })
```

Read [references/follow.md](references/follow.md) before using either: issues, lanes and ranks, tilted views, and when the trace is ready.

### Parallel edges and loops

- Nothing to configure: edges between the same two nodes, in either direction, bend apart in symmetric arcs, and an edge alone on its pair stays straight. A loop is drawn at the top right of its node, and several loops nest.
- Edges of different layers between two nodes form one band per layer (multilayer skill).
- To draw several parallel edges as one, or a two-way line as two halves, use `merge` (groups skill).

### Bundle a dense graph

`densityBundling` is its own entry point. Pass it as `bundling`.

```ts
import { defineGraph, edges, nodes } from '@bruno00o/graph'
import { densityBundling } from '@bruno00o/graph/bundling'
import { force } from '@bruno00o/graph/layouts/force'

type Item = { id: string; group: string }
type Link = { id: string; from: string; to: string; kind: string }

const items: Item[] = []
const links: Link[] = []

const definition = defineGraph({
  marks: [
    edges(links, {
      source: 'from',
      target: 'to',
      opacity: 0.5,
      bundle: (link) => link.kind !== 'direct',
    }),
    nodes(items, { color: 'group' }),
  ],
  layout: force(),
  bundling: densityBundling({ strength: 0.85, radius: 0.06, iterations: 12, maxEdges: 200_000 }),
})
```

| Option | Default | Effect |
| --- | --- | --- |
| `strength` | 0.85 | 1 follows the computed path, 0 is straight. A new value alone eases the edges without computing again |
| `radius` | 0.06 | Reach, as a share of the larger side of the graph. Larger merges edges from further into fewer, thicker bundles |
| `iterations` | 12, at most 64 | More passes, tighter bundles |
| `maxEdges` | 200,000 | Above it every edge stays straight and development builds warn; `Infinity` lifts it |

- In a dense view, a `strength` around 0.6 keeps edges apart enough near the nodes to read where each one goes; 1 suits an overview of the main routes. Bundles read best with thin, light edges.
- Edges are pulled less near their ends, short edges bend less, and an edge with no neighbor in reach stays near straight at any strength.
- `bundle: false` (a constant or a function) leaves an edge straight and pulling no other.
- Bundled edges keep their style and `ends`; they are picked along their path and labeled at its middle.
- Bundles are computed in a Web Worker once nodes stand still: after a layout run and its glide, after a drag, a `positions.set` or a change of edges. While nodes move, bundled edges follow their ends; new edges stay straight until the next computation.
- `await graph.bundling.run()` computes from the current positions and resolves `true` once drawn. Call it after `layoutend`, or nodes may still be moving. `graph.store.get().bundling.running` is `true` during a computation.

### Route edges around nodes

`orthogonalRouting` is its own entry point (`@bruno00o/graph/routing`). Each edge leaves its source through one side and enters its target through another, in horizontal and vertical segments that go around nodes and group containers.

```ts
import { defineGraph, edges, nodes } from '@bruno00o/graph'
import { layers } from '@bruno00o/graph/layouts'
import { orthogonalRouting } from '@bruno00o/graph/routing'

type Item = { id: string; label: string }
type Link = { id: string; from: string; to: string; kind: string }

const items: Item[] = []
const links: Link[] = []

const definition = defineGraph({
  marks: [
    edges(links, {
      source: 'from',
      target: 'to',
      arrow: 'target',
      route: (link) => link.kind !== 'direct',
    }),
    nodes(items, { shape: 'square', label: 'label' }),
  ],
  layout: layers({ direction: 'down' }),
  routing: orthogonalRouting({ axis: 'vertical', gap: 8, spacing: 6, radius: 6 }),
  bridges: { shape: 'gap', size: 10 },
})
```

- `axis` should match a layered layout: `'vertical'` (through top and bottom) for `'down'` and `'up'`, `'horizontal'` for `'left'` and `'right'`. `'auto'` (default) follows the larger distance of each edge.
- `gap` (8) is the room kept free around each node and container, `spacing` (6) the distance between routes sharing a channel, `radius` (6, `0` sharp) the corner rounding. Above `maxEdges` (50,000) edges stay straight with a development warning; at that size a routing takes about 3 seconds.
- `route: false` keeps an edge straight. An edge whose two nodes touch or overlap stays a straight center-to-center line. Parallel edges run side by side, and merged edges route once.
- Routes are computed in a Web Worker once nodes stand still, and again when nodes move, change size or shape, when elements are added, removed, shown or hidden, or when groups fold. A new color or label computes nothing. `await graph.routing.run()` computes at once; `graph.store.get().routing.running` is the status.

### Elbow lines for an indented tree

`elbowRouting()`, also in `@bruno00o/graph/routing`, draws the lines of the `indentedTree` layout (layouts skill): each edge goes down a trunk under its parent, shared by the siblings, then enters the child through its side.

- `trunk` names the end of the edges where the parent is: `'source'` (default) for edges from parent to child, `'target'` for edges from child to parent. Any other value throws a `TypeError`.
- `radius` (6, `0` sharp) rounds the corner, and `maxEdges` works as in `orthogonalRouting`.
- Elbows go straight to their node, across what stands in the way, and edges between the same two nodes share one line. For routes that go around nodes, use `orthogonalRouting`.
- Siblings overlap on the trunk, so give them an opaque color: translucent lines look darker there.

### Bridges over crossings

`bridges` (`true` or `{ shape, size, maxEdges }`) makes one edge jump over another where they cross:

- `shape` is `'arc'` (half circle, default) or `'gap'` (a break in the line), `size` the jump width in screen pixels (8). Above `maxEdges` (100,000) there are none.
- It works on straight edges and on routes, with or without `routing`. Parallel curves, loops, bundled and followed edges, great circles, waypoints and rounded corners cross plainly.
- On routes the horizontal segment jumps; otherwise the edge drawn later. `bridge: false` leaves an edge out.
- Jumps shrink when zoomed out below 1 and disappear once they are too small to read.

### What each geometry leaves out

| Edge | Bundled or routed | Bridged | Bent beside parallel edges |
| --- | --- | --- | --- |
| Waypoints or `follow` | no | no | no |
| Great circle (`geodesic`) | no | no | no |
| Loop | no | no | nests |
| On a map | no | no | yes |

Waypoints win over `geodesic`, a style that draws great circles between nodes placed by `longitude` and `latitude` (map skill). A graph that moves back from a map to its canvas bundles or routes again there.

## Common Mistakes

### HIGH Setting `bundling` and `routing` together

A definition takes one or the other. `defineGraph` throws `TypeError: use bundling or routing, not both` at run time; the compiler does not see it.

```ts
import { defineGraph, edges, nodes } from '@bruno00o/graph'
import { densityBundling } from '@bruno00o/graph/bundling'
import { orthogonalRouting } from '@bruno00o/graph/routing'

type Item = { id: string }
type Link = { id: string; from: string; to: string }
const items: Item[] = []
const links: Link[] = []

defineGraph({
  marks: [edges(links, { source: 'from', target: 'to' }), nodes(items)],
  bundling: densityBundling(),
  routing: orthogonalRouting(),
})
```

Pick one. `bridges` can go with either, but with `bundling` only the edges left straight jump.

### HIGH Importing bundling or routing from the main entry

`densityBundling` lives in `@bruno00o/graph/bundling`, `orthogonalRouting` and `elbowRouting` in `@bruno00o/graph/routing`, so graphs without them ship none of their code.

```ts expect-error=TS2305
import { densityBundling } from '@bruno00o/graph'

densityBundling()
```

### HIGH Expecting waypoints, geodesic edges or loops to bundle or route

They draw where their own geometry puts them, so a graph full of waypoint edges shows no bundling. See the table above.

### MEDIUM Expecting a state to style one end of an edge

An end has no key of its own, so a state with `stroke`, `strokeWidth` or `dash` restyles both ends. To highlight an end, read `target.end` from the `pointerenter` payload and style that end from your data. The exception is the two halves of a merged two-way line (`halves`, groups skill): each half takes the states of the edges of its direction.

### MEDIUM Routing with the wrong `axis`, or without the layout it expects

With a layered layout, `'auto'` mixes sides for each edge, which reads badly in a strict hierarchy: set `axis` to follow the direction. Routes also go around the nodes where they stand, so routing without a layout (nodes on a spiral) is rarely what you want.

### MEDIUM Drawing elbows from the wrong end

`elbowRouting()` takes the source of each edge as the parent. When the edges point from child to parent, every child then has a vertical line of its own instead of the trunk that siblings share: pass `trunk: 'target'`.

### MEDIUM Expecting bundles or routes immediately

They are computed after nodes stand still, in a worker. Until then, and for edges that arrive later, edges are straight. After changing data from code, `await graph.bundling.run()` or `await graph.routing.run()` forces the computation, except above `maxEdges`, where nothing is computed.

### MEDIUM Edge labels that never show

An edge label shows only when it fits in the visible length between its nodes and is at least 8 pixels tall on screen (its size times the smaller of the zoom and 1). Zoom in, shorten the text or lower `size`.

### MEDIUM Writing bridges for a map or for bundled paths

`bridges` apply to straight edges and routes only: on a map, on bundled or followed edges, on curves, waypoints and great circles they do nothing.

## Completion

The task is done when:

- edge options use channels for data fields and styles for constants, and `tsc` passes with no cast;
- the definition has `bundling` or `routing`, not both, and none of them for a graph that lives only on a map;
- a bundled or routed graph is checked in the browser after nodes settle: bundles or routes are drawn, not straight lines;
- axis and layout direction agree when routing a layered graph.

## References

Every page has a Markdown version: add `.md` to its URL. The site documents the latest release.

- Guides: [Marks and channels](https://bruno00o.github.io/graph/docs/marks), [Labels](https://bruno00o.github.io/graph/docs/labels#edge-labels), [Edge bundling](https://bruno00o.github.io/graph/docs/bundling), [Edge routing](https://bruno00o.github.io/graph/docs/routing)
- API: [edges](https://bruno00o.github.io/graph/docs/api/edges), [densityBundling](https://bruno00o.github.io/graph/docs/api/bundling), [orthogonalRouting, elbowRouting](https://bruno00o.github.io/graph/docs/api/routing)
- Examples: [arrows and dashes](https://bruno00o.github.io/graph/examples/arrows-and-dashes), [edge styles](https://bruno00o.github.io/graph/examples/edge-styles), [flow speed](https://bruno00o.github.io/graph/examples/flow-speed), [parallel edges](https://bruno00o.github.io/graph/examples/parallel-edges), [edge ends](https://bruno00o.github.io/graph/examples/edge-ends), [waypoints](https://bruno00o.github.io/graph/examples/waypoints), [edge bundling](https://bruno00o.github.io/graph/examples/edge-bundling), [bundling strength](https://bruno00o.github.io/graph/examples/bundling-strength), [edge routing](https://bruno00o.github.io/graph/examples/edge-routing), [indented tree](https://bruno00o.github.io/graph/examples/indented-tree), [bridges](https://bruno00o.github.io/graph/examples/bridges)
