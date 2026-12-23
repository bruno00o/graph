# CSV and DOT files

## CSV

`readCsv({ nodes, edges }, options)` takes two texts, or one string for the edge table alone. Without a node table, the nodes are the ends of the edges.

- The node table needs an `id` column and the edge table `source` and `target`, matched without case. The options `id`, `source` and `target` name other columns.
- `separator` is `','` by default. `directed` (default `true`) applies when the table has no `directed` column.
- A column holds numbers when every unquoted value is written as JavaScript writes a number (`007` stays text), booleans when every value is `true` or `false`, and text otherwise. A quoted value is always text.
- An empty field is no value, and `""` is an empty string.
- `types: { nodes: { zip: 'string' } }` forces the type of a column.
- A column given a list type holds JSON arrays. A cell that is not one, or that nests more than 500 levels deep, is an `invalid-value` and stays text.

## DOT

`readDot` reads `graph`, `digraph` and `strict` files with their subgraphs and default attributes.

- The attribute list of a chain (`a -> b -> c [color=red]`) goes to every edge of it.
- A subgraph at an end of an edge (`a -> { b c }`) stands for all its nodes.
- Defaults set inside a subgraph stay in it.
- Ports, HTML-like labels and clusters are reported as `unsupported`. The nodes of a cluster are kept, its containment is not.
- There is no DOT writer.
