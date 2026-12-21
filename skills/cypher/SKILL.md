---
name: cypher
description: >
  Use when drawing the result of a Cypher query from a graph database driver, or
  its JSON copy sent by a backend, with @bruno00o/graph: turning records, nodes,
  relationships and paths into nodes and edges, typing node and relationship
  properties, keeping 64-bit integers, dates, durations and spatial points
  usable, handling relationships whose end node was not returned, merging
  several queries, sending large path results without repeating each node,
  reading rows built as plain maps, and exploring a database one neighborhood at
  a time with a query per expanded node.
metadata:
  purpose: >
    The @bruno00o/graph/cypher entry point: cypherGraph, which reads the values
    of a Cypher result into deduplicated nodes and edges for the marks, and how
    to combine it with createExploration, how a large result is wrapped so each
    node is sent once, and the mistakes that lose digits, leave edges waiting or
    break typing.
  type: composition
  library: '@bruno00o/graph'
sources:
  - src/cypher/index.ts
  - src/cypher/values.ts
  - docs/content/docs/(guide)/cypher.mdx
  - docs/content/docs/api/cypher-graph.mdx
requires:
  - core
---

# Draw Cypher results

Load the core skill first (`intent load @bruno00o/graph#core`): the result becomes two arrays that feed `nodes()` and `edges()`, with keys and updates as in core. This skill covers `cypherGraph` from `@bruno00o/graph/cypher`.

`cypherGraph` runs no query and imports no driver: your code queries the database and passes the result in. It reads values by shape, so it accepts the objects of the official `neo4j-driver` (`QueryResult`, `EagerResult`, `Record`, `Node`, `Relationship`, `Path`) and the same data parsed from JSON.

## Setup

```ts no-check
import { defineGraph, edges, nodes } from '@bruno00o/graph'
import { cypherGraph } from '@bruno00o/graph/cypher'
import neo4j from 'neo4j-driver'

const driver = neo4j.driver(url, neo4j.auth.basic(user, password))
const result = await driver.executeQuery('MATCH (a)-[r:KNOWS]->(b) RETURN a, r, b LIMIT 200')
const { nodes: items, edges: links } = cypherGraph(result)
```

`neo4j-driver` is not a dependency of this package. Once you hold `items` and `links`:

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'
import { cypherGraph, type CypherInput } from '@bruno00o/graph/cypher'

declare const result: CypherInput

const { nodes: items, edges: links } = cypherGraph<{ name: string }, { since: number }>(result)

const definition = defineGraph({
  marks: [
    edges(links, { source: 'source', target: 'target', color: 'type' }),
    nodes(items, {
      color: (node) => node.labels[0],
      label: (node) => node.properties.name,
    }),
  ],
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Query result' })
console.log(graph.count())
```

- Nodes are `{ id, labels, properties }` and need no `key` option.
- Edges are `{ id, type, source, target, properties }`. The edge mark needs `source: 'source'` and `target: 'target'`.
- Every `id`, `source` and `target` is the `elementId` of the database, never a property you stored under the name `id`.

## Core Patterns

### Pass any result in

`cypherGraph(input, options?)` takes a driver result, a row, a list of results or rows, or one node, relationship or path.

- Nodes, relationships and paths are found wherever they sit: in a column, a list or a map, at any depth. Other values (numbers, text, dates) are ignored.
- Elements are deduplicated by `elementId`, the first occurrence wins, and keep the order they first appear in. Merge several queries with `cypherGraph([first, second])`.
- Old servers without `elementId` are read by `identity`, `start` and `end`.
- Rows can hold plain maps instead of driver objects. A node is `{ elementId, labels, properties }`; a relationship is `{ elementId, type, startNodeElementId, endNodeElementId, properties }`, and one without its two ends is left out.
- A property whose value is `null` is left out of `properties`. A `null` inside a list or a nested map stays.
- The type arguments `cypherGraph<NodeProperties, EdgeProperties>(result)` are an assertion, like the type of `JSON.parse`: nothing checks them.

### Send results from a backend

Credentials stay on the server. Send the driver's records as JSON and give the parsed body to `cypherGraph` in the browser, or convert on the server and send `{ nodes, edges }`, which is plain JSON already.

```ts
import { cypherGraph } from '@bruno00o/graph/cypher'

export async function load(id: string) {
  const response = await fetch('/api/graph', { method: 'POST', body: JSON.stringify({ id }) })
  return cypherGraph<{ name: string }>(await response.json())
}
```

`JSON.stringify(result.records)` is enough on the server: integers become `{ low, high }` pairs, which the adapter reads back. Leave the driver's `useBigInt` off, since `JSON.stringify` cannot write a `bigint`.

### Convert integers, dates, durations and points

Property values are converted in nodes and relationships, inside lists and maps too.

| Cypher value | Becomes |
| --- | --- |
| Integer (64 bits) | With `integers: 'safe'` (default), a `number` when exact, else a decimal string: type it `number \| string` |
| Float | A `number`, untouched |
| `date`, `time`, `localtime`, `localdatetime`, `datetime` | An ISO 8601 string, such as `'2024-03-09T07:05:03+01:00[Europe/Paris]'`, never a `Date` |
| Duration | `{ months, days, seconds, nanoseconds }`, numbers |
| Point | `{ srid, x, y }`, with `z` in 3D. For SRID 4326, `x` is the longitude and `y` the latitude |

Other values of `integers`: `'number'` (large values lose digits), `'string'`, `'bigint'`, `'keep'` (the driver value), or a function `(value: bigint) => unknown`.

```ts
import { cypherGraph, type CypherInput } from '@bruno00o/graph/cypher'
import { nodes } from '@bruno00o/graph'

type Place = {
  name: string
  founded: string
  population: number | string
  location: { srid: number; x: number; y: number }
}

declare const result: CypherInput

const { nodes: items } = cypherGraph<Place>(result, { integers: 'safe' })

export const places = nodes(items, {
  label: (node) => node.properties.name,
  longitude: (node) => node.properties.location.x,
  latitude: (node) => node.properties.location.y,
})
```

A numeric channel such as `size` needs `Number(node.properties.population)`, or `integers: 'number'` when the values are known to be small. `longitude` and `latitude` place nodes on a map (map skill).

### Slim down a large result

A query that returns paths sends every node again in every row. For tens of thousands of paths, wrap the query on the backend so that the database sends each distinct element once, with only the properties you draw. Read [references/large-results.md](references/large-results.md) for the Cypher template (Neo4j 5.23 or later) and its limits.

### Explore a database one neighborhood at a time

A node with its relationships is a neighborhood, which is what `createExploration` needs (tanstack-query skill). `cypherGraph` returns `{ nodes, edges }` and the exploration reads `id`, so a neighborhood is one converted query:

```ts
import { defineGraph, edges, type Key, nodes } from '@bruno00o/graph'
import {
  type CypherEdge,
  type CypherInput,
  type CypherNode,
  cypherGraph,
} from '@bruno00o/graph/cypher'
import { createExploration } from '@bruno00o/graph/query'
import { QueryClient } from '@tanstack/query-core'

type Person = { name: string; rank: number }
type Link = { weight: number }

declare function run(statement: string, parameters: Record<string, unknown>): Promise<CypherInput>

const neighbors = (key: Key) => ({
  queryKey: ['neighbors', key],
  queryFn: async () => {
    const result = await run(
      'MATCH (n) WHERE elementId(n) = $id OPTIONAL MATCH (n)-[r]-(m) RETURN n, r, m',
      { id: key },
    )
    return cypherGraph<Person, Link>(result)
  },
})

const exploration = createExploration<CypherNode<Person>, CypherEdge<Link>>(new QueryClient(), {
  roots: ['4:db:0'],
  neighbors,
})

export const definition = defineGraph({
  marks: [
    edges(exploration.edges, { source: 'source', target: 'target', color: 'type' }),
    nodes(exploration.nodes, { label: (node) => node.properties.name }),
  ],
})
```

- `OPTIONAL MATCH` returns the node even when it has no relationship.
- To start from a first query (`MATCH ... LIMIT 300`), use a sentinel root such as `'overview'`, which does not have to be a node: `neighbors` runs the overview query for it, and the neighborhood query for any other key.
- From a page, `run` calls your backend.

## Databases

Checked against running servers: Neo4j 5.26 and Memgraph 3.14, with `neo4j-driver` 6.3.0. Other databases that speak Bolt go through the same driver. Neptune with openCypher over HTTPS, Apache AGE and FalkorDB return other formats and have not been checked: do not promise they work.

## Common Mistakes

### HIGH Using a stored `id` property as the key

A property called `id` sits in `node.properties.id`. Edges point at `elementId`s, so mapping the node key to a property makes every edge wait for a node that never comes. Leave the `key` option out.

### HIGH Losing digits with `integers: 'number'`

64-bit ids and counts above `Number.MAX_SAFE_INTEGER` lose digits silently with `'number'`. Keep the default `'safe'`, or choose `'string'` or `'bigint'` on purpose. With `'bigint'` the values cannot go through `JSON.stringify`.

### MEDIUM Reading `properties` without a type

Properties are `unknown` by default, so a channel that needs a string or a number does not compile. Pass the property types, or convert with `String(...)` or `Number(...)`.

```ts expect-error=TS2769
import { nodes } from '@bruno00o/graph'
import { cypherGraph, type CypherInput } from '@bruno00o/graph/cypher'

declare const result: CypherInput

const { nodes: items } = cypherGraph(result)

nodes(items, { label: (node) => node.properties.name })
```

### MEDIUM Forgetting `source` and `target` on the edge mark

They are required even though the fields have those names.

```ts expect-error=TS2769
import { edges } from '@bruno00o/graph'
import { cypherGraph, type CypherInput } from '@bruno00o/graph/cypher'

declare const result: CypherInput

const { edges: links } = cypherGraph(result)

edges(links, { color: 'type' })
```

### MEDIUM Edges that wait because the query returned only relationships

After `RETURN r`, the edges are kept but wait for their ends (`graph.count().pending`). Return the end nodes too (`RETURN a, r, b`), or merge a result that holds them into the next `update`.

### MEDIUM Returning whole paths for a large result

`RETURN p` over tens of thousands of paths repeats every node, with all its properties, and the transfer and the parsing grow with it. Wrap the query ([references/large-results.md](references/large-results.md)) and give the color scale a `domain`, since the wrapper does not keep the row order and categories take their color in the order of arrival.

### MEDIUM Testing a property for `null`

`cypherGraph` drops `null` properties, those of a projection `element { .name, .born }` included, so `=== null` never matches. Type the property as optional:

```ts
import { nodes } from '@bruno00o/graph'
import { cypherGraph, type CypherInput } from '@bruno00o/graph/cypher'

declare const result: CypherInput

const { nodes: items } = cypherGraph<{ name: string; born?: number }>(result)

nodes(items, { label: (node) => `${node.properties.name} ${node.properties.born ?? ''}` })
```

### MEDIUM Not expecting a map of your own to be read as a value

A property map with exactly the fields of a date, duration, point or integer pair is converted as one. Rename a field of such a map, or pass `integers: 'keep'` for integer pairs.

### MEDIUM Running the query in the browser with credentials

Database credentials in a page are public. Query on a backend.

### MEDIUM Letting TypeScript infer the types of an exploration

With a plain `{ queryKey, queryFn }`, `createExploration` gives nodes the type `{ readonly id: Key }`. Write `createExploration<CypherNode<Person>, CypherEdge<Link>>(...)`.

## Completion

The task is done when:

- the query returns the nodes with their relationships (`RETURN a, r, b`, or `OPTIONAL MATCH` for neighborhoods);
- `cypherGraph` receives property types, optional where the database may hold `null`, and the edge mark reads `source` and `target`;
- a large path result is wrapped on the backend, not sent whole;
- `graph.count().pending` is 0, or the waiting edges are expected;
- queries that need credentials run on a backend;
- `tsc` accepts the code.

## References

Every page has a Markdown version: add `.md` to its URL.

- [Cypher guide](https://bruno00o.github.io/graph/docs/cypher), [Large results](https://bruno00o.github.io/graph/docs/cypher#large-results), [cypherGraph](https://bruno00o.github.io/graph/docs/api/cypher-graph), [Rows as maps](https://bruno00o.github.io/graph/docs/api/cypher-graph#rows-as-maps), [TanStack Query](https://bruno00o.github.io/graph/docs/tanstack-query)
- Example: [Cypher results](https://bruno00o.github.io/graph/examples/cypher-results)
