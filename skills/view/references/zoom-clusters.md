# Group nodes by zoom

`zoomClusters`, from `@bruno00o/graph/clusters`, groups the nodes that are close on screen, level by level of zoom, and merges the edges between groups. It reads the positions of the nodes once and returns plain data: two arrays to draw with two more marks, and the zoom from which each node of the data shows alone. Nothing moves when the zoom changes; the marks hide and fade the elements by their `minZoom` and `maxZoom`.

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

- `zoomClusters(nodes, options)` groups nodes alone; `zoomClusters(nodes, edges, options)` also merges edges and needs `source` and `target`, or it throws a `TypeError`. `key`, `x`, `y`, `longitude`, `latitude`, `edgeKey` read the items as `nodes()` and `edges()` do; items without a key, or whose key comes again, are left out.
- Each level is one zoom doubling. At each level the nodes within `radius` screen pixels (60) of each other join one group, at the mean of their positions, and the groups of a level gather those of the finer one. `coarsestZoom` and `finestZoom` bound the levels; by default they follow the data, at most 24 doublings apart. `levels` lists where each level starts, `finestZoom` where grouping stops.
- A `ClusterNode` has `key`, `count`, `members`, `x`, `y` (world units), `minZoom`, `maxZoom`, and `longitude`, `latitude` in degrees when the nodes are placed in degrees or the followed graph draws on a map: place the mark of the groups by `longitude`/`latitude` there, by `x`/`y` elsewhere. A `ClusterEdge` has `key`, `source`, `target` (a group or a node of the data), `count`, `members`, `minZoom`, `maxZoom`. Keys never meet a key of the data and come back the same for the same data.
- `minZoomOf(key)` is the `minZoom` of a node of the data: `null` for a node never grouped, without a finite position or unknown. An edge of the data shows only when both its ends show alone, since an edge hides with a hidden end.
- `crossFade` (default `true`) widens every range by the fade, a quarter of a zoom doubling, on each side: at each limit one level is always fully drawn, and within the band a node may show twice, alone and in its group. With `false`, each node shows once at any zoom, but the view is nearly empty at each limit.
- By default the two directions between two groups stay apart and make two merged edges; with `directed: false` they merge into one edge whose `source` and `target` follow no direction.
- Nodes at the very same point stay in one group up to `finestZoom`. With `spread` in the definition (map skill) they move apart past it, but a group at that point takes a seat on their ring too: drawn off its place below `maxZoom`, it leaves a gap among them past it. Give the mark of the groups `spread: false`.
- Nodes placed by `longitude` and `latitude` are grouped on the world of 512 units of the map (map skill), where the zoom of the graph is 2 to the power of the map zoom. Nothing wraps at the antimeridian.
- Merged edges add up: about 1.7 per edge of the data when edges link close nodes, about 5 when they link far ones, all drawn on the GPU. In Node, 100,000 nodes and 200,000 edges take 0.4 s; 500,000 nodes and 1,000,000 edges 3.2 to 3.7 s.

## Keep the groups in step with a layout and drags

`createZoomClusters(options)` makes the same groups as live sources and computes them again from the positions of a graph each time it rests: after a layout run, a drag, or nodes that arrive or leave.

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

- Options are those of `zoomClusters` without the accessors of positions and edges: `key` (`'id'`) reads the key of an item for `clusters.minZoom`, and `radius`, `coarsestZoom`, `finestZoom`, `crossFade`, `directed` work the same. Groups, merged edges, `minZoomOf`, `levels` and `finestZoom` equal those of `zoomClusters` on the positions where the graph rests.
- `follow(graph, { nodes, edges })` takes mark names, typed from the definition: an unknown name does not compile, and throws a `TypeError` in untyped code, as does a second `follow` before `stop()`. Destroying the graph stops it too; the groups stay as they were.
- `createZoomClusters`, `follow` and their types are experimental: their shape may change in a minor version. `zoomClusters` is stable.
- Nothing is computed during a layout run, a glide, a wait for data or a drag. The groups show once the graph first rests. Between two computations each group is drawn at the mean of its members, one frame behind, with no `positionchange`. Dropping a group moves its members by the same distance.
- Groups and merged edges that come back the same keep their objects, so the graph reads again only those that change, and refreshes only the nodes whose `minZoom` changes.
- `clusters.layout(layout)` hides the groups and merged edges from the layout, and skips a run of a layout with `incremental: false` (`layers`, `grid`, `radial`) whose input has not changed. The same layout by name and options gives the same wrapped object. Not for `container.layout`.
- Each computation runs in a worker when the page can start one, on the main thread in slices of a few milliseconds when it cannot (no `Worker`, a CSP that refuses `blob:` workers, a worker that fails), and at once in a `/headless` script. All give the same groups and keys. Nodes that move during a computation drop it; it starts again at the next rest. Large changes reach the graph in short batches: read the groups after `await clusters.settled()`, never right after the first source change.
- `nodes` takes a name or a list of names. The nodes of the listed marks are grouped together, as one mark holding them all. A listed mark of `groups()` makes each of its groups one element: folded, it weighs its `count`, so a group of zoom sits at the weighted mean of its elements and its `count` is the number of data nodes it holds, while its `members` are the keys shown (stacks and nodes alone). Unfolded, a stack stays one element of the same weight at the mean of its members before `spread`; its members are never elements of their own and take the zoom of the stack from `clusters.minZoom`, which reads the key of a `NodeGroup` on its own. A node that its data moves out of a stack becomes an element of its own at the next computation. Dropping a group moves the members of its unfolded stacks, and its folded stacks as single nodes. Merged edges count the edges drawn: the edges toward a folded stack count once.
- A view framed on its own can stop within the fade band of a level, where two levels show at once, one disc partly behind the other. After `await clusters.settled()`, set the zoom to the middle of a level, `level * Math.SQRT2` from `clusters.levels`.

## Mistakes

### HIGH Clusters made once and positions that change after

`zoomClusters` reads positions when it runs. After a layout, a drag that ends or new data, the groups sit at the old places. Use `createZoomClusters` and `follow`, or run `zoomClusters` again on the new positions and pass the new arrays to the marks. Nodes without coordinates are never grouped: with `zoomClusters`, lay them out first (`graph.layout.compute`) and cluster the result.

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

The groups are nodes and the merged edges are edges: a bare layout lets each group pull its members together and push the other nodes away, and a layout that places every node again (`layers`, `grid`, `radial`) runs again for each new set of groups. `clusters.layout` hides them and skips a run whose input did not change.

### MEDIUM Wrapping `clusters.minZoom` in a new function

`minZoom: (item) => clusters.minZoom(item)` written inside a function that builds the definition makes a new function at each update, and the graph restyles every node of the mark. Pass `clusters.minZoom` as it is: it is always the same function, and the follower refreshes the nodes whose zoom changes.

### MEDIUM Reading the groups right after a change

The groups wait for the graph to rest: right after `layout.run()`, a drag or new data they are those of the last rest. `await clusters.settled()` before reading them, `minZoomOf` or exporting.

### MEDIUM Following the nodes without their stacks

With nodes stacked by `groups()`, `follow(graph, { nodes: 'spots' })` reads only the nodes shown alone: the members of a folded stack are hidden, so they are absent, and the stacks get no zoom and show at every zoom. Following the stacks alone leaves the nodes alone without a zoom. Name both marks, `follow(graph, { nodes: ['spots', 'stacks'] })`, and give `clusters.minZoom` to the `minZoom` of both, so that the members of an unfolded stack hide with it.

### MEDIUM Groups sized in world units

Without `units: 'screen'`, a group sized from its `count` grows and shrinks with the zoom, while the clustering radius is in screen pixels. Draw the groups in screen units.

### MEDIUM Folding groups of `parent` or `groups()` by zoom instead

`zoomClusters` changes nothing in the data, the layout or the folds: it hides and shows by zoom. Folding real groups on `viewchange` changes the drawn nodes and runs layouts again. Use `zoomClusters` for groups that follow the screen distance, folds for groups that follow the data.
