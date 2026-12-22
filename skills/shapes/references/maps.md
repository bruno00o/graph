# Shapes on a map

`mountMapGraph` and `<MapGraph>` draw shapes above the basemap, under containers, hulls, edges and nodes. They are picked, styled by states, labeled, and drawn by `exportMapPng`, like on any graph.

```ts
import { defineGraph, nodes, type ShapeGeometry } from '@bruno00o/graph'
import { mountMapGraph } from '@bruno00o/graph/map'
import { shapes } from '@bruno00o/graph/shapes'
import type { Map as MapLibreMap } from 'maplibre-gl'

type Area = { id: string; geometry: ShapeGeometry }
type Place = { id: string; lng: number; lat: number }
declare const map: MapLibreMap
const places: Place[] = []
const areas: Area[] = [
  { id: 'reach', geometry: { center: { longitude: 2.35, latitude: 48.86 }, radius: 250_000 } },
  {
    id: 'coast',
    geometry: {
      type: 'Polygon',
      coordinates: [[[-5, 43], [8, 43], [8, 51], [-5, 51], [-5, 43]]],
    },
  },
]

const graph = mountMapGraph(map, {
  definition: defineGraph({
    marks: [
      shapes(areas, { label: 'id' }),
      nodes(places, { longitude: 'lng', latitude: 'lat' }),
    ],
  }),
  ariaLabel: 'Areas and places',
})
graph.view.fit({ padding: 40 })
```

Result: `reach` is a circle of 250 kilometers on the Earth and `coast` a polygon in degrees, both labeled with their id.

- A circle centered on a place in degrees takes its radius in meters and follows the surface of the Earth. A circle in world units keeps its radius in world units.
- A shape in degrees that crosses the antimeridian takes the short way and shows on both sides of a flat map, its label on one side only. Circles, shapes in world units, nodes and edges show on one side.
- On the globe, outlines and fills follow the surface, and the part behind the horizon is neither drawn nor picked. A circle or a rectangle in world units, such as a pinned one, faces the screen.
- A pinned shape follows its node on a map; its geometry is in world units around the node.
