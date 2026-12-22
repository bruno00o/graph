# Widths that shrink when zooming out

`widthScale: 'shrink'` on `edges()` and `shapes()` (where it applies to `strokeWidth`) draws

`max(width * min(1, zoom), min(width, minWidth))`

so a line keeps its width at zoom 1 and above, narrows below, and stops at `minWidth` (0.75 screen pixels by default). `width` is the value after the scale, a state's `strokeWidth` and the width of an `ends` part included.

- `widthScale` (`'screen'` by default) and `minWidth` are constants of the mark: one value for all its edges, changed with `update({ definition })`.
- Everything that derives from the line follows the drawn width: dashes, flows, arrow heads, the gap between an edge and its labels, picking, and PNG and SVG exports at their own zoom. Arrow heads keep a minimum size, so a thin line far out still has a readable arrow.
- The legend and the minimap draw at fixed widths. The lens draws at its own zoom.
- Edges are never drawn under 0.5 pixel, so a smaller `minWidth`, `0` included, acts as 0.5 on edges. `shapes()` have no such floor.
- Only the first 128 edge marks of a definition can shrink: `defineGraph` throws a `RangeError` for a later one.
- A negative, `NaN` or infinite `minWidth` throws a `RangeError` from `edges()`.

## Common mistakes

### MEDIUM Expecting `minWidth` to act without `'shrink'`

`minWidth` alone changes nothing, and the type accepts it: widths stay in screen pixels at every zoom.

```ts
import { edges } from '@bruno00o/graph'

type Link = { id: string; from: string; to: string; weight: number }
const links: Link[] = []

edges(links, { source: 'from', target: 'to', width: 'weight', minWidth: 0.5 })
```

Add `widthScale: 'shrink'`.

### MEDIUM Expecting `minWidth` to widen a thin line

`minWidth` is a floor for the shrinking, not for the width: a line already narrower keeps its width. The `minWidth: 2` below leaves the line at 0.4. To make thin edges thicker, raise the `width` range of the scale (styling skill).

```ts
import { edges } from '@bruno00o/graph'

type Link = { id: string; from: string; to: string }
const links: Link[] = []

edges(links, { source: 'from', target: 'to', width: 0.4, widthScale: 'shrink', minWidth: 2 })
```

### MEDIUM Expecting `widthScale` to do something on a map

On a map the graph zoom is 2 to the power of the map zoom, so it stays 1 or more from map zoom 0 and no line shrinks. Size the widths for the map instead.

### MEDIUM Expecting the halo to shrink with the line

A state `halo` keeps its width in screen pixels, around the drawn line. On a zoomed-out view a wide halo around a thin line reads as a thick band. Give states that glow a narrow `halo: { width }`, or none.

### MEDIUM Looking for `widthScale` on nodes, or giving it a wrong value

Only `edges()` and `shapes()` take `widthScale` and `minWidth`. A node follows the zoom through its `units` (styling skill). A value other than `'screen'` or `'shrink'` that gets past the compiler throws a `TypeError` when `edges()` runs.

```ts expect-error=TS2769
import { nodes } from '@bruno00o/graph'

type Item = { id: string }
const items: Item[] = []

nodes(items, { widthScale: 'shrink' })
```
