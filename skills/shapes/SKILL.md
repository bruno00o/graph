---
name: shapes
description: >
  Use when drawing areas and lines from your own geometry under a
  @bruno00o/graph graph: zones, parcels, rings, rectangles, circles and polygons
  with holes in world units, or GeoJSON in degrees; styling, selecting,
  labeling and pinning them to nodes; drawing them on a MapLibre map; filtering
  them by state, zoom, time or layer; framing, counting and exporting them; and
  finding unreadable geometry. Not for an outline that follows a set of nodes.
metadata:
  purpose: >
    The shapes() mark of @bruno00o/graph: geometry, style, picking, labels, pins,
    maps, states, zoom, time, layers, fit, count, issues, exports and mistakes.
  type: sub-skill
  library: '@bruno00o/graph'
sources:
  - src/shapes/index.ts
  - src/shapes/read.ts
  - src/shapes/pick.ts
  - src/shapes/anchor.ts
  - src/shapes/wrap.ts
  - src/shapes/subdivide.ts
  - src/core/width-scale.ts
  - src/core/shape-store.ts
  - src/core/shape-engine.ts
  - src/types.ts
  - src/host/events.ts
  - src/host/graph-instance.ts
  - docs/content/docs/(guide)/shapes.mdx
  - docs/content/docs/(guide)/map.mdx
  - docs/content/docs/api/shapes.mdx
requires:
  - core
---

# Draw shapes under a graph

Load the core skill first (`intent load @bruno00o/graph#core`). A shape mark draws free areas and lines from your data, under the nodes and the edges. It is a third kind of mark beside `nodes()` and `edges()`, with its own entry point, `@bruno00o/graph/shapes`: its items have keys, come from arrays or live sources, and can be clicked, selected, labeled, pinned to a node, styled by states, filtered by zoom, time and layer, and exported.

## When to use shapes

| You need | Use |
| --- | --- |
| An area or a line that exists in your data with its own coordinates: a zone, a parcel, a region, a corridor | `shapes()` |
| An outline that follows a set of nodes and moves with them | a hull (`hull()`, tools skill) |
| A ring, a halo or a zone around one node that moves with it | `shapes({ node })` |
| Nodes inside a node that people fold and unfold | group containers (groups skill) |
| HTML or text pinned to a node, an edge or a point | anchors (tools skill) |
| People who draw, move, reshape or type into shapes | a shape editor (editor skill) |
| An edge that bends through points or along a GeoJSON line | `waypoints` (edges skill) |
| Areas on a MapLibre map | `shapes()` with geometry in degrees, mounted by `mountMapGraph` |

## Core Patterns

### Draw zones under the graph

```ts
import { defineGraph, edges, mountGraph, nodes, type ShapeGeometry } from '@bruno00o/graph'
import { shapes } from '@bruno00o/graph/shapes'

type Place = { id: string; x: number; y: number }
type Link = { id: string; from: string; to: string }
type Zone = { id: string; title: string; geometry: ShapeGeometry }

const places: Place[] = [{ id: 'a', x: 80, y: 60 }, { id: 'b', x: 520, y: 150 }]
const links: Link[] = [{ id: 'ab', from: 'a', to: 'b' }]
const outline: [number, number][] = [[0, 0], [400, 0], [400, 300], [0, 300]]
const hole: [number, number][] = [[120, 100], [280, 100], [280, 200], [120, 200]]
const zones: Zone[] = [
  { id: 'north', title: 'North', geometry: { rings: [outline, hole] } },
  { id: 'pond', title: 'Pond', geometry: { center: { x: 520, y: 150 }, radius: 100, inner: 50 } },
]

const definition = defineGraph({
  marks: [
    shapes(zones, { name: 'zone' }),
    edges(links, { source: 'from', target: 'to' }),
    nodes(places, { x: 'x', y: 'y', label: 'id' }),
  ],
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Zones and places' })
```

Result: two zones with the theme fill and outline, under the edge and the nodes.

- Shapes always draw right after the background grid, before containers, hulls, edges and nodes, wherever the mark sits in `marks`.
- Keys work as for nodes: the `id` field or the `key` option, unique across shape marks. Node and edge keys are separate. A live source takes no `key` option.

### Pick the geometry form

`geometry` (the `geometry` field by default) is a field name or a function. Points are `{ x, y }` or `[x, y]` in world units, the units of the `x` and `y` of nodes, or `{ longitude, latitude }` in degrees.

| Form | Draws |
| --- | --- |
| `{ rings }` | A polygon: the first ring is the outline, the others are holes. A ring closes on its own, in either direction |
| `{ points, closed }` | A line through the points, open unless `closed`, never filled |
| `{ center, radius, inner }` | A disc, or a ring with `inner`. With a center in degrees, the radii are in meters |
| `{ x, y, width, height, cornerRadius }` | A rectangle, `x` and `y` being its left and top sides |
| GeoJSON `Polygon`, `MultiPolygon` | Polygons from `[longitude, latitude]` positions |
| GeoJSON `LineString`, `MultiLineString` | Lines from `[longitude, latitude]` positions |

- `null` draws nothing and is no problem. A ring needs three points and a line two, or the shape is reported as `'empty'`.
- Type the data as `ShapeGeometry`, exported by the main entry, or with `[number, number]` tuples.

### Style and order

`fill`, `stroke`, `strokeWidth`, `dash` and `opacity` are styles: a constant or a function of the item, never a field name. `null` draws no fill or no stroke.

```ts
import { defineGraph, mountGraph, type ShapeGeometry } from '@bruno00o/graph'
import { shapes } from '@bruno00o/graph/shapes'

type Zone = { id: string; kind: 'park' | 'road'; rank: number; geometry: ShapeGeometry }
const zones: Zone[] = []

const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [
      shapes(zones, {
        fill: (zone) => (zone.kind === 'park' ? 'color-mix(in srgb, var(--graph-cat-3) 25%, transparent)' : null),
        stroke: 'var(--graph-ink-muted)',
        strokeWidth: (zone) => (zone.kind === 'road' ? 3 : 1),
        dash: (zone) => (zone.kind === 'road' ? 'dashed' : 'solid'),
        opacity: 0.8,
        order: 'rank',
      }),
    ],
  }),
  ariaLabel: 'Parks and roads',
})
```

- `strokeWidth` is in screen pixels, 1 by default, at every zoom. `widthScale: 'shrink'` narrows it below zoom 1, as for edges (edges skill).
- Marks draw in the order of `marks`, and inside a mark `order` (a field or a function) sorts the shapes, lower values under the others.
- `color`, unlike `fill`, is a channel through the `color` scale shared with nodes and edges: `shapes(zones, { color: 'region' })` gives one value one color on all three. An area takes the color as its outline and mixed to 20 % as its fill, a line as its stroke. An explicit `fill` or `stroke` wins. `raw()` and `scales: { color }` on the mark work as for nodes (styling skill).

### Hover, click and select

Pointer events carry a target with `kind: 'shape'`, its `key`, its `datum` and the `name` of its mark.

```ts
import { defineGraph, mountGraph, nodes, type ShapeGeometry } from '@bruno00o/graph'
import { shapes } from '@bruno00o/graph/shapes'

type Place = { id: string; x: number; y: number }
type Zone = { id: string; title: string; geometry: ShapeGeometry }
const places: Place[] = []
const zones: Zone[] = []

const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [shapes(zones, { name: 'zone' }), nodes(places, { x: 'x', y: 'y' })],
  }),
  ariaLabel: 'Zones and places',
})

graph.on('click', ({ target }) => {
  if (target?.kind === 'shape') console.log(target.key, target.datum.title, target.mark)
})
graph.on('selectionchange', ({ selection }) => console.log(selection.shapes))

graph.selection.set({ shapes: ['north'] })
const picked = graph.selection.get().shapes
const zone = graph.datumOf({ kind: 'shape', key: 'north' })
console.log(picked, zone?.title)
```

- A click selects a shape as it does a node (interaction skill). `selection`, `selectionchange` and the members of a state have a `shapes` list when the definition has a shape mark.
- Nodes, edges and containers drawn over a shape take the pointer first. Between shapes the one drawn last wins. A pointer in a hole goes through.
- Dragging a shape moves the view, and a double-click on it does nothing, unless a shape editor edits it (editor skill). Keyboard focus stays on nodes.
- The lasso takes the shapes whose every point is inside it, and may start on a shape.

`pick`, an option of the mark, chooses what takes the pointer:

| `pick` | Takes the pointer |
| --- | --- |
| `'painted'` (default) | The inside of a filled shape and the outline of a stroked one |
| `'stroke'` | The outline only, filled or not |
| `false` | Nothing: hover, clicks and the lasso go through |

An outline takes the pointer within half its drawn width plus 4 pixels. To mix choices in one graph, use two marks, the decorative one first so it draws under, with keys apart:

```ts
import { defineGraph, mountGraph, type ShapeGeometry } from '@bruno00o/graph'
import { shapes } from '@bruno00o/graph/shapes'

type Zone = { id: string; geometry: ShapeGeometry }
const backdrop: Zone[] = [{ id: 'sea', geometry: { x: -800, y: -600, width: 1600, height: 1200 } }]
const zones: Zone[] = []

const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [
      shapes(backdrop, { pick: false, stroke: null }),
      shapes(zones, { name: 'zone' }),
    ],
  }),
  ariaLabel: 'Zones on a backdrop',
})
console.log(graph.count().shapes)
```

### Label shapes

`label` is a text channel (a field or a function), or an object with the text options of node labels, `text` being required. Each shape has one horizontal label, inside a polygon where there is most room. It gives way to node and edge labels, and hides under 8 pixels on screen. `wrap`, `scale: 'world'` and `place: 'always'` make it the text of a box. Read [references/labels-and-pins.md](references/labels-and-pins.md) for these options and where each form puts its label.

### Pin shapes to a node

`node` returns the key of a node. The geometry is then in world units from where the node is drawn: `{ center: { x: 0, y: 0 }, radius: 80 }` is a disc around it.

```ts
import { type ShapeGeometry } from '@bruno00o/graph'
import { shapes } from '@bruno00o/graph/shapes'

type Halo = { id: string; root: string; geometry: ShapeGeometry }
const halos: Halo[] = [
  { id: 'near', root: 'a', geometry: { center: { x: 0, y: 0 }, radius: 120, inner: 60 } },
]

shapes(halos, { node: 'root', pick: false })
```

- The shape follows its node through layouts, drags and glides, and hides with it. It does not turn or grow with the node, and layouts give it no room.
- While no node has the key it waits: not drawn, not in `count().shapes`, held by `count().pendingShapes`, and not an issue.

### Style shapes with states

Free states take a `shapes` list, and a style by kind takes `shapes` beside `nodes` and `edges`:

```ts
import { defineGraph, mountGraph, nodes, type ShapeGeometry } from '@bruno00o/graph'
import { shapes } from '@bruno00o/graph/shapes'

type Place = { id: string; x: number; y: number }
type Zone = { id: string; geometry: ShapeGeometry }
const places: Place[] = []
const zones: Zone[] = []

const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [shapes(zones), nodes(places, { x: 'x', y: 'y' })],
    states: {
      selected: { others: { opacity: 0.2 } },
      flagged: {
        nodes: { stroke: 'var(--graph-cat-4)' },
        shapes: { fill: 'color-mix(in srgb, var(--graph-cat-4) 40%, transparent)', strokeWidth: 3 },
      },
      muted: { shapes: { others: { opacity: 0.3 } } },
      gone: { hide: true },
    },
  }),
  ariaLabel: 'Zones and places',
})

graph.states.set('flagged', { nodes: ['a'], shapes: ['north'] })
graph.states.add('gone', { shapes: ['pond'] })
console.log(graph.states.has('flagged', { kind: 'shape', key: 'north' }))
```

- A shape state restyles `fill`, `stroke`, `strokeWidth`, `dash`, `opacity`, `label` and `labelColor`, and takes `raise`, `hide` and `others`. A raised shape draws above the other shapes, still under containers, hulls, edges and nodes.
- `others` crosses kinds in both directions: `selected: { others: { opacity: 0.2 } }` dims everything outside the selected zone, and dims the zones when a node is selected.
- To dim everything only while a zone is selected, declare a free state with `others` and fill it from `selectionchange` with `{ shapes: selection.shapes }`, clearing it when the list is empty.
- To dim some kinds only, give `others` by kind: `{ nodes: { others: { opacity: 0.2 } } }` leaves every zone as it is.

The rest about states (priority, `others`, `raise`, `hide`) is in the interaction skill.

### Show shapes by zoom, time and layer

```ts
import { defineGraph, mountGraph, type ShapeGeometry } from '@bruno00o/graph'
import { shapes } from '@bruno00o/graph/shapes'

type Zone = { id: string; detail: boolean; from: number; until: number; geometry: ShapeGeometry }
const zones: Zone[] = []

const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [
      shapes(zones, {
        minZoom: (zone) => (zone.detail ? 1.5 : null),
        time: (zone) => ({ start: zone.from, end: zone.until }),
        layer: 'zones',
      }),
    ],
  }),
  ariaLabel: 'Zones',
})

graph.layers.hide(['zones'])
graph.time.set({ start: 0, end: 1000 })
```

A shape out of its zoom range, out of the time window or in a hidden layer is not drawn, picked, counted in `count().shown` or exported. It stays in the data, the selection, the states and `view.fit`. The view, time and multilayer skills describe the options.

### Frame, count and check

- `graph.view.fit()` frames every node and every shape, and `fit({ shapes: ['north'] })` the named ones.
- With a shape mark, `graph.count()` has `shapes`, `pendingShapes` (pinned shapes that wait for their node) and `shown.shapes`; `graph.shown().shapes` lists the keys drawn.
- Geometry that cannot be drawn is listed by `graph.issues()`, never thrown: `{ type: 'invalid-shape', kind: 'shapes', key, reason }`, `reason` being `'empty'` (unreadable, or no area nor length) or `'self-intersecting'` (rings that cross, drawn as well as it can). In very large batches the second one is reported a little later.

```ts
import { defineGraph, mountGraph, type ShapeGeometry } from '@bruno00o/graph'
import { shapes } from '@bruno00o/graph/shapes'

type Zone = { id: string; geometry: ShapeGeometry }
const zones: Zone[] = [{ id: 'flat', geometry: { rings: [[[0, 0], [10, 10]]] } }]

const graph = mountGraph(document.body, {
  definition: defineGraph({ marks: [shapes(zones)] }),
  ariaLabel: 'Zones',
})

const broken = graph.issues().flatMap((issue) => (issue.type === 'invalid-shape' ? [issue.key] : []))
console.log(broken, graph.count().shapes, graph.count().shown.shapes)
graph.view.fit({ shapes: ['flat'], duration: 300 })
```

Here `broken` is `['flat']`: a ring of two points is `'empty'`, `count().shapes` is 1 and `shown.shapes` is 0.

### Draw shapes on a map

`mountMapGraph` and `<MapGraph>` draw shapes above the basemap, flat or globe. Give the geometry in degrees so it lines up with the basemap and with nodes placed by `longitude` and `latitude`. Read [references/maps.md](references/maps.md) for an example, circles in meters and the antimeridian.

### Update and export

- Update shapes as any data (core skill). A geometry is read again when the item and the geometry it returns are new objects. A `geometry` function that builds a new object on every call re-reads every shape of its mark on every update: return the stored object.
- `exportPng` and `exportSvg` draw shapes as on screen, and `region: 'graph'` frames them too (export skill).

## Common Mistakes

### HIGH Importing `shapes` from the main entry

`shapes` lives in `@bruno00o/graph/shapes`. The main entry exports its types only.

```ts expect-error=TS2305
import { shapes } from '@bruno00o/graph'

shapes([], {})
```

### HIGH A decorative zone that swallows the pointer

By default every filled or stroked shape takes the pointer. A large backdrop then takes the clicks meant for the background: a click selects it instead of clearing the selection. Give a mark that only decorates `pick: false`, and a large selectable zone `pick: 'stroke'`:

```ts no-check
shapes([{ id: 'sea', geometry: { x: -800, y: -600, width: 1600, height: 1200 } }], { pick: false })
```

### HIGH Mixing degrees and world units

GeoJSON and `{ longitude, latitude }` points are projected to a world 512 units wide, like the `longitude` and `latitude` channels of nodes. Among nodes placed with `x` and `y`, a GeoJSON zone sits in a 512-unit box near the origin. Place nodes with `longitude` and `latitude` too, or give the zones points in world units. A pinned shape in degrees has the same problem: it draws at its own place, far from its node.

### HIGH A pin that pins nothing

When the `node` channel returns `null`, `undefined` or anything but a string or a finite number, the shape is an ordinary one at the coordinates of its geometry, near the origin, and nothing warns. Return a key for every item, or filter out the items that have no node.

### HIGH Label options without a text

```ts expect-error=TS2769
import { type ShapeGeometry } from '@bruno00o/graph'
import { shapes } from '@bruno00o/graph/shapes'

type Zone = { id: string; title: string; geometry: ShapeGeometry }
const zones: Zone[] = []

shapes(zones, { label: { size: 14 } })
```

The text comes from a field or a function: a literal string is read as a field name. When a label does not show, zoom in before looking for a bug (it hides under 8 pixels, or where it would cover a node or edge label), or give a state `label: 'always'`.

### MEDIUM Reading shape counts or keys on a graph without a shape mark

`count().shapes`, `count().shown.shapes`, `shown().shapes` and `selection.get().shapes` exist only when the definition includes a shape mark. Without one, the shape keys you pass are ignored.

```ts expect-error=TS2339
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'

type Place = { id: string }
const places: Place[] = []
const graph = mountGraph(document.body, {
  definition: defineGraph({ marks: [nodes(places)] }),
  ariaLabel: 'Places',
})

console.log(graph.count().shapes)
```

### MEDIUM Treating every target that is not a node as an edge

With a shape mark, or on an untyped `GraphInstance`, an `else` after the node case holds shapes too:

```ts expect-error=TS2339
import type { GraphInstance } from '@bruno00o/graph'

export function watch(graph: GraphInstance) {
  graph.on('click', ({ target }) => {
    if (target === null || target.kind === 'node') return
    console.log(target.endpoints)
  })
}
```

Narrow on `kind`, and give a `switch` a `case 'shape'`. An exhaustive `switch (issue.type)` needs `'invalid-shape'` in the same way.

### MEDIUM Coordinates typed as `number[][]`

A point is an object or an `[x, y]` tuple. Data typed `number[][][]`, typical of parsed JSON or of an untyped `const`, does not compile:

```ts expect-error=TS2769
import { shapes } from '@bruno00o/graph/shapes'

type Zone = { id: string; outline: { rings: number[][][] } }
const zones: Zone[] = []

shapes(zones, { geometry: 'outline' })
```

Type the items, the rings with tuples, or the field with `ShapeGeometry`. A GeoJSON `Polygon` typed with `coordinates: number[][][]` is accepted as it is.

### MEDIUM A state for nodes that also dims the zones

`focus: { others: { opacity: 0.2 } }` filled with a node also dims every zone. When the zones must stay as they are, give `others` to the kinds that should fade: `{ nodes: { others: { opacity: 0.2 } }, edges: { others: { opacity: 0.2 } } }`.

### MEDIUM Changing a shape in place

Pushing a point into a ring, or assigning `zone.geometry`, changes nothing on screen: the graph reads an item that is the same object as unchanged. Build a new item with a new geometry:

```ts no-check
zones = [{ ...zones[0], geometry: { rings: [[...ring, [450, 0]]] } }, ...zones.slice(1)]
graph.update({ definition: defineGraph({ marks: [shapes(zones)] }) })
```

### MEDIUM Using a field name as a color

A string for `fill` or `stroke` is the CSS color itself, never a field of the item. Use a function, `fill: (zone) => zone.tone`, or the channel `color: 'tone'` to color by category.

### MEDIUM Looking for a waiting shape in `count().shapes` or `issues()`

A typo in a `node` key shows as a pending shape that never appears, and is not an issue: check that `count().pendingShapes` is 0.

### MEDIUM World-unit shapes on a map

On a map the world is 512 units wide: a rectangle 100 units wide covers a fifth of the Earth, and a pinned ring of radius 2 spans about 1.4 degrees of longitude. Give map geometry in degrees, and a round area as `{ center: { longitude, latitude }, radius }` with the radius in meters.

## Completion

The task is done when:

- `shapes` is imported from `@bruno00o/graph/shapes`, and keys are unique across shape marks;
- geometry is in world units, or in degrees with nodes placed by `longitude` and `latitude`, and is typed as `ShapeGeometry` or with tuples;
- a decorative mark has `pick: false`;
- handlers narrow `target.kind` to `'shape'` before reading `datum`;
- `graph.issues()` has no `invalid-shape` you did not expect, and `graph.count().pendingShapes` is 0;
- `tsc` accepts the code with no cast on targets, keys or geometry.

## References

Every page has a Markdown version: add `.md` to its URL.

- [Shapes](https://bruno00o.github.io/graph/docs/shapes), [shapes API](https://bruno00o.github.io/graph/docs/api/shapes), [Interaction](https://bruno00o.github.io/graph/docs/interaction), [States](https://bruno00o.github.io/graph/docs/states), [Zoom ranges](https://bruno00o.github.io/graph/docs/zoom), [Time](https://bruno00o.github.io/graph/docs/time), [Multilayer](https://bruno00o.github.io/graph/docs/multilayer), [TypeScript](https://bruno00o.github.io/graph/docs/typescript#shapes-in-targets-and-keys), [Upgrading](https://bruno00o.github.io/graph/docs/upgrading)
- Example: [shape zones](https://bruno00o.github.io/graph/examples/shape-zones)
- Related skills: editor (drawing and editing), tools (hulls, anchors, legend, minimap), groups (containers), edges (waypoints), styling (scales), view, interaction, time, multilayer, export, map.
