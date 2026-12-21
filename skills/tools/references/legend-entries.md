# A legend declared by the application

Use `entries` when elements take their look from rules of the application, through `fill`, `stroke`, style functions, looks (`graph.looks`) or states: the legend reads only the scales, and has nothing to explain there.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'
import { createLegend, mountLegend } from '@bruno00o/graph/legend'

type Item = { id: string; label: string; weight: number }
type Link = { id: string; from: string; to: string; strength: number }

declare const items: Item[]
declare const links: Link[]

const heavy = (item: Item) => item.weight >= 40
const strong = (link: Link) => link.strength >= 0.66

const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [
      edges(links, {
        source: 'from',
        target: 'to',
        stroke: (link) => (strong(link) ? 'var(--graph-cat-2)' : 'var(--graph-edge)'),
        width: 3,
      }),
      nodes(items, {
        label: 'label',
        fill: (item) => (heavy(item) ? 'var(--graph-cat-1)' : 'var(--graph-node)'),
      }),
    ],
    states: { match: { raise: true }, off: { hide: true } },
  }),
  ariaLabel: 'Weighted graph',
})

const legend = createLegend(graph, {
  highlight: 'match',
  hidden: 'off',
  entries: [
    {
      title: 'Weight',
      entries: [
        {
          id: 'heavy',
          label: 'Heavy',
          swatch: { kind: 'nodes', fill: 'var(--graph-cat-1)' },
          nodes: (item) => heavy(item),
        },
        {
          id: 'strong',
          label: 'Strong links',
          swatch: { kind: 'edges', color: 'var(--graph-cat-2)', width: 3 },
          edges: (link) => strong(link),
        },
      ],
    },
  ],
})
const view = mountLegend(legend, { sections: ['entries'] })
document.body.append(view.element)
```

## Rules of an entry

- `entries` is a list of groups `{ title?, entries }`; an entry is `{ id, label, swatch, nodes?, edges?, shapes? }`. A rule is `(item, key) => boolean`, typed from the marks. A folded group gives its `NodeGroup`, a merged edge its `AggregateEdge`.
- An entry with a rule highlights, switches off and counts like a category. Its item id is `a:` followed by its `id`, for `hover`, `toggle`, `only` and `keys`. An entry without a rule is only displayed.
- An element may belong to several entries. A repeated `id` is ignored, with a warning in development.
- The swatch is `{ kind: 'nodes', shape, fill, stroke, image, imageColor }`, `{ kind: 'edges', color, width, dash }` or `{ kind: 'shapes', geometry: 'area' | 'line', fill, stroke, dash }`. Missing values take the theme defaults.
- `sections` of `mountLegend` takes `'entries'` to place them; without `sections` they come last. `empty: 'hide'` leaves out entries that cover nothing.
- `legend.store.state.entries` lists the sections with, per item, `id`, `label`, `swatch`, `interactive`, `off` and the `nodes`, `edges` and `shapes` counted.

## When rules run again

- A rule runs once per item, then only for an item whose object or key changed, or that `graph.refresh` reads again. When something a rule reads outside the item changes, `graph.refresh` the keys concerned.
- Rules compare by identity: a new function reads every element again. A new label, title or swatch does not.
- To explain a look of `graph.looks`, give the entry the swatch of the look and a rule that reads the same keys (`(item, key) => loading.has(key)`). Setting the look does not run the rule again: `graph.refresh` the keys that entered or left it, or pass a new rule in `legend.update({ entries })`.
- On a large graph the entries fill in a moment after the graph. A rule that throws counts as `false` and is reported once through `reportError`.

## Common mistakes

### MEDIUM Rules made in render

`useLegend({ entries: [{ ..., nodes: (item) => item.weight >= 40 }] })` in a component makes new rules at every render, so every element is read again each time. Declare the entries at module level, or in `useMemo` keyed on what the rules read.

### MEDIUM A swatch that does not match the graph

The swatch is not read from the marks: a color changed in the style and not in the swatch shows a wrong legend. Keep one constant or function for both, as `heavy` above. A node swatch takes `fill`, an edge swatch `color`:

```ts expect-error=TS2353
import type { LegendSwatch } from '@bruno00o/graph/legend'

const swatch: LegendSwatch = { kind: 'nodes', color: 'var(--graph-cat-1)' }
```

### LOW A `LegendState` built by hand without `entries`

`LegendState` has a required `entries` field: a state written by hand, for a test or a story, needs `entries: []`.
