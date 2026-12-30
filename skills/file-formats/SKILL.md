---
name: file-formats
description: >
  Use when loading a GraphML, GEXF, JSON Graph Format, DOT or CSV file into
  @bruno00o/graph nodes and edges, telling the formats apart, mapping the
  positions, colors, sizes, parents and time a file carries onto marks, typing
  the attributes of a file, reporting the data problems and unreadable files, or
  saving a graph or its positions back to one of these formats or converting
  between them.
metadata:
  purpose: >
    The @bruno00o/graph/formats entry point: the readers of five graph file
    formats and the writers of four, the shape of what they return, how a file becomes marks,
    and how a graph becomes text again, with the mistakes that lose positions,
    colors, edges or digits.
  type: sub-skill
  library: '@bruno00o/graph'
sources:
  - src/formats/index.ts
  - src/formats/types.ts
  - src/formats/graphml.ts
  - src/formats/gexf.ts
  - src/formats/json-graph.ts
  - src/formats/csv.ts
  - src/formats/dot.ts
  - src/formats/detect.ts
  - src/formats/errors.ts
  - docs/content/docs/(guide)/file-formats.mdx
  - docs/content/docs/api/formats.mdx
requires:
  - core
---

# Read and write graph files

Load the core skill first (`intent load @bruno00o/graph#core`): a file becomes plain arrays that feed `nodes()` and `edges()`, with keys, channels and updates as in core. This skill covers `@bruno00o/graph/formats`.

The readers take text and the writers return text: your code loads and saves the files (`await response.text()`, `await file.text()`, `fs.readFile(path, 'utf8')`). They run in the browser, in a worker and in Node.

## Setup

```ts
import { defineGraph, edges, mountGraph, nodes, raw } from '@bruno00o/graph'
import { readGraphml } from '@bruno00o/graph/formats'

const text = await (await fetch('/graph.graphml')).text()
const file = readGraphml(text)

const definition = defineGraph({
  marks: [
    edges(file.edges, {
      source: 'source',
      target: 'target',
      label: 'label',
      arrow: (edge) => (edge.directed ? 'target' : 'none'),
    }),
    nodes(file.nodes, {
      label: 'label',
      parent: 'parent',
      color: raw((node) => node.color ?? 'var(--graph-node)'),
      size: raw((node) => node.size ?? 12),
    }),
  ],
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Imported graph' })
console.log(file.issues.length, graph.count())
```

Every reader returns a `GraphFile`:

- `nodes`: `FileNode[]`, with the default key `id`, so `nodes()` needs no `key` option.
- `edges`: `FileEdge[]`, with `id`, `source`, `target`, `directed`. `edges()` still needs `source: 'source'` and `target: 'target'`.
- `graph`: what the file says about the graph (`directed`, `id`, `timeFormat`, `attributes`).
- `schema`: the declared attributes. `issues`: the problems found.

## Core Patterns

### Pick the reader

| Format | Reader | Input |
| --- | --- | --- |
| GraphML | `readGraphml(text, { fields })` | the XML text |
| GEXF 1.2 and 1.3 | `readGexf(text)` | the XML text |
| JSON Graph Format | `readJsonGraph(input, { graph, fields })` for one graph (`graph` is an index or an `id`, default 0), `readJsonGraphs(input)` for all | the JSON text or the value it parses to |
| DOT (Graphviz), read only | `readDot(text, { fields })` | the Graphviz text |
| CSV | `readCsv({ nodes, edges }, options)`, or `readCsv(edges, options)` | the text of a node table and an edge table |

- CSV column names, column types and separators, and what DOT files keep: [references/csv-and-dot.md](references/csv-and-dot.md).
- When the format is unknown, `detectFormat(text)` returns `'graphml'`, `'gexf'`, `'json-graph'`, `'dot'`, `'csv'` or `null` from the first characters. Prefer the file name or content type when you have it.

```ts
import {
  detectFormat,
  FormatError,
  readCsv,
  readDot,
  readGexf,
  readGraphml,
  readJsonGraph,
} from '@bruno00o/graph/formats'
import type { GraphFile } from '@bruno00o/graph/formats'

export function readAny(text: string): GraphFile | null {
  try {
    switch (detectFormat(text)) {
      case 'graphml':
        return readGraphml(text)
      case 'gexf':
        return readGexf(text)
      case 'json-graph':
        return readJsonGraph(text)
      case 'dot':
        return readDot(text)
      case 'csv':
        return readCsv(text)
      default:
        return null
    }
  } catch (error) {
    if (error instanceof FormatError) {
      console.warn(error.message, error.format, error.line, error.column)
      return null
    }
    throw error
  }
}
```

### Handle problems and unreadable files

A reader throws a `FormatError` (`format`, `line`, `column`, `message`) only for a file it cannot read at all: XML or JSON that does not parse, a root element of another format, a CSV edge table without `source` or `target`, an unclosed quote, nesting more than 500 levels deep (256 for DOT subgraphs), or DOT labels whose escapes (`\G`, `\N`, `\n`...) make more than 67,108,864 characters in all. Every other problem goes to `file.issues`, with its `line` when known:

| `type` | When | What the reader did |
| --- | --- | --- |
| `duplicate-id` | a node or edge with the id of an earlier one | kept the first |
| `missing-id` | a node without id | skipped it |
| `missing-end` | an edge without source or target | skipped it |
| `missing-node` | an edge whose end is not a node of the file | kept it: pending until the node exists |
| `invalid-value` | a value that does not fit its declared type | kept the text |
| `unknown-attribute` | a value for an undeclared attribute | kept the text |
| `malformed-row` | a CSV row with more or fewer fields than the header | filled missing fields with nothing |
| `unsupported` | hyperedges, ports, nested data, phylogenies, clusters, shapes with no equivalent, GEXF attributes that change over time | skipped it; counted once with the line of the first use |

Show the user a count by `type`, not a list of messages.

### Map a file onto marks

`FileNode` and `FileEdge` carry fields the marks read directly:

| In the file | Field |
| --- | --- |
| GEXF `viz:position`, or attributes `x`, `y` | `x`, `y` (units of the file) |
| DOT `pos` of a node (`"x,y"`, `!` allowed) | `x`, `y` in points, `y` turned to point down |
| GEXF `viz:size` or `viz:thickness`, attribute `size`, `width` | `size` on nodes, `width` on edges |
| GEXF `viz:color`, attribute `color`, DOT `fillcolor` then `color` | `color`, a CSS color or a Graphviz color name |
| GEXF `viz:shape`, attribute `shape` | `shape` (`circle`, `square`, `diamond`, `triangle`), `image`, and `dash` on edges |
| GEXF `start`, `end`, `spells`, `timestamps`, `intervals`; attributes `time`, `start`, `end` | `time` (a moment or `{ start, end }`, in milliseconds), `spells` when an element exists more than once |
| GEXF `pid` and nested nodes, GraphML nested `<graph>`, attribute `parent` | `parent` |
| GEXF `weight` and `kind`, JSON Graph Format `relation`, attribute `type`, `weight` | `weight`, `type` |
| DOT `label` (escapes `\n`, `\l`, `\N` read), `shape`, `penwidth`, `style` | `label`, `shape`, `width` on edges, `dash` |

- Apart from `id`, `source`, `target` and `directed`, every field is optional and never `null`.
- **Colors and sizes** of a file are final values: wrap the accessor in `raw()`, as in the setup, or color with a `fill` or `stroke` style. A style function returns a string, never `undefined`: give a fallback (`fill: (node) => node.color ?? 'var(--graph-node)'`).
- **Positions**: a layout never moves a node whose position comes from the data. Map `x` and `y` only to keep the drawing of the file, and only when the file has positions:

```ts
import { nodes } from '@bruno00o/graph'
import type { GraphFile } from '@bruno00o/graph/formats'

export function fileNodes(file: GraphFile) {
  const placed = file.nodes.some((node) => Number.isFinite(node.x) && Number.isFinite(node.y))
  return nodes(file.nodes, { label: 'label', ...(placed ? { x: 'x', y: 'y' } : {}) })
}
```

- **Parents**: a `parent` that names no node leaves the node at the top level, listed as `missing-parent` in `graph.issues()`.
- **Time**: use `time: 'time'` with a time window (time skill). A GEXF period includes its end and the window excludes it, so an element disappears at the exact end of its period. Dates without a zone are read as UTC; with `timeformat` `double` or `integer` the numbers are kept.
- **Ids** are strings. An edge without an id gets a stable one, `a->b` or `a--b`, then `a->b#2` for parallel edges.
- **Attributes** with no field stay in `attributes`, typed from the declarations of the file, defaults applied. Integers beyond `Number.MAX_SAFE_INTEGER` are decimal strings, and lists are arrays. Pass the attribute types to the reader; this is an assertion, the file is not checked:

```ts
import { nodes } from '@bruno00o/graph'
import { readGexf } from '@bruno00o/graph/formats'

export function scored(text: string) {
  const file = readGexf<{ readonly score: number }, { readonly strength: number }>(text)
  return nodes(file.nodes, { size: (node) => node.attributes.score, label: 'label' })
}
```

GraphML, JSON Graph Format, DOT and CSV have no slot of their own for most fields, so attributes with the name of a field are read into it when the value fits, and stay in `attributes` otherwise. `fields: false` keeps every attribute as it is.

### Write a graph back

`writeGraphml`, `writeGexf`, `writeJsonGraph`, `writeJsonGraphs` and `writeCsv` take `{ nodes, edges, graph?, schema? }` and options. The input is a `GraphFile` or the data of your marks.

```ts
import type { GraphInstance } from '@bruno00o/graph'
import { readGraphml, writeCsv, writeGexf, writeJsonGraph } from '@bruno00o/graph/formats'

type Person = { email: string; name: string; team: string }
type Link = { from: string; to: string }

declare const graph: GraphInstance
declare const people: Person[]
declare const links: Link[]
declare const teamColors: Record<string, string>

export const gexf = writeGexf(
  { nodes: people, edges: links },
  {
    nodes: { key: 'email', label: 'name', color: (person) => teamColors[person.team] },
    edges: { source: 'from', target: 'to', key: null },
    positions: graph.positions.snapshot(),
  },
)

export function convert(graphml: string) {
  const file = readGraphml(graphml)
  return {
    json: writeJsonGraph(file, { indent: 0 }),
    csv: writeCsv(file, { bom: true }),
  }
}

export const blob = new Blob([gexf], { type: 'application/xml' })
```

- The result of a reader needs no option. For your own items, name the fields with `nodes: { key, … }` and `edges: { key, source, target, … }`: field names or functions, `null` to leave a part out.
- `positions: graph.positions.snapshot()` writes the positions as drawn and wins over `x` and `y`. A live graph does not carry its source: keep the `GraphFile` or the arrays next to it.
- Every option, the types of attributes and what each format can hold: [references/writing.md](references/writing.md).

## Common Mistakes

### HIGH Reading a file's positions and then expecting a layout to move them

Positions mapped through `x: 'x'` and `y: 'y'` are data, and no layout moves them. Leave `x` and `y` out and pass a `layout` to `defineGraph` to compute an arrangement.

### HIGH Colors and sizes of a file passed to the scale

`color: (node) => node.color` sends the CSS strings of the file through the categorical scale, so each distinct color becomes a palette color. Use `raw()`, or a `fill` style, with a default for nodes without a color. The same goes for `size`. A constant in `color` does not compile:

```ts expect-error=TS2769
import { nodes } from '@bruno00o/graph'
import { readGexf } from '@bruno00o/graph/formats'

const file = readGexf('')

nodes(file.nodes, { color: 'red' })
```

### HIGH Passing something other than text

A `Response`, a `Blob` or a `Buffer` is not text: await `response.text()` or `file.text()`, or decode the buffer as UTF-8, before reading.

```ts expect-error=TS2345
import { readGraphml } from '@bruno00o/graph/formats'

const response = await fetch('/graph.graphml')

readGraphml(response)
```

### MEDIUM Edge marks without `source` and `target`

`edges(file.edges, {})` does not compile: both options are required even though the fields have those names.

### MEDIUM Ignoring `issues`

A reader never throws for bad data, so a half-read file looks fine. Check `file.issues`: `missing-node` edges stay as waiting edges (`graph.count().pending`), `duplicate-id` elements are dropped, `unsupported` parts are skipped.

### MEDIUM Trusting `detectFormat` on arbitrary text

Anything that is not JSON, XML or DOT is called `'csv'`, a table or not. Keep the `try`/`catch` for `FormatError`, and expect many `malformed-row` issues from text that is not a table.

### MEDIUM Expecting DOT clusters to become groups

`readDot` keeps the nodes of a `subgraph cluster_x { … }` but not their containment, and reports `unsupported` `cluster`: `parent` stays empty. If you write the file, name the group in a node default inside the cluster, and fold on it with `groups()`:

```ts
import { groups, nodes } from '@bruno00o/graph'
import { readDot } from '@bruno00o/graph/formats'

const file = readDot('digraph { subgraph cluster_a { node [team=a]; x; y } z }')

const marks = [
  nodes(file.nodes, { label: 'label' }),
  groups(file.nodes, { by: (node) => String(node.attributes.team ?? 'none') }),
]
```

### MEDIUM Mixing numeric and string ids

File ids are strings. Edges of your own data that name `1` where the node id is `'1'` wait for a node that never comes. Keep both sides in one type.

### MEDIUM Expecting `writeCsv` to return a string

It returns `{ nodes, edges }`, two texts to save as two files.

### MEDIUM Expecting a round trip through a format with no slot

A value the format cannot hold, such as a named color or the `box` shape in GEXF, is written as an attribute. Keep `fields` at its default when reading it back, so that the attribute returns to the field.

### MEDIUM Reading only `time` from elements of several spells

A GEXF element that exists more than once has `time` from the start of its first spell to the end of its last, so `time: 'time'` shows it in the gaps too. Read the list when there is one:

```ts
import { nodes } from '@bruno00o/graph'
import { readGexf } from '@bruno00o/graph/formats'

declare const text: string
const file = readGexf(text)

const spells = nodes(file.nodes, { time: (node) => node.spells ?? node.time })
```

## Completion

The task is done when:

- the text is loaded by your code and the right reader is chosen, with a `FormatError` handler;
- `edges()` names `source` and `target`, and `nodes()` maps `x` and `y` only to keep the drawing of the file;
- file colors and sizes go through `raw()` or a style, not the scale;
- `file.issues` is read and summarized, and `missing-node` edges are explained;
- written files read back with the same nodes, edges and attributes;
- `tsc` accepts the code.

## References

Every page has a Markdown version: add `.md` to its URL.

- [File formats guide](https://bruno00o.github.io/graph/docs/file-formats), [Formats API](https://bruno00o.github.io/graph/docs/api/formats)
- Example: [file formats](https://bruno00o.github.io/graph/examples/file-formats)
