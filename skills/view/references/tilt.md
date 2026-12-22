# Tilt the view into stacked layers

`stackedLayers`, from `@bruno00o/graph/tilt`, returns a frozen engine for the `tilt` option of `defineGraph`. Each layer then sits at a height in world units, and the `View` takes `yaw`, the rotation around the vertical axis, and `pitch`, the inclination of the ground plane, in radians, at least 0 and strictly below `PI/2`. The whole surface is experimental: a minor version may change it.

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

## Contents

- Options of the engine
- Gesture and keyboard
- What tilting hides, straightens or pauses
- Fit under tilt
- Mistakes

## Options of the engine

- `heights` sets the absolute height of a layer at `maxPitch`, by name. In declaration order, an omitted layer at index `i` uses `(i + 1) * gap`.
- `gap` is the distance between layers at `maxPitch`, in world units. By default it follows the size of the graph, a sixth of its larger side within 32 to 240.
- `maxPitch` is in radians, 62° by default. Gestures never exceed it. A view set from code may, up to `PI/2`, but the layers do not move further apart.
- At pitch `p`, every height is multiplied by `min(1, p / maxPitch)`: the layers coincide at pitch zero and separate as the view inclines.
- `planes` (default `true`) draws a translucent plane per layer height while tilted, with the `--graph-plane-fill` and `--graph-plane-stroke` tokens. `planes: { fill, stroke, label }` takes one value for every plane or an object by layer name. A `label` names the plane near one of its corners, and hides with its layer. When two layers share a height, the first declared one gives the plane its colors and name.
- `tilt: false`, `null` or nothing keeps the graph flat, and nothing of the engine loads.

## Gesture and keyboard

- **Shift and a drag from empty space** inclines (up) and rotates (sideways) the view. Starting on a node, an edge or a shape does not. The pivot is the center of the displayed nodes; the view recenters and zooms out only as much as needed to keep the stack inside the element.
- A release below 0.03 rad glides back to an exact flat view.
- With the focus on the graph, **PageUp** and **PageDown** change the pitch by 10°, with Shift they rotate by 15°, and **Home** returns to flat. `interaction.keyboard: false` turns them off.
- **Two fingers** zoom as before; moving the pair vertically inclines, rotating it turns, and moving it horizontally pans.
- In a controlled view, every step is a request with origin `'user'`.

## What tilting hides, straightens or pauses

Each logs a development warning when it applies:

- Groups and containers, hulls, shapes, their labels and the background grid are hidden.
- Routed and bundled edges straighten, and bridges are omitted. Waypoint edges, and edges that `follow` others, keep their bends on their layer plane, except a followed edge whose chain meets nodes at several heights (or that follows such an edge): it straightens until the view is flat again.
- The lens is disabled. The minimap stays flat and hides its view rectangle.
- An editor pauses: it cancels the current gesture, proposes the text being typed and ignores its tools and keys until the view is flat. Creating an editor while tilted throws.
- Exports are flat. The snapshots of the agent bridge keep the tilted view.
- Moving a tilted view to a map throws a `RangeError`, and so does removing the engine from the definition while tilted. Return to `yaw: 0` and `pitch: 0` first.

World coordinates of hover, pan and presence use the ground plane; node drag uses the plane of the dragged node. Keyboard focus and lasso work on what is on screen.

## Fit under tilt

`view.fit` keeps the angles and frames the projected bounds, layer heights included. Hidden groups, hulls and shapes do not take part.

## Mistakes

### HIGH Passing `true` or a raw object to `tilt`

```ts expect-error=TS2322
import { defineGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
declare const items: Item[]

defineGraph({ marks: [nodes(items)], tilt: true })
```

Only the engine returned by `stackedLayers()`, from the same copy of the package as the graph, is accepted. `tilt: true`, `tilt: { gap: 120 }` and an engine built by another copy throw a `TypeError`.

### HIGH Setting `yaw` or `pitch` without the engine

A nonzero `yaw` or `pitch` in `initialView`, `view.set` or `update({ view })` throws a `RangeError` unless the definition carries the engine.

### HIGH Keeping the Shift lasso next to the tilt engine

A lasso with its default `modifier: 'Shift'` uses the same gesture as the tilt, so `defineGraph` throws a `TypeError`. Leave `interaction.lasso` off, or pass `lasso: { modifier: null }`: an unmodified drag then draws the lasso, and Shift and drag tilts.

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

The keys of `heights`, and of `planes.fill`, `planes.stroke` and `planes.label`, are the layer names the marks declare through `layer`. Here no mark declares `routes`, so `defineGraph` throws a `TypeError`.

### MEDIUM An invalid gap, height, `maxPitch` or `planes`

A `gap` that is not a positive finite number, a height that is not finite, or a `maxPitch` outside 0 to `PI/2` throws a `RangeError`. A `planes` that is neither a boolean nor an options object throws a `TypeError`. The message names the option.

### MEDIUM Expecting the flat surfaces to follow the tilt

The lens, the minimap, the editor, the exports and the map keep their flat behavior on purpose. Bring the graph back to `yaw: 0` and `pitch: 0` first where you rely on them.
