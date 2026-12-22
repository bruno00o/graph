# Editable diagrams: draw.io and Visio

`exportDrawio` and `exportVsdx` write one page where every node is a shape and every edge a connector attached to its two nodes.

## Contents

- Options
- What the file keeps
- In the editor
- Mistakes

## Options

They have no `labels`, `grid`, `badges` or `pixelRatio`. Units are diagram units, 1 per world unit at `zoom: 1` (a draw.io unit, or 1/96 inch in Visio).

| Option | Values | Default |
| --- | --- | --- |
| `region` | `'graph'`: every node shown. `'view'`: the nodes the view shows, even in part, and the edges between them | `'graph'` |
| `zoom` | Diagram units per world unit. Sizes in screen pixels (edge widths, labels, `units: 'screen'` nodes) keep their size in units. Throws a `RangeError` with `size` | `1` |
| `size` | `{ width?, height? }` of the page in units; the zoom is chosen so the region fits | the size at `zoom` |
| `padding` | Margin in units, for `region: 'graph'` | 32 |
| `window` | Time window, or `null` for every element | The window of the graph |
| `states` | `'custom'`: the states the definition adds, without `selected`, `hovered` and `focused` or their dimmed `others`. `'all'`: every state in force. `'none'` | `'custom'` |
| `background` | Any CSS color resolved with the theme, or `'transparent'` | `'var(--graph-paper)'` |

```ts
import type { GraphCore } from '@bruno00o/graph'
import { exportDrawio, exportVsdx } from '@bruno00o/graph/export'

declare const graph: GraphCore

const drawio = await exportDrawio(graph, { size: { width: 1200 }, padding: 48 })
const framed = await exportDrawio(graph, { region: 'view', states: 'all' })
const visio = await exportVsdx(graph, { background: 'transparent', window: null })
console.log(drawio.length, framed.length, visio.size)
```

## What the file keeps

- **Hidden elements** (a `hide` state, a layer, a zoom range, the time window) stay out, whatever `states` says.
- **Groups**: unfolded ones are containers with their children, folded ones are ordinary shapes. A merged edge is one connector.
- **Kept**: circle, square, diamond, triangle and box nodes with fill, stroke, opacity and labels; edges with color, width, dashes, arrows and label; curves, loops and bundled paths as curved connectors; orthogonal routes and waypoints with their bends.
- **Approximated**: an edge whose two ends have different looks takes the color, width and dash of its longer end. In Visio, the labels at the ends of an edge are separate texts that stay put when a node moves.
- **Pictures** are linked to their URL in draw.io and left out of Visio.
- **Left out**: halos, flows, badges, hulls, the background grid, the shapes of `shapes()` marks, map tiles.
- **Text** uses the first family of the theme (in Visio, Calibri for `system-ui` and `sans-serif`).

## In the editor

- Moving a node keeps its edges attached. In Visio the bends of an edge stay where they are, and a curve keeps its shape.
- A draw.io cell has the id `n:` or `e:` followed by the key (`#` instead of `:` for a number key), so a script can find it and two exports line up. A Visio shape holds the key in a `Key` shape data field.
- draw.io saves a PDF from the editor, or from the command line of draw.io Desktop: `drawio --export --format pdf graph.drawio`.

## Mistakes

### MEDIUM Expecting the selection in a diagram

With the default `states: 'custom'`, the selection, hover and focus are left out, so that the file does not freeze them. Pass `states: 'all'` to keep what is on screen. An unknown value throws a `TypeError`.

```ts
import type { GraphCore } from '@bruno00o/graph'
import { exportDrawio } from '@bruno00o/graph/export'

declare const graph: GraphCore

const plain = await exportDrawio(graph)
const asOnScreen = await exportDrawio(graph, { states: 'all' })
console.log(plain === asOnScreen)
```

### MEDIUM A tiny page from a graph on a map

The world of a map is 512 units wide, so at `zoom: 1` the page is a few hundred units across with every node packed together. Pass `size` or `zoom`.

```ts
import type { GraphCore } from '@bruno00o/graph'
import { exportDrawio } from '@bruno00o/graph/export'

declare const mapGraph: GraphCore

const tiny = await exportDrawio(mapGraph)
const readable = await exportDrawio(mapGraph, { size: { width: 2000 } })
console.log(tiny.length, readable.length)
```
