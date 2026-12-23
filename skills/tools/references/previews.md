# Previews of groups

`subgraphOf` reads the nodes behind a group with their links. `createHoverPreview`, or `useHoverPreview` from `/preview/react`, shows an element of the app next to the group under the pointer, usually a small graph of that subgraph.

## Contents

- subgraphOf
- createHoverPreview
- In React

## subgraphOf

`subgraphOf(graph, keys, options)` takes a `GraphCore` and keys of nodes or groups. A group stands for the nodes it holds at any depth, folded or not, and is itself left out. It returns new arrays:

- `nodes`: the nodes inside (`outside: false`), then the nodes around (`outside: true`), each with `key`, `datum`, `count` (nodes of the data it stands for) and `links` (edges to the nodes inside).
- `edges`: the edges between nodes inside, then one merged edge per pair of a node inside and an outside node, with `count` and `keys`.
- `more`: outside nodes left out by `limit`.

| Option | Meaning | Default |
| --- | --- | --- |
| `outside` | `'groups'` keeps what the graph draws for each linked node (the outermost folded group, or the node); `'nodes'` each node of the data; `'none'` nothing | `'groups'` |
| `outsideOf` | `(key) =>` a key of the app for an outside node, such as a zoom group, or `undefined` | none |
| `limit` | Outside nodes kept, the most linked first; `Infinity` for all | 50 |
| `filtered` | Leaves out what the time window, hidden layers and `hide` states hide. Zoom and folding never leave anything out | `true` |

The keys are those of the graph, so a selection made in the preview is a selection of the graph. Marks take the fields with `key: 'key'`:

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

`createHoverPreview(graph, { element, inner, accept, delay, side, align, gap })` takes a mounted graph and moves `element` into its anchors, hidden. It is experimental: its shape may change in a minor version, while `subgraphOf` is stable.

- It opens after 350 ms on a target (`delay.open`), closes 300 ms after the pointer left both the target and the element (`delay.close`), and moves to another target after 100 ms (`delay.switch`). Other targets on the way to the element do not move it.
- A click, a tap or the keyboard focus opens it pinned. A press elsewhere, Escape or `close()` closes it, as does a drag, a pan, or its target going away. Tab enters a preview the focus opened, Shift+Tab comes back to the graph, and it closes once the focus leaves both.
- `accept(target)` picks the targets among nodes and edges: folded groups by default. `preview.open({ kind, key }, { pin })` opens it on any shown node or edge.
- `side` (`'top'`), `align` (`'center'`) and `gap` (12 pixels, at least 4) place it like an anchor with `keepInside: true`.
- `inner` is the graph inside the element. The preview suspends it while closed and resumes it on opening: mount it with `suspended: true` and `keepFrame: false`, and update its definition in a subscriber of `preview.store`, which runs before it resumes.
- `preview.store` holds `{ target, pinned }`. `update(settings)` keeps what you leave out, and `destroy()` takes the element out. A second preview on the same graph throws an `Error`.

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

`useHoverPreview({ inner, accept, delay, side, align, gap, graph })` returns `{ state, preview, element }`. The hook makes `element`, which is `null` on the server and before the first layout effect: render into it with `createPortal`. Pass the inner `<Graph>` from its ref by `inner`, without a `suspended` prop. Read the subgraph in a layout effect, never during the render.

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
