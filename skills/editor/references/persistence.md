# Save shape edits to a collection

`persistShapes(editor, options)` from `@bruno00o/graph/db` writes each edit into a TanStack DB collection, the one the shape mark draws from. It returns `{ stop }`. Install `@tanstack/db` yourself (tanstack-db skill).

## Contents

- One mark, one collection
- Several shape marks
- Share between tabs
- In React
- Writing edits by hand

## One mark, one collection

```ts
import { defineGraph, mountGraph, type ShapeGeometry } from '@bruno00o/graph'
import { persistShapes } from '@bruno00o/graph/db'
import { createShapeEditor, mountShapeEditor } from '@bruno00o/graph/editor'
import { shapes } from '@bruno00o/graph/shapes'
import { createCollection, localOnlyCollectionOptions } from '@tanstack/db'

type Zone = { id: string; tone: string; order: number; geometry: ShapeGeometry }

const zones = createCollection(
  localOnlyCollectionOptions({ getKey: (zone: Zone) => zone.id, initialData: [] }),
)

const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [shapes(zones, { name: 'zones', color: 'tone', order: 'order' })],
    states: { saving: { opacity: 0.6 } },
  }),
  ariaLabel: 'Zones',
})

const editor = createShapeEditor(graph)
mountShapeEditor(editor)

const { stop } = persistShapes(editor, {
  collection: zones,
  create: (edit) => ({
    id: String(edit.key),
    tone: edit.datum?.tone ?? 'new',
    order: edit.datum?.order ?? 0,
    geometry: edit.geometry,
  }),
  live: true,
  pendingState: 'saving',
})
editor.on('editlost', ({ edits }) => console.log('not saved', edits.length))
```

- A change assigns only the fields it changes, so a server that merges fields keeps the others. `fields` renames them, `key` maps a shape key to a row key, `mark` keeps to one mark.
- A new shape needs `create`, which builds its whole row from the edit (`edit.datum` is the copied item for a copy, `edit.text` the text of a text box). Only the undo of a removal is inserted without it.
- In `create`, pick the fields you need instead of spreading `datum`: a row of a collection carries the virtual properties of TanStack DB (`$key`, `$origin` and others).
- The write is optimistic. Without `mutationFn`, the collection persists through its own handlers. With `mutationFn`, it is called at the pace of `strategy` (100 ms throttle by default); a rejected mutation rolls the rows back, then the editor emits `editlost`.
- `pendingState` names a free state declared in the definition, held by each shape from its write until it is done or has failed.
- `live: true` also writes during the gesture, every 100 ms (a number sets the period). A cancelled gesture, a change of tool or a call to `stop` included, writes the shapes back as they were, and an undo goes back to before the gesture, not to its last write. When only the release is refused, `editlost` fires, the shape rests at the last write kept, and undo still goes back to before the gesture. Every client reads each write again: keep `live` for a few shapes at a time.
- The last writer wins, shape by shape, with no merge of points.
- An edit whose row is not in the collection is skipped.

## Several shape marks

Give each mark its own collection and its own `persistShapes` with its `mark`, which also types the `datum` that `create` receives.

```ts
import { defineGraph, mountGraph, type ShapeGeometry } from '@bruno00o/graph'
import { persistShapes } from '@bruno00o/graph/db'
import { createShapeEditor } from '@bruno00o/graph/editor'
import { shapes } from '@bruno00o/graph/shapes'
import { createCollection, localOnlyCollectionOptions } from '@tanstack/db'

type Zone = { id: string; tone: string; geometry: ShapeGeometry }
type Note = { id: string; text: string; geometry: ShapeGeometry }

const zones = createCollection(
  localOnlyCollectionOptions({ getKey: (zone: Zone) => zone.id, initialData: [] }),
)
const notes = createCollection(
  localOnlyCollectionOptions({ getKey: (note: Note) => note.id, initialData: [] }),
)

const graph = mountGraph(document.body, {
  definition: defineGraph({
    marks: [shapes(zones, { name: 'zones' }), shapes(notes, { name: 'notes', label: 'text' })],
  }),
  ariaLabel: 'Plan',
})
const editor = createShapeEditor(graph)

persistShapes(editor, {
  collection: zones,
  mark: 'zones',
  create: (edit) => ({
    id: String(edit.key),
    tone: edit.datum?.tone ?? 'new',
    geometry: edit.geometry,
  }),
})
persistShapes(editor, {
  collection: notes,
  mark: 'notes',
  create: (edit) => ({ id: String(edit.key), text: edit.text ?? '', geometry: edit.geometry }),
})
```

With `exactOptionalPropertyTypes` in your `tsconfig`, set `skipLibCheck: true`: the declaration files of `@tanstack/db` do not pass that option.

## Share between tabs

Give the collection `localStorageCollectionOptions({ id, storageKey, getKey })` from `@tanstack/db`: tabs on the same origin see each other's writes, and `persistShapes` and `showPresence` need nothing else. A sync engine or the handlers of your own collection work the same way.

## In React

Call it from an effect once the editor exists, and return its `stop` method:

```tsx
import type { ShapeGeometry } from '@bruno00o/graph'
import { persistShapes } from '@bruno00o/graph/db'
import { useShapeEditor } from '@bruno00o/graph/editor/react'
import type { Collection } from '@tanstack/db'
import { useEffect } from 'react'

type Zone = { id: string; geometry: ShapeGeometry }

export function SavedShapes({ zones }: { zones: Collection<Zone, string> }) {
  const { editor } = useShapeEditor()
  useEffect(
    () =>
      editor
        ? persistShapes(editor, {
            collection: zones,
            create: (edit) => ({ id: String(edit.key), geometry: edit.geometry }),
          }).stop
        : undefined,
    [editor, zones],
  )
  return null
}
```

## Writing edits by hand

In `onEdit`, write every field an edit carries (`geometry`, `order`, `text`), insert the rows of `'add'` edits and delete the rows of `'remove'` edits. Let `onEdit` infer the type of the edits:

```ts
import type { GraphInstance, ShapeGeometry } from '@bruno00o/graph'
import { createShapeEditor } from '@bruno00o/graph/editor'
import type { Collection } from '@tanstack/db'

type Zone = { id: string; geometry: ShapeGeometry }
declare const zones: Collection<Zone, string>
declare const graph: GraphInstance

createShapeEditor(graph, {
  onEdit(edits) {
    for (const edit of edits) {
      if (edit.type !== 'change' || edit.geometry === undefined) continue
      const geometry = edit.geometry
      zones.update(String(edit.key), (draft) => {
        draft.geometry = geometry
      })
    }
  },
})
```

Annotating a parameter as `ShapeEdit` keeps its geometry read-only, which the draft refuses:

```ts expect-error=TS2322
import type { ShapeGeometry } from '@bruno00o/graph'
import type { ShapeEdit } from '@bruno00o/graph/editor'
import type { Collection } from '@tanstack/db'

type Zone = { id: string; geometry: ShapeGeometry }
declare const zones: Collection<Zone, string>

export function save(edit: ShapeEdit) {
  if (edit.type !== 'change' || edit.geometry === undefined) return
  const geometry = edit.geometry
  zones.update(String(edit.key), (draft) => {
    draft.geometry = geometry
  })
}
```

Name the writable type instead:

```ts
import type { Mark, ShapeGeometry } from '@bruno00o/graph'
import type { ShapeEdit, WritableShapeGeometry } from '@bruno00o/graph/editor'
import type { Collection } from '@tanstack/db'

type Zone = { id: string; geometry: ShapeGeometry }
declare const zones: Collection<Zone, string>

export function save(edit: ShapeEdit<Mark, WritableShapeGeometry>) {
  if (edit.type !== 'change' || edit.geometry === undefined) return
  const geometry = edit.geometry
  zones.update(String(edit.key), (draft) => {
    draft.geometry = geometry
  })
}
```

In the same way, type a field of your own rows that goes into a draft as `WritableShapeGeometry`.
