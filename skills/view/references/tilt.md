# Tilt the view into stacked layers

`stackedLayers`, from `@bruno00o/graph/tilt`, returns a frozen engine for the `tilt` option of `defineGraph`. Each layer then sits at a height in world units, and the `View` takes two optional fields on top of `x`, `y` and `zoom`: `yaw`, the rotation around the vertical axis in radians, and `pitch`, the inclination of the ground plane in radians, at least 0 and strictly below `PI/2`. The whole surface is experimental: a minor version may change it. A graph without the engine does not load the tilted passes, the picking, the label selection or the tilt gesture, and its entry point is never imported.

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'
import { stackedLayers } from '@bruno00o/graph/tilt'

type Item = { id: string; layer: 'ground' | 'routes' }
const items: Item[] = []

const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [nodes(items, { layer: 'layer' })],
    tilt: stackedLayers({ heights: { routes: 240 }, planes: true }),
  }),
  ariaLabel: 'Sample graph',
})

graph.view.set({ x: 0, y: 0, zoom: 1, yaw: 0.6, pitch: 0.9 })
```

- Import the engine from the same copy of the package as the graph. `defineGraph` refuses `true`, a raw options object or an engine from another copy with a `TypeError`. `tilt: false`, `null` or nothing keeps the graph flat, and at `yaw: 0` and `pitch: 0` a tilted graph draws exactly as flat.
- At pitch `p`, every height is multiplied by `min(1, p / maxPitch)`: the layers coincide at pitch zero and reach their configured separation at `maxPitch`. With `maxPitch: 0` they always coincide.
- `gap` is the distance between layers at `maxPitch`, in world units. It defaults at `maxPitch` to `clamp(max(spanX, spanY) / 6, 32, 240)`, where the spans are those of the graph bounds. It and every computed height must stay finite when rounded to float32, or `defineGraph` throws a `RangeError`.
- `heights` sets the absolute height of a layer at `maxPitch`, by name. In declaration order, an omitted layer at index `i` uses `(i + 1) * gap`. A name that no mark declares through its `layer` option throws a `TypeError`.
- `maxPitch` takes radians, at least 0 and strictly below `PI/2`, 62° by default; any other value throws a `RangeError`. The pointer and keyboard gestures never exceed it. A programmatic `View` may still use a higher pitch, up to the general `PI/2` limit, but the layer separation stays capped at its `maxPitch` value.
- `planes` (default `true`) draws, when pitch is nonzero, a translucent quadrilateral per distinct layer height, filled and stroked with the `--graph-plane-fill` and `--graph-plane-stroke` theme tokens. `planes: { fill, stroke, label }` takes either one value for every plane or an object mapping a layer name to its value: a layer missing from an object keeps the token color or gets no name, and a name no mark declares throws a `TypeError`, like `heights`. A `label` names the plane near a corner of the quadrilateral, on the plane, drawn by the label program: it follows the gesture, claims its screen cells so node labels do not overlap it illegibly, and hides when its layer is hidden. When two layers share a height, the first declared layer gives the plane its colors and name. `planes: false` draws none, anything else throws a `TypeError`.

## Gesture and keyboard

With the engine, **Shift and a drag from empty space** incline and rotate the view; starting on a node, an edge or a shape never starts this gesture. Dragging up increases pitch, with 240 pixels from flat to `maxPitch`. Horizontal movement rotates by 0.006 rad per pixel. The pivot is the center of the displayed nodes at their mid-height, not whichever world point happens to be at the screen center. The pivot and the zoom stay put while the projected stack fits; if it would leave the element, the view recenters it and zooms out only as much as needed, never zooming in. Framing covers every drawn plane, including a plane whose layer is hidden, and respects the view limits.

On release, a pitch below 0.03 rad glides for 160 ms to an exact flat view with neither `yaw` nor `pitch`. Higher pitches stay where they are. With `prefers-reduced-motion`, this return and the keyboard steps jump directly. In a controlled view, every pointer and animation step is a request with origin `'user'`.

When the graph has focus, **PageUp** and **PageDown** change pitch by 10°, **Shift and PageUp** and **Shift and PageDown** rotate by 15°, and **Home** returns to the exact flat view. These keys do nothing without the engine or with `interaction.keyboard: false`.

With the engine, a two-finger session tilts and turns as well: spreading the fingers zooms as before, moving the pair vertically inclines at the same 240-pixel rate, rotating the pair turns around the same pivot, and moving it horizontally pans. Vertical travel and rotation only take effect past 12 pixels and 4 degrees, so a wobbling grip does not move the view. Lifting one finger leaves the tilted view in place; releasing the last below 0.03 rad glides to flat like the pointer release. Without the engine, two fingers remain pinch-zoom and pan.

The default lasso also uses Shift. To keep the two gestures unambiguous, `defineGraph` throws a `TypeError` when `interaction.lasso` is enabled with `modifier: 'Shift'` (the default) together with the engine. Disable the lasso or set `interaction.lasso: { modifier: null }`: an unmodified drag then draws the lasso, while Shift and drag tilts.

## What tilting hides, straightens or pauses

The remaining surfaces never draw a misleading tilted geometry silently, and each logs a development warning when it applies:

- Groups and containers, hulls and shapes are hidden, and their labels are hidden too. The background grid is also hidden.
- Routed and bundled edges straighten. Waypoint edges and edges that `follow` others keep their bends, laid on their layer plane, except a followed edge whose chain meets nodes at several heights, or that follows such an edge: it straightens, keeps its place among the lanes and gets its bends back on a flat view. Labels sit on the chord either way. Edge bridges are omitted and, on stencil-capable devices, the edge-density cap is not applied; each of the two logs a warning only when the graph uses it.
- The lens is disabled. The minimap keeps its flat raster but hides its view rectangle, and preserves the angles when panning.
- An existing editor pauses: it cancels the current gesture, proposes the text being typed, hides handles and previews, and ignores its tools and keys. It resumes on a flat view with its history and subscriptions intact. Creating an editor while tilted is refused with an error.
- Exports stay flat: every export reads the stacked layers flattened to the ground plane. Agent snapshots and queries keep the tilted view and project nodes at their own heights.
- A map refuses the tilt. Moving a tilted view to a map throws a `RangeError` (`graph: this surface does not support yaw or pitch`), and removing the engine from the definition while the view is tilted throws too (`graph: removing tilt requires a flat view`).

Hover, pan and presence world coordinates use the ground plane `z = 0`; node drag events use the plane of the grabbed node. Directional keyboard focus and lasso selection use screen-space positions at each node's height, and keyboard zoom stays anchored at the focused element's height.

## Fit under tilt

`view.fit` preserves the angles and frames the projected bounds, including layer heights and plane margins for a whole-graph fit; a selective fit uses the heights of the selected elements. Hidden groups, hulls and shapes do not participate in a fit under tilt.

## Mistakes

### HIGH Passing `true` or a raw object to `tilt`

Wrong:

```ts expect-error=TS2322
import { defineGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
declare const items: Item[]

defineGraph({ marks: [nodes(items)], tilt: true })
```

Only the frozen engine returned by `stackedLayers()` of `@bruno00o/graph/tilt` is accepted. `tilt: true`, `tilt: { gap: 120 }` and an engine built by another copy of the package throw a `TypeError` (`defineGraph: tilt must come from stackedLayers() of @bruno00o/graph/tilt`), when `defineGraph` runs, at mount and at every `update({ definition })`.

### HIGH Setting `yaw` or `pitch` without the engine

A nonzero `yaw` or `pitch` in `initialView`, in `view.set`, in an animation or in `update({ view })` throws a `RangeError` (`graph: a nonzero yaw or pitch requires a stackedLayers() engine`) unless the definition carries the engine. The angles are never ignored. Returning to `yaw: 0` and `pitch: 0` needs no engine change: the view draws exactly as flat.

### HIGH Keeping the Shift lasso next to the tilt engine

`interaction.lasso` defaults to on with `modifier: 'Shift'`, the same gesture the tilt uses. With both, `defineGraph` throws a `TypeError` (`defineGraph: tilt uses Shift+drag; disable interaction.lasso or set its modifier to null`). Pass `interaction: { lasso: false }` or `lasso: { modifier: null }`; an unmodified drag then draws the lasso and Shift and drag tilts. See the interaction skill.

### MEDIUM Naming a layer no mark declares

```ts
import { defineGraph, nodes } from '@bruno00o/graph'
import { stackedLayers } from '@bruno00o/graph/tilt'

type Item = { id: string }
const items: Item[] = []

defineGraph({
  marks: [nodes(items)],
  tilt: stackedLayers({ heights: { routes: 240 } }),
})
```

The keys of `heights` are the layer names the marks declare through their `layer` option. Here no mark declares `routes`, so `defineGraph` throws a `TypeError` (`defineGraph: tilt.heights refers to an undeclared layer: routes`).

### MEDIUM An invalid gap, height, `maxPitch` or `planes`

`gap` must be a positive finite number (a negative or `NaN` gap throws a `RangeError`), `gap` and every height must stay finite when rounded to float32, `maxPitch` must be at least 0 and below `PI/2`, and `planes` must be a boolean or an options object. The messages name the option: `tilt.gap must be a positive number`, `tilt.maxPitch must be at least 0 and below PI/2`, `tilt.planes must be true, false or an options object`. A malformed `fill`, `stroke` or `label` names its field: `tilt.planes.fill must be a string or an object mapping a layer name to a string`, `tilt.planes.fill.a must be a string`; a layer name no mark declares throws like `heights`.

### MEDIUM Expecting the flat surfaces to follow the tilt

The lens, the minimap, the editor, the exports and the map keep their flat behavior on purpose: the first three pause or disable with a development warning, the exports flatten the layers, and the map throws when the view is tilted. Rely on the flat view there, or bring the graph back to `yaw: 0` and `pitch: 0` first.