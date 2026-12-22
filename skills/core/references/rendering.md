# Rendering: many graphs, suspension, no WebGL2 and the pixel ratio

## Contents

- Suspend the graphs out of sight
- Contexts the browser takes
- Without WebGL2
- The pixel ratio
- Software rendering
- Common mistakes

## Suspend the graphs out of sight

Chrome and Safari keep at most 16 WebGL contexts per page, Firefox more, and take the oldest away past the limit. Each graph takes one, and a PNG export one more while it draws. The minimap and the GPU engine of the force layout do not count.

```ts
import { defineGraph, type GraphInstance, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; label: string }
declare const items: Item[]
declare const cards: HTMLElement[]

const definition = defineGraph({ marks: [nodes(items, { label: 'label' })] })
const graphs = new Map<Element, GraphInstance>()
for (const card of cards) {
  graphs.set(card, mountGraph(card, { definition, ariaLabel: 'Sample graph', suspended: true }))
}

const observer = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    const graph = graphs.get(entry.target)
    if (entry.isIntersecting) graph?.resume()
    else graph?.suspend()
  }
})
for (const card of cards) observer.observe(card)
```

In React, the `suspended` and `keepFrame` props of `<Graph>` do the same (react skill).

- `suspend()` copies a last frame onto a 2D canvas laid over the graph, then frees the context with its textures and buffers. Data and live sources, layouts, view, selection, states, time window, events, store, companions and exports go on.
- While suspended, the canvas takes no pointer event. A drag or a lasso in progress ends, and the hover and a lens that follows the pointer go away; a lens set at a point stays.
- `resume()` takes a context again and draws the graph as it is at that moment; the copy stays until that frame. It is several times faster than mounting again. `await graph.drawn()` waits for it.
- `suspended: true` at mount creates no context until `resume`: the graph reads its data, lays it out, answers every call and fills its store. It is read at the mount only.
- The copy takes width × height × pixel ratio² × 4 bytes, 7.7 MB for 800 × 600 CSS pixels at a ratio of 2. `keepFrame: false` (at mount or in `update`) keeps none, and the page shows an empty box until `resume` has drawn. The copy also goes away when the theme or the palette changes, since it would show the old colors.
- A call that changes something updates `suspended` in the store and emits `suspendchange` (`{ suspended }`). After `destroy`, both calls do nothing.
- On a map, the graph draws in the context of the map and keeps drawing: `suspend` only frees its own canvas for its return.

## Contexts the browser takes

- A graph whose context the browser took stays empty: Chrome and Safari never give such a context back. Call `resume()` on it, suspended or not. On a graph that lost nothing, `resume()` does nothing.
- Getting a context back takes the oldest one of another graph, which is why nothing does it by itself: suspend the graphs out of sight first, then call `resume()` on those that come into sight.
- While a context is lost, the canvas is hidden and takes no pointer event. Only the drawing stops, as for a suspended graph, and `drawn()` waits until the context is back.
- These console messages are expected and harmless: in Safari with more than 16 graphs, `There are too many active WebGL contexts on this page, the oldest context will be lost.` and `WebGL: INVALID_OPERATION: loseContext: context already lost`; in Firefox, `WebGL context was lost.` for each suspended graph.

## Without WebGL2

The browser may give no WebGL2 context: WebGL turned off, a blocked GPU, happy-dom or jsdom, Firefox on Linux without a display server. `mountGraph` and `<Graph>` do not throw then: the graph mounts, draws nothing, and its store reads `drawable: false`. The first such graph of the page warns once in development. A test needs no fake `ResizeObserver` either: without one, as in jsdom, the graph reads the size of its element once, at the mount.

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
declare const items: Item[]
declare const element: HTMLElement
declare function showFallback(): void

const graph = mountGraph(element, {
  definition: defineGraph({ marks: [nodes(items)] }),
  ariaLabel: 'Sample graph',
})
if (!graph.store.state.drawable) showFallback()
```

- Data, layouts, view, selection, hover, lasso, states, events, companions and the SVG, draw.io and Visio exports work. `drawn()` resolves at the next frame.
- `exportPng` rejects with a `DOMException` named `NotSupportedError`.
- `resume()` tries the context again; `drawable` turns `true` if the browser gives one.
- A graph mounted suspended reads `drawable: true` until it resumes. A graph made by `createGraph` reads `drawable: false`.

## The pixel ratio

`pixelRatio` in `defineGraph` sets the canvas pixels per CSS pixel:

| Value | Ratio |
| --- | --- |
| `'auto'` (default) | The device pixel ratio, but 1 when WebGL runs in software |
| `'device'` | The device pixel ratio with any renderer |
| a number above 0 | That ratio: `1` spends less on a weak GPU, `3` draws finer than the screen |

- The largest drawing buffer of the device caps every ratio. A new definition with another ratio resizes the canvas at once. On a map, the map sets the ratio.
- Another type or word throws a `TypeError`, a number that is not finite or not above 0 a `RangeError`.
- The ratio is that of the live view only: `exportPng` has its own default (export skill).

## Software rendering

Without a usable GPU, some browsers draw WebGL on the CPU (virtual machines, remote desktops, test runners). The graph recognizes it by the renderer name and draws the same picture another way, from a chunk loaded only then; `drawn()` waits for that chunk. The devtools panel shows the renderer and the pixel ratio with its reason (tools skill).

It suits graphs of a few tens of thousands of elements on a desktop processor, fewer on a virtual machine of a few cores: at 10,000 nodes and 20,000 edges, a frame takes about 40 ms on 12 cores and 200 ms on 4. Past that, filter or aggregate the data first. The first frame takes 2 to 2.5 s in Chrome, so give tests a long enough timeout. Bundled and routed edges, waypoints, shapes and hulls gain nothing from the faster path.

## Common mistakes

### MEDIUM Passing `suspended` to `update`

`suspended` is read at the mount only, and `update` does not take it: the call does not compile. Call `graph.suspend()` and `graph.resume()` after the mount.

```ts expect-error=TS2353
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
declare const items: Item[]

const graph = mountGraph(document.body, {
  definition: defineGraph({ marks: [nodes(items)] }),
  ariaLabel: 'Sample graph',
})
graph.update({ suspended: true })
```

### MEDIUM Waiting for a lost context to come back

With more graphs than contexts, a graph whose context the browser took stays empty until you call `resume()` on it. Do it when it comes into sight, after suspending the graphs out of sight so that it does not take the context of a shown one.

### MEDIUM Catching an error to detect a browser without WebGL2

`mountGraph` does not throw without WebGL2: a `try` around it never reaches its `catch`, and the page shows an empty box. Read `drawable` in the store, or `useGraphState((state) => state.drawable)` in React.

### MEDIUM A blurry graph when WebGL runs in software

With `pixelRatio: 'auto'`, a graph drawn in software takes one canvas pixel per CSS pixel and looks soft on a screen of ratio 2. When the frames are cheap enough (small graphs, several cores), pass `pixelRatio: 'device'`.
