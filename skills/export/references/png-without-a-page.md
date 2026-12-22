# PNG without a page, in a worker

`exportPng` draws a graph from `createGraph` (headless skill) on an `OffscreenCanvas`, in a page or a Web Worker, with every option of a mounted graph. Put exports in bulk in a worker: it keeps the page free, and goes on at full speed when the tab is hidden, where the main thread is slowed down several times.

```ts
import { defineGraph, type Mark } from '@bruno00o/graph'
import { exportPng } from '@bruno00o/graph/export'
import { createGraph } from '@bruno00o/graph/headless'
import { force } from '@bruno00o/graph/layouts/force'

type Job = { name: string }
declare function marksOf(job: Job): Mark[]
declare const fonts: FontFaceSet

const family = 'Inter'
const loaded = new FontFace(family, 'url(/fonts/Inter-Regular.woff2)').load().then((face) => fonts.add(face))

self.addEventListener('message', async ({ data }: MessageEvent<{ jobs: Job[] }>) => {
  await loaded
  for (const job of data.jobs) {
    const graph = createGraph({
      definition: defineGraph({ marks: marksOf(job), layout: force() }),
      theme: { font: family },
    })
    await graph.settled()
    const png = await exportPng(graph, { region: 'graph', size: { width: 1600 } })
    graph.destroy()
    self.postMessage({ job, png })
  }
})
```

- **Fonts**: a worker knows the fonts of the system and the faces added to `self.fonts` (`fonts` above). Load the font of `theme.font` before creating the graph, which measures its labels with it.
- **`pixelRatio`** defaults to 1, so `size` gives the pixels. A worker does not know the device ratio: `'device'` and `'auto'` are 1 there.
- **No WebGL2** (a blocked GPU, WebKit on Linux in a worker): it rejects with a `DOMException` named `NotSupportedError`. Fall back to `exportSvg`.
- **Node, Deno and Bun** have no `OffscreenCanvas`: it rejects with a `TypeError`. Rasterize the SVG (headless skill).

## Mistakes

### MEDIUM SVG icons missing from a PNG made in a worker

No browser decodes an SVG image in a worker: SVG icons and badge icons are left out, with one warning in development. Give the nodes PNG or WebP images, or export from the page.
