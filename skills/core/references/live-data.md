# Live data: loading overlay, `waitForData` and sources of your own

## A loading overlay

The graph draws no indicator. Show your own from `data` and `loadingchange`, and wait for the complete rows with `graph.loaded()`.

```ts
import { defineGraph, type LiveSource, mountGraph, nodes } from '@bruno00o/graph'
import { force } from '@bruno00o/graph/layouts/force'

type Item = { id: string; label: string }

declare const rows: LiveSource<Item>

const definition = defineGraph({
  marks: [nodes(rows, { label: 'label' })],
  layout: force(),
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Graph of live rows' })

const overlay = document.createElement('p')
overlay.setAttribute('role', 'status')
overlay.textContent = 'Loading'
overlay.hidden = !graph.store.get().data.loading
document.body.append(overlay)

graph.on('loadingchange', ({ loading, failed }) => {
  overlay.hidden = !loading
  if (!loading && failed.length > 0) overlay.textContent = 'Some data could not be loaded'
})

export async function whenComplete() {
  await graph.loaded()
  return graph.count().nodes
}
```

- `loaded()` resolves also after a failure, so check `failed` before trusting the counts.
- In React, read `useGraphState((state) => state.data)` or pass `onLoadingChange`.
- `loaded()` is not `drawn()`: a layout may still run. Wait for `layoutend` or `await graph.settled()` when you need the final picture.

## What `waitForData` holds back

While a source loads, its batches are drawn as they come. `waitForData` in `defineGraph` holds the automatic full layout (the first one, one started by a new layout or by `relayout`) and the automatic fits until every source has loaded or failed.

| Value | Effect |
| --- | --- |
| a number of milliseconds, 10,000 by default | Waits that long from the first nodes, then lays out what is there |
| `true` | Waits as long as sources load |
| `false` or `0` | Lays out the first batch, as with array data |

A negative number or `NaN` throws a `RangeError`. Nodes that arrive after the first layout are placed as with array data. An explicit `graph.layout.run()` or `graph.view.fit()` does not wait.

## A live source of your own

Without a `status`, a live source counts as loaded. Leave it out when the source has no first load. Otherwise report:

- `status`: `'loading'`, `'loadingSubset'` or `'idle'` mean loading, `'error'` or `'crashed'` failed, anything else loaded. A source that rests at `'idle'` once loaded counts as loading, so use another value such as `'ready'`.
- `on('status:change', listener)`, which returns a function that stops.
