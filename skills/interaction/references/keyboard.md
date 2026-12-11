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

## Turn off some keys

`keyboard` also takes `KeyboardOptions`, to leave keys to the page while the focus, the arrows, Enter, Space, Shift and the arrows, and the announcements stay on. Each field is `true` by default and an empty object keeps every key:

- `zoom: false` leaves `+` and `-` to the page;
- `fit: false` leaves `0`;
- `clear: false` leaves Escape once no lasso is drawn: the selection and the focus stay, and the event is not prevented, so the page can use it. Escape still cancels a lasso in progress.

```ts
import { defineGraph, nodes } from '@bruno00o/graph'

type Item = { id: string }
declare const items: Item[]

const definition = defineGraph({
  marks: [nodes(items)],
  interaction: { keyboard: { zoom: false, clear: false } },
})
```

An application that closes its own panel, or clears its own search, on Escape sets `clear: false` and handles the key itself: with the default, the same press would also clear the selection and remove the focus of the graph when it has the focus.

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

- Without a focused node, arrows start from the last selected node, or the node nearest the center. The view follows the focused node when it comes within 48 pixels of the edge, with `pan: true`.
- A pointer press removes the focus; losing DOM focus remembers it and gives it back with the keyboard. `focus.set` also moves DOM focus when the keyboard is on, and an unknown key changes nothing.
- The focused node's label (or its key) is announced to screen readers through a live region. Hidden elements, by zoom, time, layer or state, are skipped.
