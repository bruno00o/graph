# Find the nodes with two ways out

`ways` and `twoWays`, from `@bruno00o/graph/ways`, take a mounted graph, a graph of `createGraph` or a path finder as first argument. They ignore edge direction and take the `nodes`, `edges` and `visible` options of `shortest`. `exits` is a function of the node item and key, or a list of keys.

```ts
import { createPathFinder, edges, nodes } from '@bruno00o/graph'
import { twoWays, ways } from '@bruno00o/graph/ways'

type Spot = { id: string; exit: boolean }
type Link = { id: string; from: string; to: string; meters: number }

declare const spots: Spot[]
declare const links: Link[]

const finder = createPathFinder({
  marks: [nodes(spots), edges(links, { source: 'from', target: 'to' })],
})
const isExit = (spot: Spot) => spot.exit

const found = ways(finder, { exits: isExit })
for (const one of found.one) console.log(one.key, 'depends on', one.through)
for (const chain of found.chains) console.log(chain.nodes, chain.ends, chain.covered)

const two = twoWays(finder, 'n4', { exits: isExit, weight: 'meters' })
if (two) console.log(two[0].nodes, two[1].nodes)
finder.destroy()
```

`ways` sorts the nodes, exits excluded:

- `two`: nodes with two separate ways out to two distinct exits.
- `one`: `{ key, through }`, every path from `key` to an exit passes through `through`.
- `none`: nodes with no exit in reach.
- `chains`: the chains of nodes between exits, `{ nodes, edges, ends, covered }`, covered first. `edges` has one more key than `nodes`. A chain that comes back to its own exit has the same exit twice in `ends` and `covered: false`. To draw the chains, see the `chains` layout (layouts skill).
- `weak`: the nodes and edges whose loss cuts a node off from every exit.

`twoWays(graph, from, options)` returns the two cheapest paths to two distinct exits with no node in common, or `null`. `weight` works as in `shortest`.

By default two ways share no node. `failure: 'edge'` lets them share nodes but no edge or exit, so more nodes land in `two`.

## Mistakes

### HIGH Importing `ways` from the main entry point

`ways` and `twoWays` live only in `@bruno00o/graph/ways`.

```ts expect-error=TS2305
import { ways } from '@bruno00o/graph'
```

### MEDIUM A new `exits` function on every call

`ways` returns the same object while the data and the options are the same, functions compared by identity, and never with `visible: true`. An inline `exits: (item) => item.exit` in an event handler or a render runs the analysis again each time, up to a few tenths of a second on very large graphs. Declare the function once, and call `ways` when the data changes.
