# Measure labels with a font file

`readFont(bytes, { face })` reads a TrueType or OpenType file and returns `{ family, width }`: pass `family` to `theme.font` and `width` to `measureText`, and load the same file in the rasterizer. The text drawn then fits the boxes to within a few percent; the rest is kerning, which `readFont` leaves out. It also leaves out shaping: letters that join, as in Arabic, are measured apart, so those boxes come out too wide. Measure such labels with the text engine that draws them, through `measureText`.

- A `.ttc` collection takes the index `face`, 0 by default. A `face` it lacks throws a `RangeError`.
- WOFF and WOFF2 are not read: use the TrueType file they come from.
- A file that is not a font, is truncated or has no horizontal metrics throws a `TypeError` whose message starts with `readFont:`. A font that `readFont` returns never throws while it measures.

## Bold labels

One file is one face, and it measures every label whatever its weight. Labels have weight 500 by default, which resvg takes from the regular face when no medium one is loaded. For bold labels, add the bold file to `fontFiles`, read both files, and pick by `weight`:

```ts
import type { FontFile } from '@bruno00o/graph/headless'

export function byWeight(regular: FontFile, bold: FontFile) {
  return (text: string, weight: number, font: string | null) =>
    weight >= 600 ? bold.width(text, weight, font) : regular.width(text, weight, font)
}
```

## Without `measureText`

- In a browser or a worker with `OffscreenCanvas`, the canvas measures. Pass `measureText` there when the widths must be the same on every machine.
- In Node, Deno and Bun, the graph uses the widths of Arial for Latin letters, digits and signs (Liberation Sans and Helvetica have the same), 1 em for wide CJK characters and 0.5 em for the rest, and counts bold 6% wider. The default family is `Arial, "Liberation Sans", Helvetica, sans-serif`. These widths fall short of a wide font such as DejaVu Sans by 10 to 20%.
