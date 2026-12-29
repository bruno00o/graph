# Group nodes by zoom

`zoomClusters`, from `@bruno00o/graph/clusters`, groups the nodes that are close on screen, level by level of zoom, and merges the edges between groups. It reads the positions once and returns plain data: two arrays to draw with two more marks, and the zoom from which each node of the data shows alone.

## Contents

- Groups made once
- Keep the groups in step with a layout and drags
- Stacks made by `groups()`
- Leave hidden nodes out
- Mistakes

## Groups made once

```ts
import { defineGraph, edges, mountGraph, nodes, raw } from '@bruno00o/graph'
import { zoomClusters } from '@bruno00o/graph/clusters'

type Place = { id: string; x: number; y: number }
type Link = { id: string; from: string; to: string }

declare const places: Place[]
declare const links: Link[]

const clusters = zoomClusters(places, links, { source: 'from', target: 'to', radius: 60 })

const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [
      edges(clusters.edges, {
        key: 'key',
        source: 'source',
        target: 'target',
        width: raw((edge) => Math.min(8, 1 + Math.log2(edge.count))),
        minZoom: (edge) => edge.minZoom,
        maxZoom: (edge) => edge.maxZoom,
      }),
      edges(links, { source: 'from', target: 'to' }),
      nodes(clusters.nodes, {
        name: 'groups',
        key: 'key',
        x: 'x',
        y: 'y',
        units: 'screen',
        size: raw((group) => Math.min(56, 12 + 4.5 * Math.log2(group.count))),
        label: { text: (group) => String(group.count), placement: 'center' },
        minZoom: (group) => group.minZoom,
        maxZoom: (group) => group.maxZoom,
      }),
      nodes(places, { x: 'x', y: 'y', minZoom: (place) => clusters.minZoomOf(place.id) }),
    ],
  }),
  ariaLabel: 'Places grouped by zoom',
})

graph.on('click', ({ target }) => {
  if (target?.kind === 'node' && target.mark === 'groups') {
    graph.view.fit({ nodes: target.datum.members, duration: 600 })
  }
})
```

- `zoomClusters(nodes, options)` groups nodes alone; `zoomClusters(nodes, edges, options)` also merges edges and needs `source` and `target`. `key`, `x`, `y`, `longitude`, `latitude` and `edgeKey` read the items as `nodes()` and `edges()` do. Items without a key, or whose key comes again, are left out.
- Each level is one zoom doubling. At each level the nodes within `radius` screen pixels (60) of each other join one group, at the mean of their positions. `coarsestZoom` and `finestZoom` bound the levels, which follow the data by default.
- A `ClusterNode` has `key`, `count`, `members`, `x`, `y`, `minZoom`, `maxZoom`, and `longitude`, `latitude` when the nodes are placed in degrees or the followed graph is on a map: place the mark of the groups by `longitude` and `latitude` there. A `ClusterEdge` has `key`, `source`, `target`, `count`, `members`, `minZoom`, `maxZoom`. Keys never meet a key of the data and come back the same for the same data.
- `minZoomOf(key)` is the `minZoom` of a node of the data, `null` for one never grouped.
- `crossFade` (default `true`) always keeps one level fully drawn, so within the fade band a node may show twice, alone and in its group. With `false`, each node shows once, but the view is nearly empty at each limit.
- With `directed: false`, the two directions between two groups merge into one edge.
- Nodes at the very same point stay in one group up to `finestZoom`. With `spread` in the definition (map skill) they move apart past it: give the mark of the groups `spread: false`, so that a group does not take a seat among them.
- On a map, nodes are grouped on its world of 512 units, and nothing wraps at the antimeridian.
- 100,000 nodes and 200,000 edges take under half a second. Beyond that, run it in a worker or use `createZoomClusters`, which does.

## Keep the groups in step with a layout and drags

`createZoomClusters(options)` makes the same groups as live sources and computes them again each time the graph rests: after a layout run, a drag, or nodes that arrive or leave. It and its types are experimental; `zoomClusters` is stable.

```ts
import { defineGraph, edges, mountGraph, nodes, raw } from '@bruno00o/graph'
import { createZoomClusters } from '@bruno00o/graph/clusters'
import { force } from '@bruno00o/graph/layouts/force'

type Item = { id: string }
type Link = { id: string; from: string; to: string }

declare const items: Item[]
declare const links: Link[]

const clusters = createZoomClusters<Item>({ radius: 60 })

const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [
      edges(clusters.edges, {
        source: 'source',
        target: 'target',
        minZoom: (edge) => edge.minZoom,
        maxZoom: (edge) => edge.maxZoom,
      }),
      edges(links, { name: 'links', source: 'from', target: 'to' }),
      nodes(clusters.nodes, {
        name: 'groups',
        x: 'x',
        y: 'y',
        units: 'screen',
        size: raw((group) => Math.min(56, 12 + 4.5 * Math.log2(group.count))),
        minZoom: (group) => group.minZoom,
        maxZoom: (group) => group.maxZoom,
      }),
      nodes(items, { name: 'items', minZoom: clusters.minZoom }),
    ],
    layout: clusters.layout(force()),
  }),
  ariaLabel: 'Nodes grouped by zoom',
})

const { stop } = clusters.follow(graph, { nodes: 'items', edges: 'links' })
await clusters.settled()
```

- `follow(graph, { nodes, edges })` takes mark names, checked by the types. A second `follow` before `stop()` throws. Destroying the graph stops it too.
- Give the marks of the data `minZoom: clusters.minZoom`, and wrap the layout in `clusters.layout(layout)`, which hides the groups and merged edges from it. It is not for `container.layout`.
- The groups show once the graph first rests. While nodes move, each group is drawn at the mean of its members, with no `positionchange`. Dropping a group moves its members by the same distance.
- The work runs in a worker, or in short slices on the page when no worker can start, and at once in a `/headless` script.
- A view framed on its own can stop where two levels show at once. After `await clusters.settled()`, set the zoom to the middle of a level, `level * Math.SQRT2` from `clusters.levels`.

## Stacks made by `groups()`

`nodes` also takes a list of names: the nodes of the listed marks are grouped together. A listed mark of `groups()` makes each stack one element.

- A stack weighs its `count`, so the `count` of a group of zoom is the number of data nodes it holds. Its `members` are the keys shown (stacks and nodes alone).
- An unfolded stack stays one element, at the mean of its members, which take their zoom from `clusters.minZoom` like the stack.
- Dropping a group moves the members of its unfolded stacks, and its folded stacks as single nodes. The edges toward a folded stack count once.

## Leave hidden nodes out

By default a group counts every node of the marks it follows, those that a filter hides included. With `filtered: true`, `createZoomClusters` holds only what the states with `hide`, the layers and the time window leave: counts, places, members and merged edges.

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'
import { createZoomClusters } from '@bruno00o/graph/clusters'

type Item = { id: string; x: number; y: number; kind: string }
declare const items: Item[]

const clusters = createZoomClusters<Item>({ filtered: true })

const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [
      nodes(clusters.nodes, {
        name: 'groups',
        x: 'x',
        y: 'y',
        units: 'screen',
        label: { text: (group) => String(group.count), placement: 'center' },
        minZoom: (group) => group.minZoom,
        maxZoom: (group) => group.maxZoom,
      }),
      nodes(items, { name: 'items', x: 'x', y: 'y', minZoom: clusters.minZoom }),
    ],
    states: { off: { hide: true } },
    layout: null,
  }),
  ariaLabel: 'Filtered nodes grouped by zoom',
})
clusters.follow(graph, { nodes: 'items' })

export function showOnly(kind: string) {
  const off = items.filter((item) => item.kind !== kind)
  graph.states.set('off', { nodes: off.map((item) => item.id) })
}
```

- The groups are computed again at the next rest after the filter changes: `await clusters.settled()` before reading a count. While the time window plays, they can wait until it stops.
- Hidden nodes stay in the layout and do not move with a dropped group, except those of its unfolded stacks. `minZoomOf` gives `null` for them.
- A stack weighs its nodes left, but its own `count` still tells all its nodes. A folded stack whose nodes are all hidden joins no group and is still drawn: put its key, `graph.groups.keyOf(mark, value)`, in the state too.
- `zoomClusters` knows no graph: pass it the nodes already filtered.

## Mistakes

### HIGH Clusters made once and positions that change after

`zoomClusters` reads positions when it runs: after a layout, a drag or new data, the groups sit at the old places. Use `createZoomClusters` and `follow`, or run `zoomClusters` again and pass the new arrays to the marks. Nodes without coordinates are never grouped: lay them out first (`graph.layout.compute`) and cluster the result.

### HIGH A layout that sees the groups

Wrong:

```ts
import { defineGraph, edges, nodes } from '@bruno00o/graph'
import { createZoomClusters } from '@bruno00o/graph/clusters'
import { force } from '@bruno00o/graph/layouts/force'

type Item = { id: string }
declare const items: Item[]

const clusters = createZoomClusters<Item>()
defineGraph({
  marks: [
    edges(clusters.edges, { source: 'source', target: 'target' }),
    nodes(clusters.nodes, { x: 'x', y: 'y' }),
    nodes(items, { name: 'items', minZoom: clusters.minZoom }),
  ],
  layout: force(),
})
```

Correct:

```ts
import { defineGraph, edges, nodes } from '@bruno00o/graph'
import { createZoomClusters } from '@bruno00o/graph/clusters'
import { force } from '@bruno00o/graph/layouts/force'

type Item = { id: string }
declare const items: Item[]

const clusters = createZoomClusters<Item>()
defineGraph({
  marks: [
    edges(clusters.edges, { source: 'source', target: 'target' }),
    nodes(clusters.nodes, { x: 'x', y: 'y' }),
    nodes(items, { name: 'items', minZoom: clusters.minZoom }),
  ],
  layout: clusters.layout(force()),
})
```

A bare layout lets each group pull its members together and push the other nodes away, and a layout that places every node again (`layers`, `tree`, `indentedTree`, `grid`, `radial`) runs again for each new set of groups. `clusters.layout` hides the groups and skips a run whose input did not change.

### MEDIUM Wrapping `clusters.minZoom` in a new function

`minZoom: (item) => clusters.minZoom(item)` written inside a function that builds the definition makes a new function at each update, and the graph restyles every node of the mark. Pass `clusters.minZoom` as it is: it is always the same function, and the follower refreshes the nodes whose zoom changes.

### MEDIUM Reading the groups right after a change

The groups wait for the graph to rest: right after `layout.run()`, a drag or new data they are those of the last rest. `await clusters.settled()` before reading them, `minZoomOf` or exporting.

### MEDIUM Following the nodes without their stacks

With nodes stacked by `groups()`, `follow(graph, { nodes: 'spots' })` reads only the nodes shown alone, so the stacks show at every zoom. Name both marks, `follow(graph, { nodes: ['spots', 'stacks'] })`, and give `clusters.minZoom` to the `minZoom` of both.

### MEDIUM A filter that the groups do not follow

Without `filtered: true`, the groups keep counting the nodes that a `hide` state, a layer or the time window hides, so `count` does not match what shows up close. Filtering by `others: { hide: true }` hides the groups too, since their keys are not members of the state. Set `filtered: true` and put the unwanted nodes in a state with `hide: true`.

### MEDIUM Groups sized in world units

Without `units: 'screen'`, a group sized from its `count` grows and shrinks with the zoom, while the clustering radius is in screen pixels. Draw the groups in screen units.

### MEDIUM Folding groups of `parent` or `groups()` by zoom instead

`zoomClusters` changes nothing in the data, the layout or the folds: it hides and shows by zoom. Folding real groups on `viewchange` changes the drawn nodes and runs layouts again. Use `zoomClusters` for groups that follow the screen distance, folds for groups that follow the data.
