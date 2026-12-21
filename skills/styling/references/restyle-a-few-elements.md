# Restyle a few elements

Functions of a mark compare by identity, so a mark rebuilt with new functions restyles every element of the mark: on 100,000 nodes and 200,000 edges, with about twenty functions per mark, 180 to 240 ms per rebuild, whether 1 % of the elements changed or all of them (M4 Pro, Chrome, up to the second frame). To style a few elements for a while (a live measure on some edges, a marker on a group that loads, an overlay the user switches on and off), keep the definition and choose among three tools.

| | State | Look | Registry and `graph.refresh` |
| --- | --- | --- | --- |
| Holds | Keys | Keys and a look per key | Your own `Map`, read by the functions of the marks |
| Values | One style for all members | Any plain value per element | Any value, through the channels and scales |
| Drawn | On the GPU, over the looks | In the columns, over the mark | In the columns, as the mark |
| Others | `others` styles the rest | No | No |
| Toggle 1 % / 10 % / 100 % of 100,000 nodes | 7 to 9 / 14 to 30 / 84 to 96 ms | 15 / 21 to 31 / 82 to 101 ms | 16 to 19 / 32 to 35 / 156 to 168 ms |

- A state (core skill) suits a look that is the same for every member: a marker, a highlighted subset, the `dash` of edges and shapes, `hide`. It carries no value per element, no `size`, `arrow`, image or label text.
- A look (`defineGraph({ looks })` and `graph.looks`, core skill, `references/looks.md`) gives each element its own plain values (`fill`, `stroke`, `size`, `width`, `label`, `badges`...), drawn after the mark and before the states, never through a scale. Where two looks set the same property, the first name declared wins, property by property, and corner by corner for badges.
- A registry read by the functions of the marks, with `graph.refresh`, is the tool when the value must go through a channel and its scale, such as a color from the color scale.

Order of drawing: mark, then looks, then states. A selected or hovered element shows the selection over its look.

## A registry and `refresh`

Write each function once, reading a registry your app owns, and call `graph.refresh` with the keys that changed. Refresh the old keys too, or the elements that leave the overlay keep its look. The graph reads every channel and style of the given elements again at the next frame and leaves the others alone: about 8 ms at 1 % of the nodes and edges, 33 ms at 10 % and 174 ms at 100 %, counting the frame that draws it. Keep the definition unchanged: a new one with new functions brings the full restyle back.

```ts
import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; group: string }
type Link = { id: string; from: string; to: string; weight: number }
declare const items: Item[]
declare const links: Link[]

const overlay = new Map<string, { stroke: string; width: number }>()

const definition = defineGraph({
  marks: [
    edges(links, {
      source: 'from',
      target: 'to',
      stroke: (link) => overlay.get(link.id)?.stroke ?? 'var(--graph-edge)',
      width: (link) => overlay.get(link.id)?.width ?? link.weight,
      scales: { width: { domain: [0, 10], range: [1, 6] } },
    }),
    nodes(items, { color: 'group' }),
  ],
})
const graph = mountGraph(document.body, { definition, ariaLabel: 'Sample graph' })

export function setOverlay(next: ReadonlyMap<string, { stroke: string; width: number }>) {
  const touched = new Set([...overlay.keys(), ...next.keys()])
  overlay.clear()
  for (const [key, look] of next) overlay.set(key, look)
  graph.refresh({ edges: touched })
}
```

`graph.refresh` also runs the function looks of the given elements again, and the predicates of legend entries (tools skill).

## Keep the overlay out of the scales

A value that goes through a scaled channel (`color`, `size`, `width`) takes part in the extent of its scale. When the overlay moves that extent, every element that uses the scale is written again: the toggle at 1 % costs about 52 ms instead of 8. A value that goes through `color` also takes a category, which shifts the colors of the elements that appear later. Three ways out:

- Colors: use the styles, `fill` on nodes and `stroke` on edges, as above. They are drawn as given and never enter a scale.
- Fix the scale with a `domain`, as above: it needs no extent, so a value outside it is clamped and moves nothing. Give the registry values in the unit of the data.
- Wrap the channel in `raw()` to give pixels: raw values stay out of the extent. A raw channel replaces the scale for every element of the mark, so write the base values in pixels too.

A look never goes through a scale, so it never moves one.

## Colors set by rules, looks or states in the legend

The legend reads the scales, not the styles: colors from `fill`, `stroke`, `raw()`, looks or states have no category, and a node with a look counts under the color of its mark. Keep the rule in one function, use it in the style, and give it to a legend entry with the same swatch (tools skill, `references/legend-entries.md`).

```ts
import { defineGraph, mountGraph, nodes } from '@bruno00o/graph'
import { createLegend } from '@bruno00o/graph/legend'

type Item = { id: string; weight: number }
declare const items: Item[]
const heavy = (item: Item) => item.weight >= 40
const fill = (item: Item) => (heavy(item) ? 'var(--graph-cat-1)' : 'var(--graph-node)')

const definition = defineGraph({ marks: [nodes(items, { fill })] })
const graph = mountGraph(document.body, { definition, ariaLabel: 'Sample graph' })
const swatch = { kind: 'nodes', fill: 'var(--graph-cat-1)' } as const
const entries = [{ id: 'heavy', label: 'Heavy', swatch, nodes: heavy }]
createLegend(graph, { entries: [{ title: 'Weight', entries }] })
```
