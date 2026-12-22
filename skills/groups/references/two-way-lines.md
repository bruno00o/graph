# One direction per half of a merged line

With `merge: { directed: false }`, a two-way line is one target: a click selects every merged edge. Add `halves: true` and an aggregated edge that has edges both ways is drawn as two halves, each acting for its own direction.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
type Link = { id: string; from: string; to: string }

const items: Item[] = []
const links: Link[] = []

const definition = defineGraph({
  marks: [
    edges(links, {
      source: 'from',
      target: 'to',
      arrow: 'target',
      merge: { directed: false, halves: true },
      aggregate: {
        ends: {
          target: { stroke: 'var(--graph-cat-2)' },
          source: { stroke: 'var(--graph-cat-4)' },
        },
      },
    }),
    nodes(items),
  ],
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Two-way links' })

graph.on('click', ({ target }) => {
  if (target?.kind !== 'edge' || !target.direction || !target.aggregate) return
  console.log(target.direction, target.aggregate[target.direction].keys, graph.selection.get().edges)
})
```

- The half next to `aggregate.target` stands for `forward`, the half next to `aggregate.source` for `backward`. They meet at the `split` of `aggregate.ends` (the middle by default).
- `forward` means "from `aggregate.source` to `aggregate.target`", the way of the first edge in `keys`. It does not follow the `from` and `to` fields of your links.
- Picking a half returns the first edge of its direction (`key`, `datum`), with `target.direction` set to `'forward'` or `'backward'`. `target.aggregate` still holds the whole line.
- A click selects the edges of that direction only; Shift, Cmd or Ctrl adds or removes them. `click` fires before the selection changes: read `target.direction` in `click`, and the selected keys in `selectionchange`. A selection has no direction of its own, so keep the last clicked one if you display it.
- Every state draws on the half of its own edges, `hide` included: a half whose edges all hide disappears while the other stays. The legend and the exports follow.
- The halves share the zoom range, the time and the layer of the line. Keyboard focus stays on nodes, so keyboard users cannot pick a direction: offer another way to choose it.

## Common mistakes

### HIGH Setting `halves` without `directed: false`

The type accepts the combination, development builds only log a warning once per graph, and the line stays whole: `target.direction` is never set and a click selects both directions. Write both options. A line with edges one way only also stays whole, which is correct, so handle a target without `direction`.
