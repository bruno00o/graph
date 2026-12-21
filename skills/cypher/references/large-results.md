# Large results: send each node once

A query that returns paths sends a node once per path it sits in, with all its properties. This wrapper makes the database send each distinct node and relationship once, with only the properties the graph draws. Use it in your backend from tens of thousands of paths: on 40,000 paths over 20,000 nodes it took a third of the time of the plain query, network aside.

It needs Neo4j 5.23 or later (`CALL () { … }`; the `IS ::` predicates need 5.9) and was checked on Neo4j 5.26 only. Memgraph, Neptune, Apache AGE and FalkorDB may not accept it.

## Contents

- The template
- Write the boxes from the column names
- What differs from the plain query

## The template

```cypher
CALL () {
  MATCH p = (a:Person)-[:KNOWS*1..2]->(b:Person)
  RETURN p AS path, [a, b] AS pair, {first: a} AS info
}
UNWIND [{v: path}, {v: pair}, {v: info}] AS box
WITH box.v AS element
WITH CASE
  WHEN element IS :: PATH THEN nodes(element) + relationships(element)
  WHEN element IS :: LIST<ANY> THEN element
  WHEN element IS :: MAP THEN [key IN keys(element) | element[key]]
  ELSE [element]
END AS items
UNWIND items AS element
WITH CASE
  WHEN element IS :: PATH THEN nodes(element) + relationships(element)
  WHEN element IS :: LIST<ANY> THEN element
  WHEN element IS :: MAP THEN [key IN keys(element) | element[key]]
  ELSE [element]
END AS items
UNWIND items AS element
WITH CASE
  WHEN element IS :: PATH THEN nodes(element) + relationships(element)
  WHEN element IS :: LIST<ANY> THEN element
  WHEN element IS :: MAP THEN [key IN keys(element) | element[key]]
  ELSE [element]
END AS items
UNWIND items AS element
WITH DISTINCT element
WHERE element IS :: NODE OR element IS :: RELATIONSHIP
RETURN CASE
  WHEN element IS :: NODE THEN {
    elementId: elementId(element),
    labels: labels(element),
    properties: element { .name, .born }
  }
  ELSE {
    elementId: elementId(element),
    type: type(element),
    startNodeElementId: elementId(startNode(element)),
    endNodeElementId: elementId(endNode(element)),
    properties: element { .since }
  }
END AS element
```

- **The query** goes inside `CALL () { … }`, unchanged except that every returned column needs an alias, `n.name` and `count(*)` included. Otherwise Neo4j refuses it with `Expression in CALL { RETURN ... } must be aliased (use AS)`.
- **The boxes** (`UNWIND [{v: …}]`) are written from the column names of your query. The one-field map hides the static type of the column. Without it, a query whose columns are all paths or all nodes fails at analysis (`Type mismatch: expected Map, Node or Relationship but was Path`), because Neo4j checks every branch of the `CASE`, taken or not. A column name that is not a plain identifier needs backticks.
- **The steps** each open one level: a path becomes its nodes and relationships, a list is unwound, a map gives its values. Three steps cover a path, a list of paths, and a map that holds a list of paths. Add one block per extra level: elements still wrapped after the last step are dropped without any error, so test with the deepest query you expect.
- **The end** keeps one copy of each element and drops numbers, text, dates, points and `null`. `element { .name, .born }` lists the properties to send, separately for nodes and relationships; `element { .* }` sends them all.

## Write the boxes from the column names

`EXPLAIN` plans the query and returns `keys` without running it. With `session.run`, call `keys()` on the result before awaiting it: the awaited result has no `keys`.

```ts
import { cypherGraph, type CypherInput } from '@bruno00o/graph/cypher'

declare const driver: {
  executeQuery(query: string): Promise<CypherInput & { readonly keys: readonly string[] }>
}
declare function lean(query: string, boxes: string): string
declare const query: string

const { keys } = await driver.executeQuery(`EXPLAIN ${query}`)
const boxes = keys.map((key) => `{v: \`${key}\`}`).join(', ')
const { nodes: items, edges: links } = cypherGraph(await driver.executeQuery(lean(query, boxes)))
console.log(items.length, links.length)
```

`lean` is a function of your own that returns the template with `query` and `boxes` written in.

## What differs from the plain query

- `WITH DISTINCT` does not keep the order of the rows, and categorical colors and the first placement follow the order of arrival. Give the color scale a `domain` to fix the colors (styling skill).
- `node.properties` holds only the properties you listed. Those the element does not have come back `null` and are left out, as with the plain query.
