const beyondLatin = /[\u0300-\u{10ffff}]/u
const joining =
  /[\p{M}\p{Emoji_Modifier}\p{Regional_Indicator}\p{Join_Control}\u1100-\u11ff\ua960-\ua97f\ud7b0-\ud7ff\u{e0020}-\u{e007f}]/u
const widestUnit = 1.375

let segmenter: Intl.Segmenter | null = null

export type UnitWidth = (unit: string) => number

function clustersOf(text: string): readonly string[] {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') return Array.from(text)
  segmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  return Array.from(segmenter.segment(text), (part) => part.segment)
}

export function textUnits(text: string, width?: UnitWidth): string | readonly string[] {
  if (!beyondLatin.test(text) || !joining.test(text)) return text
  const units = clustersOf(text.normalize('NFC'))
  if (!width || units.every((unit) => width(unit) <= widestUnit)) return units
  return units.flatMap((unit) => (width(unit) <= widestUnit ? [unit] : Array.from(unit)))
}
