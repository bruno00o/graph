---
name: headless
description: >
  Use when running a @bruno00o/graph graph without a browser, such as in Node,
  a worker or a script: laying a graph out and writing it as an SVG, PNG,
  draw.io or Visio file, many graphs in a row, reading positions, counts, paths
  or picks as numbers, tests of a definition, fitting label boxes to a font file
  with createGraph and readFont, waiting for a layout with settled, rasterizing
  the SVG with resvg, drawing PNG files in a page or a Web Worker, and finding
  why a headless graph has no text, no edges, a blocked thread or a PNG that
  throws.
metadata:
  purpose: >
    Graphs that need no page: createGraph from @bruno00o/graph/headless, what
    settled waits for, text widths and readFont, exportSvg, exportDrawio and
    exportVsdx on a graph without a page, a PNG through resvg with the same font
    file or through exportPng in a browser or a worker, many extracts on worker
    threads, what a graph without a page lacks, and the mistakes that leave
    labels missing or boxes too small.
  type: sub-skill
  library: '@bruno00o/graph'
sources:
  - src/headless/index.ts
  - src/headless/read-font.ts
  - src/headless/colors.ts
  - src/headless/text-estimate.ts
  - src/headless/page.ts
  - src/core/chain.ts
  - src/export/png.ts
  - src/host/graph-core.ts
  - src/host/graph-instance.ts
  - src/export/index.ts
  - docs/content/docs/(guide)/server-side-extracts.mdx
  - docs/content/docs/api/create-graph.mdx
  - docs/content/docs/api/read-font.mdx
  - docs/content/docs/api/graph-core.mdx
  - docs/content/docs/api/export.mdx
requires:
  - core
---

# Run a graph without a page

Load the core skill first (`intent load @bruno00o/graph#core`): the definition, marks, keys and instance API are the same. `createGraph` from `@bruno00o/graph/headless` builds a graph from the definition you would give `mountGraph`, with no DOM, no WebGL and no worker of its own. It runs in Node 24, other runtimes without a DOM, pages and Web Workers.

Use it to lay graphs out and write them as files, to read positions, counts, paths and picks as numbers, and to test a definition. For a graph that people look at and touch, use `mountGraph` (core skill).

It returns a `GraphCore`: the instance without its page members (`element`, `focus`, `anchors`, `lens`, `drawn`, `suspend`, `resume`, `drawsOnMap`). A `GraphInstance` extends it, so write helpers against `GraphCore` and run them in both places.

## Setup

1. Install the package, and a rasterizer if you need PNG files in Node. The library ships none; this skill uses `@resvg/resvg-js`.

```sh
npm install @bruno00o/graph @resvg/resvg-js
```

2. Keep a font file next to the code (`.ttf`, `.otf` or `.ttc`): a server has no `system-ui` font, and resvg draws no text without one.
3. Read the font, create the graph with its family and widths, wait for it, export, destroy.

```ts
import { readFile, writeFile } from 'node:fs/promises'
import { Resvg } from '@resvg/resvg-js'
import { defineGraph, edges, nodes } from '@bruno00o/graph'
import { exportSvg } from '@bruno00o/graph/export'
import { createGraph, readFont } from '@bruno00o/graph/headless'
import { force } from '@bruno00o/graph/layouts/force'

type Item = { id: string; label: string; group: string }
type Link = { id: string; from: string; to: string }

declare const items: Item[]
declare const links: Link[]

const fontFile = 'fonts/DejaVuSans.ttf'
const font = readFont(await readFile(fontFile))

const graph = createGraph({
  definition: defineGraph({
    marks: [
      nodes(items, { label: 'label', color: 'group' }),
      edges(links, { source: 'from', target: 'to', arrow: 'target' }),
    ],
    layout: force(),
  }),
  theme: { font: font.family },
  measureText: font.width,
})
await graph.settled()
const svg = await exportSvg(graph, { region: 'graph', size: { width: 1600 } })
graph.destroy()

const png = new Resvg(svg, {
  font: { loadSystemFonts: false, fontFiles: [fontFile], defaultFontFamily: font.family },
})
  .render()
  .asPng()

await writeFile('graph.svg', svg)
await writeFile('graph.png', png)
```

Result: an SVG 1,600 pixels wide framed on the whole graph, and the PNG resvg draws from it, with label boxes sized for the font that draws them. `await` at the top level needs an ES module.

## Core Patterns

### Set the size, the theme and the text measure

`createGraph` takes the options of `mountGraph` that need no page (`definition`, `selection`, `folded`, `view`, `time`, `hiddenLayers`, `initial*`, `signal`, the controlled callbacks) and adds four:

| Option | Meaning | Default |
| --- | --- | --- |
| `size` | `{ width, height }` in CSS pixels, used by `pick`, `view.toScreen` and `view.fit`; `update({ size })` changes it | 1,024 x 768 |
| `theme` | `'light'`, `'dark'`, or `{ base, colors, font }`. `colors` takes `GraphToken` names without `--graph-`; a token left out comes from the base | `'light'` |
| `measureText` | `(text, weight, font) => width in em` | The canvas in a browser or a worker with `OffscreenCanvas`; Arial widths in Node, Deno and Bun |
| `title` | Title written into exports | none |

- Marks can use `var(--graph-cat-3)`, `color-mix(in srgb, …)`, hex, names, `rgb()` and `hsl()`. In development, an unknown token and a color that cannot be read (drawn black) each warn.
- With `fitOnResize: true` in the `view` of the definition, `update({ size })` fits the graph again, as long as no `view.set` or `view.zoomBy` moved the view since the last fit.

### Wait with `settled()`

`await graph.settled()` before every export or read of positions. It resolves once data changes are applied, live sources have loaded (or the `waitForData` deadline is past), and layouts, bundling, routing, bridges, followed edges, shape fills and hulls are computed. `await graph.loaded()` waits for live data only.

- The work runs on the calling thread, in slices of 50 ms between which the event loop runs. The slicing never changes the result.
- Nothing is animated: a `duration` on `view.set`, `view.fit`, `layout.run` or `positions.set` ends at once.
- Once the graph is destroyed, `settled()` rejects with the reason of `signal`.
- An error in an event handler, a store subscriber, a layout, an edge bundling or an edge routing is written with `console.error`: it does not stop the process, and `settled()` still resolves. Catch the rejections of an `async` handler yourself.

```ts
import { defineGraph, nodes } from '@bruno00o/graph'
import { createGraph } from '@bruno00o/graph/headless'
import { grid } from '@bruno00o/graph/layouts'

type Item = { id: string }
declare const items: Item[]

const graph = createGraph({
  definition: defineGraph({ marks: [nodes(items)], layout: grid() }),
  size: { width: 800, height: 600 },
})
await graph.settled()

const placed = graph.positions.snapshot()
const at = placed.get('n1')
const hit = at ? graph.pick(graph.view.toScreen(at)) : null
console.log(graph.count().nodes, placed.size, hit?.kind)
graph.destroy()
```

`positions.snapshot()` passes as is to `initialPositions` of a graph mounted later in a page, which shows the same arrangement without running the layout. The CPU force layout gives the same positions on every run and machine, unless you set a time limit with `force({ untangle: { budget } })`.

### Fit the labels to a font

The width of the text decides label boxes, plates, cut labels, which labels show, the room `layers` keeps beside group containers, and the bounds of diagram exports.

- In Node, Deno and Bun, pass `theme: { font: font.family }` and `measureText: font.width` from `readFont(bytes)`, and give the same file to the rasterizer, as in the setup.
- In a browser or a worker, the canvas measures in the font of the theme, as on a mounted graph. Load web fonts before creating the graph.
- Bold labels, `.ttc` collections, the errors of `readFont` and the default widths: [references/fonts.md](references/fonts.md).

### Write files

`@bruno00o/graph/export` takes a `GraphCore`. Regions, `size`, `zoom` and labels are those of the export skill.

| Function | Without a page |
| --- | --- |
| `exportSvg` | Works everywhere. Fonts are not embedded, great-circle arcs are straight, and no map is drawn |
| `exportDrawio` (text), `exportVsdx` (a `Blob`) | Work everywhere |
| `exportPng` | In a page or a Web Worker only, on an `OffscreenCanvas`, at `pixelRatio` 1 by default. In Node, Deno and Bun it rejects with a `TypeError`: rasterize the SVG |

Pictures are not loaded: `exportSvg` writes each image URL as it is and draws the picture square, and resvg loads only data URLs and local files. Read them with the `images` option, called once per URL. Return the URL to write and the size of the image, or `null` to leave it out; an error thrown there rejects the export.

```ts
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { exportSvg } from '@bruno00o/graph/export'
import type { GraphCore } from '@bruno00o/graph'

declare const graph: GraphCore

const svg = await exportSvg(graph, {
  images: async (src) => {
    const bytes = await readFile(join('public', src))
    return {
      href: `data:image/png;base64,${bytes.toString('base64')}`,
      width: bytes.readUInt32BE(16),
      height: bytes.readUInt32BE(20),
    }
  },
})
```

The width and height of a PNG are the 32-bit numbers at bytes 16 and 20.

### Make many extracts

Create one graph per extract and destroy it once exported. Each graph works on one thread, so spread the extracts over `worker_threads`, one graph at a time per thread: [references/extracts-at-scale.md](references/extracts-at-scale.md).

`watchGraphs({ added, removed })` (main entry) also sees the graphs of `createGraph`, so a script can reach every graph it made without passing the instances around.

### Know what needs a page

- These take a `GraphCore`: `createLegend`, `createTimeline`, `persistPositions`, the `graph` option of `useGraphState`, `useGraphEvent`, `useLegend` and `useTimeline`, and the `graph` prop of `<Legend>` and `<Timeline>`.
- These need a mounted graph, and the types say so: the minimap, the devtools panel, the shape editor, `showPresence`, the other React components and map surfaces.
- In the store, `focused`, `hovered` and `lens` stay `null`, and `surface` is `'none'`.

## Common Mistakes

### HIGH Rasterizing the SVG without the font file

With `loadSystemFonts: false` and no `fontFiles`, resvg draws nodes and edges but no text, and nothing warns. With its default it reads the fonts of the machine: a slim container has none, and a laptop draws another font than the one measured. Reading them is also slow, at every `new Resvg`. Give it the font file and turn the system fonts off.

```ts
import { Resvg } from '@resvg/resvg-js'

declare const svg: string
declare const family: string

const blank = new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng()
const drawn = new Resvg(svg, {
  font: { loadSystemFonts: false, fontFiles: ['fonts/DejaVuSans.ttf'], defaultFontFamily: family },
})
  .render()
  .asPng()
console.log(blank.length, drawn.length)
```

`defaultFontFamily` draws a label whose `font` names a family that is not loaded. If you test the image, read `image.pixels` once into a variable: each access copies the whole buffer.

### HIGH Exporting before the graph has settled

The layout runs in slices after `createGraph` returns, so an export made straight away is a picture of a layout in progress. Await `graph.settled()`, and read the result in the same tick.

### HIGH Edges that never appear

`edges()` needs `source` and `target` even when the fields have those names. The types refuse the call, plain JavaScript does not: `count().edges` is then 0, `count().pending` holds every edge, and `issues()` is empty.

```ts expect-error=TS2769
import { edges } from '@bruno00o/graph'

type Link = { id: string; source: string; target: string }
declare const links: Link[]

edges(links, { arrow: 'target' })
```

### HIGH Calling `exportPng` in Node

The call compiles, then rejects with a `TypeError` in Node, Deno and Bun. Code shared by both sides can choose by `OffscreenCanvas`:

```ts
import { exportPng, exportSvg } from '@bruno00o/graph/export'
import type { GraphCore } from '@bruno00o/graph'

declare const graph: GraphCore
declare function rasterize(svg: string): Promise<Uint8Array>

const png =
  typeof OffscreenCanvas === 'undefined'
    ? await rasterize(await exportSvg(graph, { region: 'graph' }))
    : await exportPng(graph, { region: 'graph' })
```

### MEDIUM Boxes that do not fit the drawn text

In Node, a graph without `measureText` measures with Arial. Labels drawn in a wider font overflow their plates and are cut too late. Read the font file and pass its family and widths.

### MEDIUM Creating the graph before its web font has loaded

In a browser or a worker, widths measured before a font loads are kept, so label boxes and the export frame are made for the fallback font. Await `new FontFace(family, url).load()`, add the face to `self.fonts` (or `document.fonts`), then create the graph.

### MEDIUM Labels missing from a small image

`labels: 'visible'` applies the rules of the screen: in a small image of a large graph every label is under 8 pixels and none is written. Use `labels: 'all'`, a wider `size`, or a smaller `region`.

### MEDIUM Pictures that are square or missing

Nodes with an `image` keep their URL, and resvg cannot fetch a web address. Give back a data URL and the size with the `images` option.

### MEDIUM Treating a big graph like a page

A graph of 20,000 nodes keeps the calling thread busy for more than a second, and the GPU engine of `force` never runs. `Promise.all` over many graphs on one thread gains nothing: use worker threads.

### MEDIUM Waiting for an animation or a frame

There is no frame loop and no `drawn()`. Read the result right after `settled()`.

### MEDIUM Keeping a graph after its export

A graph that is never destroyed keeps its data, scene and layout state in memory, so a job grows with every file. Destroy it, and do not read it afterwards.

### MEDIUM A size that is not above 0

A width or height that is 0, `NaN` or `Infinity` throws a `RangeError`, at creation and in `update({ size })`. Check a size computed from data.

```ts
import { defineGraph, nodes } from '@bruno00o/graph'
import { createGraph } from '@bruno00o/graph/headless'

type Item = { id: string }
declare const items: Item[]
declare const columns: number

const definition = defineGraph({ marks: [nodes(items)] })
const width = Math.max(1, columns * 120)
const graph = createGraph({ definition, size: { width, height: 600 } })
graph.update({ size: { width: width * 2, height: 600 } })
graph.destroy()
```

### MEDIUM Measuring bold labels with the regular face

`readFont` reads one face, so bold labels drawn from the bold file are wider than their boxes. Read both files and pick by `weight` ([references/fonts.md](references/fonts.md)).

## Completion

The task is done when:

- the graph is made by `createGraph`, has `edges()` with `source` and `target`, and is awaited with `settled()` before any export or read;
- in Node, the family of the font file is in `theme.font`, its widths are in `measureText`, and the rasterizer loads the same file with `loadSystemFonts: false`;
- images, if any, go through `images`;
- `exportPng` is not called in Node;
- each graph is destroyed after its export, and many graphs run on `worker_threads`;
- `tsc` accepts the code.

## References

Every page has a Markdown version: add `.md` to its URL.

- [Server-side extracts](https://bruno00o.github.io/graph/docs/server-side-extracts), [In a browser or a worker](https://bruno00o.github.io/graph/docs/server-side-extracts#in-a-browser-or-a-worker), [createGraph](https://bruno00o.github.io/graph/docs/api/create-graph), [readFont](https://bruno00o.github.io/graph/docs/api/read-font), [GraphCore](https://bruno00o.github.io/graph/docs/api/graph-core), [exportSvg, exportDrawio and exportVsdx](https://bruno00o.github.io/graph/docs/api/export)
- [Browser support: without a browser](https://bruno00o.github.io/graph/docs/browser-support#without-a-browser)
