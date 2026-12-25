# Lay out each group with a layout of its own

`container.layout` on `nodes()` (and on `groups()`, which takes the options of `nodes()`) gives an unfolded group a layout for its members. The layout around the group then places the group as one block, as large as its container. Without `container.layout`, the layout of the definition places the members with everything else.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'
import { grid, layers } from '@bruno00o/graph/layouts'
import { force } from '@bruno00o/graph/layouts/force'

type Item = { id: string; label: string; parent: string | null; kind: string }
type Link = { id: string; from: string; to: string }

declare const items: Item[]
declare const links: Link[]

const definition = defineGraph({
  marks: [
    edges(links, { source: 'from', target: 'to' }),
    nodes(items, {
      label: 'label',
      parent: 'parent',
      container: { layout: (item) => (item.kind === 'pipeline' ? layers() : grid()) },
    }),
  ],
  layout: force(),
})

const graph = mountGraph(document.body, { definition, ariaLabel: 'Sample graph' })

await graph.layout.run(undefined, { keys: graph.groups.children('a') })
```

## How a run goes

- Groups are laid out from the deepest up. A nested group with a layout of its own is one block in its parent, padding and label included. A group without one is laid out with the layout of the group above it.
- An edge between two groups pulls on the blocks that hold its ends, in the closest group that holds both.
- The layout of the definition then places the top-level nodes and the blocks, and turns each block to face its neighbors as the group layout's `turns` allows: `'free'` for `force`, `rings` and `radial`, `'flip'` (a mirror across the layers) for `layers`, `'none'` for `tree`, `indentedTree`, `grid`, `geo` and `placed`. With no layout in the definition, the groups are laid out and only pushed apart.
- It is one run: `layoutstart` and `layoutend` fire once, named after the layout of the definition, or after the outermost group layout when the definition has none. `layout.stop()` stops every layout of it, and a group layout that throws fails the whole run.
- `run(undefined, { keys })` arranges the given members with the layout of their group; the group keeps its place unless its own key is in `keys`. A layout passed to `run` replaces the layout of the outermost groups that run.
- A member with `x` and `y` in the data keeps its place, and its group stays where it is in the group above it.
- Groups that do not depend on each other run side by side, small `force` groups in a shared pool of workers. The result is the same without workers.

## What runs again, and when

- **Nodes arrive in a group**: that group runs alone. `force` places the newcomers and leaves the rest, the others lay out the group again. When its container grows, what is around it glides out of the way, and the layout around it does not run.
- **The graph lays out again** (new nodes, a new layout, `relayout`): a group whose members, edges, sizes, items and layout are the same keeps its last arrangement. `graph.layout.run()` runs every group it moves.
- **A group unfolds**: its members come out of the folded node and glide to their places, while the nodes and containers around it make room, even with no layout in the definition. `force` puts back the members it arranged before, dragged ones included, and places only the others. Another layout arranges the whole group again, or keeps its last arrangement when nothing changed while it was folded. It is one run, with its events, and `waitForData` holds it.
- **A group unfolds with `relayout: true`**: the whole graph is laid out again.

## Limits

- Layouts are compared by name and options (a shallow comparison), so `grid()` called again with the same values runs nothing. An option that is a function compares by identity: pass a function declared once.
- On a map, `container.layout` is ignored with a single development warning.
- Members arranged by a group layout are not spread (`container.spread`): spreading applies to children placed by their data, or by no layout at all.
- The code that lays out groups loads on demand when a layout of your own is the only one in the app. Layouts wait for it a few milliseconds. If it cannot load, a development warning says so and groups are laid out as if they had no layout.
- A layout of your own works in a container; [custom-layout.md](custom-layout.md) lists the fields it receives there.
