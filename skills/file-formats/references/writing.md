# Options of the writers

Every writer takes `{ nodes, edges, graph?, schema? }`, any iterables, and returns text (`writeCsv` returns `{ nodes, edges }`, two texts). The defaults are the field names of `FileNode` and `FileEdge`.

## All formats

- `nodes: { key, label, parent, x, y, size, color, shape, image, time, spells, attributes, types }`
- `edges: { key, source, target, directed, label, type, weight, color, width, dash, time, spells, attributes, types }`
- Each is a field name or a function; `null` leaves the part out.
- `attributes` is a list of field names or a function. By default it is the `attributes` object of an item, or else every field that no other option reads.
- The type of an attribute comes from `schema` when the values fit, and otherwise from the values. `types` sets it by name. Give the `schema` of a reader back to the writer to keep the types of the file.
- `positions` takes `graph.positions.snapshot()`, in the units of the graph.
- A node without key, or an edge without source or target, throws a `TypeError`: name the field with `nodes: { key: 'field' }`.

## Each format

| Writer | Own options | Notes |
| --- | --- | --- |
| `writeGexf` | `version: '1.2'` (default `'1.3'`), `timeFormat` | `viz` for position, size, color and shape, `pid` for `parent`. A color other than hexadecimal, `rgb()` or `rgba()`, and the `box` shape, go to attributes |
| `writeGraphml` | | Children are nested in `<graph>`. Lists and objects are JSON text, which reads back as text |
| `writeJsonGraph`, `writeJsonGraphs` | `indent` (2) | Fields go in `metadata`. `writeJsonGraphs` writes several graphs |
| `writeCsv` | `separator`, `lineBreak` (`'\r\n'`), `bom` | `bom: true` for spreadsheets that need it to read UTF-8. Text that would read back as a number or boolean is quoted. Lists and objects are JSON text, which reads back as text |

A reader gives back the nodes, edges and attributes a writer wrote, in every format, apart from those lists and objects.
