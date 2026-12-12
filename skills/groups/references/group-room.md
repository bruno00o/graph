# Make room around groups that grow

`groupRoom: true` in `defineGraph` makes an unfolded group push the free nodes and containers it covers aside when it grows, and gives that room back when it folds. It is off by default.

```ts
import { defineGraph, nodes } from '@bruno00o/graph'
import { force } from '@bruno00o/graph/layouts/force'

type Item = { id: string; parent: string | null }

declare const items: Item[]

export const definition = defineGraph({
  marks: [nodes(items, { parent: 'parent' })],
  layout: force(),
  groupRoom: true,
})
```

## When room is made

- A group unfolds. Without the option it makes room only when the definition or a group has a layout, and never gives it back; with the option it makes room with no layout too. The unfolded group and the groups around it push aside what they cover, nodes that glided there earlier (the first animated layout) included, and nothing else moves.
- Members arrive in an unfolded group from the data: at once without a layout, or for the ones the data places; with a layout, once it has placed them.
- A `graph.layout.run(layout, { keys })` ends and moved some members, as with `placed` and positions your code computed.

The nodes glide over `transitions.layout`, and a node pushed by one container pushes the next in turn.

## When it is not made

- The first batch of data, which arrives all at once.
- A run without `keys`, a layout that is not incremental when nodes arrive (`grid`, `layers`), and `graph.positions.set`: they place nodes exactly where they say.
- Nodes placed by `x` and `y` or `longitude` and `latitude`, the node being dragged and children that are spread around their place never move.
- On a map the option does nothing and warns once in development: the map has no layouts.

## Giving room back

When the group folds, or a group around it, each node it pushed glides back to where it was, unless it moved since: dragged, placed by a layout, moved by `graph.positions.set` or by a change of its data. A node pushed by two groups goes back when the last of them folds. Pushing and giving back emit no `positionchange`, like the room made when a group unfolds.

## Cost

Making room reads every node once, then costs in proportion to the nodes it pushes: about 0.4 s after a `force` layout of 100,000 nodes, 0 to 50 ms at 10,000. Without the option nothing is read or kept.

## Common mistakes

### MEDIUM Expecting room from a run without `keys`

A run that places every node again, or `positions.set`, makes no room. Run the layout on the members that changed, with `keys`, or let the data place them.

```ts
import type { GraphInstance } from '@bruno00o/graph'
import { force } from '@bruno00o/graph/layouts/force'

export function afterEdit(graph: GraphInstance, group: string) {
  return graph.layout.run(force(), { keys: graph.groups.children(group) })
}
```

### MEDIUM Expecting the old place back after moving a node by hand

A node dragged, set or laid out since it was pushed keeps its new place when the group folds. Only nodes still where the push left them go back.
