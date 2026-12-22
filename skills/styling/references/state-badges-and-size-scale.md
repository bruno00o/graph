# Badges from states and the size scale of screen units

## Badges added by a state

A state can add badges to its nodes, so a marker that follows a set of keys needs no change to the data or the marks. `badges` takes a badge by corner, with the fields of the badges of `nodes()` as constant values, or `null`.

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

- At a corner set by both, the badge of the state wins while the node is in the state, and `null` removes the node's own badge there.
- Between states, the first wins at a corner: `selected`, `hovered`, `focused`, then your states in the order you declared them.
- A group takes them like a node, on the corners of its container while unfolded. A folded group also shows the badges of `selected` while it holds a selected member; other states of hidden members do not reach it.
- Only nodes take them. In a style for every kind they reach the nodes alone; in the `edges` or `shapes` style of a state, and in `others`, they do not compile, and `defineGraph` throws a `TypeError`. An unknown corner throws a `TypeError`, a negative or non-finite `strokeWidth`, `minSize` or image `scale` a `RangeError`.
- They are drawn in PNG and SVG exports (`badges: false` leaves them out), and their icons count among the 256 images of the graph.
- The badges of all nodes are rebuilt whenever a node joins or leaves a state that has badges, a few milliseconds per 10,000 badged nodes. Keep them off `hovered`.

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

`sizeScale`, on `nodes()` and `groups()` in screen units, lets a node grow a little when zooming in and shrink when zooming out. The drawn diameter is `size × clamp(growth ** log2(z / zoom), min, max)`, `z` being the zoom of the view.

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

- Every field is optional: `zoom` 1 (where the node is drawn at its `size`), `growth` 1.25 (the factor each time the zoom doubles; 1 keeps the size), `min` 0.5 (above 0 and at most 1), `max` 2 (at least 1). Numbers out of range throw a `RangeError`.
- It is read only with `units: 'screen'`. A `groups()` mark without `units` or `sizeScale` takes those of its first member's mark.
- The label text keeps its size. Picking, edge ends, badges, `minScreenSize`, anchors, hulls and exports follow the drawn size; the legend and the minimap do not.
- Only the first 128 node marks of a definition can use it.
- On a map the zoom of the graph is `2 ** mapZoom`: write `zoom: 2 ** 10` to draw `size` at map zoom 10 (map skill).
