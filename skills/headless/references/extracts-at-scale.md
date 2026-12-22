# Many extracts on worker threads

Give each worker thread its share of the jobs, one graph at a time, and read the font once per thread.

```ts
import { readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { Resvg } from '@resvg/resvg-js'
import { defineGraph, edges, nodes } from '@bruno00o/graph'
import { exportSvg } from '@bruno00o/graph/export'
import { createGraph, type FontFile, readFont } from '@bruno00o/graph/headless'
import { force } from '@bruno00o/graph/layouts/force'

type Item = { id: string; label: string }
type Link = { id: string; from: string; to: string }
type Job = { name: string; items: Item[]; links: Link[] }

const fontFile = 'fonts/DejaVuSans.ttf'

async function extract(font: FontFile, job: Job) {
  const graph = createGraph({
    definition: defineGraph({
      marks: [
        nodes(job.items, { label: 'label' }),
        edges(job.links, { source: 'from', target: 'to', arrow: 'target' }),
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
  return { svg, png }
}

if (isMainThread) {
  const jobs: Job[] = []
  const threads = Math.max(1, Math.min(4, availableParallelism() - 1))
  await Promise.all(
    Array.from({ length: threads }, (_, thread) => {
      const share = jobs.filter((_, at) => at % threads === thread)
      const worker = new Worker(new URL(import.meta.url), { workerData: share })
      return new Promise((resolve, reject) => {
        worker.once('message', resolve)
        worker.once('error', reject)
      })
    }),
  )
} else {
  const font = readFont(readFileSync(fontFile))
  for (const job of workerData as Job[]) {
    const { svg, png } = await extract(font, job)
    writeFileSync(`${job.name}.svg`, svg)
    writeFileSync(`${job.name}.png`, png)
  }
  parentPort?.postMessage('done')
}
```

- Send the worker the data it needs to build the graph (arrays of plain objects). Send file paths, not buffers, for fonts and images, and read them in the worker.
- A thread that ends its share posts a message; a thread that throws rejects the promise of the main thread.
- Run the file as an ES module: `new URL(import.meta.url)` starts the same file in the worker, and `isMainThread` picks the side.

## How many threads

Size the number of threads to the cores, and keep one for the rest of the program: the rate grows almost in line with the threads. As an order of magnitude, one thread makes about 8 graphs of 200 nodes per second as SVG and PNG at 1,600 pixels, and 3 graphs of 2,000 nodes. On small graphs almost all of that time is the rasterizer: without the PNG, the same thread makes about 44 graphs of 200 nodes per second. Leave the PNG out when an SVG is enough.

On macOS, resvg threads that load the same font file slow each other down, and the rate stops growing at four threads. A copy of the file for each thread fixes it. Linux does not need it.
