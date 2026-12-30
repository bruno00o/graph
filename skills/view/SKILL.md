---
name: view
description: >
  Use when framing, zooming or moving the @bruno00o/graph view from code: fitting
  the view to chosen nodes, edges or shapes, to a selection or a path, animating zoom and
  pan, choosing what the graph frames on its own (first data, layouts or nothing),
  limiting the zoom and the area people can reach, keeping the view in application
  state, converting between screen pixels and world units to place overlays or
  drop nodes, showing nodes, edges and shapes only within a range of zoom (level of
  detail, clusters that give way to members, nodes grouped by screen distance
  with zoomClusters), and tilting the view into stacked layers with stackedLayers
  and the experimental yaw and pitch. Gesture options such as the wheel
  belong to the interaction skill; a graph on a MapLibre map does not use this
  skill's view limits, and the view of a graph that moves between its canvas and
  a map is covered by the map skill.
metadata:
  purpose: >
    The camera of a @bruno00o/graph graph: the view as a center and a zoom,
    fit and its options, the first view and automatic framing, view limits,
    the controlled view, screen and world coordinates, the minZoom and
    maxZoom ranges of nodes, edges and shapes, groups made by zoom level,
    and the tilted view of stackedLayers.
  type: sub-skill
  library: '@bruno00o/graph'
sources:
  - src/types.ts
  - src/define-graph.ts
  - src/host/graph-instance.ts
  - src/host/events.ts
  - src/host/view-control.ts
  - src/host/data-status.ts
  - src/core/zoom-range.ts
  - docs/content/docs/(guide)/view.mdx
  - docs/content/docs/(guide)/zoom.mdx
  - docs/content/docs/api/graph-instance.mdx
  - docs/content/docs/api/define-graph.mdx
  - src/clusters/index.ts
  - src/clusters/follow.ts
  - docs/content/docs/api/zoom-clusters.mdx
  - src/tilt/index.ts
  - src/tilt/options.ts
  - src/tilt/gesture.ts
  - src/core/tilt-engine.ts
  - docs/content/docs/api/tilt.mdx
requires:
  - core
---

# Frame and move the view

Load the core skill first (`intent load @bruno00o/graph#core`): this skill assumes a mounted graph. The view is a center in world units and a zoom, `{ x, y, zoom }`. Zoom is screen pixels per world unit: at zoom 1, one world unit is one CSS pixel. Read it in `graph.store.get().view` or `graph.view.get()`, and move it with `graph.view`.

## Core Patterns

### Fit the view to what matters

`view.fit(options)` frames the nodes, edges and shapes named in the options, or every node and shape when it names none.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; label: string }
type Link = { id: string; from: string; to: string }

const items: Item[] = []
const links: Link[] = []
const definition = defineGraph({
  marks: [edges(links, { source: 'from', target: 'to' }), nodes(items, { label: 'label' })],
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Sample graph' })

graph.view.fit()
graph.view.fit({ nodes: ['n1', 'n2'], padding: 64, maxZoom: 2, duration: 400 })
graph.view.fit({ padding: { right: 320 } })

const path = graph.paths.shortest('n1', 'n9')
if (path) graph.view.fit(path)
graph.view.fit({ ...graph.selection.get(), duration: 300 })
graph.on('doubleclick', ({ target }) => {
  if (target?.kind === 'node') graph.view.fit({ nodes: [target.key, ...graph.neighbors(target.key)] })
})
```

- An edge counts through its two drawn ends, a node hidden in a folded group frames that group, and a shape counts by the box of its geometry (where its node is drawn, for a pinned one). Unknown keys are ignored.
- A path, the selection and the result of `graph.paths.reach` pass as they are.
- `padding` is in screen pixels: a number for every side, or one margin per side to keep nodes clear of a panel over the graph. A side left out takes the `padding` of the definition's `view`, 32 by default.
- `labels: true` also keeps the labels of the framed nodes inside `padding`; by default a long label can run out of the view. `view: { fitLabels: true }` in the definition does it for every fit, the automatic ones included. An automatic fit is done again when a web font loads after it, unless the view has moved since; a fit you called is not, so load the font first.
- `maxZoom` caps one fit, so a single node does not fill the screen.
- `fit({ nodes: [] })` does nothing.
- A `fit` right after mount is fine: it waits for the element to have a size, and steers the framing that follows the first layout run. To frame the result of a later run, give `fit` to `graph.layout.run` or set `autoFit: 'layouts'`.

### Zoom and move from code

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
const items: Item[] = []
const graph = mountGraph(document.body, {
  definition: defineGraph({ marks: [nodes(items)] }),
  ariaLabel: 'Sample graph',
})

const view = graph.view.get()
graph.view.set({ x: 0, y: 0, zoom: 2 }, { duration: 300 })
graph.view.zoomBy(1.5, { duration: 200 })
graph.view.zoomBy(1 / 1.5)
graph.on('viewchange', ({ view: next, origin }) => console.log(next.zoom, origin, view.zoom))
```

- `duration` is in milliseconds, and zero with `prefers-reduced-motion`. Calls interrupt each other, and the glide of a wheel notch: the last one wins.
- `zoomBy` multiplies the zoom around the center of the view. Every move stays within the view limits.
- A value that is not finite, or a factor of 0 or less, throws a `RangeError` and changes nothing.
- `viewchange` carries `origin`: `'user'` for gestures, wheel, keyboard and edge scrolling, `'api'` for `graph.view`, `update({ view })` and automatic framing, `'agent'` for the agent bridge. Use it to ignore your own moves.

### Tilt into stacked layers (experimental)

`stackedLayers()` from `@bruno00o/graph/tilt` stacks the layers (multilayer skill) at heights, and the view takes `yaw` and `pitch` in radians beside `x`, `y` and `zoom`:

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'
import { stackedLayers } from '@bruno00o/graph/tilt'

type Item = { id: string; layer: string }
declare const items: Item[]

const definition = defineGraph({
  marks: [nodes(items, { layer: 'layer' })],
  tilt: stackedLayers({ heights: { routes: 240 }, planes: true }),
})
```

- People tilt with Shift and a drag from empty space, two fingers, or PageUp, PageDown and Home. At `yaw: 0` and `pitch: 0` the view draws exactly as flat.
- A lasso with its default `Shift` modifier conflicts: `defineGraph` throws unless it is off or has `modifier: null`.
- Groups, hulls, shapes and the grid hide while tilted, bundled and routed edges straighten, the lens and the editor stop, exports stay flat, and a map refuses the view. Read [references/tilt.md](references/tilt.md) before relying on any of these, and for the options of the engine.

### Choose what frames on its own

Without `initialView`, the graph fits every node and shape when its first data arrives, and keeps them framed while the first layout moves them. Any move of the view, by a person or by code, stops that framing. Later data never moves the view. `autoFit` in the `view` of the definition changes this:

- `'first'`, the default.
- `'layouts'`: also frames the end of every layout run, as long as the view has not moved since the last fit. The next `view.fit` starts it again.
- `'never'`: the view stays where it starts.

`initialView` at mount starts somewhere else, within the limits, and replaces the first fit. Nodes placed by `initialPositions` are fitted on the first frame.

While a live source that reports its loading has not loaded or failed, the automatic fit waits, up to `waitForData` (core skill, live data). A `view.fit()` you call never waits.

`fitOnResize: true` (default `false`) repeats the last fit each time the element changes size, with the same nodes, `padding` and `maxZoom`, as long as the view has not moved since. A graph mounted with `initialView` has no fit to repeat until one runs.

```ts
import { defineGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
declare const items: Item[]

const definition = defineGraph({ marks: [nodes(items)], view: { fitOnResize: true } })
```

### Limit the zoom and the area

```ts
import { defineGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
const items: Item[] = []

const margin = defineGraph({
  marks: [nodes(items)],
  view: { minZoom: 0.1, maxZoom: 8, bounds: { margin: 120 }, padding: { left: 280, top: 16 } },
})
const rectangle = defineGraph({
  marks: [nodes(items)],
  view: { bounds: { minX: -1000, minY: -600, maxX: 1000, maxY: 600 } },
})
```

- `minZoom` and `maxZoom` are 0.001 and 64 by default.
- `bounds` is a rectangle in world units, or `{ margin }`: the box of every node grown by `margin` screen pixels, so the graph cannot be pushed off screen. Where the area is narrower than the view, it floats inside it.
- Bounds apply when the view moves, when the element is resized and when the definition changes, not when data changes.

### Control the view from application state

Pass `view` at mount with `onViewChange`: the graph then draws only the view you give it. Gestures, keys, `view.set`, `fit`, `zoomBy` and every frame of their animations become requests, at most one per frame, that you apply, change or drop with `update({ view })`.

```ts
import { defineGraph, mountGraph, nodes, type View } from '@bruno00o/graph'

type Item = { id: string }
const items: Item[] = []
const definition = defineGraph({ marks: [nodes(items)] })

let view: View = { x: 0, y: 0, zoom: 1 }
const graph = mountGraph(document.body, {
  definition,
  ariaLabel: 'Sample graph',
  view,
  onViewChange: (event) => {
    view = { ...event.view, y: 0 }
    graph.update({ view })
  },
})
```

- A view applied inside `onViewChange` is drawn in the same frame, so the view follows the pointer without lag.
- Give back the object received, as is or spread (`{ ...event.view, y: 0 }`), never `{ x, y, zoom }` rebuilt from it: `View` has optional fields that a rebuilt view drops.
- Animations are requests too, frame by frame, wheel glides included: what the handler forces (here `y: 0`) is forced on every frame of a fit.
- The first automatic fit does not run: give `view` the starting view, and call `view.fit` for a first framing.
- The mode is fixed at mount. In React, pass `view` and `onViewChange` to `<Graph>` from the first render (react skill).

### Convert between screen and world

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
const items: Item[] = []
const graph = mountGraph(document.body, {
  definition: defineGraph({ marks: [nodes(items)] }),
  ariaLabel: 'Sample graph',
})
const tooltip = document.createElement('div')

const point = graph.positions.get('n1')
if (point) {
  const { x, y } = graph.view.toScreen(point)
  tooltip.style.transform = `translate(${x}px, ${y}px)`
}
graph.on('click', ({ point: screen, world }) => console.log(screen, world, graph.view.toWorld(screen)))
```

`toScreen` and `toWorld` are relative to the graph element, in CSS pixels. Pointer events already carry `point` (screen) and `world`. `positions.get` returns a position even for a hidden node. To keep an element on a node, use `graph.anchors.set` (or `<Anchor>` in React) instead of converting on each frame.

### Show elements only within a zoom range

`minZoom` and `maxZoom` on `nodes()`, `edges()` and `shapes()` are styles (a constant or a function of the item) in the unit of the view zoom. An element shows strictly between them; `null`, `0` or no option means no limit. It fades over a quarter of a zoom doubling inside its range, so a `minZoom` of 1.3 is fully drawn from about 1.55 (`1.3 * 2 ** 0.25`).

```ts
import { defineGraph, edges, nodes, raw } from '@bruno00o/graph'

type Item = { id: string; label: string; tier: 'root' | 'branch' | 'leaf'; diameter: number }
type Link = { id: string; from: string; to: string }
type Cluster = { id: string; diameter: number }

const items: Item[] = []
const links: Link[] = []
const overview: Link[] = []
const clusters: Cluster[] = []

const detail = defineGraph({
  marks: [
    edges(overview, { source: 'from', target: 'to', dash: 'dashed', maxZoom: 0.9 }),
    edges(links, { source: 'from', target: 'to' }),
    nodes(items, {
      size: 'diameter',
      label: 'label',
      minZoom: (item) => (item.tier === 'leaf' ? 1.3 : item.tier === 'branch' ? 0.55 : null),
    }),
  ],
})

const handover = 0.9
const fade = 2 ** 0.25
const swap = defineGraph({
  marks: [
    nodes(clusters, { size: raw((cluster) => cluster.diameter), maxZoom: handover * fade }),
    nodes(items, { size: 12, minZoom: handover / fade }),
  ],
})
```

- Out of its range an element is absent: not drawn, picked, lassoed, counted by the legend, drawn by the minimap, wrapped by a hull or exported at that zoom. An edge hides with either end, and a node hides its label, badges and anchors. The element loses the hover but keeps the keyboard focus, so that zooming back in does not lose the place; Enter and Space do nothing until it shows again.
- It stays in the data, the selection and the states. Layouts still place it and `view.fit` still frames it, so the graph does not jump when elements appear.
- To hand one mark over to another at zoom `t`, stop the outgoing mark at `t * 2 ** 0.25` and start the incoming one at `t / 2 ** 0.25`, as above.
- To show a node once it is at least 6 pixels wide, set `minZoom: (item) => 6 / item.diameter` with `size: raw((item) => item.diameter)`.
- A hidden container does not hide its children. A merged edge takes its range from `aggregate`, or else from its first merged edge.
- Groups do not fold on their own with the zoom. Fold them on `viewchange` with two thresholds, so a zoom near one does not flip back and forth:

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; parent?: string }
const items: Item[] = []
const graph = mountGraph(document.body, {
  definition: defineGraph({ marks: [nodes(items, { parent: 'parent' })] }),
  ariaLabel: 'Sample graph',
})

let folded = graph.groups.folded().length > 0
graph.on('viewchange', ({ view }) => {
  if (!folded && view.zoom < 0.4) graph.groups.fold()
  else if (folded && view.zoom > 0.6) graph.groups.unfold()
  else return
  folded = !folded
})
```

### Group nodes by zoom

```ts
import { zoomClusters } from '@bruno00o/graph/clusters'

type Place = { id: string; x: number; y: number }
declare const places: Place[]

const clusters = zoomClusters(places, { radius: 60 })
console.log(clusters.nodes.length, clusters.levels, clusters.minZoomOf('a'))
```

`zoomClusters` groups the nodes within `radius` screen pixels of each other, one level per zoom doubling, and merges the edges between groups. It returns plain data read once from the positions, to draw with two more marks. When a layout or drags move the nodes, `createZoomClusters` keeps the groups in step, and its `filtered: true` leaves out the nodes that a filter hides. For the marks to write, a click that frames a group, stacks, filters and maps, read [references/zoom-clusters.md](references/zoom-clusters.md).

## Common Mistakes

### HIGH Passing a list of keys to `view.fit`

```ts expect-error=TS2559
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
const items: Item[] = []
const graph = mountGraph(document.body, {
  definition: defineGraph({ marks: [nodes(items)] }),
  ariaLabel: 'Sample graph',
})

graph.view.fit(['n1', 'n2'])
```

`fit` takes options: write `graph.view.fit({ nodes: ['n1', 'n2'] })`. Untyped code throws a `TypeError`.

### HIGH Updating the view of a graph that is not controlled

`update({ view })` moves only a graph mounted with `view`. On any other graph it does nothing and raises no error. Move an uncontrolled graph with `graph.view.set`.

### HIGH Ignoring a request of a controlled view

A handler that only logs, or that sets state without reaching `update({ view })` (a React parent that does not render the new `view` prop), leaves the graph frozen: no pan, no zoom, no fit. To refuse a request, answer with the unchanged view.

### MEDIUM Answering the requests of a controlled view late

A handler that debounces or defers `update({ view })` turns a wheel glide or an animation into a stutter. Apply each request at once and debounce only what you do on the side, such as saving the view.

```ts
import { defineGraph, mountGraph, nodes, type View } from '@bruno00o/graph'

type Item = { id: string }
const items: Item[] = []

let saved: ReturnType<typeof setTimeout> | undefined
let view: View = { x: 0, y: 0, zoom: 1 }
const graph = mountGraph(document.body, {
  definition: defineGraph({ marks: [nodes(items)] }),
  ariaLabel: 'Sample graph',
  view,
  onViewChange: (event) => {
    view = event.view
    graph.update({ view })
    clearTimeout(saved)
    saved = setTimeout(() => localStorage.setItem('view', JSON.stringify(view)), 250)
  },
})
```

### MEDIUM Saving the view on every `'user'` change

A wheel notch glides over many frames, each a `viewchange`. Writing storage, the URL or a server on each one floods it: debounce, and skip the `'api'` moves with `origin`.

### MEDIUM Reading the zoom of a mark as the zoom limits of the view

`minZoom` and `maxZoom` of a mark decide when an element shows; those in the `view` of `defineGraph` limit where people can zoom. They share a unit, not a meaning.

### MEDIUM The same zoom on both sides of a handover

An outgoing mark with `maxZoom: t` and an incoming one with `minZoom: t` leave a gap: both are faded out at `t`. Offset the limits by `2 ** 0.25`.

### MEDIUM Fitting while a layout run is still moving nodes

A `view.fit()` called right after launching `graph.layout.run()` frames the positions of that moment, and the nodes end up elsewhere. Pass `fit: true` or fit options to `layout.run`, or set `autoFit: 'layouts'`.

### MEDIUM Expecting `fitOnResize` after the user moved the view

After a drag, a wheel notch, `view.set` or `view.zoomBy`, a resize keeps the center and the zoom until the next `view.fit`. Call `view.fit()` where you want to frame again, such as a "reset view" button.

### MEDIUM Setting `view` limits or `padding` on a map

While the graph is on a map, the map owns the camera: `minZoom`, `maxZoom`, `bounds`, `padding`, `fitLabels`, `autoFit` and `fitOnResize` change nothing, `update({ view })` moves nothing, and each `fit` takes its own `padding`. They apply again on the canvas (map skill).

### MEDIUM Giving the view of one surface to the other

A graph moved with `update({ surface })` keeps one view for each surface. A canvas view given as it is to a map shows another place, because the zoom of a map graph is `2 ** map.getZoom()` and its center is in a 512-unit world. Leave `view` out to keep the camera of the map, or convert it (map skill).

## Completion

The task is done when:

- every `fit` call passes an options object, never a list;
- limits, `padding`, `fitLabels`, `autoFit` and `fitOnResize` live in the `view` of `defineGraph`;
- a controlled view is mounted with both `view` and `onViewChange`, and the handler always calls `update({ view })`;
- marks that hand over by zoom are offset by `2 ** 0.25`;
- `tsc` accepts the code with no cast on `View`, targets or options.

## References

Every page has a Markdown version: add `.md` to its URL.

- [View and camera](https://bruno00o.github.io/graph/docs/view), [Zoom and level of detail](https://bruno00o.github.io/graph/docs/zoom), [GraphInstance](https://bruno00o.github.io/graph/docs/api/graph-instance), [defineGraph](https://bruno00o.github.io/graph/docs/api/define-graph), [tilt](https://bruno00o.github.io/graph/docs/api/tilt)
- Examples: [view controls](https://bruno00o.github.io/graph/examples/view-controls), [click to zoom](https://bruno00o.github.io/graph/examples/click-to-zoom), [controlled view](https://bruno00o.github.io/graph/examples/controlled-view), [edges by zoom](https://bruno00o.github.io/graph/examples/edges-by-zoom), [groups that open with the zoom](https://bruno00o.github.io/graph/examples/zoom-clusters), [places grouped by zoom on a map](https://bruno00o.github.io/graph/examples/map-clusters), [groups by zoom with forces](https://bruno00o.github.io/graph/examples/clusters-and-forces), [stacked layers](https://bruno00o.github.io/graph/examples/stacked-layers), [zoomClusters API](https://bruno00o.github.io/graph/docs/api/zoom-clusters)
- Wheel, pinch and keyboard zoom are options of the interaction skill.
