# Keyboard navigation

With `keyboard: true`, the default, the element is focusable (`tabindex="0"`, `role="application"`). Keys from a child element, such as an input in an overlay, are ignored.

| Key | Action |
| --- | --- |
| Arrow keys | Move the focus to the nearest node in that direction |
| Enter or Space | Select the focused node; with Shift, Cmd or Ctrl, add it |
| Enter on a group | Fold or unfold it, with `fold: true` |
| Escape | Cancel the lasso, then clear the selection, then remove the focus |
| Shift and arrows | Pan the view by a tenth of its size, with `pan: true` |
| `+` and `-` | Zoom in and out, with `zoom: true` |
| `0` | Fit the whole graph, with `pan` and `zoom` both true |
| Menu | Fire `contextmenu` on the focused element, or on the background without one |
| PageUp and PageDown | With the tilt engine (view skill), change the pitch; with Shift, rotate |
| Home | With the tilt engine, return to a flat view |

## Turn off some keys

`keyboard` also takes `KeyboardOptions { zoom, fit, clear }`, each `true` by default. The focus, the arrows, Enter, Space and the announcements stay on.

- `zoom: false` leaves `+` and `-` to the page.
- `fit: false` leaves `0`.
- `clear: false` leaves Escape once no lasso is drawn: the selection and the focus stay, and the event is not prevented, so the page can use it.

```ts
import { defineGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
declare const items: Item[]

const definition = defineGraph({
  marks: [nodes(items)],
  interaction: { keyboard: { zoom: false, clear: false } },
})
```

## Focus

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; label: string }
const items: Item[] = []
const graph = mountGraph(document.body, {
  definition: defineGraph({ marks: [nodes(items, { label: 'label' })] }),
  ariaLabel: 'Sample graph',
})

graph.focus.set({ kind: 'node', key: 'n3' })
const focused = graph.focus.get()
graph.on('focuschange', ({ target }) => console.log(target, focused))
graph.focus.set(null)
```

- Without a focused node, arrows start from the last selected node if it shows, or else from the node nearest the center. The view follows the focused node when it comes within 48 pixels of the edge, with `pan: true`.
- A pointer press removes the focus; losing DOM focus remembers it and gives it back with the keyboard. `focus.set` also moves DOM focus when the keyboard is on, and an unknown key changes nothing, nor does an element hidden by a state, a layer or the time window.
- A focused element that a state, a layer or the time window hides loses the focus. Out of its zoom range it keeps it, and Enter and Space do nothing until it shows again.
- The focused node's label (or its key) is announced to screen readers through a live region. Hidden elements, by zoom, time, layer or state, are skipped.
- By default the focused node has a `--graph-focus-ring` ring, a 3-pixel `--graph-ink` ring outside it, `label: 'always'`, and `opacity: 1`, so it stays visible when a state fades the rest. Restyle it with `states: { focused: { nodes: { outline, outlineWidth, label } } }`; `outlineWidth: 0` removes the outer ring.
- With no focused node, the graph element outlines itself while it holds the page focus: on arrival, after Escape, or once the focused node leaves the data or loses the focus by hiding. A pointer press shows no outline.

## Reach everything without a pointer

The keyboard fires `selectionchange`, `focuschange`, `foldchange` and `contextmenu`, never `click`, `doubleclick` or `pointerenter`. Open a card on `selectionchange` rather than `click`, and show a tooltip on `focuschange` as well as `pointerenter`; otherwise keyboard users never see them.

These gestures have no key, so give them one, or a button:

- Move a node: on Alt and the arrows, which the graph leaves to the page, call `graph.positions.set` with the focused key. The lens opens on Alt by default (tools skill), so change one of the two when both are on.
- Reach an edge: `graph.focus.set({ kind: 'edge', key })`, then Enter selects it. The arrows visit nodes only.
- Select a shape: `graph.selection.set({ shapes: [key] })`. Open merged edges: `graph.merges.toggle(id)`.
- A Mac keyboard has no Menu key, so put the actions of a context menu in the page too.

A screen reader on a phone has no arrow keys: a list or a table beside the graph is its only way in. Build it from `graph.shown()`, name the neighbors of the selected node, and refresh it on `countchange` and after your own filters. The graph announces the focus only; write a selection or a filter in a live region of the page. The [Accessibility guide](https://bruno00o.github.io/graph/docs/accessibility) has the code of each.
