# Move a graph between its canvas and a map

`mapSurface(map)` makes a surface for a MapLibre map. `graph.update({ surface })` moves a graph made by `mountGraph` onto it, and `graph.update({ surface: null })` brings it back. The data, selection, states, folded groups, hidden layers, time window and listeners stay.

## Contents

- The recipe
- Positions and views
- The surface and the map
- Companions
- In React
- Mistakes

## The recipe

One graph, two definitions, one `update` each way. The map reads `longitude` and `latitude`, the canvas a `geo` layout that uses the same projection.

```ts
import { defineGraph, edges, geoToWorld, mountGraph, nodes, type View } from '@bruno00o/graph'
import { geo } from '@bruno00o/graph/layouts'
import { mapSurface } from '@bruno00o/graph/map'
import type { Map as MapLibreMap } from 'maplibre-gl'

type Place = { id: string; name: string; lng: number; lat: number }
type Route = { id: string; from: string; to: string }
declare const places: Place[]
declare const routes: Route[]
declare const element: HTMLElement
declare const map: MapLibreMap

const center = { longitude: 10, latitude: 48 }
const scale = 2048
const origin = geoToWorld(center)

const plain = defineGraph({
  marks: [
    edges(routes, { source: 'from', target: 'to' }),
    nodes(places, { label: 'name', units: 'screen' }),
  ],
  layout: geo<Place>({ longitude: 'lng', latitude: 'lat', center, scale }),
})
const onMap = defineGraph({
  marks: [
    edges(routes, { source: 'from', target: 'to' }),
    nodes(places, { longitude: 'lng', latitude: 'lat', label: 'name' }),
  ],
})

const graph = mountGraph(element, { definition: plain, ariaLabel: 'Places' })
const surface = mapSurface(map)

const toMap = (view: View): View => ({
  x: view.x / scale + origin.x,
  y: view.y / scale + origin.y,
  zoom: view.zoom * scale,
})

export function showMap(): void {
  graph.update({ surface, definition: onMap, view: toMap(graph.view.get()) })
}

export function hideMap(): void {
  graph.update({ surface: null, definition: plain })
}
```

`mountGraph(container, { surface })` mounts on the map at once.

## Positions and views

- Each side keeps its own positions. Back on a side, nodes are where you left them and no layout runs; nodes that arrived meanwhile are placed on return, and a layout run the move stopped starts again.
- Positions are in the world units of the side the graph is on: `positions.snapshot()` reads that side.
- Each side also keeps its view. A `view` given with a new `surface` is the view to take there. Without it, the map shows its own camera and the canvas the view it had. The canvas view is in layout units and the graph zoom on a map is `2 ** map.getZoom()`: convert with the `center` and `scale` given to `geo`, as in the recipe.
- A controlled `view` is ignored on the map and applies again on the canvas.
- `persistPositions` writes the moves of the side the graph is on when you call it: pass `surfaces: ['canvas', 'map']` for both, into different fields (tanstack-db skill). `positionchange.surface` names the side of its positions.

## The surface and the map

- `graph.store.get().surface` (`'canvas'` or `'map'`) says which side the graph is on. `surfacechange` (`{ surface, previous }`) fires once the graph and its companions have moved.
- A surface keeps its layer and renderer after the graph leaves, so the next visit is quick. `surface.release()` frees them, and sends a graph still on it back to its canvas. `map.remove()` does the same, with a development warning. `graph.destroy()` releases every surface the graph visited.

## Companions

They follow without being created again. The minimap and the lens sleep on the map and return with the canvas. A shape editor drops a gesture in progress, proposes a text being typed, and draws in degrees on the map with `units: 'auto'`. Presence shows cursors only between people on the same surface. The legend, the timeline and anchors need nothing. Code of your own that sits beside the graph listens to `surfacechange`.

## In React

`useMapSurface(map)`, from `@bruno00o/graph/map/react`, makes the surface of the map you created, `null` while `map` is `null`, and releases it on unmount. Give it to `<Graph surface>` with the definition of the same side: both apply in one `update` and nothing remounts. Create the map in `useEffect`, in a child of `<Graph>` that sits above the canvas and hides with `opacity`.

```tsx
import { defineGraph, nodes } from '@bruno00o/graph'
import { useMapSurface } from '@bruno00o/graph/map/react'
import { Graph } from '@bruno00o/graph/react'
import { Map as MapLibreMap } from 'maplibre-gl'
import { type CSSProperties, useEffect, useRef, useState } from 'react'

type Place = { id: string; name: string; lng: number; lat: number }
const places: Place[] = []
const plain = defineGraph({ marks: [nodes(places, { label: 'name', units: 'screen' })] })
const onMap = defineGraph({
  marks: [nodes(places, { longitude: 'lng', latitude: 'lat', label: 'name' })],
})

function Backdrop({ shown, onCreate }: { shown: boolean; onCreate: (map: MapLibreMap | null) => void }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!host.current) return
    const created = new MapLibreMap({
      container: host.current,
      style: 'https://tiles.openfreemap.org/styles/positron',
      center: [10, 48],
      zoom: 3,
    })
    onCreate(created)
    return () => {
      onCreate(null)
      created.remove()
    }
  }, [onCreate])
  const style: CSSProperties = {
    position: 'absolute',
    inset: 0,
    opacity: shown ? 1 : 0,
    pointerEvents: shown ? 'auto' : 'none',
  }
  return <div ref={host} style={style} />
}

export function Places({ wanted }: { wanted: boolean }) {
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const surface = useMapSurface(map)
  const there = wanted && surface !== null
  return (
    <Graph
      definition={there ? onMap : plain}
      surface={there ? surface : null}
      ariaLabel="Places"
      style={{ height: 480 }}
    >
      <Backdrop shown={there} onCreate={setMap} />
    </Graph>
  )
}
```

- Read the side with `useGraphState((state) => state.surface)` or `onSurfaceChange`.
- To show the same area on both sides, call `map.jumpTo` before switching to the map, and set the canvas view in a layout effect of the parent after switching back (it runs after the one of `<Graph>`).
- A removed map or a released surface sends the graph back to its canvas, where it stays until the `surface` prop changes again.
- Do not swap `<Graph>` for `<MapGraph>` to change side: each remounts the graph and loses its state.

## Mistakes

### MEDIUM Moving a graph with the definition of the other side

```ts no-check
graph.update({ surface: null })
graph.update({ surface, definition: onMap })
```

The first line keeps the definition of the map on the canvas: its `longitude` and `latitude` pin every node in the 512-unit world, no layout moves them, and the graph is a small cluster. The other way round, nodes without coordinates end near their neighbors. Give both in one `update`, as in the second line.

### MEDIUM Hiding the map element with `display: none`

MapLibre then measures 0 by 0, and the graph that comes back to the map draws nothing. While the graph is on its canvas, hide the map element with `opacity: 0` and `pointer-events: none`.

### MEDIUM A second graph on one surface

A surface holds one graph. Moving another graph onto it, or onto a surface whose map was removed, throws an `Error` and the graph stays where it was. Make a surface for each graph with its own `id`.

### MEDIUM Giving a snapshot to the other surface

If you destroy the graph and mount it again on the other side instead of moving it, a `positions.snapshot()` of the canvas is in the units of its layout and one of the map in its world units. Passed as `initialPositions` to the other side, it puts nodes in the wrong place. Keep one snapshot for each side; nodes with `longitude` and `latitude` ignore their entry.
