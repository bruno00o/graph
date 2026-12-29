---
name: groups
description: >
  Use when nesting @bruno00o/graph nodes in groups with a parent field or by a
  field value with groups(), styling group containers, folding and unfolding
  groups from code, from a double-click or from React state, giving a group a
  layout of its own, making room around a group that grows, merging parallel
  edges, the edges between groups or the edges toward a folded group into one,
  merged edges that follow the time window, opening one merged edge at a time
  from a double-click or from code, hiding elements with a state without
  removing their data, or finding why a group does not fold, a key does not
  match or the layout ignores a fold.
metadata:
  purpose: >
    Groups and the transformations that change what is drawn while the data
    stays as it is: parent channels, containers, spreading, fold and unfold
    (instance and controlled), groups() by a field, merge and aggregate for
    edges (aggregateMembers, openMerges), betweenGroups, groupRoom, and
    hide states, with the key, layout and typing
    mistakes that go with them.
  type: sub-skill
  library: '@bruno00o/graph'
sources:
  - src/marks.ts
  - src/types.ts
  - src/host/graph-instance.ts
  - src/host/events.ts
  - src/core/projection.ts
  - src/core/hierarchy.ts
  - src/host/folding.ts
  - src/host/room.ts
  - src/core/member-times.ts
  - src/host/picking.ts
  - src/host/element-keys.ts
  - docs/content/docs/(guide)/groups.mdx
  - docs/content/docs/(guide)/transformations.mdx
  - docs/content/docs/api/groups.mdx
requires:
  - core
---

# Groups, merged edges and hidden elements

Load the core skill first (`intent load @bruno00o/graph#core`). Three options change what is drawn while the data stays as it is: `parent` and `groups()` nest nodes, `merge` on `edges()` draws parallel edges as one, and a state with `hide: true` takes elements out of the drawing. A group is a node like any other: it has a key, a mark, options and states.

## Choose how to group

| Situation                                                       | Use                                           |
| --------------------------------------------------------------- | --------------------------------------------- |
| The data already says which node holds which (a parent key)     | the `parent` channel of `nodes()`             |
| Items carry a value (sector, type) and groups should follow it  | `groups(items, { by })`                       |
| Groups of values inside groups of the data                      | `groups(items, { by, parent })`               |
| Many parallel edges between the same two nodes                  | `merge` and `aggregate` on `edges()`          |
| Edges between two big groups                                    | `betweenGroups: 'groups'` on `edges()`        |
| Filter elements out and keep selection, positions and layout    | a state with `hide: true`                     |

## Setup: groups by a parent key

A node joins a group through the `parent` channel, which reads the key of the group. `null` or missing means top level. A node becomes a group as soon as another node names it, at any depth.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; label: string; parent: string | null }
type Link = { id: string; from: string; to: string }

const items: Item[] = [
  { id: 'g', label: 'Group', parent: null },
  { id: 'h', label: 'Inner group', parent: 'g' },
  { id: 'a', label: 'A', parent: 'g' },
  { id: 'b', label: 'B', parent: 'h' },
]
const links: Link[] = [{ id: 'e1', from: 'a', to: 'b' }]

const definition = defineGraph({
  marks: [
    edges(links, { source: 'from', target: 'to' }),
    nodes(items, {
      parent: 'parent',
      label: 'label',
      container: { padding: 24, fillOpacity: 0.4 },
    }),
  ],
})
const graph = mountGraph(document.body, {
  definition,
  ariaLabel: 'Groups',
  initialFolded: ['h'],
})
```

Group `g` draws as a rounded container behind its children, its label above it, and `h` starts folded, drawn as one node.

- A `parent` that names no node is a `missing-parent` in `graph.issues()`, and the node waits at the top level until its group arrives.
- A parent that would contain itself is a `parent-cycle`, and the node stays at the top level.

## Core Patterns

### Style the container

The `container` option of `nodes()` and `groups()` styles a node while it is an unfolded group. A folded group draws with the ordinary options of its mark.

- Look: `shape` (`'rectangle'` default, `'circle'`), `padding` (16), `fill` (`--graph-group-fill`), `fillOpacity` (0..1, default 1, translucent on a map), `stroke` (`--graph-group-line`), `strokeWidth` (1).
- `label` and `badges` replace those of the node while it is unfolded, `null` for none. By default the label sits above the container and badges show only while folded.
- `drag: false` keeps a container in place: a press inside it pans the view or draws a lasso, and its children can still be dragged one by one. It defaults to the `drag` of the node (interaction skill).
- `layout` lays the members out together (layouts skill).
- States apply to containers like nodes, and edges that end on a container stop at its border.

```ts
import { nodes } from '@bruno00o/graph'

type Item = { id: string; name: string; parent: string | null; alerts: number }
const items: Item[] = []

nodes(items, {
  parent: 'parent',
  label: (item) => `${item.name} (${item.alerts})`,
  badges: { topRight: (item) => (item.alerts > 0 ? { text: item.alerts } : null) },
  container: {
    label: 'name',
    badges: { topRight: (item) => (item.alerts > 0 ? { text: '!' } : null) },
  },
})
```

### Spread overlapping children

Children of an unfolded group that overlap, such as nodes at the same coordinates, move apart around their place by default.

- `container.gap` is 4: pixels for `units: 'screen'` nodes, world units otherwise. `container: { spread: false }` leaves children stacked, and `spread: false` on the mark of a child (a constant or a function) keeps that child at its place while its siblings move apart.
- Only the drawn position moves: no `positionchange` is emitted, so `persistPositions` does not store it, and children return when the group folds. `graph.positions.get` and `snapshot()` give the drawn positions.
- A child you drag or `positions.set` leaves its pack. Dragging the unfolded group carries the pack, and `positionchange` gives each child at its place plus the drag.
- Children placed by a layout are not spread.
- The `spread` option of `defineGraph` is another thing: it moves apart nodes outside groups at the very same point (map skill).

### Fold and unfold from code

```ts
import type { GraphInstance } from '@bruno00o/graph'

export function control(graph: GraphInstance) {
  graph.groups.fold(['h'])
  graph.groups.unfold(['g'])
  graph.groups.toggle('g')
  graph.groups.fold()
  graph.groups.unfold()
  graph.groups.set(['g'])
  console.log(graph.groups.folded(), graph.groups.isFolded('g'))
  console.log(graph.groups.parent('a'), graph.groups.children('g'))
  console.log(graph.groups.shownAs('a'), graph.isShown({ kind: 'node', key: 'a' }))
  return graph.on('foldchange', ({ folded }) => console.log(folded))
}
```

- Pass an array of keys, not a string. `fold()` and `unfold()` without keys act on every group, nested ones included.
- A folded group hides its children and draws as a node. Edges into hidden children draw to the outermost folded group; edges inside one folded group disappear. A folded group inside a folded group stays folded when its parent opens.
- `graph.groups.shownAs(key)` gives the key of the node that draws a node: itself, or the outermost folded group that hides it. Use it to anchor, focus or `view.fit` from a search box or a list beside the graph.
- Users toggle a group with a double-click, or Enter on a focused group. A `doubleclick` handler that calls `event.originalEvent.preventDefault()` keeps the group as it is, and `interaction: { fold: false }` turns it off.
- `initialFolded` folds at mount. A folded key that names no node yet applies when the group arrives.
- `initialFolded` also takes a function of the group node, called once for each group when it first has a child, at mount and for groups that arrive later. A group already decided is not asked again, even after it leaves and comes back. With controlled `folded`, the function folds the group at once and sends the request to `onFoldChange`, so keep it in your state.

### Selection, looks and dragging of a folded group

- A hidden node can stay selected (`selection.set`, a list beside the graph): the outermost folded group holding it then draws as selected, with the badges of `selected`. Hover, focus, free states and looks of a member do not reach the group.
- The selection lists the hidden keys, not the group key: read `graph.selection.get()`, not the drawn look.
- Dragging a folded group, or `positions.set` on its key, moves its hidden members by the same amount. `positionchange` and the drag `keys` list those members, plus the group key only when the data of a `parent` group places it.
- A layout run moves the group alone. A folded group needs no position: it starts at the center of its members.

### Control folding from state

Pass `folded` at mount to own it: every request (double-click, Enter, `graph.groups`) calls `onFoldChange`, and only `update({ folded })` changes what is drawn.

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'
import type { Key } from '@bruno00o/graph'

type Item = { id: string; parent: string | null }
const items: Item[] = []

const definition = defineGraph({ marks: [nodes(items, { parent: 'parent' })] })

let folded: Key[] = ['g']
const graph = mountGraph(document.body, {
  definition,
  ariaLabel: 'Groups',
  folded,
  onFoldChange: (event) => {
    folded = [...event.folded]
    graph.update({ folded })
  },
})
```

- The new groups of `groups()` start folded by asking `onFoldChange`: mount with `folded: []` and answer every request.
- In React, give `<Graph>` `folded` and `onFoldChange`, initialized before the first render (react skill).
- `graph.store.get().folded` holds the folded keys.

### Group items by a field with `groups()`

`groups()` returns a mark of group nodes, one per value of `by`; the items move into their group, which starts folded. Put the mark next to the mark of the items and pass the same data array (or live source) to both. Leave the mark out to ungroup.

```ts
import { defineGraph, edges, groups, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; label: string; sector: string; team: string }
type Link = { id: string; from: string; to: string }

const items: Item[] = []
const links: Link[] = []

const bySector = (item: Item) => item.sector

const sectors = groups(items, {
  by: bySector,
  name: 'sectors',
  size: (group) => 20 + Math.sqrt(group.count) * 6,
  label: (group) => `Sector ${group.value}`,
  container: { padding: 20 },
})

const definition = defineGraph({
  marks: [
    edges(links, { source: 'from', target: 'to' }),
    nodes(items, { label: 'label' }),
    sectors,
  ],
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Sectors' })

const key = graph.groups.keyOf('sectors', 'north')
graph.groups.unfold([key])
```

- Options are those of `nodes()`, read from a `NodeGroup`: `value`, `count`, `keys`, `data`, `key`, `parent`. The `key` and `parent` options of `groups()` describe the items (key defaults to `id`; a live source keys them itself and takes no `key`), not the group nodes.
- `folded: false` shows new groups unfolded. `min` (default 1) is the fewest items that make a group; smaller groups leave their items in place. An item without a value stays out of every group.
- The key of a group node is internal. Read it from `target.key`, `group.key`, `graph.groups.parent(key)` or `graph.groups.folded()`, or ask `graph.groups.keyOf(name, value, parent?)`, which works before the group exists. `name` is the mark's `name`, or the field of `by` when it has none.
- An item with a `parent` in the data leaves that group for its group by value. Give `groups()` the same `parent` to make groups within each group of the data: `groups(items, { by: 'sector', parent: 'team' })`.
- With a live source, an item that changes its value moves to its new group, and a group left with fewer than `min` members disappears.
- Without `units` or `sizeScale`, a group node takes those of its first member (styling skill).
- Declare a `by` function once: it is compared by identity, and an equal call reuses its groups.
- `\uE000` is the separator of group keys: a `name`, value or `parent` that contains it makes no group, with a warning in development.

### Merge parallel edges

`merge: true` draws the edges of one mark that join the same two visible nodes in the same direction as one aggregated edge; `aggregate` styles it.

```ts
import { edges } from '@bruno00o/graph'

type Link = { id: string; from: string; to: string; kind: string }
const links: Link[] = []

edges(links, {
  source: 'from',
  target: 'to',
  color: 'kind',
  merge: { by: 'kind', directed: false, min: 3 },
  aggregate: {
    width: (aggregate) => aggregate.count,
    label: (aggregate) => String(aggregate.count),
    ends: {
      target: { label: { text: (aggregate) => String(aggregate.forward.count), background: true } },
      source: { label: { text: (aggregate) => String(aggregate.backward.count), background: true } },
    },
  },
})
```

What merges:

- `by` splits the merge: edges of two values between the same nodes draw as two aggregated edges side by side.
- `directed: false` puts both directions on one line that points the way of the first edge in `keys`. `forward` and `backward` tell the directions apart.
- `min` (default 2) is the fewest edges that merge. Edges that end in a folded group always merge.
- `foldedAsOne: true`, next to a `by`, draws the edges that end in a folded group as one aggregated edge whatever their value. That line has no `value`, so give a channel that reads it a fallback.
- Merging is per mark, so an aggregated edge stays in the layer of its mark.

What it reads and shows:

- The channels and styles of `aggregate` read an `AggregateEdge`: `id`, `source`, `target`, `count`, `keys`, `data`, `forward`, `backward` (each `{ count, keys, data }`), and `value` when `by` is set. It is read again whenever one of its edges changes, arrives or leaves.
- Without `aggregate`, it takes the look of its first merged edge, and labels show only when it stands for one edge. Looks set by key apply through the merged edges (core skill, `references/looks.md`).
- To reuse option functions, type them with `AggregateEdge<Link>`, exported from the main entry.

What it answers:

- Picking returns the first edge, with `target.aggregate` holding all of them. Clicking selects every merged edge, and the line shows the states of any of its edges. It hides when all its edges hide.
- `aggregate.id` names the aggregated edge: it stays the same while the edge joins the same ends, whichever edges it merges.

Three options go further, each with its reference to read first:

- `merge: { directed: false, halves: true }` makes each half of a two-way line pick, select and show states for its own direction: [references/two-way-lines.md](references/two-way-lines.md).
- `aggregateMembers: 'window'` makes `count`, `keys` and `data` follow the time window: [references/windowed-aggregates.md](references/windowed-aggregates.md).
- `interaction: { openMerges: true }` lets a double-click open one aggregated edge into its edges, and `graph.merges` does it from code: [references/open-merges.md](references/open-merges.md).

### One edge between two groups

By default an edge between two unfolded groups goes from member to member across both containers. `betweenGroups: 'groups'` draws it between the groups, border to border: each end rises to the child of the innermost group that holds both ends, and edges that rise to the same two children draw as one aggregated edge.

```ts
import { edges } from '@bruno00o/graph'

type Link = { id: string; from: string; to: string }
const links: Link[] = []

edges(links, {
  source: 'from',
  target: 'to',
  betweenGroups: 'groups',
  merge: { directed: false },
  aggregate: { width: (aggregate) => Math.sqrt(aggregate.count) * 2 },
})
```

- Even a single edge makes an aggregated edge, with `count` 1: `merge.min` does not apply here. Style it with `aggregate`, split it with `merge.by`.
- Edges inside one group still join their members. The edges between groups are not bundled, routed or bridged, and layouts still read the edges of the data, member to member.

### Hide without losing state

A state with `hide: true` takes its members out of the drawing: not drawn, labeled, picked, reached by keyboard or lasso, nor exported. Legend, minimap and hulls leave them out, and the edges of a hidden node hide with it. They keep their position, selection, other states and place in layouts, and return as they were. A hidden container still shows its children.

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; weight: number }
const items: Item[] = []

const definition = defineGraph({
  marks: [nodes(items)],
  states: { off: { hide: true } },
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Sample graph' })

graph.states.set('off', { nodes: items.filter((item) => item.weight < 3).map((item) => item.id) })
graph.states.clear('off')
```

Use it to filter in the UI. To remove elements from layouts and counts, filter the data array instead. A legend whose `hidden` option names a `hide: true` state filters the graph from the legend (tools skill). Groups made by zoom count hidden nodes unless `createZoomClusters` gets `filtered: true` (view skill).

### Unfolding, layouts and room

- By default a fold, an unfold, or a change of `groups()` or `merge` places only the nodes never shown before. `force` leaves the others still, except those the group pushes aside, but `layers`, `tree`, `indentedTree`, `grid`, `rings`, `radial` and `geo` lay out every free node again to place them: with `layers`, `keepPositions: true` opens the group in place (layouts skill). `relayout: true` in `defineGraph` runs the layout again over every node it may move. Layouts keep unfolded groups whole at every level, padding included.
- On unfolding, nodes return where they were, shifted by how far the group moved while folded, and glide out. Nodes placed by `x` and `y` stay where the data puts them, and a node never shown appears around its group. Members restored by `initialPositions` appear at their restored place.
- With a layout in the definition, or in any group, an unfolding group pushes aside what it covers.
- `groupRoom: true` in `defineGraph` also makes room, without any layout, when members arrive in an unfolded group or a `layout.run` with `keys` moves them, and gives it back on folding. Read [references/group-room.md](references/group-room.md) before turning it on.

## Common Mistakes

### HIGH Passing a string to `fold`, `unfold` or `set`

These take a list of keys (`KeyList`). In plain JavaScript, or through a cast, a string is read as its characters, folds nothing useful and warns once in development. Write `graph.groups.fold(['sector-a'])`.

```ts expect-error=TS2345
import type { GraphInstance } from '@bruno00o/graph'

export const wrong = (graph: GraphInstance) => graph.groups.fold('sector-a')
```

### HIGH Building the key of a `groups()` node by hand

Guessing the key of a group node (`'sectors:north'`) matches nothing: the fold is silently ignored. Use `graph.groups.keyOf(name, value, parent?)`, `target.key` or `graph.groups.folded()`.

### HIGH Expecting folding or merging to relayout

Folding, unfolding and a change of `groups()` or `merge` start a layout only for nodes never shown before. For the whole layout to run each time, set `relayout: true`, or call `graph.layout.run()`.

### MEDIUM Reading `shownAs` as visibility

`graph.groups.shownAs(key)` answers for folding only. A node that a layer, a zoom range, the time window or a `hide` state hides still gives its own key, so anchoring or fitting on that answer points at nothing drawn. Check `graph.isShown({ kind: 'node', key: shown })` on the key it returns.

### MEDIUM Giving `groups()` a different array than the items mark

A copy or a filtered array builds groups from other items, so counts and members drift from what the nodes show. Pass the same array or the same live source to both.

### MEDIUM Setting a controlled `folded` after mount

Folding is controlled or not for the life of the graph, decided at mount. Starting with `undefined` and setting `folded` later does not take control. Pass the initial array at mount, or `initialFolded` for an uncontrolled start.

### MEDIUM Expecting `foldedAsOne` to merge without `by`

`foldedAsOne` only changes how a `by` split treats the edges toward a folded group. Without `by` those edges already merge, and nothing changes. The groups that `betweenGroups: 'groups'` draws as boxes are not folded groups.

### MEDIUM Identifying an aggregated edge by its first key

`target.key` and `aggregate.keys[0]` are the first merged edge: they change when that edge leaves or another arrives first, so a panel kept on them loses its edge. Key it on `aggregate.id`.

```ts
import type { GraphInstance } from '@bruno00o/graph'

export function panelKey(graph: GraphInstance): () => string | null {
  let openId: string | null = null
  graph.on('click', ({ target }) => {
    if (target?.kind === 'edge' && target.aggregate) openId = target.aggregate.id
  })
  return () => openId
}
```

### MEDIUM Rebuilding `by` or `merge.by` functions in render

`groups()` and `merge` compare functions by identity. A new `by` function in a definition rebuilt on every render regroups every item each time. Declare `by`, and the options passed to `aggregate`, once.

### MEDIUM Typing `aggregate` against the edge item

`aggregate` channels read an `AggregateEdge<Link>`, not a `Link`: write `(aggregate) => aggregate.data[0]?.kind` for a field of the first merged edge. `key`, `source`, `target`, `name`, `layer`, `supportedBy`, `merge` and `aggregate` are not options of `aggregate`.

### MEDIUM Expecting merged edges across marks or layers

Edges merge mark by mark, which also keeps each in its own layer. Put the edges to merge in one mark.

### MEDIUM Labels missing on an aggregated edge

A merged edge shows a label only when it stands for one edge, unless `aggregate` gives `label` (or end labels). Give `aggregate.label` for counts.

### MEDIUM Using `hide` to shrink the layout

A hidden element stays in layouts, counts as data, and keeps its selection. To drop it from the layout, filter the array passed to the mark.

### MEDIUM Groups on a map

Groups work on a map and need no coordinates; the container `padding` is in pixels there. A node mark that is a group but has no `longitude`, `latitude` or `units` stays in world units, huge at map zooms: give it `units: 'screen'`. Only `groups()` inherits the units of its members.

## Completion

The task is done when:

- `graph.issues()` has no `missing-parent` or `parent-cycle`;
- `fold`, `unfold` and `set` get arrays of keys, and group keys come from `keyOf`, events or `folded()`;
- a layout that must follow folds has `relayout: true`;
- controlled folding is initialized before the first render and answers every `onFoldChange`;
- merge options and `by` functions are declared once, panels on aggregated edges are keyed by `aggregate.id`, and `tsc` passes with no cast on `AggregateEdge`.

## References

Every page has a Markdown version: add `.md` to its URL. The site documents the latest release.

- Guides: [Groups](https://bruno00o.github.io/graph/docs/groups), [Transformations](https://bruno00o.github.io/graph/docs/transformations), [groups in layouts](https://bruno00o.github.io/graph/docs/layout#groups)
- API: [groups](https://bruno00o.github.io/graph/docs/api/groups), [edges](https://bruno00o.github.io/graph/docs/api/edges), [GraphInstance](https://bruno00o.github.io/graph/docs/api/graph-instance)
- Examples: [nested groups](https://bruno00o.github.io/graph/examples/nested-groups), [group by a field](https://bruno00o.github.io/graph/examples/group-by-field), [merge by kind](https://bruno00o.github.io/graph/examples/merge-by-kind), [layouts per group](https://bruno00o.github.io/graph/examples/group-layouts), [transformations](https://bruno00o.github.io/graph/examples/transformations), [lay out again after a fold](https://bruno00o.github.io/graph/examples/relayout-on-fold), [filter with a hidden state](https://bruno00o.github.io/graph/examples/threshold-filter), [group tree beside the graph](https://bruno00o.github.io/graph/examples/group-tree), [forces with groups](https://bruno00o.github.io/graph/examples/force-with-groups)
