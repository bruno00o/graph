# Draw edges along the trace of others: `follow` and `followLane`

`follow` gives a key or a list of keys of the edges to chain, in order from source to target. Each is taken through its own `waypoints` when it has some. Corners are slightly rounded and the ends trim to the node outlines.

```ts
type Line = { id: string; from: string; to: string; over: string[] }
const lines: Line[] = []

const traced = edges(lines, { source: 'from', target: 'to', follow: 'over' })
```

- A key that names no edge is reported in `issues` as `missing-carrier` and skipped until that edge arrives. An empty list draws a plain edge.
- `follow` draws the trace. `supportedBy` reads the same key lists for states and walks (multilayer skill).
- The chain is computed again as the carriers move, and picking, hovering, exports and `view.fit` with `edges` follow it.
- On a map it takes the short way across the antimeridian, and it draws on the globe.
- In a tilted view (view skill), a followed edge keeps its bends when all its nodes share one height. When its chain meets several heights, or follows a straightened edge, it draws straight, keeps its lane and warns once in development.

## Lanes

`followLane: { gap, rank }` spreads followed edges into parallel lanes wherever they share a carrier, even when they share only part of their chains. It requires `follow` on the same mark.

- `gap` is in screen pixels, 8 by default. Between two lines, it is the average of their gaps.
- `rank` is an order key, not an offset: the higher rank runs to the left of travel. No rank means 0.
- Lines of equal rank are ordered so that those leaving the common stretch to the left run on the left, then by arrival order (mark order, then data order).
- Opposite directions get separate places. A followed edge from a mark without `followLane` draws on the carriers and takes no place.
- The order is frozen while nodes move (drag, layout, animation) and sorted again at rest.

## Common mistakes

### HIGH Combining `follow` with `waypoints` or `merge`, or `followLane` alone

`follow` and `waypoints` both fix the path, and a merged edge has no path of its own: one mark cannot have both, and `followLane` needs `follow` on its mark. `defineGraph` throws a `TypeError` at run time, which the compiler does not see. Draw the followed lines with their own mark.

```ts
import { edges } from '@bruno00o/graph'

type Line = { id: string; from: string; to: string; over: string[]; via: [number, number][] }
const lines: Line[] = []

const wrong = edges(lines, { source: 'from', target: 'to', follow: 'over', waypoints: 'via' })
const right = edges(lines, { source: 'from', target: 'to', follow: 'over' })
```

### MEDIUM Reading the trace of a followed edge before `settled()`

The chains are laid out in slices between frames, the lines in view first, and a line keeps its previous trace, or has none, until a slice reaches it. Await `graph.settled()` before exporting or measuring a followed edge; it also waits for the lanes to be sorted again after a move.

### MEDIUM Treating `rank` as an offset or expecting a lane without `followLane`

Ranks 0, 5 and 9 give three lanes one `gap` apart, not 5 and 9 gaps. A followed edge from a mark without `followLane` draws over the lanes of the others.
