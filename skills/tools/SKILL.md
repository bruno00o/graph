---
name: tools
description: >
  Use when adding companions to a @bruno00o/graph graph, such as a minimap, a
  legend that filters, a legend of entries declared by the application for
  colors set by rules, a magnifying lens, HTML pinned to nodes, a preview of a
  folded group on hover, hulls around sets of nodes with a label that names
  them, a background grid, or the TanStack Devtools panel.
metadata:
  purpose: >
    The tools drawn beside or over a @bruno00o/graph graph: minimap, legend,
    lens, anchored HTML, previews of groups, hulls, background grid and the
    devtools panel, how each one is created and destroyed, what it reads, and
    where it does not work.
  type: sub-skill
  library: '@bruno00o/graph'
sources:
  - src/minimap/index.ts
  - src/legend/index.ts
  - src/legend/view.ts
  - src/legend/entries.ts
  - src/host/lens.ts
  - src/host/anchors.ts
  - src/hulls.ts
  - src/preview/subgraph.ts
  - src/preview/hover.ts
  - src/preview/react.tsx
  - src/devtools/index.ts
  - src/watch-graphs.ts
  - src/devtools/react.tsx
  - docs/content/docs/(guide)/minimap-and-legend.mdx
  - docs/content/docs/(guide)/lens.mdx
  - docs/content/docs/(guide)/drawing-layers.mdx
  - docs/content/docs/(guide)/previews.mdx
  - docs/content/docs/(guide)/devtools.mdx
  - docs/content/docs/api/minimap.mdx
  - docs/content/docs/api/legend.mdx
  - docs/content/docs/api/hull.mdx
  - docs/content/docs/api/devtools.mdx
  - docs/content/docs/api/anchor.mdx
  - docs/content/docs/api/preview.mdx
  - docs/content/docs/api/use-hover-preview.mdx
requires:
  - core
---

# Add companions to a graph

Load the core skill first (`intent load @bruno00o/graph#core`). Every tool here follows a mounted graph and is destroyed with it.

| Tool | Import from | Create with |
| --- | --- | --- |
| Minimap | `@bruno00o/graph/minimap` | `mountMinimap(graph, options)` |
| Legend | `@bruno00o/graph/legend` | `createLegend(graph, options)` then `mountLegend(legend, options)` |
| Lens | Main entry | `interaction.lens` in the definition, `graph.lens.set(...)` |
| Anchored HTML | Main entry | `graph.anchors.set(element, options)` |
| Preview of a group | `@bruno00o/graph/preview` | `subgraphOf(graph, keys)`, `createHoverPreview(graph, options)` |
| Hulls | Main entry | `hull(...)` in `hulls` of the definition |
| Background grid | Main entry | `background` in the definition |
| Devtools | `@bruno00o/graph/devtools` and `/devtools/react` | `graphDevtoolsPlugin()` |

On a map, legends, anchors, hulls and devtools work; the minimap, the lens and the background grid do not. A graph that moves between its canvas and a map keeps its companions, and those three come back on the canvas.

## Setup

In React, `<Minimap>`, `<Legend>` and `useLegend` read the graph of the enclosing `<Graph>`, or take `graph` (react skill).

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'
import { createLegend, mountLegend } from '@bruno00o/graph/legend'
import { mountMinimap } from '@bruno00o/graph/minimap'

type Item = { id: string; name: string; group: string; weight: number }
type Link = { id: string; from: string; to: string }

const items: Item[] = []
const links: Link[] = []

const definition = defineGraph({
  marks: [
    edges(links, { source: 'from', target: 'to' }),
    nodes(items, { color: 'group', size: 'weight', label: 'name' }),
  ],
  states: {
    match: { outline: 'var(--graph-accent)', label: true },
    faded: { opacity: 0.08, label: false, hide: true },
  },
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Sample graph' })

const minimap = mountMinimap(graph, { corner: 'bottomRight', width: 200, height: 150 })

const legend = createLegend(graph, { highlight: 'match', hidden: 'faded' })
const view = mountLegend(legend, { titles: { color: 'Group', size: 'Weight' } })
document.body.append(view.element)
```

## Core Patterns

### Minimap

`mountMinimap` draws the whole graph with the rectangle of the current view. Dragging the rectangle pans, pressing elsewhere centers the view there, and the wheel zooms.

- It sits in a `corner` of the graph element (`'bottomRight'` by default). With `corner: null`, place `minimap.element` yourself.
- `width` and `height` default to 200 by 150. Other options: `margin`, `padding`, `maxEdges`, `maxShapePoints`, `nodeSize`, `nodeColor`, `selectionColor`, `background`, `mask`, `viewColor`, `pan`, `zoom`. Colors take `--graph-*` tokens.
- Past `maxEdges` (20,000) it draws no edges. Past `maxShapePoints` (200,000) the next `shapes()` are boxes, and `0` draws no shapes.
- It never draws labels, badges, hulls or the grid, and is hidden from assistive technologies.
- `minimap.update(options)` keeps the options you leave out, and `undefined` returns one to its default. `minimap.destroy()` removes it.

```ts
import { mountMinimap } from '@bruno00o/graph/minimap'

const placed = mountMinimap(graph, { corner: null, width: 240, height: 160, nodeSize: 3 })
document.querySelector('#overview')?.append(placed.element)
placed.update({ width: 300, selectionColor: null })
```

### Legend

The legend is read from the scales and the marks. `createLegend` keeps its state in a store; `mountLegend` renders it as HTML styled by the theme tokens.

- **Sections** of `legend.store.state`: `color` (categories with their counts, or a ramp for a sequential scale), `size`, `width`, `marks` (marks with `scales` of their own), `looks` (node shapes and images, edge patterns, areas and lines), `layers`, `entries`, plus `hovered` and `off` (the ids switched off). `sections` of `mountLegend` chooses and orders them.
- **Texts**: `mountLegend` writes none of its own. Give `titles`, `format` for values, `lookText`, `layerText` and `markTitle`.
- **Highlight and filter**: hovering an item puts its elements in the `highlight` state, and switching it off puts them in the `hidden` state. Both are free states you declare. With `hide: true` on the `hidden` state, the elements disappear and keep their selection.
- **From code**: `legend.hover(id)`, `toggle(id, off?)`, `only(id)`, `reset()`, `keys(id)` and `update(options)`. `toggle: false` in `mountLegend` makes the items plain text.
- **Empty categories** stay listed with counts of zero: a `domain` value no element has, or a value a `history` gives at another moment. `empty: 'hide'` leaves them out. At most 64 categories are listed.
- **Colors with no scale** (`raw()`, `fill`, `stroke`, looks, states) have no category. Declare `entries` of your own, each with a label, a swatch and a rule, which highlight and filter like the rest: [references/legend-entries.md](references/legend-entries.md).
- `createLegend` takes a `GraphCore`, so it also reads a graph from `createGraph` (headless skill). Destroying the legend empties its two states.

Without a `hidden` state, filter the data yourself from the ids switched off:

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'
import { createLegend } from '@bruno00o/graph/legend'

type Item = { id: string; group: string }
type Link = { id: string; from: string; to: string }

const items: Item[] = []
const links: Link[] = []

const define = (shown: readonly Item[]) =>
  defineGraph({
    marks: [edges(links, { source: 'from', target: 'to' }), nodes(shown, { color: 'group' })],
  })

const graph = mountGraph(document.body, { definition: define(items), ariaLabel: 'Sample graph' })
const legend = createLegend(graph)

let filtered = legend.store.state.off
legend.store.subscribe(() => {
  const { color, off } = legend.store.state
  if (off === filtered) return
  filtered = off
  const categories = color?.type === 'categories' ? color.items : []
  const hidden = new Set(categories.filter((item) => item.off).map((item) => item.value))
  graph.update({ definition: define(items.filter((item) => !hidden.has(item.group))) })
})
```

In React, use `<Legend>`, or `useLegend` to draw it with your components:

```tsx
import { defineGraph, edges, nodes } from '@bruno00o/graph'
import { Graph, Legend, Minimap, useLegend } from '@bruno00o/graph/react'

type Item = { id: string; name: string; group: string }
type Link = { id: string; from: string; to: string }

const items: Item[] = []
const links: Link[] = []
const definition = defineGraph({
  marks: [edges(links, { source: 'from', target: 'to' }), nodes(items, { color: 'group' })],
  states: { match: { outline: 'var(--graph-accent)' } },
})

function Swatches() {
  const { state, legend } = useLegend({ highlight: 'match' })
  if (state.color?.type !== 'categories') return null
  return state.color.items.map((item) => (
    <button key={item.id} type="button" onClick={() => legend?.toggle(item.id)}>
      {String(item.value)}
    </button>
  ))
}

export function Chart() {
  return (
    <Graph definition={definition} ariaLabel="Sample graph" style={{ height: 480 }}>
      <Minimap corner="bottomLeft" />
      <Legend titles={{ color: 'Group' }} highlight="match" />
      <Swatches />
    </Graph>
  )
}
```

### Lens

A circle that draws the graph under it at a higher zoom, without moving the view. Labels too small for the view appear in it, and picking inside it hits what it shows.

- Turn it on with `interaction: { lens: true }` or `{ lens: { radius, zoom, key } }`: it shows under the pointer while `key` is held (`'Alt'` by default, `null` for code only). `radius` is 120 screen pixels, `zoom` multiplies the view zoom by 3. The wheel over it changes its magnification.
- `graph.lens.set(input)` works with or without that option; fields left out keep their value, and `null` hides it. `at` is a point in screen pixels of the graph element (drag it by its empty inside), `'pointer'`, or `'focus'` (the keyboard-focused node). A bad number throws a `RangeError`.
- `graph.lens.get()` returns the shown lens or `null`, `lens.toWorld(point)` converts a point through it, and `lenschange` tells each change.
- On a touch screen, show it from a button of your application.

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; name: string }
const items: Item[] = []

const definition = defineGraph({
  marks: [nodes(items, { label: 'name' })],
  interaction: { lens: { radius: 140, zoom: 4, key: 'Alt' } },
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Sample graph' })

graph.lens.set({ at: { x: 200, y: 160 } })
graph.lens.set({ at: 'pointer', zoom: 5 })
graph.lens.set({ at: 'focus' })
graph.on('lenschange', ({ lens }) => console.log(lens?.zoom ?? 'hidden'))
graph.lens.set(null)
```

### Anchored HTML

`graph.anchors.set(element, options)` pins an HTML element to the graph, which places it every frame. It returns a function that removes the element, as `graph.anchors.remove(element)` does. Calling `set` again on the same element changes its options.

Give exactly one target:

| Option | Follows |
| --- | --- |
| `node` | A node, by key |
| `nodes` | The bounding box of several nodes, missing keys skipped |
| `state` | The bounding box of the nodes in a state, such as the selection |
| `edge` | The anchor of the edge label, halfway along the visible line |
| `point` | A point in world units |

- `when` (a state name) shows the element only while its node or edge is in that state, such as `'hovered'`: a tooltip. States named by `when` or `state` must be declared or built in, otherwise `set` throws.
- `side` is `'top'`, `'right'`, `'bottom'`, `'left'` or `'center'` (default); `align` is `'start'`, `'center'` or `'end'` along that side; `offset` is a `{ x, y }` shift in screen pixels; `scale: true` makes the element grow with the zoom.
- The graph element clips what overflows it. `keepInside: true` moves the element to the opposite side when its side lacks room, then slides it to stay in the frame. Its wrapper carries the side taken in `data-side`, for a CSS arrow.
- Pointer events go through to the graph unless `interactive: true`, for buttons and menus. The wheel still zooms the graph, unless the element under it scrolls or its content called `preventDefault`.
- The element is hidden while its target is gone or off screen, and until the frame after the first `set` places it. A hidden element cannot take the focus, so focus a menu in a `requestAnimationFrame`.

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; name: string }
const items: Item[] = []

const definition = defineGraph({ marks: [nodes(items, { label: 'name' })] })
const graph = mountGraph(document.body, { definition, ariaLabel: 'Sample graph' })

const tooltip = document.createElement('div')
graph.on('pointerenter', ({ target }) => {
  if (target.kind !== 'node') return
  tooltip.textContent = String(target.key)
  graph.anchors.set(tooltip, { node: target.key, side: 'right', when: 'hovered' })
})

const menu = document.createElement('div')
graph.on('contextmenu', ({ target, world, originalEvent }) => {
  originalEvent.preventDefault()
  const at = target?.kind === 'node' ? { node: target.key } : { point: world }
  graph.anchors.set(menu, { ...at, side: 'right', align: 'start', interactive: true })
})
```

One element serves every hover, since `when` hides it once the pointer leaves. In React, use `<Anchor>` (react skill).

### Previews of folded groups

To show what a folded group holds without unfolding it, `subgraphOf(graph, keys)` reads its nodes, the edges between them and the nodes around, and `createHoverPreview` (`useHoverPreview` in React) shows your element, usually a small second graph, next to the group under the pointer. Read [references/previews.md](references/previews.md) before building one.

### Hulls

A hull is drawn under edges and nodes around a set of nodes, and follows them:

- `hull({ nodes: ['a', 'b'] })` for a list of keys;
- `hull({ nodes: people })` for a mark, or with `by: 'group'` for one hull per value;
- `hull({ state: 'flagged' })` for the nodes in a state.

List them in `hulls` of the definition. Options, labels and an example: [references/hulls.md](references/hulls.md). For an area with geometry of its own use `shapes()` (shapes skill); for structure the reader folds, use group containers (groups skill).

### Background grid

`background: { grid: 'lines' | 'dots', spacing, color, majorColor }` draws a grid under everything, that follows pan and zoom. Lines fall on multiples of `spacing` (16) times a power of 4 chosen by the zoom, and every fourth is darker. `adaptive: false` keeps one level at `spacing`, which fades out when denser than about 8 pixels.

### Devtools panel

`graphDevtoolsPlugin()` adds a Graph panel to TanStack Devtools: frame timings, counts, labels drawn, data issues, selection, states, layout runs, and how each graph draws (surface, suspended or lost context, GPU or software, pixel ratio). It measures nothing until it is open. Times are main-thread times, not GPU times.

```ts
import { graphDevtoolsPlugin } from '@bruno00o/graph/devtools'
import { TanStackDevtoolsCore } from '@tanstack/devtools'

const devtools = new TanStackDevtoolsCore({ plugins: [graphDevtoolsPlugin()] })
devtools.mount(document.body.appendChild(document.createElement('div')))
```

```tsx
import { graphDevtoolsPlugin } from '@bruno00o/graph/devtools/react'
import { TanStackDevtools } from '@tanstack/react-devtools'

const plugins = [graphDevtoolsPlugin()]

export function Devtools() {
  return <TanStackDevtools plugins={plugins} />
}
```

- Install `@tanstack/devtools` (vanilla) or `@tanstack/devtools-utils` (React entry), optional peers. Create the plugin once, outside the render.
- Without the shell, `GraphDevtoolsPanel` (React) or `new GraphDevtoolsCore().mount(element, { theme })` renders the panel anywhere.
- `messages` replaces its texts: pass only the ones to change ([list](https://bruno00o.github.io/graph/docs/api/devtools)).

To reach the graphs of a page without the devtools (a test harness, an error reporter), `watchGraphs({ added, removed })` from the main entry calls `added` for each graph alive and each new one, `removed` when its `destroy` starts, and returns a function that stops. It does not see the graphs of another copy of the package.

## Common Mistakes

### HIGH A minimap or a lens on a map

The map owns the camera: the minimap stays empty, with a development warning, and `graph.lens.set` shows nothing. Leave them out of a graph that only lives on a map (`mountMapGraph`, `<MapGraph>`).

### HIGH A legend state that the definition does not declare

`highlight` and `hidden` name free states. A name missing from `states` does not compile on a typed graph, and throws an `Error` otherwise.

```ts expect-error=TS2322
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'
import { createLegend } from '@bruno00o/graph/legend'

type Item = { id: string; group: string }
const items: Item[] = []

const definition = defineGraph({
  marks: [nodes(items, { color: 'group' })],
  states: { faded: { opacity: 0.1 } },
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Sample graph' })

createLegend(graph, { highlight: 'match' })
```

### HIGH A `hidden` legend state that does not hide

With only `opacity`, the state fades the elements of an off item. Add `hide: true` to filter the graph.

### HIGH A hull made from another mark object

`hull({ nodes: people })` matches the mark object listed in `marks`. A second `nodes(items, ...)` call, or a mark rebuilt in a React render while the hull keeps the old one, encloses nothing. Keep one constant for both. A hull around a state needs that state declared:

```ts expect-error=TS2322
import { defineGraph, hull, nodes } from '@bruno00o/graph'

type Item = { id: string }
const items: Item[] = []

defineGraph({
  marks: [nodes(items)],
  hulls: [hull({ state: 'flagged' })],
})
```

### MEDIUM A function as the text of a hull without `by`

The function reads the group of a hull made with `by`. Without `by` the types refuse it (`TS2769`), and no label is drawn. Give a string, or add `by`.

### MEDIUM `when` on a point or a state anchor

A `point` anchor shows whenever the point is on screen, and a `state` anchor while the state has nodes: neither takes `when`.

```ts expect-error=TS2345
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
const items: Item[] = []

const graph = mountGraph(document.body, {
  definition: defineGraph({ marks: [nodes(items)] }),
  ariaLabel: 'Sample graph',
})

graph.anchors.set(document.createElement('div'), { point: { x: 0, y: 0 }, when: 'hovered' })
```

### MEDIUM Expecting anchored HTML in an export

Exports leave out anchors, the lens and the minimap. Hulls and the background grid are drawn.

### MEDIUM A minimap with `corner: null` that is never placed

It is not added to the page: append `minimap.element` yourself. In React, `<Minimap corner={null} />` renders it where it stands.

### MEDIUM Assuming that a listed category has elements

A category can have counts of zero. Code that takes the first category or divides by a count must test the counts, or pass `empty: 'hide'`.

```ts
import type { GraphInstance } from '@bruno00o/graph'
import { createLegend } from '@bruno00o/graph/legend'

declare const graph: GraphInstance
const legend = createLegend(graph, { empty: 'hide' })
const { color } = legend.store.state
const drawn = color?.type === 'categories' ? color.items.filter((item) => item.nodes + item.edges > 0) : []
```

### MEDIUM A switch over legend looks without `case 'shapes'`

With a shape mark in a typed graph, `looks` holds `kind: 'shapes'` too, so an exhaustive `switch (look.kind)` no longer compiles without `case 'shapes'`. Without typed marks the types leave them out while the store holds them: compare `kind` with `'shapes'` first.

```ts expect-error=TS2322
import { defineGraph, edges, mountGraph, nodes, type ShapeGeometry } from '@bruno00o/graph'
import { createLegend } from '@bruno00o/graph/legend'
import { shapes } from '@bruno00o/graph/shapes'

type Item = { id: string; group: string }
type Link = { id: string; from: string; to: string }
type Zone = { id: string; kind: string; geometry: ShapeGeometry }
declare const items: Item[]
declare const links: Link[]
declare const zones: Zone[]
const definition = defineGraph({
  marks: [
    shapes(zones, { name: 'zones', color: 'kind' }),
    edges(links, { source: 'from', target: 'to' }),
    nodes(items, { color: 'group' }),
  ],
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Zones and items' })
const legend = createLegend(graph)

for (const look of legend.store.state.looks) {
  switch (look.kind) {
    case 'nodes':
      console.log(look.shape)
      break
    case 'edges':
      console.log(look.dash)
      break
    default: {
      const unknown: never = look
      console.log(unknown)
    }
  }
}
```

### MEDIUM Reading a subgraph during a React render

`subgraphOf` applies pending changes, which updates the store of the graph, and React warns. Read it in a layout effect or a store subscriber, and keep the result in state.

### MEDIUM A `suspended` prop on the graph inside a preview

The preview suspends and resumes the inner graph itself. A `suspended` prop on it fights the preview, which stays empty or awake. Pass the graph by `inner`, with `keepFrame: false` so that an opening never shows the previous group.

### MEDIUM The lens that never shows

`interaction.lens` is off by default, and its key does nothing while a text field has the focus.

### MEDIUM Panel messages created in render

A new `messages` object passed to `GraphDevtoolsPanel` mounts the panel again at every render. Hoist it, as with the plugin.

## Completion

The task is done when:

- each companion is created once, from a mounted graph;
- the minimap and the lens are left out of graphs that only live on a map;
- the states named by the legend, hulls and anchors are declared, and `hidden` has `hide: true` when it must filter;
- colors set by rules are explained by legend `entries`, declared outside render;
- hulls use the mark constants listed in `marks`;
- anchored HTML is `interactive` only for buttons and menus;
- `tsc` accepts the code with no cast.

## References

Every page has a Markdown version: add `.md` to its URL.

- Guides: [Minimap and legend](https://bruno00o.github.io/graph/docs/minimap-and-legend), [Lens](https://bruno00o.github.io/graph/docs/lens), [Drawing layers](https://bruno00o.github.io/graph/docs/drawing-layers), [Previews](https://bruno00o.github.io/graph/docs/previews), [TanStack Devtools](https://bruno00o.github.io/graph/docs/devtools)
- API: [mountMinimap](https://bruno00o.github.io/graph/docs/api/minimap), [createLegend and mountLegend](https://bruno00o.github.io/graph/docs/api/legend), [hull](https://bruno00o.github.io/graph/docs/api/hull), [Devtools](https://bruno00o.github.io/graph/docs/api/devtools), [Anchor](https://bruno00o.github.io/graph/docs/api/anchor), [preview](https://bruno00o.github.io/graph/docs/api/preview), [useHoverPreview](https://bruno00o.github.io/graph/docs/api/use-hover-preview)
- Examples: [minimap options](https://bruno00o.github.io/graph/examples/minimap-options), [minimap and legend](https://bruno00o.github.io/graph/examples/minimap-and-legend), [legend of your own](https://bruno00o.github.io/graph/examples/custom-legend), [lens](https://bruno00o.github.io/graph/examples/lens), [context menu](https://bruno00o.github.io/graph/examples/context-menu), [path costs](https://bruno00o.github.io/graph/examples/weighted-path), [drawing layers](https://bruno00o.github.io/graph/examples/drawing-layers), [backgrounds](https://bruno00o.github.io/graph/examples/backgrounds), [devtools](https://bruno00o.github.io/graph/examples/devtools)
