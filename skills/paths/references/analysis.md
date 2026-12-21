# Measure components, cores and node rank

`components`, `cores` and `nodeRank` come from `@bruno00o/graph/analysis`. They take a mounted graph, a graph of `createGraph` (headless skill) or a path finder as first argument, and return a frozen result.

```ts
import { createPathFinder, edges, nodes } from '@bruno00o/graph'
import { components, cores, nodeRank } from '@bruno00o/graph/analysis'

type Item = { id: string; label: string }
type Link = { id: string; from: string; to: string; strength: number }

declare const items: Item[]
declare const links: Link[]

const finder = createPathFinder({
  marks: [edges(links, { source: 'from', target: 'to' }), nodes(items)],
})

const parts = components(finder)
const strong = components(finder, { direction: 'forward' })
const k = cores(finder)
const rank = nodeRank(finder, { weight: 'strength', damping: 0.85 })

console.log(parts.count, parts.groups[0], parts.of('a'), strong.count)
console.log(k.max, k.of('a'), k.keys(k.max))
console.log(rank.of('a'), rank.top(10), rank.iterations, rank.converged)
finder.destroy()
```

- **`components`**: `groups` lists the keys of each component, the largest first; `of(key)` is the index in `groups`, -1 for an unknown or left-out key. Direction is ignored by default; `direction: 'forward'` gives the strongly connected components, where every node reaches every other.
- **`cores`**: the core number of a node is the largest `k` such that it belongs to a group where every node has at least `k` neighbors. Direction is ignored, and two parallel edges count for two. `of(key)` is -1 for an unknown key, `keys(k)` lists the nodes of core `k` or more.
- **`nodeRank`**: a whole of 1 spread over the nodes, passed along the edges and split by their weights. `of(key)` is a share (0 for an unknown key), `top(n)` the `n` highest. `direction` is `'forward'` (default), `'backward'` or `'both'`; `damping` is strictly between 0 and 1; `weight` is read as in `shortest`. It stops under `tolerance` (1e-6) or after `maxIterations` (100), and `converged` says which.
- `nodes`, `edges` and `visible` mean what they mean for `shortest`.
- The same object comes back while the data and the options are the same, functions compared by identity: declare `nodes`, `edges` and `weight` functions once. With `visible: true` nothing is kept. A first call takes up to half a second on a million edges.
- On a destroyed graph or finder the result is empty.

## Color, size and fold by a measure

A result is a plain object read by your accessors:

```ts
import { createPathFinder, defineGraph, edges, groups, mountGraph, nodes } from '@bruno00o/graph'
import { components, nodeRank } from '@bruno00o/graph/analysis'

type Item = { id: string; label: string }
type Link = { id: string; from: string; to: string }

declare const items: Item[]
declare const links: Link[]

const finder = createPathFinder({
  marks: [edges(links, { source: 'from', target: 'to' }), nodes(items)],
})
const found = components(finder)
const rank = nodeRank(finder)
finder.destroy()

const withPart = items.map((item) => ({ ...item, part: found.of(item.id) }))

const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [
      edges(links, { source: 'from', target: 'to' }),
      groups(withPart, { by: 'part', name: 'parts' }),
      nodes(withPart, {
        label: 'label',
        fill: (item) => `var(--graph-cat-${(item.part % 8) + 1})`,
        size: (item) => rank.of(item.id),
      }),
    ],
  }),
  ariaLabel: 'Graph by component',
})
```

Measuring on a finder made from the same marks avoids mounting twice. `graph.update({ definition })` needs the same kinds of marks as the mounted definition: to add a `groups()` mark later, mount with it from the start, or remount. On a mounted graph, `components(graph)` works the same and suits accessors that do not change the marks.

An accessor that reads a result keeps reading that object: after the data changes, call the measure again (cached calls are free) and pass a new definition, otherwise colors and sizes follow the old graph.

## Mistakes

### HIGH Importing the measures from the main entry point

`components`, `cores` and `nodeRank` live only in `@bruno00o/graph/analysis`, so graphs that do not measure carry none of them.

```ts expect-error=TS2305
import { components } from '@bruno00o/graph'
```

### MEDIUM Reading a rank as a score of 0 to 1 per node

The ranks sum to 1 over the taken nodes: on 10,000 nodes, a typical rank is near 0.0001. Compare ranks with each other (`top(n)`, a size scale), or multiply by the node count for a value around 1.

### MEDIUM Keeping a result after the data changed

A result describes the graph at the time of the call. Call the measure again after a change and rebuild the accessors that read it.
