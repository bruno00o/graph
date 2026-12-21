# Labels and pins of shapes

## Label shapes

`label` is a text channel (a field or a function), or an object with the same text options as node labels:

```ts
import { defineGraph, mountGraph, type ShapeGeometry } from '@bruno00o/graph'
import { shapes } from '@bruno00o/graph/shapes'

type Zone = { id: string; title: string; park: boolean; geometry: ShapeGeometry }
const zones: Zone[] = []

const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [
      shapes(zones, {
        label: {
          text: 'title',
          size: 14,
          weight: 'bold',
          color: 'var(--graph-ink-muted)',
          maxWidth: 140,
          background: (zone) => zone.park,
        },
      }),
    ],
    states: { named: { label: 'always' } },
  }),
  ariaLabel: 'Zones',
})

graph.states.set('named', { shapes: ['north'] })
```

- `text` is a channel; `background`, `color`, `size` (12 pixels at zoom 1 by default), `weight`, `font` and `maxWidth` are styles, as for nodes (styling skill).
- The label sits on the point of a polygon farthest from its outline and its holes (on a multipolygon, in its widest part), the center of a circle or a rectangle, the top of the band of a ring, or the middle of the longest segment of a line. It is horizontal and does not follow a curve.
- Labels never overlap: node and edge labels are placed first, then the labels of the largest shapes. A hovered shape forces its label and a selected one comes before the others.
- The label follows the opacity of the states of its shape, not the `opacity` of the mark.

## Text in a box

Three more options, each a value or a function of the item, turn a label into the text of a box:

```ts
import { type ShapeGeometry } from '@bruno00o/graph'
import { shapes } from '@bruno00o/graph/shapes'

type Note = { id: string; text: string; geometry: ShapeGeometry }
const notes: Note[] = []

shapes(notes, {
  name: 'notes',
  fill: 'transparent',
  label: { text: 'text', wrap: true, scale: 'world', place: 'always', size: 14 },
})
```

- `wrap: true` breaks the lines at spaces to the width of the box; `\n` still starts a line. The lines stay the same at every zoom only with `scale: 'world'`.
- `scale: 'world'` gives `size` and `maxWidth` in world units, so the text grows and shrinks with the box. A shape in degrees takes `size` in meters.
- `place: 'always'` draws the label whatever the other labels, which make room for it.
- The height of the box does not cut the text: a longer text overflows it. A shape editor grows the box when someone types such a text (editor skill).

## Pin shapes to a node

```ts
import { defineGraph, mountGraph, nodes, type ShapeGeometry } from '@bruno00o/graph'
import { shapes } from '@bruno00o/graph/shapes'

type Place = { id: string; x: number; y: number }
type Halo = { id: string; root: string; geometry: ShapeGeometry }
const places: Place[] = []
const halos: Halo[] = [
  { id: 'near', root: 'a', geometry: { center: { x: 0, y: 0 }, radius: 120, inner: 60 } },
]

const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [
      shapes(halos, { node: 'root', label: (halo) => halo.id, pick: false }),
      nodes(places, { x: 'x', y: 'y' }),
    ],
  }),
  ariaLabel: 'Places and halos',
})
console.log(graph.count().shapes, graph.count().pendingShapes)
```

- A pinned shape follows its node without its geometry being read again. Picking, the lasso, `view.fit` and the exports see it where it is drawn.
- While no node has the key, the shape waits in `count().pendingShapes`, and shows as soon as the node arrives.
- While the node is hidden (folded group, zoom range, time window, hidden layer, or a state with `hide`), the shape is hidden too, and it fades with the node.
