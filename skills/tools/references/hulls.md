# Hulls

`hull()` encloses one of:

- a list of keys: `hull({ nodes: ['a', 'b'] })`, missing keys skipped;
- every node of a mark: `hull({ nodes: people })`, where `people` is the same mark object listed in `marks`;
- the nodes of a mark grouped by a field or function: `hull({ nodes: people, by: 'group' })`, one hull per value, whose color options may be functions of the value;
- the nodes in a state: `hull({ state: 'flagged' })`, which follows the state.

| Option | Meaning | Default |
| --- | --- | --- |
| `shape` | `'rounded'`, or `'smooth'` to bend the sides outward | `'rounded'` |
| `padding` | Screen pixels around the nodes | 16 |
| `color` | Outline, and a 12% fill | none |
| `fill`, `stroke` | Each on its own | `--graph-group-fill`, `--graph-group-line` |
| `strokeWidth` | Screen pixels, `0` for no outline | 1 |
| `label` | Text drawn by the graph | none |

A negative or non-finite `padding` or `strokeWidth` throws a `RangeError`. Hulls are convex, may cover nodes of other sets, and are drawn in exports.

```ts
import { defineGraph, edges, hull, nodes } from '@bruno00o/graph'

type Item = { id: string; name: string; group: string }
type Link = { id: string; from: string; to: string }

const items: Item[] = []
const links: Link[] = []

const people = nodes(items, { color: 'group', label: 'name' })

const definition = defineGraph({
  marks: [edges(links, { source: 'from', target: 'to' }), people],
  states: { flagged: { stroke: 'var(--graph-accent)' } },
  hulls: [
    hull({
      nodes: people,
      by: 'group',
      shape: 'smooth',
      padding: 24,
      color: (group) => (group === 'core' ? 'var(--graph-cat-1)' : 'var(--graph-cat-2)'),
    }),
    hull({ state: 'flagged', color: 'var(--graph-accent)' }),
    hull({ nodes: ['n1', 'n2'], strokeWidth: 0 }),
  ],
  background: { grid: 'dots', spacing: 20, adaptive: false, majorColor: 'var(--graph-grid)' },
})
```

## Labels

`label` is the text, or `{ text, background, color, size, weight, font, maxWidth }`: `size` 12 pixels at zoom 1, `weight` 500, `background` a color or `true` for `--graph-label-background`. With `by`, `text` can be a function of the group (`{ value, count, keys, data }`) and `color` a function of the value. An empty string draws no label. Numbers out of range throw a `RangeError`.

```ts
import { defineGraph, hull, nodes } from '@bruno00o/graph'

type Person = { id: string; team: string; name: string }
declare const staff: Person[]

const people = nodes(staff, { label: 'name', color: 'team' })

export const definition = defineGraph({
  marks: [people],
  hulls: [
    hull({ nodes: people, by: 'team', label: ({ value, count }) => `${value} (${count})` }),
    hull({ nodes: ['a', 'b'], label: { text: 'Pair', weight: 'bold', background: true } }),
  ],
})
```

- The label sits above the highest point of the hull, outside its outline.
- It shrinks once the hull is narrower on screen than the text, and hides under 8 pixels. It hides with its hull.
- It gives way to the labels of hovered, focused, raised and `'always'` elements, and goes before the other labels.
- For buttons or HTML, pin an element to the same nodes: `graph.anchors.set(element, { nodes: keys, side: 'top' })`.

### A function as the text of a hull without `by`

A function receives the group of one hull, which only exists with `by`. Without `by` the types refuse it and the hull draws no label.

```ts expect-error=TS2769
import { hull } from '@bruno00o/graph'

hull({ nodes: ['a', 'b'], label: ({ value }) => String(value) })
```
