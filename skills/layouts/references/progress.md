# Follow the progress of a layout


```ts
import type { GraphInstance } from '@bruno00o/graph'

export function watchLayout(graph: GraphInstance, bar: HTMLProgressElement) {
  const stop = graph.store.subscribe(() => {
    const { running, progress } = graph.store.get().layout
    bar.hidden = !running
    bar.value = progress
  })
  const off = graph.on('layoutend', ({ name, completed, error }) => {
    if (error !== undefined) console.error(name, error)
    else console.log(name, completed ? 'done' : 'stopped')
  })
  return () => {
    off()
    stop.unsubscribe()
  }
}
```

`layoutstart` carries `{ name }`, `layoutend` `{ name, completed, error }`, `error` only when the layout threw. Nodes that arrive during a run join it without a new `layoutstart`. In React, read `useGraphState((state) => state.layout)` (react skill).
