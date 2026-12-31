---
name: interaction
description: >
  Use when configuring how people work with a @bruno00o/graph graph: selection
  modes, node drag (for all nodes or some), the lasso, what the wheel and a trackpad do (zoom, pan or
  scroll the page, and how a mouse notch glides), touch, auto-pan, turning gestures off, keyboard navigation,
  focus and accessibility; reacting to clicks, hovers, drags and the pointer; controlling the
  selection from application state; and styling states beyond a basic highlight:
  fading everything outside a state, drawing members above the rest, hiding
  members, always showing their labels, or styling nodes, edges and shapes apart. The
  first graph, plain states and event basics are in the core skill; moving the
  view from code is in the view skill.
metadata:
  purpose: >
    The interaction model of a @bruno00o/graph graph: the interaction options of
    defineGraph, selection and its controlled mode, drag, per-node drag and the
    lasso, wheel, touch and keyboard, pointer events and their targets, and the
    advanced state styles others, raise, hide, label always and halo.
  type: sub-skill
  library: '@bruno00o/graph'
sources:
  - src/types.ts
  - src/define-graph.ts
  - src/host/events.ts
  - src/host/graph-instance.ts
  - src/host/keyboard.ts
  - src/host/keyboard-input.ts
  - src/host/pointer-input.ts
  - src/host/wheel-glide.ts
  - src/host/drag-follow.ts
  - src/layouts/force/follow.ts
  - src/core/lasso.ts
  - src/host/selection-control.ts
  - src/host/element-keys.ts
  - src/core/state-names.ts
  - docs/content/docs/(guide)/interaction.mdx
  - docs/content/docs/(guide)/accessibility.mdx
  - docs/content/docs/(guide)/states.mdx
  - docs/content/docs/api/events.mdx
  - docs/content/docs/api/define-graph.mdx
requires:
  - core
---

# Configure interaction and states

Load the core skill first (`intent load @bruno00o/graph#core`): it covers marks, `graph.on`, `graph.states` and the built-in states. This skill covers the options that shape gestures and the selection, the events people trigger, and the state styles that go beyond a highlight.

## Core Patterns

### Set the interaction options

Options live in the `interaction` of `defineGraph`. Every value below is the default.

```ts
import { defineGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
const items: Item[] = []

const definition = defineGraph({
  marks: [nodes(items)],
  interaction: {
    pan: true,
    zoom: { speed: 1 },
    wheel: 'zoom',
    wheelGlide: 200,
    autoPan: { speed: 1 },
    select: 'multiple',
    drag: true,
    lasso: false,
    keyboard: true,
    fold: true,
    openMerges: false,
    lens: false,
  },
})
```

- `select`: `'multiple'` (Shift, Cmd or Ctrl adds or removes), `'single'`, or `false` for none.
- `drag`: `false` turns node dragging off for every node; to pin some only, give `drag` to their mark (below). `'elastic'` lets the neighbors follow a dragged node, with a layout that can follow ([elastic drag](references/elastic-drag.md)).
- `lasso`: `true`, `false` or `LassoOptions` (below).
- `zoom` and `autoPan`: `true`, `false`, or `{ speed }`.
- `wheel`: `'zoom'`, `'pan'` or `'page'`.
- `wheelGlide`: the glide of a mouse notch in milliseconds, 0 to jump.
- `fold`: a double-click on a group, or Enter on a focused group, folds it. `openMerges`: a double-click on a merged edge opens its members one by one, and a double-click on one of them closes it back (groups skill).
- `lens` is described in the tools skill. The zoom range and the reachable area are the `view` of `defineGraph` (view skill).

Numbers must be finite and 0 or more: `defineGraph` throws a `RangeError` otherwise, and a `TypeError` for an unknown `wheel` or `drag`.

### Select, and control the selection

- A click selects the element alone, and a click on the background clears. A press released within 4 pixels (10 for a touch) is a click.
- A click on a merged edge selects all the edges it merges, or those of the direction under the pointer with `halves` (groups skill).
- A click on a shape selects it the same way, after the nodes, edges and containers drawn over it (shapes skill).

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
const items: Item[] = []
const graph = mountGraph(document.body, {
  definition: defineGraph({ marks: [nodes(items)] }),
  ariaLabel: 'Sample graph',
})

graph.selection.set({ nodes: ['n1', 'n2'] })
const { nodes: selectedNodes, edges: selectedEdges } = graph.selection.get()
graph.selection.clear()
graph.on('selectionchange', ({ selection }) => console.log(selection.nodes, selection.edges, selectedNodes, selectedEdges))
```

`selectionchange` fires for every change, from a person or from code, with the whole selection in the order keys joined it.

To keep the selection in your own state, pass `selection` at mount with `onSelectionChange`. A click, `selection.set` and `clear` then only call `onSelectionChange` with the selection they ask for, and only `update({ selection })` applies one.

```ts
import { defineGraph, type ElementKeysInput, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
const items: Item[] = []
const definition = defineGraph({ marks: [nodes(items)] })

let selection: ElementKeysInput = { nodes: [] }
const graph = mountGraph(document.body, {
  definition,
  ariaLabel: 'Sample graph',
  selection,
  onSelectionChange: ({ selection: next }) => {
    selection = { ...next, nodes: next.nodes.slice(0, 3) }
    graph.update({ selection })
  },
})
```

- Each request starts from the last request not answered yet, so two quick Shift-clicks before an answer ask for both elements.
- The mode is fixed at mount: a graph mounted without `selection` ignores `update({ selection })`. In React, pass `selection` and `onSelectionChange` from the first render (react skill).
- An element removed from the data leaves the selection, and `onSelectionChange` reports it.
- With a shape mark, the selection carries a `shapes` list beside `nodes` and `edges`: keep it when you rewrite the selection, as `{ ...next, nodes: [...] }` does. Without a shape mark, `shapes` keys are ignored.

### React to pointer events

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; label: string }
type Link = { id: string; from: string; to: string }
const items: Item[] = []
const links: Link[] = []
const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [edges(links, { source: 'from', target: 'to' }), nodes(items, { label: 'label' })],
  }),
  ariaLabel: 'Sample graph',
})

const controller = new AbortController()
graph.on('click', ({ target, point, world }) => console.log(target?.key, point, world), {
  signal: controller.signal,
})
graph.on('doubleclick', ({ target, originalEvent }) => {
  if (target?.kind === 'node') originalEvent.preventDefault()
})
graph.on('contextmenu', ({ target, originalEvent }) => {
  originalEvent.preventDefault()
  console.log(target)
})
graph.on('pointerenter', ({ target }) => {
  if (target.kind !== 'edge') return
  const from = graph.datumOf({ kind: 'node', key: target.endpoints.source })
  console.log(from)
})
graph.on('pointermove', ({ target, world }) => console.log(target?.key ?? world.x))
graph.on('dragend', ({ keys }) => console.log(keys))
controller.abort()
```

What `target` holds:

- `{ kind, key, datum, mark }`, with `kind` `'node'`, `'edge'`, or `'shape'` when the definition has a shape mark. It is `null` over the background for `click`, `doubleclick`, `contextmenu` and `pointermove`, and never `null` for `pointerenter` and `pointerleave`.
- An edge target adds `endpoints`: the keys of its drawn ends, a folded group standing for an end hidden in it.
- On a mark with `ends`, `end` is `'source'` or `'target'`.
- On a merged edge, `aggregate` holds every merged edge and `aggregate.id` names it. With `halves`, `direction` is `'forward'` or `'backward'`, and hover leaves one half and enters the other (groups skill).

When events fire:

- `click` fires before the default selection, so a handler sees the selection as it was.
- A double-click the graph handles (a group to fold, a merged edge to open) runs after the handlers, unless one calls `originalEvent.preventDefault()`.
- `contextmenu` fires on a secondary click, and on the Menu key with the focused element as `target` and its place as `point` and `world`. It does not stop the menu of the browser: call `originalEvent.preventDefault()` to show your own.
- `pointermove` fires at most once per frame, and the graph tracks the pointer for it only while a handler is subscribed. During a drag its target is the dragged node.
- `dragstart`, `drag` and `dragend` carry `keys`, every moved node: the whole selection when the dragged node is selected, the nodes inside a dragged group, the hidden members of a dragged folded group (and its key only when its data places it).
- `positionchange` reports the positions, with `origin` `'drag'`, `'api'`, `'layout'` or `'agent'`; on a map it also carries `geo`, the same nodes in degrees.

A handler that throws stops neither the other handlers nor the click: its error goes to `reportError`, or `console.error` without a page (Node, Deno and Bun). A handler may destroy the graph. Pass a `signal` to remove handlers together, and give `graph.signal`, which aborts when the graph is destroyed, to listeners you add elsewhere.

### Drag nodes, and pin some

- A drag starts after 4 pixels and emits no click. Dragging a selected node moves the whole selection, and the container of a group moves its children.
- During a layout run, a dragged node stays where it is dropped and the others settle around it.
- Dragging a shape pans the view, and a double-click on it does nothing, unless a shape editor edits it (editor skill).

To pin some nodes only, give their mark `drag`, a constant or a function of the item. A container has its own `container.drag`, which defaults to the `drag` of its node.

```ts
import { defineGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; locked: boolean }
const items: Item[] = []

const definition = defineGraph({
  marks: [nodes(items, { drag: (item) => !item.locked, container: { drag: false } })],
})
```

- A press on a node that cannot be dragged pans the view or draws a lasso, as on the background, and a click still selects it.
- A dragged selection moves only the members that can be dragged. The children of a dragged container move with it whatever their own `drag`.

### Draw a lasso

`lasso: true` with `select: 'multiple'` draws a lasso with Shift and a drag from the background, a shape or a node that cannot be dragged. On release, the nodes inside join the selection, and so do the shapes whose every point is inside. Without the lasso, Shift and drag pans. Escape cancels a lasso, and a long press never starts one.

`LassoOptions` replaces `true`:

- `modifier: null` draws a lasso from every drag that does not move a node, with no key, as in a drawing tool. The view then pans with the wheel, the keyboard or two fingers only (on a map, the map stops panning by drag).
- `edges: true` also selects the edges whose two drawn ends are inside: a merged edge gives all its edges, a hidden edge is left out. Without it, edges are never taken.

The tilt engine (view skill) also uses Shift and a drag, so `defineGraph` throws a `TypeError` when it meets a lasso with the default `Shift` modifier. Turn the lasso off, or set `modifier: null`.

To switch between panning and drawing from a button, update with a definition that keeps the same marks, so the data is not read again:

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
const items: Item[] = []
const marks = [nodes(items)]

const panning = defineGraph({ marks, interaction: { lasso: true } })
const drawing = defineGraph({ marks, interaction: { lasso: { modifier: null, edges: true } } })
const graph = mountGraph(document.body, { definition: panning, ariaLabel: 'Sample graph' })

graph.update({ definition: drawing })
```

### Choose what the wheel does

| `wheel` | Wheel or two-finger scroll | Choose it for |
| --- | --- | --- |
| `'zoom'` (default) | Zooms around the pointer | A graph that fills the window |
| `'pan'` | Moves the view (sideways with Shift on a mouse wheel) | Trackpads |
| `'page'` | Scrolls the page | A graph inside a page that scrolls |

Cmd or Ctrl with the wheel, and a trackpad pinch, zoom in every mode. With `zoom: false`, wheel events go to the page.

In `'page'` mode the graph shows no text: each wheel event left to the page emits `zoomhint` with `key` (`'Meta'` on Apple systems, `'Control'` elsewhere), for you to show a hint.

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
const items: Item[] = []
const hint = document.createElement('p')
const graph = mountGraph(document.body, {
  definition: defineGraph({ marks: [nodes(items)], interaction: { wheel: 'page' } }),
  ariaLabel: 'Sample graph',
})

let timer: ReturnType<typeof setTimeout> | undefined
graph.on('zoomhint', ({ key }) => {
  hint.textContent = key === 'Meta' ? 'Hold Cmd and scroll to zoom' : 'Hold Ctrl and scroll to zoom'
  hint.hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => {
    hint.hidden = true
  }, 1500)
})
```

- **Glide.** A notch of a mouse wheel eases the view to where the jump would take it, in `wheelGlide` milliseconds. Trackpad scrolls and pinches move the view at once. For which wheels glide, what stops a glide, and reading the view meanwhile, see [references/wheel-glide.md](references/wheel-glide.md).
- **Speed.** To zoom by a factor `N` per notch of a mouse wheel that reports 100 pixels, set `zoom.speed` to `Math.log(N) / 0.25`: about 2.77 to double per notch. A wheel event multiplies the zoom by `exp(-delta * 0.0025 * speed)`, `delta` in pixels capped at 120 (0.01 and a cap of 30 for a trackpad pinch), so another wheel gives another factor.

### Touch, auto-pan and turning gestures off

- One finger pans and drags like the mouse, a tap selects, two fingers zoom and move the view, and with the tilt engine they also incline and turn it (view skill). A second finger ends a node drag or a lasso. The canvas sets `touch-action: none`, so the page does not scroll under the graph.
- While a node drag or a lasso is within 40 pixels of the edge, the view scrolls toward it, faster closer. `autoPan: false` turns it off, and it needs `pan`.
- `pan: false` and `zoom: false` stop people moving or zooming the view by pointer, fingers, wheel and keyboard alike. Your code still moves it with `graph.view` and `graph.focus.set`.

### Navigate with the keyboard

`keyboard: true`, the default, makes the element focusable: arrows move the focus from node to node, Enter or Space selects, `+`, `-` and `0` zoom and fit, Escape clears. Leave it on for accessibility, and turn off single keys that the page uses itself:

```ts
import { defineGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
declare const items: Item[]

const definition = defineGraph({
  marks: [nodes(items)],
  interaction: { keyboard: { zoom: false, clear: false } },
})
```

`zoom: false` leaves `+` and `-` to the page, `fit: false` leaves `0`, `clear: false` leaves Escape once no lasso is drawn. For the whole key table, `graph.focus`, what screen readers hear and the gestures that need a key of your own, see [references/keyboard.md](references/keyboard.md).

### Style states beyond a highlight

A state style takes `opacity`, `fill`, `stroke`, `strokeWidth`, `outline`, `outlineWidth`, `halo`, `label`, `labelColor`, `flow`, `raise`, `hide` and `others`, plus `badges` for nodes, `dash` for edges and `partial` for the edges of a free state (styling skill). Shapes take `opacity`, `fill`, `stroke`, `strokeWidth`, `dash`, `label`, `labelColor`, `raise`, `hide` and `others`. Declare states in `defineGraph({ states })` and fill them by key (core skill).

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; label: string }
type Link = { id: string; from: string; to: string }
const items: Item[] = []
const links: Link[] = []

const definition = defineGraph({
  marks: [edges(links, { source: 'from', target: 'to' }), nodes(items, { label: 'label' })],
  states: {
    path: {
      stroke: 'var(--graph-accent)',
      strokeWidth: 2.5,
      label: true,
      raise: true,
      others: { opacity: 0.15, label: false },
    },
    landmark: { label: 'always', halo: { color: 'var(--graph-cat-3)', width: 10 } },
    off: { hide: true },
    only: { others: { hide: true } },
    near: {
      nodes: { outline: 'var(--graph-accent)', others: { opacity: 0.12, label: false } },
      edges: { stroke: 'var(--graph-accent)', strokeWidth: 2, others: { opacity: 0.12 } },
    },
    hovered: { others: { opacity: 0.3 } },
  },
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Sample graph' })

graph.states.set('path', graph.paths.shortest('n1', 'n9') ?? {})
graph.states.set('landmark', { nodes: ['n2', 'n3'] })
graph.states.set('only', graph.paths.reach('n1', { maxCost: 2 }))
graph.states.clear('path')
```

- `others` styles every element outside the state, as long as the state has at least one member whose element exists. It takes the same properties except `raise` and `others`, and costs nothing more when members change.
- A member of any kind turns `others` on for every kind: a state of edges also fades the nodes, its own ends included, and the shapes. Put the ends in the state, or style by kind.
- By kind is `{ nodes, edges, shapes }`, each a full style, with `others` applying to that kind only. A style is by kind or for all, never mixed. A kind left out has no style, or its default for a built-in state.
- `halo: true` is the `--graph-halo` glow, 6 pixels wide; `{ color, width }` gives a state its own, up to 255 pixels. The first state that sets a halo gives color and width together.
- `raise: true` draws members above every mark, labels them first and picks them first, in exports too. It is `true` for `selected`, `hovered` and `focused`; `raise: false` draws them in place. A raised shape stays under containers, hulls, edges and nodes.
- `label: 'always'` shows a label at every zoom (8 pixels at least, or its own size if smaller) and ignores `minScreenSize`. It still gives way to labels it would cover, and it holds after an earlier `label: true`.
- `hide: true` takes members out of drawing, picking, exports and legend counts, with the edges of a hidden node (groups skill). `others: { hide: true }` keeps only the members while the state has one.
- Built-in states take the same options, merged with their defaults property by property. `hovered: { others: { opacity: 0.3 } }` fades everything but the hovered element and the focused one.
- The focused element stays visible, so that keyboard users see where they are: it does not take the `others` of `selected` and `hovered`, except `hide`, and `focused` sets `opacity: 1`, which outranks your states. Set a lower `opacity` on `focused` to fade it.
- Priority: each property comes from the first state that sets it, in the order `selected`, `hovered`, `focused`, then your states in declaration order; `others` takes the rank of its state. The opacity of the winning state multiplies the element's own.
- A definition holds at most 29 free states and partial looks together; more throws a `RangeError`.

To light a hovered node, its neighbors and the edges between them, fill a free state with `graph.paths.reach(key, { maxCost: 1 })` on `pointerenter` and clear it on `pointerleave`. A built-in `hovered: { others }` spares only the hovered element and the focused one.

## Common Mistakes

### HIGH Expecting a lasso without both options

The lasso needs `lasso` (default `false`) and `select: 'multiple'` (the default). With `select: 'single'` or `false`, Shift and drag pans the view and selects nothing. Edges join the selection only with `lasso: { edges: true }`.

### MEDIUM Pinning some nodes with `interaction.drag`

`interaction: { drag: false }` stops every node from being dragged, containers included. To pin some, give their mark `drag` as a function of the item, and `container.drag` for the containers of groups.

### MEDIUM Expecting `drag: 'elastic'` without a layout that follows

The neighbors follow only when the layout of the definition has `follow`, as `force()` does, and no layout runs. With `layout: null`, `grid()` or another layout without it, and on a map, a drag moves the dragged nodes only, with no error. Nodes placed by `x` and `y` never follow.

### HIGH Controlling the selection without answering requests

In controlled mode a click only calls `onSelectionChange`. A handler that does not end in `update({ selection })` (in React, a parent that does not render the new `selection` prop) leaves the selection frozen.

### MEDIUM Setting the selection through states

`selected`, `hovered` and `focused` are built in, and `graph.states.set('selected', ...)` does not compile. Use `graph.selection.set`, and `graph.focus.set` for the focus.

### MEDIUM A state of edges that fades the nodes

A state that holds only edges dims all nodes and shapes through `others`, even the ends of its edges. Put `others` under `edges` only, or add the end nodes to the state. The same holds for a state of nodes and the zones of a shape mark.

```ts
import { defineGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
const items: Item[] = []

const definition = defineGraph({
  marks: [nodes(items)],
  states: { route: { edges: { stroke: 'var(--graph-accent)', others: { opacity: 0.2 } } } },
})
```

### MEDIUM Mixing a style for both kinds with a style by kind

```ts expect-error=TS2353
import { defineGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
const items: Item[] = []

defineGraph({
  marks: [nodes(items)],
  states: { near: { opacity: 0.2, nodes: { halo: true } } },
})
```

Write either `{ opacity: 0.2, halo: true }` for all kinds, or `{ nodes: {...}, edges: {...} }`.

### MEDIUM Turning off pan or zoom and losing keyboard fit

`pan: false` and `zoom: false` also disable the matching keys: `0` fits nothing unless both are on, and with `pan: false` the view no longer follows the focused node.

### MEDIUM Closing your own panel on Escape and losing the selection

When the graph has the focus, Escape also clears its selection and removes the focus, so a page that closes a panel on the same press loses the selection. Set `keyboard: { clear: false }`: Escape then reaches your handler, and still cancels a lasso.

### MEDIUM Reading the view right after a wheel notch

A notch glides, so `graph.view.get()` straight after a wheel event is not the final view, and `viewchange` fires on every frame with `origin: 'user'`. Save the view once changes stop (debounce), and set `wheelGlide: 0` in the definition of a test that sends wheel events. Do not raise `wheelGlide` to smooth a trackpad: only mouse notches glide.

### MEDIUM Showing a page-scroll hint yourself in `'page'` mode

Listening to `wheel` to show a hint guesses what the graph did with the event. Subscribe to `zoomhint` instead, and debounce the hint, since it fires for every wheel event left to the page.

### MEDIUM Reading the pointer event of an edge as a node

Targets are a union on `kind`. Check `target?.kind` (and `target.mark` when two marks of one kind carry different items) before reading `datum`; an `else` after the node case holds shapes too when there are some. `endpoints`, `end`, `aggregate` and `direction` exist on edge targets only:

```ts expect-error=TS2339
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
type Link = { id: string; from: string; to: string }
const items: Item[] = []
const links: Link[] = []
const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [
      edges(links, { source: 'from', target: 'to', merge: { directed: false, halves: true } }),
      nodes(items),
    ],
  }),
  ariaLabel: 'Sample graph',
})

graph.on('click', ({ target }) => console.log(target?.direction))
```

Narrow first: `if (target?.kind === 'edge') console.log(target.direction)`.

### MEDIUM Expecting the graph to own the wheel and drag on a map

Inside a MapLibre map, the map owns the camera: wheel, pinch and background drag move the map, and `wheel`, `wheelGlide`, pan and auto-pan do not apply. The graph keeps hover, click, selection, lasso, node drag and keyboard. Configure the map instead (map skill).

## Completion

The task is done when:

- gesture options sit in `interaction`, with `lasso` and `select: 'multiple'` together when a lasso is wanted, and `drag` on the marks for nodes that stay put;
- a controlled selection is mounted with `selection` and `onSelectionChange`, and every request is answered with `update({ selection })`;
- handlers narrow `target` on `kind`, and are removed with a `signal` or the function `on` returns;
- `others` states are by kind where only one kind must fade;
- keyboard is left on, with `KeyboardOptions` for the keys the page uses itself, and every card, tooltip and menu opens without a pointer;
- `tsc` accepts the code with no cast on targets or state names.

## References

Every page has a Markdown version: add `.md` to its URL.

- [Elastic drag](references/elastic-drag.md): what follows, events, reduced motion, a layout of your own
- [Keyboard](references/keyboard.md): the keys, turning some off, focus and announcements, reaching everything without a pointer
- [Wheel glide](references/wheel-glide.md): what counts as a notch, what stops a glide, saving the view
- [Interaction](https://bruno00o.github.io/graph/docs/interaction), [Accessibility](https://bruno00o.github.io/graph/docs/accessibility), [States](https://bruno00o.github.io/graph/docs/states), [Events](https://bruno00o.github.io/graph/docs/api/events), [defineGraph](https://bruno00o.github.io/graph/docs/api/define-graph#interaction), [GraphInstance](https://bruno00o.github.io/graph/docs/api/graph-instance)
- Examples: [selection](https://bruno00o.github.io/graph/examples/selection), [named states](https://bruno00o.github.io/graph/examples/named-states), [selection synced with a list](https://bruno00o.github.io/graph/examples/controlled-selection), [a table beside the graph](https://bruno00o.github.io/graph/examples/graph-and-table), [keyboard navigation](https://bruno00o.github.io/graph/examples/keyboard-navigation), [event log](https://bruno00o.github.io/graph/examples/event-log), [context menu](https://bruno00o.github.io/graph/examples/context-menu), [hover neighborhood](https://bruno00o.github.io/graph/examples/hover-neighborhood), [filter by degree](https://bruno00o.github.io/graph/examples/degree-filter), [page that scrolls](https://bruno00o.github.io/graph/examples/navigation)
