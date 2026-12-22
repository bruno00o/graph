---
name: export
description: >
  Use when saving a @bruno00o/graph graph as a PNG image, an SVG document, or
  an editable draw.io or Visio diagram, choosing its region, scale or exact
  size, pixel ratio, labels, grid, badges and background, keeping or dropping
  the selection in a diagram, exporting large graphs, or drawing PNG files in a
  Web Worker from a graph without a page.
metadata:
  purpose: >
    Saving a @bruno00o/graph graph as a PNG Blob, an SVG string, a draw.io file
    or a Visio drawing with exportPng, exportSvg, exportDrawio and exportVsdx:
    what each one draws or keeps, region, scale or exact size, pixel ratio,
    labels, grid and badges, background, states, time window and flows,
    downloading the result, and the errors and limits.
  type: sub-skill
  library: '@bruno00o/graph'
sources:
  - src/export/index.ts
  - src/export/size.ts
  - src/export/diagram.ts
  - src/export/drawio.ts
  - src/export/vsdx.ts
  - src/export/png.ts
  - docs/content/docs/(guide)/export.mdx
  - docs/content/docs/api/export.mdx
  - docs/content/docs/(guide)/server-side-extracts.mdx
requires:
  - core
---

# Export a graph as PNG, SVG, draw.io or Visio

Load the core skill first (`intent load @bruno00o/graph#core`). The functions of `@bruno00o/graph/export` are asynchronous, read the graph as it is when called (pending data included) and leave the graph on screen untouched.

| You want | Use | Resolves to |
| --- | --- | --- |
| An image | `exportPng(graph, options?)` | A `Blob` of type `image/png` |
| A document sharp at any size, with selectable text | `exportSvg(graph, options?)` | The text of the SVG |
| A diagram to edit in draw.io | `exportDrawio(graph, options?)` | The text of a `.drawio` file |
| A diagram to edit in Visio | `exportVsdx(graph, options?)` | A `Blob` of type `application/vnd.ms-visio.drawing` |
| A graph on a map, with the map tiles | `exportMapPng` from `@bruno00o/graph/map` (map skill) | A PNG `Blob` |

The functions of `/export` take a `GraphCore`: a mounted graph, or one from `createGraph` (headless skill). In Node, use the SVG and the diagrams, not the PNG.

- Options of the diagrams, what they keep and lose, and a page from a map: [references/diagrams.md](references/diagrams.md).
- PNG files in a Web Worker or from a graph without a page: [references/png-without-a-page.md](references/png-without-a-page.md).

## Setup

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'
import { exportPng, exportSvg } from '@bruno00o/graph/export'

type Item = { id: string; name: string }
const items: Item[] = []

const definition = defineGraph({ marks: [nodes(items, { label: 'name' })] })
const graph = mountGraph(document.body, { definition, ariaLabel: 'Sample graph' })

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

download(await exportPng(graph), 'graph.png')
download(new Blob([await exportSvg(graph)], { type: 'image/svg+xml' }), 'graph.svg')
```

A draw.io file goes in a `Blob` of type `application/vnd.jgraph.mxfile`. In React, read the graph with `useGraph()` inside `<Graph>` or keep the instance from its `ref`, and export from an event handler.

## Core Patterns

### Options of the PNG and SVG

| Option | Values | Default |
| --- | --- | --- |
| `region` | `'view'`: what the graph shows now. `'graph'`: every node and shape, with the labels, edges and hulls that reach past them | `'view'` |
| `zoom` | Scale of the file, in CSS pixels per world unit | Current zoom of the view |
| `size` | `{ width?, height? }`: exact size of the image in pixels; the zoom is chosen so that the region fits. With one side, the other follows the region | The size of the region at its zoom |
| `padding` | Margin in CSS pixels, with `region: 'graph'` only | 32 |
| `labels` | `'visible'`: the screen rules (small labels hidden, no overlap). `'all'`: every label. `'none'` | `'visible'` |
| `grid`, `badges` | `false` leaves the background grid, or the badges, out | `true` |
| `background` | Any CSS color resolved with the current theme, or `'transparent'` | `'var(--graph-paper)'` |
| `window` | Time window of the export (`{ start, end }`), or `null` for every element whatever its time | The window of the graph |
| `time` | Moment, in milliseconds, of the dashes of `flow` edges, which are still in the file | `0` |
| `pixelRatio` (PNG) | Image pixels per CSS pixel: a number above 0, `'device'`, or `'auto'` (the device ratio, 1 in software) | See below |
| `embedImages` (SVG) | Copy every node image into the document as a data URL | `true` |
| `images` (SVG) | `(src) => { href, width, height } \| null`, async allowed: reads each image yourself, instead of loading it. For a graph without a page (headless skill) | none |

```ts
import { exportPng, exportSvg } from '@bruno00o/graph/export'
import type { GraphInstance } from '@bruno00o/graph'

declare const graph: GraphInstance

const framed = await exportPng(graph, { region: 'graph', padding: 48, pixelRatio: 2 })
const poster = await exportPng(graph, { region: 'graph', pixelRatio: 4, background: 'transparent' })
const readable = await exportSvg(graph, { region: 'graph', zoom: 2, labels: 'all', window: null })
const thumbnail = await exportPng(graph, {
  region: 'graph',
  size: { width: 640, height: 400 },
  grid: false,
  badges: false,
})
const doubled = await exportSvg(graph, { zoom: graph.store.get().view.zoom * 2 })
const linked = await exportSvg(graph, { embedImages: false, background: '#ffffff' })
```

### Choose region, zoom, size and pixel ratio

- For a file read without the screen, use `region: 'graph'`.
- For an image of a given size, such as a thumbnail, use `size`. The region fits inside with its aspect kept, and the rest shows the background. A PNG then has exactly those pixels, whatever `pixelRatio`.
- For a sharper image, raise `pixelRatio`. Without `size`, the file is `CSS size × pixelRatio` pixels. With `size`, the pixels stay and a smaller ratio draws relatively larger labels and edge widths.
- For more detail, raise `zoom`, relative to `graph.store.get().view.zoom`. World-sized nodes grow; edge widths, labels and `units: 'screen'` nodes keep their pixels, as on screen, except marks with `widthScale: 'shrink'` (edges skill) and `sizeScale` (styling skill), which follow the zoom of the export. A larger `zoom` makes a larger file, never a crop.
- `pixelRatio` defaults to the number in the definition if there is one, otherwise to the ratio of the device, even when the canvas draws at 1 in software. Both are capped by the largest drawing buffer. For a graph from `createGraph` it is 1.
- A large PNG is drawn in tiles, so its size is bounded by memory, not by the GPU.

A layout or a drag that goes on during the call does not tear the file. Shapes are drawn at their data, never at the draft of a shape editor.

### Know what the PNG and SVG hold

- Drawn: everything the canvas draws, with the state styles in force (selection and hover included) and the theme colors of the moment.
- Left out: HTML pinned with `graph.anchors`, the minimap, the lens, map tiles, and the CSS background of the page. For a pattern behind the graph, use the `background` grid of the definition, or export with `'transparent'` and lay the image over it.
- A tilted view exports flat, with a development warning (view skill).
- SVG text uses the font of the theme and does not embed it: a viewer without that font draws labels a little wider or narrower. Great-circle edges are straight in an SVG, and the SVG of a graph on a map draws the flat map.
- An image the browser cannot load, for lack of CORS headers for instance, is left out as on screen.

### Export large and suspended graphs

- An SVG of a view with 50,000 nodes and 100,000 edges weighs about 25 MB. For a file that heavy, prefer the PNG, `labels: 'none'` or a smaller region.
- A suspended graph (core skill) exports as usual. The PNG takes a WebGL context of its own while it draws and gives it back.

## Common Mistakes

### HIGH Exporting a destroyed graph

The export rejects with `graph: cannot export a destroyed graph`. Export before `destroy()`, and catch the rejection when the graph can go away during the call (a route change, an unmount): there is no flag that tells whether a graph is destroyed.

### HIGH Not awaiting the export

Every export returns a promise: `blob.size` on it is `undefined`. Await it, and wrap the SVG string: `new Blob([svg], { type: 'image/svg+xml' })`.

### MEDIUM Expecting a transparent PNG by default

The default background is `--graph-paper` in the current theme, dark on a dark page. Pass `background: 'transparent'`.

### MEDIUM Expecting the page around the graph

An export draws the scene only: no HTML overlay, minimap, lens, page background or map tiles.

### MEDIUM Mixing up zoom and pixel ratio

`zoom` rescales the content, `pixelRatio` only adds pixels: a sharper print needs `pixelRatio`, more detail needs `zoom`. Zero, a negative number or `Infinity` throws a `RangeError` for both, as does a `padding` that is negative or not finite and a `time` that is not finite.

### MEDIUM A slow PNG from a graph drawn in software

Where WebGL runs in software, the export still uses the device ratio, four times the pixels of the canvas at ratio 2. When speed matters more than sharpness, pass `pixelRatio: 1` or `'auto'`.

### MEDIUM Passing `zoom` and `size` together

`size` chooses the zoom, so both together throw a `RangeError`, as does a `size` with no side or a side that is not a finite number, 1 or more.

```ts
import type { GraphInstance } from '@bruno00o/graph'
import { exportPng } from '@bruno00o/graph/export'

declare const graph: GraphInstance

await exportPng(graph, { region: 'graph', zoom: 2, size: { width: 640 } }).catch((error) => console.log(error))
await exportPng(graph, { region: 'graph', size: { width: 640 } })
```

### MEDIUM Exporting another window and expecting its merged-edge counts

With `aggregateMembers: 'window'`, merged edges keep the members, count, label and width of the window on screen, with a development warning. Move the window of the graph first, then export without `window`.

```ts
import type { GraphInstance } from '@bruno00o/graph'
import { exportSvg } from '@bruno00o/graph/export'

export async function exportWindow(graph: GraphInstance, start: number, end: number) {
  graph.time.set({ start, end })
  return exportSvg(graph, { region: 'graph' })
}
```

### MEDIUM Exporting a graph with no size

A graph whose element is hidden or has no height has nothing to draw: the export rejects with a `RangeError` (`nothing to export`). Export a visible graph, or use `region: 'graph'` after its first layout.

### MEDIUM Labels missing in a zoomed-out file

`labels: 'visible'` applies the screen rules at the zoom of the file. Use `labels: 'all'`, or a larger `zoom` or `size`.

### MEDIUM Unknown option values

Strings other than those of the table do not compile.

```ts expect-error=TS2322
import type { GraphInstance } from '@bruno00o/graph'
import { exportPng } from '@bruno00o/graph/export'

declare const graph: GraphInstance

await exportPng(graph, { labels: 'visible-only' })
```

## Completion

The task is done when:

- the export is awaited, from a visible mounted graph or a settled graph from `createGraph`;
- the file has the region, scale and pixel size asked for, checked by opening it;
- the background is what the file needs;
- each result is saved with its `Blob` type, and the object URL is revoked after the download;
- a rejection (destroyed graph, no WebGL2, empty area) shows a message to the user;
- `tsc` accepts the code.

## References

Every page has a Markdown version: add `.md` to its URL.

- [Export](https://bruno00o.github.io/graph/docs/export), [Exact size](https://bruno00o.github.io/graph/docs/export#exact-size), [draw.io diagrams](https://bruno00o.github.io/graph/docs/export#drawio-diagrams), [Visio drawings](https://bruno00o.github.io/graph/docs/export#visio-drawings), [exportPng, exportSvg, exportDrawio and exportVsdx](https://bruno00o.github.io/graph/docs/api/export)
- Without a browser: the headless skill and [Server-side extracts](https://bruno00o.github.io/graph/docs/server-side-extracts)
- Examples: [export](https://bruno00o.github.io/graph/examples/export), [PNG export options](https://bruno00o.github.io/graph/examples/png-export-options), [editable diagrams](https://bruno00o.github.io/graph/examples/editable-diagrams)
- A graph on a map with its tiles: [Map](https://bruno00o.github.io/graph/docs/map#export)
