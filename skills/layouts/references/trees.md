# Draw a tree or a mind map

`tree` centers each node on its children and keeps the children in the order of their edges. With `bothSides`, the branches of the root share its two sides, as in a mind map.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'
import { tree } from '@bruno00o/graph/layouts'
import { orthogonalRouting } from '@bruno00o/graph/routing'

type Topic = { id: string; title: string }
type Branch = { id: string; parent: string; child: string }

const topics: Topic[] = []
const branches: Branch[] = []

const definition = defineGraph({
  marks: [
    edges(branches, { source: 'parent', target: 'child' }),
    nodes(topics, { shape: 'box', size: 24, label: 'title' }),
  ],
  layout: tree({
    root: 'start',
    direction: 'right',
    bothSides: true,
    layerSpacing: 40,
    nodeSpacing: 10,
  }),
  routing: orthogonalRouting({ axis: 'horizontal' }),
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Topics' })
```

## Options

- **`root`**: a key or a list of keys, each with a tree of its own. Without it, each separate part of the graph starts from its only node that no edge leads into, else from its only node that no edge leaves, else from the node with the most edges. Edges may therefore point from parent to child or from child to parent. Give `root` when the data can have several such nodes.
- **`direction`**: where the branches grow, `'down'` (default), `'up'`, `'right'` or `'left'`. A tree with many leaves is wide in `'down'` and `'up'`: with labels in the nodes, prefer `'right'`.
- **`bothSides`**: `false` by default. The first branches grow in `direction`, the others the opposite way, cut where both sides take about the same room.
- **`layerSpacing`** and **`nodeSpacing`**: gaps between node borders, in world units, with the defaults of `layers`. A box counts with its width and its height.

## Edges

Edges are straight by default. `orthogonalRouting` draws them with corners: `axis: 'vertical'` for `'down'` and `'up'`, `'horizontal'` for `'right'` and `'left'`. Change the axis together with the direction.

## Order of the children

The children of a node follow the order of their edges: the order of the data, then the order of arrival. `tree` has no option to sort them, so sort the edges before giving them to `edges()`.

## A graph that is not a tree

A breadth-first walk from the root picks the tree: a node with several parents hangs from the first one reached. The other edges are drawn but take no room.

## When nodes arrive

- Every free node is laid out again, and the new drawing stays as close as it can to where the old one was. A leaf added to a large tree usually leaves most nodes still.
- With `bothSides`, each branch stays on its side and a new one goes to the side with more room. `graph.layout.run()` cuts the sides again.

## Fixed nodes and groups

- A `root` with `x` and `y` in the data keeps its place and its tree hangs from it. The edges of the other fixed nodes are left out.
- An unfolded group takes the place of one node, with the size of its container. As a layout of a group (`container.layout`), `tree` is never turned or mirrored to face the neighbors, so the order of the children holds.
