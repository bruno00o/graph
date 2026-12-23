const beyondLatin = /[\u0300-\u{10ffff}]/u
const joining =
  /[\p{M}\p{Emoji_Modifier}\p{Regional_Indicator}\p{Join_Control}\u1100-\u11ff\ua960-\ua97f\ud7b0-\ud7ff\u{e0020}-\u{e007f}]/u
const backward = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefe\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u
const letter = /\p{L}/u
const widestUnit = 1.375

let segmenter: Intl.Segmenter | null = null

export type UnitWidth = (unit: string) => number

function clustersOf(text: string): readonly string[] {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') return Array.from(text)
  segmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  return Array.from(segmenter.segment(text), (part) => part.segment)
}

export function textUnits(
  text: string,
  width?: UnitWidth,
  runs = false,
): string | readonly string[] {
  if (!beyondLatin.test(text)) return text
  if (runs && backward.test(text)) return [text]
  if (!joining.test(text)) return text
  const units = clustersOf(text.normalize('NFC'))
  if (!width || units.every((unit) => width(unit) <= widestUnit)) return units
  return units.flatMap((unit) => (width(unit) <= widestUnit ? [unit] : Array.from(unit)))
}

export function readsBackward(text: string): boolean {
  return backward.test(text)
}

export function startsBackward(text: string): boolean {
  return backward.test(letter.exec(text)?.[0] ?? '')
}

export function cutRun(text: string, room: number, width: UnitWidth): string {
  const units = clustersOf(text)
  let low = 0
  let high = units.length
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (width(units.slice(0, middle).join('')) <= room) low = middle
    else high = middle - 1
  }
  return units.slice(0, low).join('').trimEnd()
}
