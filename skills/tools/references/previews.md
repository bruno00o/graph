# Previews of groups

`@bruno00o/graph/preview` shows what a folded group holds without unfolding it: `subgraphOf` reads the nodes behind a group with their links, and `createHoverPreview` (or `useHoverPreview` from `/preview/react`) shows an element of the app next to the group under the pointer, usually a second, small graph of that subgraph.

## subgraphOf

`subgraphOf(graph, keys, options)` takes a `GraphCore` (a mounted graph or one from `createGraph`) and keys of nodes or groups. A group stands for the nodes it holds at any depth, folded or not, and is itself left out; unknown keys are skipped. It returns new arrays:

- `nodes`: the nodes inside (`outside: false`), then the outside nodes kept (`outside: true`), each with `key`, `datum` (as `graph.datumOf` gives it, a `NodeGroup` for a group of `groups()`), `count` (nodes of the data it stands for) and `links` (edges to the nodes inside).
- `edges`: the edges of the data between nodes inside, then one merged edge per pair of a node inside and an outside node, with `count` and `keys`. The key of a merged edge starts with a private character and never meets a key of the data.
- `more`: outside nodes left out by `limit` (50 by default, `Infinity` for all, the most linked first; a negative or `NaN` limit throws a `RangeError`).

`outside` picks the nodes around: `'groups'` (default) keeps what the graph draws for each linked node, the outermost folded group that holds it or the node itself; `'nodes'` keeps each node of the data; `'none'` keeps nothing around. `outsideOf(key)` maps an outside node to a key of the app, such as a zoom group, or returns `undefined`. An unknown `outside` throws a `TypeError`.

`filtered` (default `true`) leaves out what the graph keeps from drawing: the time window, hidden layers and states with `hide`, an outside node included. The zoom and folding never leave anything out. The keys are those of the graph, so a selection made in the preview is a selection of the graph. A destroyed graph gives an empty subgraph.

Marks take the fields as they are, with `key: 'key'` (the default key field is `id`):

```ts
import { defineGraph, edges, type GraphCore, type Key, nodes } from '@bruno00o/graph'
import { subgraphOf } from '@bruno00o/graph/preview'

export function previewOf(graph: GraphCore, key: Key) {
  const sub = subgraphOf(graph, [key], { limit: 20 })
  return defineGraph({
    marks: [
      edges(sub.edges, { key: 'key', source: 'source', target: 'target' }),
      nodes(sub.nodes, {
        key: 'key',
        label: (node) => (node.outside ? `${node.count}` : String(node.key)),
      }),
    ],
  })
}
```

## createHoverPreview

`createHoverPreview(graph, { element, inner, accept, delay, side, align, gap })` takes a mounted graph (`GraphInstance`) and moves `element` into its anchors, hidden. It opens on the target under the pointer after `delay.open` (350 ms), closes `delay.close` (300 ms) after the pointer leaves both the target and the element, and moves to another target after `delay.switch` (100 ms). While the pointer heads from the target to the element, other targets on the way do not move it. A click or a tap opens and pins it at once (a press elsewhere, Escape or `close()` closes it); the keyboard focus opens it pinned after the delay; Escape closes it wherever the focus is, and stops the key when the focus is in the graph. It closes when its target goes away (data, unfolding, time, layers, `hide`, off screen) and when a drag, a lasso, a pan or a pinch starts.

- `accept(target)` picks the node or edge targets: folded groups by default. Shapes never open it. `preview.open({ kind, key }, { pin })` opens it on any shown node or edge.
- `side` (`'top'`), `align` (`'center'`), `gap` (12 pixels, at least 4): placed like an anchor with `keepInside: true`, the side taken in `data-side` of the wrapper. A bad `side` or `align` throws a `TypeError`, a bad `gap` or delay a `RangeError`.
- `inner`: the graph inside the element. The preview suspends it while closed and resumes it on opening, and keeps the element hidden until it has drawn: mount it with `suspended: true` and `keepFrame: false`, and update its definition in a subscriber of `preview.store` (subscribers run before it resumes).
- `createHoverPreview`, `useHoverPreview` and their types are experimental: their shape may change in a minor version. `subgraphOf` is stable.
- `preview.store` holds `{ target, pinned }`, `target` a `{ kind, key }` or `null`. `update(settings)` merges the options given, a value left out or `undefined` being the default; `destroy()` takes the element out. One preview per graph: a second throws an `Error`. The graph's destruction destroys it. It works the same on a map.

```ts
import { defineGraph, edges, type GraphInstance, mountGraph, nodes } from '@bruno00o/graph'
import { createHoverPreview, subgraphOf, type Subgraph } from '@bruno00o/graph/preview'

declare const graph: GraphInstance

function definitionOf(sub: Subgraph) {
  return defineGraph({
    marks: [
      edges(sub.edges, { key: 'key', source: 'source', target: 'target' }),
      nodes(sub.nodes, { key: 'key' }),
    ],
  })
}

const element = document.createElement('div')
const box = document.createElement('div')
element.append(box)

const inner = mountGraph(box, {
  definition: definitionOf({ nodes: [], edges: [], more: 0 }),
  ariaLabel: 'Inside the group',
  suspended: true,
  keepFrame: false,
})

const preview = createHoverPreview(graph, { element, inner, side: 'right' })
preview.store.subscribe(({ target }) => {
  if (target) inner.update({ definition: definitionOf(subgraphOf(graph, [target.key])) })
})
```

## In React

`useHoverPreview({ inner, accept, delay, side, align, gap, graph })` creates the preview for the enclosing `<Graph>` or `<MapGraph>` (or `graph`), and returns `{ state, preview, element }`: the hook makes `element`, `null` on the server and before the first layout effect, render into it with `createPortal` once it exists. Pass the inner `<Graph>` from its ref by `inner` and leave its `suspended` prop out. Read the subgraph in a layout effect, never during the render: it applies pending changes of the graph, which updates its store and makes React warn.

```tsx
import type { GraphDefinition } from '@bruno00o/graph'
import { subgraphOf } from '@bruno00o/graph/preview'
import { useHoverPreview } from '@bruno00o/graph/preview/react'
import { Graph, type GraphInstance } from '@bruno00o/graph/react'
import { useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'

declare function definitionOf(sub: ReturnType<typeof subgraphOf> | null): GraphDefinition

export function GroupPreview({ graph }: { graph: GraphInstance }) {
  const [inner, setInner] = useState<GraphInstance | null>(null)
  const { state, element } = useHoverPreview({ inner })
  const key = state.target?.key ?? null
  const [definition, setDefinition] = useState(() => definitionOf(null))
  useLayoutEffect(() => {
    setDefinition(definitionOf(key === null ? null : subgraphOf(graph, [key])))
  }, [graph, key])
  return element
    ? createPortal(
        <Graph ref={setInner} definition={definition} ariaLabel="Inside the group" keepFrame={false} />,
        element,
      )
    : null
}
```

Guide: [Previews](https://bruno00o.github.io/graph/docs/previews). API: [preview](https://bruno00o.github.io/graph/docs/api/preview), [useHoverPreview](https://bruno00o.github.io/graph/docs/api/use-hover-preview).
