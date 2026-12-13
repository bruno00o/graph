# Looks: restyle elements by key

A look is a named set of nodes and edges, each with its own plain values: a fill, a width, a label, badges. The names are declared in `defineGraph({ looks })` and set from code with `graph.looks`. Setting a look writes only the elements whose look changes: no item is read again and no scale moves, so marking a few nodes of a large graph costs a few nodes. Looks suit styles that follow data kept outside the items: the elements a stream just updated, the nodes still loading, the results of a search.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; label: string; group: string; weight: number }
type Link = { id: string; from: string; to: string }
declare const items: Item[]
declare const links: Link[]
declare const updated: string[]
declare const pending: string[]

const definition = defineGraph({
  marks: [
    edges(links, { source: 'from', target: 'to' }),
    nodes(items, { color: 'group', label: 'label' }),
  ],
  looks: ['loading', 'changed'],
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Sample graph' })

graph.looks.set('changed', {
  nodes: { keys: updated, look: { outline: 'var(--graph-accent)', outlineWidth: 3 } },
  edges: new Map([['e12', { stroke: 'var(--graph-accent)', flow: true }]]),
})
graph.looks.set('loading', {
  nodes: { keys: pending, look: (item) => (item.weight > 50 ? { opacity: 0.3 } : null) },
})
console.log(graph.looks.get('changed').nodes, graph.looks.has('loading', { kind: 'node', key: 'n1' }))
graph.looks.clear('loading')
graph.looks.clear()
```

## Names and types

- `looks` takes at most 32 names, in priority order. A repeated name, or one that is not a non-empty string, makes `defineGraph` throw a `TypeError`; more than 32 names a `RangeError`.
- The names become the third type parameter `L` of `GraphDefinition<S, M, L>`, `GraphCore<S, M, L>`, `GraphInstance<S, M, L>` and `GraphProps<S, M, L>`. `defineGraph` infers it; without `looks` it is `never`, so `graph.looks` accepts no name. Another name does not compile, and throws a `TypeError` at runtime (`graph: unknown look "…"`) for an untyped instance. A plain `GraphInstance` has `L = string`.
- The function of a rule gets the item typed from the marks (`NodeDatum<M>`, `EdgeDatum<M>`) and the key.

## `graph.looks`

- `set(name, { nodes, edges })`: each kind takes a `Map` from key to look, or a rule `{ keys, look }` where `look` is one look for every key or `(item, key) => look | null`. It replaces everything the name held, nodes and edges together: a kind left out has no look under the name any more. A `keys` that is a string does not compile.
- The graph compares the new looks with the old ones key by key and draws again only the elements whose look changed: the same look object, or a look equal by content, costs a comparison. The same `Map` or rule object passed again does nothing at all.
- A function look is called for each element whose entry changed when the look is set, and again each time the element is written: its item changes, `graph.refresh` rereads it, a history step applies. A function that throws counts as `null` and is reported.
- `clear(name)` removes the looks of a name, `clear()` those of every name. `get(name)` gives `{ nodes, edges }` (and `shapes: []` with a shape mark) of the keys given to it, with or without an element; `has(name, { kind, key })` tells whether a key was given one. Shapes take no look.
- A key can take a look before its element exists: the element takes it when it arrives, and keeps it if it leaves and comes back.
- On a destroyed graph, `set` and `clear` do nothing, `get` gives empty lists and `has` is `false`.

## What a look draws

Properties: `NodeLook` (`fill`, `stroke`, `strokeWidth`, `outline`, `outlineWidth`, `opacity`, `size`, `shape`, `image`, `label`, `badges`) and `EdgeLook` (`stroke`, `width`, `dash`, `arrow`, `opacity`, `flow`, `label`). A property left out keeps the value of the element.

- Values are plain, never field names, and never go through a scale: colors are CSS colors or theme tokens drawn as given, `size` is a diameter as the number literal of `size` is, `width` and `strokeWidth` are screen pixels, `opacity` replaces the opacity of the element instead of multiplying it.
- `label` takes a text, `null` for no label, or an object that changes the style of the label (`color`, `size`, `weight`, `background`, and `secondary` on nodes) and keeps its text unless it sets `text`.
- `badges` sets badges by corner; `null` at a corner removes the badge the node has there. `outline: null` removes the outer ring; a color without `outlineWidth` keeps the width of the node, or 2 pixels.
- Where two looks set the same property of an element, the first declared name wins, property by property (a node may take its outline from one look and its opacity from another), and corner by corner for badges.
- Order of drawing: the values of the mark, then the looks, then the states. A selected or hovered element shows the selection or hover over its look, and `others` of a state fades elements with a look like the rest. Use a look for what the data says, a state for what the user does (styling skill).
- Scales, extents, categories and the legend keep the values of the marks: a node with a look counts under the color of its mark (tools skill).
- A folded group shows the look of its own key only; its members take theirs back when it unfolds. An unfolded group takes `fill`, `stroke`, `strokeWidth`, `opacity`, `label` and `badges`; size, shape, image and outline stay those of the container, and a `'box'` node keeps its shape.
- An aggregated edge takes, under each name, the look of its first merged edge that has one, and its halves share it. On an edge whose `ends` have their own style, `stroke`, `width` and `dash` set both ends.
- With a `history` (time skill), a function look gets the copy of the item at the moment read, and runs again when a step changes it.
- PNG, SVG, draw.io and Visio exports draw the looks.

## Costs

Measured on 100,000 nodes and 200,000 edges (Chrome, M4 Pro), main thread from the call to the end of the next frame:

| Elements that change | Set a look | Clear it | `graph.refresh` | State |
| --- | --- | --- | --- | --- |
| 1 % | 15 ms | 16 ms | 16 to 19 ms | 7 to 9 ms |
| 10 % | 21 to 31 ms | 17 to 29 ms | 32 to 35 ms | 14 to 30 ms |
| 100 % | 82 to 101 ms | 38 to 59 ms | 156 to 168 ms | 84 to 96 ms |

A definition that declares no look does no extra work. In React, the `looks` prop of `<Graph>` and `<MapGraph>` sets each name from state (react skill).

## Common mistakes

### MEDIUM Changing a look `Map` or rule in place

The graph keeps the object it was given and does nothing when the same object comes back, so `map.set(key, look)` followed by `graph.looks.set(name, { nodes: map })` changes nothing on screen. A new rule object with the same function and keys draws nothing either: the entry did not change, so the function is not called. Pass a new `Map`, or a new function, or call `graph.refresh` on the keys whose function result changed.

```ts
import type { GraphInstance, Mark, NodeLook } from '@bruno00o/graph'

declare const graph: GraphInstance<never, Mark, 'changed'>
declare const marked: Map<string, NodeLook>

marked.set('n1', { fill: 'var(--graph-cat-2)' })
graph.looks.set('changed', { nodes: new Map(marked) })
```

### MEDIUM Expecting a look in the legend or a scale

A look never goes through a scale, so a `size` of 40 is 40 pixels whatever the size range, and the legend counts a node under the color of its mark, not the fill of its look. Give the look its own legend entry with the same swatch (tools skill, `references/legend-entries.md`).
