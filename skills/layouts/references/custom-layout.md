# Write a custom layout

```ts
import type { Layout } from '@bruno00o/graph'

export function circle(radius = 300): Layout {
  return {
    name: 'circle',
    options: { radius },
    start(graph, listener) {
      const xy = graph.xy.slice()
      const free: number[] = []
      for (let index = 0; index < graph.capacity; index++) {
        if (graph.alive[index] === 1 && graph.movable[index] === 1) free.push(index)
      }
      free.forEach((index, at) => {
        const angle = (at / free.length) * Math.PI * 2
        xy[index * 2] = Math.cos(angle) * radius
        xy[index * 2 + 1] = Math.sin(angle) * radius
      })
      listener.end(xy)
      return { pin: () => {}, stop: () => {} }
    },
  }
}
```

## What `start` receives

`start(graph, listener)` gets a `LayoutGraph` of arrays indexed by the internal node index:

- `capacity`, `alive`, `movable`, `xy` (two numbers per node), `radius`, and `extents` when some node is a box.
- `edges`, pairs of indices with loops left out. `edgeDatum?.(edge)` gives the item of an edge ([layer-edges.md](layer-edges.md) has an example).
- `keys`, and `datum(index)` for the item.
- `groups`, the unfolded groups. A layout that ignores it still works, but does not keep containers apart.
- `work`: `{ slice, workers }`, the longest stretch in milliseconds before giving the event loop back, and whether a Web Worker may start. Read it instead of hard-coding a budget or a `Worker`: a graph without a page has none.
- `blocks` and `container`, set when the layout serves a `container.layout`. A block is a node as large as the group it stands for (`size` per index, `items(index)`, `keys(index)`), and `container` is the group the layout runs inside (key, item, circle). A layout that ignores them still works.

## What it reports

- `listener.progress(xy, progress)` as often as you like, then `listener.end(xy)` once. Each array holds `capacity × 2` numbers, every node, and non-movable nodes must stay where they are. A node given an `x` or `y` that is not finite stays where it is, with one warning per run in development.
- Ending without `progress`, or with `listener.end(xy, { glide: true })`, makes nodes glide to the result.
- A run that fails later (in a worker, a timer) calls `listener.fail?.(error)` instead of `end`: `completed: false`, the `error` on `layoutend`, nodes left in place. A throw from `start` itself ends the run the same way.

## What it returns and declares

- `pin(index, x, y)` is called when a node is dragged or set during the run, and `stop()` when the run ends early: do not call the listener after it. A layout that ends at once can leave both empty.
- `name` and `options` decide whether a new definition lays out again. Options are compared one by one, an array of keys, names or numbers by its content and any other object by identity: keep options a flat object.
- `incremental: false` lays out every free node again when nodes arrive. `graph.placed` then holds where each node was, or was gliding to (`x` and `y` per index, `NaN` for a node that arrives): read it to move placed nodes as little as possible. A group that has just unfolded has the place of its folded node. It is missing for every other run.
- `turns` says how a block may be turned to face its neighbors when the layout places the members of a group: `'free'`, `'flip'` or `'none'` (default).

## Common mistakes

### MEDIUM Keeping a node index in a custom layout

A `compute` with `keys` and `others: 'ignored'` hands the layout indices renumbered from 0, so an index kept in a cache or a closure from one call to the next names another node. Key the cache by `graph.keys[index]`.
