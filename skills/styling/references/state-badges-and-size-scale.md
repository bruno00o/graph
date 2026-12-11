# Badges from states and the size scale of screen units

## Badges added by a state

A state can add badges to its member nodes, so a marker that follows a set of keys (a spinner while a node loads, an alert, a search hit) needs no change to the data or to the marks. `badges` takes a badge by corner, with the fields of the badges of `nodes()` (`text`, `image`, `fill`, `color`, `stroke`, `strokeWidth`, `minSize`) as constant values, or `null`.

```ts
import { defineGraph, nodes } from '@bruno00o/graph'
import type { GraphInstance } from '@bruno00o/graph'

type Item = { id: string; label: string; alerts: number }
declare const items: Item[]
declare const graph: GraphInstance<'loading' | 'flagged'>
declare const hits: string[]

const definition = defineGraph({
  marks: [
    nodes(items, {
      label: 'label',
      badges: { topLeft: (item) => (item.alerts > 0 ? { text: item.alerts } : null) },
    }),
  ],
  states: {
    loading: { badges: { topRight: { image: '/icons/spinner.svg' } } },
    flagged: { badges: { topLeft: null, bottomRight: { text: '!', fill: 'var(--graph-cat-2)' } } },
  },
})

graph.states.set('flagged', { nodes: hits })
```

- The badges of a state join the badges of the node. At a corner set by both, the badge of the state wins while the node is in the state, and `null` removes the badge of the node there. Between states, the lowest bit wins at a corner: `selected`, `hovered`, `focused`, then your states in the order you declared them. When the node leaves the state, its own badges come back.
- `selected`, `hovered` and `focused` may carry badges, and have none by default.
- A group takes them like a node: on the corners of the container while unfolded, on the folded group otherwise. A folded group also shows the badges of `selected` while it holds a selected member, which is the only state that reaches a group through its hidden members.
- Only the nodes of a state take them. In a style for every kind, `badges` reach the nodes only, as `outline` does; the `edges` and `shapes` of a style by kind, and `others`, take none: they do not compile, and `defineGraph` throws a `TypeError` if they come anyway. An unknown corner throws a `TypeError`, and a negative or non-finite `strokeWidth`, `minSize` or image `scale` a `RangeError`.
- Badges drawn by states are not picked, like the others. PNG and SVG exports draw them (`badges: false` leaves them out), and the `images` reader of `exportSvg` is asked for their icons. An icon counts among the 256 images of the graph once, and loads when the definition is applied.
- Cost: the badge layer is rebuilt whenever a node joins or leaves a state that has badges, for every node with badges, its own or from a state: a few milliseconds per 10,000 of them. Keep badges off `hovered`, which changes at each move of the pointer. States without badges cost nothing, and so does a graph without any.

```ts expect-error=TS2353
import { defineGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
declare const items: Item[]

defineGraph({
  marks: [nodes(items)],
  states: { flagged: { edges: { badges: { topLeft: { text: '!' } } } } },
})
```

## Nodes that grow with the zoom

A node in screen units keeps its size at every zoom. `sizeScale` on `nodes()` and `groups()` lets it grow a little when zooming in and shrink when zooming out, between two bounds: the drawn diameter is `size × clamp(growth ** log2(z / zoom), min, max)`, `z` being the zoom of the view.

```ts
import { defineGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; weight: number }
declare const items: Item[]

const definition = defineGraph({
  marks: [
    nodes(items, {
      size: 12,
      units: 'screen',
      sizeScale: { zoom: 1, growth: 1.25, min: 0.5, max: 2 },
    }),
  ],
})
```

- Every field is optional: `zoom` 1 (the zoom where the node is drawn at its `size`), `growth` 1.25 (the factor each time the zoom doubles; 1 keeps the size, below 1 shrinks when zooming in), `min` 0.5 (above 0 and at most 1), `max` 2 (finite and at least 1).
- It reads only with `units: 'screen'`; nodes in world units already scale with the zoom and ignore it. A `groups()` mark without `units` nor `sizeScale` takes the rule of the mark whose units it follows (its first member's).
- The label text keeps its size. Picking, edge ends and arrows, badges, where labels sit and their `minScreenSize` test, anchors, hulls, the lens and the exports (at the zoom of the export) follow the drawn size. The legend and the minimap draw their symbols at a fixed size.
- It is computed on the GPU at each frame: zooming rewrites no node, and a mark without it costs nothing. Only the first 128 node marks of a definition can use it (`defineGraph` throws a `RangeError` beyond), and `nodes()` throws a `TypeError` for a `sizeScale` that is not an object and a `RangeError` for numbers out of range.
- On a map the zoom of the graph is `2 ** mapZoom`: write `zoom: 2 ** 10` to draw `size` at map zoom 10 (map skill).
