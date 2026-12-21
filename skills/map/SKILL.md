---
name: map
description: >
  Use when drawing a @bruno00o/graph graph inside a MapLibre map: placing nodes by
  longitude and latitude, mounting the graph on a map with mountMapGraph or
  MapGraph in React, moving one graph between its own canvas and a map with a
  surface, drawing great circles and routes that follow roads or other lines,
  switching basemaps or the globe projection, putting a timeline on a map graph,
  drawing areas and zones on the map, spreading nodes that share a place,
  exporting the map and the graph as one PNG, and finding why a layout,
  minimap, lens, rotation or view option does nothing on a map. Not for a plain graph that only uses coordinates without a map.
metadata:
  purpose: >
    The MapLibre adapter of @bruno00o/graph: mountMapGraph and MapGraph, map
    surfaces that move a graph onto a map and back, the longitude and latitude
    channels, who owns the camera, projections, geodesic edges and waypoints,
    what a map graph leaves out, exportMapPng, and the mistakes that hide the
    graph or leak the map.
  type: composition
  library: '@bruno00o/graph'
sources:
  - src/map/index.ts
  - src/map/react.tsx
  - src/host/canvas-surface.ts
  - src/map/export.ts
  - src/core/geo.ts
  - src/host/position-event.ts
  - src/host/spread.ts
  - src/host/placement.ts
  - src/shapes/wrap.ts
  - src/shapes/subdivide.ts
  - src/waypoints.ts
  - src/types.ts
  - docs/content/docs/(guide)/map.mdx
  - docs/content/docs/api/map.mdx
  - docs/content/docs/api/map-graph.mdx
  - docs/content/docs/api/graph-component.mdx
  - docs/content/docs/(guide)/positions.mdx
requires:
  - core
---

# Draw a graph on a MapLibre map

`@bruno00o/graph/map` draws the graph as a custom layer of a MapLibre GL JS map (version 6 or later), in the map's own WebGL context. Load the core skill first (`intent load @bruno00o/graph#core`): `mountMapGraph` returns the same `GraphInstance` as `mountGraph`, so data updates, states, selection, events, anchors and the store work the same way.

Choose how to mount:

| The graph | Without React | In React |
| --- | --- | --- |
| Lives on a map only | `mountMapGraph(map, options)` | `<MapGraph map={map}>` |
| Moves between its own canvas and a map | `mountGraph`, then `update({ surface, definition })` | `<Graph surface>` with `useMapSurface` |

For the second row, read [references/surfaces.md](references/surfaces.md).

## Setup

1. Install MapLibre next to the library. It is an optional peer dependency.

   ```sh
   npm install @bruno00o/graph maplibre-gl
   ```

2. Import the MapLibre stylesheet once.

   ```ts no-check
   import 'maplibre-gl/dist/maplibre-gl.css'
   ```

3. Give the map container a height, create the map, place the nodes with `longitude` and `latitude`, and mount.

   ```ts
   import { defineGraph, edges, nodes } from '@bruno00o/graph'
   import { mountMapGraph } from '@bruno00o/graph/map'
   import { Map as MapLibreMap } from 'maplibre-gl'

   type Place = { id: string; name: string; lng: number; lat: number; group: string }
   type Route = { id: string; from: string; to: string }

   const places: Place[] = [
     { id: 'a', name: 'Alpha', lng: 2.35, lat: 48.85, group: 'north' },
     { id: 'b', name: 'Beta', lng: 13.4, lat: 52.52, group: 'north' },
     { id: 'c', name: 'Gamma', lng: 12.5, lat: 41.9, group: 'south' },
   ]
   const routes: Route[] = [
     { id: 'r1', from: 'a', to: 'b' },
     { id: 'r2', from: 'a', to: 'c' },
   ]

   const definition = defineGraph({
     marks: [
       edges(routes, { source: 'from', target: 'to' }),
       nodes(places, { longitude: 'lng', latitude: 'lat', label: 'name', color: 'group' }),
     ],
   })

   const container = document.querySelector<HTMLElement>('#map')
   if (!container) throw new Error('No #map element')
   const map = new MapLibreMap({
     container,
     style: 'https://tiles.openfreemap.org/styles/positron',
     center: [10, 48],
     zoom: 3,
   })
   const graph = mountMapGraph(map, { definition, ariaLabel: 'Places and routes' })
   graph.view.fit({ padding: 40 })

   graph.destroy()
   map.remove()
   ```

   Result: nodes sit on their places and follow the map. The map may have any style, loaded or not. The last two lines show the order of teardown: the graph first, then `map.remove()`. A `signal` given to `mountMapGraph` and aborted before removing the map does the same.

4. With a bundler, give MapLibre the URL of its worker before creating the map: it looks for it next to its own module, which the bundler has moved. With Vite:

   ```ts no-check
   import { setWorkerUrl } from 'maplibre-gl'
   import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'

   setWorkerUrl(workerUrl)
   ```

   The `?worker&url` import has no types outside Vite: add `vite/client` to `types`, or declare the module.

## Core Patterns

### Place nodes and frame them

- `longitude` and `latitude` are channels in degrees, latitude from -85.05 to 85.05. MapLibre writes centers as `[longitude, latitude]`.
- The map keeps its own camera at mount: the graph does not frame its nodes by itself. Call `graph.view.fit({ padding: 40 })` right after mounting; it waits until the map is measured. Each `fit` takes its own `padding`, 32 pixels by default.
- `x` and `y` in world units work too: the world is 512 units wide, longitude -180 at x 0. `geoToWorld({ longitude, latitude })` and `worldToGeo({ x, y })` convert.
- A node with coordinates is sized in screen pixels. One placed by `x` and `y`, or by nothing, defaults to world units and is huge at map zooms: give it `units: 'screen'`. A `groups()` mark takes the units of its first member.
- `sizeScale` lets nodes in screen units grow a little as the map zooms in (styling skill). Its `zoom` is a graph zoom, so map zoom 10 is `2 ** 10`:

```ts
import { nodes } from '@bruno00o/graph'

type Place = { id: string; lng: number; lat: number }
declare const places: Place[]

const markers = nodes(places, {
  longitude: 'lng',
  latitude: 'lat',
  size: 12,
  sizeScale: { zoom: 2 ** 10, growth: 1.2, min: 0.5, max: 2 },
})
```

- Nodes that overlap draw in the order they arrived. `order` on `nodes()` (styling skill) stacks large nodes under small ones, and the node on top is the one a click picks.

### Know who moves what

The map owns the camera, its limits and its gestures; the graph owns its elements: hover, clicks, selection, lasso, node drag, focus and keyboard.

- `graph.view.set`, `fit` and `zoomBy` move the map, animations included. `graph.view.get()` and `viewchange` report the map's camera, whose graph zoom is `2 ** map.getZoom()`.
- While a node is dragged or a lasso drawn, the map does not pan, and a double-click on a node does not zoom it.
- The map stays north up and without pitch while a graph is on it, and gets both back when the last graph leaves.
- On a flat map the graph is drawn once, between longitudes -180 and 180: across the antimeridian a node shows on one side only.
- A dragged node stays where it was dropped until its own coordinates change. `graph.positions.reset(keys?)` puts nodes back on their coordinates. `positionchange` carries `geo`, the moved nodes in degrees, and `persistPositions({ collection, longitude: 'lng', latitude: 'lat' })` writes them back (tanstack-db skill).
- `graph.drawsOnMap` is `true` while the graph draws on a map: code shared with a plain graph reads it to leave out a layout or the minimap.

What does nothing on a map: `layout`, `background`, `bundling`, `routing`, `bridges`, `groupRoom`, `container.layout`, the `view` limits and `padding`, `pixelRatio` (the map sets it), the lens and the minimap. `widthScale: 'shrink'` (edges skill) shrinks nothing from map zoom 0 up.

### Spread nodes at one place

Nodes at the very same coordinates draw on top of each other. `spread` in the definition moves them apart around their place, on screen only:

```ts
import { defineGraph, nodes } from '@bruno00o/graph'

type Place = { id: string; name: string; lng: number; lat: number }
declare const places: Place[]

const definition = defineGraph({
  marks: [nodes(places, { longitude: 'lng', latitude: 'lat', label: 'name' })],
  spread: { gap: 4 },
})
```

- Off by default; `true` takes a `gap` of 4. The gaps stay in pixels as the map zooms.
- Only the drawn position moves: `graph.positions.get` gives the drawn place, no `positionchange` is emitted, and `persistPositions` never writes it. A node dragged or placed with `positions.set` leaves the others, and joins them again when its data moves or with `graph.positions.reset`.
- `spread: false` on a mark, or a function of the item that returns `false`, keeps its nodes at their point.
- It applies to nodes outside groups. The children of an unfolded group follow `container.spread` (groups skill). To gather the nodes of a place under one node the reader opens, use `groups()` by place; to group what is close on screen, `zoomClusters` (view skill).

### Draw great circles and routes

`geodesic` on an edge mark, a constant or a function of the item, makes edges follow the shortest path over the Earth between nodes placed by coordinates.

```ts
import { edges } from '@bruno00o/graph'

type Route = { id: string; from: string; to: string; long: boolean }
const routes: Route[] = []

const arcs = edges(routes, { source: 'from', target: 'to', geodesic: (route) => route.long })
```

On the globe such an edge is an arc of the sphere. On a flat map it bends toward the poles, and one that crosses the antimeridian is cut in two. The option works without a map as well.

`waypoints` draws an edge along a road, a river or any line, and `lineWaypoints` reads the points from GeoJSON:

```ts
import { edges, lineWaypoints, type LineStringGeometry } from '@bruno00o/graph'

type Road = { id: string; from: string; to: string; geometry: LineStringGeometry }
const roads: Road[] = []

const network = edges(roads, {
  source: 'from',
  target: 'to',
  waypoints: (road) => lineWaypoints(road.geometry),
})
```

A waypoint is `{ longitude, latitude }`, or `{ x, y }` or `[x, y]` in world units. Read the edges skill for the rules of waypoints, and for `follow`, which draws an edge along other edges such as the segments of a line.

### Draw areas on the map

A `shapes()` mark (shapes skill) draws polygons, circles, rectangles and lines above the basemap, under the edges and nodes. Give the geometry in degrees (GeoJSON, or `{ longitude, latitude }` points) so it lines up with the basemap; a circle centered on a place takes its radius in meters. A shape in world units stays in world units, 512 for the whole world. A shape in degrees that crosses the antimeridian shows on both sides.

### Groups and hulls on a map

Hulls and groups work, on the globe too. A group needs no coordinates: its container encloses its children, and a folded group starts at their center. The `padding` of a container is in pixels, and containers are translucent by default (`container.fillOpacity`).

### Switch basemaps

`map.setStyle(style)` keeps the graph on the map. The graph is drawn on top of the new style, or under the layer named by `beforeId` when the style has it, such as the place labels of the basemap. `id` (default `'graph'`) names the layer of the graph: two graphs on one map need two ids.

### Use the globe

```ts
import { Map as MapLibreMap } from 'maplibre-gl'

declare const map: MapLibreMap

map.on('style.load', () => map.setProjection({ type: 'globe' }))
```

`style.load` fires after every `setStyle`; if the style is already loaded, call `setProjection` directly. Everything the graph draws follows the projection, anchors and `view.toScreen` included. An element on the far side is hidden and cannot be picked, and an edge that goes behind the horizon is cut there. MapLibre turns the globe into a flat map between zoom 11 and 12, and the graph turns with it.

### Know where the graph sits

`graph.element` sits in the map container, over the map canvas and its markers, under the popups and controls of MapLibre. It clips its content at the edges of the map and takes no pointer events.

- Put overlays in `graph.anchors` or `<Anchor>` (tools and react skills): they follow the camera.
- An element of your own in the map container goes over the graph when it comes later in the document or has a `z-index` of 1 or more. A child you add to `graph.element` needs `pointer-events: auto`.

### Use the map in React

`<MapGraph>` from `@bruno00o/graph/map/react` mounts the graph on the map you pass and destroys it on unmount, or when `map`, `id` or `beforeId` change. It takes the props of `<Graph>` without `initialView`, `view`, `onViewChange`, `className` and `style`, and renders no element of its own: the hooks, `<Anchor>`, `<Legend>` and `<Timeline>` work inside it. Outside, give them the graph through their `graph` prop or option.

```tsx
import { defineGraph, nodes } from '@bruno00o/graph'
import { MapGraph } from '@bruno00o/graph/map/react'
import { Timeline } from '@bruno00o/graph/react'
import { Map as MapLibreMap } from 'maplibre-gl'
import { useEffect, useRef, useState } from 'react'

type Place = { id: string; name: string; lng: number; lat: number; opened: number }
const places: Place[] = []
const definition = defineGraph({
  marks: [
    nodes(places, { longitude: 'lng', latitude: 'lat', label: 'name', time: 'opened' }),
  ],
})

export function Places() {
  const host = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<MapLibreMap | null>(null)
  useEffect(() => {
    if (!host.current) return
    const created = new MapLibreMap({
      container: host.current,
      style: 'https://tiles.openfreemap.org/styles/positron',
      center: [10, 48],
      zoom: 3,
    })
    setMap(created)
    return () => created.remove()
  }, [])
  return (
    <div style={{ position: 'relative', height: 480 }}>
      <div ref={host} style={{ position: 'absolute', inset: 0 }} />
      {map ? (
        <MapGraph map={map} definition={definition} ariaLabel="Places">
          <Timeline mode="grow" />
        </MapGraph>
      ) : null}
    </div>
  )
}
```

Create the map in `useEffect`, not `useLayoutEffect`: on unmount, the graph then leaves the map before the map is removed.

### Export the map with the graph

`exportMapPng(graph, options)` saves the map and the graph in one PNG. It draws the map again in a hidden element, waits for its tiles, and writes the attribution in the corner, which most tile licenses require.

```ts
import { exportMapPng } from '@bruno00o/graph/map'
import type { GraphInstance } from '@bruno00o/graph'

declare const graph: GraphInstance

const png = await exportMapPng(graph, { pixelRatio: 2, labels: 'visible', timeout: 20_000 })
const link = document.createElement('a')
link.href = URL.createObjectURL(png)
link.download = 'map.png'
link.click()
```

- Options: `pixelRatio` (that of the map by default), `labels` (`'visible'`, `'all'`, `'none'`), `badges: false`, `attribution` (the text of the map by default), `timeout` in milliseconds, after which missing tiles are left out.
- The image has the size of the map times `pixelRatio`: there is no `size`.
- It rejects for a graph that is not on a map, and when the hidden map cannot load its style. It takes one to several seconds, depending on tiles.
- `exportPng` and `exportSvg` (export skill) draw the graph alone, without the map.

## Common Mistakes

### HIGH Expecting a layout to place nodes on a map

On a map a `layout` is ignored, with one development warning, and `graph.layout.run` rejects. Give every node coordinates.

### HIGH Removing the map before the graph

Destroying the graph removes its layer and gives the map's gestures back, which needs a live map. Call `graph.destroy()` before `map.remove()`, or abort a `signal` first.

### HIGH Passing a view to a map graph

The map holds the view: `initialView`, `view` and `onViewChange` are not options of `mountMapGraph`, and `update({ view })` moves nothing.

```ts expect-error=TS2353
import { defineGraph, nodes } from '@bruno00o/graph'
import { mountMapGraph } from '@bruno00o/graph/map'
import type { Map as MapLibreMap } from 'maplibre-gl'

type Place = { id: string; lng: number; lat: number }
const places: Place[] = []
declare const map: MapLibreMap

mountMapGraph(map, {
  definition: defineGraph({ marks: [nodes(places, { longitude: 'lng', latitude: 'lat' })] }),
  ariaLabel: 'Places',
  view: { x: 0, y: 0, zoom: 1 },
})
```

Move the map instead (`map.jumpTo`, `graph.view.set` or `fit`), and set limits on the map.

### MEDIUM Expecting `spread` to move nodes that only overlap

`spread` acts on the very same coordinates only. Places a few meters or kilometers apart overlap at low zooms and stay there. Gather them with `zoomClusters` (view skill), or with `groups()` by a key of place such as a city.

### MEDIUM Expecting a node without coordinates to follow the zoom

A node without coordinates starts on a ring around its placed neighbors, sized in pixels at the zoom of its arrival, then keeps that place in world units: zoom in and it drifts away, zoom out and it sits on its neighbor. Give it coordinates, even approximate ones.

### MEDIUM Giving `sizeScale.zoom` a map zoom level

`zoom: 10` is graph zoom 10, map zoom about 3.3, so markers sit on their `min` or `max` bound at most levels. Write `zoom: 2 ** 10` for the level where `size` applies.

### MEDIUM Swapping longitude and latitude

A graph that lands in the ocean or off the world has them swapped, or degrees in a projected unit. `longitude` is the east-west field, first in a MapLibre or GeoJSON pair.

### MEDIUM Expecting rotation, pitch, terrain, lens or minimap

The map stays north up and without pitch, in a flat or globe projection. The lens and the minimap draw nothing there, and a view tilted by `yaw` or `pitch` cannot move onto a map (view skill).

### MEDIUM Colors tuned for one basemap

Colors that read on a light style vanish on a dark one or on imagery. Compute them from the current basemap (a light color with a dark outline on dark ones) and call `graph.update({ definition })` when it changes.

### MEDIUM Forgetting the attribution in an export

`attribution: ''` removes the attribution, which most tile licenses forbid. Use `exportPng` when the map should not be in the image.

### MEDIUM A map with no height

MapLibre sizes the map from its container. Give the container a height in CSS before creating the map, or nothing draws, graph included.

### MEDIUM Sizing the map container with Tailwind CSS v4 utilities

The MapLibre stylesheet sets `position: relative` on the container outside any cascade layer, so it beats the utilities of Tailwind CSS v4. A container with `absolute inset-0` stays relative, measures 0 px high and draws nothing, without a warning. Size it with an inline style, or an unlayered rule after the MapLibre stylesheet.

```ts
const container = document.createElement('div')
container.style.position = 'absolute'
container.style.inset = '0'
```

## Completion

The task is done when:

- the map container has a height that the MapLibre stylesheet does not override, and the MapLibre stylesheet is imported;
- with a bundler, MapLibre's worker URL is set;
- every node has `longitude` and `latitude` (or `x` and `y` with `units: 'screen'`), and the graph is framed with `graph.view.fit` after mounting;
- no `layout`, `view`, `initialView` or `bundling` is set for the map graph;
- teardown destroys the graph before `map.remove()`, or a `signal` does it; with React, the map is created in `useEffect`;
- exports use `exportMapPng` when the basemap must appear, with its attribution.

## References

Every page has a Markdown version: add `.md` to its URL.

- [Move a graph between its canvas and a map](references/surfaces.md): the recipe, in React too, positions and views of each side, companions
- [Map](https://bruno00o.github.io/graph/docs/map), [mountMapGraph, mapSurface and exportMapPng](https://bruno00o.github.io/graph/docs/api/map), [MapGraph and useMapSurface](https://bruno00o.github.io/graph/docs/api/map-graph), [Waypoints](https://bruno00o.github.io/graph/docs/marks#waypoints)
- Examples: [nodes on a flat map](https://bruno00o.github.io/graph/examples/flat-map), [basemaps](https://bruno00o.github.io/graph/examples/basemaps), [map component](https://bruno00o.github.io/graph/examples/map-component), [map and back](https://bruno00o.github.io/graph/examples/map-and-back), [map and back in React](https://bruno00o.github.io/graph/examples/map-and-back-react), [great circles](https://bruno00o.github.io/graph/examples/great-circles), [flows on a map](https://bruno00o.github.io/graph/examples/map-flows), [routes along a network](https://bruno00o.github.io/graph/examples/map-routes), [map in time](https://bruno00o.github.io/graph/examples/map-time-window)
- The `geo` layout (`@bruno00o/graph/layouts`) uses the same projection for the same data without a map: [Layout, geography](https://bruno00o.github.io/graph/docs/layout#geography).
