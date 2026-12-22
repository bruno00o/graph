# Persist positions: other collections, degrees, surfaces, groups

What `persistPositions` does beyond writing `x` and `y` into the rows of the graph.

## Contents

- Positions in their own collection
- Write degrees back
- Write each surface into its own fields
- Which rows are written
- Mistakes

## Positions in their own collection

`key` maps a node key to a row key when they differ, and `create(nodeKey, point, geo)` builds a row that does not exist yet. `x` and `y` name other fields of the row.

```ts
import type { GraphInstance } from '@bruno00o/graph'
import { persistPositions } from '@bruno00o/graph/db'
import type { Collection } from '@tanstack/db'

type Place = { id: string; node: string; x: number; y: number }

declare const graph: GraphInstance
declare const places: Collection<Place, string>

export const { stop } = persistPositions(graph, {
  collection: places,
  key: (nodeKey) => `place:${nodeKey}`,
  create: (nodeKey, point) => ({ id: `place:${nodeKey}`, node: String(nodeKey), ...point }),
})
```

Read them back with a live query that joins nodes and places, keyed by the node key (`getKey`).

## Write degrees back

For nodes placed by `longitude` and `latitude`, on a map or not, name the fields that hold the degrees, both of them. A drag is then written back in degrees, and `x` and `y` only when you name them too. The third argument of `create` is the position in degrees.

```ts
import type { GraphInstance } from '@bruno00o/graph'
import { persistPositions } from '@bruno00o/graph/db'
import type { Collection } from '@tanstack/db'

type Place = { id: string; lng: number; lat: number }

declare const graph: GraphInstance
declare const places: Collection<Place, string>

export const { stop } = persistPositions(graph, {
  collection: places,
  longitude: 'lng',
  latitude: 'lat',
  create: (key, _point, geo) => ({ id: String(key), lng: geo.longitude, lat: geo.latitude }),
})
```

## Write each surface into its own fields

A graph that moves between its canvas and a map (map skill) has positions in layout units on one side and in the world units of the map on the other. `surfaces` names the sides whose moves are written; by default, only the side the graph is on at the call. Call `persistPositions` once for each side:

```ts
import type { GraphInstance } from '@bruno00o/graph'
import { persistPositions } from '@bruno00o/graph/db'
import type { Collection } from '@tanstack/db'

type Place = { id: string; x: number; y: number; lng: number; lat: number }

declare const graph: GraphInstance
declare const places: Collection<Place, string>

export const canvas = persistPositions(graph, { collection: places, surfaces: ['canvas'] })
export const map = persistPositions(graph, {
  collection: places,
  longitude: 'lng',
  latitude: 'lat',
  surfaces: ['map'],
})
```

## Which rows are written

- A node with no row is skipped unless `create` builds one. The groups of `groups()` have no row and are always skipped.
- A folded group that moves writes the rows of its hidden members, which move with it. Spread children of a dragged group are written at their place, not where they are drawn.
- `mutationFn` receives `{ transaction }`; `transaction.mutations` is `PendingMutation<Item>[]`, a type of `@tanstack/db`. Annotate the parameter when you share one options object between graphs, and write `pendingState: 'saving' as const`.

## Mistakes

### MEDIUM Writing world units into rows that hold degrees

Without `longitude` and `latitude`, `persistPositions` writes `x` and `y` in world units. A mark that reads `longitude` and `latitude` ignores those fields, so a dragged node never moves in the rows. Name the degree fields.

### MEDIUM Writing both surfaces into the same fields

`surfaces: ['canvas', 'map']` into one pair of fields flips the rows between two scales, and nodes jump when the graph changes side. Write each side into its own fields.
