# Looks: restyle elements by key

A look is a named set of nodes and edges, each with its own plain values: a fill, a width, a label, badges. Declare the names in `defineGraph({ looks })` and set them from code with `graph.looks`. Looks suit styles that follow data kept outside the items: the elements a stream just updated, the nodes still loading, the results of a search. Use a look for what the data says, a state for what the user does.

## Contents

- Names and types
- `graph.looks`
- What a look draws
- Groups, merged edges, history and exports
- Cost
- Common mistakes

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
- The names become the third type parameter `L` of `GraphDefinition<S, M, L>`, `GraphCore<S, M, L>`, `GraphInstance<S, M, L>` and `GraphProps<S, M, L>`. `defineGraph` infers it; without `looks` it is `never`, so `graph.looks` accepts no name. A plain `GraphInstance` has `L = string`, and an unknown name then throws a `TypeError` at run time.
- The function of a rule gets the item typed from the marks (`NodeDatum<M>`, `EdgeDatum<M>`) and the key.

## `graph.looks`

- `set(name, { nodes, edges })`: each kind takes a `Map` from key to look, or a rule `{ keys, look }` where `look` is one look for every key or `(item, key) => look | null`. It replaces everything the name held, nodes and edges together: a kind left out has no look under the name any more. A `keys` that is a string does not compile.
- The graph compares the new looks with the old ones key by key, by content, and draws again only the elements whose look changed. The same `Map` or rule object passed again does nothing.
- A function look is called when it is set, and again each time its element is written: its item changes, `graph.refresh` rereads it, a history step applies. A function that throws counts as `null` and is reported once per batch of changes, never twice for the same item.
- `clear(name)` removes the looks of a name, `clear()` those of every name.
- `get(name)` gives `{ nodes, edges }` (and `shapes: []` with a shape mark), the keys given to it, with or without an element. `has(name, { kind, key })` tells whether a key was given one. Shapes take no look.
- A key can take a look before its element exists: the element takes it when it arrives, and keeps it if it leaves and comes back.
- In React, the `looks` prop of `<Graph>` and `<MapGraph>` sets each name from state (react skill).

## What a look draws

Properties: `NodeLook` (`fill`, `stroke`, `strokeWidth`, `outline`, `outlineWidth`, `opacity`, `size`, `shape`, `image`, `label`, `badges`) and `EdgeLook` (`stroke`, `width`, `dash`, `arrow`, `opacity`, `flow`, `label`). A property left out keeps the value of the element.

- Values are plain, never field names, and skip the scales: `size` is a diameter as the number literal of `size` is, `width` and `strokeWidth` are screen pixels, `opacity` replaces the opacity of the element instead of multiplying it.
- `label` takes a text, `null` for no label, or an object that changes the style of the label (`color`, `size`, `weight`, `background`, and `secondary` on nodes) and keeps its text unless it sets `text`.
- `badges` sets badges by corner; `null` at a corner removes the badge the node has there.
- `outline: null` removes the outer ring; a color without `outlineWidth` keeps the width of the node, or 2 pixels.
- Order: the mark, then the looks, then the states. A selected or hovered element shows the selection or hover over its look, and `others` of a state fades elements with a look like the rest.
- Where two looks set the same property of an element, the first declared name wins, property by property, and corner by corner for badges.

## Groups, merged edges, history and exports

- A folded group shows the look of its own key only; its members take theirs back when it unfolds.
- An unfolded group takes `fill`, `stroke`, `strokeWidth`, `opacity`, `label` and `badges`; size, shape, image and outline stay those of the container. A `'box'` node keeps its shape.
- An aggregated edge takes, under each name, the look of its first merged edge that has one, and its halves share it.
- On an edge whose `ends` have their own style, `stroke`, `width` and `dash` set both ends.
- With a `history` (time skill), a function look gets the copy of the item at the moment read, and runs again when a step changes it.
- PNG, SVG, draw.io and Visio exports draw the looks.

## Cost

Setting a look costs what the changed elements cost: a few milliseconds more than a frame for 1 % of 100,000 nodes, about 100 ms for all of them, against about 160 ms with `graph.refresh`. For one style shared by all members, a state is the cheapest. A definition without `looks` does no extra work.

## Common mistakes

### MEDIUM Changing a look `Map` or rule in place

The graph does nothing when the object it was given comes back, so `map.set(key, look)` followed by `graph.looks.set(name, { nodes: map })` changes nothing on screen. A new rule object with the same function and keys draws nothing either: the entry did not change, so the function is not called. Pass a new `Map` or a new function, or call `graph.refresh` on the keys whose function result changed.

```ts
import type { GraphInstance, Mark, NodeLook } from '@bruno00o/graph'

declare const graph: GraphInstance<never, Mark, 'changed'>
declare const marked: Map<string, NodeLook>

marked.set('n1', { fill: 'var(--graph-cat-2)' })
graph.looks.set('changed', { nodes: new Map(marked) })
```

### MEDIUM Expecting a look in the legend or a scale

Scales, extents, categories and the legend keep the values of the marks: a look with a `size` of 40 draws 40 whatever the size range, and the legend counts a node under the color of its mark, not the fill of its look. Give the look its own legend entry with the same swatch (tools skill, `references/legend-entries.md`).
