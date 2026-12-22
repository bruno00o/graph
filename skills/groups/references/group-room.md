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

- A group unfolds, even with no layout. Without the option, it makes room only when the definition or a group has a layout, and does not give it back.
- Members arrive in an unfolded group from the data: at once without a layout, or once the layout has placed them.
- A `graph.layout.run(layout, { keys })` ends and moved some members, as with `placed` and positions your code computed.

Only what the group and the groups around it cover moves, over `transitions.layout`, and a node pushed by one container pushes the next in turn.

## When it is not made

- The first batch of data, which arrives all at once.
- A run without `keys`, a layout that places every node again when nodes arrive (`grid`, `layers`), and `graph.positions.set`: they place nodes exactly where they say.
- Nodes placed by `x` and `y` or `longitude` and `latitude`, the node being dragged and children spread around their place do not move.
- On a map the option does nothing and warns once in development.

## Giving room back

When the group folds, or a group around it, each node it pushed glides back to where it was, unless it moved since: dragged, placed by a layout, moved by `graph.positions.set` or by a change of its data. A node pushed by two groups goes back when the last of them folds. Pushing and giving back emit no `positionchange`, like the room made when a group unfolds.

## Cost

On very large graphs it shows: about 0.4 s after a `force` layout of 100,000 nodes, 50 ms at most at 10,000.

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
