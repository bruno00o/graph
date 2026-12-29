---
name: editor
description: >
  Use when letting people draw, move, reshape, resize, copy, reorder, delete and
  type text into the shapes of a @bruno00o/graph graph with the pointer and the
  keys: createShapeEditor and mountShapeEditor, the React ShapeEditor component
  and useShapeEditor hook, drawing tools and a toolbar, snapping, undo and redo,
  text in shapes, writing the proposed edits back to arrays or to a TanStack DB
  collection with persistShapes, and showing who else is editing with
  showPresence.
metadata:
  purpose: >
    The @bruno00o/graph shape editor: tools, gestures and keys, edits proposed to
    the data, drafts and lost edits, text, undo, React, maps, persistence and
    presence, with the mistakes that lose edits or leave shapes unchanged.
  type: sub-skill
  library: '@bruno00o/graph'
sources:
  - src/editor/index.ts
  - src/editor/editor.ts
  - src/editor/edits.ts
  - src/editor/draw.ts
  - src/editor/view.ts
  - src/editor/react.tsx
  - src/db/persist-shapes.ts
  - src/db/presence.ts
  - docs/content/docs/(guide)/editing-shapes.mdx
  - docs/content/docs/api/editor.mdx
  - docs/content/docs/api/shape-editor.mdx
  - docs/content/docs/api/persist-shapes.mdx
  - docs/content/docs/api/show-presence.mdx
requires:
  - core
  - shapes
---

# Edit shapes with the pointer and the keys

Load the core and shapes skills first (`intent load @bruno00o/graph#core`, then `#shapes`): the editor works on the shapes of `shapes()` marks. It never changes your data: each gesture ends with a batch of edits that your code writes to the data, or not. Until the data answers, the editor draws the shape as proposed.

| Import | From |
| --- | --- |
| `createShapeEditor`, `mountShapeEditor`, `applyShapeEdits` | `@bruno00o/graph/editor` |
| `<ShapeEditor>`, `useShapeEditor` | `@bruno00o/graph/editor/react` |
| `persistShapes`, `showPresence` | `@bruno00o/graph/db` |

## Setup

```ts
import { defineGraph, mountGraph, type ShapeGeometry } from '@bruno00o/graph'
import { applyShapeEdits, createShapeEditor, mountShapeEditor } from '@bruno00o/graph/editor'
import { shapes } from '@bruno00o/graph/shapes'

type Zone = { id: string; order?: number; geometry: ShapeGeometry }

let zones: Zone[] = [
  { id: 'north', geometry: { rings: [[[0, 0], [300, 0], [300, 200], [0, 200]]] } },
  { id: 'pond', geometry: { center: { x: 450, y: 100 }, radius: 80 } },
]

const define = (data: Zone[]) =>
  defineGraph({ marks: [shapes(data, { name: 'zones', order: 'order' })] })

const graph = mountGraph(document.body, { definition: define(zones), ariaLabel: 'Zones' })

const editor = createShapeEditor(graph, {
  onEdit: (edits) => {
    zones = applyShapeEdits(zones, edits)
    graph.update({ definition: define(zones) })
  },
})
mountShapeEditor(editor)
editor.on('editlost', ({ edits }) => console.log('not saved', edits.length))
```

- `createShapeEditor` takes the pointer and the keys of the graph; `mountShapeEditor` draws the shapes being edited, the handles and the text input over the graph. Both are needed.
- One editor per graph. `editor.destroy()` gives the pointer and the keys back and removes its layer; destroying the graph destroys both.
- `marks` lists the names of the editable shape marks, every shape mark by default.
- `editor.on(name, handler, { signal })` returns a function that stops the handler, as `graph.on` does.

## Core Patterns

### Gestures and keys

| Gesture | Effect |
| --- | --- |
| Press a shape and drag | Selects it and moves it with the other selected shapes |
| Shift, Cmd or Ctrl and press | Adds the shape to the selection, or removes it |
| Drag a point, or a midpoint | Moves the point, or adds one there |
| Alt and click a point | Removes it, down to 3 points for an area and 2 for a line |
| Drag a handle of the box | Resizes from the opposite handle; Shift keeps the proportions |
| Arrows, Shift and arrows | Move the selected shapes by 1 or 10 pixels |
| Delete or Backspace | Removes the point last pressed, or the selected shapes |
| Escape | Cancels the gesture, else clears the selection |
| Space held and drag | Moves the view, even from a shape |

- The selection is the selection of the graph, controlled mode included; a press on a shape replaces the nodes and edges selected. With `interaction: { select: false }` a press moves a shape without selecting it, so no handles show.
- Points show on one selected area or line; a rectangle, a circle and several shapes show the 8 handles of their box. Where points are too many or too close, only the nearest one gets a handle.
- A press away from editable shapes goes to the graph. A still press on a shape emits `click`; a drag emits neither `click` nor `dragstart`.
- A pinned shape moves around its node: its edits stay relative to the node, which does not move.

### Write edits back

An edit is one of these, `datum` being the item before the edit. `onEdit` and the `edit` event receive the same batch, once per gesture.

| `type` | Fields |
| --- | --- |
| `'add'` | `key`, `mark`, `geometry`, `datum?` (the item copied or restored), `tool?`, `text?` |
| `'change'` | `key`, `mark`, `datum`, and only what changes among `geometry`, `order`, `text` |
| `'remove'` | `key`, `mark`, `datum` |

- `applyShapeEdits(items, edits, fields)` returns a new array and leaves `items` as it was. It reads keys from `id` and writes `geometry`, `order` and `text`; `fields` renames them, `mark` keeps the edits of one mark, `create` builds new items.
- The new geometry keeps the form of the old one: object points stay objects, GeoJSON keeps its type, degrees stay degrees.
- Any change of the item in the data ends the wait of the editor; `editor.store.state.pending` lists the shapes that wait. When nothing changes within `hold` (10,000 ms, `Infinity` for good), the data wins again and `editlost` carries the edits: the write failed, or your code declined it.
- The `geometry` of an edit is a fresh copy, writable all the way down, that assigns to the draft of `collection.update` with no cast. Let `onEdit` infer the type of its edits: a parameter annotated `ShapeEdit` has a read-only geometry.

With several shape marks, name them and split the edits:

```ts
import { defineGraph, mountGraph, type ShapeGeometry } from '@bruno00o/graph'
import { applyShapeEdits, createShapeEditor, mountShapeEditor } from '@bruno00o/graph/editor'
import { shapes } from '@bruno00o/graph/shapes'

type Zone = { id: string; geometry: ShapeGeometry }
type Note = { id: string; text: string; geometry: ShapeGeometry }
declare const messages: { typeHere: string; noteText: string }

let zones: Zone[] = []
let notes: Note[] = []

const define = (z: Zone[], n: Note[]) =>
  defineGraph({
    marks: [
      shapes(z, { name: 'zones' }),
      shapes(n, {
        name: 'notes',
        fill: 'transparent',
        label: { text: 'text', wrap: true, scale: 'world', place: 'always', size: 14 },
      }),
    ],
  })

const graph = mountGraph(document.body, { definition: define(zones, notes), ariaLabel: 'Plan' })
const editor = createShapeEditor(graph, {
  marks: ['zones', 'notes'],
  textMark: 'notes',
  onEdit: (edits) => {
    zones = applyShapeEdits(zones, edits, { mark: 'zones' })
    notes = applyShapeEdits(notes, edits, { mark: 'notes' })
    graph.update({ definition: define(zones, notes) })
  },
})
const view = mountShapeEditor(editor, { placeholder: messages.typeHere })
view.input.setAttribute('aria-label', messages.noteText)
```

The edits are typed by the graph: narrow on `mark`, and `datum` takes the item type of that mark.

```ts
import { defineGraph, mountGraph, type ShapeGeometry } from '@bruno00o/graph'
import { createShapeEditor } from '@bruno00o/graph/editor'
import { shapes } from '@bruno00o/graph/shapes'

type Zone = { id: string; tone: string; geometry: ShapeGeometry }
type Note = { id: string; text: string; geometry: ShapeGeometry }
const zones: Zone[] = []
const notes: Note[] = []

const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [shapes(zones, { name: 'zones' }), shapes(notes, { name: 'notes', label: 'text' })],
  }),
  ariaLabel: 'Plan',
})

createShapeEditor(graph, {
  onEdit: (edits) => {
    for (const edit of edits) {
      if (edit.type === 'add' && edit.mark === 'zones') console.log(edit.datum?.tone)
      if (edit.type === 'remove' && edit.mark === 'notes') console.log(edit.datum.text)
    }
  },
})
```

### Draw new shapes

`editor.setTool(tool)` or the `tool` option chooses what a press does; `editor.store.state.tool` holds it for a toolbar. `'select'` (default) selects, moves and reshapes; the others draw:

| Tool | Gesture |
| --- | --- |
| `'rectangle'` | Drag corner to corner, or click both corners; Shift makes a square |
| `'circle'` | Drag from the center, or click the center then the edge |
| `'line'` | Click point by point, then Enter or a double-click |
| `'polygon'` | Click point by point, then Enter, a double-click or a click on the first point |
| `'freehand'` | Drag: closes into an area when the ends meet, else stays a line |
| `'text'` | Draw a box like a rectangle, then type |

- With a line or a polygon, Shift turns the next segment by `snap.angle` (15 degrees), Backspace, Delete or Cmd or Ctrl and Z take back the last point, and Escape drops the shape.
- A drawing tool takes every press with the main button, on shapes and nodes too, except with Space held.
- The tool stays active after each shape. For one shape per click, call `editor.setTool('select')` from `onEdit` on a batch that holds an `'add'`.
- A finished shape is an `'add'` with the key of `newKey` (`crypto.randomUUID()` by default) and the mark of `newMark` (the first name of `marks`, else the first shape mark). It is selected at once.
- `units: 'auto'` (default) draws in degrees on a map and in world units elsewhere; `'world'` and `'degrees'` force one. Edited shapes keep their own units.
- `snap: { grid }` snaps drawn and dragged points, resized boxes and moved shapes to a spacing in world units, or to the background grid of the definition with `'background'`. The arrow keys do not snap.

### Copy, reorder, undo

- `editor.duplicate()` (Cmd or Ctrl and D) proposes copies as `'add'` edits whose `datum` is the copied item, and selects them.
- `editor.raise()` and `editor.lower()` propose `'change'` edits with a new `order`, which the mark must read with its `order` option. `canRaise` and `canLower` in the store grey the buttons.
- `editor.remove(keys?)` proposes to remove shapes, the selected ones by default.
- `editor.undo()` and `redo()` (Cmd or Ctrl and Z, with Shift, or Ctrl and Y) propose the edits that take back or make again a whole batch; `canUndo` and `canRedo` drive buttons. A batch whose shapes changed since, by someone else or by your code, or that the data refused, is skipped and forgotten. Undoing a removal proposes an `'add'` with the same key and the removed item in `datum`. `history` keeps 100 batches.
- `editor.cancel()` cancels the gesture, the drawing and the text being typed.

### Type text into shapes

A shape has text when its mark has a `label`. A double-click on it, Enter while it is the only selected shape, or `editor.editText(key)` opens a `textarea` over it in the font of its label.

- Escape, Cmd or Ctrl and Enter, a press elsewhere, another tool or the loss of focus close it and propose a `'change'` with `text`. Escape commits here, unlike elsewhere: `editor.cancel()` drops the typing.
- The `'text'` tool proposes an `'add'` with `text` for the mark of `textMark` (`newMark` by default); a box left empty proposes nothing.
- When the text needs more lines than the box holds, the same edit makes the box taller; a circle never grows. The label options `wrap: true`, `scale: 'world'` and `place: 'always'` make a label the text of a box (shapes skill).
- The library writes no text: `placeholder` of `mountShapeEditor` and the `aria-label` of `view.input` come from your app. To draw an input of your own, read `editor.store.state.text` and call `setText` and `endText`.

### React, with a toolbar

`<ShapeEditor>` and `useShapeEditor` create the editor and its layer for the enclosing `<Graph>` or `<MapGraph>`, or for `graph`, and destroy both on unmount. Render one of them per graph. Inline functions are fine for `onEdit` and `newKey`.

```tsx
import { defineGraph, type ShapeGeometry } from '@bruno00o/graph'
import { applyShapeEdits } from '@bruno00o/graph/editor'
import { ShapeEditor } from '@bruno00o/graph/editor/react'
import { Graph } from '@bruno00o/graph/react'
import { shapes } from '@bruno00o/graph/shapes'
import { useMemo, useState } from 'react'

type Zone = { id: string; geometry: ShapeGeometry }

export function Zones({ initial }: { initial: Zone[] }) {
  const [zones, setZones] = useState(initial)
  const definition = useMemo(
    () => defineGraph({ marks: [shapes(zones, { name: 'zones' })] }),
    [zones],
  )
  return (
    <Graph definition={definition} ariaLabel="Zones">
      <ShapeEditor onEdit={(edits) => setZones((current) => applyShapeEdits(current, edits))} />
    </Graph>
  )
}
```

`useShapeEditor` returns `{ state, editor }`, `editor` being `null` until the first layout effect. The keys reach the editor only while `graph.element` has the focus, and a button keeps the focus after a click, so give it back when a tool is chosen:

```tsx
import type { ShapeEdit, ShapeEditorTool } from '@bruno00o/graph/editor'
import { useShapeEditor } from '@bruno00o/graph/editor/react'
import { useGraph } from '@bruno00o/graph/react'

declare const labels: Record<ShapeEditorTool | 'undo' | 'raise', string>
const tools: readonly ShapeEditorTool[] = ['select', 'rectangle', 'polygon', 'text']

export function Toolbar({ onEdit }: { onEdit: (edits: readonly ShapeEdit[]) => void }) {
  const graph = useGraph()
  const { state, editor } = useShapeEditor({ onEdit })
  const choose = (tool: ShapeEditorTool) => {
    editor?.setTool(tool)
    graph.element.focus()
  }
  return (
    <div className="toolbar">
      {tools.map((tool) => (
        <button
          key={tool}
          type="button"
          aria-pressed={state.tool === tool}
          onClick={() => choose(tool)}
        >
          {labels[tool]}
        </button>
      ))}
      <button type="button" disabled={!state.canUndo} onClick={() => editor?.undo()}>
        {labels.undo}
      </button>
      <button type="button" disabled={!state.canRaise} onClick={() => editor?.raise()}>
        {labels.raise}
      </button>
    </div>
  )
}
```

Inside `<Graph>` without `graph`, the edits are not typed by the marks: pass `graph` (the instance from the `ref`, `null` until mounted) or type arguments to type `datum` and `mark`.

### Maps and large edits

- On a map, the editor takes the gesture: the map does not pan while a shape moves or is drawn. Shapes in degrees get their edits in degrees. A move is a translation on the flat Mercator plane, so a shape pushed toward a pole grows on the ground.
- A graph that moves onto a map or back keeps its editor: a gesture in progress is dropped, a text being typed is proposed, and edits waiting for their data stay (map skill).
- Large shapes stay smooth to drag, but past 5,000 moved points they are not picked until they land.

### Save to a collection, show others

- `persistShapes(editor, { collection, create })` writes each edit into the TanStack DB collection the shapes come from: read [references/persistence.md](references/persistence.md), also for writing the edits by hand in `collection.update`.
- `showPresence(graph, { collection, me, create })` shows the cursors and selections of the other people, with or without an editor: read [references/presence.md](references/presence.md).

## Common Mistakes

### HIGH Creating the editor without its layer

The graph hides the shapes being edited and the ones waiting for their data, and the layer draws them. Without `mountShapeEditor(editor)`, they vanish during a drag. The React component and hook do it.

### HIGH Writing the edits without updating the graph

Writing the array and stopping there leaves every edit drawn as proposed, then `editlost` after `hold`, and the shape jumps back. An array source changes only through `graph.update` with a new definition, or a new React state that rebuilds it:

```ts no-check
createShapeEditor(graph, {
  onEdit: (edits) => {
    zones = applyShapeEdits(zones, edits)
    graph.update({ definition: define(zones) })
  },
})
```

### HIGH Changing the items in place

Assigning `edit.datum.geometry` or pushing into a ring changes nothing on screen and ends in `editlost`: the graph reads an item that is the same object as unchanged. Build new items, as `applyShapeEdits` does.

### HIGH Two editors on one graph

A second `createShapeEditor`, a `<ShapeEditor>` next to a `useShapeEditor`, or an editor created in an effect without `destroy` in its cleanup throws. Keep one editor and pass it, or its state, to the components that need it.

### HIGH Listing a mark without a name in `marks`

`marks` matches the `name` of shape marks. Name the mark.

```ts expect-error=TS2322
import { defineGraph, mountGraph, type ShapeGeometry } from '@bruno00o/graph'
import { createShapeEditor } from '@bruno00o/graph/editor'
import { shapes } from '@bruno00o/graph/shapes'

type Zone = { id: string; geometry: ShapeGeometry }
const zones: Zone[] = []
const graph = mountGraph(document.body, {
  definition: defineGraph({ marks: [shapes(zones)] }),
  ariaLabel: 'Zones',
})

createShapeEditor(graph, { marks: ['zones'] })
```

### HIGH Applying every edit to one array

Without `mark`, `applyShapeEdits` applies the whole batch: with two shape marks, the notes drawn by the text tool are appended to the zones too. Pass `{ mark: 'zones' }` and `{ mark: 'notes' }`, one call per array.

### HIGH Saving drawn shapes without `create`

`persistShapes` writes changes and removals to existing rows, but a drawn or copied shape has no row: without `create` it waits, then `editlost`. Give `create: (edit) => row`.

### MEDIUM Handling the edits twice

`onEdit` and every `edit` listener get the same batch, and `persistShapes` listens too. Writing it in two places adds each new shape twice.

### MEDIUM A writer of your own that writes only the geometry

A batch also carries `order` and `text`: a writer that drops them loses those edits after `hold`. A mark that reads its geometry through a function needs its own writer, since `applyShapeEdits` writes the `geometry` field.

### MEDIUM `raise` and `lower` on a mark that does not read `order`

They write the `order` field; a mark without `order: 'order'` keeps its drawing order, so the button seems to do nothing.

### MEDIUM Text on a mark without a matching `label`

`editText` and the double-click do nothing on a mark without `label`, and a box drawn by the text tool never shows its text there. `applyShapeEdits` writes `text`: for a label that reads another field, pass `fields: { text: 'title' }`.

### MEDIUM Snapping to the background without a background grid

`snap: { grid: 'background' }` needs `background: { grid: 'lines' }` in the definition. Without one nothing snaps, and a development build warns once. A map never has one: give a spacing in world units.

### MEDIUM Keys that never reach the editor

Delete, Escape, Enter, the arrows and the shortcuts only reach the editor while `graph.element` has the focus. After a click on a toolbar button, call `graph.element.focus()`.

### MEDIUM Editing a shape that is hidden

A shape hidden by a layer, the time window, a zoom range or a `hide` state drops out of `state.selected` and loses its handles, though it stays in `graph.selection`. A drag open on it ends with nothing proposed. Read `state.selected` for what can be edited now.

## Completion

The task is done when:

- one editor exists per graph, with `mountShapeEditor` or the React component or hook, and the editable marks are named;
- each batch is written once, to new arrays or rows, with one `applyShapeEdits` per mark, and `order` and `text` read by the marks;
- drawn shapes reach the data (`create` with `persistShapes`), and `editlost` is handled;
- a toolbar gives the focus back to `graph.element`, and `placeholder` and `aria-label` come from the app;
- `tsc` accepts the code.

## References

Every page has a Markdown version: add `.md` to its URL.

- [Editing shapes](https://bruno00o.github.io/graph/docs/editing-shapes), [createShapeEditor](https://bruno00o.github.io/graph/docs/api/editor), [ShapeEditor](https://bruno00o.github.io/graph/docs/api/shape-editor), [persistShapes](https://bruno00o.github.io/graph/docs/api/persist-shapes), [showPresence](https://bruno00o.github.io/graph/docs/api/show-presence)
- Examples: [shape editing](https://bruno00o.github.io/graph/examples/shape-editing), [shared shapes](https://bruno00o.github.io/graph/examples/shared-shapes)
- Related skills: shapes (marks, labels, units), tanstack-db (collections), react, map, interaction (selection).
