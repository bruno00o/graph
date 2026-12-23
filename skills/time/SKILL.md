---
name: time
description: >
  Use when giving @bruno00o/graph nodes, edges and shapes a time, a period or
  several periods, showing only what exists in a time window, fading elements
  in and out at the edges of the window, controlling the window from
  application state, or adding a timeline with a histogram that brushes, steps
  and plays (default element, a renderer of your own, or the React Timeline
  component and useTimeline hook), counting the events of the application on
  the bar, moving a single moment instead of a window, a timeline that follows
  no graph, giving elements values that change over time from a journal of
  changes (the history option and historyFrom, a color, size or label that
  follows the cursor, elements that come and go), also on a map graph.
metadata:
  purpose: >
    Time in @bruno00o/graph: the time channel of nodes, edges and shapes, the time
    window and its exact boundaries, the fade, the controlled window, the
    timeline companion with its store and actions, events of the application and
    a moment as cursor, values that change over time from a journal of changes
    (history, scales over the whole journal), and the mistakes that leave
    everything showing, nothing playing or a window one moment off.
  type: sub-skill
  library: '@bruno00o/graph'
sources:
  - src/timeline/index.ts
  - src/timeline/view.ts
  - src/timeline/events.ts
  - src/core/time-range.ts
  - src/react/index.tsx
  - src/types.ts
  - src/host/graph-instance.ts
  - src/host/events.ts
  - src/history/index.ts
  - src/core/history.ts
  - src/core/periods.ts
  - src/history/presence.ts
  - docs/content/docs/(guide)/time.mdx
  - docs/content/docs/api/timeline.mdx
  - docs/content/docs/api/history.mdx
requires:
  - core
---

# Show a graph through time

Elements carry a `time`, the graph holds a time window, and only elements that exist in the window show. A timeline is a companion that draws a histogram of these times and moves the window. A history gives elements values that change over time. Load the core skill first (`intent load @bruno00o/graph#core`). Times are numbers (milliseconds since the epoch) or `Date` objects, never strings.

## Core Patterns

### Give elements a time

`time` on `nodes()`, `edges()` and `shapes()` is a field name or a function of the item. It gives one of:

- a moment: the element exists at that moment only;
- a period `{ start, end }`, from `start` included to `end` left out. A missing or `null` end leaves it open on that side;
- a list of moments and periods: the element exists in each of them and is hidden between them. An empty list means it never exists;
- `null`, `undefined`, or any other value (a string, `NaN`): no time, the element always shows.

```ts
import { defineGraph, edges, nodes } from '@bruno00o/graph'

type Item = { id: string; label: string; created: number; closed: number | null }
type Link = { id: string; from: string; to: string; since: Date }

const items: Item[] = []
const links: Link[] = []

const definition = defineGraph({
  marks: [
    edges(links, { source: 'from', target: 'to', time: 'since' }),
    nodes(items, {
      label: 'label',
      time: (item) => ({ start: item.created, end: item.closed }),
    }),
  ],
  time: { fade: 30 * 86_400_000 },
})
```

An element that comes and goes takes a list:

```ts
import { nodes } from '@bruno00o/graph'

type Stay = { from: Date; to: Date | null }
type Item = { id: string; stays: Stay[] }
declare const items: Item[]

const visits = nodes(items, {
  time: (item) => item.stays.map((stay) => ({ start: stay.from, end: stay.to })),
})
```

- Periods that overlap or touch merge, and a period whose end comes before its start counts as the moment of its start.
- An edge exists where its own periods meet those of both ends. An edge without a time follows its ends.
- A merged edge spans from the earliest start to the latest end of its members, and has no time when one of them has none. To make its `count` follow the window, see `aggregateMembers: 'window'` (groups skill).
- A shape follows the window on its own, and the timeline ignores its times.

### Show a time window

Without a window every element shows. A window is `{ start, end }`, `start` included and `end` left out; a missing end leaves it open. Set it at mount with `initialTime`, then with `graph.time.set`.

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; created: number }
const items: Item[] = []
const definition = defineGraph({ marks: [nodes(items, { time: 'created' })] })

const graph = mountGraph(document.body, {
  definition,
  ariaLabel: 'Sample graph',
  initialTime: { start: new Date(2024, 0, 1), end: new Date(2024, 6, 1) },
})

graph.time.set({ start: Date.UTC(2023, 0, 1), end: Date.UTC(2024, 0, 1) })
graph.time.set({ start: new Date(2024, 0, 1) })
graph.time.set({ start: Date.UTC(2024, 5, 1), end: Date.UTC(2024, 5, 1) })
const current = graph.time.get()
graph.time.set(null)
graph.on('timechange', ({ time }) => console.log(time, current))
```

- A period shows when it starts before the window ends and ends after the window starts. A moment shows from the start of the window, included, to its end, left out.
- A window with `start` equal to `end` is a single moment: it shows what exists then.
- `graph.time.get()` returns `{ start, end }` as numbers, `null` for an open end, or `null` without a window. Each change emits `timechange` and updates `time` in the store.
- `time.set` throws a `RangeError` for an end that is not a finite time or a start after the end.
- Hidden elements are not drawn, picked, lassoed, focused, counted by the legend, wrapped by hulls or exported. They stay in the data, the selection and the states; layouts still place them and `view.fit` still frames them, so nothing moves with the window.

### Control the window from state

Pass `time` at mount with `onTimeChange`: `graph.time.set` and the timeline then only call `onTimeChange`, and only `update({ time })` moves the window. Pass `time: null` for a controlled graph with no window yet: any value other than `undefined` makes it controlled, for its whole life.

```ts
import { defineGraph, mountGraph, nodes, type TimeWindowInput } from '@bruno00o/graph'

type Item = { id: string; created: number }
const items: Item[] = []
const definition = defineGraph({ marks: [nodes(items, { time: 'created' })] })

let window: TimeWindowInput | null = null
const graph = mountGraph(document.body, {
  definition,
  ariaLabel: 'Sample graph',
  time: window,
  onTimeChange: (event) => {
    window = event.time
    graph.update({ time: window })
  },
})
```

In React, give `<Graph>` the `time` and `onTimeChange` props from the first render; a plain `setState` is enough and playback stays smooth.

### Fade elements at the window edges

`time: { fade }` in `defineGraph`, in the milliseconds of the data, fades elements in after the window reaches them and out before it leaves. An element exactly at the edge of the window is then hidden, and a single-moment window shows what exists partly faded: leave `fade` at 0 for exact snapshots.

### Add a timeline

`createTimeline(graph, options)` follows the time of the graph, keeps its state in `timeline.store`, and moves the graph's window. `mountTimeline(timeline, options)` renders it: a play button, the histogram, the window as a brush with two handles, and ticks.

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'
import { createTimeline, mountTimeline } from '@bruno00o/graph/timeline'

type Item = { id: string; created: number }
const items: Item[] = []
const graph = mountGraph(document.body, {
  definition: defineGraph({ marks: [nodes(items, { time: 'created' })] }),
  ariaLabel: 'Sample graph',
})

const timeline = createTimeline(graph, { mode: 'slide', loop: true, bins: 80 })
const view = mountTimeline(timeline, {
  ariaLabel: 'Timeline',
  labels: { play: 'Play', start: 'Start of the window', end: 'End of the window', window: 'Window' },
})
document.body.append(view.element)

timeline.brush(new Date(2023, 0, 1), new Date(2023, 3, 1))
timeline.step()
timeline.update({ mode: 'grow', speed: 7 * 86_400_000 })
timeline.play()
```

- `createTimeline` options: `bins` (about 80), `ticks` (about 6), `speed` (milliseconds of data time per second, by default the extent in twenty seconds), `mode` (`'slide'` keeps the width of the window, `'grow'` keeps its start), `loop`, `extent` (fix one end or both, for instance a whole year).
- Actions: `set`, `brush(a, b)`, `move(by)`, `nudge(end, count)`, `step(count)`, `clear`, `zoom(factor, at)`, `pan`, `fit`, `play`, `pause`, `toggle`, `update(options)`, `destroy`.
- `mountTimeline` options: `labels` (accessible names: `play`, `start`, `end`, `window`, and `range(start, end)`), `ariaLabel`, `format(time, unit, use)`, `height` (48), `wheel` (zoom and pan the bar), `snap` (ends snap to bins, Alt frees them).
- The timeline writes no text of its own: give `labels`. Ticks are written in the language of the page (`<html lang>`), or by your `format`.
- By keyboard, the first arrow key on the bar creates the window, the arrows move it, and Delete or Backspace removes it.
- Bins follow the local calendar (a day, a week starting Monday, a month, a year or a multiple). Elements without a time are not counted, and one with several periods counts once in a bin.
- Destroying the graph destroys its timelines. `timeline.destroy()` leaves the window where it is, and `view.destroy()` removes the element only.

To draw a timeline with your own components, read `timeline.store` (`extent`, `range`, `bins`, `unit`, `step`, `ticks`, `window`, `playing`, `speed`, `mode`, `loop`) and call the actions:

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'
import { createTimeline } from '@bruno00o/graph/timeline'

type Item = { id: string; created: number }
const items: Item[] = []
const graph = mountGraph(document.body, {
  definition: defineGraph({ marks: [nodes(items, { time: 'created' })] }),
  ariaLabel: 'Sample graph',
})
const timeline = createTimeline(graph, { loop: true })

const output = document.createElement('output')
const button = document.createElement('button')
button.type = 'button'
button.addEventListener('click', () => timeline.toggle())
timeline.store.subscribe(() => {
  const { bins, window, playing } = timeline.store.get()
  button.textContent = playing ? 'Pause' : 'Play'
  output.textContent = `${bins.length} bins, ${window ? new Date(window.start ?? 0).toISOString() : 'all'}`
})
```

On a map graph (map skill) the timeline works the same. Tear down in reverse order: `view.destroy()`, `timeline.destroy()`, `graph.destroy()`, then `map.remove()`.

### Count events of the application, and move a moment

`createTimeline(graph, { events })` counts a log of what changed and when, stacked by kind. `instant: true` makes the window a single moment, a cursor. `createTimeline({ events })`, without a graph, keeps the window in its own state for you to apply to any graphs. `stepEvent()` goes to the next event, and `timeline.events(moment)` lists the events for a panel. Read [references/events.md](references/events.md) to write one.

### Give elements values that change over time

`time` says when an element exists; a history says what its fields are at each moment. A journal of changes, each a key, a moment and values, goes through `historyFrom` (`@bruno00o/graph/history`) into the `history` option of `nodes()`, `edges()` or `shapes()`. The graph then reads each element as its item plus the values of the entries up to the end of the window, and the same journal can drive the bar.

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'
import { historyFrom } from '@bruno00o/graph/history'
import { createTimeline } from '@bruno00o/graph/timeline'

type Item = { id: string; state: 'idle' | 'active'; level: number }
type Change = {
  time: Date
  kind: 'state' | 'level'
  node: string
  state?: Item['state']
  level?: number
}

declare const items: Item[]
declare const changes: Change[]

const history = historyFrom(changes, {
  key: 'node',
  values: (change) => ({ state: change.state, level: change.level }),
})

const graph = mountGraph(document.body, {
  definition: defineGraph({ marks: [nodes(items, { color: 'state', size: 'level', history })] }),
  ariaLabel: 'Sample graph',
})
const timeline = createTimeline(graph, { events: changes, eventKind: 'kind', instant: true })
timeline.stepEvent()
```

- Entries are read as `{ key, time, values }`; the `key`, `time` and `values` options read other shapes. The data is an array or a live source, whose loading counts in `data.loading`, `loaded()` and `waitForData`.
- The values are those at the end of the window. With a single moment, the entries at that moment count; with a period, only those before its end; without a window or with an open end, every entry.
- Entries apply in time order, then in arrival order. `undefined` keeps the value of a field and `null` sets it. Any field can change, the ends of an edge, the parent of a node or a position included, except those the mark reads for `key` and `time`.
- `datumOf`, event targets, the accessors of the mark, the legend and exports receive a copy of the item with the values applied, new whenever an entry applies: do not compare items by identity across moments.
- `graph.history.of({ kind, key })` lists every entry of an element, and `graph.history.instant()` is the moment the values are read at (`Infinity` without window).

[references/history.md](references/history.md) covers what a plain journal does not: items kept in their latest state with a journal of before and after (`into`, `before`), entries that say when an element is there (`present`), the scales and the legend over the whole journal, React, and costs.

### Use the timeline in React

`<Timeline>` and `useTimeline` come from `@bruno00o/graph/react` and read the graph of the `<Graph>` or `<MapGraph>` around them; elsewhere pass it with the `graph` prop or option. `<Timeline>` takes the options of `createTimeline` and `mountTimeline`. `useTimeline` returns `{ state, timeline }`, `timeline` being `null` until the first layout effect.

```tsx
import { defineGraph, nodes } from '@bruno00o/graph'
import { Graph, Timeline, useTimeline } from '@bruno00o/graph/react'

type Item = { id: string; created: number }
const items: Item[] = []
const definition = defineGraph({ marks: [nodes(items, { time: 'created' })] })

function Slider() {
  const { state, timeline } = useTimeline({ mode: 'grow' })
  return (
    <button type="button" onClick={() => timeline?.toggle()}>
      {state.playing ? 'Pause' : 'Play'} ({state.bins.length} bins)
    </button>
  )
}

export function Dated() {
  return (
    <Graph definition={definition} ariaLabel="Dated graph" style={{ height: 480 }}>
      <Timeline loop ariaLabel="Timeline" labels={{ play: 'Play' }} />
      <Slider />
    </Graph>
  )
}
```

- Each `<Timeline>` and `useTimeline` makes its own timeline: they share the window but not playback. To draw the timeline that `useTimeline` made, pass it to `<Timeline timeline={timeline} />`.
- `graph: null` waits for a graph and stays empty. `graph: false` follows no graph and counts `events`.

## Common Mistakes

### HIGH Giving times as strings

A string is not a time: through a function or a cast, the element has no time, always shows, and nothing is reported. The type refuses a string field:

```ts expect-error=TS2769
import { nodes } from '@bruno00o/graph'

type Item = { id: string; created: string }
const items: Item[] = []

nodes(items, { time: 'created' })
```

Write `time: (item) => Date.parse(item.created)`, or store a number.

### HIGH An empty list where no time was meant

`time: (item) => item.stays.map(...)` returns `[]` for an item without stays, which no window ever shows. When the element should always show, return `null`: `item.stays.length > 0 ? item.stays.map(...) : null`.

### MEDIUM One period from the first start to the last end

An element that comes and goes, given `{ start: first, end: last }`, shows in every gap between its stays, and the histogram counts it there. Give the list of its periods. A GEXF file gives them as `spells` (file-formats skill).

### HIGH Expecting the end of a period to be inside the window

A period `{ start: 1, end: 5 }` does not show in the window `{ start: 5 }`, and a moment at 5 does not show in `{ end: 5 }`. To see one instant, use a window with `start` equal to `end`, not a one-millisecond window.

### HIGH Controlling the window without both props

A graph mounted without `time` ignores `update({ time })`. One mounted with `time`, even `null`, ignores `time.set` and the timeline until `update({ time })` or the `time` prop answers: an `onTimeChange` that does not apply the window leaves it frozen and playback stuck.

### HIGH Building the history in render

The graph keeps its index on the object `historyFrom` returns. One built again at every render, or in a function called at every update as here, is a new history: the journal is indexed again and every element read again.

```ts
import { defineGraph, nodes } from '@bruno00o/graph'
import { historyFrom } from '@bruno00o/graph/history'

type Item = { id: string; state: string }
type Change = { key: string; time: number; values: { state: string } }
declare const items: Item[]

export function definitionOf(changes: Change[]) {
  return defineGraph({ marks: [nodes(items, { color: 'state', history: historyFrom(changes) })] })
}
```

Make it once, at module level or in `useMemo` keyed on the entries, and give the same object to each definition.

### MEDIUM Rebuilding `events` or its readers in render

`useTimeline({ events: log.map(toEvent), eventTime: (event) => event.at })` makes a new array of new objects and a new function on every render, so the timeline counts every event again. Keep the array in state or `useMemo`, and give field names, or functions declared outside the component, to `eventTime` and `eventKind`.

### MEDIUM `graph: null` where `graph: false` was meant

With `graph: null` a timeline of `events` waits for a graph and never counts. `graph: false` is a timeline without a graph.

### MEDIUM A timeline over data with no times

With no node or edge carrying a time and no `events`, `state.extent` is `null` and `play()` does nothing. Give elements a `time`, or fix the bar with the `extent` option. Times on shapes do not count.

### MEDIUM A field channel that cannot see values merged with `into`

With `into: 'data'` the values go into the object held by `data`, so `color: 'state'` still reads `item.state`, which does not exist, and every element gets the default color. Read the fields with functions: `color: (item) => item.data.state`.

### MEDIUM `history` on `groups()`

```ts expect-error=TS2769
import { groups } from '@bruno00o/graph'
import { historyFrom } from '@bruno00o/graph/history'

type Item = { id: string; state: string }
type Change = { key: string; time: number; values: { state: string } }
declare const items: Item[]
declare const changes: Change[]

groups(items, { by: 'state', history: historyFrom(changes) })
```

A group has no history. Give it to the `nodes()` mark whose items the groups gather.

### MEDIUM A `history` that `historyFrom` did not make

The type is open: an object typed by hand compiles, and `defineGraph` throws a `TypeError`. Keep the object that `historyFrom` returns, and do not copy or spread it.

```ts
import { defineGraph, type HistorySource, type HistoryValues, nodes } from '@bruno00o/graph'

type Item = { id: string; state: string }
declare const items: Item[]

const history: HistorySource<HistoryValues<Item>> = {}

export const definition = defineGraph({ marks: [nodes(items, { color: 'state', history })] })
```

### MEDIUM Expecting the scales to follow the moment

The scales of a mark with a history cover every value of the whole journal, so the cursor never rescales anything and a category keeps its color. A moment with only small values looks compressed. Set `scales.size` or `scales.color` with a `domain` to fix the bounds yourself; no option reads the values of the moment alone.

### MEDIUM A wide jump over a large journal

A step reads again only the elements whose entries it crosses, while a jump (a brush over weeks, `time.set(null)`) reads every element it crosses, one slow frame at 100,000 nodes and a million entries. Step by bins or by event, and do not change the items, the marks or the journal in the same step.

### MEDIUM Mixing local and UTC times

Bins, ticks and weeks follow the local time zone. `new Date(2024, 0, 1)` is local midnight, while `Date.UTC(2024, 0, 1)` and `Date.parse('2024-01-01')` are UTC midnight. Store times one way and give the window the same way, or the edges look some hours off.

### MEDIUM Fade in the wrong unit

`time.fade` is in the milliseconds of the data: thirty days is `30 * 86_400_000`. When your times are in another unit, so is the fade.

### MEDIUM Expecting the layout to follow the window

Layouts place every node whatever the window, so the graph does not rearrange when it moves. To lay out only what exists at a time, filter the data for that window.

### MEDIUM A timeline outside `<Graph>` without a graph

`<Timeline>` and `useTimeline` throw when no graph is around them: pass `graph`, `graph: null` while it is not there yet, or `graph: false` for a timeline of events.

## Completion

The task is done when:

- no time is a string, and an element with no period returns `null`, not `[]`;
- the window is set with `initialTime`, `graph.time.set`, a timeline, or the controlled `time` and `onTimeChange` pair, answered with `update({ time })`;
- snapshots use `start` equal to `end`;
- `events`, its readers and the object of `historyFrom` are made once, and the same entries feed the bar and the graph;
- `labels` and the page language (or `format`) give accessible names and readable ticks;
- `tsc` accepts the code with no cast.

## References

Every page has a Markdown version: add `.md` to its URL.

- [Events and moments](references/events.md), [History](references/history.md)
- [Time](https://bruno00o.github.io/graph/docs/time), [several periods](https://bruno00o.github.io/graph/docs/time#several-periods), [events](https://bruno00o.github.io/graph/docs/time#events), [values over time](https://bruno00o.github.io/graph/docs/time#values-over-time), [historyFrom](https://bruno00o.github.io/graph/docs/api/history), [createTimeline and mountTimeline](https://bruno00o.github.io/graph/docs/api/timeline)
- Examples: [the time window](https://bruno00o.github.io/graph/examples/time), [moments and periods](https://bruno00o.github.io/graph/examples/time-moments), [graph that grows](https://bruno00o.github.io/graph/examples/time-growth), [time slider of your own](https://bruno00o.github.io/graph/examples/time-slider), [map in time](https://bruno00o.github.io/graph/examples/map-time-window), [history of changes](https://bruno00o.github.io/graph/examples/change-history), [values over time](https://bruno00o.github.io/graph/examples/values-over-time), [several periods](https://bruno00o.github.io/graph/examples/several-periods)
