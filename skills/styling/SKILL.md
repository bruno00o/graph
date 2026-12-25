---
name: styling
description: >
  Use when styling @bruno00o/graph nodes and labels, with color and size scales,
  label size, placement and backgrounds, images, tinted icons and badges, box
  nodes that fit their label, outlines, light and dark themes through CSS
  variables, or restyling a few elements by key with states, looks or refresh.
metadata:
  purpose: >
    How nodes and labels get their look in @bruno00o/graph: the three scales and
    when a value skips them, label options, shapes and boxes, outlines, images,
    tinted icons and badges, and the CSS variables of the light and dark themes,
    with the mistakes that draw the wrong color, size or text.
  type: sub-skill
  library: '@bruno00o/graph'
sources:
  - src/types.ts
  - src/marks.ts
  - src/theme/tokens.ts
  - src/core/node-order.ts
  - src/core/size-scale.ts
  - src/core/badges.ts
  - src/core/looks.ts
  - src/theme/theme.css
  - docs/content/docs/(guide)/marks.mdx
  - docs/content/docs/(guide)/labels.mdx
  - docs/content/docs/(guide)/scales.mdx
  - docs/content/docs/(guide)/images-and-badges.mdx
  - docs/content/docs/(guide)/states.mdx
  - docs/content/docs/(guide)/looks.mdx
  - docs/content/docs/(guide)/theming.mdx
  - docs/content/docs/api/nodes.mdx
  - docs/content/docs/api/theme-tokens.mdx
requires:
  - core
---

# Style nodes and labels

Load the core skill first (`intent load @bruno00o/graph#core`). This skill covers how a node looks: scales, labels, shapes, images, badges and themes. Edge looks (arrows, dashes, flows, ends, labels on edges) are in the edges skill. The `shape` of a node (circle, square, diamond, triangle, box) is not the `shapes()` mark, which draws free areas and lines (shapes skill).

## Setup

1. Import the theme once. It defines every `--graph-*` color for the light and the dark theme.

```ts no-check
import '@bruno00o/graph/theme.css'
```

2. For every value, know which family it belongs to:

| Family | Options | Takes | Drawn |
| --- | --- | --- | --- |
| Channel | `color`, `size`, `label` with its `text` and `secondary` | A field name or a function | `color` and `size` go through a scale |
| Style | `fill`, `stroke`, `strokeWidth`, `outline`, `outlineWidth`, `opacity`, `shape`, `width`, `cornerRadius`, `image`, every other label option | A constant or a function of the item, never a field name | As given |

A number literal, or a function wrapped in `raw()`, skips the scale of its channel.

3. Colors are CSS strings resolved by the browser: hex, `var(--graph-cat-3)`, `color-mix(...)`. Prefer a `--graph-*` variable, which follows the theme.

## Core Patterns

### Set the scales for color, size and width

Every mark of the definition that has no scale of its own shares these, so one value has one color on a node, an edge and a shape.

| Scale | Default |
| --- | --- |
| `color` | Categorical: each distinct value takes the next of `--graph-cat-1` to `--graph-cat-12`, in order of appearance, cycling |
| `size` | Square root from the data extent to `[8, 32]`, so the area follows the value |
| `width` | Linear from the data extent to `[1, 6]` |

```ts
import { defineGraph, edges, nodes } from '@bruno00o/graph'

type Item = { id: string; name: string; group: string; weight: number; score: number }
type Link = { id: string; from: string; to: string; strength: number }

const items: Item[] = []
const links: Link[] = []

const definition = defineGraph({
  marks: [
    edges(links, { source: 'from', target: 'to', width: 'strength' }),
    nodes(items, { color: 'group', size: 'weight', label: 'name' }),
  ],
  scales: {
    color: {
      domain: ['A', 'B', 'C'],
      range: ['var(--graph-cat-3)', 'var(--graph-cat-1)', 'var(--graph-cat-7)'],
    },
    size: { type: 'linear', range: [10, 40] },
    width: { range: [1, 4] },
  },
})
```

- Categories listed in `domain` take the first colors of `range`, in that order. Others follow as they appear: nodes, then edges, then shapes. On a mark with a `history`, the order comes from the whole journal (time skill). Set a `domain` when colors must not depend on the data.
- A number scale takes `{ type: 'linear' | 'sqrt', domain, range }`. Values outside an explicit `domain` are clamped.
- A scale can be a pure function: `size: (value) => 8 + Math.log10(1 + value) * 8`, or `color: (value) => ...` returning a CSS color.
- A channel that returns `null` or `undefined` takes the theme default: `--graph-node`, and 16 for `size`.
- A changed scale restyles every element that uses it. Options are compared by content, functions by identity.

For a gradient, ask for the sequential scale. It goes from `--graph-cat-5` to `--graph-cat-1` by default:

```ts
import { defineGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; score: number }
const items: Item[] = []

const definition = defineGraph({
  marks: [nodes(items, { color: 'score' })],
  scales: {
    color: {
      type: 'sequential',
      domain: [0, 100],
      range: ['var(--graph-cat-5)', 'var(--graph-cat-1)'],
    },
  },
})
```

### Skip the scale with a literal, `raw()` or `fill`

```ts
import { nodes, raw } from '@bruno00o/graph'

type Item = { id: string; radius: number; hex: string }
const items: Item[] = []

const fixed = nodes(items, { size: 24 })
const measured = nodes(items, {
  size: raw((item) => item.radius * 2),
  color: raw((item) => item.hex),
})
```

- Raw values stay out of the extent and the categories, so they never change the other elements.
- `color` takes no literal: for one color, or a color per item outside the scale, use the style `fill`, which wins over `color`.
- Colors from `raw()`, `fill`, `stroke`, looks or states have no category in the legend: declare legend `entries` (tools skill).

### Give one mark its own scales

A mark with `scales` has its own extent, categories and legend section. Use it when two marks measure different things. Nodes take `color` and `size`, edges `color` and `width`, shapes `color`.

```ts
import { defineGraph, nodes } from '@bruno00o/graph'

type Item = { id: string; group: string; weight: number }
type Topic = { id: string; kind: string; score: number }
const items: Item[] = []
const topics: Topic[] = []

const definition = defineGraph({
  marks: [
    nodes(items, { color: 'group', size: 'weight' }),
    nodes(topics, {
      name: 'topic',
      color: 'kind',
      size: 'score',
      scales: {
        color: { range: ['var(--graph-cat-9)', 'var(--graph-cat-11)'] },
        size: { range: [24, 64] },
      },
    }),
  ],
})
```

Name such a mark: a named mark keeps its categories and extents when marks are reordered or its data is replaced, an unnamed one only at the same position among the marks.

### Label nodes

`label` takes a field or a function for the text, or an object:

```ts
import { nodes } from '@bruno00o/graph'

type Item = { id: string; name: string; group: string; weight: number; flagged: boolean }
const items: Item[] = []

const labelled = nodes(items, {
  label: {
    text: 'name',
    secondary: 'group',
    size: (item) => 10 + item.weight / 2,
    weight: (item) => (item.weight > 8 ? 'bold' : 'normal'),
    color: 'var(--graph-ink)',
    placement: 'right',
    maxWidth: 120,
    minScreenSize: 16,
    background: (item) => (item.flagged ? 'var(--graph-cat-2)' : true),
  },
})
```

- The text must be a non-empty string; anything else draws no label. `\n` starts a new line, and `secondary` adds a smaller second line.
- `size` is in pixels at zoom 1 (12 by default). Labels shrink when you zoom out, keep their size when you zoom in, and hide under 8 pixels on screen, so a larger `size` stays readable from further away. With `units: 'screen'`, labels keep one size at every zoom.
- `minScreenSize` hides the label of nodes drawn smaller than that diameter, except hovered and focused ones.
- `weight` is `'normal'`, `'bold'` or a number (500 by default). `font` defaults to `--graph-font`.
- `placement` is `'bottom'` (default), `'top'`, `'right'`, `'left'` or `'center'`. `maxWidth` cuts each line with an ellipsis, in pixels at zoom 1.
- Pass text as it is in the data. Accents written as separate characters, joined emoji, and Arabic or Hebrew lines draw as in the browser, each line in the direction of its first letter, so never reverse or reshape a string first. Emoji take the label color as silhouettes; use `image` or a badge for a picture in color.
- `background: true` draws a plate in `--graph-label-background`, a CSS color another one. A label with a plate has no halo.
- Labels never overlap, and at most 4,000 are drawn: hovered and focused first, then selected, then the largest nodes. When a label is missing, zoom in before looking for a bug.
- A state styles labels with `label: true | false | 'always'` and `labelColor`. `'always'` lifts the 8-pixel threshold.

### Choose shapes, boxes and contours

`shape` is `'circle'` (default), `'square'`, `'diamond'`, `'triangle'` or `'box'`, a rectangle with rounded corners whose label sits on it.

```ts
import { nodes } from '@bruno00o/graph'

type Item = { id: string; name: string; weight: number }
const items: Item[] = []

const boxes = nodes(items, {
  shape: 'box',
  size: 28,
  label: 'name',
  cornerRadius: 6,
  fill: (item) => (item.weight > 5 ? 'var(--graph-cat-1)' : 'var(--graph-cat-6)'),
})

const rings = nodes(items, {
  stroke: 'var(--graph-ink)',
  strokeWidth: 2,
  outline: (item) => (item.weight > 5 ? 'var(--graph-cat-2)' : null),
  outlineWidth: 3,
})
```

- A triangle points up, with its center of gravity on the position of the node. Its corners reach past the circle of diameter `size`, 1.5 times its radius, so that it covers about the same area as the other shapes.
- On a box, `size` is the height. `width` is `'label'` by default (it fits the text), or a number in the units of `size`, which then cuts the label unless it has its own `maxWidth`. `cornerRadius` defaults to a quarter of the height. Give a two-line label a box tall enough for both.
- A label inside its node (always on a box, on other shapes with `placement: 'center'` when it fits) takes `--graph-ink` or `--graph-paper`, whichever contrasts more with the fill, unless it has a `color`.
- `stroke` and `strokeWidth` draw a contour inside the shape (1 pixel, `--graph-node-ring`). `outline` and `outlineWidth` draw a ring outside it, in screen pixels. `outline` alone is 2 pixels wide; `outlineWidth` alone reads as a gap, in the page color; an `outline` that returns `null` draws none.
- `units: 'screen'` keeps the node size in pixels at every zoom, for markers; it is the default for nodes placed by `longitude` and `latitude`. `sizeScale` lets such a node grow a little with the zoom: [references/state-badges-and-size-scale.md](references/state-badges-and-size-scale.md).
- `order` (a field or a function) draws nodes with a lower value first, under the others, inside each mark and layer. The top node is the one a click picks. A node without a value counts as 0. Raised nodes (selected, hovered) still draw above, and labels keep their own priority.

```ts
import { nodes } from '@bruno00o/graph'

type Place = { id: string; count: number }
const places: Place[] = []

const stacked = nodes(places, { size: 'count', order: (place) => -place.count })
```

### Add images, tinted icons and badges

`image` draws a picture inside the node, cropped to its shape. It takes a URL, `{ src, scale, color }` or `null`. `scale` is relative to the node diameter (1 by default). With `color`, the image becomes a mask painted in that color, so a one-color SVG icon follows the theme.

```ts
import { nodes } from '@bruno00o/graph'

type Item = { id: string; name: string; weight: number; picture: string | null }
const items: Item[] = []

const pictures = nodes(items, {
  size: 40,
  image: (item) => (item.picture ? { src: item.picture, scale: 1 } : null),
  outline: 'var(--graph-cat-1)',
  label: { text: 'name', background: true },
})

const icons = nodes(items, {
  fill: 'var(--graph-paper-raised)',
  image: { src: '/icons/circle.svg', scale: 0.6, color: 'var(--graph-ink)' },
  badges: {
    topRight: (item) => (item.weight > 5 ? { text: item.weight } : null),
    bottomLeft: (item) => (item.weight < 2 ? { fill: 'var(--graph-cat-4)' } : null),
    bottomRight: (item) => ({
      image: { src: '/icons/bell.svg', color: 'white' },
      text: item.weight,
      stroke: 'var(--graph-paper)',
      strokeWidth: 3,
    }),
  },
})
```

- At most 256 distinct images are drawn at once, node images and badge icons together. Past that, the other nodes stay plain and development builds warn.
- Pair an image with `outline` or a label `background`, so that it reads over its neighbors and edges.
- Badges sit at `topLeft`, `topRight`, `bottomLeft` and `bottomRight`: a function per corner that returns `{ text, image, fill, color, stroke, strokeWidth, minSize }` or `null`. Without `text` or `image`, a badge is a dot.
- A badge icon is a URL or `{ src, scale, color }`, cropped to a circle before the text, with `scale` 0.7 by default. `stroke` and `strokeWidth` set the ring around the pill (`--graph-node-ring`, 1.5 pixels, `0` for none).
- A badge is 0.55 times the node diameter high, up to 18 pixels. It hides under `minSize` pixels (10), and its text shows from 12 pixels. A click on a badge reaches the node.
- A group shows its badges while folded; unfolded, only those of `container.badges` (groups skill).
- A state can add badges to its nodes, for a spinner, an alert or a search hit: `states: { loading: { badges: { topRight: { image: '/icons/spinner.svg' } } } }`. Rules at a shared corner and costs: [references/state-badges-and-size-scale.md](references/state-badges-and-size-scale.md).

### Follow the light and dark themes

- The dark theme applies under an element with the class `dark` or `data-theme="dark"`, or when the system prefers dark and the root has neither the class `light` nor `data-theme="light"`. The nearest ancestor wins, so a light graph can sit in a dark page.
- Switching themes needs no call: the graph resolves its colors again when a class or `data-theme` changes on it or an ancestor, a `style` changes above it, or the system preference changes.
- With `forced-colors: active` (a contrast theme of the system), `theme.css` sets every token but the categories to a system color, whatever theme the page forces, and with `!important`: to change one there, write `!important` in the same media query. Colors written as values in the options stay as they are.
- Override a token in your own CSS, on any element above the graph. Your rules win before or after the import, except in a cascade layer: import the theme in an earlier layer then. A value on `:root` holds in both themes:

```css
:root {
  --graph-cat-1: #0f7173;
}

.dark {
  --graph-node: #98c1d9;
}
```

- The canvas is transparent: the page paints the background, with `--graph-paper` for the one of the theme.

The tokens you use most: `--graph-paper`, `--graph-paper-raised`, `--graph-ink`, `--graph-ink-muted`, `--graph-node`, `--graph-edge`, `--graph-accent`, `--graph-node-ring`, `--graph-label-halo`, `--graph-label-background`, `--graph-badge-fill`, `--graph-badge-ink`, `--graph-group-fill`, `--graph-shape-fill`, `--graph-shape-stroke`, `--graph-grid`, `--graph-font`, `--graph-cat-1` to `--graph-cat-12`. The [theme tokens page](https://bruno00o.github.io/graph/docs/api/theme-tokens) lists them all.

### Restyle a few elements

A mark rebuilt with new functions restyles all its elements. To style a few for a while, keep the definition and choose:

| Tool | When |
| --- | --- |
| A state (`graph.states`) | One look for every member: a highlight, a marker, `hide` |
| A look (`graph.looks`, core skill) | A plain value of its own for each element |
| A registry read by the mark functions, then `graph.refresh(keys)` | The value must go through a scale |

They draw in that order: mark, looks, states. Read [references/restyle-a-few-elements.md](references/restyle-a-few-elements.md) before writing the `refresh` recipe, or when legend entries must explain such colors.

- `fill` and `stroke` of a state take `null` to keep the element's own color: `hovered: { stroke: null }`.
- A merged edge takes a state as soon as one of its edges is in it. To draw it differently when only part of them are, use `partial`: [references/partly-in-a-state.md](references/partly-in-a-state.md).

## Common Mistakes

### HIGH Expecting a gradient from a numeric color

The color scale is categorical by default, even for numbers: `color: 'score'` draws one palette color per distinct score, with no order. Set `scales: { color: { type: 'sequential' } }`.

### HIGH A computed pixel size that goes through the scale

A function given to `size` is a channel: `(item) => item.radius * 2` is squeezed into `[8, 32]` and never draws the diameters it returns. Wrap it in `raw()`, or set the scale `range`.

### HIGH A field name in a style

A numeric style given a field name does not compile. A color style given one compiles and draws a wrong color, because the name is read as a CSS color. Write a function: `fill: (item) => item.hex`.

```ts expect-error=TS2769
import { nodes } from '@bruno00o/graph'

type Item = { id: string; name: string; weight: number }
const items: Item[] = []

nodes(items, { label: { text: 'name', size: 'weight' } })
```

### HIGH A constant color in the color channel

A CSS color in `color` does not compile, and a function that returns CSS colors draws palette colors, one per distinct value. Use `fill`, or `raw()`.

### MEDIUM A label that is not a string

A function that returns a number does not compile, and a missing value draws nothing. Convert: `label: (item) => String(item.count)`.

```ts expect-error=TS2769
import { nodes } from '@bruno00o/graph'

type Item = { id: string; count: number }
const items: Item[] = []

nodes(items, { label: (item) => item.count })
```

### MEDIUM The theme stylesheet is missing

Without `@bruno00o/graph/theme.css` every variable keeps its light value: labels stay dark on a dark page, and `.dark` changes nothing. The library never injects the stylesheet.

### MEDIUM Large nodes covering small ones at one place

A large node that arrived last covers a small one. Give the mark an `order` that puts the large ones first: `order: (place) => -place.count`. Sorting the data array does not help: a node already in the graph keeps its place. Nodes at the very same point can also move apart with `spread: true` in `defineGraph` (map skill).

### MEDIUM A legend that cannot explain colors set by rules

The legend reads the scales, not the styles, and counts a node with a look under the color of its mark. Keep the rule in one function, use it in the style, and give it to a legend entry with the same swatch.

### MEDIUM An overlay value that moves a scale

A registry value read by a `color`, `size` or `width` function rewrites every element of the scale when it widens the extent, and a new category shifts the colors that come later. Put overlay colors in `fill` or `stroke`, fix the scale with a `domain`, or use a look, which never enters a scale.

### MEDIUM Badges on a state that changes with the pointer

`badges` on `hovered` rebuild the badges of every node each time the hovered node changes. Keep them on states that change rarely, and style `hovered` with `outline` or `halo`.

### MEDIUM A `sizeScale` on nodes in world units

`sizeScale` is read only with `units: 'screen'`, and ignored without an error otherwise. On a map write `zoom: 2 ** n` for map zoom `n`.

### MEDIUM One image per node

A distinct URL per node, or an SVG that spells each name, hits the limit of 256 images: the nodes after it stay plain. Share a few icons, and write text with `label`.

### MEDIUM A tinted icon that is not a single color

`color` turns the alpha of the image into a mask, so a multicolor picture becomes a flat silhouette. Leave `color` out to keep its colors.

### MEDIUM Hard-coded colors that ignore the theme

A hex value is the same in light and dark: dark text on a dark page. Use `var(--graph-ink)` or another token, or `color-mix(in srgb, var(--graph-paper) 85%, transparent)` for a tint.

### MEDIUM Option functions rebuilt on every update

A scale or label function created on every update restyles every element of its mark. Declare them once (core skill).

## Completion

The task is done when:

- `theme.css` is imported once and the graph looks right in light and dark;
- each value uses the right family, with `raw()`, a literal or a style for a value that must skip the scale;
- gradients use a sequential color scale;
- labels are strings, readable over the zoom range of the view;
- images are shared between nodes, well under 256 distinct ones;
- colors come from `--graph-*` variables unless they must be the same in both themes;
- `tsc` accepts the code.

## References

Every page has a Markdown version: add `.md` to its URL.

- Guides: [Marks and channels](https://bruno00o.github.io/graph/docs/marks), [Scales](https://bruno00o.github.io/graph/docs/scales), [Labels](https://bruno00o.github.io/graph/docs/labels), [Images and badges](https://bruno00o.github.io/graph/docs/images-and-badges), [Theming](https://bruno00o.github.io/graph/docs/theming), [Built-in states](https://bruno00o.github.io/graph/docs/states#override-the-built-in-states)
- API: [nodes](https://bruno00o.github.io/graph/docs/api/nodes), [Theme tokens](https://bruno00o.github.io/graph/docs/api/theme-tokens)
- Examples: [categorical colors](https://bruno00o.github.io/graph/examples/categorical-colors), [sequential colors](https://bruno00o.github.io/graph/examples/sequential-colors), [size scale](https://bruno00o.github.io/graph/examples/size-scale), [labels](https://bruno00o.github.io/graph/examples/labels), [node shapes](https://bruno00o.github.io/graph/examples/node-shapes), [box nodes](https://bruno00o.github.io/graph/examples/box-nodes), [stroke and outline](https://bruno00o.github.io/graph/examples/stroke-and-outline), [draw order](https://bruno00o.github.io/graph/examples/draw-order), [screen units](https://bruno00o.github.io/graph/examples/screen-units), [images and badges](https://bruno00o.github.io/graph/examples/images-and-badges), [theme tokens](https://bruno00o.github.io/graph/examples/theme-tokens)
