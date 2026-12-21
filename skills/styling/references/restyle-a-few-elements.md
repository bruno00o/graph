# Restyle a few elements

Functions of a mark compare by identity, so a mark rebuilt with new functions restyles every element: about 0.2 s on 100,000 nodes and 200,000 edges, however few elements changed. For a live measure on some edges, a marker, or an overlay switched on and off, keep the definition and choose among three tools.

| | State | Look | Registry and `graph.refresh` |
| --- | --- | --- | --- |
| Holds | Keys | Keys and a look per key | Your own `Map`, read by the functions of the marks |
| Values | One style for all members | Any plain value per element | Any value, through the channels and scales |
| Drawn | Over the looks | Over the mark | As the mark |
| Styles the rest | With `others` | No | No |

- The three cost about the same on a few elements (10 to 20 ms for 1 % of 100,000 nodes). When most elements change at once, a state is the cheapest and `refresh` the most expensive.
- A state carries no value per element, and no `size`, `dash`, `arrow`, image or label text.
- A look (core skill, `references/looks.md`) never goes through a scale. Where two looks set the same property, the first name declared wins, property by property, and corner by corner for badges.
- The order is mark, looks, states: a selected element shows the selection over its look.

## A registry and `refresh`

Write each function once, reading a registry your app owns, and call `graph.refresh` with the keys that changed. Refresh the old keys too, or the elements that leave the overlay keep its look.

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

`graph.refresh` reads every channel and style of the given elements again at the next frame, runs their function looks again, and the rules of legend entries (tools skill).

## Keep the overlay out of the scales

A value that goes through `color`, `size` or `width` takes part in the extent of its scale. When the overlay moves that extent, every element that uses the scale is written again, several times slower. A value in `color` also takes a category, which shifts the colors that appear later. Three ways out:

- Colors: use the styles, `fill` on nodes and `stroke` on edges, as above.
- Fix the scale with a `domain`, as above: a value outside it is clamped and moves nothing. Give the registry values in the unit of the data.
- Wrap the channel in `raw()`. It replaces the scale for every element of the mark, so write the base values in pixels too.

## Explain such colors in the legend

The legend reads the scales, not the styles. Keep the rule in one function, use it in the style, and give it to a legend entry with the same swatch (tools skill, `references/legend-entries.md`).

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
