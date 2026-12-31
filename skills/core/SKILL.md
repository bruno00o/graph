---
name: core
description: >
  Use when drawing nodes and edges in the browser with @bruno00o/graph, with or
  without a framework: turning arrays of items and links into a graph with
  defineGraph, nodes() and edges(), mounting it with mountGraph, mapping fields to
  color, size and labels, typing the data so events and targets are typed,
  highlighting or fading sets of nodes with states, reacting to clicks and
  selection, replacing the data, finding why a graph stays blank, misses edges
  or does not update, waiting until layouts and animations are done with
  settled, and keeping many graphs on one page under the WebGL context limit.
  Load it before any other skill of this package; React apps load the react
  skill after it.
metadata:
  purpose: >
    The setup every task with @bruno00o/graph builds on: data and keys, marks and
    their channels, the definition, mounting, the instance API, states, events,
    data updates and data problems, with the mistakes that leave a graph blank,
    stale or untyped.
  type: core
  library: '@bruno00o/graph'
sources:
  - src/index.ts
  - src/define-graph.ts
  - src/marks.ts
  - src/types.ts
  - src/core/raw.ts
  - src/core/issues.ts
  - src/core/source-table.ts
  - src/core/looks.ts
  - src/core/live-source.ts
  - src/host/data-status.ts
  - src/host/data-reads.ts
  - src/host/graph-instance.ts
  - src/host/graph-core.ts
  - src/host/events.ts
  - src/watch-graphs.ts
  - docs/content/docs/(guide)/installation.mdx
  - docs/content/docs/(guide)/quick-start.mdx
  - docs/content/docs/(guide)/data.mdx
  - docs/content/docs/(guide)/states.mdx
  - docs/content/docs/(guide)/looks.mdx
  - docs/content/docs/(guide)/typescript.mdx
  - docs/content/docs/(guide)/vanilla.mdx
  - docs/content/docs/api/define-graph.mdx
  - docs/content/docs/api/mount-graph.mdx
  - docs/content/docs/api/graph-instance.mdx
  - docs/content/docs/api/graph-core.mdx
  - docs/content/docs/api/events.mdx
  - docs/content/docs/(guide)/browser-support.mdx
  - src/host/render-host.ts
---

# Draw a graph with @bruno00o/graph

A graph is a frozen definition (`defineGraph`) made of marks: `nodes()`, `edges()`, and `shapes()` for free areas and lines (shapes skill). `mountGraph` draws it into an element and returns the instance, which drives everything at run time: view, selection, states, positions, events, updates.

- A mounted graph needs a browser with WebGL2. Without WebGL2 it mounts, draws nothing and reads `drawable: false` in its store ([references/rendering.md](references/rendering.md)).
- `createGraph` from `@bruno00o/graph/headless` makes the same graph without a page (headless skill). It returns a `GraphCore`; `GraphInstance` extends it with `element`, `focus`, `anchors`, `lens`, `drawsOnMap`, `drawn`, `suspend` and `resume`.
- Type a helper `GraphCore` when it uses none of those: it then takes both, as `createLegend`, `createTimeline`, `exportPng`, `exportSvg`, `exportDrawio` and `exportVsdx` do.

## Setup

1. Install the package. It ships ES modules only, with its types.

   ```sh
   npm install @bruno00o/graph
   ```

2. Import the theme once, beside your global styles. Without it every color falls back to its light value. TypeScript checks this side-effect import against CSS module types: bundlers declare them (`vite/client`), otherwise add `declare module '*.css'` to a `.d.ts` file.

   ```ts no-check
   import '@bruno00o/graph/theme.css'
   ```

3. Give the container a size. The graph fills its container and never sizes or styles it.

   ```css
   #graph {
     height: 480px;
   }
   ```

4. Define the marks, mount with an `ariaLabel` (required: it names the graph for assistive technologies), and keep the instance.

   ```ts
   import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

   type Item = { id: string; label: string; group: string; weight: number }
   type Link = { id: string; from: string; to: string }

   const items: Item[] = [
     { id: 'n1', label: 'Node 1', group: 'A', weight: 4 },
     { id: 'n2', label: 'Node 2', group: 'A', weight: 2 },
     { id: 'n3', label: 'Node 3', group: 'B', weight: 7 },
   ]
   const links: Link[] = [
     { id: 'e1', from: 'n1', to: 'n2' },
     { id: 'e2', from: 'n1', to: 'n3' },
   ]

   const definition = defineGraph({
     marks: [
       edges(links, { source: 'from', target: 'to', arrow: 'target' }),
       nodes(items, { color: 'group', size: 'weight', label: 'label' }),
     ],
     states: { muted: { opacity: 0.2, label: false } },
   })

   const container = document.querySelector<HTMLElement>('#graph')
   if (!container) throw new Error('No #graph element')
   const graph = mountGraph(container, { definition, ariaLabel: 'Sample graph' })

   graph.on('click', ({ target }) => {
     if (target?.kind !== 'node') return graph.states.clear('muted')
     const near = new Set([target.key, ...graph.neighbors(target.key)])
     graph.states.set('muted', { nodes: items.map((item) => item.id).filter((id) => !near.has(id)) })
   })
   ```

The result: nodes colored by group and sized by weight, edges with arrows, the view fitted to the nodes with a 32 pixel margin.

- Marks draw in order, so edges listed first sit under the nodes.
- Pan, zoom, drag, click selection and keyboard navigation work without options.
- Nodes without `x` and `y` are placed in a spiral or next to their placed neighbors. For a real layout, pass `layout` to `defineGraph` (layouts skill).
- In React, use `<Graph>` instead of `mountGraph` (react skill).

## Core Patterns

### Key the data

- Nodes are keyed by their `id` field. Without one, the `key` option is required: a field name or a function. Keys are strings or finite numbers, and `1` and `'1'` are different keys.
- Edges are keyed the same way. `source` and `target` take the field holding a node key, or a function.
- Node keys are shared across node marks: when two items share a key, the first one wins, in mark order then data order.
- An edge waits until both of its ends exist, then appears. Waiting edges are not errors: `graph.count().pending` counts them.

```ts
import { edges, nodes } from '@bruno00o/graph'

type Row = { code: number; name: string }
type Pair = { start: number; end: number; kind: string }

const rows: Row[] = [{ code: 1, name: 'One' }, { code: 2, name: 'Two' }]
const pairs: Pair[] = [{ start: 1, end: 2, kind: 'link' }]

const rowMark = nodes(rows, { key: 'code', label: 'name' })
const pairMark = edges(pairs, {
  key: (pair) => `${pair.kind}:${pair.start}:${pair.end}`,
  source: 'start',
  target: 'end',
})
```

### Map fields with channels, set constants with styles

One rule decides how an option reads its value:

- A **channel** (`color`, `size`, `label`, `x`, `y`, edge `width`) takes a field name or a function. The values of `color`, `size` and `width` go through a scale: categories get palette colors, numbers get a size range. Field names are checked against the item type.
- A **style** (`fill`, `stroke`, `opacity`, `shape`, `strokeWidth`, `outline`, edge `dash` and `arrow`) takes a constant or a function, never a field name, and its value is drawn as given. `fill` wins over `color`.
- A number literal (`size: 30`) and a function wrapped in `raw()` skip the scale.

```ts
import { edges, nodes, raw } from '@bruno00o/graph'

type Item = { id: string; label: string; group: string; weight: number; hex: string }
type Link = { id: string; from: string; to: string; strength: number }

const items: Item[] = []
const links: Link[] = []

const itemMark = nodes(items, {
  color: raw((item) => item.hex),
  size: 'weight',
  shape: 'diamond',
  opacity: (item) => (item.weight > 2 ? 1 : 0.5),
  label: 'label',
})
const linkMark = edges(links, { source: 'from', target: 'to', width: 'strength', stroke: '#888' })
```

Colors are CSS strings, resolved by the browser: hex, `var(--graph-cat-3)`, `color-mix(...)`. A CSS variable follows the light and dark theme.

### Name marks to tell their items apart

Give each mark a `name` when two marks of one kind exist. Targets carry it in `mark`, and comparing it narrows `datum` to that mark's item type. Type the arrays, not the call: `nodes<Item>(...)` stops the inference of `name`.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; label: string }
type Team = { id: string; title: string }
type Link = { id: string; from: string; to: string }
const items: Item[] = []
const teams: Team[] = []
const links: Link[] = []

const definition = defineGraph({
  marks: [
    edges(links, { source: 'from', target: 'to' }),
    nodes(items, { name: 'item', label: 'label' }),
    nodes(teams, { name: 'team', label: 'title', shape: 'square' }),
  ],
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Items and teams' })

graph.on('click', ({ target }) => {
  if (target?.kind !== 'node') return
  if (target.mark === 'item') console.log(target.datum.label)
  if (target.mark === 'team') console.log(target.datum.title)
})
```

### Style sets of elements with states

Declare states in the definition, then set their members by key at run time. State names become types: a misspelled name does not compile.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; label: string }
type Link = { id: string; from: string; to: string }

const items: Item[] = []
const links: Link[] = []

const definition = defineGraph({
  marks: [edges(links, { source: 'from', target: 'to' }), nodes(items, { label: 'label' })],
  states: {
    near: { outline: 'var(--graph-accent)', others: { opacity: 0.2, label: false } },
    pinned: { outline: 'var(--graph-ink)', outlineWidth: 3 },
    selected: { stroke: 'var(--graph-cat-1)' },
  },
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Sample graph' })

graph.states.set('near', { nodes: ['n1', ...graph.neighbors('n1')] })
graph.states.add('pinned', { nodes: ['n2'] })
graph.states.remove('pinned', { nodes: ['n2'] })
graph.states.clear('near')
graph.selection.set({ nodes: ['n3'] })
graph.selection.clear()
```

- Style properties: `opacity`, `fill`, `stroke`, `strokeWidth`, `outline`, `outlineWidth`, `halo`, `label` (`true`, `false` or `'always'`), `labelColor`, `flow`, `dash` (edges and shapes: `'solid'`, `'dashed'` or `'dotted'`), `raise`, `hide`, `partial` (edges of a free state) and `others`, the style of every element outside a state that has members. The interaction skill covers `others`, `raise`, `hide` and `halo`; the styling skill `partial`.
- `selected`, `hovered` and `focused` are built in. Declaring one restyles it; their members change through `graph.selection` and user input, not `graph.states`.
- When several states set one property, the first wins: `selected`, `hovered`, `focused`, then your states in declaration order.
- A key may join a state before its element exists; the element takes the style when it arrives.
- A state and the selection hold lists of `nodes` and `edges` keys, and of `shapes` when the definition has a shape mark.

### Restyle elements by key with looks

A state gives one style to all its members. For a value per element that follows data outside the items (a measure on a few edges, the nodes still loading), use a look:

- Declare the names in priority order, `looks: ['loading', 'changed']` in `defineGraph`.
- Call `graph.looks.set(name, { nodes, edges })` with a `Map` from key to look, or `{ keys, look }` where `look` may be a function of the item. `clear(name?)`, `get(name)` and `has(name, element)` complete it.
- Looks hold plain values, drawn over the mark and under the states. Only the elements whose look changes are written again, and no scale moves.

Read [references/looks.md](references/looks.md) before using them: types, priority, groups, merged edges and costs.

### Listen to events

`graph.on(name, handler, { signal })` returns a function that unsubscribes. Payloads are typed from the marks.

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
const controller = new AbortController()
graph.on('selectionchange', ({ selection }) => console.log(selection.nodes), { signal: controller.signal })
const stop = graph.on('pointerenter', ({ target }) => {
  if (target.kind === 'edge') console.log(target.datum.from, target.endpoints)
})
stop()
controller.abort()
```

Events: `click`, `doubleclick`, `contextmenu`, `pointermove`, `pointerenter`, `pointerleave`, `dragstart`, `drag`, `dragend`, `positionchange`, `selectionchange`, `focuschange`, `foldchange`, `mergechange`, `viewchange`, `surfacechange`, `suspendchange`, `timechange`, `layerchange`, `lenschange`, `issueschange`, `countchange`, `zoomhint`, `layoutstart`, `layoutend`, `loadingchange`.

- A target is a node or an edge, plus `kind: 'shape'` when the definition has a shape mark. An untyped `GraphInstance` (a helper that takes the instance) may see all three kinds: narrow on `target.kind` before reading `endpoints` or `datum`.
- For a status line, listen to `countchange` (`{ count }`) instead of calling `count()` on every frame. It fires at most once per frame, when the counts differ from the last ones reported, whatever changed them (data, folding, zoom, time, layers, `hide`). It stays silent when a filter replaces elements by as many others, so refresh a list drawn from `graph.shown()` after that filter too. Counting is spaced out on large graphs, and the last change is always reported. A listener added late reads `graph.count()` once when it subscribes.

### Replace the data

Build a new array with new objects for the items that changed, build a new definition, and pass it to `update`. Positions, view, selection and states stay. Items kept as the same objects are not rewritten, so keep unchanged items as they are.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; label: string }
type Link = { id: string; from: string; to: string }

const linkOptions = { source: 'from', target: 'to' } as const
const itemOptions = { label: (item: Item) => item.label.toUpperCase() }

let items: Item[] = [{ id: 'n1', label: 'One' }]
let links: Link[] = []

const define = () =>
  defineGraph({ marks: [edges(links, linkOptions), nodes(items, itemOptions)] })

const graph = mountGraph(document.body, { definition: define(), ariaLabel: 'Sample graph' })

items = [...items.map((item) => (item.id === 'n1' ? { ...item, label: 'First' } : item)), { id: 'n2', label: 'Two' }]
links = [...links, { id: 'e1', from: 'n1', to: 'n2' }]
graph.update({ definition: define() })
```

- Options are compared by content, so a rebuilt definition with equal options rewrites nothing. Functions compare by identity: declare them once, as `itemOptions` does, or each update restyles every item of the mark.
- When a function of a mark reads something besides its item, call `graph.refresh({ nodes: [key] })` (`edges` and `shapes` too) to have it read again.
- Data that streams its changes (a TanStack DB collection) needs no `update` (tanstack-db skill).

### Read the instance

State:

- `graph.store.get()` and `graph.store.subscribe(listener)`, a read-only TanStack Store: view, size, `hovered`, `focused`, `selection`, members of every state, layout status, `positionsVersion`, `surface` (`'canvas'` or `'map'`).
- `graph.count()` counts the data and, in `shown`, what is drawn. `graph.shown()` lists the drawn keys and `graph.isShown({ kind: 'node', key })` asks about one element. A folded group gives its own key, not those of the nodes it hides; a merged edge gives each of its edges (those in the time window with `aggregateMembers: 'window'`).
- `graph.neighbors(key)`, `graph.edgesOf(key)`, `graph.endpoints(edgeKey)`, `graph.datumOf({ kind: 'node', key })`, `graph.pick({ x, y })` (screen pixels).
- With a `history` on the mark (time skill), `datumOf`, event targets and option functions get a copy of the item with the values at the moment read, so do not compare items by identity across moments.

Positions:

- They are not in the store: read `graph.positions.get(key)` when `positionsVersion` changes.
- `graph.positions.set([[key, { x, y }]])` moves nodes. `graph.positions.reset(keys?)` puts dragged or set nodes back where their data places them; a node whose data gives no position stays.
- `initialPositions` at mount restores a snapshot without a layout run (layouts skill).
- Nodes that the data places at the very same point overlap: `spread` in `defineGraph` moves them apart on screen (map skill).

Actions:

- `graph.layout.run(layout?, options)` lays nodes out; `graph.layout.compute(layout?, options)` computes positions without moving anything (layouts skill).
- `graph.view.fit({ nodes: [key], duration: 400 })`, `graph.view.set(view)`, `graph.view.zoomBy(2)` (view skill).
- `graph.update({ surface })` moves the graph between its canvas and a map (map skill).
- `watchGraphs({ added, removed })` follows every graph of the page, those already alive included, and returns a function that stops (tools skill).

Three promises to wait on:

| Wait for | Call | Notes |
| --- | --- | --- |
| The next frame on screen | `await graph.drawn()` | Says nothing about data. Waits for `resume` while the graph is suspended. |
| The rows of live sources | `await graph.loaded()` | Resolves also after a failed load. A layout may still run. |
| No work left | `await graph.settled()` | Data applied, layouts, animations, edge paths, shape fills and hulls done. Await `drawn()` after it for the picture. A graph without a page needs it before any export or read of positions. |

`loaded()` and `settled()` reject once the graph is destroyed.

### Check the data

The graph does not throw on bad data: it draws around each problem and lists it. `graph.issues()` returns the problems present at that moment, `issueschange` fires when they change, and development builds log a warning when new ones come. `issues()`, `count()` and `shown()` apply pending changes first, so they are current right after `update` and inside any event handler.

Issue types: `missing-key`, `duplicate-key`, `missing-parent`, `parent-cycle`, `missing-carrier`, and `invalid-shape` for a shape whose geometry cannot be read. A typed graph has the shape issues only when it has a shape mark. The plain `GraphIssue` of an untyped instance always includes them, so an exhaustive `switch (issue.type)` there needs a `case 'invalid-shape'`.

An option function that throws on an item, such as `(item) => item.stats.weight` on a row without `stats`, counts as `undefined` for that item: a default style, a node placed like one without `x` and `y`, an edge that waits when it is `source` or `target`, a node laid out last when it is the `order` or `rank` of a layout. The other rows are drawn, and the error is reported once per function and batch through `reportError`, or with `console.error` in Node, Deno and Bun, so it never stops a server. Only a `key` function throws to the caller.

An option that no factory knows, or put one level too deep, is ignored: in development the console names it (`graph: nodes() ignores label.units. Put units next to label, in the options of nodes().`). TypeScript misses it when the options come from a variable or a spread, so read the console after a change.

### Know when live data has loaded

A live source (a TanStack DB collection, a live query, `subset`, the sources of `createExploration`) may deliver its rows over time. The graph follows its loading with nothing to configure; array data is always loaded.

- `graph.store.get().data` is `{ loading, failed }`, and `loadingchange` fires when either changes. `failed` lists the sources whose load failed: a failed load is not an issue, and the graph keeps drawing what the source delivered.
- The first automatic layout and the automatic fits wait until every source has loaded or failed, for at most 10 seconds from the first nodes, so a collection that syncs in batches is laid out once. An explicit `graph.layout.run()` or `graph.view.fit()` does not wait.
- Set `waitForData: false` when a source never reports ready (a stream that stays open) or when a first picture matters more than a complete layout.
- The graph draws no loading indicator. Read [references/live-data.md](references/live-data.md) for an overlay, the values of `waitForData`, and the `status` that a live source of your own reports.

### Many graphs on a page

Chrome and Safari keep at most 16 WebGL contexts per page, one per graph, and take the oldest away past that. Call `graph.suspend()` on a graph out of sight and `graph.resume()` when it comes back: it frees the context behind a copy of the last frame and keeps everything else. Mount the graphs that start out of sight with `suspended: true`. The recipe with an `IntersectionObserver`, and the `pixelRatio` option for sharper or cheaper frames, are in [references/rendering.md](references/rendering.md).

### Destroy

`graph.destroy()` removes the element, its listeners and its GPU resources. Or pass a `signal` to `mountGraph` and abort it. After `destroy`, reads return the last state and actions do nothing.

## Common Mistakes

### HIGH Changing the data array or its items in place

The graph does not read the same mark object twice, and an item that is the same object as before counts as unchanged. A `push` or an assignment to a field changes nothing on screen:

```ts no-check
items.push({ id: 'n4', label: 'Node 4' })
items[0].label = 'Renamed'
graph.update({ definition })
```

Build new objects and a new definition instead, as in [Replace the data](#replace-the-data).

Source: [Update the data](https://bruno00o.github.io/graph/docs/data#update-the-data).

### HIGH Passing a constant color to a channel

`color` is a channel, so a CSS color there does not compile, and a function returning CSS colors draws palette colors, one per distinct value.

```ts expect-error=TS2769
import { nodes } from '@bruno00o/graph'

type Item = { id: string; group: string }
const items: Item[] = []

nodes(items, { color: 'tomato' })
```

Use the style `fill` (`stroke` on edges) for a constant or a per-item color, or `raw()` to keep `color` without a scale:

```ts
import { nodes, raw } from '@bruno00o/graph'

type Item = { id: string; group: string; hex: string }
const items: Item[] = []

const constant = nodes(items, { fill: 'tomato' })
const perItem = nodes(items, { color: raw((item) => item.hex) })
```

Source: [Channels and styles](https://bruno00o.github.io/graph/docs/marks#channels-and-styles).

### HIGH Laying out or fitting before the live data has loaded

A `layout.run()` or `view.fit()` written right after mounting sees the first batch only: `await graph.loaded()` first. `await graph.drawn()` does not help, since it resolves after one frame, loaded or not. The automatic layout and fit already wait, so add your own only when you turned `waitForData` off.

### HIGH A container without a height

A container with no height (an empty `div`, a flex child that does not stretch) draws nothing, since the graph never sets its own size. Development builds warn once when the container measures 0 pixels. Give it a height in CSS before mounting.

### MEDIUM Changing the selection through states

`selected`, `hovered` and `focused` are excluded from `graph.states`, and a state name not declared in the definition does not compile. Use `graph.selection.set({ nodes: ['n1'] })` for the selection, and declare every free state in `states`.

### MEDIUM Writing the item type on the call

`nodes<Item>(items, { name: 'item' })` stops TypeScript from inferring the literal `name`: targets report `mark` as `string | undefined` and comparing it no longer narrows `datum`. Type the array (`const items: Item[]`) and let the call infer.

### MEDIUM New option functions on every update

A `label: (item) => item.name` written inside the code that rebuilds the definition is a new function each time, so every item of its mark is restyled on each update. Declare such functions once, outside that code.

### MEDIUM A function that reads data outside the item

A `label` that looks a name up in a `Map` of your own is not called again when the `Map` changes, because the item is the same object. Tell the graph which elements to read again or, for a style that follows such data, set a look ([references/looks.md](references/looks.md)).

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
const names = new Map<string, string>()
const items: Item[] = [{ id: 'n1' }]

const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [nodes(items, { label: (item) => names.get(item.id) ?? item.id })],
  }),
  ariaLabel: 'Sample graph',
})

names.set('n1', 'Renamed')
graph.refresh({ nodes: ['n1'] })
```

### MEDIUM Destroying and mounting graphs again to save contexts

Mounting a graph again loses its view, selection and positions, runs its layout again and takes several times longer than `resume`. Keep the instance and call `graph.suspend()` and `graph.resume()` (the `suspended` prop in React).

### MEDIUM Treating a waiting edge as a bug

An edge whose `source` or `target` names no node is neither dropped nor reported: it waits for that node. When edges are missing on screen, compare `graph.count().edges` with `graph.count().pending`, and check that the key types match.

## Completion

The task is done when:

- the container has a non-zero size and the nodes are visible after `await graph.drawn()`;
- `graph.issues()` is empty, or holds only problems you expect;
- `graph.count()` gives the expected `nodes` and `edges`, and `pending` is 0 unless edges wait on purpose;
- `tsc` accepts the code with no `any` or cast on targets, events and state names;
- data changes go through new arrays and `graph.update`, or through a live source;
- every mounted graph is destroyed, or its `signal` aborted, when its page or component goes away.

## References

Every page has a Markdown version: add `.md` to its URL. The site documents the latest release.

- [Quick start](https://bruno00o.github.io/graph/docs/quick-start), [Installation](https://bruno00o.github.io/graph/docs/installation)
- [Data and live sources](https://bruno00o.github.io/graph/docs/data), [Marks and channels](https://bruno00o.github.io/graph/docs/marks), [States](https://bruno00o.github.io/graph/docs/states), [TypeScript](https://bruno00o.github.io/graph/docs/typescript), [Vanilla](https://bruno00o.github.io/graph/docs/vanilla)
- API: [defineGraph](https://bruno00o.github.io/graph/docs/api/define-graph), [nodes](https://bruno00o.github.io/graph/docs/api/nodes), [edges](https://bruno00o.github.io/graph/docs/api/edges), [mountGraph](https://bruno00o.github.io/graph/docs/api/mount-graph), [GraphInstance](https://bruno00o.github.io/graph/docs/api/graph-instance), [Events](https://bruno00o.github.io/graph/docs/api/events)
- Layouts, groups, shapes, edge drawing, maps, time, exports and integrations have their own skills in this package: run `intent list` to see them.
