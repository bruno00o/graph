<div align="center">
<a href="https://npmjs.com/package/@bruno00o/graph" target="_parent">
<img alt="npm version" src="https://img.shields.io/npm/v/@bruno00o/graph.svg" />
</a>
<a href="https://npmjs.com/package/@bruno00o/graph" target="_parent">
<img alt="npm downloads" src="https://img.shields.io/npm/dm/@bruno00o/graph.svg" />
</a>
<a href="https://bundlephobia.com/result?p=@bruno00o/graph" target="_parent">
<img alt="bundle size" src="https://badgen.net/bundlephobia/minzip/@bruno00o/graph" />
</a>
<a href="https://github.com/bruno00o/graph/actions/workflows/ci.yml" target="_parent">
<img alt="CI" src="https://github.com/bruno00o/graph/actions/workflows/ci.yml/badge.svg" />
</a>
<a href="./LICENSE" target="_parent">
<img alt="MIT license" src="https://img.shields.io/npm/l/@bruno00o/graph.svg" />
</a>
</div>

# @bruno00o/graph

Framework-agnostic, typed graph visualization rendered with WebGL2.

- [Documentation](https://bruno00o.github.io/graph/docs/)
- [Examples](https://bruno00o.github.io/graph/examples/): more than 130, each with its code
- [Showcase](https://bruno00o.github.io/graph/showcase/): apps built on real public data

> The package follows [semantic versioning](https://bruno00o.github.io/graph/docs/versioning/) on its public API.

## Features

- **Fast**: hundreds of thousands of nodes and a million edges drawn on the GPU, with picking, labels placed where they fit, and a force layout of 80,000 nodes in under a second, computed in a worker.
- **Declarative and typed**: marks map your fields to color, size, labels, arrows and dashes through scales, and events, states and targets carry your own item types, with nothing to cast.
- **Live data**: pass a TanStack DB collection or any source with `subscribeChanges`, and only what changed is drawn again. TanStack Query loads neighborhoods on demand.
- **Structure**: nested groups that fold into one node, merged edges, layers, edge bundling, orthogonal routing with bridges, waypoints, edges drawn along the edges that carry them, and layouts per group (force, layers, tree, grid, rings, radial, geographic).
- **Interaction**: drag, pan, zoom, pinch, lasso, keyboard navigation announced to screen readers, named states resolved on the GPU, a lens, a tilted view that stacks the layers as planes, and a view or a selection your application can control.
- **Time**: elements that exist over one or several periods, values that change in a journal, and a timeline with a histogram and playback.
- **Maps**: nodes, edges and shapes placed by longitude and latitude, drawn inside a MapLibre map, flat or on the globe, and a graph that moves between its canvas and a map.
- **Shapes**: polygons, lines, circles and boxes under the graph, with labels, and an editor to draw and change them, with presence across tabs.
- **Tools**: a legend, a minimap, hulls, HTML anchored to nodes and edges, a background grid, and TanStack Devtools panels.
- **Files and exports**: read GraphML, GEXF, JSON Graph Format, DOT and CSV, write all but DOT, read Cypher results, and export to PNG, SVG, draw.io and Visio.
- **Without a page**: lay out and export a graph in Node or a worker, the same as in the browser.
- **For coding agents**: a Vite plugin and a `graph-agent` command let the agent that writes your app read and drive the graph in development, without screenshots. Skills for TanStack Intent ship with the package.
- Themed with CSS variables, light and dark. A framework-agnostic core with a thin React adapter.

## Install

```sh
pnpm add @bruno00o/graph
```

Each feature has its own entry point, so an app loads only what it imports. Peer dependencies are optional, one per entry point that needs it.

| Entry point                                          | Contents                                                                                 | Peer dependency                                                                            |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `@bruno00o/graph`                                    | `defineGraph`, `nodes`, `edges`, `groups`, `hull`, `mountGraph`, `createPathFinder`      |                                                                                            |
| `@bruno00o/graph/theme.css`                          | Default light and dark theme                                                             |                                                                                            |
| `@bruno00o/graph/react`                              | `<Graph>`, `<Anchor>`, `<Legend>`, `<Minimap>`, `<Timeline>`, `useGraphState` and others | `react` 19, `react-dom` 19                                                                 |
| `@bruno00o/graph/layouts`                            | `layers`, `tree`, `grid`, `rings`, `radial`, `geo`, `placed`                             |                                                                                            |
| `@bruno00o/graph/layouts/force`                      | `force`, on the GPU in a worker, or on the CPU                                           |                                                                                            |
| `@bruno00o/graph/layouts/chains`                     | `chains`, chains between exits laid out as rings                                         |                                                                                            |
| `@bruno00o/graph/bundling`                           | `densityBundling`                                                                        |                                                                                            |
| `@bruno00o/graph/routing`                            | `orthogonalRouting`                                                                      |                                                                                            |
| `@bruno00o/graph/analysis`                           | `components`, `communities`, `cores` and `nodeRank`, to measure the shape of a graph     |                                                                                            |
| `@bruno00o/graph/ways`                               | `ways` and `twoWays`, nodes with two ways out to two exits                               |                                                                                            |
| `@bruno00o/graph/clusters`                           | `zoomClusters`, groups of nodes and merged edges by zoom level                           |                                                                                            |
| `@bruno00o/graph/preview`, `/preview/react`          | `subgraphOf`, `createHoverPreview`, `useHoverPreview`, a group previewed on hover        | `react` 19, `react-dom` 19 for `/preview/react`                                            |
| `@bruno00o/graph/shapes`                             | `shapes`                                                                                 |                                                                                            |
| `@bruno00o/graph/editor`, `/editor/react`            | `createShapeEditor`, `mountShapeEditor`, `applyShapeEdits`, `useShapeEditor`             | `react` 19 for `/editor/react`                                                             |
| `@bruno00o/graph/history`                            | `historyFrom`, values that change over time                                              |                                                                                            |
| `@bruno00o/graph/timeline`                           | `createTimeline`, `mountTimeline`                                                        |                                                                                            |
| `@bruno00o/graph/legend`                             | `createLegend`, `mountLegend`                                                            |                                                                                            |
| `@bruno00o/graph/minimap`                            | `mountMinimap`                                                                           |                                                                                            |
| `@bruno00o/graph/tilt`                               | `stackedLayers`, a tilted view with one plane per layer (experimental)                   |                                                                                            |
| `@bruno00o/graph/map`, `/map/react`                  | `mountMapGraph`, `mapSurface`, `exportMapPng`, `<MapGraph>`, `useMapSurface`             | `maplibre-gl` 6                                                                            |
| `@bruno00o/graph/db`                                 | `subset`, `persistPositions`, `persistShapes`, `showPresence` for TanStack DB            | `@tanstack/db`                                                                             |
| `@bruno00o/graph/query`                              | `createExploration`, neighborhoods loaded with TanStack Query                            | `@tanstack/query-core`                                                                     |
| `@bruno00o/graph/cypher`                             | `cypherGraph`, nodes and edges from a Cypher result                                      |                                                                                            |
| `@bruno00o/graph/formats`                            | Readers and writers of graph files                                                       |                                                                                            |
| `@bruno00o/graph/export`                             | `exportPng`, `exportSvg`, `exportDrawio`, `exportVsdx`                                   |                                                                                            |
| `@bruno00o/graph/headless`                           | `createGraph`, a graph without a page, and `readFont`                                    |                                                                                            |
| `@bruno00o/graph/devtools`, `/devtools/react`        | Graph panel and render timings for TanStack Devtools                                     | `@tanstack/devtools`, plus `@tanstack/devtools-utils` and `react` 19 for `/devtools/react` |
| `@bruno00o/graph/agent`, `/agent/dev`, `/agent/vite` | `createGraphAgent`, its client for the dev server, and the `graphAgent` Vite plugin      | `vite` 7 or 8 for `/agent/vite`                                                            |

## Quick start

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'
import '@bruno00o/graph/theme.css'

type Item = { id: string; label: string; group: string; weight: number }
type Link = { id: string; from: string; to: string }

const items: Item[] = [
  { id: 'a', label: 'Alpha', group: 'one', weight: 3 },
  { id: 'b', label: 'Beta', group: 'two', weight: 1 },
  { id: 'c', label: 'Gamma', group: 'two', weight: 2 },
]
const links: Link[] = [
  { id: 'a-b', from: 'a', to: 'b' },
  { id: 'a-c', from: 'a', to: 'c' },
]

const definition = defineGraph({
  marks: [
    edges(links, { source: 'from', target: 'to', arrow: 'target' }),
    nodes(items, { color: 'group', size: 'weight', label: 'label' }),
  ],
  states: { muted: { opacity: 0.2, label: false } },
})

const graph = mountGraph(container, { definition, ariaLabel: 'Sample graph' })

graph.on('click', ({ target }) => {
  if (target?.kind === 'node') console.log(target.datum.label)
})
graph.states.set('muted', { nodes: ['c'] })
```

The container needs a size. Nodes without `x` and `y` are placed near their neighbors; add a layout to arrange them:

```ts
import { force } from '@bruno00o/graph/layouts/force'

const definition = defineGraph({ marks, layout: force({ edgeLength: 60 }) })
```

With React:

```tsx
import { defineGraph, edges, nodes } from '@bruno00o/graph'
import { Graph, useGraphState } from '@bruno00o/graph/react'
import { useMemo } from 'react'

function Hovered() {
  const hovered = useGraphState((state) => state.hovered)
  return <output>{hovered?.kind === 'node' ? String(hovered.key) : ''}</output>
}

export function SampleGraph({ items, links }: { items: Item[]; links: Link[] }) {
  const definition = useMemo(
    () =>
      defineGraph({
        marks: [
          edges(links, { source: 'from', target: 'to' }),
          nodes(items, { color: 'group', label: 'label' }),
        ],
      }),
    [items, links],
  )
  return (
    <Graph definition={definition} ariaLabel="Sample graph" style={{ height: 480 }}>
      <Hovered />
    </Graph>
  )
}
```

A TanStack DB collection is a live source: pass it to a mark, and its changes arrive without a new definition.

```ts
nodes(itemsCollection, { color: 'group', label: 'label' })
```

The [Quick start](https://bruno00o.github.io/graph/docs/quick-start/) of the documentation goes further, and each guide links to the examples that show it.

## Contributing

Issues and pull requests are welcome.

```sh
pnpm install
pnpm dev       # the development examples
pnpm docs:dev  # the documentation and its gallery
pnpm verify    # lint, types, tests, build and package checks
```

`pnpm test:browsers` opens every example in Chromium, Firefox and WebKit with Playwright (`pnpm exec playwright install` once).

## License

[MIT](./LICENSE)
